import type {
  ChecklistItem,
  ClientQuestion,
  DomainPackKey,
  DraftBrief,
  FindingCategory,
  DecisionDimensionKey,
  RequirementStatus,
} from '../engine/types';

export type WebhookProvider = 'slack' | 'zapier' | 'n8n' | 'discord' | 'linear' | 'generic';

export type HybridRelayModel =
  | 'balanced'
  | 'complex'
  | 'fast'
  | 'groq'
  | 'groq-120b'
  | 'gemini-2.5-flash'
  | 'gemini-2.5-pro'
  | 'gemini-3.5-flash'
  | 'openai/gpt-oss-20b'
  | 'openai/gpt-oss-120b'
  | 'qwen/qwen3.8-27b'
  | 'llama-3.3-70b-versatile'
  | 'llama-3.1-8b-instant'
  | 'gemini-4-hydrogen'
  | 'gemini-4-argon'
  | 'gemini-3.5-flash-lite';

export type HybridRunStatus =
  | 'idle'
  | 'analyzing'
  | 'active'
  | 'rate_limited'
  | 'unconfigured'
  | 'error';

export interface HybridCandidateClaim {
  status: RequirementStatus;
  category: FindingCategory;
  title: string;
  detail: string;
  exact_verbatim_quote: string | null;
  decisionKey?: DecisionDimensionKey;
  suggestedQuestion?: string;
  priority?: 'P1' | 'P2' | 'P3';
}

export interface ConfirmedRequirementItem {
  category: FindingCategory;
  title: string;
  quote: string;
}

export interface BriefReadyWebhookPackage {
  tool: 'BriefReady';
  version: string;
  timestamp: string;
  sourceChannel: string;
  domainPack: DomainPackKey;
  readinessPct: number;
  decisionsSettled: string;
  tbcFieldsRemaining: number;
  baselineLocked: boolean;
  baselineLockedAt: string | null;
  summaryText: string;
  text: string;
  confirmedRequirements: ConfirmedRequirementItem[];
  tbcRisks: {
    contradictions: Array<{ title: string; detail: string }>;
    missingDecisions: Array<{ topic: string; reason: string }>;
    unclearWording: Array<{ phrase: string; note: string }>;
    unsettledFields: string[];
  };
  openQuestions: Array<{ topic: string; question: string }>;
  brief: DraftBrief;
  checklist: ChecklistItem[];
  questions: ClientQuestion[];
}

export interface WebhookPushRequest {
  targetUrl: string;
  payload: BriefReadyWebhookPackage;
  authToken?: string;
  linearTeamId?: string;
  isTest?: boolean;
}

export interface WebhookPushResponse {
  ok: true;
  provider: WebhookProvider;
  upstreamStatus: number;
  deliveredAtIso: string;
}

export interface HybridRelayRequest {
  text: string;
  domain: DomainPackKey;
  model?: HybridRelayModel;
}

export interface HybridRelayResponse {
  ok: true;
  claims: HybridCandidateClaim[];
  modelUsed: string;
  latencyMs: number;
}
