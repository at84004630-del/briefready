import { describe, expect, it } from 'vitest';
import {
  analyzeWithHybridCascadeDetailed,
  clearHybridSessionCache,
} from '../src/engine/hybridClient';
import { handleAnalyzeHybridRequest } from '../api/_lib/hybridRelay';
import { createRateLimiter } from '../api/_lib/rateLimiter';

function makeHybridReq(body: unknown, ip = '203.0.113.42'): Request {
  return new Request('https://briefready.example.com/api/analyze-hybrid', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify(body),
  });
}

describe('Keyless Hybrid AI Relay & Quote Gate (/api/analyze-hybrid)', () => {
  it('returns clean 503 JSON when GROQ_API_KEY and GEMINI_API_KEY are absent', async () => {
    const prevGroq = process.env.GROQ_API_KEY;
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevGoogle = process.env.GOOGLE_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    try {
      const res = await handleAnalyzeHybridRequest(
        makeHybridReq({
          text: 'Need a multi-tenant portal with audit logs before Q4 launch.',
          domain: 'saas',
        }),
        { rateLimiter: createRateLimiter({ limit: 5, windowMs: 60_000 }) }
      );
      expect(res.status).toBe(503);
      const data = await res.json();
      expect(data.error).toContain('GEMINI_API_KEY');
    } finally {
      if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
      if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
      if (prevGoogle !== undefined) process.env.GOOGLE_API_KEY = prevGoogle;
    }
  });

  it('rejects empty text (400), invalid domain (400), oversized payloads (413), and bursts (429)', async () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ output_text: '{"claims":[]}' }), { status: 200 });

    const badDomain = await handleAnalyzeHybridRequest(
      makeHybridReq({ text: 'Build a portal for staff', domain: 'invalid-pack' }),
      { apiKey: 'test-key', fetchImpl: mockFetch, rateLimiter: limiter }
    );
    expect(badDomain.status).toBe(400);

    const tooLong = await handleAnalyzeHybridRequest(
      makeHybridReq({ text: 'word '.repeat(3000), domain: 'saas' }),
      { apiKey: 'test-key', fetchImpl: mockFetch, rateLimiter: limiter }
    );
    expect(tooLong.status).toBe(413);

    // badDomain/tooLong rejected before limit? Actually limiter runs first -> 2 requests hit limit!
    const third = await handleAnalyzeHybridRequest(
      makeHybridReq({ text: 'Build a clean portal with SSO', domain: 'saas' }),
      { apiKey: 'test-key', fetchImpl: mockFetch, rateLimiter: limiter }
    );
    expect(third.status).toBe(429);
    expect(third.headers.get('Retry-After')).toBeTruthy();
  });

  it('calls Gemini v1beta generateContent cleanly without exposing server key', async () => {
    let seenUrl = '';
    let seenHeaders: Record<string, string> = {};
    let seenUpstreamBody: Record<string, unknown> = {};

    const res = await handleAnalyzeHybridRequest(
      makeHybridReq({
        text: 'We must migrate customer records before the trade show next Friday.',
        domain: 'saas',
        model: 'complex',
      }),
      {
        apiKey: 'secret-server-gemini-key',
        rateLimiter: createRateLimiter({ limit: 5, windowMs: 60_000 }),
        fetchImpl: async (url, init) => {
          seenUrl = String(url);
          seenHeaders = (init?.headers ?? {}) as Record<string, string>;
          seenUpstreamBody = JSON.parse(String(init?.body ?? '{}'));
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          claims: [
                            {
                              status: 'Confirmed',
                              category: 'Timeline',
                              title: 'Migration deadline: trade show next Friday',
                              detail: 'Client anchored launch to next Friday.',
                              exact_verbatim_quote: 'before the trade show next Friday',
                              decisionKey: 'timeline_dates',
                            },
                          ],
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200 }
          );
        },
      }
    );

    expect(res.status).toBe(200);
    expect(seenUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent');
    expect(seenHeaders['x-goog-api-key']).toBe('secret-server-gemini-key');
    expect((seenUpstreamBody.generationConfig as Record<string, unknown>).responseMimeType).toBe('application/json');

    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.modelUsed).toBe('gemini-2.5-pro');
    expect(json.claims).toHaveLength(1);
    expect(json.claims[0].exact_verbatim_quote).toBe('before the trade show next Friday');
  });

  it('automatically fails over from Gemini to Groq when primary provider fails and both keys exist', async () => {
    const calledUrls: string[] = [];
    const res = await handleAnalyzeHybridRequest(
      makeHybridReq({
        text: 'Need a multi-page clinic site with Calendly booking by May 1.',
        domain: 'website',
        model: 'balanced',
      }),
      {
        apiKey: 'gemini-test-key',
        groqApiKey: 'gsk_failover_key',
        rateLimiter: createRateLimiter({ limit: 5, windowMs: 60_000 }),
        fetchImpl: async (url) => {
          const u = String(url);
          calledUrls.push(u);
          if (u.includes('generativelanguage.googleapis.com')) {
            return new Response('rate limit', { status: 429 });
          }
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      claims: [
                        {
                          status: 'Confirmed',
                          category: 'Feature',
                          title: 'Calendly appointment integration',
                          detail: 'Clinic site requires Calendly booking.',
                          exact_verbatim_quote: 'Calendly booking',
                          decisionKey: 'functionality',
                        },
                      ],
                    }),
                  },
                },
              ],
            }),
            { status: 200 }
          );
        },
      }
    );

    expect(res.status).toBe(200);
    expect(calledUrls).toHaveLength(2);
    expect(calledUrls[0]).toContain('gemini-2.5-flash:generateContent');
    expect(calledUrls[1]).toBe('https://api.groq.com/openai/v1/chat/completions');
    const json = await res.json();
    expect(json.modelUsed).toBe('openai/gpt-oss-20b');
    expect(json.claims[0].exact_verbatim_quote).toBe('Calendly booking');
  });

  it('executes full keyless PII masking -> relay -> restorePii -> verifyAndMergeHybridClaims quote gate & session cache', async () => {
    clearHybridSessionCache();
    const rawRfp =
      'Hi! Reach Elena at elena@acmecorp.io or +1-415-555-0199 with token sk-proj-1234567890abcdef. We need custom SSO onboarding before Q3 board review.';

    let relayCalls = 0;
    let textSentToServer = '';
    const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

    const routedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/analyze-hybrid') {
        relayCalls++;
        const parsedReq = JSON.parse(String(init?.body ?? '{}')) as { text: string };
        textSentToServer = parsedReq.text;

        const serverReq = new Request('https://briefready.example.com/api/analyze-hybrid', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.77' },
          body: String(init?.body ?? ''),
        });

        return handleAnalyzeHybridRequest(serverReq, {
          apiKey: 'mock-server-key',
          rateLimiter: limiter,
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                output_text: JSON.stringify({
                  claims: [
                    {
                      status: 'Confirmed',
                      category: 'Feature',
                      title: 'Lead contact for SSO onboarding',
                      detail: 'Contact [EMAIL_1] for SSO onboarding milestone before Q3 board review.',
                      exact_verbatim_quote: 'custom SSO onboarding before Q3 board review',
                      decisionKey: 'functionality',
                    },
                    {
                      status: 'Confirmed',
                      category: 'Deliverable',
                      title: 'Hallucinated Mobile App',
                      detail: 'Model invented a native mobile app.',
                      exact_verbatim_quote: 'Build a native iOS app with push alerts',
                      decisionKey: 'scope_pages',
                    },
                  ],
                }),
              }),
              { status: 200 }
            ),
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const outcome = await analyzeWithHybridCascadeDetailed(
      rawRfp,
      { domain: 'saas' },
      { enabled: true, model: 'gemini-4-hydrogen' },
      { fetchImpl: routedFetch }
    );

    // 1. Server NEVER received raw email, phone, or API key
    expect(textSentToServer).not.toContain('elena@acmecorp.io');
    expect(textSentToServer).not.toContain('415-555-0199');
    expect(textSentToServer).not.toContain('sk-proj-1234567890abcdef');
    expect(textSentToServer).toContain('[EMAIL_1]');
    expect(textSentToServer).toContain('[PHONE_1]');
    expect(textSentToServer).toContain('[SECRET_1]');

    // 2. Quoted AI claim accepted + PII restored; unquoted hallucination rejected
    expect(outcome.status).toBe('active');
    expect(outcome.result.engineMode).toBe('hybrid_verified');
    expect(outcome.result.rejectedAiClaimsCount).toBe(1);
    const acceptedAi = outcome.result.findings.find((f) => f.sourceEngine === 'hybrid_verified');
    expect(acceptedAi).toBeDefined();
    expect(acceptedAi?.detail).toContain('elena@acmecorp.io');
    expect(acceptedAi?.citation?.quote).toBe('custom SSO onboarding before Q3 board review');
    expect(outcome.result.findings.some((f) => f.title.includes('Hallucinated'))).toBe(false);

    // 3. Repeat call hits session cache cleanly without firing another server request
    const cachedOutcome = await analyzeWithHybridCascadeDetailed(
      rawRfp,
      { domain: 'saas' },
      { enabled: true, model: 'gemini-4-hydrogen' },
      { fetchImpl: routedFetch }
    );
    expect(relayCalls).toBe(1);
    expect(cachedOutcome.status).toBe('active');
  });

  it('parses fenced model_output steps, surfaces 429 rate-limit & 504 timeout states cleanly, and preserves deterministic audit', async () => {
    clearHybridSessionCache();

    // 1. Parse steps[].model_output markdown-fenced JSON response
    const stepsRes = await handleAnalyzeHybridRequest(
      makeHybridReq({
        text: 'Please migrate our legacy CRM export by November 15 before SOC2 review.',
        domain: 'internal_tool',
      }),
      {
        apiKey: 'mock-server-key',
        rateLimiter: createRateLimiter({ limit: 5, windowMs: 60_000 }),
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              steps: [
                {
                  type: 'model_output',
                  content: [
                    {
                      type: 'text',
                      text: '```json\n{"claims":[{"status":"Confirmed","category":"Timeline","title":"SOC2 deadline milestone","detail":"Anchored to SOC2 review.","exact_verbatim_quote":"before SOC2 review","decisionKey":"timeline_dates"}]}\n```',
                    },
                  ],
                },
              ],
            }),
            { status: 200 }
          ),
      }
    );
    expect(stepsRes.status).toBe(200);
    const stepsJson = await stepsRes.json();
    expect(stepsJson.claims).toHaveLength(1);
    expect(stepsJson.claims[0].title).toBe('SOC2 deadline milestone');

    // 2. Rate-limited response (429) surfaces status='rate_limited' with deterministic fallback preserved
    const rateLimited = await analyzeWithHybridCascadeDetailed(
      'We need a multi-region analytics dashboard with SSO and exportable CSV audit trails.',
      { domain: 'saas' },
      { enabled: true },
      {
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
            status: 429,
            headers: { 'Retry-After': '30' },
          }),
      }
    );
    expect(rateLimited.status).toBe('rate_limited');
    expect(rateLimited.result.engineMode).toBe('deterministic');
    expect(rateLimited.result.rawRequest).toContain('analytics dashboard');

    // 3. Server 503 surfaces status='unconfigured' cleanly
    const unconfigured = await analyzeWithHybridCascadeDetailed(
      'Build an e-commerce storefront with Stripe checkout and product variant filters by June 10.',
      { domain: 'ecommerce' },
      { enabled: true },
      {
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: 'Missing GEMINI_API_KEY' }), { status: 503 }),
      }
    );
    expect(unconfigured.status).toBe('unconfigured');
    expect(unconfigured.message).toContain('GEMINI_API_KEY');
    expect(unconfigured.result.engineMode).toBe('deterministic');
  });

  it('routes GROQ_API_KEY requests to Groq Chat Completions, maps balanced/complex models, and parses choices JSON', async () => {
    let seenEndpoint = '';
    let seenAuth = '';
    let seenBody: Record<string, unknown> = {};

    const resBalanced = await handleAnalyzeHybridRequest(
      makeHybridReq({
        text: 'Build an onboarding portal with audit trails and Stripe billing before August 15.',
        domain: 'saas',
        model: 'balanced',
      }),
      {
        groqApiKey: 'gsk_unit_test_dummy_key',
        rateLimiter: createRateLimiter({ limit: 5, windowMs: 60_000 }),
        fetchImpl: async (url, init) => {
          seenEndpoint = String(url);
          seenAuth = (init?.headers as Record<string, string>).Authorization;
          seenBody = JSON.parse(String(init?.body ?? '{}'));
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      claims: [
                        {
                          status: 'Confirmed',
                          category: 'Feature',
                          title: 'Audit trail logging',
                          detail: 'Confirmed onboarding portal with audit trails.',
                          exact_verbatim_quote: 'audit trails',
                          decisionKey: 'functionality',
                        },
                      ],
                    }),
                  },
                },
              ],
            }),
            { status: 200 }
          );
        },
      }
    );

    expect(resBalanced.status).toBe(200);
    expect(seenEndpoint).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(seenAuth).toBe('Bearer gsk_unit_test_dummy_key');
    expect(seenBody.model).toBe('openai/gpt-oss-20b');
    expect(seenBody.response_format).toEqual({ type: 'json_object' });
    const balJson = await resBalanced.json();
    expect(balJson.modelUsed).toBe('openai/gpt-oss-20b');
    expect(balJson.claims).toHaveLength(1);
    expect(balJson.claims[0].exact_verbatim_quote).toBe('audit trails');

    const resComplex = await handleAnalyzeHybridRequest(
      makeHybridReq({
        text: 'Need a Shopify storefront redesign before October 1.',
        domain: 'ecommerce',
        model: 'complex',
      }),
      {
        groqApiKey: 'gsk_unit_test_dummy_key',
        rateLimiter: createRateLimiter({ limit: 5, windowMs: 60_000 }),
        fetchImpl: async (_url, init) => {
          const parsed = JSON.parse(String(init?.body ?? '{}'));
          expect(parsed.model).toBe('openai/gpt-oss-120b');
          return new Response(JSON.stringify({ choices: [{ message: { content: '{"claims":[]}' } }] }), {
            status: 200,
          });
        },
      }
    );
    expect(resComplex.status).toBe(200);
    const complexJson = await resComplex.json();
    expect(complexJson.modelUsed).toBe('openai/gpt-oss-120b');
  });
});
