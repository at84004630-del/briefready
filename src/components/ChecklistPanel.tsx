import React, { useState } from 'react';
import { Check, Copy, Plus, Quote, Trash2 } from 'lucide-react';
import type { ChecklistItem, Citation } from '../engine/types';
import { exportChecklistMarkdown } from '../engine/exporters';

interface ChecklistPanelProps {
  checklist: ChecklistItem[];
  onChange: (updated: ChecklistItem[]) => void;
  onCiteClick: (citation: Citation) => void;
  onCopy: (text: string, label: string) => void;
}

export const ChecklistPanel: React.FC<ChecklistPanelProps> = ({
  checklist,
  onChange,
  onCiteClick,
  onCopy,
}) => {
  const [newTask, setNewTask] = useState('');
  const [newStatus, setNewStatus] = useState<'Confirmed' | 'To be confirmed'>('To be confirmed');
  const [copied, setCopied] = useState(false);
  const [viewFilter, setViewFilter] = useState<'all' | 'tbc' | 'remaining'>('all');

  if (checklist.length === 0) {
    return (
      <div style={{ color: 'var(--ink-muted)', textAlign: 'center', padding: '2rem 1rem' }}>
        Paste or drop a project request to generate a deliverables and discovery-gate checklist.
      </div>
    );
  }

  const filtered =
    viewFilter === 'tbc'
      ? checklist.filter((c) => c.status === 'To be confirmed')
      : viewFilter === 'remaining'
        ? checklist.filter((c) => !c.checked)
        : checklist;

  const confirmedItems = filtered.filter((c) => c.status === 'Confirmed');
  const tbcItems = filtered.filter((c) => c.status === 'To be confirmed');
  const doneCount = checklist.filter((c) => c.checked).length;

  const toggleItem = (id: string) => {
    onChange(checklist.map((c) => (c.id === id ? { ...c, checked: !c.checked } : c)));
  };

  const editTitle = (id: string, title: string) => {
    onChange(checklist.map((c) => (c.id === id ? { ...c, title } : c)));
  };

  const deleteItem = (id: string) => {
    onChange(checklist.filter((c) => c.id !== id));
  };

  const addItem = () => {
    const trimmed = newTask.trim();
    if (!trimmed) return;
    const item: ChecklistItem = {
      id: `chk-manual-${Date.now()}`,
      title: trimmed,
      status: newStatus,
      category: newStatus === 'Confirmed' ? 'Deliverable' : 'Discovery Gate',
      citation: null,
      checked: false,
      source: 'manual',
    };
    onChange([...checklist, item]);
    setNewTask('');
  };

  const handleCopy = () => {
    onCopy(exportChecklistMarkdown(checklist), 'Deliverables Checklist');
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const renderRow = (item: ChecklistItem) => (
    <div key={item.id} className={`chk-row ${item.checked ? 'is-checked' : ''}`}>
      <input
        type="checkbox"
        checked={item.checked}
        onChange={() => toggleItem(item.id)}
        aria-label={`Toggle ${item.title}`}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <input
          type="text"
          className="chk-text-input"
          style={{ width: '100%', textDecoration: item.checked ? 'line-through' : 'none' }}
          value={item.title}
          onChange={(e) => editTitle(item.id, e.target.value)}
          aria-label="Checklist item title"
        />
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.2rem', paddingLeft: '0.35rem' }}>
          <span className={`badge ${item.status === 'Confirmed' ? 'badge-confirmed' : 'badge-tbc'}`}>
            {item.status}
          </span>
          <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>· {item.category}</span>
          {item.source === 'client_card' && (
            <span className="badge badge-cobalt">Client Card</span>
          )}
          {item.citation && (
            <button
              type="button"
              className="quote-link"
              style={{ marginTop: 0 }}
              onClick={() => onCiteClick(item.citation!)}
            >
              <Quote size={10} /> &ldquo;{item.citation.quote}&rdquo;
            </button>
          )}
        </div>
      </div>
      <button
        type="button"
        className="text-link-btn"
        onClick={() => deleteItem(item.id)}
        aria-label={`Delete ${item.title}`}
      >
        <Trash2 size={13} />
      </button>
    </div>
  );

  return (
    <div>
      <div className="filter-row">
        <div className="filter-pills">
          <button
            type="button"
            className={`filter-pill ${viewFilter === 'all' ? 'active' : ''}`}
            onClick={() => setViewFilter('all')}
          >
            All ({checklist.length})
          </button>
          <button
            type="button"
            className={`filter-pill ${viewFilter === 'tbc' ? 'active' : ''}`}
            onClick={() => setViewFilter('tbc')}
          >
            TBC Gates ({checklist.filter((c) => c.status === 'To be confirmed').length})
          </button>
          <button
            type="button"
            className={`filter-pill ${viewFilter === 'remaining' ? 'active' : ''}`}
            onClick={() => setViewFilter('remaining')}
          >
            Remaining ({checklist.length - doneCount})
          </button>
        </div>
        <button type="button" className="btn btn-sm btn-primary" onClick={handleCopy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? 'Copied!' : 'Copy Checklist'}
        </button>
      </div>
      <div style={{ fontSize: '0.77rem', fontWeight: 600, color: 'var(--ink-muted)', marginBottom: '0.4rem' }}>
        {doneCount} of {checklist.length} completed
      </div>

      {confirmedItems.length > 0 && (
        <>
          <div className="chk-group-title">Confirmed Deliverables & Settled Gates</div>
          {confirmedItems.map(renderRow)}
        </>
      )}

      {tbcItems.length > 0 && (
        <>
          <div className="chk-group-title">Pre-Work Clarification Gates (To be confirmed)</div>
          {tbcItems.map(renderRow)}
        </>
      )}

      <div className="add-row">
        <input
          type="text"
          placeholder="Add deliverable or sign-off gate..."
          value={newTask}
          onChange={(e) => setNewTask(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addItem();
            }
          }}
        />
        <select
          value={newStatus}
          onChange={(e) => setNewStatus(e.target.value as 'Confirmed' | 'To be confirmed')}
          style={{
            border: '1px solid var(--border-strong)',
            borderRadius: '999px',
            padding: '0.35rem 0.65rem',
            fontSize: '0.8rem',
            background: '#fff',
          }}
          aria-label="New checklist item status"
        >
          <option value="To be confirmed">To be confirmed</option>
          <option value="Confirmed">Confirmed</option>
        </select>
        <button type="button" className="btn btn-sm" onClick={addItem}>
          <Plus size={14} /> Add
        </button>
      </div>
    </div>
  );
};
