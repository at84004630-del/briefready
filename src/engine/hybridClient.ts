import type { AnalysisResult, AuditFinding } from './types';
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
import { applyCustomSpreadOverrides } from './customDomains';
import { assessAmbiguitySpread, detectContradictions } from './riskAndDiff';
import type {
  HybridCandidateClaim,
  HybridRelayModel,
  HybridRunStatus,
} from '../shared/relayTypes';
import {
  buildGeminiGenerateEndpoint,
  buildHybridExtractionPrompt,
  extractClaimsFromApiResponse,
  resolveGeminiModel,
  resolveGroqModel,
} from '../../api/_lib/hybridPrompt';

export interface HybridConfig {
  enabled: boolean;
  proxyUrl?: string;
  apiKey?: string;
  model?: HybridRelayModel;
  timeoutMs?: number;
}

export interface HybridAnalysisOutcome {
  result: AnalysisResult;
  status: HybridRunStatus;
  message?: string;
}

const KEYLESS_HYBRID_ENDPOINT = '/api/analyze-hybrid';
const DIRECT_GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const MAX_CACHE_ENTRIES = 20;
const claimResponseCache = new Map<string, HybridCandidateClaim[]>();

/** Clears the in-session hybrid claim cache (mainly used in automated tests). */
export function clearHybridSessionCache(): void {
  claimResponseCache.clear();
}

function getCachedClaims(cacheKey: string): HybridCandidateClaim[] | undefined {
  return claimResponseCache.get(cacheKey);
}

function setCachedClaims(cacheKey: string, claims: HybridCandidateClaim[]): void {
  if (claimResponseCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = claimResponseCache.keys().next().value;
    if (oldest !== undefined) claimResponseCache.delete(oldest);
  }
  claimResponseCache.set(cacheKey, claims);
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
  const { decisions, missingFindings } = evaluateDecisions(
    mergedNonMissing,
    baseResult.domain,
    baseResult.customPack?.domainOverrides
  );
  const allFindings = [...mergedNonMissing, ...missingFindings];

  const brief = buildDraftBrief(raw, allFindings, decisions);
  const checklist = buildChecklist(allFindings, decisions);
  const questions = buildClientQuestions(allFindings, decisions);
  const contradictions = detectContradictions(allFindings, raw);
  const ambiguitySpread = applyCustomSpreadOverrides(
    assessAmbiguitySpread(decisions, allFindings, baseResult.domain),
    baseResult.customPack
  );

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

function finalizeRestoredClaims(
  baseResult: AnalysisResult,
  claims: HybridCandidateClaim[],
  redactions: ReturnType<typeof redactLocalPii>['redactions']
): AnalysisResult {
  const restored = claims.map((c) => ({
    ...c,
    title: restorePii(c.title, redactions),
    detail: restorePii(c.detail, redactions),
    exact_verbatim_quote: c.exact_verbatim_quote
      ? restorePii(c.exact_verbatim_quote, redactions)
      : null,
  }));
  return verifyAndMergeHybridClaims(baseResult, restored);
}

/**
 * Runs Tier-1 local analysis first, then optionally runs hosted/BYOK Gemini inference
 * masked with local PII redaction ([EMAIL_n]/[PHONE_n]/[SECRET_n]) and guarded by verifyAndMergeHybridClaims.
 */
export async function analyzeWithHybridCascadeDetailed(
  rawRequest: string,
  options: AnalyzeOptions = {},
  config: HybridConfig = { enabled: false },
  runtime: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}
): Promise<HybridAnalysisOutcome> {
  const baseResult = analyzeProjectRequest(rawRequest, options);
  if (!config.enabled || !baseResult.rawRequest.trim()) {
    return { result: baseResult, status: 'idle' };
  }

  const proxyUrl = config.proxyUrl?.trim() ?? '';
  const userApiKey = config.apiKey?.trim() ?? '';
  const isUserGroqKey = userApiKey.startsWith('gsk_');
  const model = config.model ?? 'balanced';
  const directGeminiUrl = buildGeminiGenerateEndpoint(resolveGeminiModel(model));
  const endpoint = proxyUrl
    ? proxyUrl
    : userApiKey
      ? isUserGroqKey
        ? DIRECT_GROQ_ENDPOINT
        : directGeminiUrl
      : KEYLESS_HYBRID_ENDPOINT;

  const { redactedText, redactions } = redactLocalPii(baseResult.rawRequest);
  const cacheKey = `${endpoint}|${baseResult.domain}|${model}|${redactedText}`;

  const cached = getCachedClaims(cacheKey);
  if (cached) {
    return {
      result: finalizeRestoredClaims(baseResult, cached, redactions),
      status: 'active',
    };
  }

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  if (runtime.signal) {
    if (runtime.signal.aborted) {
      return { result: baseResult, status: 'idle' };
    }
    runtime.signal.addEventListener('abort', abortFromCaller, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 14000);
  const fetchImpl = runtime.fetchImpl ?? fetch;

  try {
    const isDirectGemini = endpoint === directGeminiUrl && Boolean(userApiKey);
    const isDirectGroq = endpoint === DIRECT_GROQ_ENDPOINT && Boolean(userApiKey);
    const resolvedGemini = resolveGeminiModel(model);
    const resolvedGroq = resolveGroqModel(model);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (isDirectGemini) {
      headers['x-goog-api-key'] = userApiKey;
    } else if (isDirectGroq) {
      headers.Authorization = `Bearer ${userApiKey}`;
    }

    const body = isDirectGemini
      ? JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: buildHybridExtractionPrompt(redactedText, baseResult.domain) }],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
            maxOutputTokens: 2400,
            ...(resolvedGemini.includes('2.5-pro') ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
          },
        })
      : isDirectGroq
        ? JSON.stringify({
            model: resolvedGroq,
            messages: [
              {
                role: 'system',
                content:
                  'Return strict JSON with a "claims" array. Never invent unquoted facts or alter quoted spans.',
              },
              { role: 'user', content: buildHybridExtractionPrompt(redactedText, baseResult.domain) },
            ],
            response_format: { type: 'json_object' },
            ...(resolvedGroq.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
            temperature: 0.1,
            max_tokens: 4096,
          })
        : JSON.stringify({
            text: redactedText,
            domain: baseResult.domain,
            model,
          });

    const resp = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });

    if (resp.status === 429) {
      return {
        result: baseResult,
        status: 'rate_limited',
        message: 'AI rate limit reached — deterministic audit stays active.',
      };
    }

    if (resp.status === 503) {
      let msg = 'Hosted AI unavailable cleanly using deterministic engine.';
      try {
        const errData = (await resp.json()) as { error?: string };
        if (errData.error) msg = errData.error;
      } catch {
        // Use fallback copy
      }
      return {
        result: baseResult,
        status: 'unconfigured',
        message: msg,
      };
    }

    if (!resp.ok) {
      return {
        result: baseResult,
        status: 'error',
        message: `AI request returned HTTP ${resp.status} — deterministic audit stays active.`,
      };
    }

    const data = await resp.json();
    const claims = extractClaimsFromApiResponse(data);
    setCachedClaims(cacheKey, claims);

    return {
      result: finalizeRestoredClaims(baseResult, claims, redactions),
      status: 'active',
    };
  } catch (err) {
    if (runtime.signal?.aborted) {
      return { result: baseResult, status: 'idle' };
    }
    const isTimeout = err instanceof Error && /abort/i.test(err.name);
    return {
      result: baseResult,
      status: 'error',
      message: isTimeout
        ? 'AI check timed out — deterministic audit stays active.'
        : 'AI relay unreachable — deterministic audit stays active.',
    };
  } finally {
    clearTimeout(timer);
    if (runtime.signal) {
      runtime.signal.removeEventListener('abort', abortFromCaller);
    }
  }
}

/** Backwards-compatible wrapper returning only the merged AnalysisResult. */
export async function analyzeWithHybridCascade(
  rawRequest: string,
  options: AnalyzeOptions = {},
  config: HybridConfig = { enabled: false },
  runtime: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}
): Promise<AnalysisResult> {
  const outcome = await analyzeWithHybridCascadeDetailed(rawRequest, options, config, runtime);
  return outcome.result;
}
