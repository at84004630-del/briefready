import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { copyToClipboard } from '../utils/browser';

const DEMO_EMAIL = 'demo@briefready.app';
const DEMO_PASS = 'BriefReady#2026';

interface GoogleCredentialResponse {
  credential?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: {
            client_id: string;
            callback: (res: GoogleCredentialResponse) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: Record<string, string | number | boolean>
          ) => void;
        };
      };
    };
  }
}

interface LoginPageProps {
  busy: boolean;
  googleClientId: string | null;
  error: string | null;
  onDemoLogin: (email: string, password: string) => Promise<boolean>;
  onGoogleLogin: (credential: string) => Promise<boolean>;
  onClearError: () => void;
  onSetError: (msg: string) => void;
}

type ShowcaseStage = 'gaps' | 'signoff' | 'shield';

const SHOWCASE_STAGES: Array<{
  id: ShowcaseStage;
  pill: string;
  caption: string;
}> = [
  {
    id: 'gaps',
    pill: '1. Spot Gaps',
    caption: 'Every claim tied verbatim to what the client wrote — never guessed.',
  },
  {
    id: 'signoff',
    pill: '2. 60s Sign-Off',
    caption: 'Clients tap choices on a live link to approve the plan before coding.',
  },
  {
    id: 'shield',
    pill: '3. Extra-Work Shield',
    caption: 'Compare later requests against the saved brief and quote extras cleanly.',
  },
];

const GoogleColorMark: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

/** Editorial split-screen Login Page featuring interactive product proof, Google Auth, and login-only Demo credentials. */
export const LoginPage: React.FC<LoginPageProps> = ({
  busy,
  googleClientId,
  error,
  onDemoLogin,
  onGoogleLogin,
  onClearError,
  onSetError,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedField, setCopiedField] = useState<'email' | 'pass' | null>(null);
  const [showcase, setShowcase] = useState<ShowcaseStage>('gaps');
  const [gisReady, setGisReady] = useState(false);

  const googleBtnHostRef = useRef<HTMLDivElement>(null);
  const googleCallbackRef = useRef(onGoogleLogin);
  googleCallbackRef.current = onGoogleLogin;

  useEffect(() => {
    if (!googleClientId) {
      setGisReady(false);
      return;
    }

    let cancelled = false;

    const initGoogleButton = () => {
      if (cancelled || !window.google?.accounts?.id || !googleBtnHostRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: (res) => {
          if (res.credential) {
            void googleCallbackRef.current(res.credential);
          }
        },
      });
      googleBtnHostRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnHostRef.current, {
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: Math.min(360, Math.max(260, googleBtnHostRef.current.offsetWidth || 340)),
      });
      setGisReady(true);
    };

    if (window.google?.accounts?.id) {
      initGoogleButton();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-briefready-gsi="true"]'
    );
    if (existingScript) {
      existingScript.addEventListener('load', initGoogleButton);
      return () => {
        cancelled = true;
        existingScript.removeEventListener('load', initGoogleButton);
      };
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.briefreadyGsi = 'true';
    script.addEventListener('load', initGoogleButton);
    document.head.appendChild(script);

    return () => {
      cancelled = true;
      script.removeEventListener('load', initGoogleButton);
    };
  }, [googleClientId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      onSetError('Enter your email and password, or click 1-Click Enter Demo Studio below.');
      return;
    }
    await onDemoLogin(email.trim(), password);
  };

  const handleFillDemo = () => {
    onClearError();
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASS);
  };

  const handleInstantDemo = () => {
    onClearError();
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASS);
    void onDemoLogin(DEMO_EMAIL, DEMO_PASS);
  };

  const handleCopyDemo = (kind: 'email' | 'pass', value: string) => {
    void copyToClipboard(value).then(() => {
      setCopiedField(kind);
      window.setTimeout(() => setCopiedField(null), 1500);
    });
  };

  const handleUnconfiguredGoogleClick = () => {
    onSetError(
      'Google Sign-In connects once GOOGLE_CLIENT_ID is added to Vercel Project Settings (OAuth Web Client). Use the Demo Account right below for instant full studio access.'
    );
  };

  return (
    <div className="auth-shell">
      <div className="auth-frame">
        {/* Left Editorial Emerald Proof Showcase */}
        <section className="auth-showcase" aria-label="BriefReady overview">
          <div className="auth-showcase-bg" aria-hidden="true" />
          <div className="auth-showcase-inner">
            <div className="auth-brand-row">
              <div className="brand-mark auth-brand-mark" aria-hidden="true">
                <FileCheck2 size={18} />
              </div>
              <div className="auth-brand-name">
                Brief<span>Ready</span>
              </div>
              <span className="auth-stage-badge">Studio Access</span>
            </div>

            <div className="auth-hero-copy">
              <h1 className="auth-hero-title">
                Turn messy client asks into <em>signed-off</em> clarity.
              </h1>
              <p className="auth-hero-sub">
                Built for freelancers, studios, and product engineers who refuse to quote from vague emails.
              </p>
            </div>

            {/* Interactive Live Product Preview Card */}
            <div className="auth-proof-card">
              <div className="auth-proof-tabs" role="tablist" aria-label="BriefReady workflow highlights">
                {SHOWCASE_STAGES.map((stage) => (
                  <button
                    key={stage.id}
                    type="button"
                    role="tab"
                    aria-selected={showcase === stage.id}
                    className={`auth-proof-tab ${showcase === stage.id ? 'active' : ''}`}
                    onClick={() => setShowcase(stage.id)}
                  >
                    {stage.pill}
                  </button>
                ))}
              </div>

              {showcase === 'gaps' && (
                <div className="auth-proof-body">
                  <div className="auth-quote-sample">
                    “Need a <span className="auth-mark-amber">clean</span> 5-page clinic site by{' '}
                    <span className="auth-mark-green">April 18</span>. No{' '}
                    <span className="auth-mark-slate">WordPress</span>. Hosting{' '}
                    <span className="auth-mark-amber">TBD</span>.”
                  </div>
                  <div className="auth-chip-row">
                    <span className="auth-tag is-green">Confirmed: 5 pages · $4.5k</span>
                    <span className="auth-tag is-amber">2 unclear items flagged</span>
                    <span className="auth-tag is-slate">Excluded: WordPress</span>
                  </div>
                </div>
              )}

              {showcase === 'signoff' && (
                <div className="auth-proof-body">
                  <div className="auth-signoff-mock">
                    <div className="auth-signoff-head">
                      <span>Shareable 60s Client Link</span>
                      <span className="auth-tag is-green">7 / 9 settled</span>
                    </div>
                    <div className="auth-signoff-q">Choose tech &amp; hosting preference:</div>
                    <div className="auth-chip-row">
                      <span className="auth-choice-pill is-selected">React + Vercel</span>
                      <span className="auth-choice-pill">Webflow Studio</span>
                    </div>
                  </div>
                </div>
              )}

              {showcase === 'shield' && (
                <div className="auth-proof-body">
                  <div className="auth-quote-sample">
                    Follow-up: <em>“Quick ask — add Apple Pay checkout and a WordPress blog.”</em>
                  </div>
                  <div className="auth-chip-row">
                    <span className="auth-tag is-amber">Extra Work Detected</span>
                    <span className="auth-tag is-slate">Excluded earlier: blog</span>
                  </div>
                </div>
              )}

              <p className="auth-proof-caption">
                {SHOWCASE_STAGES.find((s) => s.id === showcase)?.caption}
              </p>
            </div>

            <ul className="auth-trust-list">
              <li>
                <ShieldCheck size={14} /> Every requirement linked to exact client wording
              </li>
              <li>
                <Sparkles size={14} /> Optional privacy-masked AI extraction + quote gate
              </li>
              <li>
                <Lock size={14} /> Client <code>/card/&lt;token&gt;</code> links stay open without sign-in
              </li>
            </ul>
          </div>
        </section>

        {/* Right Cream/White Editorial Sign-In Sheet */}
        <section className="auth-panel" aria-label="Sign in">
          <div className="auth-card">
            <div className="auth-card-head">
              <h2 className="auth-card-title">Welcome to BriefReady</h2>
              <p className="auth-card-sub">
                Sign in with Google or use the Demo Account below to enter immediately.
              </p>
            </div>

            {error && (
              <div className="auth-error-alert" role="alert">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{error}</span>
              </div>
            )}

            {/* Google Authentication Slot */}
            <div className="auth-google-wrap">
              {googleClientId ? (
                <>
                  <div
                    ref={googleBtnHostRef}
                    className="auth-gis-host"
                    aria-label="Continue with Google"
                  />
                  {!gisReady && (
                    <button
                      type="button"
                      className="auth-google-btn"
                      disabled={busy}
                      onClick={() =>
                        onSetError('Loading Google Sign-In script — wait a moment or use Demo Account.')
                      }
                    >
                      <GoogleColorMark />
                      <span>Continue with Google</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="auth-google-btn"
                  disabled={busy}
                  onClick={handleUnconfiguredGoogleClick}
                >
                  <GoogleColorMark />
                  <span>Continue with Google</span>
                </button>
              )}
            </div>

            <div className="auth-divider" aria-hidden="true">
              <span>or sign in with email</span>
            </div>

            {/* Email & Password Form */}
            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              <div>
                <label htmlFor="login-email" className="doc-label">
                  Email address
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  className="field-input auth-input"
                  placeholder="name@studio.com"
                  value={email}
                  onChange={(e) => {
                    onClearError();
                    setEmail(e.target.value);
                  }}
                />
              </div>

              <div>
                <label htmlFor="login-password" className="doc-label">
                  Password
                </label>
                <div className="auth-password-wrap">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    className="field-input auth-input"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => {
                      onClearError();
                      setPassword(e.target.value);
                    }}
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-emerald auth-submit-btn"
                disabled={busy}
              >
                <span>{busy ? 'Signing in...' : 'Sign In'}</span>
                <ArrowRight size={14} />
              </button>
            </form>

            {/* Login-Page-Only Demo Account Box */}
            <aside className="demo-creds-box" aria-label="Demo account credentials">
              <div className="demo-creds-head">
                <span className="demo-badge">
                  <KeyRound size={11} /> Demo Account
                </span>
                <span className="muted-caption">Quick judge &amp; preview access</span>
              </div>

              <div className="demo-creds-rows">
                <div className="demo-cred-row">
                  <span className="demo-cred-label">Email</span>
                  <code className="demo-cred-value">{DEMO_EMAIL}</code>
                  <button
                    type="button"
                    className="demo-copy-btn"
                    onClick={() => handleCopyDemo('email', DEMO_EMAIL)}
                    aria-label="Copy demo email"
                  >
                    {copiedField === 'email' ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                </div>

                <div className="demo-cred-row">
                  <span className="demo-cred-label">Password</span>
                  <code className="demo-cred-value">{DEMO_PASS}</code>
                  <button
                    type="button"
                    className="demo-copy-btn"
                    onClick={() => handleCopyDemo('pass', DEMO_PASS)}
                    aria-label="Copy demo password"
                  >
                    {copiedField === 'pass' ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                </div>
              </div>

              <div className="demo-creds-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={handleFillDemo}
                >
                  Fill Credentials
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-emerald"
                  disabled={busy}
                  onClick={handleInstantDemo}
                >
                  <span>1-Click Enter Demo Studio</span>
                  <ArrowRight size={12} />
                </button>
              </div>
            </aside>
          </div>
        </section>
      </div>
    </div>
  );
};
