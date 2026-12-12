import { handleCreateCardRequest } from '../_lib/cardHandler.js';
import { resolveConfiguredCardStore } from '../_lib/cardStore.js';

export async function POST(request: Request): Promise<Response> {
  return handleCreateCardRequest(request, resolveConfiguredCardStore);
}
