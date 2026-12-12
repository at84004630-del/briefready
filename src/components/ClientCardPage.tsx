import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileCheck2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type { ClientSubmission } from '../engine/types';
import type { SharedCardPublicRecord } from '../shared/cardShareTypes';
import {
  fetchHostedClientCard,
  ShareCardApiError,
  submitHostedClientCard,
} from '../services/shareCardApi';
import { copyToClipboard } from '../utils/browser';
import { DecisionCardStepper } from './DecisionCardStepper';

interface ClientCardPageProps {
  token: string;
}

export const ClientCardPage: React.FC<ClientCardPageProps> = ({ token }) => {
  const [card, setCard] = useState<SharedCardPublicRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    fetchHostedClientCard(token)
      .then((data) => {
        if (active) setCard(data);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to open this Client Card link.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmitSignOff = async (submission: ClientSubmission) => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const res = await submitHostedClientCard(token, {
        respondentName: submission.respondentName,
        answers: submission.answers,
      });
      setCard((prev) =>
        prev
          ? { ...prev, status: 'signed', submission: res.submission }
          : prev
      );
    } catch (err) {
      if (err instanceof ShareCardApiError && err.status === 409 && err.submission) {
        setCard((prev) =>
          prev
            ? { ...prev, status: 'signed', submission: err.submission }
            : prev
        );
        return;
      }
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to save your sign-off. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyReceipt = (record: SharedCardPublicRecord) => {
    if (!record.submission) return;
    const lines = [
      `BriefReady Scope Sign-Off Receipt — ${record.briefTitle}`,
      `Signed by: ${record.submission.respondentName}`,
      `Recorded at: ${new Date(record.submission.submittedAt).toLocaleString()}`,
      '',
      'Confirmed Decisions:',
      ...(record.submission.answers.length > 0
        ? record.submission.answers.map(
            (a) => `• ${a.topic}: ${a.selectedValue}${a.note ? ` (${a.note})` : ''}`
          )
        : ['• All v1 scope items confirmed as proposed']),
      ...(record.exclusions.length > 0
        ? ['', `Explicitly Out of Scope: ${record.exclusions.join(', ')}`]
        : []),
    ];
    void copyToClipboard(lines.join('\n')).then(() => {
      setCopiedReceipt(true);
      window.setTimeout(() => setCopiedReceipt(false), 1800);
    });
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <FileCheck2 size={16} />
            </div>
            <div className="brand-title">
              Brief<span className="brand-serif">Ready</span>
            </div>
          </div>
          <span className="sheet-pill-muted">
            <ShieldCheck size={12} color="var(--emerald)" /> 60-Second Scope Sign-Off
          </span>
        </div>
      </header>

      <main id="main-content" className="scope-stage" tabIndex={-1} style={{ maxWidth: 740 }}>
        {loading ? (
          <div className="sheet">
            <div className="sheet-body" style={{ textAlign: 'center', padding: '2.5rem 1.5rem', color: 'var(--ink-secondary)' }}>
              Loading scope decisions...
            </div>
          </div>
        ) : loadError || !card ? (
          <div className="sheet">
            <div className="sheet-body" style={{ textAlign: 'center', padding: '2.25rem 1.5rem' }}>
              <AlertTriangle size={28} color="#d97706" style={{ marginBottom: '0.5rem' }} />
              <h1 style={{ margin: '0 0 0.45rem', fontSize: '1.15rem', color: 'var(--ink)' }}>
                This Client Card link is unavailable
              </h1>
              <p style={{ margin: '0 auto 1.15rem', maxWidth: '46ch', fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                {loadError || 'This link may have expired or been revoked by your project lead.'}
              </p>
              <a href="/" className="btn btn-sm">
                Open BriefReady Studio
              </a>
            </div>
          </div>
        ) : card.status === 'signed' && card.submission ? (
          <div className="sheet">
            <div className="dialog-head">
              <div>
                <span className="badge badge-confirmed" style={{ marginBottom: '0.35rem' }}>
                  <Lock size={11} /> Scope Baseline v1 Locked
                </span>
                <h1 className="dialog-title">{card.briefTitle}</h1>
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  Auditable baseline confirmation recorded on{' '}
                  {new Date(card.submission.submittedAt).toLocaleString()}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => handleCopyReceipt(card)}
              >
                {copiedReceipt ? <Check size={13} /> : <Copy size={13} />}
                {copiedReceipt ? 'Copied!' : 'Copy Receipt'}
              </button>
            </div>

            <div className="dialog-body">
              <div className="verdict-callout is-ready" style={{ marginBottom: '0.9rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: 'var(--emerald)' }}>
                  <CheckCircle2 size={17} />
                  Signed off by {card.submission.respondentName}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', marginTop: '0.2rem' }}>
                  Your selections have synced back to lock Baseline v1. You can close this window safely.
                </div>
              </div>

              {card.submission.answers.length > 0 && (
                <div className="doc-block" style={{ marginBottom: '0.8rem' }}>
                  <div className="doc-block-head">
                    <span className="doc-label">Confirmed Choices</span>
                    <span className="badge badge-confirmed">
                      {card.submission.answers.length} recorded
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    {card.submission.answers.map((ans) => (
                      <div
                        key={ans.questionId}
                        style={{
                          paddingBottom: '0.4rem',
                          borderBottom: '1px solid var(--hairline)',
                          fontSize: '0.83rem',
                        }}
                      >
                        <div style={{ fontWeight: 700, color: 'var(--ink)' }}>{ans.topic}</div>
                        <div style={{ color: 'var(--emerald)', marginTop: '0.12rem' }}>
                          {ans.selectedValue}
                        </div>
                        {ans.note && (
                          <div style={{ color: 'var(--ink-muted)', fontSize: '0.76rem', marginTop: '0.1rem' }}>
                            Note: {ans.note}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {card.exclusions.length > 0 && (
                <div className="doc-block" style={{ marginBottom: 0 }}>
                  <div className="doc-block-head">
                    <span className="doc-label">Explicitly Out of Scope in v1</span>
                    <span className="badge badge-tbc">{card.exclusions.length} excluded</span>
                  </div>
                  <div style={{ fontSize: '0.81rem', color: 'var(--ink-secondary)' }}>
                    {card.exclusions.join(' · ')}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="sheet">
            <div className="dialog-head">
              <div>
                <span className="badge badge-cobalt" style={{ marginBottom: '0.3rem' }}>
                  60-Second Client Decision Card
                </span>
                <h1 className="dialog-title">{card.briefTitle}</h1>
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  Tap one choice per open item and sign off at the end — expires{' '}
                  {new Date(card.expiresAtIso).toLocaleDateString()}.
                </div>
              </div>
            </div>

            {card.exclusions.length > 0 && (
              <div
                style={{
                  padding: '0.55rem 1.2rem',
                  background: 'var(--surface-soft)',
                  borderBottom: '1px solid var(--hairline)',
                  fontSize: '0.76rem',
                  color: 'var(--ink-secondary)',
                }}
              >
                <strong>Agreed out of v1 scope:</strong> {card.exclusions.join(' · ')}
              </div>
            )}

            <DecisionCardStepper
              questions={card.questions}
              exclusions={card.exclusions}
              active
              resetToken={card.token}
              isSubmitting={isSubmitting}
              submitLabel="Confirm & Lock Scope v1"
              submitError={submitError}
              onSubmit={handleSubmitSignOff}
            />
          </div>
        )}
      </main>
    </div>
  );
};
