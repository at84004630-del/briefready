import type { DomainPackKey, FindingCategory, RequirementStatus } from '../../src/engine/types';
import type { HybridCandidateClaim, HybridRelayModel } from '../../src/shared/relayTypes';

const VALID_STATUSES = new Set<RequirementStatus>(['Confirmed', 'Unclear', 'OutOfScope', 'Missing']);
const VALID_CATEGORIES = new Set<FindingCategory>([
  'Deliverable',
  'Feature',
  'Constraint',
  'Timeline',
  'Responsibility',
  'AudienceGoal',
  'Exclusion',
  'Decision',
]);

export const VALID_HYBRID_MODELS = new Set<HybridRelayModel>([
  'balanced',
  'complex',
  'fast',
  'groq',
  'groq-120b',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-3.5-flash',
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'gemini-4-hydrogen',
  'gemini-4-argon',
  'gemini-3.5-flash-lite',
]);

/** Maps friendly UI presets or explicit model IDs to active Groq production model identifiers. */
export function resolveGroqModel(requestedModel?: string): string {
  if (
    requestedModel === 'complex' ||
    requestedModel === 'groq-120b' ||
    requestedModel === 'gemini-4-argon' ||
    requestedModel === 'openai/gpt-oss-120b'
  ) {
    return 'openai/gpt-oss-120b';
  }
  if (requestedModel === 'qwen/qwen3.8-27b') {
    return 'qwen/qwen3.8-27b';
  }
  return 'openai/gpt-oss-20b';
}

/** Maps friendly UI presets or explicit model IDs to active Gemini v1beta generateContent models. */
export function resolveGeminiModel(requestedModel?: string): string {
  if (
    requestedModel === 'complex' ||
    requestedModel === 'gemini-2.5-pro' ||
    requestedModel === 'gemini-4-argon'
  ) {
    return 'gemini-2.5-pro';
  }
  if (requestedModel === 'fast' || requestedModel === 'gemini-3.5-flash-lite') {
    return 'gemini-3.5-flash-lite';
  }
  if (requestedModel === 'gemini-3.5-flash') {
    return 'gemini-3.5-flash';
  }
  return 'gemini-2.5-flash';
}

/** Returns true if the preset explicitly prefers Groq ahead of Gemini. */
export function isGroqPreferredModel(requestedModel?: string): boolean {
  return Boolean(
    requestedModel &&
      (requestedModel === 'groq' ||
        requestedModel === 'groq-120b' ||
        requestedModel.startsWith('openai/') ||
        requestedModel.startsWith('qwen/') ||
        requestedModel.startsWith('llama-'))
  );
}

/** Builds the live Gemini REST v1beta generateContent URL for a given model. */
export function buildGeminiGenerateEndpoint(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
}

export const VALID_DOMAINS = new Set<DomainPackKey>([
  'website',
  'saas',
  'ecommerce',
  'internal_tool',
]);

/** Builds the strict extraction prompt requiring exact verbatim client quotes for every claim. */
export function buildHybridExtractionPrompt(redactedText: string, domain: DomainPackKey): string {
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

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/** Validates and normalizes candidate AI claims extracted from an LLM or relay payload. */
export function sanitizeCandidateClaims(rawClaims: unknown[]): HybridCandidateClaim[] {
  const out: HybridCandidateClaim[] = [];
  for (const item of rawClaims) {
    if (!isRecord(item)) continue;
    const status =
      typeof item.status === 'string' && VALID_STATUSES.has(item.status as RequirementStatus)
        ? (item.status as RequirementStatus)
        : null;
    const category =
      typeof item.category === 'string' && VALID_CATEGORIES.has(item.category as FindingCategory)
        ? (item.category as FindingCategory)
        : null;
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 180) : '';
    const detail = typeof item.detail === 'string' ? item.detail.trim().slice(0, 420) : '';
    const quote =
      typeof item.exact_verbatim_quote === 'string'
        ? item.exact_verbatim_quote
        : item.exact_verbatim_quote === null
          ? null
          : '';

    if (!status || !category || !title || !detail || quote === '') continue;

    out.push({
      status,
      category,
      title,
      detail,
      exact_verbatim_quote: quote,
      decisionKey:
        typeof item.decisionKey === 'string'
          ? (item.decisionKey as HybridCandidateClaim['decisionKey'])
          : undefined,
      suggestedQuestion:
        typeof item.suggestedQuestion === 'string'
          ? item.suggestedQuestion.trim().slice(0, 260)
          : undefined,
      priority:
        item.priority === 'P1' || item.priority === 'P2' || item.priority === 'P3'
          ? item.priority
          : undefined,
    });
  }
  return out.slice(0, 40);
}

/** Extracts candidate claims from Gemini Interactions, generateContent, or BriefReady relay payloads. */
export function extractClaimsFromApiResponse(data: unknown): HybridCandidateClaim[] {
  if (!isRecord(data)) return [];

  if (Array.isArray(data.claims)) {
    return sanitizeCandidateClaims(data.claims);
  }

  let rawJsonText = '';
  if (typeof data.output_text === 'string') {
    rawJsonText = data.output_text;
  } else if (Array.isArray(data.steps)) {
    for (const step of data.steps) {
      if (isRecord(step) && step.type === 'model_output' && Array.isArray(step.content)) {
        const textPart = step.content.find(
          (c) => isRecord(c) && c.type === 'text' && typeof c.text === 'string'
        ) as { text?: string } | undefined;
        if (textPart?.text) rawJsonText = textPart.text;
      }
    }
  } else if (Array.isArray(data.candidates) && isRecord(data.candidates[0])) {
    const content = data.candidates[0].content;
    if (isRecord(content) && Array.isArray(content.parts) && isRecord(content.parts[0])) {
      const text = content.parts[0].text;
      if (typeof text === 'string') rawJsonText = text;
    }
  } else if (Array.isArray(data.choices) && isRecord(data.choices[0])) {
    const message = data.choices[0].message;
    if (isRecord(message) && typeof message.content === 'string') {
      rawJsonText = message.content;
    }
  }

  if (!rawJsonText.trim()) return [];

  try {
    const cleaned = rawJsonText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as { claims?: unknown[] };
    return Array.isArray(parsed?.claims) ? sanitizeCandidateClaims(parsed.claims) : [];
  } catch {
    return [];
  }
}
