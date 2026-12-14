import React, { useEffect, useState } from 'react';
import { Layers, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { DECISION_CATALOG, DOMAIN_PACKS } from '../engine/lexicon';
import {
  CUSTOM_RUBRIC_TEMPLATES,
  createCustomPackDraft,
} from '../engine/customDomains';
import type { CustomDomainPack, DecisionDimensionKey, DomainPackKey } from '../engine/types';
import { useModalDialog } from '../hooks/useModalDialog';

interface CustomRubricModalProps {
  open: boolean;
  customDomains: CustomDomainPack[];
  activeRubricId: string;
  onSaveRubric: (pack: CustomDomainPack, activate?: boolean) => void;
  onDeleteRubric: (id: string) => void;
  onClose: () => void;
}

const BUILTIN_KEYS: DomainPackKey[] = ['website', 'saas', 'ecommerce', 'internal_tool'];

export const CustomRubricModal: React.FC<CustomRubricModalProps> = ({
  open,
  customDomains,
  activeRubricId,
  onSaveRubric,
  onDeleteRubric,
  onClose,
}) => {
  const { dialogRef, handlePointerDown, handlePointerUp } = useModalDialog(open, onClose);
  const [draft, setDraft] = useState<CustomDomainPack>(() =>
    createCustomPackDraft({ templateId: 'mobile_app' })
  );
  const [editingExistingId, setEditingExistingId] = useState<string | null>(null);
  const [validationErr, setValidationErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setValidationErr(null);
    const activeCustom = customDomains.find((p) => p.id === activeRubricId);
    if (activeCustom) {
      setDraft(createCustomPackDraft({ existing: activeCustom }));
      setEditingExistingId(activeCustom.id);
      return;
    }
    setEditingExistingId(null);
    setDraft(createCustomPackDraft({ templateId: 'mobile_app' }));
  }, [open, activeRubricId, customDomains]);

  const handleLoadTemplate = (templateId: string) => {
    setValidationErr(null);
    setEditingExistingId(null);
    setDraft(createCustomPackDraft({ templateId }));
  };

  const handleCloneBuiltin = (baseDomain: DomainPackKey) => {
    setValidationErr(null);
    setEditingExistingId(null);
    setDraft(
      createCustomPackDraft({
        baseDomain,
        label: `${DOMAIN_PACKS[baseDomain].label} (Studio Custom)`,
      })
    );
  };

  const handleSelectSaved = (pack: CustomDomainPack) => {
    setValidationErr(null);
    setEditingExistingId(pack.id);
    setDraft(createCustomPackDraft({ existing: pack }));
  };

  const updateDimension = (
    key: DecisionDimensionKey,
    field: 'label' | 'defaultQuestion',
    value: string
  ) => {
    setDraft((prev) => {
      const existing = prev.domainOverrides[key] ?? {
        label: DECISION_CATALOG.find((d) => d.key === key)?.label ?? key,
        defaultQuestion: DECISION_CATALOG.find((d) => d.key === key)?.defaultQuestion ?? '',
      };
      return {
        ...prev,
        domainOverrides: {
          ...prev.domainOverrides,
          [key]: {
            ...existing,
            [field]: value,
          },
        },
      };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.label.trim()) {
      setValidationErr('Give your custom checklist a clear studio name before saving.');
      return;
    }
    const cleanedDraft: CustomDomainPack = {
      ...draft,
      label: draft.label.trim(),
      shortLabel: (draft.shortLabel || draft.label).trim().slice(0, 32),
      description: draft.description.trim() || DOMAIN_PACKS[draft.baseDomain].description,
    };
    onSaveRubric(cleanedDraft, true);
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="editorial-dialog"
      style={{ maxWidth: 'min(92vw, 760px)' }}
      aria-labelledby="custom-rubric-title"
      onClose={onClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <div className="dialog-head">
        <div>
          <h1 id="custom-rubric-title" className="dialog-title">
            Customize 9-Point Checklists
          </h1>
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
            Tailor the checklist items and default questions for the kinds of projects your team takes on.
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close modal">
          <X size={16} />
        </button>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'contents' }}>
        <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {/* Saved & Starter Checklist Selector Row */}
          <div
            style={{
              background: 'var(--surface-soft)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              padding: '0.7rem 0.85rem',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
              <span className="doc-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Layers size={12} /> Starters:
              </span>
              {CUSTOM_RUBRIC_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.templateId}
                  type="button"
                  className="sample-pill"
                  onClick={() => handleLoadTemplate(tpl.templateId)}
                >
                  <Plus size={11} /> {tpl.shortLabel}
                </button>
              ))}
              {BUILTIN_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  className="sample-pill"
                  onClick={() => handleCloneBuiltin(key)}
                >
                  Clone {DOMAIN_PACKS[key].shortLabel}
                </button>
              ))}
            </div>

            {customDomains.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center', marginTop: '0.55rem', paddingTop: '0.55rem', borderTop: '1px solid var(--border)' }}>
                <span className="doc-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  <Sparkles size={12} color="var(--emerald)" /> Your Saved Checklists:
                </span>
                {customDomains.map((pack) => (
                  <button
                    key={pack.id}
                    type="button"
                    className={`sample-pill ${editingExistingId === pack.id ? 'is-selected' : ''}`}
                    onClick={() => handleSelectSaved(pack)}
                  >
                    {pack.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {validationErr && (
            <div
              role="alert"
              className="hygiene-note"
              style={{
                color: 'var(--rose-text)',
                background: 'var(--rose-bg)',
                borderColor: 'var(--rose-border)',
              }}
            >
              {validationErr}
            </div>
          )}

          {/* Metadata Fields */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.7rem', alignItems: 'end' }}>
            <div>
              <label htmlFor="custom-rubric-name" className="doc-label" style={{ display: 'block', marginBottom: '0.25rem' }}>
                Checklist Name
              </label>
              <input
                id="custom-rubric-name"
                type="text"
                className="field-input"
                style={{ width: '100%' }}
                value={draft.label}
                onChange={(e) => {
                  setDraft((prev) => ({
                    ...prev,
                    label: e.target.value,
                    shortLabel: e.target.value.slice(0, 32),
                  }));
                  setValidationErr(null);
                }}
                placeholder="e.g. Mobile App (iOS & Android)"
              />
            </div>

            <div>
              <label htmlFor="custom-rubric-base" className="doc-label" style={{ display: 'block', marginBottom: '0.25rem' }}>
                Starting Template Type
              </label>
              <select
                id="custom-rubric-base"
                className="field-input"
                style={{ width: '100%' }}
                value={draft.baseDomain}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    baseDomain: e.target.value as DomainPackKey,
                  }))
                }
              >
                {BUILTIN_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {DOMAIN_PACKS[key].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.7rem', alignItems: 'end' }}>
            <div>
              <label htmlFor="custom-rubric-min" className="doc-label" style={{ display: 'block', marginBottom: '0.25rem' }}>
                Smallest Likely Project (Optional)
              </label>
              <input
                id="custom-rubric-min"
                type="text"
                className="field-input"
                style={{ width: '100%' }}
                value={draft.minimalInterpretation ?? ''}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, minimalInterpretation: e.target.value }))
                }
                placeholder="e.g. Single-platform MVP build"
              />
            </div>
            <div>
              <label htmlFor="custom-rubric-max" className="doc-label" style={{ display: 'block', marginBottom: '0.25rem' }}>
                Largest Possible Scope (Optional)
              </label>
              <input
                id="custom-rubric-max"
                type="text"
                className="field-input"
                style={{ width: '100%' }}
                value={draft.maximalInterpretation ?? ''}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, maximalInterpretation: e.target.value }))
                }
                placeholder="e.g. Dual-platform release with offline sync + store ops"
              />
            </div>
          </div>

          {/* 9-Point Scope Dimensions Table */}
          <div>
            <div className="doc-label" style={{ marginBottom: '0.45rem' }}>
              9-Point Checklist Items &amp; Questions Asked
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {DECISION_CATALOG.map((dim, idx) => {
                const current = draft.domainOverrides[dim.key];
                return (
                  <div
                    key={dim.key}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '0.55rem 0.7rem',
                      background: 'var(--surface)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '0.35rem',
                        fontSize: '0.73rem',
                        color: 'var(--ink-muted)',
                        fontWeight: 700,
                      }}
                    >
                      <span>
                        {idx + 1}. Default check: {dim.label}
                      </span>
                      <span>{dim.priority === 'P1' ? 'Must ask' : dim.priority === 'P2' ? 'Clarify' : 'Logistics'}</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(170px, 1fr) minmax(240px, 1.8fr)', gap: '0.5rem', alignItems: 'start' }}>
                      <input
                        aria-label={`Checklist label ${idx + 1}`}
                        type="text"
                        className="field-input"
                        value={current?.label ?? ''}
                        onChange={(e) => updateDimension(dim.key, 'label', e.target.value)}
                        placeholder={dim.label}
                      />
                      <textarea
                        aria-label={`Discovery question ${idx + 1}`}
                        rows={2}
                        className="field-input"
                        style={{ resize: 'vertical', lineHeight: 1.4, borderRadius: 'var(--radius-sm)' }}
                        value={current?.defaultQuestion ?? ''}
                        onChange={(e) => updateDimension(dim.key, 'defaultQuestion', e.target.value)}
                        placeholder={dim.defaultQuestion}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="dialog-foot">
          <div>
            {editingExistingId ? (
              <button
                type="button"
                className="btn btn-sm"
                style={{ color: 'var(--rose-text)', borderColor: 'var(--rose-border)' }}
                onClick={() => {
                  onDeleteRubric(editingExistingId);
                  onClose();
                }}
              >
                <Trash2 size={13} /> Delete Checklist
              </button>
            ) : (
              <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                Saved in your browser (also included when saving a backup file)
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-sm btn-emerald">
              Save &amp; Apply Checklist
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
};
