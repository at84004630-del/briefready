import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeProjectRequest, buildHighlightSpans } from '../engine/analyzer';
import {
  applyBuilderResolutionsToBrief,
  applyClientSubmission,
  buildDecisionCardQuestions,
  DECISION_CARD_TEMPLATES,
  mergeSignedOffState,
} from '../engine/briefBuilder';
import {
  type BriefDownloadFormat,
  exportBriefDocumentHtml,
  exportBriefMarkdown,
  exportBriefPlainText,
  exportFullPackageMarkdown,
  exportWebhookPayload,
} from '../engine/exporters';
import {
  analyzeWithHybridCascadeDetailed,
  type HybridConfig,
} from '../engine/hybridClient';
import type { HybridRunStatus } from '../shared/relayTypes';
import { pushWebhookViaRelay, RelayApiError } from '../services/relayApi';
import { detectDomainPack } from '../engine/lexicon';
import { SAMPLE_REQUESTS } from '../engine/samples';
import { parseInboundPayload, readTextUpload } from '../engine/sanitizer';
import type {
  AnalysisResult,
  BaselineSnapshot,
  BriefField,
  BuilderDecisionResolution,
  ChecklistItem,
  Citation,
  ClientQuestion,
  ClientSubmission,
  CustomDomainPack,
  DecisionDimensionKey,
  DomainPackKey,
  DraftBrief,
  HighlightSpan,
  SourceChannel,
} from '../engine/types';
import {
  deleteCustomDomainPack,
  isBuiltinDomainKey,
  loadCustomDomainPacks,
  saveCustomDomainPacks,
  upsertCustomDomainPack,
} from '../engine/customDomains';
import {
  isWorkspaceSnapshotJson,
  parseWorkspaceSnapshot,
  serializeWorkspaceSnapshot,
} from '../engine/snapshot';
import type { BuilderShareCardRef, ShareCheckFeedback } from '../shared/cardShareTypes';
import {
  createHostedClientCard,
  fetchHostedClientCard,
  revokeHostedClientCard,
} from '../services/shareCardApi';
import {
  buildEditableSlidesFromBrief,
  type BriefSlide,
  type SlideThemeKey,
} from '../engine/slideDeck';
import {
  copyToClipboard,
  downloadBinaryFile,
  downloadTextFile,
  printHtmlDocument,
} from '../utils/browser';
import { renderBriefDocumentToPdfBytes, renderSlidesToPdfBytes } from '../utils/pdfRenderer';

export type WorkspaceMode = 'scope' | 'followup';
export type WorkspaceTab = 'clarify' | 'brief';

const STORAGE_KEY = 'briefready_v2_workspace';
const WORKSPACE_SCHEMA_VERSION = 6;

function computeRequestSignature(raw: string, domain: DomainPackKey): string {
  return `${domain}:${raw.trim()}`;
}

function significantWordSimilarity(a: string, b: string): number {
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let overlap = 0;
  for (const w of setA) {
    if (setB.has(w)) overlap++;
  }
  return overlap / Math.max(setA.size, setB.size);
}

type SignedResolutionMap = Partial<
  Record<DecisionDimensionKey, { value: string; signedOffBy: string }>
>;

interface PersistedWorkspace {
  schemaVersion?: number;
  rawRequest: string;
  domainOverride?: DomainPackKey;
  selectedCustomRubricId?: string;
  sourceChannel: SourceChannel;
  sourceSender?: string;
  sourceSubject?: string;
  editedBrief?: DraftBrief;
  editedChecklist?: ChecklistItem[];
  editedQuestions?: ClientQuestion[];
  builderResolutions?: Partial<Record<DecisionDimensionKey, BuilderDecisionResolution>>;
  signedResolutions?: SignedResolutionMap;
  baseline?: BaselineSnapshot | null;
  activeShareCard?: BuilderShareCardRef | null;
  webhookUrl?: string;
  migratedSignedFields?: BriefField[];
}

const DEMO_FOLLOW_UP_MSG =
  'Hey! Quick addition before Friday: please add a phone number field to the contact form. Also can we add Apple Pay and build the blog in WordPress?';

function briefSignature(brief: DraftBrief): string {
  return JSON.stringify({
    title: brief.title.trim(),
    fields: brief.fields.map((f) => [f.key, f.value.trim(), f.isTbc]),
    deliverables: brief.deliverables.map((d) => d.text.trim()),
    features: brief.features.map((f) => f.text.trim()),
    constraints: brief.constraints.map((c) => c.text.trim()),
    responsibilities: brief.responsibilities.map((r) => r.text.trim()),
    exclusions: brief.exclusions.map((e) => e.text.trim()),
  });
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

function resolveStorageKey(userId?: string): string {
  return userId ? `${STORAGE_KEY}:${userId}` : STORAGE_KEY;
}

function loadPersistedWorkspace(userId?: string): PersistedWorkspace {
  try {
    const key = resolveStorageKey(userId);
    const raw =
      localStorage.getItem(key) ??
      (userId && userId.startsWith('demo:') ? localStorage.getItem(STORAGE_KEY) : null);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
      if (typeof parsed.rawRequest === 'string') {
        const isCurrentSchema = parsed.schemaVersion === WORKSPACE_SCHEMA_VERSION;
        const migratedSignedFields =
          !isCurrentSchema && parsed.editedBrief?.fields
            ? parsed.editedBrief.fields.filter(
                (f) => f.key !== 'projectSummary' && Boolean(f.signedOffBy)
              )
            : undefined;
        return {
          schemaVersion: WORKSPACE_SCHEMA_VERSION,
          rawRequest: parsed.rawRequest,
          domainOverride: parsed.domainOverride,
          selectedCustomRubricId:
            typeof parsed.selectedCustomRubricId === 'string'
              ? parsed.selectedCustomRubricId
              : undefined,
          sourceChannel: parsed.sourceChannel ?? 'manual',
          sourceSender: parsed.sourceSender,
          sourceSubject: parsed.sourceSubject,
          editedBrief: isCurrentSchema ? parsed.editedBrief : undefined,
          editedChecklist: isCurrentSchema ? parsed.editedChecklist : undefined,
          editedQuestions: isCurrentSchema ? parsed.editedQuestions : undefined,
          builderResolutions: parsed.builderResolutions ?? {},
          signedResolutions: isCurrentSchema ? (parsed.signedResolutions ?? {}) : {},
          baseline: parsed.rawRequest.trim() ? (parsed.baseline ?? null) : null,
          activeShareCard:
            isCurrentSchema && parsed.rawRequest.trim() ? (parsed.activeShareCard ?? null) : null,
          webhookUrl: parsed.webhookUrl ?? '',
          migratedSignedFields,
        };
      }
    }
  } catch {
    // Fallback cleanly when localStorage is unavailable or corrupted.
  }

  return {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    rawRequest: '',
    sourceChannel: 'manual',
    builderResolutions: {},
    signedResolutions: {},
    baseline: null,
    activeShareCard: null,
    webhookUrl: '',
  };
}

function applyMigratedSignedFields(brief: DraftBrief, signedFields?: BriefField[]): DraftBrief {
  if (!signedFields || signedFields.length === 0) return brief;
  const byKey = new Map(signedFields.map((f) => [f.key, f]));
  const updatedFields = brief.fields.map((field) => {
    const prior = byKey.get(field.key);
    if (!prior) return field;
    return {
      ...field,
      value: prior.value,
      isTbc: prior.isTbc,
      edited: true,
      draftByBuilder: false,
      signedOffBy: prior.signedOffBy,
      signedOffAt: prior.signedOffAt,
    };
  });

  const openCount = updatedFields.filter(
    (f) => f.key !== 'projectSummary' && (f.isTbc || f.draftByBuilder)
  ).length;
  const signer = signedFields[0]?.signedOffBy;
  return {
    ...brief,
    fields: updatedFields.map((field) => {
      if (field.key !== 'projectSummary') return field;
      const baseText = field.value
        .replace(/\s*(?:Unresolved scope|Remaining open areas|All key scope areas|Draft scope:).*$/i, '')
        .trim();
      return {
        ...field,
        value:
          openCount === 0 && signer
            ? `${baseText} All key scope fields signed off (${signer}).`.trim()
            : `${baseText} ${openCount} ${openCount === 1 ? 'item remains' : 'items remain'} "To be confirmed".`.trim(),
        signedOffBy: signer ?? field.signedOffBy,
      };
    }),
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
  source: Pick<AnalysisResult, 'findings' | 'domain' | 'rubricId' | 'rubricLabel' | 'rawRequest' | 'stats'>,
  targetBrief: DraftBrief,
  respondentName?: string,
  settledCount?: number,
  shareToken?: string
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
    shareToken,
    domain: source.domain,
    rubricId: source.rubricId,
    rubricLabel: source.rubricLabel,
    rawRequest: source.rawRequest,
    brief: targetBrief,
    confirmedStatements: Array.from(new Set(confirmedStatements)),
    excludedStatements: Array.from(new Set(excludedStatements)),
    decisionsSettled: settledCount ?? source.stats.decisionsSettled,
  };
}

export function useBriefWorkspace(userId?: string) {
  const initial = useMemo(() => loadPersistedWorkspace(userId), [userId]);
  const storageKey = resolveStorageKey(userId);
  const toastTimerRef = useRef<number | null>(null);
  const skipAnalysisSyncForSigRef = useRef<string | null>(null);

  const [rawRequest, setRawRequest] = useState<string>(initial.rawRequest);
  const [domainOverride, setDomainOverride] = useState<DomainPackKey | undefined>(
    initial.domainOverride
  );
  const [customDomains, setCustomDomains] = useState<CustomDomainPack[]>(() =>
    loadCustomDomainPacks()
  );
  const [selectedCustomRubricId, setSelectedCustomRubricId] = useState<string | undefined>(
    initial.selectedCustomRubricId
  );
  const [sourceChannel, setSourceChannel] = useState<SourceChannel>(initial.sourceChannel);
  const [sourceMeta, setSourceMeta] = useState<{ sender?: string; subject?: string }>({
    sender: initial.sourceSender,
    subject: initial.sourceSubject,
  });

  const [hybridConfig, setHybridConfig] = useState<HybridConfig>({
    enabled: false,
    model: 'balanced',
  });
  const [webhookUrl, setWebhookUrl] = useState<string>(initial.webhookUrl ?? '');

  const activeCustomPack = useMemo(() => {
    if (!selectedCustomRubricId) return null;
    return customDomains.find((p) => p.id === selectedCustomRubricId) ?? null;
  }, [selectedCustomRubricId, customDomains]);

  const deterministicAnalysis = useMemo(
    () =>
      analyzeProjectRequest(rawRequest, {
        domain: activeCustomPack?.baseDomain ?? domainOverride,
        channel: sourceChannel,
        customPack: activeCustomPack,
      }),
    [rawRequest, domainOverride, sourceChannel, activeCustomPack]
  );

  const [analysis, setAnalysis] = useState<AnalysisResult>(deterministicAnalysis);
  const [editedBrief, setEditedBrief] = useState<DraftBrief>(
    () =>
      initial.editedBrief ??
      applyMigratedSignedFields(deterministicAnalysis.brief, initial.migratedSignedFields)
  );
  const [editedChecklist, setEditedChecklist] = useState<ChecklistItem[]>(
    initial.editedChecklist ?? deterministicAnalysis.checklist
  );
  const [editedQuestions, setEditedQuestions] = useState<ClientQuestion[]>(() => {
    if (initial.editedQuestions) return initial.editedQuestions;
    if (!initial.migratedSignedFields?.length) return deterministicAnalysis.questions;
    const signedFieldKeys = new Set(initial.migratedSignedFields.map((f) => f.key));
    return deterministicAnalysis.questions.map((q) => {
      const fieldKey = q.decisionKey ? DECISION_CARD_TEMPLATES[q.decisionKey]?.briefFieldKey : undefined;
      return fieldKey && signedFieldKeys.has(fieldKey) ? { ...q, included: false } : q;
    });
  });
  const [builderResolutions, setBuilderResolutions] = useState<
    Partial<Record<DecisionDimensionKey, BuilderDecisionResolution>>
  >(initial.builderResolutions ?? {});
  const [signedResolutions, setSignedResolutions] = useState<SignedResolutionMap>(
    initial.signedResolutions ?? {}
  );
  const [baseline, setBaseline] = useState<BaselineSnapshot | null>(() => {
    if (!initial.baseline) return null;
    if (initial.editedBrief) return initial.baseline;
    const migrated = applyMigratedSignedFields(
      deterministicAnalysis.brief,
      initial.migratedSignedFields
    );
    return {
      ...buildBaselineSnapshot(
        deterministicAnalysis,
        migrated,
        initial.baseline.respondentName,
        initial.baseline.decisionsSettled
      ),
      id: initial.baseline.id,
      lockedAt: initial.baseline.lockedAt,
    };
  });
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
  const [rubricModalOpen, setRubricModalOpen] = useState(false);
  const [slidesModalOpen, setSlidesModalOpen] = useState(false);
  const [slideTheme, setSlideTheme] = useState<SlideThemeKey>('cream');
  const [customSlides, setCustomSlides] = useState<BriefSlide[] | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [followUpMsg, setFollowUpMsg] = useState('');
  const [activeShareCard, setActiveShareCard] = useState<BuilderShareCardRef | null>(
    initial.activeShareCard ?? null
  );
  const [shareCardBusy, setShareCardBusy] = useState(false);
  const [shareCardError, setShareCardError] = useState<string | null>(null);
  const [shareCheckFeedback, setShareCheckFeedback] = useState<ShareCheckFeedback | null>(null);
  const [hybridStatus, setHybridStatus] = useState<HybridRunStatus>('idle');
  const [hybridStatusNote, setHybridStatusNote] = useState<string | null>(null);
  const [webhookAuthToken, setWebhookAuthToken] = useState<string>('');
  const [linearTeamId, setLinearTeamId] = useState<string>('');
  const [webhookBusy, setWebhookBusy] = useState<boolean>(false);
  const [webhookFeedback, setWebhookFeedback] = useState<{
    tone: 'ok' | 'error';
    message: string;
    checkedAtIso: string;
  } | null>(null);
  const checkShareInFlightRef = useRef<Promise<void> | null>(null);
  const createShareInFlightRef = useRef<boolean>(false);

  const resetShareCardSession = () => {
    setActiveShareCard(null);
    setShareCardError(null);
    setShareCheckFeedback(null);
  };

  const openModalTab = (tab: 'import' | 'advanced') => {
    setImportModalTab(tab);
    setImportModalOpen(true);
  };

  const effectiveSourceMeta = useMemo(
    () => ({
      sender: sourceMeta.sender || analysis.envelope?.sender,
      subject: sourceMeta.subject || analysis.envelope?.subject,
    }),
    [sourceMeta.sender, sourceMeta.subject, analysis.envelope?.sender, analysis.envelope?.subject]
  );

  const highlightSpans = useMemo(() => buildHighlightSpans(analysis), [analysis]);
  const signedState = useMemo(
    () =>
      mergeSignedOffState(
        analysis.findings,
        analysis.decisions,
        editedBrief,
        signedResolutions
      ),
    [analysis.findings, analysis.decisions, editedBrief, signedResolutions]
  );
  const effectiveFindings = useMemo(
    () => [...signedState.openBlockers, ...signedState.polishNotes, ...signedState.resolvedFindings],
    [signedState]
  );
  const cardQuestions = useMemo(
    () => buildDecisionCardQuestions(signedState.decisions, effectiveFindings),
    [signedState.decisions, effectiveFindings]
  );
  const computedSlides = useMemo(
    () => buildEditableSlidesFromBrief(editedBrief, baseline, editedQuestions),
    [editedBrief, baseline, editedQuestions]
  );
  const editableSlides = customSlides ?? computedSlides;
  const isBaselineStale = useMemo(
    () => Boolean(baseline && briefSignature(editedBrief) !== briefSignature(baseline.brief)),
    [baseline, editedBrief]
  );

  useEffect(() => {
    setAnalysis(deterministicAnalysis);

    const cleanText = deterministicAnalysis.rawRequest.trim();
    if (!hybridConfig.enabled || !cleanText) {
      setHybridStatus('idle');
      setHybridStatusNote(null);
      return;
    }

    const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
    if (wordCount < 8) {
      setHybridStatus('idle');
      setHybridStatusNote('Waiting for at least 8 words before running AI wording check.');
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setHybridStatus('analyzing');
    setHybridStatusNote('Checking wording with PII-masked AI...');

    const timer = window.setTimeout(() => {
      void analyzeWithHybridCascadeDetailed(
        rawRequest,
        {
          domain: activeCustomPack?.baseDomain ?? domainOverride,
          channel: sourceChannel,
          customPack: activeCustomPack,
        },
        hybridConfig,
        { signal: controller.signal }
      ).then((outcome) => {
        if (cancelled) return;
        setAnalysis(outcome.result);
        setHybridStatus(outcome.status);
        setHybridStatusNote(outcome.message ?? null);
      });
    }, 750);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [rawRequest, domainOverride, sourceChannel, hybridConfig, deterministicAnalysis, activeCustomPack]);

  useEffect(() => {
    if (isInitialMount) {
      setIsInitialMount(false);
      return;
    }

    const currentSig = `${analysis.rubricId ?? analysis.domain}:${analysis.rawRequest.trim()}`;
    if (skipAnalysisSyncForSigRef.current === currentSig) {
      skipAnalysisSyncForSigRef.current = null;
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
    saveCustomDomainPacks(customDomains);
  }, [customDomains]);

  useEffect(() => {
    try {
      const payload: PersistedWorkspace = {
        schemaVersion: WORKSPACE_SCHEMA_VERSION,
        rawRequest,
        domainOverride,
        selectedCustomRubricId,
        sourceChannel,
        sourceSender: effectiveSourceMeta.sender,
        sourceSubject: effectiveSourceMeta.subject,
        editedBrief,
        editedChecklist,
        editedQuestions,
        builderResolutions,
        signedResolutions,
        baseline,
        activeShareCard,
        webhookUrl,
      };
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors in restricted browser contexts.
    }
  }, [
    storageKey,
    rawRequest,
    domainOverride,
    selectedCustomRubricId,
    sourceChannel,
    effectiveSourceMeta,
    editedBrief,
    editedChecklist,
    editedQuestions,
    builderResolutions,
    signedResolutions,
    baseline,
    activeShareCard,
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
    setSelectedCustomRubricId(undefined);
    setDomainOverride(sample.domain);
    setSourceChannel('manual');
    setSourceMeta({});
    setBuilderResolutions({});
    setSignedResolutions({});
    setBaseline(null);
    setCustomSlides(null);
    resetShareCardSession();
    setFollowUpMsg('');
    setEditedBrief(EMPTY_BRIEF);
    setEditedChecklist([]);
    setRawRequest(sample.text);
  };

  const handleClearRequest = () => {
    setSelectedCustomRubricId(undefined);
    setDomainOverride(undefined);
    setSourceChannel('manual');
    setSourceMeta({});
    setBuilderResolutions({});
    setSignedResolutions({});
    setBaseline(null);
    setCustomSlides(null);
    resetShareCardSession();
    setFollowUpMsg('');
    setRawRequest('');
  };

  const handleRequestTextChange = (nextText: string) => {
    const prevTrimmed = rawRequest.trim();
    const nextTrimmed = nextText.trim();
    if (
      prevTrimmed.length > 0 &&
      (nextTrimmed.length === 0 || significantWordSimilarity(prevTrimmed, nextTrimmed) < 0.35)
    ) {
      setSourceChannel('manual');
      setSourceMeta({});
      setSelectedCustomRubricId(undefined);
      setDomainOverride(undefined);
      setBuilderResolutions({});
      setSignedResolutions({});
      setBaseline(null);
      setCustomSlides(null);
      resetShareCardSession();
      setFollowUpMsg('');
      setEditedBrief(EMPTY_BRIEF);
      setEditedChecklist([]);
    }
    setRawRequest(nextText);
  };

  const handleSelectRubric = (rubricKey: string) => {
    if (isBuiltinDomainKey(rubricKey)) {
      setSelectedCustomRubricId(undefined);
      setDomainOverride(rubricKey);
      return;
    }
    const found = customDomains.find((p) => p.id === rubricKey);
    if (found) {
      setSelectedCustomRubricId(found.id);
      setDomainOverride(found.baseDomain);
    }
  };

  const handleSaveCustomDomain = (draft: CustomDomainPack, activate = true) => {
    const next = upsertCustomDomainPack(customDomains, draft);
    setCustomDomains(next);
    const saved = next.find((p) => p.id === draft.id) ?? next[next.length - 1];
    if (activate && saved) {
      setSelectedCustomRubricId(saved.id);
      setDomainOverride(saved.baseDomain);
    }
    showToast(`Saved custom 9-point checklist "${draft.label}"`);
  };

  const handleDeleteCustomDomain = (id: string) => {
    const target = customDomains.find((p) => p.id === id);
    const next = deleteCustomDomainPack(customDomains, id);
    setCustomDomains(next);
    if (selectedCustomRubricId === id) {
      setSelectedCustomRubricId(undefined);
      setDomainOverride(undefined);
    }
    if (target) {
      showToast(`Deleted custom checklist "${target.label}"`);
    }
  };

  const handleResetEdits = () => {
    setBuilderResolutions({});
    setSignedResolutions({});
    setEditedBrief(analysis.brief);
    setEditedChecklist(analysis.checklist);
    setEditedQuestions(analysis.questions);
    showToast('Reset brief, checklist, and questions');
  };

  const handleClearBaseline = () => {
    setBaseline(null);
    setFollowUpMsg('');
    showToast('Cleared saved project plan');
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
    if (isWorkspaceSnapshotJson(result.text)) {
      handleImportSnapshotText(result.text);
      return;
    }
    const env = parseInboundPayload(result.text, result.channel, file.name);
    handleImportInbound(env.cleanedText, result.text, result.channel, env.sender, env.subject, channelLabels[result.channel]);
  };

  const handleLockBaseline = (
    customBrief?: DraftBrief,
    respondentName?: string,
    settledCount?: number,
    shareToken?: string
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

    setBaseline(
      buildBaselineSnapshot(
        analysis,
        targetBrief,
        effectiveRespondent,
        effectiveSettled,
        shareToken ?? baseline?.shareToken
      )
    );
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
    setSignedResolutions({});
    resetShareCardSession();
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
    setFollowUpMsg(DEMO_FOLLOW_UP_MSG);
    setAppMode('followup');
    showToast('Loaded sample project — inspect extra requests & ready reply on the right');
  };

  const handleLockAndTryScopeCreepDemo = () => {
    handleLockBaseline();
    if (!followUpMsg.trim()) {
      setFollowUpMsg(DEMO_FOLLOW_UP_MSG);
    }
    setAppMode('followup');
    showToast('Saved current plan and loaded a sample client follow-up');
  };

  const handleDecisionCardSubmit = (submission: ClientSubmission, shareToken?: string) => {
    const { updatedBrief, updatedChecklist, resolvedKeys } = applyClientSubmission(
      editedBrief,
      editedChecklist,
      submission
    );
    setEditedBrief(updatedBrief);
    setEditedChecklist(updatedChecklist);

    const resolvedSet = new Set(resolvedKeys);
    setSignedResolutions((prev) => {
      const next = { ...prev };
      for (const ans of submission.answers) {
        if (ans.selectedValue.trim()) {
          next[ans.decisionKey] = {
            value: ans.note?.trim()
              ? `${ans.selectedValue} (${ans.note.trim()})`
              : ans.selectedValue,
            signedOffBy: submission.respondentName,
          };
        }
      }
      return next;
    });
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
    handleLockBaseline(updatedBrief, submission.respondentName, newSettled, shareToken);
    setActiveTab('brief');
    showToast(`Signed off by ${submission.respondentName} — ${resolvedKeys.length} item(s) confirmed`);
  };

  const currentExclusions = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...editedBrief.exclusions.map((e) => e.text.trim()),
            ...analysis.findings
              .filter((f) => f.status === 'OutOfScope' && f.citation)
              .map((f) => f.citation!.quote.trim()),
          ].filter(Boolean)
        )
      ),
    [editedBrief.exclusions, analysis.findings]
  );

  const handleCreateShareCard = async () => {
    if (createShareInFlightRef.current) return;
    createShareInFlightRef.current = true;
    setShareCardError(null);
    setShareCheckFeedback(null);
    setShareCardBusy(true);
    try {
      const res = await createHostedClientCard({
        briefTitle: editedBrief.title || 'Project Scope v1',
        domain: analysis.domain,
        exclusions: currentExclusions,
        questions: cardQuestions,
        ttlDays: 7,
      });
      setActiveShareCard({
        token: res.token,
        manageSecret: res.manageSecret,
        sharePath: res.sharePath,
        requestSignature: computeRequestSignature(analysis.rawRequest, analysis.domain),
        briefTitle: editedBrief.title || 'Project Scope v1',
        createdAtIso: res.createdAtIso,
        expiresAtIso: res.expiresAtIso,
        status: 'pending',
      });
      showToast('Created hosted 7-day Client Card link');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create hosted link right now.';
      setShareCardError(msg);
      showToast(msg);
    } finally {
      createShareInFlightRef.current = false;
      setShareCardBusy(false);
    }
  };

  const applyRemoteSignedSubmission = (submission: ClientSubmission, token: string) => {
    handleDecisionCardSubmit(submission, token);
    setActiveShareCard((prev) =>
      prev
        ? {
            ...prev,
            requestSignature: computeRequestSignature(analysis.rawRequest, analysis.domain),
            status: 'applied',
            signedBy: submission.respondentName,
            signedAtIso: submission.submittedAt,
            submission,
          }
        : prev
    );
    setShareCheckFeedback({
      tone: 'synced',
      message: `Signed off by ${submission.respondentName} and synced to Final Brief + Baseline v1.`,
      checkedAtIso: new Date().toISOString(),
    });
  };

  const handleApplyRemoteShareCard = () => {
    if (!activeShareCard?.submission) return;
    applyRemoteSignedSubmission(activeShareCard.submission, activeShareCard.token);
  };

  const handleCheckShareCardStatus = async (manual = false) => {
    if (!activeShareCard || activeShareCard.status === 'revoked') return;
    if (checkShareInFlightRef.current) {
      if (manual) {
        setShareCardBusy(true);
        try {
          await checkShareInFlightRef.current;
        } finally {
          setShareCardBusy(false);
        }
      }
      return;
    }

    const runCheck = async () => {
      if (manual) setShareCardBusy(true);
      setShareCardError(null);

      try {
        const remote = await fetchHostedClientCard(activeShareCard.token);
        const nowIso = new Date().toISOString();

        if (remote.status === 'signed' && remote.submission) {
          const expectedSig = computeRequestSignature(analysis.rawRequest, analysis.domain);
          if (activeShareCard.requestSignature === expectedSig) {
            if (activeShareCard.status !== 'applied') {
              applyRemoteSignedSubmission(remote.submission, remote.token);
            }
          } else {
            setActiveShareCard((prev) =>
              prev
                ? {
                    ...prev,
                    status: 'signed',
                    signedBy: remote.submission!.respondentName,
                    signedAtIso: remote.submission!.submittedAt,
                    submission: remote.submission,
                  }
                : prev
            );
            setShareCheckFeedback({
              tone: 'mismatch',
              message: `Remote sign-off received from ${remote.submission.respondentName}, after your local request changed. Review below and click Apply Sign-Off if needed.`,
              checkedAtIso: nowIso,
            });
            if (manual) {
              showToast(`Remote sign-off received for "${activeShareCard.briefTitle}"`);
            }
          }
        } else if (manual) {
          setShareCheckFeedback({
            tone: 'pending',
            message:
              'Still waiting — your client has not submitted sign-off yet. Share the link or click "Open Client View", finish all steps, and click "Confirm & Lock Scope v1".',
            checkedAtIso: nowIso,
          });
          showToast('Still waiting for client response');
        }
      } catch (err) {
        const status = (err as { status?: number })?.status;
        const nowIso = new Date().toISOString();
        if (status === 404 || status === 410) {
          setActiveShareCard((prev) => (prev ? { ...prev, status: 'revoked' } : prev));
          setShareCheckFeedback({
            tone: 'revoked',
            message: 'This hosted link has expired or was revoked.',
            checkedAtIso: nowIso,
          });
          if (manual) showToast('Share link is expired or revoked');
        } else if (manual) {
          const msg = err instanceof Error ? err.message : 'Could not check share link status';
          setShareCardError(msg);
          setShareCheckFeedback({
            tone: 'error',
            message: msg,
            checkedAtIso: nowIso,
          });
          showToast(msg);
        }
      } finally {
        if (manual) setShareCardBusy(false);
      }
    };

    const promise = runCheck().finally(() => {
      checkShareInFlightRef.current = null;
    });
    checkShareInFlightRef.current = promise;
    await promise;
  };

  const handleRevokeShareCard = async () => {
    if (!activeShareCard) return;
    setShareCardBusy(true);
    setShareCardError(null);
    try {
      await revokeHostedClientCard(activeShareCard.token, activeShareCard.manageSecret);
      setActiveShareCard((prev) => (prev ? { ...prev, status: 'revoked' } : prev));
      setShareCheckFeedback(null);
      showToast('Revoked Client Card link');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to revoke link';
      setShareCardError(msg);
      showToast(msg);
    } finally {
      setShareCardBusy(false);
    }
  };

  const latestShareCheckRef = useRef(handleCheckShareCardStatus);
  latestShareCheckRef.current = handleCheckShareCardStatus;

  useEffect(() => {
    if (!activeShareCard || activeShareCard.status !== 'pending') return;

    const pollIfVisible = () => {
      if (document.visibilityState === 'visible') {
        void latestShareCheckRef.current(false);
      }
    };

    const handleVisibilityOrFocus = () => pollIfVisible();
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const intervalId = window.setInterval(pollIfVisible, 6000);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.clearInterval(intervalId);
    };
  }, [activeShareCard?.token, activeShareCard?.status]);

  const buildCurrentPackage = (): AnalysisResult => ({
    ...analysis,
    brief: editedBrief,
    checklist: editedChecklist,
    questions: editedQuestions,
  });

  const deliverWebhook = async (options?: {
    targetUrl?: string;
    authToken?: string;
    linearTeamId?: string;
    isTest?: boolean;
  }): Promise<boolean> => {
    const resolvedUrl = (options?.targetUrl ?? webhookUrl).trim();
    if (!resolvedUrl) {
      openModalTab('advanced');
      return false;
    }

    setWebhookBusy(true);
    setWebhookFeedback(null);
    const payload = exportWebhookPayload(buildCurrentPackage(), baseline);

    try {
      const res = await pushWebhookViaRelay({
        targetUrl: resolvedUrl,
        payload,
        authToken: (options?.authToken ?? webhookAuthToken).trim() || undefined,
        linearTeamId: (options?.linearTeamId ?? linearTeamId).trim() || undefined,
        isTest: Boolean(options?.isTest),
      });
      const providerLabel =
        res.provider === 'n8n'
          ? 'n8n'
          : res.provider.charAt(0).toUpperCase() + res.provider.slice(1);
      const msg = options?.isTest
        ? `Test ping delivered to ${providerLabel} (HTTP ${res.upstreamStatus})`
        : `Sent BriefReady package to ${providerLabel} (HTTP ${res.upstreamStatus})`;
      setWebhookFeedback({ tone: 'ok', message: msg, checkedAtIso: res.deliveredAtIso });
      showToast(msg);
      return true;
    } catch (err) {
      const msg =
        err instanceof RelayApiError || err instanceof Error
          ? err.message
          : 'Unable to relay webhook right now.';
      setWebhookFeedback({
        tone: 'error',
        message: msg,
        checkedAtIso: new Date().toISOString(),
      });
      showToast(msg);
      return false;
    } finally {
      setWebhookBusy(false);
    }
  };

  const handleSendWebhook = async () => {
    await deliverWebhook({ isTest: false });
  };

  const handleTestWebhook = async (
    targetUrl: string,
    authToken?: string,
    teamId?: string
  ): Promise<void> => {
    await deliverWebhook({
      targetUrl,
      authToken,
      linearTeamId: teamId,
      isTest: true,
    });
  };

  const handleExportSnapshot = (options?: { includeShareSecret?: boolean }) => {
    const slug = (editedBrief.title || 'briefready-project')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'briefready-project';
    const json = serializeWorkspaceSnapshot(
      {
        rawRequest,
        domainOverride,
        selectedRubricId: selectedCustomRubricId ?? analysis.domain,
        customRubric: activeCustomPack,
        customLibrary: customDomains,
        sourceChannel,
        sourceSender: effectiveSourceMeta.sender,
        sourceSubject: effectiveSourceMeta.subject,
        editedBrief,
        editedChecklist,
        editedQuestions,
        builderResolutions,
        signedResolutions,
        baseline,
        customSlides,
        slideTheme,
        activeShareCard,
        webhookUrl: webhookUrl || undefined,
        linearTeamId: linearTeamId || undefined,
      },
      { includeShareSecret: options?.includeShareSecret }
    );
    const filename = `${slug}.briefready.json`;
    downloadTextFile(filename, json, 'application/json;charset=utf-8');
    showToast(`Saved ${filename}`);
    return { filename, json };
  };

  const handleImportSnapshotText = (
    jsonText: string
  ): { ok: true; shareSecretStripped: boolean } | { ok: false; error: string } => {
    const parsed = parseWorkspaceSnapshot(jsonText);
    if (!parsed.ok) {
      showToast(parsed.error);
      return { ok: false, error: parsed.error };
    }
    const ws = parsed.snapshot.workspace;

    let nextLibrary = customDomains;
    if (ws.customLibrary) {
      for (const pack of ws.customLibrary) {
        nextLibrary = upsertCustomDomainPack(nextLibrary, pack);
      }
    }
    if (ws.customRubric) {
      nextLibrary = upsertCustomDomainPack(nextLibrary, ws.customRubric);
    }
    if (nextLibrary !== customDomains) {
      setCustomDomains(nextLibrary);
    }

    const restoredCustomId =
      ws.customRubric?.id ??
      (ws.selectedRubricId &&
      !isBuiltinDomainKey(ws.selectedRubricId) &&
      nextLibrary.some((p) => p.id === ws.selectedRubricId)
        ? ws.selectedRubricId
        : undefined);
    const restoredCustomPack = restoredCustomId
      ? nextLibrary.find((p) => p.id === restoredCustomId) ?? null
      : null;

    const restoredDomainOverride = ws.domainOverride ?? restoredCustomPack?.baseDomain;
    const resolvedDomain =
      restoredCustomPack?.baseDomain ?? restoredDomainOverride ?? detectDomainPack(ws.rawRequest.trim());
    const resolvedRubricId = restoredCustomPack?.id ?? resolvedDomain;

    skipAnalysisSyncForSigRef.current = `${resolvedRubricId}:${ws.rawRequest.trim()}`;

    setSelectedCustomRubricId(restoredCustomId);
    setDomainOverride(restoredDomainOverride);
    setSourceChannel(ws.sourceChannel);
    setSourceMeta({ sender: ws.sourceSender, subject: ws.sourceSubject });
    setBuilderResolutions(ws.builderResolutions);
    setSignedResolutions(ws.signedResolutions);
    setBaseline(ws.baseline);
    setCustomSlides(ws.customSlides ?? null);
    if (ws.slideTheme) setSlideTheme(ws.slideTheme);
    setActiveShareCard(ws.activeShareCard ?? null);
    if (ws.webhookUrl !== undefined) setWebhookUrl(ws.webhookUrl);
    if (ws.linearTeamId !== undefined) setLinearTeamId(ws.linearTeamId);
    setEditedBrief(ws.editedBrief);
    setEditedChecklist(ws.editedChecklist);
    setEditedQuestions(ws.editedQuestions);
    setFollowUpMsg('');
    setAppMode('scope');
    setActiveTab(ws.baseline ? 'brief' : 'clarify');
    setRawRequest(ws.rawRequest);

    showToast(
      `Loaded snapshot "${ws.editedBrief.title || 'Project'}"${ws.baseline ? ' · Baseline v1 restored' : ''}`
    );
    return { ok: true, shareSecretStripped: parsed.shareSecretStripped };
  };

  const handleDownloadBrief = async (format: BriefDownloadFormat) => {
    if (format === 'snapshot') {
      handleExportSnapshot();
      return;
    }

    if (format === 'slides_studio') {
      setSlidesModalOpen(true);
      return;
    }

    const activeRubricLabel = analysis.rubricLabel;

    if (format === 'brief_pdf') {
      setIsExportingPdf(true);
      try {
        const pdfBytes = await renderBriefDocumentToPdfBytes(
          editedBrief,
          analysis.rawRequest,
          baseline,
          editedQuestions,
          activeRubricLabel
        );
        downloadBinaryFile('briefready-project-brief.pdf', pdfBytes, 'application/pdf');
        showToast('Downloaded briefready-project-brief.pdf');
      } catch {
        const html = exportBriefDocumentHtml(
          editedBrief,
          analysis.rawRequest,
          baseline,
          editedQuestions,
          { forWord: false, rubricLabel: activeRubricLabel }
        );
        printHtmlDocument(html);
        showToast('Opened Save as PDF / Print dialog');
      } finally {
        setIsExportingPdf(false);
      }
      return;
    }

    if (format === 'print') {
      const html = exportBriefDocumentHtml(
        editedBrief,
        analysis.rawRequest,
        baseline,
        editedQuestions,
        { forWord: false, rubricLabel: activeRubricLabel }
      );
      if (printHtmlDocument(html)) {
        showToast('Opened Save as PDF / Print sheet');
      } else {
        downloadTextFile('briefready-project-brief.html', html, 'text/html;charset=utf-8');
        showToast('Saved formatted HTML brief (open & press Ctrl+P for PDF)');
      }
      return;
    }

    if (format === 'doc') {
      const docHtml = exportBriefDocumentHtml(
        editedBrief,
        analysis.rawRequest,
        baseline,
        editedQuestions,
        { forWord: true, rubricLabel: activeRubricLabel }
      );
      downloadTextFile('briefready-project-brief.doc', docHtml, 'application/msword;charset=utf-8');
      showToast('Downloaded briefready-project-brief.doc');
      return;
    }

    if (format === 'txt') {
      const txt = exportBriefPlainText(
        editedBrief,
        analysis.rawRequest,
        baseline,
        editedQuestions,
        activeRubricLabel
      );
      downloadTextFile('briefready-project-brief.txt', txt, 'text/plain;charset=utf-8');
      showToast('Downloaded briefready-project-brief.txt');
      return;
    }

    downloadTextFile(
      'briefready-project-brief.md',
      exportBriefMarkdown(editedBrief, analysis.rawRequest, baseline, editedQuestions, activeRubricLabel),
      'text/markdown;charset=utf-8'
    );
    showToast('Downloaded briefready-project-brief.md');
  };

  const handleDownloadSlidesPdf = async () => {
    setIsExportingPdf(true);
    try {
      const bytes = await renderSlidesToPdfBytes(editableSlides, slideTheme);
      downloadBinaryFile('briefready-brief-slides.pdf', bytes, 'application/pdf');
      showToast('Downloaded briefready-brief-slides.pdf');
    } catch {
      showToast('Could not export PDF slides — try again');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleResetSlidesFromBrief = () => {
    setCustomSlides(null);
    showToast('Synced slides from Final Brief');
  };

  const handleImportInbound = (
    cleaned: string,
    raw: string,
    channel: SourceChannel,
    sender?: string,
    subject?: string,
    channelLabel?: string
  ) => {
    if (isWorkspaceSnapshotJson(raw)) {
      handleImportSnapshotText(raw);
      return;
    }
    const trimmed = cleaned.trim();
    if (!trimmed) {
      showToast('No readable request text found in that message or file');
      return;
    }
    setBuilderResolutions({});
    setSignedResolutions({});
    setBaseline(null);
    setCustomSlides(null);
    resetShareCardSession();
    setFollowUpMsg('');
    setEditedBrief(EMPTY_BRIEF);
    setEditedChecklist([]);
    setEditedQuestions([]);
    setSelectedCustomRubricId(undefined);
    setSourceChannel(channel);
    setSourceMeta({ sender, subject });
    setDomainOverride(undefined);
    setRawRequest(trimmed);
    setAppMode('scope');
    setActiveTab('clarify');
    const words = trimmed.split(/\s+/).length;
    const label = channel === 'manual' && subject ? subject : `clean ${channelLabel ?? channel}`;
    showToast(`Imported ${label} (${words} words)`);
  };

  const handleCopyFullPackage = () => {
    handleCopy(exportFullPackageMarkdown(buildCurrentPackage()), 'Full Package');
  };

  return {
    rawRequest,
    setRawRequest: handleRequestTextChange,
    setDomainOverride,
    customDomains,
    selectedRubricId: analysis.rubricId ?? analysis.domain,
    activeCustomPack,
    handleSelectRubric,
    handleSaveCustomDomain,
    handleDeleteCustomDomain,
    rubricModalOpen,
    setRubricModalOpen,
    handleExportSnapshot,
    handleImportSnapshotText,
    sourceChannel,
    sourceMeta: effectiveSourceMeta,
    hybridConfig,
    setHybridConfig,
    hybridStatus,
    hybridStatusNote,
    webhookUrl,
    setWebhookUrl,
    webhookAuthToken,
    setWebhookAuthToken,
    linearTeamId,
    setLinearTeamId,
    webhookBusy,
    webhookFeedback,
    setWebhookFeedback,
    analysis,
    editedBrief,
    setEditedBrief,
    editedChecklist,
    setEditedChecklist,
    editedQuestions,
    setEditedQuestions,
    builderResolutions,
    baseline,
    isBaselineStale,
    followUpMsg,
    setFollowUpMsg,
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
    slidesModalOpen,
    setSlidesModalOpen,
    slideTheme,
    setSlideTheme,
    editableSlides,
    setCustomSlides,
    isExportingPdf,
    highlightSpans,
    effectiveDecisions: signedState.decisions,
    effectiveFindings,
    openBlockersCount: signedState.openBlockers.length,
    polishNotesCount: signedState.polishNotes.length,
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
    handleLockAndTryScopeCreepDemo,
    handleClearBaseline,
    handleLoadScopeCreepDemo,
    handleDecisionCardSubmit,
    handleSendWebhook,
    handleTestWebhook,
    handleDownloadBrief,
    handleDownloadSlidesPdf,
    handleResetSlidesFromBrief,
    handleImportInbound,
    handleCopyFullPackage,
    activeShareCard,
    currentExclusions,
    shareCardBusy,
    shareCardError,
    shareCheckFeedback,
    handleCreateShareCard,
    handleCheckShareCardStatus,
    handleApplyRemoteShareCard,
    handleRevokeShareCard,
  };
}
