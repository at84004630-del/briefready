import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import type {
  ClientAnswerEntry,
  ClientSubmission,
  DecisionCardQuestion,
} from '../engine/types';
import { useModalDialog } from '../hooks/useModalDialog';

interface DecisionCardViewProps {
  open: boolean;
  briefTitle: string;
  questions: DecisionCardQuestion[];
  onClose: () => void;
  onSubmit: (submission: ClientSubmission) => void;
}

export const DecisionCardView: React.FC<DecisionCardViewProps> = ({
  open,
  briefTitle,
  questions,
  onClose,
  onSubmit,
}) => {
  const { dialogRef, handlePointerDown, handlePointerUp } = useModalDialog(open, onClose);

  const [respondentName, setRespondentName] = useState('Client Stakeholder');
  const [answersMap, setAnswersMap] = useState<
    Record<string, { selectedValue: string; note: string }>
  >({});

  useEffect(() => {
    if (open) {
      setAnswersMap({});
    }
  }, [open, questions.length]);

  const setAnswer = (qId: string, selectedValue: string) => {
    setAnswersMap((prev) => ({
      ...prev,
      [qId]: { selectedValue, note: prev[qId]?.note ?? '' },
    }));
  };

  const setNote = (qId: string, note: string) => {
    setAnswersMap((prev) => ({
      ...prev,
      [qId]: { selectedValue: prev[qId]?.selectedValue ?? '', note },
    }));
  };

  const answeredCount = questions.filter((q) => (answersMap[q.id]?.selectedValue ?? '').trim().length > 0).length;

  const handleConfirmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const entries: ClientAnswerEntry[] = [];
    for (const q of questions) {
      const entry = answersMap[q.id];
      if (entry && entry.selectedValue.trim()) {
        entries.push({
          questionId: q.id,
          decisionKey: q.decisionKey,
          briefFieldKey: q.briefFieldKey,
          topic: q.topic,
          selectedValue: entry.selectedValue.trim(),
          note: entry.note.trim() || undefined,
        });
      }
    }

    onSubmit({
      respondentName: respondentName.trim() || 'Client Stakeholder',
      submittedAt: new Date().toLocaleString(),
      answers: entries,
    });
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="editorial-dialog"
      aria-labelledby="decision-card-title"
      onClose={onClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <div className="dialog-head">
        <div>
          <span className="badge badge-cobalt" style={{ marginBottom: '0.3rem' }}>
            60-Second Interactive Client Decision Card
          </span>
          <h1 id="decision-card-title" className="dialog-title">
            {briefTitle}
          </h1>
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
            Tap your choices below to flip &ldquo;To be confirmed&rdquo; items into a locked v1 baseline
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close Decision Card">
          <X size={16} />
        </button>
      </div>

      <form onSubmit={handleConfirmSubmit} style={{ display: 'contents' }}>
        <div className="dialog-body">
          <div className="verdict-callout is-ready" style={{ marginBottom: 0 }}>
            <label
              htmlFor="client-respondent-name"
              style={{ fontSize: '0.78rem', fontWeight: 700, display: 'block', marginBottom: '0.28rem', color: 'var(--emerald)' }}
            >
              Your Name (Recorded on Locked Brief Baseline)
            </label>
            <input
              id="client-respondent-name"
              type="text"
              required
              autoFocus
              value={respondentName}
              onChange={(e) => setRespondentName(e.target.value)}
              className="field-input"
              style={{ width: '100%' }}
              placeholder="e.g., Alex Rivera (Founder)"
            />
          </div>

          {questions.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--emerald)', fontWeight: 600 }}>
              <CheckCircle2 size={24} style={{ marginBottom: '0.35rem' }} />
              <div>All 9 key decisions are already confirmed!</div>
            </div>
          ) : (
            questions.map((q, idx) => {
              const current = answersMap[q.id]?.selectedValue ?? '';
              return (
                <div key={q.id} className="doc-block">
                  <div className="doc-block-head">
                    <span className="doc-label">
                      {idx + 1}. {q.topic}
                    </span>
                    {current ? (
                      <span className="badge badge-confirmed">Selected</span>
                    ) : (
                      <span className="badge badge-tbc">Tap an option</span>
                    )}
                  </div>

                  <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink)' }}>
                    {q.prompt}
                  </div>

                  {q.triggeredByQuote && (
                    <div style={{ fontSize: '0.76rem', color: 'var(--amber-text)', marginTop: '0.2rem' }}>
                      Triggered by your phrase: &ldquo;{q.triggeredByQuote}&rdquo;
                    </div>
                  )}

                  <div className="chip-grid">
                    {q.options.map((opt) => {
                      const isSelected = current === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          className={`choice-chip ${isSelected ? 'selected' : ''}`}
                          onClick={() => setAnswer(q.id, opt.value)}
                        >
                          <div>{opt.label}</div>
                          {opt.hint && (
                            <div style={{ fontSize: '0.69rem', opacity: 0.78 }}>{opt.hint}</div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {q.inputType === 'date' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.55rem' }}>
                      <label htmlFor={`date-pick-${q.id}`} style={{ fontSize: '0.77rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <Calendar size={13} /> Or pick exact launch date:
                      </label>
                      <input
                        id={`date-pick-${q.id}`}
                        type="date"
                        value={/^\d{4}-\d{2}-\d{2}$/.test(current) ? current : ''}
                        onChange={(e) => setAnswer(q.id, `Target launch date: ${e.target.value}`)}
                        className="field-input"
                        style={{ maxWidth: 185 }}
                      />
                    </div>
                  )}

                  <div style={{ marginTop: '0.5rem' }}>
                    <label htmlFor={`note-${q.id}`} className="visually-hidden">
                      Optional note or reference URL for {q.topic}
                    </label>
                    <input
                      id={`note-${q.id}`}
                      type="text"
                      placeholder="Optional note or reference link..."
                      value={answersMap[q.id]?.note ?? ''}
                      onChange={(e) => setNote(q.id, e.target.value)}
                      className="field-input"
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div style={{ fontSize: '0.72rem', color: 'var(--ink-muted)', marginTop: '0.4rem' }}>
                    Scope boundary: {q.scopeDisclaimer}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="dialog-foot">
          <span style={{ fontSize: '0.79rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {answeredCount} of {questions.length} decision(s) selected
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-sm btn-emerald"
              disabled={questions.length > 0 && answeredCount === 0}
            >
              <ShieldCheck size={14} /> Confirm &amp; Update Brief + Lock v1
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
};
