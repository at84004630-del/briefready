import React, { useState } from 'react';
import type { HighlightSpan } from '../engine/types';

interface VerbatimViewerProps {
  rawRequest: string;
  spans: HighlightSpan[];
  activeCitationQuote: string | null;
  activeSpanId: string | null;
  onSelectSpan: (span: HighlightSpan) => void;
}

export const VerbatimViewer: React.FC<VerbatimViewerProps> = ({
  rawRequest,
  spans,
  activeCitationQuote,
  activeSpanId,
  onSelectSpan,
}) => {
  const [highlightMode, setHighlightMode] = useState<'risks' | 'all'>('risks');

  const renderAnnotatedText = () => {
    if (!rawRequest.trim()) {
      return (
        <span style={{ color: 'var(--ink-muted)', fontStyle: 'italic' }}>
          Highlighted words will appear here as soon as you enter a client message above.
        </span>
      );
    }

    if (spans.length === 0) {
      return <span>{rawRequest}</span>;
    }

    const nodes: React.ReactNode[] = [];
    let cursor = 0;

    for (const span of spans) {
      if (span.start > cursor) {
        nodes.push(
          <span key={`plain-${cursor}`}>{rawRequest.slice(cursor, span.start)}</span>
        );
      }

      const sliceText = rawRequest.slice(span.start, span.end);
      const isActive =
        activeSpanId === span.id ||
        (activeCitationQuote !== null &&
          sliceText.toLowerCase() === activeCitationQuote.toLowerCase());

      const cls =
        span.status === 'OutOfScope'
          ? 'hl-excluded'
          : span.status === 'Unclear'
            ? 'hl-unclear'
            : highlightMode === 'risks'
              ? 'hl-confirmed is-soft'
              : 'hl-confirmed';

      nodes.push(
        <mark
          key={span.id}
          id={span.id}
          role="button"
          tabIndex={0}
          onClick={() => onSelectSpan(span)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectSpan(span);
            }
          }}
          title={
            span.status === 'OutOfScope'
              ? 'Not wanted — click to inspect'
              : span.status === 'Unclear'
                ? 'Vague phrase — click to inspect'
                : 'Confirmed fact — click to inspect'
          }
          className={`hl-span ${cls} ${isActive ? 'hl-active' : ''}`}
        >
          {sliceText}
        </mark>
      );

      cursor = span.end;
    }

    if (cursor < rawRequest.length) {
      nodes.push(<span key="plain-end">{rawRequest.slice(cursor)}</span>);
    }

    return nodes;
  };

  return (
    <div className="verbatim-section" aria-label="Highlighted Client Quotes">
      <div className="verbatim-head">
        <span>Highlighted in client’s words</span>
        <div className="filter-pills" role="group" aria-label="Highlight mode">
          <button
            type="button"
            className={`filter-pill ${highlightMode === 'risks' ? 'active' : ''}`}
            style={{ minBlockSize: 22, padding: '0.1rem 0.5rem', fontSize: '0.68rem' }}
            onClick={() => setHighlightMode('risks')}
          >
            Focus Risks
          </button>
          <button
            type="button"
            className={`filter-pill ${highlightMode === 'all' ? 'active' : ''}`}
            style={{ minBlockSize: 22, padding: '0.1rem 0.5rem', fontSize: '0.68rem' }}
            onClick={() => setHighlightMode('all')}
          >
            All Quotes
          </button>
        </div>
      </div>
      <div className="verbatim-flow" data-testid="verbatim-request">
        {renderAnnotatedText()}
      </div>
      <div className="legend-row">
        <span className="legend-item">
          <span
            className="swatch"
            style={{
              background: highlightMode === 'risks' ? 'transparent' : 'var(--emerald-mark)',
              borderBottom: highlightMode === 'risks' ? '2px dotted #6db7a8' : '2px solid var(--emerald)',
            }}
          />
          Confirmed
        </span>
        <span className="legend-item">
          <span className="swatch" style={{ background: 'var(--amber-mark)', borderBottom: '2px dashed #d97706' }} />
          Vague
        </span>
        <span className="legend-item">
          <span className="swatch" style={{ background: 'var(--slate-bg)', borderBottom: '2px solid #64748b' }} />
          Not wanted
        </span>
        <span style={{ marginLeft: 'auto', fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
          Click any quote to inspect
        </span>
      </div>
    </div>
  );
};
