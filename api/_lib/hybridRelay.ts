import type { HybridRelayRequest, HybridRelayResponse } from '../../src/shared/relayTypes';
import { getClientIp, jsonResponse, readJsonBody } from './httpUtils.js';
import {
  buildGeminiGenerateEndpoint,
  buildHybridExtractionPrompt,
  extractClaimsFromApiResponse,
  isGroqPreferredModel,
  resolveGeminiModel,
  resolveGroqModel,
  VALID_DOMAINS,
} from './hybridPrompt.js';
import { createRateLimiter, rateLimitResponse, type RateLimiter } from './rateLimiter.js';

const MAX_HYBRID_BODY_BYTES = 24_576;
const MAX_REQUEST_CHARS = 12_000;
const UPSTREAM_TIMEOUT_MS = 9_000;
const PRIMARY_WITH_FALLBACK_TIMEOUT_MS = 5_500;
const GROQ_CHAT_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

const defaultHybridLimiter = createRateLimiter({ limit: 15, windowMs: 60_000 });

export interface HybridRelayDeps {
  groqApiKey?: string;
  apiKey?: string;
  endpointUrl?: string;
  modelOverride?: string;
  fetchImpl?: typeof fetch;
  rateLimiter?: RateLimiter;
}

type ProviderTarget =
  | { provider: 'gemini'; apiKey: string; endpoint: string; modelUsed: string }
  | { provider: 'groq'; apiKey: string; endpoint: string; modelUsed: string };

function buildProviderChain(
  requestedModel: string | undefined,
  deps: HybridRelayDeps
): ProviderTarget[] {
  const groqKey = deps.groqApiKey?.trim() ?? process.env.GROQ_API_KEY?.trim() ?? '';
  const geminiKey =
    deps.apiKey?.trim() ??
    process.env.GEMINI_API_KEY?.trim() ??
    process.env.GOOGLE_API_KEY?.trim() ??
    '';

  const geminiModel = deps.modelOverride?.trim() || resolveGeminiModel(requestedModel);
  const geminiTarget: ProviderTarget | null = geminiKey
    ? {
        provider: 'gemini',
        apiKey: geminiKey,
        endpoint: deps.endpointUrl?.trim() || buildGeminiGenerateEndpoint(geminiModel),
        modelUsed: geminiModel,
      }
    : null;

  const groqModel = deps.modelOverride?.trim() || resolveGroqModel(requestedModel);
  const groqTarget: ProviderTarget | null = groqKey
    ? {
        provider: 'groq',
        apiKey: groqKey,
        endpoint: deps.endpointUrl?.trim() || process.env.GROQ_API_URL?.trim() || GROQ_CHAT_ENDPOINT,
        modelUsed: groqModel,
      }
    : null;

  // In unit tests passing explicit apiKey without explicit groqApiKey, honor test isolation first
  if (deps.apiKey?.trim() && !deps.groqApiKey?.trim()) {
    return geminiTarget ? [geminiTarget] : [];
  }
  if (deps.groqApiKey?.trim() && !deps.apiKey?.trim()) {
    return groqTarget ? [groqTarget] : [];
  }

  const preferGroq = isGroqPreferredModel(requestedModel);
  const ordered = preferGroq ? [groqTarget, geminiTarget] : [geminiTarget, groqTarget];
  return ordered.filter((t): t is ProviderTarget => t !== null);
}

async function invokeUpstreamProvider(
  target: ProviderTarget,
  prompt: string,
  fetchImpl: typeof fetch,
  timeoutMs = UPSTREAM_TIMEOUT_MS
): Promise<
  | { ok: true; claims: ReturnType<typeof extractClaimsFromApiResponse>; modelUsed: string }
  | { ok: false; status: number; isTimeout: boolean; error: string }
> {
  const isGptOss = target.provider === 'groq' && target.modelUsed.startsWith('openai/gpt-oss');
  const headers: Record<string, string> =
    target.provider === 'groq'
      ? {
          'Content-Type': 'application/json',
          'User-Agent': 'BriefReady-Relay/1.0',
          Authorization: `Bearer ${target.apiKey}`,
        }
      : {
          'Content-Type': 'application/json',
          'x-goog-api-key': target.apiKey,
        };

  const geminiGenConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    temperature: 0.1,
    maxOutputTokens: 2400,
  };
  if (target.provider === 'gemini' && !target.modelUsed.includes('2.5-pro')) {
    geminiGenConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const requestBody =
    target.provider === 'groq'
      ? {
          model: target.modelUsed,
          messages: [
            {
              role: 'system',
              content:
                'Return strict JSON with a "claims" array. Never invent unquoted facts or alter quoted spans.',
            },
            { role: 'user', content: prompt },
          ],
          response_format: { type: 'json_object' },
          ...(isGptOss ? { reasoning_effort: 'low' } : {}),
          temperature: 0.1,
          max_tokens: 4096,
        }
      : {
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: geminiGenConfig,
        };

  try {
    const upstream = await fetchImpl(target.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!upstream.ok) {
      return {
        ok: false,
        status: upstream.status,
        isTimeout: false,
        error: `Hosted AI inference unavailable (HTTP ${upstream.status}). Deterministic audit remains active.`,
      };
    }

    const upstreamJson = await upstream.json();
    return {
      ok: true,
      claims: extractClaimsFromApiResponse(upstreamJson),
      modelUsed: target.modelUsed,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && /abort|timeout/i.test(err.name + ' ' + err.message);
    return {
      ok: false,
      status: isTimeout ? 504 : 502,
      isTimeout,
      error: isTimeout
        ? 'Hosted AI request timed out. Using deterministic audit.'
        : 'Unable to reach hosted AI service. Using deterministic audit.',
    };
  }
}

/** Handles POST /api/analyze-hybrid using Gemini v1beta / Groq keys with automatic failover. */
export async function handleAnalyzeHybridRequest(
  request: Request,
  deps: HybridRelayDeps = {}
): Promise<Response> {
  const limiter = deps.rateLimiter ?? defaultHybridLimiter;
  const limitRes = limiter.check(getClientIp(request));
  if (!limitRes.allowed) {
    return rateLimitResponse(limitRes, 'Hybrid AI');
  }

  const parsedBody = await readJsonBody(request, MAX_HYBRID_BODY_BYTES);
  if (!parsedBody.ok) {
    return jsonResponse({ error: parsedBody.error }, parsedBody.status);
  }

  const data = parsedBody.data as Partial<HybridRelayRequest> | null;
  const text = typeof data?.text === 'string' ? data.text.trim() : '';
  const domain = data?.domain;
  const requestedModel = typeof data?.model === 'string' ? data.model : undefined;

  if (!text) {
    return jsonResponse({ error: 'Client text cannot be empty.' }, 400);
  }
  if (text.length > MAX_REQUEST_CHARS) {
    return jsonResponse(
      { error: `Request exceeds ${MAX_REQUEST_CHARS.toLocaleString()} character limit.` },
      413
    );
  }
  if (!domain || !VALID_DOMAINS.has(domain)) {
    return jsonResponse({ error: 'Invalid domain rubric.' }, 400);
  }

  const chain = buildProviderChain(requestedModel, deps);
  if (chain.length === 0) {
    return jsonResponse(
      {
        error:
          'Hosted Hybrid AI is not configured on this server (missing GEMINI_API_KEY / GROQ_API_KEY). Falling back to deterministic audit.',
      },
      503
    );
  }

  const prompt = buildHybridExtractionPrompt(text, domain);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const startedAt = Date.now();
  let lastFailure: { status: number; isTimeout: boolean; error: string } | null = null;

  for (let i = 0; i < chain.length; i++) {
    const target = chain[i];
    const hasNext = i < chain.length - 1;
    const perTargetTimeout = hasNext ? PRIMARY_WITH_FALLBACK_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS;
    const attempt = await invokeUpstreamProvider(target, prompt, fetchImpl, perTargetTimeout);
    if (attempt.ok) {
      const payload: HybridRelayResponse = {
        ok: true,
        claims: attempt.claims,
        modelUsed: attempt.modelUsed,
        latencyMs: Date.now() - startedAt,
      };
      return jsonResponse(payload, 200, {
        'X-RateLimit-Limit': String(limitRes.limit),
        'X-RateLimit-Remaining': String(limitRes.remaining),
      });
    }
    lastFailure = attempt;
  }

  if (lastFailure?.status === 429) {
    return jsonResponse(
      { error: 'AI upstream capacity reached. Retrying shortly.' },
      429,
      { 'Retry-After': '15' }
    );
  }

  return jsonResponse(
    { error: lastFailure?.error || 'Hosted AI unavailable. Deterministic audit remains active.' },
    lastFailure?.isTimeout ? 504 : 502
  );
}
