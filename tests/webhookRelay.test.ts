import { describe, expect, it } from 'vitest';
import { analyzeProjectRequest } from '../src/engine/analyzer';
import { exportWebhookPayload } from '../src/engine/exporters';
import { pushWebhookViaRelay, RelayApiError } from '../src/services/relayApi';
import { createRateLimiter } from '../api/_lib/rateLimiter';
import {
  detectWebhookProvider,
  handleWebhookPushRequest,
  isBlockedIp,
  validateWebhookUrl,
} from '../api/_lib/webhookRelay';

function makeJsonReq(body: unknown, ip = '198.51.100.10'): Request {
  return new Request('https://briefready.example.com/api/webhook-push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify(body),
  });
}

describe('Zero-CORS Webhook Relay (/api/webhook-push)', () => {
  const sampleRes = analyzeProjectRequest(
    'We need a 5-page marketing website for our dental clinic by April 18, 2026 under $4,500. Do NOT include WordPress. Contact Maya at maya@clinic.org.'
  );
  const samplePackage = exportWebhookPayload(sampleRes, null);

  it('enriches webhook payload with confirmedRequirements, tbcRisks, and openQuestions', () => {
    expect(Array.isArray(samplePackage.confirmedRequirements)).toBe(true);
    expect(samplePackage.confirmedRequirements.length).toBeGreaterThan(0);
    expect(Array.isArray(samplePackage.tbcRisks.missingDecisions)).toBe(true);
    expect(Array.isArray(samplePackage.tbcRisks.unsettledFields)).toBe(true);
    expect(Array.isArray(samplePackage.openQuestions)).toBe(true);
  });

  it('blocks SSRF vectors: non-HTTPS, credentials, localhost, private/metadata IPs, and mapped IPv6', async () => {
    expect(isBlockedIp('127.0.0.1')).toBe(true);
    expect(isBlockedIp('10.12.0.5')).toBe(true);
    expect(isBlockedIp('172.16.4.2')).toBe(true);
    expect(isBlockedIp('192.168.1.40')).toBe(true);
    expect(isBlockedIp('169.254.169.254')).toBe(true);
    expect(isBlockedIp('::1')).toBe(true);
    expect(isBlockedIp('fe80::1')).toBe(true);
    expect(isBlockedIp('febf::1234')).toBe(true);
    expect(isBlockedIp('fc00::1')).toBe(true);
    expect(isBlockedIp('ff02::1')).toBe(true);
    expect(isBlockedIp('::ffff:7f00:1')).toBe(true);
    expect(isBlockedIp('::ffff:a9fe:a9fe')).toBe(true);
    expect(isBlockedIp('8.8.8.8')).toBe(false);

    const blockedUrls = [
      'http://hooks.slack.com/services/T00/B00/XX',
      'https://hooks.slack.com:8443/services/T00/B00/XX',
      'https://user:pass@hooks.slack.com/services/T00/B00/XX',
      'https://localhost/webhook',
      'https://127.0.0.1:8443/hook',
      'https://169.254.169.254/latest/meta-data/',
      'https://[::ffff:7f00:1]/admin',
      'https://[febf::1]/admin',
      'https://internal.service.local/hook',
    ];

    for (const url of blockedUrls) {
      const check = await validateWebhookUrl(url);
      expect(check.ok, `Expected SSRF block for ${url}`).toBe(false);
    }

    // Also block public-looking host resolving via DNS to private IP
    const dnsSpoof = await validateWebhookUrl('https://evil-rebind.example.com/hook', async () => [
      { address: '10.0.0.8', family: 4 },
    ]);
    expect(dnsSpoof.ok).toBe(false);
  });

  it('detects Slack/Zapier/n8n/Linear providers and formats Slack Block Kit payload', async () => {
    expect(detectWebhookProvider(new URL('https://hooks.slack.com/services/T/B/X'))).toBe('slack');
    expect(detectWebhookProvider(new URL('https://hooks.zapier.com/hooks/catch/123/abc/'))).toBe('zapier');
    expect(detectWebhookProvider(new URL('https://workflow.company.com/webhook/brief'))).toBe('n8n');
    expect(detectWebhookProvider(new URL('https://api.linear.app/graphql'))).toBe('linear');

    let capturedBody = '';
    const res = await handleWebhookPushRequest(
      makeJsonReq({
        targetUrl: 'https://hooks.slack.com/services/T000/B000/SECRET',
        payload: samplePackage,
      }),
      {
        lookupHost: async () => [{ address: '54.230.10.20', family: 4 }],
        fetchImpl: async (_input, init) => {
          capturedBody = String(init?.body ?? '');
          return new Response('ok', { status: 200 });
        },
        rateLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      }
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.provider).toBe('slack');

    const sent = JSON.parse(capturedBody);
    expect(typeof sent.text).toBe('string');
    expect(Array.isArray(sent.blocks)).toBe(true);
    expect(sent.text).toContain('Confirmed Requirements');
  });

  it('delivers structured JSON to Zapier/n8n and blocks 3xx redirects', async () => {
    let forwardedJson: Record<string, unknown> = {};
    const okRes = await handleWebhookPushRequest(
      makeJsonReq({
        targetUrl: 'https://hooks.zapier.com/hooks/catch/999/xyz/',
        payload: samplePackage,
      }),
      {
        lookupHost: async () => [{ address: '52.20.10.15', family: 4 }],
        fetchImpl: async (_input, init) => {
          forwardedJson = JSON.parse(String(init?.body ?? '{}'));
          expect(init?.redirect).toBe('manual');
          return new Response(JSON.stringify({ status: 'success' }), { status: 200 });
        },
        rateLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      }
    );
    expect(okRes.status).toBe(200);
    expect(forwardedJson.tool).toBe('BriefReady');
    expect(Array.isArray(forwardedJson.confirmedRequirements)).toBe(true);
    expect(Array.isArray(forwardedJson.openQuestions)).toBe(true);

    // 3xx redirect blocked
    const redirectRes = await handleWebhookPushRequest(
      makeJsonReq({
        targetUrl: 'https://hooks.zapier.com/hooks/catch/999/redirect/',
        payload: samplePackage,
      }),
      {
        lookupHost: async () => [{ address: '52.20.10.15', family: 4 }],
        fetchImpl: async () =>
          new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/' } }),
        rateLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      }
    );
    expect(redirectRes.status).toBe(400);
  });

  it('requires API key + Team ID for direct Linear GraphQL push and formats issueCreate when provided', async () => {
    const missingAuth = await handleWebhookPushRequest(
      makeJsonReq({
        targetUrl: 'https://api.linear.app/graphql',
        payload: samplePackage,
      }),
      {
        lookupHost: async () => [{ address: '104.18.10.20', family: 4 }],
        rateLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      }
    );
    expect(missingAuth.status).toBe(400);

    let linearHeaders: HeadersInit | undefined;
    let linearBody = '';
    const withAuth = await handleWebhookPushRequest(
      makeJsonReq({
        targetUrl: 'https://api.linear.app/graphql',
        payload: samplePackage,
        authToken: 'lin_api_test_token',
        linearTeamId: 'team_abc123',
      }),
      {
        lookupHost: async () => [{ address: '104.18.10.20', family: 4 }],
        fetchImpl: async (_input, init) => {
          linearHeaders = init?.headers;
          linearBody = String(init?.body ?? '');
          return new Response(JSON.stringify({ data: { issueCreate: { success: true } } }), {
            status: 200,
          });
        },
        rateLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      }
    );
    expect(withAuth.status).toBe(200);
    expect((linearHeaders as Record<string, string>).Authorization).toBe('lin_api_test_token');
    expect(linearBody).toContain('issueCreate');
    expect(linearBody).toContain('team_abc123');
  });

  it('enforces per-IP rate limiting (429 + Retry-After) and sanitizes upstream HTTP errors', async () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
    const mockFetch: typeof fetch = async () => new Response('Server error details', { status: 500 });
    const lookupHost = async () => [{ address: '54.230.10.20', family: 4 }];

    const r1 = await handleWebhookPushRequest(
      makeJsonReq({ targetUrl: 'https://hooks.zapier.com/hooks/catch/1/a', payload: samplePackage }),
      { lookupHost, fetchImpl: mockFetch, rateLimiter: limiter }
    );
    expect(r1.status).toBe(502);

    const r2 = await handleWebhookPushRequest(
      makeJsonReq({ targetUrl: 'https://hooks.zapier.com/hooks/catch/1/a', payload: samplePackage }),
      { lookupHost, fetchImpl: mockFetch, rateLimiter: limiter }
    );
    expect(r2.status).toBe(502);

    const r3 = await handleWebhookPushRequest(
      makeJsonReq({ targetUrl: 'https://hooks.zapier.com/hooks/catch/1/a', payload: samplePackage }),
      { lookupHost, fetchImpl: mockFetch, rateLimiter: limiter }
    );
    expect(r3.status).toBe(429);
    expect(r3.headers.get('Retry-After')).toBeTruthy();
  });

  it('formats Discord embeds, forwards Bearer tokens for custom endpoints, handles timeouts (504), and wires pushWebhookViaRelay errors cleanly', async () => {
    const lookupHost = async () => [{ address: '54.230.10.20', family: 4 }];
    let discordBody = '';
    const discordRes = await handleWebhookPushRequest(
      makeJsonReq({
        targetUrl: 'https://discord.com/api/webhooks/12345/abcdef',
        payload: samplePackage,
        isTest: true,
      }),
      {
        lookupHost,
        fetchImpl: async (_url, init) => {
          discordBody = String(init?.body ?? '');
          return new Response(null, { status: 204 });
        },
        rateLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      }
    );
    expect(discordRes.status).toBe(200);
    const discordParsed = JSON.parse(discordBody);
    expect(discordParsed.content).toContain('[TEST]');
    expect(Array.isArray(discordParsed.embeds)).toBe(true);

    let customAuth = '';
    const relayOk = await pushWebhookViaRelay(
      {
        targetUrl: 'https://automation.partner.example/briefready',
        payload: samplePackage,
        authToken: 'custom-secret-token',
      },
      async (url, init) => {
        expect(url).toBe('/api/webhook-push');
        return handleWebhookPushRequest(
          new Request('https://briefready.example.com/api/webhook-push', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
            body: String(init?.body ?? ''),
          }),
          {
            lookupHost,
            fetchImpl: async (_u, upInit) => {
              customAuth = (upInit?.headers as Record<string, string>).Authorization;
              return new Response('accepted', { status: 202 });
            },
            rateLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
          }
        );
      }
    );
    expect(relayOk.ok).toBe(true);
    expect(relayOk.provider).toBe('generic');
    expect(customAuth).toBe('Bearer custom-secret-token');

    // Timeout -> 504 -> RelayApiError
    await expect(
      pushWebhookViaRelay(
        {
          targetUrl: 'https://hooks.n8n.cloud/webhook/test',
          payload: samplePackage,
        },
        async (_url, init) =>
          handleWebhookPushRequest(
            new Request('https://briefready.example.com/api/webhook-push', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.6' },
              body: String(init?.body ?? ''),
            }),
            {
              lookupHost,
              fetchImpl: async () => {
                const err = new Error('The operation aborted due to timeout');
                err.name = 'TimeoutError';
                throw err;
              },
              rateLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
            }
          )
      )
    ).rejects.toMatchObject({ name: 'RelayApiError', status: 504 });
    expect(RelayApiError).toBeDefined();
  });
});
