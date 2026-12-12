import {
  extractTokenFromUrl,
  handleGetCardRequest,
  handleRevokeCardRequest,
  handleSubmitCardRequest,
} from '../_lib/cardHandler';
import { resolveConfiguredCardStore } from '../_lib/cardStore';

export async function GET(request: Request): Promise<Response> {
  const token = extractTokenFromUrl(request.url);
  return handleGetCardRequest(token, resolveConfiguredCardStore);
}

export async function POST(request: Request): Promise<Response> {
  const token = extractTokenFromUrl(request.url);
  return handleSubmitCardRequest(request, token, resolveConfiguredCardStore);
}

export async function DELETE(request: Request): Promise<Response> {
  const token = extractTokenFromUrl(request.url);
  return handleRevokeCardRequest(request, token, resolveConfiguredCardStore);
}
