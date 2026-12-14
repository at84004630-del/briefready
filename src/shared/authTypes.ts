export type AuthProvider = 'demo' | 'google';

export interface AuthUser {
  sub: string;
  email: string;
  name: string;
  avatarUrl?: string;
  provider: AuthProvider;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  user: AuthUser | null;
  googleClientId: string | null;
}
