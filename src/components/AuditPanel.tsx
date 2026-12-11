import React, { useState } from 'react';
import {
  AlertOctagon,
  Check,
  ChevronDown,
  ChevronUp,
  Mail,
  Quote,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  AmbiguitySpread,
  AuditFinding,
  BuilderDecisionResolution,
  Citation,
  ClientQuestion,
  ContradictionItem,
  DecisionDimension,
  DecisionDimensionKey,
  DomainPackKey,
  RequirementStatus,
} from '../engine/types';
import { DECISION_CARD_TEMPLATES } from '../engine/briefBuilder';
import { DOMAIN_PACKS } from '../engine/lexicon';

interface AuditPanelProps {
  findings: AuditFinding[];
  decisions: DecisionDimension[];
  contradictions: ContradictionItem[];
  ambiguitySpread: AmbiguitySpread;
  domain: DomainPackKey;
  engineMode: 'deterministic' | 'hybrid_verified';
  rejectedAiClaimsCount: number;
  highlightedFindingIds: string[];
  builderResolutions: Partial<Record<DecisionDimensionKey, BuilderDecisionResolution>>;
  questions: ClientQuestion[];
  onDomainChange: (domain: DomainPackKey) => void;
  onCiteClick: (citation: Citation) => void;
  onResolveInline: (key: DecisionDimensionKey, label: string, value: string) => void;
  onClearInline: (key: DecisionDimensionKey) => void;
  onToggleQuestion: (key: DecisionDimensionKey) => void;
}

type StatusFilter = 'All' | RequirementStatus;

const STATUS_PRIORITY: Record<RequirementStatus, number> = {
  Missing: 0,
  Unclear: 1,
  OutOfScope: 2,
  Confirmed: 3,
};

export const AuditPanel: React.FC<AuditPanelProps> = ({
  findings,
  decisions,
  contradictions,
  ambiguitySpread,
  domain,
  engineMode,
  rejectedAiClaimsCount,
  highlightedFindingIds,
  builderResolutions,
  questions,
  onDomainChange,
  onCiteClick,
  onResolveInline,
  onClearInline,
  onToggleQuestion,
}) => {
  const [filter, setFilter] = useState<StatusFilter>('All');
  const [showMatrix, setShowMatrix] = useState<boolean>(false);
  const [showConfirmedDrawer, setShowConfirmedDrawer] = useState<boolean>(false);

  const counts = {
    All: findings.length,
    Confirmed: findings.filter((f) => f.status === 'Confirmed').length,
    Unclear: findings.filter((f) => f.status === 'Unclear').length,
    Missing: findings.filter((f) => f.status === 'Missing').length,
    OutOfScope: findings.filter((f) => f.status === 'OutOfScope').length,
  };

  const settledCount = decisions.filter((d) => d.status === 'Confirmed').length;
  const draftedCount = decisions.filter(
    (d) => d.status !== 'Confirmed' && Boolean(builderResolutions[d.key])
  ).length;
  const remainingUnresolved = Math.max(0, decisions.length - settledCount - draftedCount);

  const sortedFindings = findings
    .slice()
    .sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status]);

  const hasNonConfirmed = counts.Missing + counts.Unclear + counts.OutOfScope > 0;
  const actionableFindings = sortedFindings.filter((f) => f.status !== 'Confirmed');
  const confirmedFindings = sortedFindings.filter((f) => f.status === 'Confirmed');

  const visibleFindings =
    filter === 'All'
      ? hasNonConfirmed
        ? actionableFindings
        : sortedFindings
      : sortedFindings.filter((f) => f.status === filter);

  const renderStatusLabel = (status: RequirementStatus, isDrafted: boolean) => {
    if (isDrafted) {
      return (
        <span className="status-label" style={{ color: 'var(--cobalt)' }}>
          <span className="status-dot" style={{ background: 'var(--cobalt)' }} />
          Builder Draft
        </span>
      );
    }
    if (status === 'Confirmed') {
      return (
        <span className="status-label" style={{ color: 'var(--emerald)' }}>
          <span className="status-dot" style={{ background: 'var(--emerald)' }} />
          Confirmed
        </span>
      );
    }
    if (status === 'Unclear') {
      return (
        <span className="status-label" style={{ color: 'var(--amber-text)' }}>
          <span className="status-dot" style={{ background: '#d97706' }} />
          Vague
        </span>
      );
    }
    if (status === 'OutOfScope') {
      return (
        <span className="status-label" style={{ color: 'var(--slate-text)' }}>
          <span className="status-dot" style={{ background: '#64748b' }} />
          Not Wanted
        </span>
      );
    }
    return (
      <span className="status-label" style={{ color: 'var(--rose-text)' }}>
        <span className="status-dot" style={{ background: 'var(--rose-text)' }} />
        Missing
      </span>
    );
  };

  if (findings.length === 0) {
    return (
      <div style={{ color: 'var(--ink-muted)', textAlign: 'center', padding: '2.5rem 1rem' }}>
        Paste or drop a client request on the left to see what’s clear and what’s missing.
      </div>
    );
  }

  const verdictHeadline =
    remainingUnresolved === 0 && draftedCount === 0
      ? `Ready to quote — all ${decisions.length} key scope checks are confirmed.`
      : remainingUnresolved === 0
        ? `${settledCount} of ${decisions.length} confirmed (${draftedCount} builder draft${draftedCount === 1 ? '' : 's'} queued for client sign-off).`
        : ambiguitySpread.riskLevel === 'High'
          ? `Wait before quoting — ${remainingUnresolved} of ${decisions.length} key scope checks still need answers.`
          : `${settledCount} of ${decisions.length} checks confirmed — ${remainingUnresolved} still need client answers.`;

  const verdictClass =
    remainingUnresolved === 0 && draftedCount === 0
      ? 'is-ready'
      : remainingUnresolved > 0 && ambiguitySpread.riskLevel === 'High'
        ? 'is-risky'
        : '';

  const filterTabs: StatusFilter[] =
    counts.OutOfScope > 0
      ? ['All', 'Missing', 'Unclear', 'OutOfScope', 'Confirmed']
      : ['All', 'Missing', 'Unclear', 'Confirmed'];

  const renderFindingCard = (f: AuditFinding) => {
    const isHl = highlightedFindingIds.includes(f.id);
    const decKey = f.decisionKey;
    const resolution = decKey ? builderResolutions[decKey] : undefined;
    const isOpenGap = (f.status === 'Missing' || f.status === 'Unclear') && Boolean(decKey);
    const matchingQ = decKey ? questions.find((q) => q.decisionKey === decKey) : undefined;
    const presetOptions = decKey ? DECISION_CARD_TEMPLATES[decKey]?.options ?? [] : [];

    return (
      <article key={f.id} className={`finding-row ${isHl ? 'highlighted' : ''}`}>
        <div className="finding-meta">
          {renderStatusLabel(f.status, Boolean(isOpenGap && resolution))}
          <span style={{ color: 'var(--ink-muted)' }}>· {f.category}</span>
          {isOpenGap && resolution && (
            <span className="badge badge-draft">Needs client sign-off</span>
          )}
        </div>
        <h2 className="finding-title">{f.title}</h2>
        <p className="finding-detail">{f.detail}</p>

        {f.citation ? (
          <button
            type="button"
            className="quote-link"
            onClick={() => onCiteClick(f.citation!)}
          >
            <Quote size={10} />
            <span>&ldquo;{f.citation.quote}&rdquo;</span>
          </button>
        ) : (
          !resolution && <div className="not-stated">Not stated in message</div>
        )}

        {isOpenGap && decKey && (
          <div className="inline-resolve-row">
            {presetOptions.slice(0, 3).map((opt) => {
              const isSelected = resolution?.value === opt.value;
              return (
                <button
                  key={opt.label}
                  type="button"
                  className={`inline-chip ${isSelected ? 'active' : ''}`}
                  onClick={() =>
                    isSelected
                      ? onClearInline(decKey)
                      : onResolveInline(decKey, opt.label, opt.value)
                  }
                  title="Draft this answer into Brief and queue for client confirmation"
                >
                  {isSelected && <Check size={10} style={{ marginRight: 3, verticalAlign: 'middle' }} />}
                  {opt.label}
                </button>
              );
            })}

            {matchingQ && (
              <button
                type="button"
                className={`inline-chip ${matchingQ.included ? 'active' : ''}`}
                style={
                  matchingQ.included
                    ? { background: 'var(--emerald)', borderColor: 'var(--emerald)', color: '#fff' }
                    : undefined
                }
                onClick={() => onToggleQuestion(decKey)}
              >
                <Mail size={10} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                {matchingQ.included ? 'Ask Client ✓' : '+ Ask Client'}
              </button>
            )}

            {resolution && (
              <button
                type="button"
                className="text-link-btn"
                onClick={() => onClearInline(decKey)}
              >
                <RotateCcw size={11} /> Undo
              </button>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div>
      <div className={`verdict-callout ${verdictClass}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--ink)' }}>
            {verdictHeadline}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <label htmlFor="domain-pack-select" className="visually-hidden">
              Project Type
            </label>
            <select
              id="domain-pack-select"
              value={domain}
              onChange={(e) => onDomainChange(e.target.value as DomainPackKey)}
              style={{
                border: '1px solid var(--border-strong)',
                borderRadius: '999px',
                padding: '0.18rem 0.6rem',
                fontSize: '0.73rem',
                fontWeight: 600,
                background: 'var(--surface)',
                color: 'var(--ink)',
              }}
            >
              {Object.values(DOMAIN_PACKS).map((pack) => (
                <option key={pack.key} value={pack.key}>
                  {pack.shortLabel}
                </option>
              ))}
            </select>
            {engineMode === 'hybrid_verified' && (
              <span className="badge badge-cobalt">
                <Sparkles size={10} /> AI Verified
              </span>
            )}
          </div>
        </div>

        {remainingUnresolved > 0 && (
          <p style={{ margin: '0.32rem 0 0', fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
            Without confirmation, this could mean anything from <strong>{ambiguitySpread.minimalInterpretation.toLowerCase()}</strong> up to <strong>{ambiguitySpread.maximalInterpretation.toLowerCase()}</strong>.
          </p>
        )}

        {rejectedAiClaimsCount > 0 && (
          <p style={{ margin: '0.35rem 0 0', fontSize: '0.74rem', color: 'var(--amber-text)', fontWeight: 600 }}>
            Blocked {rejectedAiClaimsCount} unquoted AI guess(es).
          </p>
        )}
      </div>

      {contradictions.length > 0 && (
        <div className="clash-banner" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.83rem', color: 'var(--rose-text)', marginBottom: '0.25rem' }}>
            <AlertOctagon size={15} />
            Conflicting details in client’s message
          </div>
          {contradictions.map((c) => (
            <div key={c.id} style={{ fontSize: '0.79rem', marginTop: '0.3rem' }}>
              <strong>{c.title}:</strong> {c.detail}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.25rem' }}>
                <button type="button" className="quote-link" style={{ marginTop: 0 }} onClick={() => onCiteClick(c.quoteA)}>
                  &ldquo;{c.quoteA.quote}&rdquo;
                </button>
                <button type="button" className="quote-link" style={{ marginTop: 0 }} onClick={() => onCiteClick(c.quoteB)}>
                  &ldquo;{c.quoteB.quote}&rdquo;
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="filter-row">
        <div className="filter-pills">
          {filterTabs.map((tab) => (
            <button
              key={tab}
              type="button"
              className={`filter-pill ${filter === tab ? 'active' : ''}`}
              onClick={() => setFilter(tab)}
            >
              {tab === 'OutOfScope' ? 'Not Wanted' : tab === 'Unclear' ? 'Vague' : tab} ({counts[tab]})
            </button>
          ))}
        </div>

        <button
          type="button"
          className="text-link-btn"
          onClick={() => setShowMatrix((v) => !v)}
        >
          {settledCount}/9 checks {showMatrix ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {showMatrix && (
        <div className="decision-grid">
          {decisions.map((d) => {
            const hasDraft = Boolean(builderResolutions[d.key]);
            return (
              <div key={d.key} className="decision-cell">
                <div className="decision-cell-head">
                  <span>{d.label}</span>
                  {d.status === 'Confirmed' ? (
                    <span style={{ color: 'var(--emerald)' }}>✓</span>
                  ) : hasDraft ? (
                    <span style={{ color: 'var(--cobalt)' }}>Draft</span>
                  ) : d.status === 'Unclear' ? (
                    <span style={{ color: 'var(--amber-text)' }}>?</span>
                  ) : (
                    <span style={{ color: 'var(--rose-text)' }}>—</span>
                  )}
                </div>
                <div className="decision-cell-sub" title={d.summary}>
                  {builderResolutions[d.key]?.label ?? (d.citation ? `"${d.citation.quote}"` : d.summary)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="finding-list">
        {visibleFindings.map(renderFindingCard)}
      </div>

      {filter === 'All' && hasNonConfirmed && confirmedFindings.length > 0 && (
        <div>
          <button
            type="button"
            className="confirmed-drawer-btn"
            onClick={() => setShowConfirmedDrawer((v) => !v)}
          >
            <span>Confirmed facts ({confirmedFindings.length})</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              {showConfirmedDrawer ? 'Hide' : 'Show'}
              {showConfirmedDrawer ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {showConfirmedDrawer && (
            <div className="finding-list" style={{ marginTop: '0.25rem' }}>
              {confirmedFindings.map(renderFindingCard)}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
