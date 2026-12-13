import type {
  HybridRelayModel,
  HybridRelayRequest,
  HybridRelayResponse,
} from '../../src/shared/relayTypes';
import { getClientIp, jsonResponse, readJsonBody } from './httpUtils.js';
import {
  buildHybridExtractionPrompt,
  extractClaimsFromApiResponse,
  VALID_DOMAINS,
  VALID_HYBRID_MODELS,
} from './hybridPrompt.js';
import { createRateLimiter, rateLimitResponse, type RateLimiter } from './rateLimiter.js';

const MAX_HYBRID_BODY_BYTES = 24_576;
const MAX_REQUEST_CHARS = 12_000;
const GEMINI_TIMEOUT_MS = 9_000;
const DEFAULT_INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1/interactions';

const defaultHybridLimiter = createRateLimiter({ limit: 15, windowMs: 60_000 });

export interface HybridRelayDeps {
  apiKey?: string;
  endpointUrl?: string;
  modelOverride?: string;
  fetchImpl?: typeof fetch;
  rateLimiter?: RateLimiter;
}

/** Handles POST /api/analyze-hybrid with rate limiting, server Gemini key lookup, and zero storage. */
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
  const requestedModel = data?.model;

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

  const apiKey =
    deps.apiKey?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    '';

  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'Hosted Hybrid AI is not configured on this server (missing GEMINI_API_KEY). Falling back to deterministic audit.',
      },
      503
    );
  }

  const modelUsed: string =
    deps.modelOverride?.trim() ||
    process.env.GEMINI_HYBRID_MODEL?.trim() ||
    (requestedModel && VALID_HYBRID_MODELS.has(requestedModel as HybridRelayModel)
      ? requestedModel
      : 'gemini-4-hydrogen');

  const endpoint =
    deps.endpointUrl?.trim() ||
    process.env.GEMINI_INTERACTIONS_URL?.trim() ||
    DEFAULT_INTERACTIONS_ENDPOINT;

  const prompt = buildHybridExtractionPrompt(text, domain);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const startedAt = Date.now();

  try {
    const upstream = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        model: modelUsed,
        input: prompt,
        store: false,
        response_mime_type: 'application/json',
        generation_config: {
          max_output_tokens: 1500,
          temperature: 0.1,
        },
      }),
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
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
      modelUsed,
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
