import { handleWebhookPushRequest } from './_lib/webhookRelay.js';

export async function POST(request: Request): Promise<Response> {
  return handleWebhookPushRequest(request);
}
