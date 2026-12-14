import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Lock,
  Play,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import type { BaselineSnapshot, ScopeDiffItem, ScopeDiffResult } from '../engine/types';
import { buildReplyBundle } from '../engine/exporters';
import { diffAgainstBaseline } from '../engine/riskAndDiff';
import { ChannelSendMenu } from './ChannelSendMenu';

function renderHighlightedFollowUp(text: string, items: ScopeDiffItem[]): React.ReactNode {
  if (!text.trim() || items.length === 0) return text;
  const lower = text.toLowerCase();
  const spans: Array<{ start: number; end: number; item: ScopeDiffItem }> = [];

  for (const item of items) {
    const q = item.phrase.trim();
    if (!q) continue;
    const idx = lower.indexOf(q.toLowerCase());
    if (idx !== -1) {
      spans.push({ start: idx, end: idx + q.length, item });
    }
  }

  if (spans.length === 0) return text;
  spans.sort((a, b) => a.start - b.start || b.end - a.end);

  const nonOverlapping: typeof spans = [];
  let cursor = 0;
  for (const s of spans) {
    if (s.start >= cursor) {
      nonOverlapping.push(s);
      cursor = s.end;
    }
  }

  const out: React.ReactNode[] = [];
  let pos = 0;
  for (const s of nonOverlapping) {
    if (s.start > pos) out.push(text.slice(pos, s.start));
    const cls =
      s.item.tier === 'InScopeClarification'
        ? 'hl-span hl-confirmed'
        : s.item.tier === 'BoundaryCheck'
          ? 'hl-span hl-unclear'
          : 'hl-span hl-extra';

    out.push(
      <mark key={`${s.start}-${s.item.id}`} className={cls} title={`${s.item.tierLabel}: ${s.item.reason}`}>
        {text.slice(s.start, s.end)}
      </mark>
    );
    pos = s.end;
  }
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}

interface ScopeCreepPanelProps {
  baseline: BaselineSnapshot | null;
  hasRequest?: boolean;
  isBaselineStale?: boolean;
  followUpMsg: string;
  onChangeFollowUp: (next: string) => void;
  briefTitle?: string;
  sourceMeta?: { sender?: string; subject?: string };
  onLockBaseline: () => void;
  onLockAndTryDemo?: () => void;
  onClearBaseline?: () => void;
  onTryDemo?: () => void;
  onBackToScope?: () => void;
  onCopy: (text: string, label: string) => void;
  onNotify?: (msg: string) => void;
}

export const ScopeCreepPanel: React.FC<ScopeCreepPanelProps> = ({
  baseline,
  hasRequest = true,
  isBaselineStale = false,
  followUpMsg,
  onChangeFollowUp,
  briefTitle,
  sourceMeta,
  onLockBaseline,
  onLockAndTryDemo,
  onClearBaseline,
  onTryDemo,
  onBackToScope,
  onCopy,
  onNotify,
}) => {
  const [showAgreedScope, setShowAgreedScope] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [copiedReply, setCopiedReply] = useState(false);

  const effectiveSourceMeta = useMemo(() => {
    if (sourceMeta?.sender) return sourceMeta;
    if (baseline?.respondentName && baseline.respondentName !== 'Sample Client Agreement') {
      return { ...sourceMeta, sender: baseline.respondentName };
    }
    return sourceMeta;
  }, [sourceMeta, baseline?.respondentName]);

  const planTitle = briefTitle?.trim() || baseline?.brief.title || 'Project Brief v1';

  const diffResult: ScopeDiffResult | null = useMemo(() => {
    if (!baseline) return null;
    return diffAgainstBaseline(baseline, followUpMsg);
  }, [baseline, followUpMsg]);

  const defaultPersonalizedReply = useMemo(() => {
    if (!diffResult?.suggestedReply) return '';
    return buildReplyBundle(diffResult.suggestedReply, planTitle, effectiveSourceMeta).emailBody;
  }, [diffResult?.suggestedReply, planTitle, effectiveSourceMeta]);

  useEffect(() => {
    setReplyDraft(defaultPersonalizedReply);
  }, [defaultPersonalizedReply]);

  const replyBundle = useMemo(
    () => buildReplyBundle(replyDraft, planTitle, effectiveSourceMeta),
    [replyDraft, planTitle, effectiveSourceMeta]
  );

  if (!baseline) {
    return (
      <div style={{ textAlign: 'center', padding: '1.8rem 1rem' }}>
        <Lock size={28} color="var(--emerald)" style={{ marginBottom: '0.55rem' }} />
        <h2 style={{ margin: '0 0 0.4rem', fontSize: '1.08rem', color: 'var(--ink)' }}>
          {hasRequest
            ? 'Save your current project plan to check for extra work'
            : 'No original brief saved yet'}
        </h2>
        <p
          style={{
            margin: '0 auto 1.15rem',
            maxWidth: '50ch',
            fontSize: '0.86rem',
            color: 'var(--ink-secondary)',
            lineHeight: 1.55,
          }}
        >
          {hasRequest
            ? 'Save your project brief from Step 1 as the agreed plan. Once saved, paste any new email or Slack note to see what was already covered and what is extra.'
            : 'To check whether a client’s new message asks for extra work, BriefReady needs your agreed plan from Step 1. Try a quick example or start with a request first.'}
        </p>

        <div style={{ display: 'flex', justifyContent: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
          {hasRequest ? (
            <>
              <button type="button" className="btn btn-emerald" onClick={onLockBaseline}>
                <Lock size={14} /> Save Current Project Plan →
              </button>
              {onLockAndTryDemo && (
                <button type="button" className="btn" onClick={onLockAndTryDemo}>
                  <Play size={14} /> Save &amp; Try Sample Extra Request →
                </button>
              )}
              {onBackToScope && (
                <button type="button" className="btn" onClick={onBackToScope}>
                  <ArrowLeft size={14} /> Back to 1. Check a Request
                </button>
              )}
            </>
          ) : (
            <>
              {onTryDemo && (
                <button type="button" className="btn btn-emerald" onClick={onTryDemo}>
                  <Play size={14} /> Try Live Demo →
                </button>
              )}
              {onBackToScope && (
                <button type="button" className="btn" onClick={onBackToScope}>
                  <ArrowLeft size={14} /> Step 1: Enter Client Request
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  const isReplyEdited = Boolean(
    defaultPersonalizedReply && replyDraft.trim() !== defaultPersonalizedReply.trim()
  );

  const extraItems = diffResult
    ? diffResult.items.filter((i) => i.tier === 'MaterialChangeOrder')
    : [];
  const clarityItems = diffResult
    ? diffResult.items.filter((i) => i.tier === 'BoundaryCheck')
    : [];
  const includedItems = diffResult
    ? diffResult.items.filter((i) => i.tier === 'InScopeClarification')
    : [];

  const handleCopyReply = () => {
    if (!replyBundle.emailBody) return;
    onCopy(replyBundle.emailBody, 'Client Reply');
    setCopiedReply(true);
    setTimeout(() => setCopiedReply(false), 1600);
  };

  return (
    <>
      {/* Left Sheet: Original Plan + Follow-Up Message + Highlighted Quotes */}
      <section className="sheet scope-sheet" aria-label="Client Follow-Up Message">
        <div className="sheet-header">
          <h2 className="sheet-title">Client’s New Follow-Up</h2>
          <span className="sheet-pill-muted">
            <Lock size={11} /> Plan saved
          </span>
        </div>

        <div className="sheet-body">
          {/* Compact Collapsible Original Plan Bar */}
          <div className="scope-plan-bar">
            <div className="scope-plan-top">
              <div className="scope-plan-meta">
                <Lock size={13} color="var(--emerald)" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <span className="scope-plan-name">Agreed Plan: {planTitle}</span>
                  {baseline.respondentName && (
                    <span className="scope-plan-signer"> · Approved by {baseline.respondentName}</span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                {isBaselineStale && (
                  <button
                    type="button"
                    className="btn btn-sm scope-sync-btn"
                    onClick={onLockBaseline}
                  >
                    Brief updated — Update Plan
                  </button>
                )}
                <button
                  type="button"
                  className="text-link-btn"
                  aria-expanded={showAgreedScope}
                  onClick={() => setShowAgreedScope((prev) => !prev)}
                >
                  {showAgreedScope ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  {showAgreedScope ? 'Hide Plan' : 'Show Plan'}
                </button>
                {onClearBaseline && (
                  <button type="button" className="text-link-btn" onClick={onClearBaseline}>
                    Clear Plan
                  </button>
                )}
              </div>
            </div>

            {showAgreedScope && (
              <div className="scope-plan-drawer">
                <div>
                  <strong>Agreed scope ({baseline.lockedAt}):</strong>{' '}
                  {baseline.confirmedStatements.length > 0
                    ? baseline.confirmedStatements.slice(0, 6).join(' · ')
                    : 'See Final Brief tab'}
                </div>
                {baseline.excludedStatements.length > 0 && (
                  <div style={{ marginTop: '0.25rem' }}>
                    <strong>Not included:</strong> {baseline.excludedStatements.join(', ')}
                  </div>
                )}
                <div style={{ marginTop: '0.45rem' }}>
                  <button type="button" className="btn btn-sm" onClick={onLockBaseline}>
                    Update Plan from Step 1
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Follow-up Client Message Input */}
          <div className="filter-row" style={{ marginBottom: '0.4rem' }}>
            <label htmlFor="scope-diff-input" className="doc-label">
              Paste New Follow-Up Message
            </label>
            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onChangeFollowUp(
                    'Can we add a phone number field to the contact form and change button color?'
                  )
                }
              >
                Example: Minor Tweak
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onChangeFollowUp(
                    'Hey! Quick addition before Friday: please add a phone number field to the contact form. Also can we add Apple Pay and build the blog in WordPress?'
                  )
                }
              >
                Example: Extra Work
              </button>
            </div>
          </div>

          <textarea
            id="scope-diff-input"
            className="request-textarea"
            style={{ minHeight: 96, marginBottom: '0.75rem' }}
            value={followUpMsg}
            onChange={(e) => onChangeFollowUp(e.target.value)}
            placeholder="Paste your client’s new email, Slack, or WhatsApp message here — or click an example above..."
          />

          {diffResult && diffResult.items.length > 0 && followUpMsg.trim() && (
            <div className="verbatim-box">
              <div className="verbatim-head">
                <span>Detected Phrases in Client Follow-up</span>
                <span className="mini-legend">
                  <span className="mini-legend-item">
                    <span className="legend-dot is-confirmed" /> Included
                  </span>
                  <span className="mini-legend-item">
                    <span className="legend-dot is-unclear" /> Clarity
                  </span>
                  <span className="mini-legend-item">
                    <span className="legend-dot is-extra" /> Extra
                  </span>
                </span>
              </div>
              <div className="verbatim-body">{renderHighlightedFollowUp(followUpMsg, diffResult.items)}</div>
            </div>
          )}
        </div>
      </section>

      {/* Right Sheet: Clear Verdict + Grouped Breakdown + Editable Ready Reply */}
      <section className="sheet scope-sheet" aria-label="Scope Verdict and Reply">
        <div className="sheet-header">
          <h2 className="sheet-title">Scope Verdict &amp; Reply</h2>
          {diffResult && followUpMsg.trim() && (
            <span className="sheet-pill-muted">
              {extraItems.length} Extra · {includedItems.length} Included
            </span>
          )}
        </div>

        <div className="sheet-body">
          {!followUpMsg.trim() || !diffResult ? (
            <div className="verdict-callout" style={{ background: 'var(--surface-soft)', borderColor: 'var(--border)' }}>
              <strong>Ready when you are.</strong> Paste a client follow-up message on the left — or click{' '}
              <em>Example: Minor Tweak</em> or <em>Example: Extra Work</em> — to check it against your saved plan.
            </div>
          ) : (
            <>
              {/* 1-Line Verdict Banner */}
              {extraItems.length > 0 ? (
                <div className="verdict-callout is-risky" style={{ marginBottom: '0.75rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--rose-text)' }}>
                    Extra work detected — {extraItems.length}{' '}
                    {extraItems.length === 1 ? 'item outside' : 'items outside'} your agreed plan
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', marginTop: '0.15rem' }}>
                    Consider quoting separately or scheduling for Phase 2 before starting.
                  </div>
                </div>
              ) : clarityItems.length > 0 ? (
                <div className="verdict-callout is-cobalt" style={{ marginBottom: '0.75rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--cobalt)' }}>
                    {clarityItems.length} unclear {clarityItems.length === 1 ? 'detail' : 'details'} to confirm before quoting
                  </div>
                </div>
              ) : (
                <div className="verdict-callout is-ready" style={{ marginBottom: '0.75rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--emerald)' }}>
                    Covered by your agreed plan — no extra charge needed
                  </div>
                </div>
              )}

              {/* Compact Grouped Breakdown Rows */}
              <div className="compact-verdict-list">
                {extraItems.length > 0 && (
                  <div className="compact-verdict-row is-extra">
                    <div className="compact-verdict-head">
                      <span className="badge badge-missing">
                        <ShieldAlert size={12} /> Extra Work ({extraItems.length})
                      </span>
                      <span className="compact-verdict-note">Not in agreed plan — quote or save for Phase 2</span>
                    </div>
                    <div className="compact-phrase-chips">
                      {extraItems.map((item) => (
                        <span key={item.id} className="compact-phrase-chip is-extra" title={item.reason}>
                          &ldquo;{item.phrase}&rdquo;
                          {item.tierLabel === 'Previously Excluded' && (
                            <span className="compact-chip-tag">· excluded earlier</span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {clarityItems.length > 0 && (
                  <div className="compact-verdict-row is-clarity">
                    <div className="compact-verdict-head">
                      <span className="badge badge-unclear">
                        <AlertTriangle size={12} /> Needs Clarity ({clarityItems.length})
                      </span>
                      <span className="compact-verdict-note">Ask the client to confirm specifics first</span>
                    </div>
                    <div className="compact-phrase-chips">
                      {clarityItems.map((item) => (
                        <span key={item.id} className="compact-phrase-chip is-clarity" title={item.reason}>
                          &ldquo;{item.phrase}&rdquo;
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {includedItems.length > 0 && (
                  <div className="compact-verdict-row is-included">
                    <div className="compact-verdict-head">
                      <span className="badge badge-confirmed">
                        <CheckCircle2 size={12} /> Included in Plan ({includedItems.length})
                      </span>
                      <span className="compact-verdict-note">Covered by your agreed scope</span>
                    </div>
                    <div className="compact-phrase-chips">
                      {includedItems.map((item) => (
                        <span key={item.id} className="compact-phrase-chip is-included" title={item.reason}>
                          &ldquo;{item.phrase}&rdquo;
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {diffResult.items.length === 0 && (
                  <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', padding: '0.25rem 0' }}>
                    No distinct new features, exclusions, or tweaks detected in that message.
                  </div>
                )}
              </div>

              {/* Editable Ready-to-Send Reply Box */}
              <div className="preview-box" style={{ marginTop: '0.8rem' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.45rem',
                    marginBottom: '0.5rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <label htmlFor="ready-reply-textarea" className="doc-label">
                      Ready-to-Send Reply
                    </label>
                    {isReplyEdited && (
                      <>
                        <span className="badge badge-draft">Edited</span>
                        <button
                          type="button"
                          className="text-link-btn"
                          onClick={() => setReplyDraft(defaultPersonalizedReply)}
                        >
                          <RotateCcw size={11} /> Reset draft
                        </button>
                      </>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-sm btn-primary" onClick={handleCopyReply}>
                      {copiedReply ? <Check size={13} /> : <Copy size={13} />}
                      {copiedReply ? 'Copied!' : 'Copy Reply'}
                    </button>
                    <ChannelSendMenu
                      label="Send Reply"
                      buttonClassName="btn btn-sm btn-emerald"
                      bundle={replyBundle}
                      onNotify={(msg) => onNotify?.(msg)}
                    />
                  </div>
                </div>

                <textarea
                  id="ready-reply-textarea"
                  className="reply-editor-textarea"
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                />
              </div>
            </>
          )}
        </div>
      </section>
    </>
  );
};
