import type { AuthSessionResponse } from '../shared/authTypes';

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    return data.error || fallback;
  } catch {
    return fallback;
  }
}

export async function fetchAuthSession(): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/session', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Could not verify session status.'));
  }
  return (await res.json()) as AuthSessionResponse;
}

export async function loginWithDemoCredentials(
  email: string,
  password: string
): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/demo', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Invalid email or password.'));
  }
  return (await res.json()) as AuthSessionResponse;
}

export async function loginWithGoogleCredential(
  credential: string
): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/google', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Google sign-in failed.'));
  }
  return (await res.json()) as AuthSessionResponse;
}

export async function logoutAuthSession(): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Sign-out failed.'));
  }
  return (await res.json()) as AuthSessionResponse;
}
