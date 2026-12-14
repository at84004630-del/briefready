import { describe, expect, it } from 'vitest';
import {
  createSessionToken,
  DEFAULT_DEMO_EMAIL,
  DEFAULT_DEMO_PASSWORD,
  verifySessionToken,
} from '../api/_lib/authSession';
import {
  handleAuthActionRequest,
  type AuthRuntimeConfig,
} from '../api/_lib/authHandler';

const TEST_SECRET = 'test-auth-secret-32-chars-minimum-ok';

describe('Auth Session & Handlers', () => {
  it('signs, verifies, and rejects tampered or expired session tokens', async () => {
    const user = {
      sub: 'google:123456',
      email: 'alex@studio.io',
      name: 'Alex Studio',
      provider: 'google' as const,
    };

    const nowMs = 1_760_000_000_000;
    const token = await createSessionToken(user, {
      secret: TEST_SECRET,
      nowMs,
      ttlSeconds: 3600,
    });

    const verified = await verifySessionToken(token, {
      secret: TEST_SECRET,
      nowMs: nowMs + 60_000,
    });
    expect(verified).toEqual(user);

    // Tamper signature or payload
    const [payload, sig] = token.split('.');
    const badSig = `${payload}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`;
    expect(await verifySessionToken(badSig, { secret: TEST_SECRET, nowMs })).toBeNull();
    expect(await verifySessionToken(token, { secret: 'wrong-secret', nowMs })).toBeNull();

    // Expired
    expect(
      await verifySessionToken(token, {
        secret: TEST_SECRET,
        nowMs: nowMs + 3601 * 1000,
      })
    ).toBeNull();
  });

  it('authenticates valid demo credentials, rejects wrong password, and maintains cookie session', async () => {
    const cfg: AuthRuntimeConfig = {
      sessionSecret: TEST_SECRET,
      googleClientId: 'demo-google-client-id.apps.googleusercontent.com',
    };

    // Wrong password -> 401
    const badRes = await handleAuthActionRequest(
      new Request('https://briefready-opal.vercel.app/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
        body: JSON.stringify({ email: DEFAULT_DEMO_EMAIL, password: 'wrong' }),
      }),
      'demo',
      cfg
    );
    expect(badRes.status).toBe(401);

    // Valid credentials -> 200 + Set-Cookie HttpOnly; Secure
    const okRes = await handleAuthActionRequest(
      new Request('https://briefready-opal.vercel.app/api/auth/demo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '10.0.0.2',
          'x-forwarded-proto': 'https',
        },
        body: JSON.stringify({ email: DEFAULT_DEMO_EMAIL, password: DEFAULT_DEMO_PASSWORD }),
      }),
      'demo',
      cfg
    );
    expect(okRes.status).toBe(200);
    const setCookie = okRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('briefready_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');

    const okBody = (await okRes.json()) as { authenticated: boolean; user: { provider: string; email: string } };
    expect(okBody.authenticated).toBe(true);
    expect(okBody.user.provider).toBe('demo');
    expect(okBody.user.email).toBe(DEFAULT_DEMO_EMAIL);

    // Session GET with cookie -> authenticated true + googleClientId exposed safely
    const cookiePair = setCookie.split(';')[0];
    const sessRes = await handleAuthActionRequest(
      new Request('https://briefready-opal.vercel.app/api/auth/session', {
        method: 'GET',
        headers: { cookie: cookiePair },
      }),
      'session',
      cfg
    );
    const sessData = (await sessRes.json()) as {
      authenticated: boolean;
      googleClientId: string | null;
      user: { sub: string } | null;
    };
    expect(sessData.authenticated).toBe(true);
    expect(sessData.user?.sub).toBe('demo:briefready-studio');
    expect(sessData.googleClientId).toBe(cfg.googleClientId);

    // Logout -> clears cookie
    const logoutRes = await handleAuthActionRequest(
      new Request('https://briefready-opal.vercel.app/api/auth/logout', { method: 'POST' }),
      'logout',
      cfg
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('verifies Google ID tokens strictly by audience and verified email', async () => {
    const clientId = '12345.apps.googleusercontent.com';

    // Unconfigured Google Client ID -> 503
    const unconfigured = await handleAuthActionRequest(
      new Request('https://briefready-opal.vercel.app/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.3' },
        body: JSON.stringify({ credential: 'tok' }),
      }),
      'google',
      { sessionSecret: TEST_SECRET, googleClientId: '' }
    );
    expect(unconfigured.status).toBe(503);

    // Mismatched audience -> 401
    const wrongAud = await handleAuthActionRequest(
      new Request('https://briefready-opal.vercel.app/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.4' },
        body: JSON.stringify({ credential: 'tok-wrong-aud' }),
      }),
      'google',
      {
        sessionSecret: TEST_SECRET,
        googleClientId: clientId,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              aud: 'other-app.apps.googleusercontent.com',
              sub: '999',
              email: 'maya@clinic.org',
              email_verified: 'true',
            }),
            { status: 200 }
          ),
      }
    );
    expect(wrongAud.status).toBe(401);

    // Verified token -> 200 + Google user + Set-Cookie
    const goodGoogle = await handleAuthActionRequest(
      new Request('https://briefready-opal.vercel.app/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.5' },
        body: JSON.stringify({ credential: 'tok-good' }),
      }),
      'google',
      {
        sessionSecret: TEST_SECRET,
        googleClientId: clientId,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              aud: clientId,
              sub: 'google-sub-77',
              email: 'maya@clinic.org',
              email_verified: 'true',
              name: 'Maya Lin',
              picture: 'https://lh3.googleusercontent.com/avatar',
              exp: String(Math.floor(Date.now() / 1000) + 3600),
            }),
            { status: 200 }
          ),
      }
    );
    expect(goodGoogle.status).toBe(200);
    expect(goodGoogle.headers.get('set-cookie')).toContain('briefready_session=');
    const body = (await goodGoogle.json()) as { user: { provider: string; avatarUrl?: string; name: string } };
    expect(body.user.provider).toBe('google');
    expect(body.user.name).toBe('Maya Lin');
    expect(body.user.avatarUrl).toContain('googleusercontent.com');
  });
});
