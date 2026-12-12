import { handleCreateCardRequest } from '../_lib/cardHandler';
import { resolveConfiguredCardStore } from '../_lib/cardStore';

export async function POST(request: Request): Promise<Response> {
  return handleCreateCardRequest(request, resolveConfiguredCardStore);
}
