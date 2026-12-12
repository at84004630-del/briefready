import type { CreateShareCardResponse, SubmitShareCardResponse } from '../../src/shared/cardShareTypes';
import {
  applySubmissionToStoredCard,
  buildStoredCardFromPayload,
  isValidCardToken,
  remainingTtlDays,
  toPublicCardRecord,
  verifySecret,
} from './cardLogic.js';
import {
  type CardStoreAdapter,
  CardStoreNotConfiguredError,
  CardStorePreconditionError,
} from './cardStore.js';

const MAX_BODY_BYTES = 32_768;

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readJsonBody(request: Request): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  const rawText = await request.text();
  if (rawText.length > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Request payload exceeds 32 KB limit.' };
  }
  if (!rawText.trim()) {
    return { ok: false, status: 400, error: 'Empty request body.' };
  }
  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, status: 400, error: 'Malformed JSON body.' };
  }
}

export async function handleCreateCardRequest(
  request: Request,
  resolveStore: () => CardStoreAdapter
): Promise<Response> {
  try {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.ok) {
      return jsonResponse({ error: parsedBody.error }, parsedBody.status);
    }

    const validated = buildStoredCardFromPayload(parsedBody.data);
    if (!validated.ok) {
      return jsonResponse({ error: validated.error }, validated.status);
    }

    const store = resolveStore();
    await store.create(validated.record, validated.ttlDays);

    const response: CreateShareCardResponse = {
      token: validated.record.token,
      manageSecret: validated.manageSecret,
      sharePath: `/card/${validated.record.token}`,
      createdAtIso: validated.record.createdAtIso,
      expiresAtIso: validated.record.expiresAtIso,
      questionCount: validated.record.questions.length,
      exclusionCount: validated.record.exclusions.length,
    };

    return jsonResponse(response, 201);
  } catch (err) {
    if (err instanceof CardStoreNotConfiguredError) {
      return jsonResponse(
        { error: 'Hosted share storage is not configured in this environment. Use Live Session mode.' },
        503
      );
    }
    console.error('[cards:create] failed:', err);
    return jsonResponse({ error: 'Unable to create hosted Client Card link right now.' }, 500);
  }
}

export function extractTokenFromUrl(requestUrl: string): string {
  const { pathname } = new URL(requestUrl);
  const match = pathname.match(/\/api\/cards\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : '';
}

export async function handleGetCardRequest(
  token: string,
  resolveStore: () => CardStoreAdapter
): Promise<Response> {
  if (!isValidCardToken(token)) {
    return jsonResponse({ error: 'Invalid Client Card link.' }, 400);
  }

  try {
    const store = resolveStore();
    const snapshot = await store.get(token);
    if (!snapshot) {
      return jsonResponse({ error: 'Client Card link not found or expired.' }, 404);
    }

    const { record } = snapshot;
    if (Date.now() > Date.parse(record.expiresAtIso)) {
      return jsonResponse({ error: 'This Client Card link has expired.' }, 410);
    }
    if (record.status === 'revoked') {
      return jsonResponse({ error: 'This Client Card link was revoked by the project lead.' }, 410);
    }

    return jsonResponse(toPublicCardRecord(record), 200);
  } catch (err) {
    if (err instanceof CardStoreNotConfiguredError) {
      return jsonResponse({ error: 'Hosted share storage is not configured.' }, 503);
    }
    console.error('[cards:get] failed:', err);
    return jsonResponse({ error: 'Unable to load Client Card.' }, 500);
  }
}

export async function handleSubmitCardRequest(
  request: Request,
  token: string,
  resolveStore: () => CardStoreAdapter
): Promise<Response> {
  if (!isValidCardToken(token)) {
    return jsonResponse({ error: 'Invalid Client Card link.' }, 400);
  }

  try {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.ok) {
      return jsonResponse({ error: parsedBody.error }, parsedBody.status);
    }

    const store = resolveStore();
    const snapshot = await store.get(token, { forWrite: true });
    if (!snapshot) {
      return jsonResponse({ error: 'Client Card link not found or expired.' }, 404);
    }

    const applied = applySubmissionToStoredCard(snapshot.record, parsedBody.data);
    if (!applied.ok) {
      return jsonResponse(
        { error: applied.error, submission: applied.submission },
        applied.status
      );
    }

    await store.save(
      applied.updatedRecord,
      remainingTtlDays(applied.updatedRecord.expiresAtIso),
      snapshot.etag
    );

    const payload: SubmitShareCardResponse = {
      ok: true,
      status: 'signed',
      submission: applied.submission,
      expiresAtIso: applied.updatedRecord.expiresAtIso,
    };
    return jsonResponse(payload, 200);
  } catch (err) {
    if (err instanceof CardStorePreconditionError) {
      return jsonResponse(
        { error: 'This Client Card was already signed off just moments ago.' },
        409
      );
    }
    if (err instanceof CardStoreNotConfiguredError) {
      return jsonResponse({ error: 'Hosted share storage is not configured.' }, 503);
    }
    console.error('[cards:submit] failed:', err);
    return jsonResponse({ error: 'Unable to submit Client Card sign-off.' }, 500);
  }
}

export async function handleRevokeCardRequest(
  request: Request,
  token: string,
  resolveStore: () => CardStoreAdapter
): Promise<Response> {
  if (!isValidCardToken(token)) {
    return jsonResponse({ error: 'Invalid Client Card link.' }, 400);
  }

  const authHeader = request.headers.get('authorization') ?? '';
  const bearerMatch = authHeader.match(/^Bearer\s+(\S+)$/i);
  const manageSecret = bearerMatch ? bearerMatch[1].trim() : '';
  if (!manageSecret) {
    return jsonResponse({ error: 'Authorization secret required to revoke link.' }, 401);
  }

  try {
    const store = resolveStore();
    const snapshot = await store.get(token, { forWrite: true });
    if (!snapshot) {
      return jsonResponse({ error: 'Client Card link not found or already expired.' }, 404);
    }

    if (!verifySecret(manageSecret, snapshot.record.manageSecretHash)) {
      return jsonResponse({ error: 'Invalid link management secret.' }, 403);
    }

    if (snapshot.record.status === 'signed') {
      return jsonResponse({ error: 'Cannot revoke a link that is already signed off.' }, 409);
    }

    await store.save(
      { ...snapshot.record, status: 'revoked' },
      remainingTtlDays(snapshot.record.expiresAtIso),
      snapshot.etag
    );

    return jsonResponse({ ok: true, status: 'revoked' }, 200);
  } catch (err) {
    if (err instanceof CardStorePreconditionError) {
      return jsonResponse({ error: 'Card state changed concurrently; retry.' }, 409);
    }
    if (err instanceof CardStoreNotConfiguredError) {
      return jsonResponse({ error: 'Hosted share storage is not configured.' }, 503);
    }
    console.error('[cards:revoke] failed:', err);
    return jsonResponse({ error: 'Unable to revoke Client Card link.' }, 500);
  }
}
