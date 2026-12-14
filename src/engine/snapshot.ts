import type { BuilderShareCardRef } from '../shared/cardShareTypes';
import type { BriefSlide, SlideThemeKey } from './slideDeck';
import { DECISION_CATALOG } from './lexicon';
import { isBuiltinDomainKey, normalizeCustomDomainPack } from './customDomains';
import type {
  BaselineSnapshot,
  BriefField,
  BriefItem,
  BuilderDecisionResolution,
  ChecklistItem,
  ClientQuestion,
  CustomDomainPack,
  DecisionDimensionKey,
  DraftBrief,
  DomainPackKey,
  SourceChannel,
} from './types';

export const BRIEFREADY_SNAPSHOT_FORMAT = 'briefready-workspace-snapshot' as const;
export const BRIEFREADY_SNAPSHOT_VERSION = 1;
const MAX_SNAPSHOT_CHARS = 5_000_000;

const VALID_CHANNELS = new Set<SourceChannel>(['email_eml', 'slack_webhook', 'transcript', 'manual']);
const VALID_DECISION_KEYS = new Set<DecisionDimensionKey>(DECISION_CATALOG.map((d) => d.key));
const VALID_SLIDE_THEMES = new Set<SlideThemeKey>(['cream', 'emerald', 'crisp']);

export interface BriefReadySnapshotWorkspace {
  rawRequest: string;
  domainOverride?: DomainPackKey;
  selectedRubricId?: string;
  customRubric?: CustomDomainPack | null;
  customLibrary?: CustomDomainPack[];
  sourceChannel: SourceChannel;
  sourceSender?: string;
  sourceSubject?: string;
  editedBrief: DraftBrief;
  editedChecklist: ChecklistItem[];
  editedQuestions: ClientQuestion[];
  builderResolutions: Partial<Record<DecisionDimensionKey, BuilderDecisionResolution>>;
  signedResolutions: Partial<Record<DecisionDimensionKey, { value: string; signedOffBy: string }>>;
  baseline: BaselineSnapshot | null;
  customSlides?: BriefSlide[] | null;
  slideTheme?: SlideThemeKey;
  activeShareCard?: BuilderShareCardRef | null;
  webhookUrl?: string;
  linearTeamId?: string;
}

export interface BriefReadySnapshotFile {
  format: typeof BRIEFREADY_SNAPSHOT_FORMAT;
  version: typeof BRIEFREADY_SNAPSHOT_VERSION;
  exportedAt: string;
  workspace: BriefReadySnapshotWorkspace;
}

export interface SerializeSnapshotOptions {
  /** Keep manageSecret inside snapshot (default false for safe folder/team sharing). */
  includeShareSecret?: boolean;
  pretty?: boolean;
}

export type ParseSnapshotResult =
  | {
      ok: true;
      snapshot: BriefReadySnapshotFile;
      shareSecretStripped: boolean;
    }
  | {
      ok: false;
      isSnapshotEnvelope: boolean;
      error: string;
    };

function sanitizeShareCardForExport(
  card: BuilderShareCardRef | null | undefined,
  includeShareSecret: boolean
): BuilderShareCardRef | null {
  if (!card) return null;
  if (includeShareSecret) return card;
  return {
    ...card,
    // Strip the single-use manage secret by default so exported files are safe to archive or share.
    manageSecret: '',
  };
}

/**
 * Serializes the active project workspace (request, brief edits, signed fields, Locked Baseline v1,
 * custom slides, and active custom 9-point rubric) into a portable `.briefready.json` snapshot.
 */
export function serializeWorkspaceSnapshot(
  workspace: BriefReadySnapshotWorkspace,
  options: SerializeSnapshotOptions = {}
): string {
  const includeShareSecret = Boolean(options.includeShareSecret);
  const cleanLibrary = Array.isArray(workspace.customLibrary)
    ? workspace.customLibrary
        .map((p) => normalizeCustomDomainPack(p))
        .filter((p): p is CustomDomainPack => Boolean(p))
    : undefined;

  const payload: BriefReadySnapshotFile = {
    format: BRIEFREADY_SNAPSHOT_FORMAT,
    version: BRIEFREADY_SNAPSHOT_VERSION,
    exportedAt: new Date().toISOString(),
    workspace: {
      rawRequest: workspace.rawRequest,
      domainOverride: workspace.domainOverride,
      selectedRubricId: workspace.selectedRubricId,
      customRubric: workspace.customRubric ? normalizeCustomDomainPack(workspace.customRubric) : null,
      customLibrary: cleanLibrary && cleanLibrary.length > 0 ? cleanLibrary : undefined,
      sourceChannel: workspace.sourceChannel,
      sourceSender: workspace.sourceSender,
      sourceSubject: workspace.sourceSubject,
      editedBrief: workspace.editedBrief,
      editedChecklist: workspace.editedChecklist,
      editedQuestions: workspace.editedQuestions,
      builderResolutions: workspace.builderResolutions,
      signedResolutions: workspace.signedResolutions,
      baseline: workspace.baseline,
      customSlides: workspace.customSlides ?? null,
      slideTheme: workspace.slideTheme,
      activeShareCard: sanitizeShareCardForExport(workspace.activeShareCard, includeShareSecret),
      webhookUrl: workspace.webhookUrl,
      linearTeamId: workspace.linearTeamId,
    },
  };

  return JSON.stringify(payload, null, options.pretty === false ? undefined : 2);
}

/** Fast structural check used before trying Slack JSON fallback during file drops or pastes. */
export function isWorkspaceSnapshotJson(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || trimmed.length > MAX_SNAPSHOT_CHARS) return false;
  return trimmed.includes(`"${BRIEFREADY_SNAPSHOT_FORMAT}"`);
}

function sanitizeString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

function sanitizeBriefItems(raw: unknown): BriefItem[] {
  if (!Array.isArray(raw)) return [];
  const items: BriefItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const text = sanitizeString(obj.text).trim();
    if (!text) continue;
    items.push({
      id: sanitizeString(obj.id) || `snap-bi-${i + 1}`,
      text,
      citation: obj.citation && typeof obj.citation === 'object' ? (obj.citation as BriefItem['citation']) : null,
      source: obj.source === 'manual' ? 'manual' : 'parsed',
    });
  }
  return items;
}

function sanitizeBriefFields(raw: unknown): BriefField[] {
  if (!Array.isArray(raw)) return [];
  const allowedKeys = new Set<BriefField['key']>([
    'projectSummary',
    'targetAudience',
    'visualDirection',
    'timeline',
    'budgetTerms',
    'techHosting',
    'postLaunch',
  ]);
  const fields: BriefField[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    if (typeof obj.key !== 'string' || !allowedKeys.has(obj.key as BriefField['key'])) continue;
    fields.push({
      key: obj.key as BriefField['key'],
      label: sanitizeString(obj.label, obj.key),
      value: sanitizeString(obj.value, 'To be confirmed'),
      isTbc: Boolean(obj.isTbc),
      citations: Array.isArray(obj.citations)
        ? (obj.citations as BriefField['citations'])
        : [],
      edited: Boolean(obj.edited),
      draftByBuilder: typeof obj.draftByBuilder === 'boolean' ? obj.draftByBuilder : undefined,
      signedOffBy: sanitizeString(obj.signedOffBy) || undefined,
      signedOffAt: sanitizeString(obj.signedOffAt) || undefined,
    });
  }
  return fields;
}

function sanitizeDraftBrief(raw: unknown): DraftBrief | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const fields = sanitizeBriefFields(obj.fields);
  if (fields.length === 0) return null;
  return {
    title: sanitizeString(obj.title, 'Project Scope'),
    fields,
    deliverables: sanitizeBriefItems(obj.deliverables),
    features: sanitizeBriefItems(obj.features),
    constraints: sanitizeBriefItems(obj.constraints),
    responsibilities: sanitizeBriefItems(obj.responsibilities),
    exclusions: sanitizeBriefItems(obj.exclusions),
  };
}

function sanitizeChecklist(raw: unknown): ChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ChecklistItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const title = sanitizeString(obj.title).trim();
    if (!title) continue;
    items.push({
      id: sanitizeString(obj.id) || `snap-chk-${i + 1}`,
      title,
      status: obj.status === 'Confirmed' ? 'Confirmed' : 'To be confirmed',
      category: sanitizeString(obj.category, 'Scope'),
      citation: obj.citation && typeof obj.citation === 'object' ? (obj.citation as ChecklistItem['citation']) : null,
      checked: Boolean(obj.checked),
      source: obj.source === 'manual' ? 'manual' : 'parsed',
    });
  }
  return items;
}

function sanitizeQuestions(raw: unknown): ClientQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: ClientQuestion[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const question = sanitizeString(obj.question).trim();
    if (!question) continue;
    const priority = obj.priority === 'P1' || obj.priority === 'P2' || obj.priority === 'P3' ? obj.priority : 'P2';
    const priorityLabel =
      obj.priorityLabel === 'Blocker' || obj.priorityLabel === 'Clarify' || obj.priorityLabel === 'Logistics'
        ? obj.priorityLabel
        : priority === 'P1'
          ? 'Blocker'
          : priority === 'P3'
            ? 'Logistics'
            : 'Clarify';
    out.push({
      id: sanitizeString(obj.id) || `snap-q-${i + 1}`,
      priority,
      priorityLabel,
      topic: sanitizeString(obj.topic, 'Scope'),
      decisionKey:
        typeof obj.decisionKey === 'string' && VALID_DECISION_KEYS.has(obj.decisionKey as DecisionDimensionKey)
          ? (obj.decisionKey as DecisionDimensionKey)
          : undefined,
      question,
      reason: sanitizeString(obj.reason),
      citation: obj.citation && typeof obj.citation === 'object' ? (obj.citation as ClientQuestion['citation']) : null,
      included: typeof obj.included === 'boolean' ? obj.included : true,
      source: obj.source === 'manual' ? 'manual' : 'parsed',
    });
  }
  return out;
}

function sanitizeBaseline(raw: unknown): BaselineSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const brief = sanitizeDraftBrief(obj.brief);
  if (!brief) return null;
  return {
    id: sanitizeString(obj.id) || `v1-restored`,
    lockedAt: sanitizeString(obj.lockedAt) || new Date().toLocaleString(),
    respondentName: sanitizeString(obj.respondentName) || undefined,
    shareToken: sanitizeString(obj.shareToken) || undefined,
    domain: isBuiltinDomainKey(obj.domain) ? obj.domain : 'website',
    rubricId: sanitizeString(obj.rubricId) || undefined,
    rubricLabel: sanitizeString(obj.rubricLabel) || undefined,
    rawRequest: sanitizeString(obj.rawRequest),
    brief,
    confirmedStatements: Array.isArray(obj.confirmedStatements)
      ? obj.confirmedStatements.filter((s): s is string => typeof s === 'string')
      : [],
    excludedStatements: Array.isArray(obj.excludedStatements)
      ? obj.excludedStatements.filter((s): s is string => typeof s === 'string')
      : [],
    decisionsSettled: typeof obj.decisionsSettled === 'number' ? obj.decisionsSettled : 0,
  };
}

function sanitizeBuilderResolutions(
  raw: unknown
): Partial<Record<DecisionDimensionKey, BuilderDecisionResolution>> {
  const out: Partial<Record<DecisionDimensionKey, BuilderDecisionResolution>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!VALID_DECISION_KEYS.has(k as DecisionDimensionKey) || !v || typeof v !== 'object') continue;
    const obj = v as Record<string, unknown>;
    const value = sanitizeString(obj.value).trim();
    if (!value) continue;
    out[k as DecisionDimensionKey] = {
      decisionKey: k as DecisionDimensionKey,
      label: sanitizeString(obj.label, k),
      value,
      resolvedAt: sanitizeString(obj.resolvedAt),
    };
  }
  return out;
}

function sanitizeSignedResolutions(
  raw: unknown
): Partial<Record<DecisionDimensionKey, { value: string; signedOffBy: string }>> {
  const out: Partial<Record<DecisionDimensionKey, { value: string; signedOffBy: string }>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!VALID_DECISION_KEYS.has(k as DecisionDimensionKey) || !v || typeof v !== 'object') continue;
    const obj = v as Record<string, unknown>;
    const value = sanitizeString(obj.value).trim();
    const signedOffBy = sanitizeString(obj.signedOffBy).trim();
    if (!value || !signedOffBy) continue;
    out[k as DecisionDimensionKey] = { value, signedOffBy };
  }
  return out;
}

function sanitizeShareCard(raw: unknown): BuilderShareCardRef | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const token = sanitizeString(obj.token).trim();
  const sharePath = sanitizeString(obj.sharePath).trim();
  if (!token || !sharePath) return null;
  const status =
    obj.status === 'pending' || obj.status === 'signed' || obj.status === 'revoked' || obj.status === 'applied'
      ? obj.status
      : 'pending';
  return {
    token,
    manageSecret: sanitizeString(obj.manageSecret),
    sharePath,
    requestSignature: sanitizeString(obj.requestSignature),
    briefTitle: sanitizeString(obj.briefTitle, 'Project Brief'),
    createdAtIso: sanitizeString(obj.createdAtIso),
    expiresAtIso: sanitizeString(obj.expiresAtIso),
    status,
    signedBy: sanitizeString(obj.signedBy) || undefined,
    signedAtIso: sanitizeString(obj.signedAtIso) || undefined,
    submission:
      obj.submission && typeof obj.submission === 'object'
        ? (obj.submission as BuilderShareCardRef['submission'])
        : undefined,
  };
}

/**
 * Parses and validates a `.briefready.json` snapshot string before loading it into the workspace.
 */
export function parseWorkspaceSnapshot(text: string): ParseSnapshotResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, isSnapshotEnvelope: false, error: 'Snapshot file is empty.' };
  }
  if (trimmed.length > MAX_SNAPSHOT_CHARS) {
    return { ok: false, isSnapshotEnvelope: true, error: 'Snapshot file exceeds the 5 MB safety limit.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      isSnapshotEnvelope: isWorkspaceSnapshotJson(trimmed),
      error: 'Invalid JSON syntax inside snapshot file.',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, isSnapshotEnvelope: false, error: 'Snapshot root must be a JSON object.' };
  }

  const root = parsed as Record<string, unknown>;
  if (root.format !== BRIEFREADY_SNAPSHOT_FORMAT) {
    return {
      ok: false,
      isSnapshotEnvelope: false,
      error: 'Not a BriefReady snapshot envelope.',
    };
  }

  if (typeof root.version !== 'number' || root.version < 1 || root.version > BRIEFREADY_SNAPSHOT_VERSION) {
    return {
      ok: false,
      isSnapshotEnvelope: true,
      error: `Unsupported snapshot version (${String(root.version)}). Please update BriefReady.`,
    };
  }

  if (!root.workspace || typeof root.workspace !== 'object') {
    return {
      ok: false,
      isSnapshotEnvelope: true,
      error: 'Snapshot is missing its workspace payload.',
    };
  }

  const ws = root.workspace as Record<string, unknown>;
  if (typeof ws.rawRequest !== 'string') {
    return {
      ok: false,
      isSnapshotEnvelope: true,
      error: 'Snapshot workspace is missing rawRequest text.',
    };
  }

  const sourceChannel: SourceChannel =
    typeof ws.sourceChannel === 'string' && VALID_CHANNELS.has(ws.sourceChannel as SourceChannel)
      ? (ws.sourceChannel as SourceChannel)
      : 'manual';

  const customRubric = ws.customRubric ? normalizeCustomDomainPack(ws.customRubric) : null;
  const customLibrary = Array.isArray(ws.customLibrary)
    ? ws.customLibrary
        .map((p) => normalizeCustomDomainPack(p))
        .filter((p): p is CustomDomainPack => Boolean(p))
    : undefined;

  const parsedBrief = sanitizeDraftBrief(ws.editedBrief);
  const editedBrief: DraftBrief = parsedBrief ?? {
    title: 'Project Scope',
    fields: [],
    deliverables: [],
    features: [],
    constraints: [],
    responsibilities: [],
    exclusions: [],
  };

  const slides = Array.isArray(ws.customSlides) ? (ws.customSlides as BriefSlide[]) : null;
  const activeShareCard = sanitizeShareCard(ws.activeShareCard);
  const shareSecretStripped = Boolean(activeShareCard && !activeShareCard.manageSecret);

  return {
    ok: true,
    shareSecretStripped,
    snapshot: {
      format: BRIEFREADY_SNAPSHOT_FORMAT,
      version: BRIEFREADY_SNAPSHOT_VERSION,
      exportedAt: sanitizeString(root.exportedAt, new Date().toISOString()),
      workspace: {
        rawRequest: ws.rawRequest,
        domainOverride: isBuiltinDomainKey(ws.domainOverride) ? ws.domainOverride : undefined,
        selectedRubricId: sanitizeString(ws.selectedRubricId) || undefined,
        customRubric,
        customLibrary: customLibrary && customLibrary.length > 0 ? customLibrary : undefined,
        sourceChannel,
        sourceSender: sanitizeString(ws.sourceSender) || undefined,
        sourceSubject: sanitizeString(ws.sourceSubject) || undefined,
        editedBrief,
        editedChecklist: sanitizeChecklist(ws.editedChecklist),
        editedQuestions: sanitizeQuestions(ws.editedQuestions),
        builderResolutions: sanitizeBuilderResolutions(ws.builderResolutions),
        signedResolutions: sanitizeSignedResolutions(ws.signedResolutions),
        baseline: sanitizeBaseline(ws.baseline),
        customSlides: slides,
        slideTheme:
          typeof ws.slideTheme === 'string' && VALID_SLIDE_THEMES.has(ws.slideTheme as SlideThemeKey)
            ? (ws.slideTheme as SlideThemeKey)
            : undefined,
        activeShareCard,
        webhookUrl: sanitizeString(ws.webhookUrl) || undefined,
        linearTeamId: sanitizeString(ws.linearTeamId) || undefined,
      },
    },
  };
}
