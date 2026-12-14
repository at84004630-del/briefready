import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type {
  BriefReadyWebhookPackage,
  WebhookProvider,
  WebhookPushRequest,
  WebhookPushResponse,
} from '../../src/shared/relayTypes';
import { getClientIp, jsonResponse, readJsonBody } from './httpUtils.js';
import { createRateLimiter, rateLimitResponse, type RateLimiter } from './rateLimiter.js';

const MAX_WEBHOOK_BODY_BYTES = 65_536;
const UPSTREAM_TIMEOUT_MS = 8_000;

const defaultWebhookLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

export interface DnsRecord {
  address: string;
  family: number;
}

export interface WebhookRelayDeps {
  lookupHost?: (hostname: string) => Promise<DnsRecord[]>;
  fetchImpl?: typeof fetch;
  rateLimiter?: RateLimiter;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8 ("this" network)
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local + cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function extractMappedIpv4FromIpv6(rawIp: string): string | null {
  const lower = rawIp.toLowerCase();
  if (!lower.startsWith('::ffff:')) return null;
  const suffix = lower.slice(7);
  if (suffix.includes('.')) return suffix;
  const hexGroups = suffix.split(':');
  if (hexGroups.length !== 2) return null;
  const hi = Number.parseInt(hexGroups[0], 16);
  const lo = Number.parseInt(hexGroups[1], 16);
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) return null;
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

/** Returns true if an IPv4 or IPv6 address belongs to a private, loopback, link-local, or reserved range. */
export function isBlockedIp(rawAddress: string): boolean {
  const cleaned = rawAddress.replace(/^\[|\]$/g, '').split('%')[0].trim().toLowerCase();
  const version = isIP(cleaned);
  if (version === 4) return isBlockedIpv4(cleaned);
  if (version !== 6) return true;

  if (cleaned === '::' || cleaned === '::1') return true;

  const firstGroup = cleaned.split(':')[0];
  if (firstGroup) {
    const word = Number.parseInt(firstGroup, 16);
    if (Number.isFinite(word)) {
      if ((word & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
      if ((word & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local address
      if ((word & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    }
  }

  const mappedV4 = extractMappedIpv4FromIpv6(cleaned);
  if (mappedV4) return isBlockedIpv4(mappedV4);

  return false;
}

const BLOCKED_HOSTNAME_PATTERNS = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /\.localdomain$/i,
  /^metadata\.google\.internal$/i,
];

/** Validates an outbound webhook URL against SSRF vectors (HTTPS-only, public DNS/IPs, port 443). */
export async function validateWebhookUrl(
  rawUrl: string,
  lookupHost: (hostname: string) => Promise<DnsRecord[]> = (h) => lookup(h, { all: true })
): Promise<{ ok: true; url: URL } | { ok: false; status: number; error: string }> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Webhook URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, status: 400, error: 'Invalid webhook URL format.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, status: 400, error: 'Webhook URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, status: 400, error: 'Webhook URL must not include embedded credentials.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, status: 400, error: 'Webhook URL must target standard HTTPS port 443.' };
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || BLOCKED_HOSTNAME_PATTERNS.some((re) => re.test(host))) {
    return { ok: false, status: 400, error: 'Blocked internal or local webhook host.' };
  }

  if (isIP(host) !== 0) {
    if (isBlockedIp(host)) {
      return { ok: false, status: 400, error: 'Blocked private or reserved IP webhook target.' };
    }
    return { ok: true, url: parsed };
  }

  let resolved: DnsRecord[];
  try {
    resolved = await lookupHost(host);
  } catch {
    return { ok: false, status: 400, error: `Could not resolve webhook hostname "${host}".` };
  }

  if (!Array.isArray(resolved) || resolved.length === 0) {
    return { ok: false, status: 400, error: `Webhook hostname "${host}" resolved to no addresses.` };
  }

  for (const record of resolved) {
    if (isBlockedIp(record.address)) {
      return { ok: false, status: 400, error: 'Blocked private or reserved destination IP.' };
    }
  }

  return { ok: true, url: parsed };
}

/** Identifies the target automation provider from the webhook URL. */
export function detectWebhookProvider(url: URL): WebhookProvider {
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();
  if (host === 'hooks.slack.com' || host === 'hooks.slack-gov.com') return 'slack';
  if ((host === 'discord.com' || host === 'discordapp.com') && path.includes('/api/webhooks/')) {
    return 'discord';
  }
  if (host === 'hooks.zapier.com') return 'zapier';
  if (host === 'api.linear.app' && path.startsWith('/graphql')) return 'linear';
  if (host.includes('n8n') || path.includes('/webhook')) return 'n8n';
  return 'generic';
}

function buildPlainAuditDigest(pkg: BriefReadyWebhookPackage, isTest = false): string {
  const readiness = pkg.readinessPct ?? 0;
  const settled = pkg.decisionsSettled ?? '0/9';
  const tbcRemaining = pkg.tbcFieldsRemaining ?? 0;
  const confirmedLines = (pkg.confirmedRequirements ?? [])
    .slice(0, 6)
    .map((c) => `- ${c.title} ("${c.quote}")`);
  const riskLines = [
    ...(pkg.tbcRisks?.contradictions ?? []).map((c) => `- Conflict: ${c.title}`),
    ...(pkg.tbcRisks?.missingDecisions ?? []).map((m) => `- Missing: ${m.topic}`),
    ...(pkg.tbcRisks?.unclearWording ?? []).map((u) => `- Unclear: "${u.phrase}"`),
  ].slice(0, 6);
  const questionLines = (pkg.openQuestions ?? [])
    .slice(0, 5)
    .map((q) => `- *${q.topic}:* ${q.question}`);

  const prefix = isTest ? '[TEST] ' : '';
  return [
    `*${prefix}BriefReady Scope Audit — ${pkg.brief?.title || 'Project Scope v1'}*`,
    `Readiness: ${readiness}% (${settled} checks) · Unsettled fields: ${tbcRemaining} · Baseline v1: ${pkg.baselineLocked ? 'Locked' : 'Draft'}`,
    confirmedLines.length ? `\n*Confirmed Requirements:*\n${confirmedLines.join('\n')}` : '',
    riskLines.length ? `\n*TBC Risks & Gaps:*\n${riskLines.join('\n')}` : '',
    questionLines.length ? `\n*Open Client Questions:*\n${questionLines.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Shapes the outbound HTTP headers & JSON body according to the target webhook provider. */
export function formatWebhookDelivery(
  provider: WebhookProvider,
  reqData: WebhookPushRequest
): { ok: true; headers: Record<string, string>; body: string } | { ok: false; status: number; error: string } {
  const { payload, authToken, linearTeamId, isTest } = reqData;
  const readiness = payload.readinessPct ?? 0;
  const settled = payload.decisionsSettled ?? '0/9';
  const tbcRemaining = payload.tbcFieldsRemaining ?? 0;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'User-Agent': 'BriefReady-Relay/1.0',
  };

  if (provider === 'slack') {
    const digest = buildPlainAuditDigest(payload, Boolean(isTest));
    return {
      ok: true,
      headers,
      body: JSON.stringify({
        text: digest,
        blocks: [
          {
            type: 'header',
            text: {
              type: 'plain_text',
              text: `${isTest ? '[TEST] ' : ''}BriefReady: ${(payload.brief?.title || 'Project Scope').slice(0, 110)}`,
            },
          },
          {
            type: 'section',
            fields: [
              { type: 'mrkdwn', text: `*Readiness:*\n${readiness}% (${settled})` },
              { type: 'mrkdwn', text: `*Baseline v1:*\n${payload.baselineLocked ? 'Locked' : 'Draft'} · ${tbcRemaining} TBC` },
            ],
          },
          {
            type: 'section',
            text: { type: 'mrkdwn', text: digest.slice(0, 2900) },
          },
        ],
      }),
    };
  }

  if (provider === 'discord') {
    const digest = buildPlainAuditDigest(payload, Boolean(isTest)).slice(0, 1800);
    return {
      ok: true,
      headers,
      body: JSON.stringify({
        content: `**${isTest ? '[TEST] ' : ''}BriefReady Audit — ${payload.brief?.title || 'Project Scope v1'}** (${readiness}% clear)`,
        embeds: [
          {
            title: payload.brief?.title || 'Project Scope v1',
            description: digest,
            color: payload.baselineLocked ? 0x034f46 : 0x3b5bdd,
          },
        ],
      }),
    };
  }

  if (provider === 'linear') {
    const token = authToken?.trim();
    const teamId = linearTeamId?.trim();
    if (!token || !teamId) {
      return {
        ok: false,
        status: 400,
        error:
          'Direct Linear GraphQL delivery requires an API token and Team ID in Webhook Settings (or paste a Zapier/n8n webhook bridge URL).',
      };
    }
    headers.Authorization = token;
    const mutation = `mutation BriefReadyIssue($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { id identifier url } } }`;
    return {
      ok: true,
      headers,
      body: JSON.stringify({
        query: mutation,
        variables: {
          input: {
            teamId,
            title: `[BriefReady ${payload.readinessPct}%] ${payload.brief?.title || 'Scope Audit'}`,
            description: buildPlainAuditDigest(payload),
          },
        },
      }),
    };
  }

  if (authToken?.trim()) {
    headers.Authorization = authToken.trim().startsWith('Bearer ')
      ? authToken.trim()
      : `Bearer ${authToken.trim()}`;
  }

  return {
    ok: true,
    headers,
    body: JSON.stringify(payload),
  };
}

/** Handles POST /api/webhook-push with rate limiting, SSRF checks, provider shaping, and safe errors. */
export async function handleWebhookPushRequest(
  request: Request,
  deps: WebhookRelayDeps = {}
): Promise<Response> {
  const limiter = deps.rateLimiter ?? defaultWebhookLimiter;
  const limitRes = limiter.check(getClientIp(request));
  if (!limitRes.allowed) {
    return rateLimitResponse(limitRes, 'Webhook relay');
  }

  const parsedBody = await readJsonBody(request, MAX_WEBHOOK_BODY_BYTES);
  if (!parsedBody.ok) {
    return jsonResponse({ error: parsedBody.error }, parsedBody.status);
  }

  const data = parsedBody.data as Partial<WebhookPushRequest> | null;
  if (!data || typeof data.targetUrl !== 'string' || !data.payload || typeof data.payload !== 'object') {
    return jsonResponse({ error: 'Missing targetUrl or webhook payload.' }, 400);
  }

  const validatedUrl = await validateWebhookUrl(data.targetUrl, deps.lookupHost);
  if (!validatedUrl.ok) {
    return jsonResponse({ error: validatedUrl.error }, validatedUrl.status);
  }

  const provider = detectWebhookProvider(validatedUrl.url);
  const formatted = formatWebhookDelivery(provider, {
    targetUrl: validatedUrl.url.toString(),
    payload: data.payload,
    authToken: typeof data.authToken === 'string' ? data.authToken : undefined,
    linearTeamId: typeof data.linearTeamId === 'string' ? data.linearTeamId : undefined,
    isTest: Boolean(data.isTest),
  });
  if (!formatted.ok) {
    return jsonResponse({ error: formatted.error }, formatted.status);
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  try {
    const upstream = await fetchImpl(validatedUrl.url.toString(), {
      method: 'POST',
      headers: formatted.headers,
      body: formatted.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      return jsonResponse(
        { error: 'Webhook endpoint attempted a redirect, which is blocked for security.' },
        400
      );
    }

    if (!upstream.ok) {
      return jsonResponse(
        {
          error: `Destination ${provider} webhook returned HTTP ${upstream.status}.`,
          upstreamStatus: upstream.status,
        },
        502
      );
    }

    const resBody: WebhookPushResponse = {
      ok: true,
      provider,
      upstreamStatus: upstream.status,
      deliveredAtIso: new Date().toISOString(),
    };
    return jsonResponse(resBody, 200);
  } catch (err) {
    const isTimeout = err instanceof Error && /abort|timeout/i.test(err.name + ' ' + err.message);
    return jsonResponse(
      {
        error: isTimeout
          ? `Destination ${provider} webhook timed out after 8s.`
          : `Unable to reach ${provider} webhook destination.`,
      },
      isTimeout ? 504 : 502
    );
  }
}
