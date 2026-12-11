import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeProjectRequest, buildHighlightSpans } from '../engine/analyzer';
import {
  applyBuilderResolutionsToBrief,
  applyClientSubmission,
  buildDecisionCardQuestions,
  DECISION_CARD_TEMPLATES,
} from '../engine/briefBuilder';
import {
  exportBriefMarkdown,
  exportFullPackageMarkdown,
  exportWebhookPayload,
} from '../engine/exporters';
import { analyzeWithHybridCascade, type HybridConfig } from '../engine/hybridClient';
import { SAMPLE_REQUESTS } from '../engine/samples';
import { parseInboundPayload, readTextUpload } from '../engine/sanitizer';
import type {
  AnalysisResult,
  BaselineSnapshot,
  BuilderDecisionResolution,
  ChecklistItem,
  Citation,
  ClientQuestion,
  ClientSubmission,
  DecisionDimensionKey,
  DomainPackKey,
  DraftBrief,
  HighlightSpan,
  SourceChannel,
} from '../engine/types';
import { copyToClipboard, downloadTextFile } from '../utils/browser';

export type WorkspaceMode = 'scope' | 'followup';
export type WorkspaceTab = 'clarify' | 'brief';

const STORAGE_KEY = 'briefready_v2_workspace';

interface PersistedWorkspace {
  rawRequest: string;
  domainOverride?: DomainPackKey;
  sourceChannel: SourceChannel;
  sourceSender?: string;
  sourceSubject?: string;
  editedBrief?: DraftBrief;
  editedChecklist?: ChecklistItem[];
  editedQuestions?: ClientQuestion[];
  builderResolutions?: Partial<Record<DecisionDimensionKey, BuilderDecisionResolution>>;
  baseline?: BaselineSnapshot | null;
  webhookUrl?: string;
}

const EMPTY_BRIEF: DraftBrief = {
  title: '',
  fields: [],
  deliverables: [],
  features: [],
  constraints: [],
  responsibilities: [],
  exclusions: [],
};

function loadPersistedWorkspace(): PersistedWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
      if (typeof parsed.rawRequest === 'string') {
        return {
          rawRequest: parsed.rawRequest,
          domainOverride: parsed.domainOverride,
          sourceChannel: parsed.sourceChannel ?? 'manual',
          sourceSender: parsed.sourceSender,
          sourceSubject: parsed.sourceSubject,
          editedBrief: parsed.editedBrief,
          editedChecklist: parsed.editedChecklist,
          editedQuestions: parsed.editedQuestions,
          builderResolutions: parsed.builderResolutions ?? {},
          baseline: parsed.baseline ?? null,
          webhookUrl: parsed.webhookUrl ?? '',
        };
      }
    }
  } catch {
    // Fallback cleanly when localStorage is unavailable or corrupted.
  }

  return {
    rawRequest: '',
    sourceChannel: 'manual',
    builderResolutions: {},
    baseline: null,
    webhookUrl: '',
  };
}

function mergeBriefPreservingEdits(prev: DraftBrief, next: DraftBrief): DraftBrief {
  if (!prev.fields.some((f) => f.edited || f.signedOffBy)) {
    return next;
  }

  const preserveCustom = <T extends { source: string }>(fresh: T[], existing: T[]) => [
    ...fresh,
    ...existing.filter((item) => item.source !== 'parsed'),
  ];

  return {
    ...next,
    title: prev.title,
    fields: next.fields.map((field) => {
      const prior = prev.fields.find((f) => f.key === field.key);
      return prior && (prior.edited || prior.signedOffBy) ? prior : field;
    }),
    deliverables: preserveCustom(next.deliverables, prev.deliverables),
    features: preserveCustom(next.features, prev.features),
    constraints: preserveCustom(next.constraints, prev.constraints),
    responsibilities: preserveCustom(next.responsibilities, prev.responsibilities),
    exclusions: preserveCustom(next.exclusions, prev.exclusions),
  };
}

function mergeChecklistPreservingEdits(
  prev: ChecklistItem[],
  next: ChecklistItem[]
): ChecklistItem[] {
  if (!prev.some((item) => item.checked || item.source !== 'parsed')) {
    return next;
  }

  const checkedMap = new Map(prev.map((item) => [item.title, item.checked]));
  return [
    ...next.map((item) => ({
      ...item,
      checked: checkedMap.get(item.title) ?? item.checked,
    })),
    ...prev.filter((item) => item.source !== 'parsed'),
  ];
}

function buildBaselineSnapshot(
  source: Pick<AnalysisResult, 'findings' | 'domain' | 'rawRequest' | 'stats'>,
  targetBrief: DraftBrief,
  respondentName?: string,
  settledCount?: number
): BaselineSnapshot {
  const confirmedStatements = [
    ...targetBrief.deliverables.map((d) => d.text),
    ...targetBrief.features.map((f) => f.text),
    ...targetBrief.constraints.map((c) => c.text),
    ...source.findings
      .filter((f) => f.status === 'Confirmed' && f.citation)
      .map((f) => f.citation!.quote),
  ];
  const excludedStatements = [
    ...targetBrief.exclusions.map((e) => e.text),
    ...source.findings
      .filter((f) => f.status === 'OutOfScope' && f.citation)
      .map((f) => f.citation!.quote),
  ];

  return {
    id: `v1-${Date.now()}`,
    lockedAt: new Date().toLocaleString(),
    respondentName,
    domain: source.domain,
    rawRequest: source.rawRequest,
    brief: targetBrief,
    confirmedStatements: Array.from(new Set(confirmedStatements)),
    excludedStatements: Array.from(new Set(excludedStatements)),
    decisionsSettled: settledCount ?? source.stats.decisionsSettled,
  };
}

export function useBriefWorkspace() {
  const initial = useMemo(() => loadPersistedWorkspace(), []);
  const toastTimerRef = useRef<number | null>(null);

  const [rawRequest, setRawRequest] = useState<string>(initial.rawRequest);
  const [domainOverride, setDomainOverride] = useState<DomainPackKey | undefined>(
    initial.domainOverride
  );
  const [sourceChannel, setSourceChannel] = useState<SourceChannel>(initial.sourceChannel);
  const [sourceMeta, setSourceMeta] = useState<{ sender?: string; subject?: string }>({
    sender: initial.sourceSender,
    subject: initial.sourceSubject,
  });

  const [hybridConfig, setHybridConfig] = useState<HybridConfig>({
    enabled: false,
    model: 'gemini-4-hydrogen',
  });
  const [webhookUrl, setWebhookUrl] = useState<string>(initial.webhookUrl ?? '');

  const deterministicAnalysis = useMemo(
    () => analyzeProjectRequest(rawRequest, { domain: domainOverride, channel: sourceChannel }),
    [rawRequest, domainOverride, sourceChannel]
  );

  const [analysis, setAnalysis] = useState<AnalysisResult>(deterministicAnalysis);
  const [editedBrief, setEditedBrief] = useState<DraftBrief>(
    initial.editedBrief ?? deterministicAnalysis.brief
  );
  const [editedChecklist, setEditedChecklist] = useState<ChecklistItem[]>(
    initial.editedChecklist ?? deterministicAnalysis.checklist
  );
  const [editedQuestions, setEditedQuestions] = useState<ClientQuestion[]>(
    initial.editedQuestions ?? deterministicAnalysis.questions
  );
  const [builderResolutions, setBuilderResolutions] = useState<
    Partial<Record<DecisionDimensionKey, BuilderDecisionResolution>>
  >(initial.builderResolutions ?? {});
  const [baseline, setBaseline] = useState<BaselineSnapshot | null>(initial.baseline ?? null);
  const [isInitialMount, setIsInitialMount] = useState(true);

  const [appMode, setAppMode] = useState<WorkspaceMode>('scope');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('clarify');
  const [activeCitationQuote, setActiveCitationQuote] = useState<string | null>(null);
  const [activeSpanId, setActiveSpanId] = useState<string | null>(null);
  const [highlightedFindingIds, setHighlightedFindingIds] = useState<string[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importModalTab, setImportModalTab] = useState<'import' | 'advanced'>('import');
  const [decisionCardOpen, setDecisionCardOpen] = useState(false);

  const openModalTab = (tab: 'import' | 'advanced') => {
    setImportModalTab(tab);
    setImportModalOpen(true);
  };

  const highlightSpans = useMemo(() => buildHighlightSpans(analysis), [analysis]);
  const cardQuestions = useMemo(
    () => buildDecisionCardQuestions(analysis.decisions, analysis.findings),
    [analysis.decisions, analysis.findings]
  );

  useEffect(() => {
    let cancelled = false;
    setAnalysis(deterministicAnalysis);

    if (hybridConfig.enabled && deterministicAnalysis.rawRequest.trim()) {
      analyzeWithHybridCascade(
        rawRequest,
        { domain: domainOverride, channel: sourceChannel },
        hybridConfig
      ).then((hybridRes) => {
        if (!cancelled) {
          setAnalysis(hybridRes);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [rawRequest, domainOverride, sourceChannel, hybridConfig, deterministicAnalysis]);

  useEffect(() => {
    if (isInitialMount) {
      setIsInitialMount(false);
      return;
    }

    setEditedBrief((prev) =>
      applyBuilderResolutionsToBrief(mergeBriefPreservingEdits(prev, analysis.brief), builderResolutions)
    );
    setEditedChecklist((prev) => mergeChecklistPreservingEdits(prev, analysis.checklist));
    setEditedQuestions(analysis.questions);
    setActiveCitationQuote(null);
    setActiveSpanId(null);
    setHighlightedFindingIds([]);
  }, [analysis]);

  useEffect(() => {
    try {
      const payload: PersistedWorkspace = {
        rawRequest,
        domainOverride,
        sourceChannel,
        sourceSender: sourceMeta.sender,
        sourceSubject: sourceMeta.subject,
        editedBrief,
        editedChecklist,
        editedQuestions,
        builderResolutions,
        baseline,
        webhookUrl,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors in restricted browser contexts.
    }
  }, [
    rawRequest,
    domainOverride,
    sourceChannel,
    sourceMeta,
    editedBrief,
    editedChecklist,
    editedQuestions,
    builderResolutions,
    baseline,
    webhookUrl,
  ]);

  const showToast = (msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMsg(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 2600);
  };

  const handleCopy = (text: string, label: string) => {
    copyToClipboard(text)
      .then(() => showToast(`Copied ${label} to clipboard`))
      .catch(() => showToast('Copy failed — please select and copy manually'));
  };

  const handleCiteClick = (citation: Citation) => {
    setActiveCitationQuote(citation.quote);
    const match = highlightSpans.find(
      (s) => s.start <= citation.start && s.end >= citation.end
    );
    if (match) {
      setActiveSpanId(match.id);
      document.getElementById(match.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleSelectSpan = (span: HighlightSpan) => {
    setActiveSpanId(span.id);
    setActiveCitationQuote(analysis.rawRequest.slice(span.start, span.end));
    setHighlightedFindingIds(span.findingIds);
    setActiveTab('clarify');
  };

  const handleSelectSample = (sampleId: string) => {
    const sample = SAMPLE_REQUESTS.find((s) => s.id === sampleId);
    if (!sample) return;
    setDomainOverride(sample.domain);
    setSourceChannel('manual');
    setSourceMeta({});
    setBuilderResolutions({});
    setEditedBrief(EMPTY_BRIEF);
    setEditedChecklist([]);
    setRawRequest(sample.text);
  };

  const handleClearRequest = () => {
    setSourceChannel('manual');
    setSourceMeta({});
    setBuilderResolutions({});
    setRawRequest('');
  };

  const handleResetEdits = () => {
    setBuilderResolutions({});
    setEditedBrief(analysis.brief);
    setEditedChecklist(analysis.checklist);
    setEditedQuestions(analysis.questions);
    showToast('Reset brief, checklist, and questions');
  };

  const resolveDecisionInline = (
    decisionKey: DecisionDimensionKey,
    label: string,
    value: string
  ) => {
    const entry: BuilderDecisionResolution = {
      decisionKey,
      label,
      value,
      resolvedAt: new Date().toLocaleTimeString(),
    };
    const nextResolutions = { ...builderResolutions, [decisionKey]: entry };
    setBuilderResolutions(nextResolutions);
    setEditedBrief((prev) => applyBuilderResolutionsToBrief(prev, nextResolutions));
    setEditedQuestions((prev) =>
      prev.map((q) =>
        q.decisionKey === decisionKey
          ? {
              ...q,
              question: `Can you confirm my working assumption for ${q.topic.toLowerCase()}: "${value}"?`,
              included: true,
            }
          : q
      )
    );
    showToast(`Drafted "${label}" — queued for client confirmation`);
  };

  const clearInlineResolution = (decisionKey: DecisionDimensionKey) => {
    const nextResolutions = { ...builderResolutions };
    delete nextResolutions[decisionKey];
    setBuilderResolutions(nextResolutions);

    const fieldKey = DECISION_CARD_TEMPLATES[decisionKey].briefFieldKey;
    if (fieldKey) {
      const freshField = analysis.brief.fields.find((f) => f.key === fieldKey);
      if (freshField) {
        setEditedBrief((prev) => ({
          ...prev,
          fields: prev.fields.map((f) => (f.key === fieldKey ? freshField : f)),
        }));
      }
    }
    const freshQ = analysis.questions.find((q) => q.decisionKey === decisionKey);
    if (freshQ) {
      setEditedQuestions((prev) =>
        prev.map((q) => (q.decisionKey === decisionKey ? freshQ : q))
      );
    }
    showToast('Cleared inline draft');
  };

  const toggleQuestionForDecision = (decisionKey: DecisionDimensionKey) => {
    const existing = editedQuestions.find((q) => q.decisionKey === decisionKey);
    if (!existing) return;
    setEditedQuestions((prev) =>
      prev.map((q) => (q.decisionKey === decisionKey ? { ...q, included: !q.included } : q))
    );
    showToast(existing.included ? 'Removed from Ask Client email' : 'Queued in Ask Client email');
  };

  const handleDropFile = async (file: File, channelLabels: Record<SourceChannel, string>) => {
    const result = await readTextUpload(file);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    const env = parseInboundPayload(result.text, result.channel, file.name);
    handleImportInbound(env.cleanedText, result.text, result.channel, env.sender, env.subject, channelLabels[result.channel]);
  };

  const handleLockBaseline = (
    customBrief?: DraftBrief,
    respondentName?: string,
    settledCount?: number
  ) => {
    const targetBrief = customBrief ?? editedBrief;
    const effectiveRespondent =
      respondentName ??
      targetBrief.fields.find((f) => f.signedOffBy)?.signedOffBy ??
      (baseline?.rawRequest === analysis.rawRequest ? baseline.respondentName : undefined);
    const effectiveSettled =
      settledCount ??
      Math.max(
        analysis.stats.decisionsSettled,
        baseline?.rawRequest === analysis.rawRequest ? baseline.decisionsSettled : 0
      );

    setBaseline(buildBaselineSnapshot(analysis, targetBrief, effectiveRespondent, effectiveSettled));
    showToast('Saved agreed project plan');
  };

  const handleLoadScopeCreepDemo = () => {
    const sample = SAMPLE_REQUESTS.find((s) => s.id === 'clinic-mixed') ?? SAMPLE_REQUESTS[0];
    const demoAnalysis = analyzeProjectRequest(sample.text, {
      domain: sample.domain,
      channel: 'manual',
    });
    setDomainOverride(sample.domain);
    setSourceChannel('manual');
    setSourceMeta({});
    setBuilderResolutions({});
    setEditedBrief(demoAnalysis.brief);
    setEditedChecklist(demoAnalysis.checklist);
    setEditedQuestions(demoAnalysis.questions);
    setRawRequest(sample.text);
    setBaseline(
      buildBaselineSnapshot(
        demoAnalysis,
        demoAnalysis.brief,
        'Sample Client Agreement',
        demoAnalysis.stats.decisionsSettled
      )
    );
    setAppMode('followup');
    showToast('Loaded sample project — test follow-up messages below');
  };

  const handleDecisionCardSubmit = (submission: ClientSubmission) => {
    const { updatedBrief, updatedChecklist, resolvedKeys } = applyClientSubmission(
      editedBrief,
      editedChecklist,
      submission
    );
    setEditedBrief(updatedBrief);
    setEditedChecklist(updatedChecklist);

    const resolvedSet = new Set(resolvedKeys);
    setBuilderResolutions((prev) => {
      const next = { ...prev };
      for (const k of resolvedSet) delete next[k];
      return next;
    });
    setEditedQuestions((prev) =>
      prev.map((q) => (q.decisionKey && resolvedSet.has(q.decisionKey) ? { ...q, included: false } : q))
    );

    const newSettled = Math.min(
      analysis.stats.decisionsTotal,
      analysis.stats.decisionsSettled + resolvedKeys.length
    );
    handleLockBaseline(updatedBrief, submission.respondentName, newSettled);
    setActiveTab('brief');
    showToast(`Signed off by ${submission.respondentName} — ${resolvedKeys.length} item(s) confirmed`);
  };

  const buildCurrentPackage = (): AnalysisResult => ({
    ...analysis,
    brief: editedBrief,
    checklist: editedChecklist,
    questions: editedQuestions,
  });

  const handleSendWebhook = async () => {
    if (!webhookUrl.trim()) {
      setImportModalOpen(true);
      return;
    }
    const payload = exportWebhookPayload(buildCurrentPackage(), baseline);
    try {
      const res = await fetch(webhookUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) showToast('Sent BriefReady payload to webhook');
      else showToast(`Webhook returned HTTP ${res.status}`);
    } catch {
      showToast('Webhook blocked by CORS — download .md instead');
    }
  };

  const handleDownloadMarkdown = () => {
    downloadTextFile(
      'briefready-project-brief.md',
      exportBriefMarkdown(editedBrief, analysis.rawRequest, baseline, editedQuestions),
      'text/markdown;charset=utf-8'
    );
    showToast('Downloaded briefready-project-brief.md');
  };

  const handleImportInbound = (
    cleaned: string,
    _raw: string,
    channel: SourceChannel,
    sender?: string,
    subject?: string,
    channelLabel?: string
  ) => {
    const trimmed = cleaned.trim();
    if (!trimmed) {
      showToast('No readable request text found in that message or file');
      return;
    }
    setBuilderResolutions({});
    setEditedBrief(EMPTY_BRIEF);
    setEditedChecklist([]);
    setEditedQuestions([]);
    setSourceChannel(channel);
    setSourceMeta({ sender, subject });
    setDomainOverride(undefined);
    setRawRequest(trimmed);
    setAppMode('scope');
    setActiveTab('clarify');
    const words = trimmed.split(/\s+/).length;
    showToast(`Imported clean ${channelLabel ?? channel} (${words} words)`);
  };

  const handleCopyFullPackage = () => {
    handleCopy(exportFullPackageMarkdown(buildCurrentPackage()), 'Full Package');
  };

  return {
    rawRequest,
    setRawRequest,
    setDomainOverride,
    sourceChannel,
    sourceMeta,
    hybridConfig,
    setHybridConfig,
    webhookUrl,
    setWebhookUrl,
    analysis,
    editedBrief,
    setEditedBrief,
    editedChecklist,
    setEditedChecklist,
    editedQuestions,
    setEditedQuestions,
    builderResolutions,
    baseline,
    appMode,
    setAppMode,
    activeTab,
    setActiveTab,
    activeCitationQuote,
    activeSpanId,
    highlightedFindingIds,
    toastMsg,
    showToast,
    importModalOpen,
    setImportModalOpen,
    importModalTab,
    openModalTab,
    decisionCardOpen,
    setDecisionCardOpen,
    highlightSpans,
    cardQuestions,
    handleCopy,
    handleCiteClick,
    handleSelectSpan,
    handleSelectSample,
    handleClearRequest,
    handleResetEdits,
    resolveDecisionInline,
    clearInlineResolution,
    toggleQuestionForDecision,
    handleDropFile,
    handleLockBaseline,
    handleLoadScopeCreepDemo,
    handleDecisionCardSubmit,
    handleSendWebhook,
    handleDownloadMarkdown,
    handleImportInbound,
    handleCopyFullPackage,
  };
}
