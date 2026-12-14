export type RequirementStatus = 'Confirmed' | 'Unclear' | 'Missing' | 'OutOfScope';

export type FindingCategory =
  | 'Deliverable'
  | 'Feature'
  | 'Constraint'
  | 'Timeline'
  | 'Responsibility'
  | 'AudienceGoal'
  | 'Decision'
  | 'Exclusion';

export type DecisionDimensionKey =
  | 'scope_pages'
  | 'functionality'
  | 'audience_goal'
  | 'content_ownership'
  | 'design_direction'
  | 'timeline_dates'
  | 'budget_commercial'
  | 'tech_hosting'
  | 'maintenance_revisions';

export type DomainPackKey = 'website' | 'saas' | 'ecommerce' | 'internal_tool';

export type SourceChannel =
  | 'manual'
  | 'email_eml'
  | 'slack_webhook'
  | 'transcript'
  | 'audio_transcript';

export interface PiiRedaction {
  token: string;
  type: 'email' | 'phone' | 'secret';
  original: string;
}

export interface SourceEnvelope {
  id: string;
  channel: SourceChannel;
  sender?: string;
  subject?: string;
  timestamp: string;
  rawText: string;
  cleanedText: string;
  strippedNotes: string[];
  piiRedactions: PiiRedaction[];
}

export interface Citation {
  quote: string;
  start: number;
  end: number;
}

export interface AuditFinding {
  id: string;
  status: RequirementStatus;
  category: FindingCategory;
  title: string;
  detail: string;
  citation: Citation | null;
  decisionKey?: DecisionDimensionKey;
  suggestedQuestion?: string;
  priority?: 'P1' | 'P2' | 'P3';
  sourceEngine?: 'deterministic' | 'hybrid_verified';
}

export interface DecisionDimension {
  key: DecisionDimensionKey;
  label: string;
  status: RequirementStatus;
  summary: string;
  citation: Citation | null;
}

export interface BriefItem {
  id: string;
  text: string;
  citation: Citation | null;
  source: 'parsed' | 'manual' | 'client_card';
}

export interface BuilderDecisionResolution {
  decisionKey: DecisionDimensionKey;
  label: string;
  value: string;
  resolvedAt: string;
}

export interface BriefField {
  key:
    | 'projectSummary'
    | 'targetAudience'
    | 'visualDirection'
    | 'timeline'
    | 'budgetTerms'
    | 'techHosting'
    | 'postLaunch';
  label: string;
  value: string;
  isTbc: boolean;
  citations: Citation[];
  edited: boolean;
  draftByBuilder?: boolean;
  signedOffBy?: string;
  signedOffAt?: string;
}

export interface DraftBrief {
  title: string;
  fields: BriefField[];
  deliverables: BriefItem[];
  features: BriefItem[];
  constraints: BriefItem[];
  responsibilities: BriefItem[];
  exclusions: BriefItem[];
}

export interface ChecklistItem {
  id: string;
  title: string;
  status: 'Confirmed' | 'To be confirmed';
  category: string;
  citation: Citation | null;
  checked: boolean;
  source: 'parsed' | 'manual' | 'client_card';
}

export interface ClientQuestion {
  id: string;
  priority: 'P1' | 'P2' | 'P3';
  priorityLabel: 'Blocker' | 'Clarify' | 'Logistics';
  topic: string;
  decisionKey?: DecisionDimensionKey;
  question: string;
  reason: string;
  citation: Citation | null;
  included: boolean;
  source: 'parsed' | 'manual';
}

export interface ContradictionItem {
  id: string;
  title: string;
  severity: 'High' | 'Medium';
  detail: string;
  quoteA: Citation;
  quoteB: Citation;
}

export interface AmbiguitySpread {
  unsettledCount: number;
  forkRangeLabel: string;
  minimalInterpretation: string;
  maximalInterpretation: string;
  riskLevel: 'Low' | 'Moderate' | 'High';
}

export interface DecisionCardOption {
  label: string;
  value: string;
  hint?: string;
}

export interface DecisionCardQuestion {
  id: string;
  decisionKey: DecisionDimensionKey;
  briefFieldKey?: BriefField['key'];
  topic: string;
  prompt: string;
  triggeredByQuote?: string;
  inputType: 'chips' | 'date' | 'text';
  options: DecisionCardOption[];
  scopeDisclaimer: string;
}

export interface ClientAnswerEntry {
  questionId: string;
  decisionKey: DecisionDimensionKey;
  briefFieldKey?: BriefField['key'];
  topic: string;
  selectedValue: string;
  note?: string;
}

export interface ClientSubmission {
  respondentName: string;
  respondentRole?: string;
  submittedAt: string;
  answers: ClientAnswerEntry[];
}

export interface CustomDomainPack {
  id: string;
  baseDomain: DomainPackKey;
  label: string;
  shortLabel: string;
  description: string;
  domainOverrides: Partial<Record<DecisionDimensionKey, { label: string; defaultQuestion: string }>>;
  minimalInterpretation?: string;
  maximalInterpretation?: string;
  updatedAt?: string;
}

export interface BaselineSnapshot {
  id: string;
  lockedAt: string;
  respondentName?: string;
  shareToken?: string;
  domain: DomainPackKey;
  rubricId?: string;
  rubricLabel?: string;
  rawRequest: string;
  brief: DraftBrief;
  confirmedStatements: string[];
  excludedStatements: string[];
  decisionsSettled: number;
}

export type ScopeDiffTier =
  | 'InScopeClarification'
  | 'BoundaryCheck'
  | 'MaterialChangeOrder';

export interface ScopeDiffItem {
  id: string;
  phrase: string;
  tier: ScopeDiffTier;
  tierLabel: string;
  reason: string;
  matchedBaseline?: string;
}

export interface ScopeDiffResult {
  newMessage: string;
  baselineId: string;
  items: ScopeDiffItem[];
  materialCount: number;
  boundaryCount: number;
  clarificationCount: number;
  suggestedReply: string;
}

export interface AnalysisStats {
  confirmed: number;
  unclear: number;
  missing: number;
  outOfScope: number;
  decisionsSettled: number;
  decisionsTotal: number;
  readinessPct: number;
}

export interface AnalysisResult {
  rawRequest: string;
  domain: DomainPackKey;
  rubricId?: string;
  rubricLabel?: string;
  customPack?: CustomDomainPack | null;
  envelope?: SourceEnvelope;
  findings: AuditFinding[];
  decisions: DecisionDimension[];
  brief: DraftBrief;
  checklist: ChecklistItem[];
  questions: ClientQuestion[];
  contradictions: ContradictionItem[];
  ambiguitySpread: AmbiguitySpread;
  stats: AnalysisStats;
  engineMode: 'deterministic' | 'hybrid_verified';
  rejectedAiClaimsCount: number;
}

export interface HighlightSpan {
  id: string;
  start: number;
  end: number;
  status: 'Confirmed' | 'Unclear' | 'OutOfScope';
  findingIds: string[];
}
