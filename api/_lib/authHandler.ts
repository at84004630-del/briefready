import type { AuthSessionResponse, AuthUser } from '../../src/shared/authTypes';
import {
  buildLogoutCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  DEFAULT_DEMO_EMAIL,
  DEFAULT_DEMO_PASSWORD,
  isHttpsRequest,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  timingSafeEqualStrings,
  verifySessionToken,
} from './authSession.js';
import { getClientIp, jsonResponse, readJsonBody } from './httpUtils.js';
import { createRateLimiter } from './rateLimiter.js';

export interface AuthRuntimeConfig {
  sessionSecret?: string;
  googleClientId?: string;
  demoEmail?: string;
  demoPassword?: string;
  fetchImpl?: typeof fetch;
}

interface GoogleTokenInfoResponse {
  aud?: string;
  sub?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  picture?: string;
  exp?: string | number;
}

const authAttemptLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

function resolveGoogleClientId(config?: AuthRuntimeConfig): string | null {
  const id = (
    config?.googleClientId ??
    process.env.GOOGLE_CLIENT_ID ??
    process.env.VITE_GOOGLE_CLIENT_ID ??
    ''
  ).trim();
  return id || null;
}

function resolveDemoCredentials(config?: AuthRuntimeConfig): { email: string; password: string } {
  return {
    email: (config?.demoEmail ?? process.env.DEMO_ACCOUNT_EMAIL ?? DEFAULT_DEMO_EMAIL).trim(),
    password: config?.demoPassword ?? process.env.DEMO_ACCOUNT_PASSWORD ?? DEFAULT_DEMO_PASSWORD,
  };
}

/** Handles GET /api/auth/session and returns authenticated user + public Google Client ID if configured. */
export async function handleGetSessionRequest(
  request: Request,
  config?: AuthRuntimeConfig
): Promise<Response> {
  const cookies = parseCookieHeader(request.headers.get('cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  const googleClientId = resolveGoogleClientId(config);

  if (!token) {
    const empty: AuthSessionResponse = { authenticated: false, user: null, googleClientId };
    return jsonResponse(empty, 200);
  }

  const user = await verifySessionToken(token, { secret: config?.sessionSecret });
  const res: AuthSessionResponse = {
    authenticated: Boolean(user),
    user,
    googleClientId,
  };
  return jsonResponse(res, 200);
}

/** Handles POST /api/auth/demo validating configured demo email/password and issuing an HttpOnly cookie. */
export async function handleDemoLoginRequest(
  request: Request,
  config?: AuthRuntimeConfig
): Promise<Response> {
  const rate = authAttemptLimiter.check(`demo:${getClientIp(request)}`);
  if (!rate.allowed) {
    return jsonResponse(
      { error: `Too many sign-in attempts. Wait ${rate.retryAfterSeconds}s and try again.` },
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  const parsed = await readJsonBody(request, 8_192);
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error }, parsed.status);
  }

  const body = parsed.data as Record<string, unknown>;
  const submittedEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const submittedPassword = typeof body.password === 'string' ? body.password : '';

  if (!submittedEmail || !submittedPassword) {
    return jsonResponse({ error: 'Please enter both email and password.' }, 400);
  }

  const demo = resolveDemoCredentials(config);
  const emailMatches = timingSafeEqualStrings(submittedEmail, demo.email.toLowerCase());
  const passwordMatches = timingSafeEqualStrings(submittedPassword, demo.password);

  if (!emailMatches || !passwordMatches) {
    return jsonResponse(
      { error: 'Invalid credentials. Check the demo email and password shown below.' },
      401
    );
  }

  const user: AuthUser = {
    sub: 'demo:briefready-studio',
    email: demo.email,
    name: 'Demo Studio',
    provider: 'demo',
  };

  const token = await createSessionToken(user, { secret: config?.sessionSecret });
  const cookie = buildSessionCookieHeader(token, isHttpsRequest(request));
  const payload: AuthSessionResponse = {
    authenticated: true,
    user,
    googleClientId: resolveGoogleClientId(config),
  };

  return jsonResponse(payload, 200, { 'Set-Cookie': cookie });
}

/** Handles POST /api/auth/google verifying a Google Identity Services ID token via Google's tokeninfo endpoint. */
export async function handleGoogleLoginRequest(
  request: Request,
  config?: AuthRuntimeConfig
): Promise<Response> {
  const rate = authAttemptLimiter.check(`google:${getClientIp(request)}`);
  if (!rate.allowed) {
    return jsonResponse(
      { error: `Too many sign-in attempts. Wait ${rate.retryAfterSeconds}s and try again.` },
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  const googleClientId = resolveGoogleClientId(config);
  if (!googleClientId) {
    return jsonResponse(
      {
        error:
          'Google Sign-In is not configured yet (missing GOOGLE_CLIENT_ID on Vercel). Use the Demo Account below for instant access.',
      },
      503
    );
  }

  const parsed = await readJsonBody(request, 16_384);
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error }, parsed.status);
  }

  const body = parsed.data as Record<string, unknown>;
  const credential = typeof body.credential === 'string' ? body.credential.trim() : '';
  if (!credential) {
    return jsonResponse({ error: 'Missing Google sign-in token.' }, 400);
  }

  const fetchFn = config?.fetchImpl ?? fetch;
  let verifyRes: Response;
  try {
    verifyRes = await fetchFn(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
  } catch {
    return jsonResponse({ error: 'Could not reach Google verification service.' }, 502);
  }

  if (!verifyRes.ok) {
    return jsonResponse({ error: 'Invalid or expired Google sign-in token.' }, 401);
  }

  const info = (await verifyRes.json()) as GoogleTokenInfoResponse;
  const emailVerified = info.email_verified === true || info.email_verified === 'true';
  const expMs = Number(info.exp ?? 0) * 1000;

  if (
    info.aud !== googleClientId ||
    !emailVerified ||
    !info.sub ||
    !info.email ||
    (Number.isFinite(expMs) && expMs > 0 && expMs <= Date.now())
  ) {
    return jsonResponse({ error: 'Google account verification failed checks.' }, 401);
  }

  const user: AuthUser = {
    sub: `google:${info.sub}`,
    email: info.email,
    name: info.name?.trim() || info.email.split('@')[0] || 'Google User',
    avatarUrl: info.picture,
    provider: 'google',
  };

  const token = await createSessionToken(user, { secret: config?.sessionSecret });
  const cookie = buildSessionCookieHeader(token, isHttpsRequest(request));
  const payload: AuthSessionResponse = {
    authenticated: true,
    user,
    googleClientId,
  };

  return jsonResponse(payload, 200, { 'Set-Cookie': cookie });
}

/** Handles POST / DELETE /api/auth/logout clearing the session cookie cleanly. */
export async function handleLogoutRequest(
  request: Request,
  config?: AuthRuntimeConfig
): Promise<Response> {
  const cookie = buildLogoutCookieHeader(isHttpsRequest(request));
  const payload: AuthSessionResponse = {
    authenticated: false,
    user: null,
    googleClientId: resolveGoogleClientId(config),
  };
  return jsonResponse(payload, 200, { 'Set-Cookie': cookie });
}

/** Unified dispatcher for /api/auth/:action endpoints. */
export async function handleAuthActionRequest(
  request: Request,
  action: string,
  config?: AuthRuntimeConfig
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (action === 'session') {
    if (method === 'GET') return handleGetSessionRequest(request, config);
    if (method === 'DELETE') return handleLogoutRequest(request, config);
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (action === 'demo') {
    return method === 'POST'
      ? handleDemoLoginRequest(request, config)
      : jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (action === 'google') {
    return method === 'POST'
      ? handleGoogleLoginRequest(request, config)
      : jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (action === 'logout') {
    return method === 'POST' || method === 'DELETE'
      ? handleLogoutRequest(request, config)
      : jsonResponse({ error: 'Method not allowed' }, 405);
  }
  return jsonResponse({ error: 'Unknown auth endpoint.' }, 404);
}
