import { handleAuthActionRequest } from '../_lib/authHandler.js';

function extractAuthAction(requestUrl: string): string {
  try {
    const pathname = new URL(requestUrl).pathname.replace(/\/+$/, '');
    const segments = pathname.split('/');
    return segments[segments.length - 1] ?? '';
  } catch {
    return '';
  }
}

export async function GET(request: Request): Promise<Response> {
  return handleAuthActionRequest(request, extractAuthAction(request.url));
}

export async function POST(request: Request): Promise<Response> {
  return handleAuthActionRequest(request, extractAuthAction(request.url));
}

export async function DELETE(request: Request): Promise<Response> {
  return handleAuthActionRequest(request, extractAuthAction(request.url));
}
