import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../shared/authTypes';
import {
  fetchAuthSession,
  loginWithDemoCredentials,
  loginWithGoogleCredential,
  logoutAuthSession,
} from '../services/authApi';

export interface AuthSessionHookState {
  loading: boolean;
  busy: boolean;
  user: AuthUser | null;
  googleClientId: string | null;
  error: string | null;
  signInDemo: (email: string, password: string) => Promise<boolean>;
  signInGoogle: (credential: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  clearError: () => void;
  setErrorMessage: (msg: string) => void;
}

const BUILD_GOOGLE_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || null;

/** Manages BriefReady's authenticated session state cleanly without blocking public /card/ routes. */
export function useAuthSession(): AuthSessionHookState {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [googleClientId, setGoogleClientId] = useState<string | null>(BUILD_GOOGLE_CLIENT_ID);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchAuthSession()
      .then((data) => {
        if (!active) return;
        setUser(data.authenticated ? data.user : null);
        if (data.googleClientId) {
          setGoogleClientId(data.googleClientId);
        }
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const signInDemo = useCallback(async (email: string, password: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const data = await loginWithDemoCredentials(email, password);
      setUser(data.user);
      if (data.googleClientId) setGoogleClientId(data.googleClientId);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in right now.');
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const signInGoogle = useCallback(async (credential: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const data = await loginWithGoogleCredential(credential);
      setUser(data.user);
      if (data.googleClientId) setGoogleClientId(data.googleClientId);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await logoutAuthSession();
    } catch {
      // Clear local session state even if network request fails.
    } finally {
      setUser(null);
      setBusy(false);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);
  const setErrorMessage = useCallback((msg: string) => setError(msg), []);

  return {
    loading,
    busy,
    user,
    googleClientId,
    error,
    signInDemo,
    signInGoogle,
    signOut,
    clearError,
    setErrorMessage,
  };
}
