import type {
  ClientSubmission,
  DecisionCardQuestion,
  DomainPackKey,
} from '../engine/types';

export type SharedCardStatus = 'pending' | 'signed' | 'revoked';

export interface CreateShareCardRequest {
  briefTitle: string;
  domain: DomainPackKey;
  exclusions: string[];
  questions: DecisionCardQuestion[];
  ttlDays?: number;
}

export interface SharedCardPublicRecord {
  token: string;
  briefTitle: string;
  domain: DomainPackKey;
  exclusions: string[];
  questions: DecisionCardQuestion[];
  status: SharedCardStatus;
  createdAtIso: string;
  expiresAtIso: string;
  submission?: ClientSubmission;
}

export interface SharedCardStoredRecord extends SharedCardPublicRecord {
  manageSecretHash: string;
}

export interface CreateShareCardResponse {
  token: string;
  manageSecret: string;
  sharePath: string;
  createdAtIso: string;
  expiresAtIso: string;
  questionCount: number;
  exclusionCount: number;
}

export interface SubmitShareCardRequest {
  respondentName: string;
  answers: ClientSubmission['answers'];
}

export interface SubmitShareCardResponse {
  ok: true;
  status: 'signed';
  submission: ClientSubmission;
  expiresAtIso: string;
}

export interface BuilderShareCardRef {
  token: string;
  manageSecret: string;
  sharePath: string;
  requestSignature: string;
  briefTitle: string;
  createdAtIso: string;
  expiresAtIso: string;
  status: 'pending' | 'signed' | 'revoked' | 'applied';
  signedBy?: string;
  signedAtIso?: string;
  submission?: ClientSubmission;
}

export interface ShareCheckFeedback {
  tone: 'pending' | 'synced' | 'mismatch' | 'revoked' | 'error';
  message: string;
  checkedAtIso: string;
}
