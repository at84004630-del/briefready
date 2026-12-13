import { handleAnalyzeHybridRequest } from './_lib/hybridRelay.js';

export async function POST(request: Request): Promise<Response> {
  return handleAnalyzeHybridRequest(request);
}
