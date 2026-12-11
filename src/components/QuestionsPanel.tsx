import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Mail, Plus, Quote, Send, Trash2 } from 'lucide-react';
import type { Citation, ClientQuestion } from '../engine/types';
import { buildQuestionsBundle, exportQuestionsMessage } from '../engine/exporters';
import { ChannelSendMenu } from './ChannelSendMenu';

interface QuestionsPanelProps {
  questions: ClientQuestion[];
  briefTitle: string;
  openDecisionCount: number;
  sourceMeta?: { sender?: string; subject?: string };
  compact?: boolean;
  onChange: (updated: ClientQuestion[]) => void;
  onCiteClick: (citation: Citation) => void;
  onCopy: (text: string, label: string) => void;
  onNotify?: (msg: string) => void;
  onOpenDecisionCard: () => void;
}

export const QuestionsPanel: React.FC<QuestionsPanelProps> = ({
  questions,
  briefTitle,
  openDecisionCount,
  sourceMeta,
  compact = false,
  onChange,
  onCiteClick,
  onCopy,
  onNotify,
  onOpenDecisionCard,
}) => {
  const [newTopic, setNewTopic] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [copiedMode, setCopiedMode] = useState<'email' | 'list' | null>(null);
  const [showEmailPreview, setShowEmailPreview] = useState(false);

  if (questions.length === 0) {
    return (
      <div style={{ color: 'var(--ink-muted)', textAlign: 'center', padding: '2.5rem 1rem' }}>
        Paste or import a client request to generate ready-to-send clarification questions.
      </div>
    );
  }

  const includedCount = questions.filter((q) => q.included).length;

  const updateQuestion = (id: string, patch: Partial<ClientQuestion>) => {
    onChange(questions.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const removeQuestion = (id: string) => {
    onChange(questions.filter((q) => q.id !== id));
  };

  const addQuestion = () => {
    const qText = newQuestion.trim();
    if (!qText) return;
    const item: ClientQuestion = {
      id: `q-manual-${Date.now()}`,
      priority: 'P1',
      priorityLabel: 'Blocker',
      topic: newTopic.trim() || 'Custom Question',
      question: qText,
      reason: 'Added manually.',
      citation: null,
      included: true,
      source: 'manual',
    };
    onChange([item, ...questions]);
    setNewTopic('');
    setNewQuestion('');
  };

  const copyMode = (mode: 'email' | 'list') => {
    const text = exportQuestionsMessage(questions, mode);
    onCopy(text, mode === 'email' ? 'Client Email' : 'Questions List');
    setCopiedMode(mode);
    setTimeout(() => setCopiedMode(null), 1600);
  };

  const emailPreview = exportQuestionsMessage(questions, 'email');

  return (
    <div>
      {/* Calm 1-Tap Client Card Option */}
      {!compact && (
        <div
          className="verdict-callout is-cobalt"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.65rem',
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--ink)' }}>
              Prefer quick taps over email ping-pong?
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
              {openDecisionCount > 0
                ? `Send a 60-second visual form (${openDecisionCount} items) so your client can confirm answers in a few clicks.`
                : 'All 9 key decisions are settled!'}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-cobalt"
            onClick={onOpenDecisionCard}
          >
            <Send size={12} /> Open Client Card
          </button>
        </div>
      )}

      <div className="filter-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {includedCount} of {questions.length} selected
          </span>
          <button
            type="button"
            className="text-link-btn"
            onClick={() => onChange(questions.map((q) => ({ ...q, included: q.priority === 'P1' })))}
          >
            Must Ask only
          </button>
          <button
            type="button"
            className="text-link-btn"
            onClick={() => onChange(questions.map((q) => ({ ...q, included: true })))}
          >
            Select all
          </button>
        </div>
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={() => copyMode('list')}>
            {copiedMode === 'list' ? <Check size={12} /> : <Copy size={12} />}
            {copiedMode === 'list' ? 'Copied!' : 'Copy List'}
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => copyMode('email')}>
            {copiedMode === 'email' ? <Check size={12} /> : <Mail size={12} />}
            {copiedMode === 'email' ? 'Copied Email!' : 'Copy Client Email'}
          </button>
          <ChannelSendMenu
            label="Send Via"
            buttonClassName="btn btn-sm btn-emerald"
            bundle={buildQuestionsBundle(questions, briefTitle, sourceMeta)}
            disabled={includedCount === 0}
            onNotify={(msg) => onNotify?.(msg)}
          />
        </div>
      </div>

      {questions.map((q) => (
        <div key={q.id} className={`q-row ${q.included ? '' : 'excluded'}`}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <input
                type="checkbox"
                checked={q.included}
                onChange={(e) => updateQuestion(q.id, { included: e.target.checked })}
                aria-label={`Include question about ${q.topic}`}
                style={{ width: 15, height: 15, accentColor: 'var(--emerald)', cursor: 'pointer' }}
              />
              <select
                value={q.priority}
                onChange={(e) => {
                  const p = e.target.value as 'P1' | 'P2' | 'P3';
                  const lbl = p === 'P1' ? 'Blocker' : p === 'P2' ? 'Clarify' : 'Logistics';
                  updateQuestion(q.id, { priority: p, priorityLabel: lbl });
                }}
                style={{
                  border: 'none',
                  borderRadius: '999px',
                  padding: '0.14rem 0.52rem',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  background:
                    q.priority === 'P1'
                      ? 'var(--rose-bg)'
                      : q.priority === 'P2'
                        ? 'var(--amber-bg)'
                        : 'var(--slate-bg)',
                  color:
                    q.priority === 'P1'
                      ? 'var(--rose-text)'
                      : q.priority === 'P2'
                        ? 'var(--amber-text)'
                        : 'var(--slate-text)',
                }}
                aria-label={`Priority for ${q.topic}`}
              >
                <option value="P1">Must Ask</option>
                <option value="P2">Clarify</option>
                <option value="P3">Logistics</option>
              </select>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink)' }}>
                {q.topic}
              </span>
            </div>

            <button
              type="button"
              className="text-link-btn"
              onClick={() => removeQuestion(q.id)}
              aria-label={`Remove ${q.topic} question`}
            >
              <Trash2 size={13} />
            </button>
          </div>

          <textarea
            className="q-textarea"
            value={q.question}
            onChange={(e) => updateQuestion(q.id, { question: e.target.value })}
            aria-label={`Question for ${q.topic}`}
          />

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.4rem',
              marginTop: '0.28rem',
            }}
          >
            <span style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>{q.reason}</span>
            {q.citation && (
              <button
                type="button"
                className="quote-link"
                style={{ marginTop: 0 }}
                onClick={() => onCiteClick(q.citation!)}
              >
                <Quote size={10} /> &ldquo;{q.citation.quote}&rdquo;
              </button>
            )}
          </div>
        </div>
      ))}

      <div className="add-row" style={{ flexWrap: 'wrap' }}>
        <input
          type="text"
          placeholder="Topic (e.g., Hosting)"
          value={newTopic}
          onChange={(e) => setNewTopic(e.target.value)}
          style={{ maxWidth: 160 }}
        />
        <input
          type="text"
          placeholder="Add another question..."
          value={newQuestion}
          onChange={(e) => setNewQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addQuestion();
            }
          }}
        />
        <button type="button" className="btn btn-sm" onClick={addQuestion}>
          <Plus size={13} /> Add
        </button>
      </div>

      <div style={{ marginTop: '0.75rem' }}>
        <button
          type="button"
          className="confirmed-drawer-btn"
          style={{ marginTop: 0 }}
          onClick={() => setShowEmailPreview((v) => !v)}
        >
          <span>Ready-to-Send Email Preview ({includedCount} items)</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
            {showEmailPreview ? 'Hide' : 'Preview'}
            {showEmailPreview ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>
        {showEmailPreview && (
          <div className="preview-box" style={{ marginTop: '0.5rem' }}>
            <pre className="preview-pre">{emailPreview}</pre>
          </div>
        )}
      </div>
    </div>
  );
};
