import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Lock,
  Pencil,
  Plus,
  Presentation,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  BaselineSnapshot,
  BriefField,
  BriefItem,
  ChecklistItem,
  Citation,
  ClientQuestion,
  DraftBrief,
} from '../engine/types';
import {
  type BriefDownloadFormat,
  buildFinalizedBriefBundle,
  exportBriefPlainText,
} from '../engine/exporters';
import { BriefDownloadMenu } from './BriefDownloadMenu';
import { ChannelSendMenu } from './ChannelSendMenu';

interface BriefEditorProps {
  brief: DraftBrief;
  rawRequest: string;
  isBaselineLocked: boolean;
  baseline?: BaselineSnapshot | null;
  rubricLabel?: string;
  questions?: ClientQuestion[];
  sourceMeta?: { sender?: string; subject?: string };
  checklistCount?: number;
  checklistDoneCount?: number;
  openCoreDecisionsCount?: number;
  checklistItems?: ChecklistItem[];
  checklistSlot?: React.ReactNode;
  onChange: (updated: DraftBrief) => void;
  onCiteClick: (citation: Citation) => void;
  onCopy: (text: string, label: string) => void;
  onNotify?: (msg: string) => void;
  onDownload: (format: BriefDownloadFormat) => void;
  onOpenSlideStudio?: () => void;
  onReset: () => void;
  onLockBaseline: () => void;
  onGoToClarify?: () => void;
  onGoToScopeCreep?: () => void;
}

type ListSectionKey = 'deliverables' | 'features' | 'constraints' | 'responsibilities' | 'exclusions';

const LIST_SECTIONS: Array<{ key: ListSectionKey; label: string; placeholder: string; emptyHint: string }> = [
  {
    key: 'deliverables',
    label: 'Confirmed Deliverables',
    placeholder: 'Add deliverable...',
    emptyHint: 'To be confirmed',
  },
  {
    key: 'features',
    label: 'Confirmed Features',
    placeholder: 'Add confirmed feature...',
    emptyHint: 'To be confirmed',
  },
  {
    key: 'constraints',
    label: 'Standards & Preferences',
    placeholder: 'Add requirement or preference...',
    emptyHint: 'None confirmed',
  },
  {
    key: 'responsibilities',
    label: 'Who Does What',
    placeholder: 'Add client or team responsibility...',
    emptyHint: 'To be confirmed',
  },
  {
    key: 'exclusions',
    label: 'Not Included in Plan',
    placeholder: 'Add item left out...',
    emptyHint: 'None stated',
  },
];

export const BriefEditor: React.FC<BriefEditorProps> = ({
  brief,
  rawRequest,
  isBaselineLocked,
  baseline = null,
  rubricLabel,
  questions = [],
  sourceMeta,
  checklistCount = 0,
  checklistDoneCount = 0,
  openCoreDecisionsCount = 0,
  checklistSlot,
  onChange,
  onCiteClick,
  onCopy,
  onNotify,
  onDownload,
  onOpenSlideStudio,
  onReset,
  onLockBaseline,
  onGoToClarify,
  onGoToScopeCreep,
}) => {
  const [newItemText, setNewItemText] = useState<Record<ListSectionKey, string>>({
    deliverables: '',
    features: '',
    constraints: '',
    responsibilities: '',
    exclusions: '',
  });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [showChecklistDrawer, setShowChecklistDrawer] = useState(false);

  if (brief.fields.length === 0) {
    return (
      <div style={{ color: 'var(--ink-muted)', textAlign: 'center', padding: '2.5rem 1rem' }}>
        Enter or import a client request on the left to build a quote-backed Brief.
      </div>
    );
  }

  const triggerCopy = (content: string, key: string, label: string) => {
    onCopy(content, label);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const updateField = (fieldKey: BriefField['key'], nextValue: string) => {
    const trimmed = nextValue.trim();
    const isTbc = trimmed === '' || trimmed.toLowerCase() === 'to be confirmed';
    onChange({
      ...brief,
      fields: brief.fields.map((f) =>
        f.key === fieldKey ? { ...f, value: nextValue, isTbc, edited: true, draftByBuilder: false } : f
      ),
    });
  };

  const resetFieldToTbc = (fieldKey: BriefField['key']) => {
    onChange({
      ...brief,
      fields: brief.fields.map((f) =>
        f.key === fieldKey
          ? {
              ...f,
              value: 'To be confirmed',
              isTbc: true,
              edited: true,
              draftByBuilder: false,
              signedOffBy: undefined,
              signedOffAt: undefined,
            }
          : f
      ),
    });
  };

  const updateListItem = (section: ListSectionKey, id: string, text: string) => {
    onChange({
      ...brief,
      [section]: brief[section].map((item) => (item.id === id ? { ...item, text } : item)),
    });
  };

  const removeListItem = (section: ListSectionKey, id: string) => {
    onChange({
      ...brief,
      [section]: brief[section].filter((item) => item.id !== id),
    });
  };

  const addListItem = (section: ListSectionKey) => {
    const val = newItemText[section].trim();
    if (!val) return;
    const item: BriefItem = {
      id: `manual-${section}-${Date.now()}`,
      text: val,
      citation: null,
      source: 'manual',
    };
    onChange({
      ...brief,
      [section]: [...brief[section], item],
    });
    setNewItemText((prev) => ({ ...prev, [section]: '' }));
  };

  const tbcCount = brief.fields.filter((f) => f.isTbc).length;
  const draftCount = brief.fields.filter((f) => f.draftByBuilder).length;
  const openTotal = Math.max(tbcCount + draftCount, openCoreDecisionsCount);

  return (
    <div>
      {/* Clean Brief Toolbar */}
      <div className="filter-row">
        <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${isEditing ? 'btn-cobalt' : ''}`}
            onClick={() => setIsEditing((v) => !v)}
          >
            {isEditing ? <Check size={12} /> : <Pencil size={12} />}
            {isEditing ? 'Done Editing' : 'Edit Brief'}
          </button>
          {isEditing && (
            <button type="button" className="text-link-btn" onClick={onReset}>
              <RotateCcw size={12} /> Reset
            </button>
          )}
          <BriefDownloadMenu onSelectFormat={onDownload} />
          {onOpenSlideStudio && (
            <button
              type="button"
              className="btn btn-sm"
              style={{
                background: 'var(--emerald-soft)',
                borderColor: 'var(--emerald-border)',
                color: 'var(--emerald)',
              }}
              onClick={onOpenSlideStudio}
            >
              <Presentation size={12} /> Slide Deck
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${isBaselineLocked || openTotal === 0 ? 'btn-emerald' : ''}`}
            onClick={onLockBaseline}
          >
            <Lock size={12} />{' '}
            {isBaselineLocked
              ? openTotal > 0
                ? `Plan Saved (${openTotal} open)`
                : 'Plan Locked'
              : 'Save Agreed Plan'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              triggerCopy(
                exportBriefPlainText(brief, rawRequest, baseline, questions, rubricLabel),
                'txt',
                'Clean Brief'
              )
            }
          >
            {copiedKey === 'txt' ? <Check size={12} /> : <Copy size={12} />}
            {copiedKey === 'txt' ? 'Copied!' : 'Copy Brief'}
          </button>
          <ChannelSendMenu
            label="Send Brief"
            buttonClassName={`btn btn-sm ${isBaselineLocked ? 'btn-emerald' : ''}`}
            bundle={buildFinalizedBriefBundle(brief, baseline, sourceMeta)}
            openTbcCount={openTotal}
            onNotify={(msg) => onNotify?.(msg)}
          />
        </div>
      </div>

      {openTotal > 0 && tbcCount + draftCount === 0 && onGoToClarify && (
        <div
          className="verdict-callout is-risky"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.55rem',
            marginBottom: '0.85rem',
          }}
        >
          <div style={{ fontSize: '0.82rem', color: 'var(--ink)' }}>
            <strong>{openTotal} key detail{openTotal === 1 ? '' : 's'} still missing.</strong> Answer {openTotal === 1 ? 'it' : 'them'} before saving your final agreed plan.
          </div>
          <button type="button" className="btn btn-sm" onClick={onGoToClarify}>
            Clarify Gaps <ArrowRight size={12} />
          </button>
        </div>
      )}

      {isBaselineLocked && openTotal === 0 && onGoToScopeCreep && (
        <div
          className="verdict-callout is-ready"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.55rem',
            marginBottom: '0.85rem',
          }}
        >
          <div style={{ fontSize: '0.82rem', color: 'var(--ink)' }}>
            <strong>Agreed plan saved!</strong> Now you can check any later client message for extra work.
          </div>
          <button type="button" className="btn btn-sm btn-emerald" onClick={onGoToScopeCreep}>
            Check Extra Work <ArrowRight size={12} />
          </button>
        </div>
      )}

      {/* Document Header */}
      <div className="doc-block">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
          <label htmlFor="brief-title-input" className="doc-label">
            Project Title
          </label>
          {rubricLabel && (
            <span className="sheet-pill-muted">Checklist: {rubricLabel}</span>
          )}
        </div>
        {isEditing ? (
          <input
            id="brief-title-input"
            type="text"
            className="doc-title-input"
            value={brief.title}
            onChange={(e) => onChange({ ...brief, title: e.target.value })}
          />
        ) : (
          <div style={{ fontFamily: 'var(--font-serif)', fontSize: '1.38rem', fontWeight: 600, color: 'var(--ink)', paddingTop: '0.15rem' }}>
            {brief.title}
          </div>
        )}
      </div>

      {/* Brief Fields (Scannable Read View by Default; Click Edit for Inline Form Controls) */}
      {brief.fields.map((field) => (
        <div key={field.key} className="doc-block">
          <div className="doc-block-head">
            <label htmlFor={isEditing ? `brief-field-${field.key}` : undefined} className="doc-label">
              {field.label}
            </label>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              {field.signedOffBy ? (
                <span className="badge badge-cobalt">
                  <ShieldCheck size={10} /> Signed off by {field.signedOffBy}
                </span>
              ) : field.draftByBuilder ? (
                <span className="badge badge-draft">Drafted (Needs client sign-off)</span>
              ) : field.isTbc ? (
                <span className="badge badge-tbc">To be confirmed</span>
              ) : (
                <span className="badge badge-confirmed">
                  {field.edited ? 'Edited' : 'Confirmed'}
                </span>
              )}
              {isEditing && !field.isTbc && (
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => resetFieldToTbc(field.key)}
                >
                  Mark as unclear
                </button>
              )}
            </div>
          </div>

          {isEditing ? (
            <textarea
              id={`brief-field-${field.key}`}
              className={`doc-input ${field.isTbc ? 'is-tbc' : ''}`}
              rows={field.value.length > 90 ? 3 : 2}
              value={field.value}
              onChange={(e) => updateField(field.key, e.target.value)}
            />
          ) : (
            <div
              style={{
                fontSize: '0.91rem',
                lineHeight: 1.5,
                color: field.isTbc ? 'var(--slate-text)' : 'var(--ink)',
                fontStyle: field.isTbc ? 'italic' : 'normal',
                paddingTop: '0.1rem',
              }}
            >
              {field.value}
            </div>
          )}

          {field.citations.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.28rem' }}>
              {field.citations.map((c, idx) => (
                <button
                  key={`${field.key}-cite-${idx}`}
                  type="button"
                  className="quote-link"
                  style={{ marginTop: 0 }}
                  onClick={() => onCiteClick(c)}
                >
                  &ldquo;{c.quote}&rdquo;
                </button>
              ))}
            </div>
          )}
        </div>
      ))}

      {/* Structured Lists (Only Non-Empty Lists Shown at Rest; Full Add/Remove When Editing) */}
      {LIST_SECTIONS.map((sec) => {
        const list = brief[sec.key];
        if (!isEditing && list.length === 0 && sec.key !== 'deliverables' && sec.key !== 'features') {
          return null;
        }
        return (
          <div key={sec.key} className="doc-block">
            <div className="doc-block-head">
              <span className="doc-label">{sec.label}</span>
              <span className={`badge ${list.length === 0 ? 'badge-tbc' : sec.key === 'exclusions' ? 'badge-tbc' : 'badge-confirmed'}`}>
                {list.length === 0 ? sec.emptyHint : `${list.length} item(s)`}
              </span>
            </div>

            {isEditing ? (
              <>
                {list.map((item) => (
                  <div key={item.id} className="brief-list-row">
                    <input
                      type="text"
                      value={item.text}
                      onChange={(e) => updateListItem(sec.key, item.id, e.target.value)}
                      aria-label={`${sec.label} item`}
                    />
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => removeListItem(sec.key, item.id)}
                      aria-label={`Remove ${item.text}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}

                <div className="add-row">
                  <input
                    type="text"
                    placeholder={sec.placeholder}
                    value={newItemText[sec.key]}
                    onChange={(e) =>
                      setNewItemText((prev) => ({ ...prev, [sec.key]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addListItem(sec.key);
                      }
                    }}
                  />
                  <button type="button" className="btn btn-sm" onClick={() => addListItem(sec.key)}>
                    <Plus size={12} /> Add
                  </button>
                </div>
              </>
            ) : list.length === 0 ? (
              <div style={{ fontSize: '0.86rem', color: 'var(--slate-text)', fontStyle: 'italic' }}>
                {sec.emptyHint}
              </div>
            ) : (
              <ul style={{ margin: '0.25rem 0 0', paddingLeft: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.28rem', fontSize: '0.89rem', color: 'var(--ink)' }}>
                {list.map((item) => (
                  <li key={item.id}>
                    <span>{item.text}</span>
                    {item.citation && (
                      <button
                        type="button"
                        className="quote-link"
                        style={{ marginLeft: '0.4rem', marginTop: 0 }}
                        onClick={() => onCiteClick(item.citation!)}
                      >
                        &ldquo;{item.citation.quote.slice(0, 22)}
                        {item.citation.quote.length > 22 ? '...' : ''}&rdquo;
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      {/* Embedded Execution Checklist & Gates Accordion */}
      {checklistSlot && checklistCount > 0 && (
        <div style={{ marginTop: '0.65rem' }}>
          <button
            type="button"
            className="confirmed-drawer-btn"
            onClick={() => setShowChecklistDrawer((v) => !v)}
          >
            <span>
              Project Checklist ({checklistDoneCount}/{checklistCount} checked)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              {showChecklistDrawer ? 'Hide' : 'Show'}
              {showChecklistDrawer ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {showChecklistDrawer && <div style={{ marginTop: '0.75rem' }}>{checklistSlot}</div>}
        </div>
      )}
    </div>
  );
};
