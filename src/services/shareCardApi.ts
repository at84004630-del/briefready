import type {
  CreateShareCardRequest,
  CreateShareCardResponse,
  SharedCardPublicRecord,
  SubmitShareCardRequest,
  SubmitShareCardResponse,
} from '../shared/cardShareTypes';
import type { ClientSubmission } from '../engine/types';

export class ShareCardApiError extends Error {
  status: number;
  submission?: ClientSubmission;

  constructor(status: number, message: string, submission?: ClientSubmission) {
    super(message);
    this.name = 'ShareCardApiError';
    this.status = status;
    this.submission = submission;
  }
}

async function parseError(res: Response): Promise<ShareCardApiError> {
  try {
    const data = (await res.json()) as { error?: string; submission?: ClientSubmission };
    return new ShareCardApiError(
      res.status,
      data.error || `Request failed (HTTP ${res.status})`,
      data.submission
    );
  } catch {
    return new ShareCardApiError(res.status, `Request failed (HTTP ${res.status})`);
  }
}

export async function createHostedClientCard(
  payload: CreateShareCardRequest
): Promise<CreateShareCardResponse> {
  const res = await fetch('/api/cards', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as CreateShareCardResponse;
}

export async function fetchHostedClientCard(
  token: string
): Promise<SharedCardPublicRecord> {
  const res = await fetch(`/api/cards/${encodeURIComponent(token)}`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as SharedCardPublicRecord;
}

export async function submitHostedClientCard(
  token: string,
  payload: SubmitShareCardRequest
): Promise<SubmitShareCardResponse> {
  const res = await fetch(`/api/cards/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as SubmitShareCardResponse;
}

export async function revokeHostedClientCard(
  token: string,
  manageSecret: string
): Promise<void> {
  const res = await fetch(`/api/cards/${encodeURIComponent(token)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${manageSecret}` },
  });
  if (!res.ok) throw await parseError(res);
}
