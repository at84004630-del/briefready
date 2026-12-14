import type { AuthUser } from '../../src/shared/authTypes';

export const SESSION_COOKIE_NAME = 'briefready_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export const DEFAULT_DEMO_EMAIL = 'demo@briefready.app';
export const DEFAULT_DEMO_PASSWORD = 'BriefReady#2026';

interface SignedSessionPayload {
  user: AuthUser;
  iat: number;
  exp: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): Uint8Array | null {
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bytesA = textEncoder.encode(a);
  const bytesB = textEncoder.encode(b);
  const len = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < len; i++) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

/** Resolves the HMAC secret from Vercel env (deriving deterministically from existing deployment secrets if needed). */
export async function resolveAuthSecret(explicitSecret?: string): Promise<string> {
  if (explicitSecret?.trim()) return explicitSecret.trim();
  const envSecret = process.env.AUTH_SESSION_SECRET?.trim();
  if (envSecret) return envSecret;

  const fallbackSeed =
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GROQ_API_KEY?.trim() ||
    'briefready-local-dev-ephemeral-seed';

  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`briefready-auth-v1:${fallbackSeed}`)
  );
  return toBase64Url(new Uint8Array(digest));
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

/** Signs an AuthUser payload into an integrity-protected session token. */
export async function createSessionToken(
  user: AuthUser,
  options?: { secret?: string; nowMs?: number; ttlSeconds?: number }
): Promise<string> {
  const secret = await resolveAuthSecret(options?.secret);
  const nowSec = Math.floor((options?.nowMs ?? Date.now()) / 1000);
  const expSec = nowSec + (options?.ttlSeconds ?? SESSION_TTL_SECONDS);

  const payload: SignedSessionPayload = {
    user,
    iat: nowSec,
    exp: expSec,
  };

  const encodedPayload = toBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(encodedPayload));
  return `${encodedPayload}.${toBase64Url(new Uint8Array(sig))}`;
}

/** Verifies token signature and expiration, returning the embedded AuthUser or null. */
export async function verifySessionToken(
  token: string,
  options?: { secret?: string; nowMs?: number }
): Promise<AuthUser | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  const sigBytes = fromBase64Url(encodedSig);
  const payloadBytes = fromBase64Url(encodedPayload);
  if (!sigBytes || !payloadBytes) return null;

  const secret = await resolveAuthSecret(options?.secret);
  const key = await importHmacKey(secret);
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, textEncoder.encode(encodedPayload))
  );

  if (expectedSig.length !== sigBytes.length) return null;
  let diff = 0;
  for (let i = 0; i < expectedSig.length; i++) {
    diff |= expectedSig[i] ^ sigBytes[i];
  }
  if (diff !== 0) return null;

  try {
    const parsed = JSON.parse(textDecoder.decode(payloadBytes)) as Partial<SignedSessionPayload>;
    const nowSec = Math.floor((options?.nowMs ?? Date.now()) / 1000);
    if (typeof parsed.exp !== 'number' || parsed.exp <= nowSec) return null;
    if (!parsed.user || typeof parsed.user.sub !== 'string' || typeof parsed.user.email !== 'string') {
      return null;
    }
    return parsed.user;
  } catch {
    return null;
  }
}

export function parseCookieHeader(header: string | null): Record<string, string> {
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const pair of header.split(';')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const key = pair.slice(0, eq).trim();
    const val = pair.slice(eq + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function isHttpsRequest(request: Request): boolean {
  const proto = request.headers.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0]?.trim().toLowerCase() === 'https';
  return request.url.startsWith('https://');
}

export function buildSessionCookieHeader(
  token: string,
  secure: boolean,
  maxAgeSeconds = SESSION_TTL_SECONDS
): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

export function buildLogoutCookieHeader(secure: boolean): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}
