import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  ArrowRight,
  Check,
  CheckSquare,
  Eraser,
  FileCheck2,
  FolderOpen,
  LogOut,
  Pencil,
  Play,
  Send,
  Settings2,
  ShieldCheck,
  Upload,
  Webhook,
} from 'lucide-react';
import { SAMPLE_REQUESTS } from './engine/samples';
import type { SourceChannel } from './engine/types';
import type { AuthUser } from './shared/authTypes';
import { useAuthSession } from './hooks/useAuthSession';
import { useBriefWorkspace } from './hooks/useBriefWorkspace';
import { VerbatimViewer } from './components/VerbatimViewer';
import { AuditPanel } from './components/AuditPanel';
import { BriefEditor } from './components/BriefEditor';
import { ChecklistPanel } from './components/ChecklistPanel';
import { QuestionsPanel } from './components/QuestionsPanel';
import { ImportModal } from './components/ImportModal';
import { DecisionCardView } from './components/DecisionCardView';
import { ScopeCreepPanel } from './components/ScopeCreepPanel';
import { SlideDeckModal } from './components/SlideDeckModal';
import { CustomRubricModal } from './components/CustomRubricModal';
import { LoginPage } from './components/LoginPage';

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

function getUserInitials(user: AuthUser): string {
  const parts = (user.name || user.email).trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return (user.name || user.email).slice(0, 2).toUpperCase();
}

interface AuthenticatedStudioProps {
  user: AuthUser;
  onSignOut: () => Promise<void>;
}

function AuthenticatedStudio({ user, onSignOut }: AuthenticatedStudioProps) {
  const ws = useBriefWorkspace(user.sub);
  const [isDragOver, setIsDragOver] = useState(false);
  const [draftInput, setDraftInput] = useState('');
  const [editingRequest, setEditingRequest] = useState(false);
  const snapshotInputRef = useRef<HTMLInputElement>(null);

  const handleQuickSnapshotPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      ws.handleImportSnapshotText(text);
    } catch {
      ws.showToast(`Could not read snapshot "${file.name}"`);
    }
  };

  const hasRequest = ws.rawRequest.trim().length > 0;
  const activeSampleId = SAMPLE_REQUESTS.find((s) => s.text === ws.rawRequest)?.id ?? null;
  const wordCount = ws.analysis.rawRequest.trim()
    ? ws.analysis.rawRequest.trim().split(/\s+/).length
    : 0;

  const settledDecisionsCount = ws.effectiveDecisions.filter(
    (d) => d.status === 'Confirmed'
  ).length;
  const totalDecisionsCount =
    ws.effectiveDecisions.length || ws.analysis.stats.decisionsTotal || 9;
  const unmetDecisionsCount = Math.max(0, totalDecisionsCount - settledDecisionsCount);
  const openGapsCount = ws.openBlockersCount;

  const totalFieldsCount = ws.editedBrief.fields.length || 0;
  const rawSettledFieldsCount = ws.editedBrief.fields.filter(
    (f) => !f.isTbc && !f.draftByBuilder
  ).length;
  const rawOpenFieldsCount = Math.max(0, totalFieldsCount - rawSettledFieldsCount);
  const settledFieldsCount = Math.max(
    0,
    rawSettledFieldsCount - Math.max(0, unmetDecisionsCount - rawOpenFieldsCount)
  );

  const decisionPct =
    totalDecisionsCount > 0 ? Math.round((settledDecisionsCount / totalDecisionsCount) * 100) : 0;
  const computedReadinessPct =
    openGapsCount > 0 || rawOpenFieldsCount > 0 ? Math.min(99, decisionPct) : decisionPct;

  const meterColor =
    computedReadinessPct >= 75
      ? 'var(--emerald)'
      : computedReadinessPct >= 40
        ? '#d97706'
        : '#be123c';

  const checklistDoneCount = ws.editedChecklist.filter((c) => c.checked).length;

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

          <div className="mode-switch" role="group" aria-label="Workspace workflow step">
            <button
              type="button"
              className={`mode-btn ${ws.appMode === 'scope' ? 'active' : ''}`}
              onClick={() => ws.setAppMode('scope')}
            >
              1. Check a Request
            </button>
            <button
              type="button"
              className={`mode-btn ${ws.appMode === 'followup' ? 'active' : ''}`}
              onClick={() => ws.setAppMode('followup')}
            >
              {ws.baseline && <ShieldCheck size={12} color="var(--emerald)" />}
              2. Check Extra Work
            </button>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="text-link-btn"
              onClick={() => ws.openModalTab('advanced')}
            >
              <Settings2 size={14} /> Settings
            </button>
            {ws.webhookUrl.trim() && hasRequest && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={ws.webhookBusy}
                onClick={() => void ws.handleSendWebhook()}
              >
                <Webhook size={13} /> {ws.webhookBusy ? 'Sending...' : 'Push'}
              </button>
            )}
            {hasRequest && ws.activeShareCard?.status === 'pending' && (
              <span className="sheet-pill-muted" title="Waiting for client to sign off on hosted link">
                Link waiting
              </span>
            )}
            {hasRequest && (
              <button
                type="button"
                className="btn btn-sm btn-cobalt"
                onClick={() => ws.setDecisionCardOpen(true)}
              >
                <Send size={13} /> 60s Client Sign-Off
              </button>
            )}
            <div className="user-chip" title={`${user.email} (${user.provider === 'google' ? 'Google' : 'Demo'})`}>
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt=""
                  className="user-avatar"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="user-avatar-fallback" aria-hidden="true">
                  {getUserInitials(user)}
                </span>
              )}
              <span className="user-chip-name">{user.name}</span>
              <button
                type="button"
                className="user-signout-btn"
                onClick={() => void onSignOut()}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={13} />
              </button>
            </div>
          </div>
        </div>
      </header>

      {ws.appMode === 'scope' ? (
        !hasRequest ? (
          /* Stage 1: Guided Entry Spotlight (How It Works + Non-Jumping Paste Box + Explicit CTAs) */
          <main id="main-content" className="spotlight-stage" tabIndex={-1}>
            <h1 className="hero-headline">
              Stop guessing what your client <em>meant.</em>
            </h1>
            <p className="hero-subline" style={{ maxWidth: '54ch', marginTop: '0.45rem' }}>
              Turn vague client emails or Slack messages into a locked project brief—and spot missing decisions before you quote.
            </p>

            <div className="how-steps" aria-label="How BriefReady works">
              <div className="how-step">
                <span className="how-step-num">1</span>
                <div>
                  <div className="how-step-title">Paste messy ask</div>
                  <div className="how-step-sub">Email, Slack note, or transcript</div>
                </div>
              </div>
              <div className="how-step">
                <span className="how-step-num">2</span>
                <div>
                  <div className="how-step-title">Spot hidden traps</div>
                  <div className="how-step-sub">Flags vague words &amp; missing dates</div>
                </div>
              </div>
              <div className="how-step">
                <span className="how-step-num">3</span>
                <div>
                  <div className="how-step-title">Lock &amp; send brief</div>
                  <div className="how-step-sub">60s client sign-off + Gmail/WhatsApp</div>
                </div>
              </div>
            </div>

            <div
              className={`spotlight-card ${isDragOver ? 'is-drag-over' : ''}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <label htmlFor="raw-request-input" className="doc-label" style={{ display: 'block', marginBottom: '0.4rem' }}>
                Paste your client’s message below
              </label>
              <textarea
                id="raw-request-input"
                className="spotlight-textarea"
                value={draftInput}
                onChange={(e) => setDraftInput(e.target.value)}
                placeholder="Paste any client request here (e.g. 'Hi, we need a 5-page clinic site by April 18 under $4,500, no blog...') — or drop a file (.eml, .pdf, .docx, saved project)..."
              />

              <div className="spotlight-cta-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="text-link-btn"
                    style={{ color: 'var(--emerald)' }}
                    onClick={() => ws.openModalTab('import')}
                  >
                    <Upload size={13} /> Import File / Email
                  </button>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => snapshotInputRef.current?.click()}
                  >
                    <FolderOpen size={13} /> Open Saved Project
                  </button>
                  <span style={{ fontSize: '0.74rem', color: 'var(--ink-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                    <ShieldCheck size={12} color="var(--emerald)" /> Private in browser
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn"
                    style={{
                      background: 'var(--emerald-soft)',
                      borderColor: 'var(--emerald-border)',
                      color: 'var(--emerald)',
                    }}
                    onClick={() => ws.handleSelectSample('clinic-mixed')}
                  >
                    <Play size={12} /> See Live Example
                  </button>
                  <button
                    type="button"
                    className="btn btn-emerald"
                    disabled={!draftInput.trim()}
                    onClick={() => {
                      if (draftInput.trim()) {
                        ws.setRawRequest(draftInput);
                      }
                    }}
                  >
                    Check Request <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            </div>

            <div className="spotlight-samples">
              <span className="sample-label">Or load another sample:</span>
              {SAMPLE_REQUESTS.filter((s) => s.id !== 'clinic-mixed').map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="sample-pill"
                  onClick={() => ws.handleSelectSample(s.id)}
                >
                  {SHORT_SAMPLE_LABELS[s.id] ?? s.label}
                </button>
              ))}
            </div>
          </main>
        ) : (
          /* Stage 2: Clean 2-Column Workbench with 2 Focused Output Views */
          <>
            <div className="sample-bar">
              <div className="sample-pills">
                <span className="sample-label">Example:</span>
                {SAMPLE_REQUESTS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`sample-pill ${activeSampleId === s.id ? 'active' : ''}`}
                    onClick={() => {
                      setEditingRequest(false);
                      ws.handleSelectSample(s.id);
                    }}
                  >
                    {SHORT_SAMPLE_LABELS[s.id] ?? s.label}
                  </button>
                ))}
              </div>

              <div className="readiness-pill" title="Key project decisions settled">
                <span>
                  {settledDecisionsCount} of {totalDecisionsCount} settled
                </span>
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
                    <span>Client’s Request</span>
                    {ws.sourceChannel !== 'manual' && (
                      <span className="badge badge-cobalt">{CHANNEL_LABELS[ws.sourceChannel]}</span>
                    )}
                  </h2>
                  <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="text-link-btn"
                      aria-expanded={editingRequest}
                      onClick={() => setEditingRequest((v) => !v)}
                    >
                      <Pencil size={12} /> {editingRequest ? 'Done Editing' : 'Edit Text'}
                    </button>
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => ws.openModalTab('import')}
                    >
                      <Upload size={12} /> Import
                    </button>
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => {
                        setDraftInput('');
                        setEditingRequest(false);
                        ws.handleClearRequest();
                      }}
                    >
                      <Eraser size={12} /> Clear
                    </button>
                  </div>
                </div>

                <div className="sheet-body">
                  {editingRequest && (
                    <>
                      <label htmlFor="raw-request-input" className="visually-hidden">
                        Client project request
                      </label>
                      <textarea
                        id="raw-request-input"
                        className="request-textarea"
                        value={ws.rawRequest}
                        onChange={(e) => ws.setRawRequest(e.target.value)}
                        placeholder="Paste or edit the client request here..."
                      />
                    </>
                  )}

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

                  <VerbatimViewer
                    rawRequest={ws.analysis.rawRequest}
                    spans={ws.highlightSpans}
                    activeCitationQuote={ws.activeCitationQuote}
                    activeSpanId={ws.activeSpanId}
                    isPrimary={!editingRequest}
                    onSelectSpan={ws.handleSelectSpan}
                  />

                  <div className="input-footer" style={{ marginTop: '0.6rem', marginBottom: 0 }}>
                    <span>
                      {wordCount} word{wordCount === 1 ? '' : 's'} · Drop .eml, .pdf, .docx, or backup file
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.28rem' }}>
                      <ShieldCheck size={12} color="var(--emerald)" />{' '}
                      {ws.hybridConfig.enabled ? 'AI + Word Check' : 'Private in browser'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="sheet">
                <nav className="tabs-nav" aria-label="Workspace Sections">
                  <button
                    type="button"
                    className={`tab-btn ${ws.activeTab === 'clarify' ? 'active' : ''}`}
                    onClick={() => ws.setActiveTab('clarify')}
                  >
                    Clarify Gaps
                    {openGapsCount === 0 && ws.editedBrief.fields.length > 0 ? (
                      <span
                        className="tab-count"
                        style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
                      >
                        <Check size={10} style={{ verticalAlign: 'middle' }} />
                      </span>
                    ) : (
                      <span className="tab-count">{openGapsCount}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${ws.activeTab === 'brief' ? 'active' : ''}`}
                    onClick={() => ws.setActiveTab('brief')}
                  >
                    Final Brief
                    <span className="tab-count">
                      {settledFieldsCount}/{totalFieldsCount}
                    </span>
                  </button>
                </nav>

                <div className="sheet-body">
                  {ws.activeTab === 'clarify' && (
                    <AuditPanel
                      findings={ws.effectiveFindings}
                      decisions={ws.effectiveDecisions}
                      contradictions={ws.analysis.contradictions}
                      ambiguitySpread={ws.analysis.ambiguitySpread}
                      domain={ws.analysis.domain}
                      activeRubricId={ws.selectedRubricId}
                      customDomains={ws.customDomains}
                      engineMode={ws.analysis.engineMode}
                      hybridStatus={ws.hybridStatus}
                      hybridStatusNote={ws.hybridStatusNote}
                      rejectedAiClaimsCount={ws.analysis.rejectedAiClaimsCount}
                      highlightedFindingIds={ws.highlightedFindingIds}
                      builderResolutions={ws.builderResolutions}
                      questions={ws.editedQuestions}
                      onDomainChange={(d) => ws.setDomainOverride(d)}
                      onSelectRubric={ws.handleSelectRubric}
                      onOpenCustomizeRubrics={() => ws.setRubricModalOpen(true)}
                      onCiteClick={ws.handleCiteClick}
                      onResolveInline={ws.resolveDecisionInline}
                      onClearInline={ws.clearInlineResolution}
                      onToggleQuestion={ws.toggleQuestionForDecision}
                      onOpenDecisionCard={() => ws.setDecisionCardOpen(true)}
                      onGoToBrief={() => ws.setActiveTab('brief')}
                      questionsSlot={
                        <QuestionsPanel
                          compact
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
                      }
                    />
                  )}

                  {ws.activeTab === 'brief' && (
                    <BriefEditor
                      brief={ws.editedBrief}
                      rawRequest={ws.analysis.rawRequest}
                      isBaselineLocked={Boolean(ws.baseline)}
                      baseline={ws.baseline}
                      questions={ws.editedQuestions}
                      sourceMeta={ws.sourceMeta}
                      openCoreDecisionsCount={unmetDecisionsCount}
                      checklistCount={ws.editedChecklist.length}
                      checklistDoneCount={checklistDoneCount}
                      onChange={ws.setEditedBrief}
                      rubricLabel={ws.analysis.rubricLabel}
                      onCiteClick={ws.handleCiteClick}
                      onCopy={ws.handleCopy}
                      onNotify={ws.showToast}
                      onDownload={ws.handleDownloadBrief}
                      onOpenSlideStudio={() => ws.setSlidesModalOpen(true)}
                      onReset={ws.handleResetEdits}
                      onLockBaseline={() => ws.handleLockBaseline()}
                      onGoToClarify={() => ws.setActiveTab('clarify')}
                      onGoToScopeCreep={() => ws.setAppMode('followup')}
                      checklistSlot={
                        <ChecklistPanel
                          checklist={ws.editedChecklist}
                          onChange={ws.setEditedChecklist}
                          onCiteClick={ws.handleCiteClick}
                          onCopy={ws.handleCopy}
                        />
                      }
                    />
                  )}
                </div>
              </div>
            </main>
          </>
        )
      ) : ws.baseline ? (
        <div className="scope-stage is-split">
          <section className="hero-intro" style={{ paddingBottom: '0.35rem' }}>
            <div>
              <h1 className="hero-headline" style={{ fontSize: '1.75rem' }}>
                Check a client message for <em>extra work.</em>
              </h1>
              <p className="hero-subline">
                Compare any follow-up email or Slack message against your saved plan — and send a polite reply in seconds.
              </p>
            </div>
          </section>
          <main id="main-content" className="workbench" tabIndex={-1}>
            <ScopeCreepPanel
              baseline={ws.baseline}
              hasRequest={hasRequest}
              isBaselineStale={ws.isBaselineStale}
              followUpMsg={ws.followUpMsg}
              onChangeFollowUp={ws.setFollowUpMsg}
              briefTitle={ws.editedBrief.title}
              sourceMeta={ws.sourceMeta}
              onLockBaseline={() => ws.handleLockBaseline()}
              onClearBaseline={ws.handleClearBaseline}
              onTryDemo={ws.handleLoadScopeCreepDemo}
              onBackToScope={() => ws.setAppMode('scope')}
              onCopy={ws.handleCopy}
              onNotify={ws.showToast}
            />
          </main>
        </div>
      ) : (
        <main id="main-content" className="scope-stage" tabIndex={-1}>
          <div style={{ marginBottom: '1rem', textAlign: 'center' }}>
            <h1 className="hero-headline" style={{ fontSize: '1.75rem' }}>
              Check a client message for <em>extra work.</em>
            </h1>
            <p className="hero-subline" style={{ margin: '0.35rem auto 0' }}>
              Paste any follow-up email or Slack message to see what was already agreed and what should be quoted separately.
            </p>
          </div>
          <div className="sheet">
            <div className="sheet-body">
              <ScopeCreepPanel
                baseline={null}
                hasRequest={hasRequest}
                isBaselineStale={false}
                followUpMsg={ws.followUpMsg}
                onChangeFollowUp={ws.setFollowUpMsg}
                briefTitle={ws.editedBrief.title}
                sourceMeta={ws.sourceMeta}
                onLockBaseline={() => ws.handleLockBaseline()}
                onLockAndTryDemo={ws.handleLockAndTryScopeCreepDemo}
                onClearBaseline={ws.handleClearBaseline}
                onTryDemo={ws.handleLoadScopeCreepDemo}
                onBackToScope={() => ws.setAppMode('scope')}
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
        key={ws.importModalTab}
        open={ws.importModalOpen}
        initialTab={ws.importModalTab}
        hybridConfig={ws.hybridConfig}
        webhookUrl={ws.webhookUrl}
        webhookAuthToken={ws.webhookAuthToken}
        linearTeamId={ws.linearTeamId}
        webhookBusy={ws.webhookBusy}
        webhookFeedback={ws.webhookFeedback}
        onClose={() => ws.setImportModalOpen(false)}
        onImportText={(cleaned, raw, ch, sender, subject) =>
          ws.handleImportInbound(cleaned, raw, ch, sender, subject, CHANNEL_LABELS[ch])
        }
        onImportSnapshot={ws.handleImportSnapshotText}
        onSaveIntegrations={(cfg, wh, authToken, teamId) => {
          ws.setHybridConfig(cfg);
          ws.setWebhookUrl(wh);
          ws.setWebhookAuthToken(authToken ?? '');
          ws.setLinearTeamId(teamId ?? '');
        }}
        onTestWebhook={ws.handleTestWebhook}
      />

      <DecisionCardView
        open={ws.decisionCardOpen}
        briefTitle={ws.editedBrief.title}
        questions={ws.cardQuestions}
        exclusions={ws.currentExclusions}
        sourceMeta={ws.sourceMeta}
        activeShareCard={ws.activeShareCard}
        shareBusy={ws.shareCardBusy}
        shareError={ws.shareCardError}
        shareCheckFeedback={ws.shareCheckFeedback}
        onCreateShareCard={ws.handleCreateShareCard}
        onCheckShareStatus={() => ws.handleCheckShareCardStatus(true)}
        onApplyRemoteSignOff={ws.handleApplyRemoteShareCard}
        onRevokeShareCard={ws.handleRevokeShareCard}
        onGoToBrief={() => {
          ws.setAppMode('scope');
          ws.setActiveTab('brief');
        }}
        onNotify={ws.showToast}
        onClose={() => ws.setDecisionCardOpen(false)}
        onSubmit={ws.handleDecisionCardSubmit}
      />

      <SlideDeckModal
        open={ws.slidesModalOpen}
        slides={ws.editableSlides}
        themeKey={ws.slideTheme}
        isExporting={ws.isExportingPdf}
        onChangeSlides={ws.setCustomSlides}
        onChangeTheme={ws.setSlideTheme}
        onResetFromBrief={ws.handleResetSlidesFromBrief}
        onDownloadSlidesPdf={ws.handleDownloadSlidesPdf}
        onClose={() => ws.setSlidesModalOpen(false)}
      />

      <CustomRubricModal
        open={ws.rubricModalOpen}
        customDomains={ws.customDomains}
        activeRubricId={ws.selectedRubricId}
        onSaveRubric={ws.handleSaveCustomDomain}
        onDeleteRubric={ws.handleDeleteCustomDomain}
        onClose={() => ws.setRubricModalOpen(false)}
      />

      <input
        ref={snapshotInputRef}
        id="quick-snapshot-upload"
        type="file"
        accept=".briefready.json,.json"
        onChange={handleQuickSnapshotPick}
        style={{ display: 'none' }}
        aria-hidden="true"
        tabIndex={-1}
      />

      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {ws.toastMsg ?? ''}
      </div>

      {ws.toastMsg &&
        !ws.importModalOpen &&
        !ws.decisionCardOpen &&
        !ws.slidesModalOpen &&
        !ws.rubricModalOpen && (
        <div className="toast" aria-hidden="true">
          {ws.toastMsg}
        </div>
      )}
    </div>
  );
}

export function App() {
  const auth = useAuthSession();

  if (auth.loading) {
    return (
      <div className="auth-loading-shell" role="status" aria-label="Loading BriefReady">
        <div className="auth-loading-card">
          <div className="brand-mark" aria-hidden="true">
            <FileCheck2 size={16} />
          </div>
          <div className="brand-title">
            Brief<span className="brand-serif">Ready</span>
          </div>
        </div>
      </div>
    );
  }

  if (!auth.user) {
    return (
      <LoginPage
        busy={auth.busy}
        googleClientId={auth.googleClientId}
        error={auth.error}
        onDemoLogin={auth.signInDemo}
        onGoogleLogin={auth.signInGoogle}
        onClearError={auth.clearError}
        onSetError={auth.setErrorMessage}
      />
    );
  }

  return (
    <AuthenticatedStudio
      key={auth.user.sub}
      user={auth.user}
      onSignOut={auth.signOut}
    />
  );
}

export default App;
