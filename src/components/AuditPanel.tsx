import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Check,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  Mail,
  Quote,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  AmbiguitySpread,
  AuditFinding,
  BuilderDecisionResolution,
  Citation,
  ClientQuestion,
  ContradictionItem,
  CustomDomainPack,
  DecisionDimension,
  DecisionDimensionKey,
  DomainPackKey,
  FindingCategory,
  RequirementStatus,
} from '../engine/types';
import { getContextualDecisionOptions } from '../engine/briefBuilder';
import { DOMAIN_PACKS } from '../engine/lexicon';
import type { HybridRunStatus } from '../shared/relayTypes';

const CATEGORY_LABELS: Record<FindingCategory, string> = {
  Deliverable: 'Deliverable',
  Feature: 'Feature',
  Constraint: 'Preference / Limit',
  Timeline: 'Timeline',
  Responsibility: 'Who Does What',
  AudienceGoal: 'Audience & Goal',
  Decision: 'Missing Detail',
  Exclusion: 'Left Out',
};

interface AuditPanelProps {
  findings: AuditFinding[];
  decisions: DecisionDimension[];
  contradictions: ContradictionItem[];
  ambiguitySpread: AmbiguitySpread;
  domain: DomainPackKey;
  activeRubricId?: string;
  customDomains?: CustomDomainPack[];
  engineMode: 'deterministic' | 'hybrid_verified';
  hybridStatus?: HybridRunStatus;
  hybridStatusNote?: string | null;
  rejectedAiClaimsCount: number;
  highlightedFindingIds: string[];
  builderResolutions: Partial<Record<DecisionDimensionKey, BuilderDecisionResolution>>;
  questions: ClientQuestion[];
  onDomainChange: (domain: DomainPackKey) => void;
  onSelectRubric?: (rubricId: string) => void;
  onOpenCustomizeRubrics?: () => void;
  onCiteClick: (citation: Citation) => void;
  onResolveInline: (key: DecisionDimensionKey, label: string, value: string) => void;
  onClearInline: (key: DecisionDimensionKey) => void;
  onToggleQuestion: (key: DecisionDimensionKey) => void;
  onOpenDecisionCard: () => void;
  onGoToBrief: () => void;
  questionsSlot?: React.ReactNode;
}

type StatusView = 'Open' | 'Confirmed' | 'NotWanted' | 'All';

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
  activeRubricId,
  customDomains = [],
  engineMode,
  hybridStatus = 'idle',
  hybridStatusNote = null,
  rejectedAiClaimsCount,
  highlightedFindingIds,
  builderResolutions,
  questions,
  onDomainChange,
  onSelectRubric,
  onOpenCustomizeRubrics,
  onCiteClick,
  onResolveInline,
  onClearInline,
  onToggleQuestion,
  onOpenDecisionCard,
  onGoToBrief,
  questionsSlot,
}) => {
  const [filter, setFilter] = useState<StatusView>('Open');
  const [showMatrix, setShowMatrix] = useState(false);
  const [showVerifiedDrawer, setShowVerifiedDrawer] = useState(false);
  const [showPolishDrawer, setShowPolishDrawer] = useState(false);
  const [showQuestionsDrawer, setShowQuestionsDrawer] = useState(false);
  const [expandedGapId, setExpandedGapId] = useState<string | null>(null);
  const [customAnswerText, setCustomAnswerText] = useState<string>('');

  const sortedFindings = findings
    .slice()
    .sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status]);

  const allCoreSettled = decisions.length > 0 && decisions.every((d) => d.status === 'Confirmed');
  const decisionStatusMap = new Map(decisions.map((d) => [d.key, d.status]));

  const allOpenFindings = sortedFindings.filter(
    (f) => f.status === 'Missing' || f.status === 'Unclear'
  );
  const polishFindings = allCoreSettled
    ? allOpenFindings.filter((f) => Boolean(f.decisionKey && decisionStatusMap.get(f.decisionKey) === 'Confirmed'))
    : [];
  const polishIds = new Set(polishFindings.map((f) => f.id));
  const openFindings = allOpenFindings.filter((f) => !polishIds.has(f.id));
  const confirmedFindings = sortedFindings.filter((f) => f.status === 'Confirmed');
  const excludedFindings = sortedFindings.filter((f) => f.status === 'OutOfScope');
  const verifiedFindings = [...excludedFindings, ...confirmedFindings];

  // Auto-open drawers if the user clicked a Confirmed/Excluded/Polish highlight span on the left
  useEffect(() => {
    if (highlightedFindingIds.length === 0) return;
    const hitVerified = verifiedFindings.some((f) => highlightedFindingIds.includes(f.id));
    if (hitVerified) {
      setShowVerifiedDrawer(true);
    }
    const hitPolish = polishFindings.some((f) => highlightedFindingIds.includes(f.id));
    if (hitPolish) {
      setShowPolishDrawer(true);
    }
  }, [highlightedFindingIds]);

  useEffect(() => {
    if (filter === 'NotWanted' && excludedFindings.length === 0) {
      setFilter('Open');
    }
  }, [filter, excludedFindings.length]);

  const settledCount = decisions.filter((d) => d.status === 'Confirmed').length;
  const draftedCount = decisions.filter(
    (d) => d.status !== 'Confirmed' && Boolean(builderResolutions[d.key])
  ).length;
  const remainingUnresolved = Math.max(0, decisions.length - settledCount - draftedCount);
  const includedQuestionsCount = questions.filter((q) => q.included).length;

  const renderStatusLabel = (status: RequirementStatus, isDrafted: boolean) => {
    if (isDrafted) {
      return (
        <span className="status-label" style={{ color: 'var(--cobalt)' }}>
          <span className="status-dot" style={{ background: 'var(--cobalt)' }} />
          Your Draft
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
          Unclear
        </span>
      );
    }
    if (status === 'OutOfScope') {
      return (
        <span className="status-label" style={{ color: 'var(--slate-text)' }}>
          <span className="status-dot" style={{ background: '#64748b' }} />
          Excluded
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
        Paste or drop a client request on the left to inspect open risks and gaps.
      </div>
    );
  }

  const ambiguousCount = openFindings.filter((f) => f.status === 'Unclear').length;

  const verdictHeadline =
    remainingUnresolved === 0 && draftedCount === 0
      ? `All ${decisions.length} key scope checks are confirmed.`
      : remainingUnresolved === 0
        ? `${settledCount} confirmed, ${draftedCount} drafted — ready for client sign-off.`
        : ambiguitySpread.riskLevel === 'High'
          ? `${remainingUnresolved} of ${decisions.length} scope decisions still missing — clarify before quoting.`
          : ambiguousCount > 0
            ? `${settledCount} of ${decisions.length} checks settled — ${remainingUnresolved} missing decision${remainingUnresolved === 1 ? '' : 's'} + ${ambiguousCount} unclear wording item${ambiguousCount === 1 ? '' : 's'}.`
            : `${settledCount} of ${decisions.length} checks settled — ${remainingUnresolved} quick decision${remainingUnresolved === 1 ? '' : 's'} left.`;

  const verdictClass =
    remainingUnresolved === 0 && draftedCount === 0
      ? 'is-ready'
      : remainingUnresolved > 0 && ambiguitySpread.riskLevel === 'High'
        ? 'is-risky'
        : '';

  const displayedList =
    filter === 'Open'
      ? openFindings
      : filter === 'Confirmed'
        ? confirmedFindings
        : filter === 'NotWanted'
          ? excludedFindings
          : sortedFindings;

  const renderFindingCard = (f: AuditFinding) => {
    const isHl = highlightedFindingIds.includes(f.id);
    const decKey = f.decisionKey;
    const resolution = decKey ? builderResolutions[decKey] : undefined;
    const isOpenGap = (f.status === 'Missing' || f.status === 'Unclear') && Boolean(decKey);
    const matchingQ = decKey ? questions.find((q) => q.decisionKey === decKey) : undefined;
    const presetOptions = decKey ? getContextualDecisionOptions(decKey, findings) : [];
    const isExpanded = expandedGapId === f.id;

    return (
      <article key={f.id} className={`finding-row ${isHl ? 'highlighted' : ''}`}>
        <div className="finding-meta">
          {renderStatusLabel(f.status, Boolean(isOpenGap && resolution))}
          <span style={{ color: 'var(--ink-muted)' }}>· {CATEGORY_LABELS[f.category]}</span>
          {isOpenGap && resolution && (
            <span className="badge badge-draft">Needs client sign-off</span>
          )}
        </div>
        <h2 className="finding-title">{f.title}</h2>
        <p className="finding-detail">{f.detail}</p>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem', marginTop: f.citation ? '0.35rem' : '0.22rem' }}>
          <div>
            {f.citation && (
              <button
                type="button"
                className="quote-link"
                style={{ marginTop: 0 }}
                onClick={() => onCiteClick(f.citation!)}
              >
                <Quote size={10} />
                <span>&ldquo;{f.citation.quote}&rdquo;</span>
              </button>
            )}
          </div>

          {isOpenGap && decKey && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
              {resolution && (
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => onClearInline(decKey)}
                >
                  <RotateCcw size={11} /> Undo &ldquo;{resolution.label}&rdquo;
                </button>
              )}
              <button
                type="button"
                className={`inline-chip ${isExpanded || resolution ? 'active' : ''}`}
                aria-expanded={isExpanded}
                onClick={() => {
                  if (isExpanded) {
                    setExpandedGapId(null);
                  } else {
                    setExpandedGapId(f.id);
                    setCustomAnswerText(resolution?.value ?? '');
                  }
                }}
              >
                <SlidersHorizontal size={10} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                {isExpanded ? 'Hide options' : resolution ? 'Edit answer' : 'Quick answer'}
              </button>
            </div>
          )}
        </div>

        {isOpenGap && decKey && isExpanded && (
          <div style={{ marginTop: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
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
                  {matchingQ.included ? 'In email ✓' : '+ Add to email'}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              <input
                type="text"
                className="field-input"
                aria-label={`Custom answer for ${decKey}`}
                placeholder="Or type your own answer..."
                value={customAnswerText}
                onChange={(e) => setCustomAnswerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && customAnswerText.trim()) {
                    e.preventDefault();
                    const v = customAnswerText.trim();
                    onResolveInline(decKey, v.slice(0, 28), v);
                  }
                }}
                style={{ flex: 1, fontSize: '0.78rem', padding: '0.28rem 0.65rem' }}
              />
              <button
                type="button"
                className="btn btn-sm btn-emerald"
                disabled={!customAnswerText.trim()}
                onClick={() => {
                  const v = customAnswerText.trim();
                  if (!v) return;
                  onResolveInline(decKey, v.slice(0, 28), v);
                }}
              >
                Save
              </button>
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div>
      {/* Guided Next-Best-Action Banner */}
      <div className={`verdict-callout ${verdictClass}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.6rem', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 210 }}>
            <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--ink)' }}>
              {verdictHeadline}
            </div>
            {remainingUnresolved > 0 && (
              <p style={{ margin: '0.28rem 0 0', fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
                Without answers, this could mean anything from{' '}
                <strong>{ambiguitySpread.minimalInterpretation.toLowerCase()}</strong> up to{' '}
                <strong>{ambiguitySpread.maximalInterpretation.toLowerCase()}</strong>.
              </p>
            )}
            {rejectedAiClaimsCount > 0 && (
              <p style={{ margin: '0.3rem 0 0', fontSize: '0.73rem', color: 'var(--amber-text)', fontWeight: 600 }}>
                Blocked {rejectedAiClaimsCount} unquoted AI guess(es).
              </p>
            )}
            {hybridStatus !== 'idle' && hybridStatus !== 'active' && hybridStatusNote && (
              <p style={{ margin: '0.28rem 0 0', fontSize: '0.73rem', color: hybridStatus === 'analyzing' ? 'var(--cobalt)' : 'var(--ink-secondary)', fontWeight: 600 }}>
                {hybridStatusNote}
              </p>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            {remainingUnresolved > 0 ? (
              <button type="button" className="btn btn-sm btn-cobalt" onClick={onOpenDecisionCard}>
                <Send size={12} /> 60s Client Sign-Off
              </button>
            ) : (
              <button type="button" className="btn btn-sm btn-emerald" onClick={onGoToBrief}>
                <FileCheck2 size={12} /> Open Final Brief
              </button>
            )}
          </div>
        </div>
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

      {/* Calm Filter & Context Row */}
      <div className="filter-row">
        <div className="filter-pills">
          <button
            type="button"
            className={`filter-pill ${filter === 'Open' ? 'active' : ''}`}
            onClick={() => setFilter('Open')}
          >
            Needs Clarity ({openFindings.length})
          </button>
          {excludedFindings.length > 0 && (
            <button
              type="button"
              className={`filter-pill ${filter === 'NotWanted' ? 'active' : ''}`}
              onClick={() => setFilter('NotWanted')}
            >
              Excluded ({excludedFindings.length})
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <label htmlFor="domain-pack-select" className="visually-hidden">
            Project Type
          </label>
          <select
            id="domain-pack-select"
            value={activeRubricId ?? domain}
            onChange={(e) => {
              const nextVal = e.target.value;
              if (onSelectRubric) {
                onSelectRubric(nextVal);
              } else {
                onDomainChange(nextVal as DomainPackKey);
              }
            }}
            style={{
              border: '1px solid var(--border)',
              borderRadius: '999px',
              padding: '0.16rem 0.55rem',
              fontSize: '0.72rem',
              fontWeight: 600,
              background: 'var(--surface)',
              color: 'var(--ink-secondary)',
            }}
          >
            <optgroup label="Built-In Checklists">
              {Object.values(DOMAIN_PACKS).map((pack) => (
                <option key={pack.key} value={pack.key}>
                  {pack.shortLabel}
                </option>
              ))}
            </optgroup>
            {customDomains.length > 0 && (
              <optgroup label="Custom Checklists">
                {customDomains.map((pack) => (
                  <option key={pack.id} value={pack.id}>
                    {pack.shortLabel}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {onOpenCustomizeRubrics && (
            <button
              type="button"
              className="text-link-btn"
              onClick={onOpenCustomizeRubrics}
              title="Customize or create 9-point project checklists"
            >
              <SlidersHorizontal size={12} /> Customize
            </button>
          )}
          {engineMode === 'hybrid_verified' && (
            <span className="badge badge-cobalt">
              <Sparkles size={10} /> AI
            </span>
          )}
          <button
            type="button"
            className="text-link-btn"
            aria-expanded={showMatrix}
            onClick={() => setShowMatrix((v) => !v)}
          >
            Checklist ({settledCount}/{decisions.length}) {showMatrix ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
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

      {displayedList.length === 0 ? (
        <div style={{ padding: '1.25rem 0.5rem', textAlign: 'center', fontSize: '0.84rem', color: 'var(--emerald)', fontWeight: 600 }}>
          {polishFindings.length > 0
            ? 'All 9 core scope decisions settled! Optional style wording notes are tucked below.'
            : 'No open gaps remaining here! Head to Final Brief to lock & send.'}
        </div>
      ) : (
        <div className="finding-list">{displayedList.map(renderFindingCard)}</div>
      )}

      {filter === 'Open' && polishFindings.length > 0 && (
        <div style={{ marginTop: '0.45rem' }}>
          <button
            type="button"
            className="confirmed-drawer-btn"
            onClick={() => setShowPolishDrawer((v) => !v)}
          >
            <span>Wording to Pin Down ({polishFindings.length} vague words)</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              {showPolishDrawer ? 'Hide' : 'Show'}
              {showPolishDrawer ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {showPolishDrawer && (
            <div className="finding-list" style={{ marginTop: '0.25rem' }}>
              {polishFindings.map(renderFindingCard)}
            </div>
          )}
        </div>
      )}

      {filter === 'Open' && verifiedFindings.length > 0 && (
        <div style={{ marginTop: '0.45rem' }}>
          <button
            type="button"
            className="confirmed-drawer-btn"
            onClick={() => setShowVerifiedDrawer((v) => !v)}
          >
            <span>
              Already Clear ({confirmedFindings.length})
              {excludedFindings.length > 0 ? ` & Excluded (${excludedFindings.length})` : ''}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              {showVerifiedDrawer ? 'Hide' : 'Show'}
              {showVerifiedDrawer ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {showVerifiedDrawer && (
            <div className="finding-list" style={{ marginTop: '0.25rem' }}>
              {verifiedFindings.map(renderFindingCard)}
            </div>
          )}
        </div>
      )}

      {questionsSlot && (
        <div style={{ marginTop: '0.65rem' }}>
          <button
            type="button"
            className="confirmed-drawer-btn"
            onClick={() => setShowQuestionsDrawer((v) => !v)}
          >
            <span>Client Follow-Up Questions ({includedQuestionsCount} selected to send)</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              {showQuestionsDrawer ? 'Hide' : 'Review & Send'}
              {showQuestionsDrawer ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {showQuestionsDrawer && <div style={{ marginTop: '0.75rem' }}>{questionsSlot}</div>}
        </div>
      )}
    </div>
  );
};
