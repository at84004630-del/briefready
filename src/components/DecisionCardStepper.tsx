import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import type {
  ClientAnswerEntry,
  ClientSubmission,
  DecisionCardQuestion,
} from '../engine/types';

interface DecisionCardStepperProps {
  questions: DecisionCardQuestion[];
  exclusions?: string[];
  active?: boolean;
  resetToken?: string | number;
  isSubmitting?: boolean;
  submitLabel?: string;
  submitError?: string | null;
  onCancel?: () => void;
  onSubmit: (submission: ClientSubmission) => void | Promise<void>;
}

export const DecisionCardStepper: React.FC<DecisionCardStepperProps> = ({
  questions,
  exclusions = [],
  active = true,
  resetToken,
  isSubmitting = false,
  submitLabel = 'Confirm & Update Brief + Lock v1',
  submitError = null,
  onCancel,
  onSubmit,
}) => {
  const [respondentName, setRespondentName] = useState('');
  const [currentStep, setCurrentStep] = useState(0);
  const [answersMap, setAnswersMap] = useState<
    Record<string, { selectedValue: string; note: string }>
  >({});

  useEffect(() => {
    if (active) {
      setRespondentName('');
      setCurrentStep(0);
      setAnswersMap({});
    }
  }, [active, questions.length, resetToken]);

  const totalSteps = questions.length;
  const isSignOffStep = currentStep >= totalSteps;
  const activeQuestion = !isSignOffStep ? questions[currentStep] : undefined;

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

  const answeredCount = questions.filter(
    (q) => (answersMap[q.id]?.selectedValue ?? '').trim().length > 0
  ).length;

  useEffect(() => {
    if (!active || isSignOffStep || !activeQuestion) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return;
      }

      if (/^[1-9]$/.test(e.key)) {
        const optionIdx = Number(e.key) - 1;
        const opt = activeQuestion.options[optionIdx];
        if (opt) {
          e.preventDefault();
          setAnswer(activeQuestion.id, opt.value);
        }
        return;
      }

      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        e.preventDefault();
        setCurrentStep((prev) => Math.min(totalSteps, prev + 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [active, isSignOffStep, activeQuestion, totalSteps]);

  const handleConfirmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = respondentName.trim();
    if (!trimmedName || isSubmitting) return;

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

    void onSubmit({
      respondentName: trimmedName,
      submittedAt: new Date().toLocaleString(),
      answers: entries,
    });
  };

  const canLockBaseline =
    !isSubmitting &&
    respondentName.trim().length > 0 &&
    (questions.length === 0 || answeredCount > 0);

  return (
    <>
      {questions.length > 0 && (
        <div className="stepper-bar" role="navigation" aria-label="Decision steps">
          {questions.map((q, idx) => {
            const isCurrent = currentStep === idx;
            const isDone = (answersMap[q.id]?.selectedValue ?? '').trim().length > 0;
            return (
              <button
                key={q.id}
                type="button"
                className={`step-pill ${isCurrent ? 'current' : isDone ? 'done' : ''}`}
                onClick={() => setCurrentStep(idx)}
                aria-current={isCurrent ? 'step' : undefined}
                title={q.topic}
              >
                {isDone && !isCurrent ? <Check size={11} /> : null}
                <span>{idx + 1}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`step-pill ${isSignOffStep ? 'current' : ''}`}
            onClick={() => setCurrentStep(totalSteps)}
            aria-current={isSignOffStep ? 'step' : undefined}
          >
            Sign Off
          </button>
          <span style={{ marginLeft: 'auto', fontSize: '0.74rem', fontWeight: 600, color: 'var(--ink-muted)' }}>
            {isSignOffStep
              ? 'Final Sign-Off'
              : `Question ${currentStep + 1} of ${totalSteps}`}
          </span>
        </div>
      )}

      <form onSubmit={handleConfirmSubmit} style={{ display: 'contents' }}>
        <div className="dialog-body">
          {!isSignOffStep && activeQuestion ? (
            (() => {
              const current = answersMap[activeQuestion.id]?.selectedValue ?? '';
              return (
                <div key={activeQuestion.id} className="doc-block" style={{ marginBottom: 0 }}>
                  <div className="doc-block-head">
                    <span className="doc-label">
                      {currentStep + 1}. {activeQuestion.topic}
                    </span>
                    {current ? (
                      <span className="badge badge-confirmed">Selected</span>
                    ) : (
                      <span className="badge badge-tbc">Tap an option</span>
                    )}
                  </div>

                  <div style={{ fontSize: '0.98rem', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.4 }}>
                    {activeQuestion.prompt}
                  </div>

                  {activeQuestion.triggeredByQuote && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--amber-text)', marginTop: '0.28rem' }}>
                      Triggered by your phrase: &ldquo;{activeQuestion.triggeredByQuote}&rdquo;
                    </div>
                  )}

                  <div
                    className="chip-grid"
                    role="radiogroup"
                    aria-label={activeQuestion.topic}
                    style={{ marginTop: '0.7rem' }}
                  >
                    {activeQuestion.options.map((opt, optIdx) => {
                      const isSelected = current === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          className={`choice-chip ${isSelected ? 'selected' : ''}`}
                          onClick={() => setAnswer(activeQuestion.id, opt.value)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            {optIdx < 9 && (
                              <span style={{ fontSize: '0.68rem', opacity: 0.65 }}>[{optIdx + 1}]</span>
                            )}
                            <span>{opt.label}</span>
                          </div>
                          {opt.hint && (
                            <div style={{ fontSize: '0.7rem', opacity: 0.8, marginTop: '0.12rem' }}>
                              {opt.hint}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {activeQuestion.inputType === 'date' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.65rem', flexWrap: 'wrap' }}>
                      <label
                        htmlFor={`date-pick-${activeQuestion.id}`}
                        style={{ fontSize: '0.77rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                      >
                        <Calendar size={13} /> Or pick exact launch date:
                      </label>
                      <input
                        id={`date-pick-${activeQuestion.id}`}
                        type="date"
                        value={
                          current.startsWith('Target launch date:')
                            ? current.replace(/^Target launch date:\s*/, '')
                            : ''
                        }
                        onChange={(e) =>
                          e.target.value
                            ? setAnswer(activeQuestion.id, `Target launch date: ${e.target.value}`)
                            : setAnswer(activeQuestion.id, '')
                        }
                        className="field-input"
                        style={{ maxWidth: 185 }}
                      />
                    </div>
                  )}

                  <div style={{ marginTop: '0.65rem' }}>
                    <label htmlFor={`note-${activeQuestion.id}`} className="visually-hidden">
                      Optional note or reference URL for {activeQuestion.topic}
                    </label>
                    <input
                      id={`note-${activeQuestion.id}`}
                      type="text"
                      placeholder="Optional note or reference link..."
                      value={answersMap[activeQuestion.id]?.note ?? ''}
                      onChange={(e) => setNote(activeQuestion.id, e.target.value)}
                      className="field-input"
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div style={{ fontSize: '0.73rem', color: 'var(--ink-muted)', marginTop: '0.5rem' }}>
                    Scope boundary: {activeQuestion.scopeDisclaimer}
                  </div>
                </div>
              );
            })()
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {questions.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '1rem', color: 'var(--emerald)', fontWeight: 600 }}>
                  <CheckCircle2 size={24} style={{ marginBottom: '0.35rem' }} />
                  <div>All key decisions are already confirmed! Enter your name below to lock v1.</div>
                </div>
              ) : (
                <div className="doc-block" style={{ marginBottom: 0 }}>
                  <div className="doc-block-head">
                    <span className="doc-label">Sign-Off Receipt Summary</span>
                    <span className="badge badge-confirmed">
                      {answeredCount} of {questions.length} selected
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginTop: '0.35rem' }}>
                    {questions.map((q, idx) => {
                      const entry = answersMap[q.id];
                      const val = entry?.selectedValue.trim();
                      return (
                        <div
                          key={q.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'baseline',
                            gap: '0.6rem',
                            fontSize: '0.8rem',
                            paddingBottom: '0.35rem',
                            borderBottom: '1px solid var(--hairline)',
                          }}
                        >
                          <button
                            type="button"
                            className="text-link-btn"
                            style={{ padding: 0, textAlign: 'left', fontWeight: 600, color: 'var(--ink)' }}
                            onClick={() => setCurrentStep(idx)}
                          >
                            {idx + 1}. {q.topic}
                          </button>
                          <span style={{ color: val ? 'var(--emerald)' : 'var(--slate-text)', fontStyle: val ? 'normal' : 'italic', textAlign: 'right' }}>
                            {val || 'Skipped (Keep TBC)'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {exclusions.length > 0 && (
                <div className="doc-block" style={{ marginBottom: 0 }}>
                  <div className="doc-block-head">
                    <span className="doc-label">Explicitly Left Out of v1</span>
                    <span className="badge badge-tbc">{exclusions.length} excluded</span>
                  </div>
                  <div style={{ fontSize: '0.79rem', color: 'var(--ink-secondary)' }}>
                    {exclusions.join(' · ')}
                  </div>
                </div>
              )}

              <div className="verdict-callout is-ready" style={{ marginBottom: 0 }}>
                <label
                  htmlFor="client-respondent-name"
                  style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '0.32rem', color: 'var(--emerald)' }}
                >
                  Your Name (Required to Lock Brief v1 Baseline)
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
                  placeholder="Enter your full name (e.g., Priya Nair)"
                />
                {!canLockBaseline && !isSubmitting && (
                  <div style={{ fontSize: '0.73rem', color: 'var(--ink-secondary)', marginTop: '0.35rem' }}>
                    {questions.length > 0 && answeredCount === 0
                      ? 'Select at least 1 decision above before locking v1.'
                      : 'Enter your full name to record sign-off.'}
                  </div>
                )}
                {submitError && (
                  <div role="alert" style={{ fontSize: '0.77rem', color: 'var(--rose-text)', fontWeight: 600, marginTop: '0.4rem' }}>
                    {submitError}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="dialog-foot">
          <span style={{ fontSize: '0.79rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {answeredCount} of {questions.length} decision{questions.length === 1 ? '' : 's'} selected
          </span>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {currentStep > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setCurrentStep((prev) => Math.max(0, prev - 1))}
              >
                <ArrowLeft size={13} /> Back
              </button>
            )}

            {!isSignOffStep ? (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setCurrentStep((prev) => Math.min(totalSteps, prev + 1))}
                >
                  Skip (Keep TBC)
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-cobalt"
                  onClick={() => setCurrentStep((prev) => Math.min(totalSteps, prev + 1))}
                >
                  {currentStep + 1 >= totalSteps ? 'Review & Sign Off' : 'Next'}
                  <ArrowRight size={13} />
                </button>
              </>
            ) : (
              <>
                {onCancel && (
                  <button type="button" className="btn btn-sm" onClick={onCancel}>
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  className="btn btn-sm btn-emerald"
                  disabled={!canLockBaseline}
                >
                  <ShieldCheck size={14} /> {isSubmitting ? 'Locking Baseline v1...' : submitLabel}
                </button>
              </>
            )}
          </div>
        </div>
      </form>
    </>
  );
};
