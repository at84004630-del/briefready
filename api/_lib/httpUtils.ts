const DEFAULT_MAX_BODY_BYTES = 32_768;

/** Builds a non-cacheable JSON HTTP response with optional extra headers. */
export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

/** Reads and validates a bounded JSON request body. */
export async function readJsonBody(
  request: Request,
  maxBytes = DEFAULT_MAX_BODY_BYTES
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  const rawText = await request.text();
  if (rawText.length > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Request payload exceeds ${Math.round(maxBytes / 1024)} KB limit.`,
    };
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

/** Extracts a best-effort client identifier from proxy headers for rate limiting. */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'anonymous';
}
