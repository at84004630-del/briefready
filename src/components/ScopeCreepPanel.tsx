import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Lock,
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
          : 'hl-span';
    const extraStyle =
      s.item.tier === 'MaterialChangeOrder'
        ? { background: 'var(--rose-bg)', borderBottom: '2px solid var(--rose-text)', color: 'var(--rose-text)' }
        : undefined;

    out.push(
      <mark key={`${s.start}-${s.item.id}`} className={cls} style={extraStyle} title={`${s.item.tierLabel}: ${s.item.reason}`}>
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
  briefTitle?: string;
  sourceMeta?: { sender?: string; subject?: string };
  onLockBaseline: () => void;
  onBackToScope?: () => void;
  onCopy: (text: string, label: string) => void;
  onNotify?: (msg: string) => void;
}

export const ScopeCreepPanel: React.FC<ScopeCreepPanelProps> = ({
  baseline,
  hasRequest = true,
  briefTitle,
  sourceMeta,
  onLockBaseline,
  onBackToScope,
  onCopy,
  onNotify,
}) => {
  const [followUpMsg, setFollowUpMsg] = useState(
    'Hey! Quick addition before Friday: please add a phone number field to the contact form. Also can we add Apple Pay and build the blog in WordPress?'
  );
  const [copiedReply, setCopiedReply] = useState(false);

  const diffResult: ScopeDiffResult | null = useMemo(() => {
    if (!baseline) return null;
    return diffAgainstBaseline(baseline, followUpMsg);
  }, [baseline, followUpMsg]);

  if (!baseline) {
    return (
      <div style={{ textAlign: 'center', padding: '1.8rem 1rem' }}>
        <Lock size={28} color="var(--emerald)" style={{ marginBottom: '0.5rem' }} />
        <h2 style={{ margin: '0 0 0.35rem', fontSize: '1.02rem' }}>
          Lock Baseline v1 to Activate the Scope-Creep Shield
        </h2>
        <p style={{ margin: '0 auto 1rem', maxWidth: '48ch', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
          {hasRequest
            ? 'Once your brief is confirmed (or signed off via the 60s Decision Card), lock Baseline v1. Any future client Slack/email message will be diffed against v1 to separate minor clarifications from billable Change Orders.'
            : 'Paste or choose a client request in "1. Check a Request" first so there is a v1 brief to protect.'}
        </p>
        {hasRequest ? (
          <button type="button" className="btn btn-emerald" onClick={onLockBaseline}>
            <Lock size={14} /> Lock Current Brief as Baseline v1
          </button>
        ) : (
          onBackToScope && (
            <button type="button" className="btn btn-cobalt" onClick={onBackToScope}>
              1. Check a Request First →
            </button>
          )
        )}
      </div>
    );
  }

  const handleCopyReply = () => {
    if (!diffResult) return;
    onCopy(diffResult.suggestedReply, 'Change-Order Reply');
    setCopiedReply(true);
    setTimeout(() => setCopiedReply(false), 1600);
  };

  return (
    <div>
      {/* Baseline Snapshot Summary */}
      <div className="verdict-callout is-ready">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.85rem', color: 'var(--emerald)' }}>
            <Lock size={14} />
            Baseline v1 Locked ({baseline.lockedAt})
            {baseline.respondentName && ` · Signed off by ${baseline.respondentName}`}
          </div>
          <button type="button" className="btn btn-sm" onClick={onLockBaseline}>
            Refresh Snapshot
          </button>
        </div>
        <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', marginTop: '0.35rem' }}>
          <strong>Confirmed deliverables/features:</strong>{' '}
          {baseline.confirmedStatements.length > 0
            ? baseline.confirmedStatements.slice(0, 6).join(' · ')
            : 'See Brief tab'}
          {baseline.excludedStatements.length > 0 && (
            <>
              {' '}
              | <strong>Excluded:</strong> {baseline.excludedStatements.join(', ')}
            </>
          )}
        </div>
      </div>

      {/* Follow-up Client Message Input */}
      <div className="filter-row" style={{ marginBottom: '0.4rem' }}>
        <label htmlFor="scope-diff-input" className="doc-label">
          Compare Client Follow-up Against Baseline v1
        </label>
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              setFollowUpMsg('Can we add a phone number field to the contact form and change button color?')
            }
          >
            Example: Minor Tweak
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              setFollowUpMsg(
                'Hey! Quick addition before Friday: please add a phone number field to the contact form. Also can we add Apple Pay and build the blog in WordPress?'
              )
            }
          >
            Example: Scope Creep
          </button>
        </div>
      </div>

      <textarea
        id="scope-diff-input"
        className="request-textarea"
        style={{ minHeight: 96, marginBottom: '0.85rem' }}
        value={followUpMsg}
        onChange={(e) => setFollowUpMsg(e.target.value)}
        placeholder="Paste a new mid-project Slack or email message from your client..."
      />

      {diffResult && (
        <>
          {diffResult.items.length > 0 && followUpMsg.trim() && (
            <div className="verbatim-box" style={{ marginBottom: '0.85rem' }}>
              <div className="verbatim-head">
                <span>Detected Phrases in Client Follow-up</span>
              </div>
              <div className="verbatim-body">{renderHighlightedFollowUp(followUpMsg, diffResult.items)}</div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
            <span className="badge badge-confirmed">
              {diffResult.clarificationCount} In-Scope Clarification
            </span>
            <span className="badge badge-unclear">
              {diffResult.boundaryCount} Boundary Check
            </span>
            <span className="badge badge-missing">
              {diffResult.materialCount} Material Change Order
            </span>
          </div>

          <div className="finding-list">
            {diffResult.items.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                No distinct deliverables, tweaks, or scope changes detected in this message.
              </div>
            ) : (
              diffResult.items.map((item) => (
                <article key={item.id} className="finding-row">
                  <div className="finding-meta">
                    {item.tier === 'InScopeClarification' && (
                      <span className="badge badge-confirmed">
                        <CheckCircle2 size={12} /> {item.tierLabel}
                      </span>
                    )}
                    {item.tier === 'BoundaryCheck' && (
                      <span className="badge badge-unclear">
                        <AlertTriangle size={12} /> {item.tierLabel}
                      </span>
                    )}
                    {item.tier === 'MaterialChangeOrder' && (
                      <span className="badge badge-missing">
                        <ShieldAlert size={12} /> {item.tierLabel}
                      </span>
                    )}
                  </div>
                  <h2 className="finding-title">&ldquo;{item.phrase}&rdquo;</h2>
                  <p className="finding-detail">{item.reason}</p>
                </article>
              ))
            )}
          </div>

          <div className="preview-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span className="doc-label">Drafted Change-Order / Boundary Response</span>
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-sm btn-primary" onClick={handleCopyReply}>
                  {copiedReply ? <Check size={13} /> : <Copy size={13} />}
                  {copiedReply ? 'Copied!' : 'Copy Response'}
                </button>
                <ChannelSendMenu
                  label="Send Reply"
                  buttonClassName="btn btn-sm btn-emerald"
                  bundle={buildReplyBundle(
                    diffResult.suggestedReply,
                    briefTitle ?? baseline.brief.title,
                    sourceMeta
                  )}
                  onNotify={(msg) => onNotify?.(msg)}
                />
              </div>
            </div>
            <pre className="preview-pre">{diffResult.suggestedReply}</pre>
          </div>
        </>
      )}
    </div>
  );
};
