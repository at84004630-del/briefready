import type {
  HybridRelayModel,
  HybridRelayRequest,
  HybridRelayResponse,
} from '../../src/shared/relayTypes';
import { getClientIp, jsonResponse, readJsonBody } from './httpUtils.js';
import {
  buildHybridExtractionPrompt,
  extractClaimsFromApiResponse,
  resolveGroqModel,
  VALID_DOMAINS,
  VALID_HYBRID_MODELS,
} from './hybridPrompt.js';
import { createRateLimiter, rateLimitResponse, type RateLimiter } from './rateLimiter.js';

const MAX_HYBRID_BODY_BYTES = 24_576;
const MAX_REQUEST_CHARS = 12_000;
const UPSTREAM_TIMEOUT_MS = 9_000;
const GROQ_CHAT_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const GEMINI_INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1/interactions';

const defaultHybridLimiter = createRateLimiter({ limit: 15, windowMs: 60_000 });

export interface HybridRelayDeps {
  groqApiKey?: string;
  apiKey?: string;
  endpointUrl?: string;
  modelOverride?: string;
  fetchImpl?: typeof fetch;
  rateLimiter?: RateLimiter;
}

type ProviderConfig =
  | { provider: 'groq'; apiKey: string; endpoint: string; modelUsed: string }
  | { provider: 'gemini'; apiKey: string; endpoint: string; modelUsed: string };

function resolveAiProvider(
  requestedModel: string | undefined,
  deps: HybridRelayDeps
): ProviderConfig | null {
  // Explicit unit-test override via deps.apiKey takes precedence when deps.groqApiKey is unset
  if (deps.apiKey?.trim() && !deps.groqApiKey?.trim()) {
    return {
      provider: 'gemini',
      apiKey: deps.apiKey.trim(),
      endpoint:
        deps.endpointUrl?.trim() ||
        process.env.GEMINI_INTERACTIONS_URL?.trim() ||
        GEMINI_INTERACTIONS_ENDPOINT,
      modelUsed:
        deps.modelOverride?.trim() ||
        process.env.GEMINI_HYBRID_MODEL?.trim() ||
        (requestedModel && VALID_HYBRID_MODELS.has(requestedModel as HybridRelayModel)
          ? requestedModel
          : 'gemini-4-hydrogen'),
    };
  }

  const groqKey = deps.groqApiKey?.trim() || process.env.GROQ_API_KEY?.trim() || '';
  if (groqKey) {
    return {
      provider: 'groq',
      apiKey: groqKey,
      endpoint: deps.endpointUrl?.trim() || process.env.GROQ_API_URL?.trim() || GROQ_CHAT_ENDPOINT,
      modelUsed:
        deps.modelOverride?.trim() ||
        process.env.GROQ_HYBRID_MODEL?.trim() ||
        resolveGroqModel(requestedModel),
    };
  }

  const geminiKey =
    deps.apiKey?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    '';
  if (geminiKey) {
    return {
      provider: 'gemini',
      apiKey: geminiKey,
      endpoint:
        deps.endpointUrl?.trim() ||
        process.env.GEMINI_INTERACTIONS_URL?.trim() ||
        GEMINI_INTERACTIONS_ENDPOINT,
      modelUsed:
        deps.modelOverride?.trim() ||
        process.env.GEMINI_HYBRID_MODEL?.trim() ||
        (requestedModel && VALID_HYBRID_MODELS.has(requestedModel as HybridRelayModel)
          ? requestedModel
          : 'gemini-4-hydrogen'),
    };
  }

  return null;
}

/** Handles POST /api/analyze-hybrid using Groq or Gemini server keys with zero prompt storage. */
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

  const resolved = resolveAiProvider(requestedModel, deps);
  if (!resolved) {
    return jsonResponse(
      {
        error:
          'Hosted Hybrid AI is not configured on this server (missing GROQ_API_KEY / GEMINI_API_KEY). Falling back to deterministic audit.',
      },
      503
    );
  }

  const prompt = buildHybridExtractionPrompt(text, domain);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const startedAt = Date.now();

  try {
    const headers: Record<string, string> =
      resolved.provider === 'groq'
        ? {
            'Content-Type': 'application/json',
            'User-Agent': 'BriefReady-Relay/1.0',
            Authorization: `Bearer ${resolved.apiKey}`,
          }
        : {
            'Content-Type': 'application/json',
            'x-goog-api-key': resolved.apiKey,
          };

    const requestPayload =
      resolved.provider === 'groq'
        ? {
            model: resolved.modelUsed,
            messages: [
              {
                role: 'system',
                content:
                  'Return strict JSON with a "claims" array. Never invent unquoted facts or alter quoted spans.',
              },
              { role: 'user', content: prompt },
            ],
            response_format: { type: 'json_object' },
            temperature: 0.1,
            max_tokens: 2400,
          }
        : {
            model: resolved.modelUsed,
            input: prompt,
            store: false,
            response_mime_type: 'application/json',
            generation_config: {
              max_output_tokens: 1500,
              temperature: 0.1,
            },
          };

    const upstream = await fetchImpl(resolved.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestPayload),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (upstream.status === 429) {
      return jsonResponse(
        { error: 'AI upstream capacity reached. Retrying shortly.' },
        429,
        { 'Retry-After': '15' }
      );
    }

    if (!upstream.ok) {
      return jsonResponse(
        {
          error: `Hosted AI inference unavailable (HTTP ${upstream.status}). Deterministic audit remains active.`,
        },
        502
      );
    }

    const upstreamJson = await upstream.json();
    const claims = extractClaimsFromApiResponse(upstreamJson);
    const payload: HybridRelayResponse = {
      ok: true,
      claims,
      modelUsed: resolved.modelUsed,
      latencyMs: Date.now() - startedAt,
    };

    return jsonResponse(payload, 200, {
      'X-RateLimit-Limit': String(limitRes.limit),
      'X-RateLimit-Remaining': String(limitRes.remaining),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && /abort|timeout/i.test(err.name + ' ' + err.message);
    return jsonResponse(
      {
        error: isTimeout
          ? 'Hosted AI request timed out. Using deterministic audit.'
          : 'Unable to reach hosted AI service. Using deterministic audit.',
      },
      isTimeout ? 504 : 502
    );
  }
}
