import type {
  AnalysisResult,
  AuditFinding,
  DecisionDimensionKey,
  DomainPackKey,
  FindingCategory,
  RequirementStatus,
} from './types';
import {
  analyzeProjectRequest,
  computeAnalysisStats,
  type AnalyzeOptions,
} from './analyzer';
import {
  buildChecklist,
  buildClientQuestions,
  buildDraftBrief,
  evaluateDecisions,
} from './briefBuilder';
import { normalizeQuoteMatch, redactLocalPii, restorePii } from './sanitizer';
import { assessAmbiguitySpread, detectContradictions } from './riskAndDiff';

interface HybridCandidateClaim {
  status: RequirementStatus;
  category: FindingCategory;
  title: string;
  detail: string;
  exact_verbatim_quote: string | null;
  decisionKey?: DecisionDimensionKey;
  suggestedQuestion?: string;
  priority?: 'P1' | 'P2' | 'P3';
}

export interface HybridConfig {
  enabled: boolean;
  proxyUrl?: string;
  apiKey?: string;
  model?: 'gemini-4-hydrogen' | 'gemini-4-argon' | 'gemini-3.5-flash-lite';
  timeoutMs?: number;
}

/**
 * Deterministic Quote-Verification Guardrail (Tier 4):
 * Accepts candidate claims produced by an LLM and rejects or downgrades any Confirmed/Unclear/OutOfScope
 * claim whose `exact_verbatim_quote` cannot be verified verbatim in `rawText`.
 */
export function verifyAndMergeHybridClaims(
  baseResult: AnalysisResult,
  candidates: HybridCandidateClaim[]
): AnalysisResult {
  const raw = baseResult.rawRequest;
  const accepted: AuditFinding[] = [];
  let rejectedCount = 0;
  let aiIdx = 1;

  for (const cand of candidates) {
    if (cand.status === 'Missing') {
      continue;
    }

    const quoteStr = cand.exact_verbatim_quote?.trim() ?? '';
    const citation = quoteStr ? normalizeQuoteMatch(raw, quoteStr) : null;

    if (!citation) {
      rejectedCount++;
      continue;
    }

    // Deduplicate against deterministic findings covering the same span + status
    const duplicate = baseResult.findings.some(
      (f) =>
        f.status === cand.status &&
        f.citation &&
        Math.abs(f.citation.start - citation.start) <= 3 &&
        Math.abs(f.citation.end - citation.end) <= 3
    );
    if (duplicate) continue;

    accepted.push({
      id: `ai-${aiIdx++}`,
      status: cand.status,
      category: cand.category,
      title: cand.title,
      detail: cand.detail,
      citation,
      decisionKey: cand.decisionKey,
      suggestedQuestion: cand.suggestedQuestion,
      priority: cand.priority,
      sourceEngine: 'hybrid_verified',
    });
  }

  if (accepted.length === 0) {
    return {
      ...baseResult,
      engineMode: candidates.length > 0 ? 'hybrid_verified' : baseResult.engineMode,
      rejectedAiClaimsCount: rejectedCount,
    };
  }

  const deterministicNonMissing = baseResult.findings.filter((f) => f.status !== 'Missing');
  const mergedNonMissing = [...deterministicNonMissing, ...accepted];
  const { decisions, missingFindings } = evaluateDecisions(mergedNonMissing, baseResult.domain);
  const allFindings = [...mergedNonMissing, ...missingFindings];

  const brief = buildDraftBrief(raw, allFindings, decisions);
  const checklist = buildChecklist(allFindings, decisions);
  const questions = buildClientQuestions(allFindings, decisions);
  const contradictions = detectContradictions(allFindings, raw);
  const ambiguitySpread = assessAmbiguitySpread(decisions, allFindings, baseResult.domain);

  return {
    ...baseResult,
    findings: allFindings,
    decisions,
    brief,
    checklist,
    questions,
    contradictions,
    ambiguitySpread,
    stats: computeAnalysisStats(allFindings, decisions),
    engineMode: 'hybrid_verified',
    rejectedAiClaimsCount: rejectedCount,
  };
}

function buildHybridExtractionPrompt(redactedText: string, domain: DomainPackKey): string {
  return [
    'You are a strict requirements auditor. Extract ONLY explicit Confirmed requirements, Unclear/vague wording, or OutOfScope exclusions from the client text below.',
    `Target domain rubric: ${domain}.`,
    'CRITICAL RULES:',
    '1. Never invent missing deliverables, dates, budgets, or owners.',
    '2. Every claim MUST include `exact_verbatim_quote` copied character-for-character from the input.',
    '3. Return a JSON object with shape: { "claims": [{ "status": "Confirmed"|"Unclear"|"OutOfScope", "category": "Deliverable"|"Feature"|"Constraint"|"Timeline"|"Responsibility"|"AudienceGoal"|"Exclusion", "title": string, "detail": string, "exact_verbatim_quote": string, "decisionKey": "scope_pages"|"functionality"|"audience_goal"|"content_ownership"|"design_direction"|"timeline_dates"|"budget_commercial"|"tech_hosting"|"maintenance_revisions", "suggestedQuestion"?: string, "priority"?: "P1"|"P2"|"P3" }] }.',
    '',
    'CLIENT TEXT:',
    redactedText,
  ].join('\n');
}

/**
 * Runs Tier-1 local analysis first for instant feedback, then optionally runs Tier-2/3
 * Gemini Interactions API / proxy extraction masked with local PII redaction and guarded by verifyAndMergeHybridClaims.
 */
export async function analyzeWithHybridCascade(
  rawRequest: string,
  options: AnalyzeOptions = {},
  config: HybridConfig = { enabled: false }
): Promise<AnalysisResult> {
  const baseResult = analyzeProjectRequest(rawRequest, options);
  if (!config.enabled || !baseResult.rawRequest.trim()) {
    return baseResult;
  }

  const endpoint =
    config.proxyUrl?.trim() ||
    (config.apiKey?.trim()
      ? 'https://generativelanguage.googleapis.com/v1/interactions'
      : '');

  if (!endpoint) {
    return baseResult;
  }

  const { redactedText, redactions } = redactLocalPii(baseResult.rawRequest);
  const prompt = buildHybridExtractionPrompt(redactedText, baseResult.domain);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 6000);

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey?.trim()) {
      headers['x-goog-api-key'] = config.apiKey.trim();
    }

    const body = config.proxyUrl?.trim()
      ? JSON.stringify({
          text: redactedText,
          domain: baseResult.domain,
          model: config.model ?? 'gemini-4-hydrogen',
        })
      : JSON.stringify({
          model: config.model ?? 'gemini-4-hydrogen',
          input: prompt,
          store: false,
          response_mime_type: 'application/json',
        });

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });

    if (!resp.ok) {
      return baseResult;
    }

    const data = await resp.json();
    let rawJsonText = '';
    if (typeof data.output_text === 'string') {
      rawJsonText = data.output_text;
    } else if (Array.isArray(data.claims)) {
      rawJsonText = JSON.stringify({ claims: data.claims });
    } else if (Array.isArray(data.steps)) {
      for (const step of data.steps) {
        if (step?.type === 'model_output' && Array.isArray(step.content)) {
          const textPart = step.content.find((c: { type?: string; text?: string }) => c.type === 'text');
          if (textPart?.text) rawJsonText = textPart.text;
        }
      }
    }

    if (!rawJsonText) return baseResult;

    const cleanedJson = rawJsonText
      .replace(/^```json\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleanedJson) as { claims?: HybridCandidateClaim[] };
    if (!Array.isArray(parsed.claims)) return baseResult;

    const restoredClaims = parsed.claims.map((c) => ({
      ...c,
      title: restorePii(c.title, redactions),
      detail: restorePii(c.detail, redactions),
      exact_verbatim_quote: c.exact_verbatim_quote
        ? restorePii(c.exact_verbatim_quote, redactions)
        : null,
    }));

    return verifyAndMergeHybridClaims(baseResult, restoredClaims);
  } catch {
    return baseResult;
  } finally {
    clearTimeout(timer);
  }
}
