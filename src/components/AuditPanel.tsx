import React, { useState } from 'react';
import {
  AlertOctagon,
  ChevronDown,
  ChevronUp,
  Quote,
  Sparkles,
} from 'lucide-react';
import type {
  AmbiguitySpread,
  AuditFinding,
  Citation,
  ContradictionItem,
  DecisionDimension,
  DomainPackKey,
  RequirementStatus,
} from '../engine/types';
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
  onDomainChange: (domain: DomainPackKey) => void;
  onCiteClick: (citation: Citation) => void;
}

type StatusFilter = 'All' | RequirementStatus;

export const AuditPanel: React.FC<AuditPanelProps> = ({
  findings,
  decisions,
  contradictions,
  ambiguitySpread,
  domain,
  engineMode,
  rejectedAiClaimsCount,
  highlightedFindingIds,
  onDomainChange,
  onCiteClick,
}) => {
  const [filter, setFilter] = useState<StatusFilter>('All');
  const [showMatrix, setShowMatrix] = useState<boolean>(false);

  const counts = {
    All: findings.length,
    Confirmed: findings.filter((f) => f.status === 'Confirmed').length,
    Unclear: findings.filter((f) => f.status === 'Unclear').length,
    Missing: findings.filter((f) => f.status === 'Missing').length,
    OutOfScope: findings.filter((f) => f.status === 'OutOfScope').length,
  };

  const STATUS_PRIORITY: Record<RequirementStatus, number> = {
    Missing: 0,
    Unclear: 1,
    OutOfScope: 2,
    Confirmed: 3,
  };

  const settledCount = decisions.filter((d) => d.status === 'Confirmed').length;

  const visibleFindings = (
    filter === 'All' ? findings : findings.filter((f) => f.status === filter)
  )
    .slice()
    .sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status]);

  const renderStatusLabel = (status: RequirementStatus) => {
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
        Paste or upload a client request on the left to see what’s clear and what’s missing.
      </div>
    );
  }

  const verdictHeadline =
    ambiguitySpread.unsettledCount === 0
      ? `Ready to quote — all ${decisions.length} key scope checks are answered.`
      : ambiguitySpread.riskLevel === 'High'
        ? `Wait before quoting — ${ambiguitySpread.unsettledCount} key scope checks need answers.`
        : `Almost ready — ${ambiguitySpread.unsettledCount} scope check${ambiguitySpread.unsettledCount === 1 ? '' : 's'} still need confirmation.`;

  const verdictClass =
    ambiguitySpread.unsettledCount === 0
      ? 'is-ready'
      : ambiguitySpread.riskLevel === 'High'
        ? 'is-risky'
        : '';

  const filterTabs: StatusFilter[] =
    counts.OutOfScope > 0
      ? ['All', 'Missing', 'Unclear', 'OutOfScope', 'Confirmed']
      : ['All', 'Missing', 'Unclear', 'Confirmed'];

  return (
    <div>
      {/* Calm 1-Paragraph Verdict Callout */}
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

        {ambiguitySpread.unsettledCount > 0 && (
          <p style={{ margin: '0.32rem 0 0', fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
            Without answers, this could mean anything from <strong>{ambiguitySpread.minimalInterpretation.toLowerCase()}</strong> up to <strong>{ambiguitySpread.maximalInterpretation.toLowerCase()}</strong>.
          </p>
        )}

        {rejectedAiClaimsCount > 0 && (
          <p style={{ margin: '0.35rem 0 0', fontSize: '0.74rem', color: 'var(--amber-text)', fontWeight: 600 }}>
            Blocked {rejectedAiClaimsCount} unquoted AI guess(es).
          </p>
        )}
      </div>

      {/* Contradictions (Only shown when real conflict exists) */}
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

      {/* Clean Filter Strip + Optional 9-Check Matrix Toggle */}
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
          {decisions.map((d) => (
            <div key={d.key} className="decision-cell">
              <div className="decision-cell-head">
                <span>{d.label}</span>
                {d.status === 'Confirmed' ? (
                  <span style={{ color: 'var(--emerald)' }}>✓</span>
                ) : d.status === 'Unclear' ? (
                  <span style={{ color: 'var(--amber-text)' }}>?</span>
                ) : (
                  <span style={{ color: 'var(--rose-text)' }}>—</span>
                )}
              </div>
              <div className="decision-cell-sub" title={d.summary}>
                {d.citation ? `"${d.citation.quote}"` : d.summary}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Clean Hairline-Separated Findings */}
      <div className="finding-list">
        {visibleFindings.map((f) => {
          const isHl = highlightedFindingIds.includes(f.id);
          return (
            <article key={f.id} className={`finding-row ${isHl ? 'highlighted' : ''}`}>
              <div className="finding-meta">
                {renderStatusLabel(f.status)}
                <span style={{ color: 'var(--ink-muted)' }}>· {f.category}</span>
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
                <div className="not-stated">Not stated in message</div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
};
