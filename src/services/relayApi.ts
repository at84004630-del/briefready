import type { WebhookPushRequest, WebhookPushResponse } from '../shared/relayTypes';

export class RelayApiError extends Error {
  status: number;
  upstreamStatus?: number;

  constructor(status: number, message: string, upstreamStatus?: number) {
    super(message);
    this.name = 'RelayApiError';
    this.status = status;
    this.upstreamStatus = upstreamStatus;
  }
}

/** Sends a structured BriefReady payload through /api/webhook-push to avoid browser CORS blocks. */
export async function pushWebhookViaRelay(
  requestBody: WebhookPushRequest,
  fetchImpl: typeof fetch = fetch
): Promise<WebhookPushResponse> {
  const res = await fetchImpl('/api/webhook-push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
  });

  if (!res.ok) {
    try {
      const errData = (await res.json()) as { error?: string; upstreamStatus?: number };
      throw new RelayApiError(
        res.status,
        errData.error || `Webhook relay failed (HTTP ${res.status})`,
        errData.upstreamStatus
      );
    } catch (err) {
      if (err instanceof RelayApiError) throw err;
      throw new RelayApiError(res.status, `Webhook relay failed (HTTP ${res.status})`);
    }
  }

  return (await res.json()) as WebhookPushResponse;
}
