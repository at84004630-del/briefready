import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { ClientSubmission, DecisionCardQuestion } from '../engine/types';
import { buildShareLinkInviteBundle } from '../engine/exporters';
import type { BuilderShareCardRef, ShareCheckFeedback } from '../shared/cardShareTypes';
import { useModalDialog } from '../hooks/useModalDialog';
import { copyToClipboard } from '../utils/browser';
import { ChannelSendMenu } from './ChannelSendMenu';
import { DecisionCardStepper } from './DecisionCardStepper';

interface DecisionCardViewProps {
  open: boolean;
  briefTitle: string;
  questions: DecisionCardQuestion[];
  exclusions?: string[];
  sourceMeta?: { sender?: string; subject?: string };
  activeShareCard?: BuilderShareCardRef | null;
  shareBusy?: boolean;
  shareError?: string | null;
  shareCheckFeedback?: ShareCheckFeedback | null;
  onCreateShareCard?: () => Promise<void>;
  onCheckShareStatus?: () => Promise<void>;
  onApplyRemoteSignOff?: () => void;
  onRevokeShareCard?: () => Promise<void>;
  onGoToBrief?: () => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
  onSubmit: (submission: ClientSubmission) => void;
}

type CardDialogTab = 'live' | 'share';

export const DecisionCardView: React.FC<DecisionCardViewProps> = ({
  open,
  briefTitle,
  questions,
  exclusions = [],
  sourceMeta,
  activeShareCard = null,
  shareBusy = false,
  shareError = null,
  shareCheckFeedback = null,
  onCreateShareCard,
  onCheckShareStatus,
  onApplyRemoteSignOff,
  onRevokeShareCard,
  onGoToBrief,
  onNotify,
  onClose,
  onSubmit,
}) => {
  const { dialogRef, handlePointerDown, handlePointerUp } = useModalDialog(open, onClose);
  const [cardTab, setCardTab] = useState<CardDialogTab>('live');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const showModalNotice = (msg: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setModalNotice(msg);
    onNotify?.(msg);
    noticeTimerRef.current = window.setTimeout(() => setModalNotice(null), 2600);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (open) {
      setCardTab(activeShareCard && activeShareCard.status !== 'revoked' ? 'share' : 'live');
    } else {
      setModalNotice(null);
    }
  }, [open]);

  const shareUrl = activeShareCard
    ? `${window.location.origin}${activeShareCard.sharePath}`
    : '';

  const handleCopyShareUrl = () => {
    if (!shareUrl) return;
    void copyToClipboard(shareUrl).then(() => {
      setCopiedUrl(true);
      showModalNotice('Copied Client Card URL to clipboard');
      window.setTimeout(() => setCopiedUrl(false), 1800);
    });
  };

  return (
    <dialog
      ref={dialogRef}
      className={`editorial-dialog ${cardTab === 'share' ? 'allows-popover' : ''}`}
      aria-labelledby="decision-card-title"
      onClose={onClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <div className="dialog-head">
        <div>
          <span className="badge badge-cobalt" style={{ marginBottom: '0.3rem' }}>
            60-Second Client Decision Card
          </span>
          <h1 id="decision-card-title" className="dialog-title">
            {briefTitle}
          </h1>
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
            Confirm live together on a call or generate a 7-day hosted link for asynchronous client sign-off.
          </div>
          <div
            className="tabs-nav"
            role="tablist"
            aria-label="Client Card mode"
            style={{ borderBottom: 'none', padding: 0, marginTop: '0.55rem' }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={cardTab === 'live'}
              className={`filter-pill ${cardTab === 'live' ? 'active' : ''}`}
              onClick={() => setCardTab('live')}
            >
              Live Session (Here)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={cardTab === 'share'}
              className={`filter-pill ${cardTab === 'share' ? 'active' : ''}`}
              onClick={() => setCardTab('share')}
            >
              <Link2 size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Send Hosted Link
              {activeShareCard?.status === 'pending' && ' (Active)'}
              {(activeShareCard?.status === 'signed' || activeShareCard?.status === 'applied') && ' ✓'}
            </button>
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close Decision Card">
          <X size={16} />
        </button>
      </div>

      {cardTab === 'live' ? (
        <DecisionCardStepper
          questions={questions}
          exclusions={exclusions}
          active={open && cardTab === 'live'}
          onCancel={onClose}
          onSubmit={(submission) => {
            onSubmit(submission);
            onClose();
          }}
        />
      ) : (
        <>
          <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div className="verdict-callout" style={{ background: 'var(--surface-soft)', borderColor: 'var(--border)' }}>
              <div style={{ fontSize: '0.83rem', fontWeight: 700, color: 'var(--ink)' }}>
                Privacy-first hosted link (/card/&lt;token&gt;)
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', marginTop: '0.2rem' }}>
                Shares only {questions.length} sanitized open choice{questions.length === 1 ? '' : 's'}
                {exclusions.length > 0 ? ` and ${exclusions.length} v1 exclusion${exclusions.length === 1 ? '' : 's'}` : ''} — never your raw email thread, contact details, or internal drafts.
              </div>
            </div>

            {shareError && (
              <div role="alert" className="clash-banner" style={{ margin: 0 }}>
                {shareError}
              </div>
            )}

            {!activeShareCard || activeShareCard.status === 'revoked' ? (
              <div style={{ textAlign: 'center', padding: '1rem 0.5rem' }}>
                {activeShareCard?.status === 'revoked' && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', margin: '0 0 0.75rem' }}>
                    Previous Client Card link was revoked or expired. Generate a fresh link below.
                  </p>
                )}
                <button
                  type="button"
                  className="btn btn-emerald"
                  disabled={shareBusy}
                  onClick={() => void onCreateShareCard?.()}
                >
                  <Link2 size={14} />
                  {shareBusy ? 'Creating Hosted Link...' : 'Create 7-Day Shareable Client Link'}
                </button>
              </div>
            ) : activeShareCard.status === 'signed' || activeShareCard.status === 'applied' ? (
              <div className="verdict-callout is-ready" style={{ margin: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: 'var(--emerald)' }}>
                    <CheckCircle2 size={16} />
                    {activeShareCard.status === 'applied'
                      ? `Signed off by ${activeShareCard.signedBy} · Baseline v1 Locked`
                      : `Signed off by ${activeShareCard.signedBy} · Ready to apply`}
                  </div>
                  <span className="badge badge-confirmed">
                    <Lock size={11} /> {activeShareCard.status === 'applied' ? 'Audited' : 'Received'}
                  </span>
                </div>
                {activeShareCard.signedAtIso && (
                  <div style={{ fontSize: '0.77rem', color: 'var(--ink-secondary)', marginTop: '0.25rem' }}>
                    Recorded at {new Date(activeShareCard.signedAtIso).toLocaleString()}
                  </div>
                )}
                {activeShareCard.status === 'signed' && shareCheckFeedback?.tone === 'mismatch' && (
                  <div style={{ fontSize: '0.77rem', color: 'var(--amber-text)', marginTop: '0.45rem' }}>
                    {shareCheckFeedback.message}
                  </div>
                )}
                {activeShareCard.submission && activeShareCard.submission.answers.length > 0 && (
                  <div
                    style={{
                      marginTop: '0.6rem',
                      paddingTop: '0.5rem',
                      borderTop: '1px solid var(--emerald-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      fontSize: '0.77rem',
                    }}
                  >
                    {activeShareCard.submission.answers.map((ans) => (
                      <div key={ans.questionId} style={{ color: 'var(--ink-secondary)' }}>
                        <strong style={{ color: 'var(--ink)' }}>{ans.topic}:</strong> {ans.selectedValue}
                        {ans.note ? ` (${ans.note})` : ''}
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.7rem', flexWrap: 'wrap' }}>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm"
                  >
                    <ExternalLink size={12} /> View Receipt Page
                  </a>
                  {activeShareCard.status === 'signed' && onApplyRemoteSignOff ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-emerald"
                      onClick={() => onApplyRemoteSignOff()}
                    >
                      <ShieldCheck size={12} /> Apply Sign-Off &amp; Lock v1
                    </button>
                  ) : (
                    onGoToBrief && (
                      <button
                        type="button"
                        className="btn btn-sm btn-emerald"
                        onClick={() => {
                          onGoToBrief();
                          onClose();
                        }}
                      >
                        <ShieldCheck size={12} /> Open Locked Final Brief
                      </button>
                    )
                  )}
                </div>
              </div>
            ) : (
              <div className="doc-block" style={{ marginBottom: 0 }}>
                <div className="doc-block-head">
                  <span className="doc-label">Active Client Sign-Off URL</span>
                  <span className="badge badge-cobalt">Waiting for client</span>
                </div>

                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
                  <input
                    id="hosted-share-url-input"
                    type="text"
                    readOnly
                    value={shareUrl}
                    aria-label="Hosted Client Card share URL"
                    className="field-input"
                    style={{ flex: 1, minWidth: 220, fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button type="button" className="btn btn-sm btn-primary" onClick={handleCopyShareUrl}>
                    {copiedUrl ? <Check size={12} /> : <Copy size={12} />}
                    {copiedUrl ? 'Copied!' : 'Copy Link'}
                  </button>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm"
                  >
                    <ExternalLink size={12} /> Open Client View
                  </a>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.75rem' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={shareBusy}
                    onClick={() => void onCheckShareStatus?.()}
                  >
                    <RefreshCw size={12} className={shareBusy ? 'spin-icon' : ''} />
                    {shareBusy ? 'Checking...' : 'Check Status'}
                  </button>
                  <button
                    type="button"
                    className="text-link-btn"
                    disabled={shareBusy}
                    style={{ color: 'var(--rose-text)' }}
                    onClick={() => void onRevokeShareCard?.()}
                  >
                    <Trash2 size={12} /> Revoke Link
                  </button>
                </div>

                {shareCheckFeedback && shareCheckFeedback.tone !== 'synced' && (
                  <div
                    role="status"
                    className={`share-status-callout ${shareCheckFeedback.tone === 'error' ? 'is-error' : ''}`}
                  >
                    <div className="share-status-callout-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        {shareCheckFeedback.tone === 'error' ? (
                          <AlertCircle size={13} />
                        ) : (
                          <Clock size={13} />
                        )}
                        {shareCheckFeedback.tone === 'pending'
                          ? 'No client sign-off yet'
                          : shareCheckFeedback.tone === 'revoked'
                            ? 'Link unavailable'
                            : 'Unable to check status'}
                      </span>
                      <span style={{ fontSize: '0.71rem', fontWeight: 600, opacity: 0.82 }}>
                        Checked {new Date(shareCheckFeedback.checkedAtIso).toLocaleTimeString()}
                      </span>
                    </div>
                    <div>{shareCheckFeedback.message}</div>
                  </div>
                )}

                <div style={{ fontSize: '0.73rem', color: 'var(--ink-muted)', marginTop: '0.55rem' }}>
                  Auto-syncs when your client submits on their device · Expires{' '}
                  {new Date(activeShareCard.expiresAtIso).toLocaleDateString()}.
                </div>
              </div>
            )}
          </div>

          <div className="dialog-foot">
            {modalNotice ? (
              <span className="modal-inline-notice" role="status">
                <Check size={12} /> {modalNotice}
              </span>
            ) : (
              <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                {activeShareCard?.status === 'pending'
                  ? 'Polling for sign-off while tab is open'
                  : 'Ready to share asynchronously'}
              </span>
            )}
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {activeShareCard?.status === 'pending' && (
                <ChannelSendMenu
                  label="Send Link"
                  buttonClassName="btn btn-sm btn-emerald"
                  bundle={buildShareLinkInviteBundle(
                    shareUrl,
                    briefTitle,
                    questions.length,
                    exclusions,
                    sourceMeta
                  )}
                  onNotify={(msg) => showModalNotice(msg)}
                />
              )}
              <button type="button" className="btn btn-sm" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        </>
      )}
    </dialog>
  );
};
