import { useState, type DragEvent } from 'react';
import {
  CheckSquare,
  Copy,
  Eraser,
  FileCheck2,
  Lock,
  Send,
  Settings2,
  ShieldCheck,
  Upload,
  Webhook,
} from 'lucide-react';
import { SAMPLE_REQUESTS } from './engine/samples';
import type { SourceChannel } from './engine/types';
import { useBriefWorkspace } from './hooks/useBriefWorkspace';
import { VerbatimViewer } from './components/VerbatimViewer';
import { AuditPanel } from './components/AuditPanel';
import { BriefEditor } from './components/BriefEditor';
import { ChecklistPanel } from './components/ChecklistPanel';
import { QuestionsPanel } from './components/QuestionsPanel';
import { ImportModal } from './components/ImportModal';
import { DecisionCardView } from './components/DecisionCardView';
import { ScopeCreepPanel } from './components/ScopeCreepPanel';

const CHANNEL_LABELS: Record<SourceChannel, string> = {
  manual: 'Pasted',
  email_eml: 'Email',
  slack_webhook: 'Slack',
  transcript: 'Transcript',
  audio_transcript: 'Audio',
};

const SHORT_SAMPLE_LABELS: Record<string, string> = {
  'vague-modern': '"Build a modern website quickly"',
  'clinic-mixed': 'Dental Clinic Email',
  'ops-dashboard': 'Internal Dashboard',
  'email-thread-bakery': 'Email w/ Signature',
};

export function App() {
  const ws = useBriefWorkspace();
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setIsDragOver(true);
    }
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void ws.handleDropFile(file, CHANNEL_LABELS);
    }
  };

  const activeSampleId = SAMPLE_REQUESTS.find((s) => s.text === ws.rawRequest)?.id ?? null;
  const wordCount = ws.analysis.rawRequest.trim()
    ? ws.analysis.rawRequest.trim().split(/\s+/).length
    : 0;

  const settledFieldsCount = ws.editedBrief.fields.filter((f) => !f.isTbc).length;
  const computedReadinessPct =
    ws.editedBrief.fields.length > 0
      ? Math.max(
          ws.analysis.stats.readinessPct,
          Math.round((settledFieldsCount / ws.editedBrief.fields.length) * 100)
        )
      : 0;

  const meterColor =
    computedReadinessPct >= 75
      ? 'var(--emerald)'
      : computedReadinessPct >= 40
        ? '#d97706'
        : '#be123c';

  const activeQuestionsCount = ws.editedQuestions.filter((q) => q.included).length;

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to workspace
      </a>

      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <FileCheck2 size={16} />
            </div>
            <div className="brand-title">
              Brief<span className="brand-serif">Ready</span>
            </div>
          </div>

          <div className="mode-switch" role="group" aria-label="Workspace mode">
            <button
              type="button"
              className={`mode-btn ${ws.appMode === 'scope' ? 'active' : ''}`}
              onClick={() => ws.setAppMode('scope')}
            >
              Scope a Request
            </button>
            <button
              type="button"
              className={`mode-btn ${ws.appMode === 'followup' ? 'active' : ''}`}
              onClick={() => ws.setAppMode('followup')}
            >
              {ws.baseline && <Lock size={12} />}
              Check Follow-up
            </button>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="text-link-btn"
              onClick={() => ws.setImportModalOpen(true)}
            >
              <Settings2 size={14} /> Connections
            </button>
            {ws.webhookUrl.trim() && (
              <button type="button" className="btn btn-sm" onClick={ws.handleSendWebhook}>
                <Webhook size={13} /> Push
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-cobalt"
              onClick={() => ws.setDecisionCardOpen(true)}
              disabled={!ws.rawRequest.trim()}
            >
              <Send size={13} /> Preview Client Card
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!ws.rawRequest.trim()}
              onClick={ws.handleCopyFullPackage}
            >
              <Copy size={13} /> Copy All
            </button>
          </div>
        </div>
      </header>

      {ws.appMode === 'scope' ? (
        <>
          <div className="hero-intro">
            <h1 className="hero-headline">
              Stop guessing what your client <em>meant.</em>
            </h1>
            <p className="hero-subline">
              Paste any request below. BriefReady separates confirmed facts from missing decisions—and writes the follow-up questions for you.
            </p>
          </div>

          <div className="sample-bar">
            <div className="sample-pills">
              <span className="sample-label">Try an example:</span>
              {SAMPLE_REQUESTS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`sample-pill ${activeSampleId === s.id ? 'active' : ''}`}
                  onClick={() => ws.handleSelectSample(s.id)}
                >
                  {SHORT_SAMPLE_LABELS[s.id] ?? s.label}
                </button>
              ))}
            </div>

            <div className="readiness-pill" title="Key project decisions settled">
              <span>{computedReadinessPct}% clear</span>
              <div className="meter-track">
                <div
                  className="meter-fill"
                  style={{ width: `${computedReadinessPct}%`, background: meterColor }}
                />
              </div>
            </div>
          </div>

          <main id="main-content" className="workbench" tabIndex={-1}>
            <div
              className={`sheet sheet-sticky ${isDragOver ? 'is-drag-over' : ''}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <div className="sheet-header">
                <h2 className="sheet-title">
                  <span>1. Client’s Request</span>
                  {ws.sourceChannel !== 'manual' && (
                    <span className="badge badge-cobalt">{CHANNEL_LABELS[ws.sourceChannel]}</span>
                  )}
                </h2>
                <div style={{ display: 'flex', gap: '0.25rem' }}>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => ws.setImportModalOpen(true)}
                  >
                    <Upload size={12} /> Import
                  </button>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={ws.handleClearRequest}
                    disabled={!ws.rawRequest}
                  >
                    <Eraser size={12} /> Clear
                  </button>
                </div>
              </div>

              <div className="sheet-body">
                <label htmlFor="raw-request-input" className="visually-hidden">
                  Client project request
                </label>
                <textarea
                  id="raw-request-input"
                  className="request-textarea"
                  value={ws.rawRequest}
                  onChange={(e) => ws.setRawRequest(e.target.value)}
                  placeholder="Paste an email, Slack note, or quick prompt (e.g. 'Build a modern website quickly')..."
                />

                {(ws.analysis.envelope?.strippedNotes.length ||
                  ws.sourceMeta.sender ||
                  ws.sourceMeta.subject) && (
                  <div className="hygiene-note">
                    <ShieldCheck size={13} />
                    <span>
                      {ws.sourceMeta.sender && `From: ${ws.sourceMeta.sender}`}
                      {ws.sourceMeta.sender && ws.sourceMeta.subject ? ' · ' : ''}
                      {ws.sourceMeta.subject && `Subject: ${ws.sourceMeta.subject}`}
                      {ws.analysis.envelope?.strippedNotes.length
                        ? `${ws.sourceMeta.sender || ws.sourceMeta.subject ? ' · ' : ''}${ws.analysis.envelope.strippedNotes.join(' · ')}`
                        : ''}
                    </span>
                  </div>
                )}

                <div className="input-footer">
                  <span>
                    {wordCount} word{wordCount === 1 ? '' : 's'} · Drop .eml / .vtt / .txt · Saved locally
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.28rem' }}>
                    <ShieldCheck size={12} color="var(--emerald)" />{' '}
                    {ws.hybridConfig.enabled ? 'AI + Quote Guard' : 'Private in browser'}
                  </span>
                </div>

                <VerbatimViewer
                  rawRequest={ws.analysis.rawRequest}
                  spans={ws.highlightSpans}
                  activeCitationQuote={ws.activeCitationQuote}
                  activeSpanId={ws.activeSpanId}
                  onSelectSpan={ws.handleSelectSpan}
                />
              </div>
            </div>

            <div className="sheet">
              <nav className="tabs-nav" aria-label="Review Sections">
                <button
                  type="button"
                  className={`tab-btn ${ws.activeTab === 'audit' ? 'active' : ''}`}
                  onClick={() => ws.setActiveTab('audit')}
                >
                  Missing &amp; Clear
                  <span className="tab-count">{ws.analysis.findings.length}</span>
                </button>
                <button
                  type="button"
                  className={`tab-btn ${ws.activeTab === 'brief' ? 'active' : ''}`}
                  onClick={() => ws.setActiveTab('brief')}
                >
                  Draft Brief
                  <span className="tab-count">
                    {settledFieldsCount}/{ws.editedBrief.fields.length || 0}
                  </span>
                </button>
                <button
                  type="button"
                  className={`tab-btn ${ws.activeTab === 'checklist' ? 'active' : ''}`}
                  onClick={() => ws.setActiveTab('checklist')}
                >
                  Checklist
                  <span className="tab-count">{ws.editedChecklist.length}</span>
                </button>
                <button
                  type="button"
                  className={`tab-btn ${ws.activeTab === 'questions' ? 'active' : ''}`}
                  onClick={() => ws.setActiveTab('questions')}
                >
                  Ask Client
                  <span className="tab-count">{activeQuestionsCount}</span>
                </button>
              </nav>

              <div className="sheet-body">
                {ws.activeTab === 'audit' && (
                  <AuditPanel
                    findings={ws.analysis.findings}
                    decisions={ws.analysis.decisions}
                    contradictions={ws.analysis.contradictions}
                    ambiguitySpread={ws.analysis.ambiguitySpread}
                    domain={ws.analysis.domain}
                    engineMode={ws.analysis.engineMode}
                    rejectedAiClaimsCount={ws.analysis.rejectedAiClaimsCount}
                    highlightedFindingIds={ws.highlightedFindingIds}
                    builderResolutions={ws.builderResolutions}
                    questions={ws.editedQuestions}
                    onDomainChange={(d) => ws.setDomainOverride(d)}
                    onCiteClick={ws.handleCiteClick}
                    onResolveInline={ws.resolveDecisionInline}
                    onClearInline={ws.clearInlineResolution}
                    onToggleQuestion={ws.toggleQuestionForDecision}
                  />
                )}

                {ws.activeTab === 'brief' && (
                  <BriefEditor
                    brief={ws.editedBrief}
                    rawRequest={ws.analysis.rawRequest}
                    isBaselineLocked={Boolean(ws.baseline)}
                    baseline={ws.baseline}
                    sourceMeta={ws.sourceMeta}
                    onChange={ws.setEditedBrief}
                    onCiteClick={ws.handleCiteClick}
                    onCopy={ws.handleCopy}
                    onNotify={ws.showToast}
                    onDownload={ws.handleDownloadMarkdown}
                    onReset={ws.handleResetEdits}
                    onLockBaseline={() => ws.handleLockBaseline()}
                  />
                )}

                {ws.activeTab === 'checklist' && (
                  <ChecklistPanel
                    checklist={ws.editedChecklist}
                    onChange={ws.setEditedChecklist}
                    onCiteClick={ws.handleCiteClick}
                    onCopy={ws.handleCopy}
                  />
                )}

                {ws.activeTab === 'questions' && (
                  <QuestionsPanel
                    questions={ws.editedQuestions}
                    briefTitle={ws.editedBrief.title}
                    openDecisionCount={ws.cardQuestions.length}
                    sourceMeta={ws.sourceMeta}
                    onChange={ws.setEditedQuestions}
                    onCiteClick={ws.handleCiteClick}
                    onCopy={ws.handleCopy}
                    onNotify={ws.showToast}
                    onOpenDecisionCard={() => ws.setDecisionCardOpen(true)}
                  />
                )}
              </div>
            </div>
          </main>
        </>
      ) : (
        <main id="main-content" className="scope-stage" tabIndex={-1}>
          <div style={{ marginBottom: '1rem' }}>
            <h1 className="hero-headline" style={{ fontSize: '1.75rem' }}>
              Check a client follow-up for <em>scope creep.</em>
            </h1>
            <p className="hero-subline">
              Compare any new client Slack or email update against your locked v1 brief before saying yes.
            </p>
          </div>
          <div className="sheet">
            <div className="sheet-body">
              <ScopeCreepPanel
                baseline={ws.baseline}
                briefTitle={ws.editedBrief.title}
                sourceMeta={ws.sourceMeta}
                onLockBaseline={() => ws.handleLockBaseline()}
                onCopy={ws.handleCopy}
                onNotify={ws.showToast}
              />
            </div>
          </div>
        </main>
      )}

      <footer className="footer-note">
        <span>
          <CheckSquare size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
          BriefReady — Quote-backed scoping &amp; client sign-off
        </span>
        <span>Unsettled fields stay marked &ldquo;To be confirmed&rdquo;</span>
      </footer>

      <ImportModal
        open={ws.importModalOpen}
        hybridConfig={ws.hybridConfig}
        webhookUrl={ws.webhookUrl}
        onClose={() => ws.setImportModalOpen(false)}
        onImportText={(cleaned, raw, ch, sender, subject) =>
          ws.handleImportInbound(cleaned, raw, ch, sender, subject, CHANNEL_LABELS[ch])
        }
        onSaveIntegrations={(cfg, wh) => {
          ws.setHybridConfig(cfg);
          ws.setWebhookUrl(wh);
        }}
      />

      <DecisionCardView
        open={ws.decisionCardOpen}
        briefTitle={ws.editedBrief.title}
        questions={ws.cardQuestions}
        onClose={() => ws.setDecisionCardOpen(false)}
        onSubmit={ws.handleDecisionCardSubmit}
      />

      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {ws.toastMsg ?? ''}
      </div>

      {ws.toastMsg && (
        <div className="toast" aria-hidden="true">
          {ws.toastMsg}
        </div>
      )}
    </div>
  );
}

export default App;
