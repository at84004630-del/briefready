import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  ClientAnswerEntry,
  ClientSubmission,
  DecisionCardOption,
  DecisionCardQuestion,
  DecisionDimensionKey,
  DomainPackKey,
} from '../../src/engine/types';
import type {
  SharedCardPublicRecord,
  SharedCardStoredRecord,
} from '../../src/shared/cardShareTypes';

const VALID_DOMAINS = new Set<DomainPackKey>(['website', 'saas', 'ecommerce', 'internal_tool']);
const VALID_DECISIONS = new Set<DecisionDimensionKey>([
  'scope_pages',
  'functionality',
  'audience_goal',
  'content_ownership',
  'design_direction',
  'timeline_dates',
  'budget_commercial',
  'tech_hosting',
  'maintenance_revisions',
]);

export function isValidCardToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{20,64}$/.test(token);
}

export function generateUrlSafeSecret(bytes = 24): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function verifySecret(secret: string, expectedHash: string): boolean {
  if (!secret || !expectedHash) return false;
  const actualBuf = Buffer.from(hashSecret(secret), 'utf8');
  const expectedBuf = Buffer.from(expectedHash, 'utf8');
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Strips incidental emails, phone numbers, or API tokens before storing anything under a share URL.
 */
export function scrubSharedText(input: string, maxLen = 220): string {
  return input
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, (match) =>
      /^\d{4}-\d{2}-\d{2}$/.test(match) ? match : '[phone]'
    )
    .replace(/\b(?:sk|pk|xoxb|xoxp)-[A-Za-z0-9_-]{10,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeOption(raw: unknown): DecisionCardOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const label = scrubSharedText(String(obj.label ?? ''), 100);
  const value = scrubSharedText(String(obj.value ?? ''), 200);
  if (!label || !value) return null;
  const hint = typeof obj.hint === 'string' && obj.hint.trim()
    ? scrubSharedText(obj.hint, 120)
    : undefined;
  return { label, value, hint };
}

function sanitizeQuestion(raw: unknown): DecisionCardQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const decisionKey = obj.decisionKey as DecisionDimensionKey;
  if (!VALID_DECISIONS.has(decisionKey)) return null;

  const id = scrubSharedText(String(obj.id ?? ''), 64);
  const topic = scrubSharedText(String(obj.topic ?? ''), 90);
  const prompt = scrubSharedText(String(obj.prompt ?? ''), 220);
  const scopeDisclaimer = scrubSharedText(String(obj.scopeDisclaimer ?? ''), 220);
  if (!id || !topic || !prompt) return null;

  const inputType: DecisionCardQuestion['inputType'] =
    obj.inputType === 'date' || obj.inputType === 'text' ? obj.inputType : 'chips';

  const rawOptions = Array.isArray(obj.options) ? obj.options : [];
  const options = rawOptions
    .slice(0, 6)
    .map(sanitizeOption)
    .filter((o): o is DecisionCardOption => o !== null);
  if (options.length === 0) return null;

  const briefFieldKey =
    typeof obj.briefFieldKey === 'string' && obj.briefFieldKey.trim()
      ? (obj.briefFieldKey.trim() as DecisionCardQuestion['briefFieldKey'])
      : undefined;

  const triggeredByQuote =
    typeof obj.triggeredByQuote === 'string' && obj.triggeredByQuote.trim()
      ? scrubSharedText(obj.triggeredByQuote, 80)
      : undefined;

  return {
    id,
    decisionKey,
    briefFieldKey,
    topic,
    prompt,
    triggeredByQuote,
    inputType,
    options,
    scopeDisclaimer: scopeDisclaimer || 'Confirmed choices become part of Locked Baseline v1.',
  };
}

export type CreateValidationResult =
  | {
      ok: true;
      record: SharedCardStoredRecord;
      manageSecret: string;
      ttlDays: number;
    }
  | { ok: false; status: number; error: string };

export function buildStoredCardFromPayload(rawBody: unknown): CreateValidationResult {
  if (!rawBody || typeof rawBody !== 'object') {
    return { ok: false, status: 400, error: 'Invalid request payload.' };
  }

  const body = rawBody as Record<string, unknown>;
  const briefTitle = scrubSharedText(String(body.briefTitle ?? ''), 140) || 'Project Scope Sign-Off';
  const domain = VALID_DOMAINS.has(body.domain as DomainPackKey)
    ? (body.domain as DomainPackKey)
    : 'website';

  const rawExclusions = Array.isArray(body.exclusions) ? body.exclusions : [];
  const exclusions = Array.from(
    new Set(
      rawExclusions
        .slice(0, 30)
        .map((e) => scrubSharedText(String(e ?? ''), 160))
        .filter(Boolean)
    )
  );

  const rawQuestions = Array.isArray(body.questions) ? body.questions : [];
  if (rawQuestions.length > 9) {
    return { ok: false, status: 400, error: 'Too many decision questions (max 9).' };
  }
  const questions = rawQuestions
    .map(sanitizeQuestion)
    .filter((q): q is DecisionCardQuestion => q !== null);

  if (rawQuestions.length > 0 && questions.length === 0) {
    return { ok: false, status: 400, error: 'No valid decision questions were supplied.' };
  }

  const parsedTtl = typeof body.ttlDays === 'number' && Number.isFinite(body.ttlDays)
    ? Math.round(body.ttlDays)
    : 7;
  const ttlDays = Math.min(14, Math.max(1, parsedTtl));

  const token = generateUrlSafeSecret(24);
  const manageSecret = generateUrlSafeSecret(24);
  const now = Date.now();
  const createdAtIso = new Date(now).toISOString();
  const expiresAtIso = new Date(now + ttlDays * 86_400_000).toISOString();

  return {
    ok: true,
    manageSecret,
    ttlDays,
    record: {
      token,
      briefTitle,
      domain,
      exclusions,
      questions,
      status: 'pending',
      createdAtIso,
      expiresAtIso,
      manageSecretHash: hashSecret(manageSecret),
    },
  };
}

export type SubmitValidationResult =
  | { ok: true; updatedRecord: SharedCardStoredRecord; submission: ClientSubmission }
  | { ok: false; status: number; error: string; submission?: ClientSubmission };

export function applySubmissionToStoredCard(
  record: SharedCardStoredRecord,
  rawBody: unknown
): SubmitValidationResult {
  if (Date.now() > Date.parse(record.expiresAtIso)) {
    return { ok: false, status: 410, error: 'This client link has expired.' };
  }
  if (record.status === 'revoked') {
    return { ok: false, status: 410, error: 'This client link was revoked by the project lead.' };
  }
  if (record.status === 'signed') {
    return {
      ok: false,
      status: 409,
      error: 'Scope has already been signed off and locked.',
      submission: record.submission,
    };
  }

  if (!rawBody || typeof rawBody !== 'object') {
    return { ok: false, status: 400, error: 'Invalid submission payload.' };
  }

  const body = rawBody as Record<string, unknown>;
  const respondentName = scrubSharedText(String(body.respondentName ?? ''), 100);
  if (!respondentName) {
    return { ok: false, status: 400, error: 'Please enter your full name to sign off.' };
  }

  const questionById = new Map(record.questions.map((q) => [q.id, q]));
  const rawAnswers = Array.isArray(body.answers) ? body.answers : [];
  const seenIds = new Set<string>();
  const normalizedAnswers: ClientAnswerEntry[] = [];

  for (const rawAns of rawAnswers.slice(0, 9)) {
    if (!rawAns || typeof rawAns !== 'object') continue;
    const ansObj = rawAns as Record<string, unknown>;
    const qId = String(ansObj.questionId ?? '').trim();
    const question = questionById.get(qId);
    if (!question || seenIds.has(qId)) continue;

    const selectedRaw = scrubSharedText(String(ansObj.selectedValue ?? ''), 200);
    if (!selectedRaw) continue;

    const isAllowedOption = question.options.some((o) => o.value === selectedRaw);
    const isAllowedDate =
      question.inputType === 'date' &&
      /^Target launch date:\s*\d{4}-\d{2}-\d{2}$/.test(selectedRaw);

    if (!isAllowedOption && !isAllowedDate) {
      return {
        ok: false,
        status: 400,
        error: `Selected value for "${question.topic}" is not an approved option.`,
      };
    }

    const note =
      typeof ansObj.note === 'string' && ansObj.note.trim()
        ? scrubSharedText(ansObj.note, 280)
        : undefined;

    seenIds.add(qId);
    normalizedAnswers.push({
      questionId: question.id,
      decisionKey: question.decisionKey,
      briefFieldKey: question.briefFieldKey,
      topic: question.topic,
      selectedValue: selectedRaw,
      note,
    });
  }

  if (record.questions.length > 0 && normalizedAnswers.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Please select at least 1 decision before signing off.',
    };
  }

  const submission: ClientSubmission = {
    respondentName,
    submittedAt: new Date().toISOString(),
    answers: normalizedAnswers,
  };

  return {
    ok: true,
    submission,
    updatedRecord: {
      ...record,
      status: 'signed',
      submission,
    },
  };
}

export function toPublicCardRecord(record: SharedCardStoredRecord): SharedCardPublicRecord {
  const { manageSecretHash: _secret, ...pub } = record;
  return pub;
}

export function remainingTtlDays(expiresAtIso: string): number {
  const msLeft = Date.parse(expiresAtIso) - Date.now();
  return Math.min(730, Math.max(1, Math.ceil(msLeft / 86_400_000)));
}
