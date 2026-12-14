import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FileCheck2,
  Palette,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  createBlankSlide,
  SLIDE_THEMES,
  type BriefSlide,
  type SlideThemeKey,
} from '../engine/slideDeck';
import { useModalDialog } from '../hooks/useModalDialog';

interface SlideDeckModalProps {
  open: boolean;
  slides: BriefSlide[];
  themeKey: SlideThemeKey;
  isExporting?: boolean;
  onChangeSlides: (updated: BriefSlide[]) => void;
  onChangeTheme: (theme: SlideThemeKey) => void;
  onResetFromBrief: () => void;
  onDownloadSlidesPdf: () => void;
  onClose: () => void;
}

const SLIDE_SHORT_NAMES = ['Cover', 'Scope', 'Plan', 'Guardrails'];

export const SlideDeckModal: React.FC<SlideDeckModalProps> = ({
  open,
  slides,
  themeKey,
  isExporting = false,
  onChangeSlides,
  onChangeTheme,
  onResetFromBrief,
  onDownloadSlidesPdf,
  onClose,
}) => {
  const { dialogRef, handlePointerDown, handlePointerUp } = useModalDialog(open, onClose);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
    }
  }, [open]);

  const safeIdx = Math.min(activeIndex, Math.max(0, slides.length - 1));
  const slide = slides[safeIdx];
  const palette = SLIDE_THEMES[themeKey];

  const updateCurrentSlide = (patch: Partial<BriefSlide>) => {
    if (!slide) return;
    onChangeSlides(slides.map((s, idx) => (idx === safeIdx ? { ...s, ...patch } : s)));
  };

  const updateColumnItem = (side: 'leftSection' | 'rightSection', itemIdx: number, val: string) => {
    const sec = slide?.[side];
    if (!sec) return;
    updateCurrentSlide({
      [side]: {
        ...sec,
        items: sec.items.map((it, i) => (i === itemIdx ? val : it)),
      },
    });
  };

  const removeColumnItem = (side: 'leftSection' | 'rightSection', itemIdx: number) => {
    const sec = slide?.[side];
    if (!sec) return;
    updateCurrentSlide({
      [side]: {
        ...sec,
        items: sec.items.filter((_, i) => i !== itemIdx),
      },
    });
  };

  const addColumnItem = (side: 'leftSection' | 'rightSection') => {
    const sec = slide?.[side];
    if (!sec) return;
    updateCurrentSlide({
      [side]: {
        ...sec,
        items: [...sec.items, 'New scope item — click to edit'],
      },
    });
  };

  const updateRowField = (rowIdx: number, field: 'label' | 'value' | 'badge', val: string) => {
    const rows = slide?.rows;
    if (!rows) return;
    updateCurrentSlide({
      rows: rows.map((r, i) => (i === rowIdx ? { ...r, [field]: val } : r)),
    });
  };

  const removeRow = (rowIdx: number) => {
    const rows = slide?.rows;
    if (!rows) return;
    updateCurrentSlide({ rows: rows.filter((_, i) => i !== rowIdx) });
  };

  const addRow = () => {
    const rows = slide?.rows ?? [];
    updateCurrentSlide({
      rows: [...rows, { label: 'Milestone / Note', value: 'Details to confirm', badge: 'Custom' }],
    });
  };

  const handleAddSlide = () => {
    const next = createBlankSlide(slide?.footerNote || 'BriefReady Project Brief', slides.length + 1);
    onChangeSlides([...slides, next]);
    setActiveIndex(slides.length);
  };

  const handleDeleteCurrentSlide = () => {
    if (slides.length <= 1) return;
    const filtered = slides.filter((_, i) => i !== safeIdx);
    onChangeSlides(filtered);
    setActiveIndex(Math.max(0, safeIdx - 1));
  };

  return (
    <dialog
      ref={dialogRef}
      className="editorial-dialog slide-studio-dialog"
      aria-labelledby="slide-studio-title"
      onClose={onClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <div className="dialog-head">
        <div>
          <span className="badge badge-confirmed" style={{ marginBottom: '0.28rem' }}>
            Presentation Slide Editor
          </span>
          <h1 id="slide-studio-title" className="dialog-title">
            Editable Project Brief Slides
          </h1>
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
            Pre-filled from your Brief — click any text on a slide to edit, then save as a 16:9 PDF.
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close Slide Studio">
          <X size={16} />
        </button>
      </div>

      {/* Slide Switcher + Theme Picker Bar */}
      <div className="stepper-bar" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
          {slides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              className={`step-pill ${idx === safeIdx ? 'current' : ''}`}
              onClick={() => setActiveIndex(idx)}
            >
              {idx + 1}. {SLIDE_SHORT_NAMES[idx] ?? 'Slide'}
            </button>
          ))}
          <button type="button" className="text-link-btn" onClick={handleAddSlide}>
            <Plus size={12} /> Add Slide
          </button>
          {slides.length > 1 && (
            <button
              type="button"
              className="text-link-btn"
              onClick={handleDeleteCurrentSlide}
              aria-label="Delete current slide"
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--ink-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
            <Palette size={12} /> Theme:
          </span>
          {(Object.keys(SLIDE_THEMES) as SlideThemeKey[]).map((key) => {
            const p = SLIDE_THEMES[key];
            return (
              <button
                key={key}
                type="button"
                className={`filter-pill ${themeKey === key ? 'active' : ''}`}
                style={{ minBlockSize: 24, fontSize: '0.7rem', padding: '0.12rem 0.55rem' }}
                onClick={() => onChangeTheme(key)}
              >
                {p.label}
              </button>
            );
          })}
          <button type="button" className="text-link-btn" onClick={onResetFromBrief}>
            <RotateCcw size={12} /> Sync from Brief
          </button>
        </div>
      </div>

      {/* Live App-Themed Editable 16:9 Slide Canvas */}
      <div className="dialog-body" style={{ background: 'var(--surface-soft)' }}>
        {slide && (
          <div
            className="slide-preview-card"
            style={{
              background: palette.bg,
              border: `1.5px solid ${palette.border}`,
              color: palette.ink,
              borderTop: `6px solid ${palette.accent}`,
            }}
          >
            {/* Brand Header Row inside Slide */}
            <div className="slide-top-chrome" style={{ borderBottomColor: palette.border }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 7,
                    background: palette.accent,
                    color: palette.key === 'emerald' ? '#033c35' : '#ffffeb',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <FileCheck2 size={13} />
                </span>
                <span style={{ fontWeight: 800, fontSize: '0.92rem' }}>
                  Brief
                  <span style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', color: palette.accent }}>
                    Ready
                  </span>
                </span>
              </div>

              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  padding: '0.18rem 0.6rem',
                  borderRadius: 999,
                  background: palette.surface,
                  border: `1px solid ${palette.border}`,
                  color: palette.inkMuted,
                }}
              >
                {String(safeIdx + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')}
              </span>
            </div>

            {/* Editable Eyebrow, Serif Title, & Subtitle */}
            <div style={{ marginTop: '0.75rem' }}>
              <input
                type="text"
                className="slide-inline-input"
                aria-label="Slide eyebrow label"
                value={slide.eyebrow}
                onChange={(e) => updateCurrentSlide({ eyebrow: e.target.value })}
                style={{
                  color: palette.accent,
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.07em',
                }}
              />
              <textarea
                rows={2}
                className="slide-inline-input"
                aria-label="Slide title"
                value={slide.title}
                onChange={(e) => updateCurrentSlide({ title: e.target.value })}
                style={{
                  color: palette.ink,
                  fontFamily: 'var(--font-serif)',
                  fontSize: slide.layout === 'cover' ? '1.62rem' : '1.38rem',
                  lineHeight: 1.22,
                  fontWeight: 600,
                  resize: 'none',
                  marginTop: '0.15rem',
                }}
              />
              <textarea
                rows={2}
                className="slide-inline-input"
                aria-label="Slide subtitle"
                value={slide.subtitle}
                onChange={(e) => updateCurrentSlide({ subtitle: e.target.value })}
                style={{
                  color: palette.inkMuted,
                  fontSize: '0.86rem',
                  resize: 'none',
                  marginTop: '0.15rem',
                }}
              />
            </div>

            {/* Layout-Specific Editable Body */}
            {slide.layout === 'cover' && (
              <div style={{ marginTop: '0.55rem' }}>
                {slide.statusBadge !== undefined && (
                  <input
                    type="text"
                    className="slide-inline-input"
                    aria-label="Cover status badge"
                    value={slide.statusBadge}
                    onChange={(e) => updateCurrentSlide({ statusBadge: e.target.value })}
                    style={{
                      display: 'block',
                      width: '100%',
                      padding: '0.32rem 0.72rem',
                      borderRadius: 10,
                      background: palette.accentSoft,
                      border: `1px solid ${palette.accentBorder}`,
                      color: palette.accent,
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      marginBottom: '0.6rem',
                    }}
                  />
                )}
                <div className="slide-cover-grid">
                  {(slide.rows ?? []).map((row, idx) => (
                    <div
                      key={`${row.label}-${idx}`}
                      className="slide-inner-card"
                      style={{ background: palette.surface, borderColor: palette.border }}
                    >
                      <input
                        type="text"
                        className="slide-inline-input"
                        aria-label={`Metric ${idx + 1} label`}
                        value={row.label}
                        onChange={(e) => updateRowField(idx, 'label', e.target.value)}
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          color: palette.inkMuted,
                        }}
                      />
                      <input
                        type="text"
                        className="slide-inline-input"
                        aria-label={`Metric ${idx + 1} value`}
                        value={row.value}
                        onChange={(e) => updateRowField(idx, 'value', e.target.value)}
                        style={{
                          fontSize: '0.88rem',
                          fontWeight: 600,
                          color: palette.ink,
                          marginTop: '0.18rem',
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {slide.layout === 'two_column' && (
              <div className="slide-two-col" style={{ marginTop: '0.65rem' }}>
                {(['leftSection', 'rightSection'] as const).map((side) => {
                  const sec = slide[side];
                  if (!sec) return null;
                  return (
                    <div
                      key={side}
                      className="slide-inner-card"
                      style={{ background: palette.surface, borderColor: palette.border }}
                    >
                      <input
                        type="text"
                        className="slide-inline-input"
                        aria-label={`${side} heading`}
                        value={sec.heading}
                        onChange={(e) =>
                          updateCurrentSlide({
                            [side]: { ...sec, heading: e.target.value },
                          })
                        }
                        style={{
                          fontWeight: 700,
                          fontSize: '0.9rem',
                          color: sec.tone === 'cobalt' ? palette.secondaryAccent : palette.accent,
                          marginBottom: '0.45rem',
                        }}
                      />
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.32rem' }}>
                        {sec.items.map((item, itemIdx) => (
                          <div key={`${side}-${itemIdx}`} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{ color: palette.accent, fontWeight: 700 }}>•</span>
                            <input
                              type="text"
                              className="slide-inline-input"
                              aria-label={`${sec.heading} item ${itemIdx + 1}`}
                              value={item}
                              onChange={(e) => updateColumnItem(side, itemIdx, e.target.value)}
                              style={{ fontSize: '0.82rem', color: palette.ink, flex: 1 }}
                            />
                            <button
                              type="button"
                              className="text-link-btn"
                              onClick={() => removeColumnItem(side, itemIdx)}
                              aria-label={`Remove ${item}`}
                              style={{ color: palette.inkMuted }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => addColumnItem(side)}
                        style={{ marginTop: '0.45rem', color: palette.accent }}
                      >
                        <Plus size={12} /> Add item
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {slide.layout === 'key_values' && (
              <div
                className="slide-inner-card"
                style={{ background: palette.surface, borderColor: palette.border, marginTop: '0.65rem' }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  {(slide.rows ?? []).map((row, idx) => (
                    <div
                      key={`kv-${idx}`}
                      className="slide-kv-row"
                      style={{ borderBottomColor: palette.border }}
                    >
                      <input
                        type="text"
                        className="slide-inline-input"
                        aria-label={`Row ${idx + 1} label`}
                        value={row.label}
                        onChange={(e) => updateRowField(idx, 'label', e.target.value)}
                        style={{ fontSize: '0.78rem', fontWeight: 700, color: palette.inkMuted }}
                      />
                      <input
                        type="text"
                        className="slide-inline-input"
                        aria-label={`Row ${idx + 1} value`}
                        value={row.value}
                        onChange={(e) => updateRowField(idx, 'value', e.target.value)}
                        style={{ fontSize: '0.82rem', color: palette.ink }}
                      />
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                        <input
                          type="text"
                          className="slide-inline-input"
                          aria-label={`Row ${idx + 1} tag`}
                          value={row.badge ?? ''}
                          onChange={(e) => updateRowField(idx, 'badge', e.target.value)}
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            color: palette.accent,
                            background: palette.accentSoft,
                            borderRadius: 999,
                            padding: '0.12rem 0.45rem',
                            textAlign: 'center',
                            width: 108,
                          }}
                        />
                        <button
                          type="button"
                          className="text-link-btn"
                          onClick={() => removeRow(idx)}
                          aria-label={`Remove row ${row.label}`}
                          style={{ color: palette.inkMuted }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={addRow}
                  style={{ marginTop: '0.45rem', color: palette.accent }}
                >
                  <Plus size={12} /> Add row
                </button>
              </div>
            )}

            {slide.layout === 'bullets' && (
              <div
                className="slide-inner-card"
                style={{ background: palette.surface, borderColor: palette.border, marginTop: '0.65rem' }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.38rem' }}>
                  {(slide.bullets ?? []).map((b, idx) => (
                    <div key={`b-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <span style={{ color: palette.accent, fontWeight: 700 }}>•</span>
                      <input
                        type="text"
                        className="slide-inline-input"
                        aria-label={`Bullet ${idx + 1}`}
                        value={b}
                        onChange={(e) =>
                          updateCurrentSlide({
                            bullets: (slide.bullets ?? []).map((it, i) =>
                              i === idx ? e.target.value : it
                            ),
                          })
                        }
                        style={{ fontSize: '0.88rem', color: palette.ink, flex: 1 }}
                      />
                      <button
                        type="button"
                        className="text-link-btn"
                        onClick={() =>
                          updateCurrentSlide({
                            bullets: (slide.bullets ?? []).filter((_, i) => i !== idx),
                          })
                        }
                        aria-label={`Remove bullet ${idx + 1}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() =>
                    updateCurrentSlide({
                      bullets: [...(slide.bullets ?? []), 'New slide point — click to edit'],
                    })
                  }
                  style={{ marginTop: '0.5rem', color: palette.accent }}
                >
                  <Plus size={12} /> Add bullet
                </button>
              </div>
            )}

            {/* Slide Footer Bar */}
            <div className="slide-footer-chrome" style={{ borderTopColor: palette.border }}>
              <input
                type="text"
                className="slide-inline-input"
                aria-label="Slide footer text"
                value={slide.footerNote}
                onChange={(e) => updateCurrentSlide({ footerNote: e.target.value })}
                style={{ fontSize: '0.73rem', color: palette.inkMuted, maxWidth: '65%' }}
              />
              <span style={{ fontSize: '0.72rem', color: palette.inkMuted }}>
                16:9 Project Slide
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="dialog-foot">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={safeIdx <= 0}
            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
          >
            <ArrowLeft size={12} /> Prev
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={safeIdx >= slides.length - 1}
            onClick={() => setActiveIndex((i) => Math.min(slides.length - 1, i + 1))}
          >
            Next <ArrowRight size={12} />
          </button>
          <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
            Slide {safeIdx + 1} of {slides.length}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Done
          </button>
          <button
            type="button"
            className="btn btn-sm btn-emerald"
            disabled={isExporting}
            onClick={onDownloadSlidesPdf}
          >
            <Download size={13} /> {isExporting ? 'Generating PDF...' : 'Download Slides (.pdf)'}
          </button>
        </div>
      </div>
    </dialog>
  );
};
