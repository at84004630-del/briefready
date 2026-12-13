import { jsonResponse } from './httpUtils.js';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAtMs: number;
}

export interface RateLimiter {
  check(key: string, nowMs?: number): RateLimitResult;
}

const MAX_TRACKED_KEYS = 1000;

/** Creates a lightweight stateless-compatible per-isolate sliding-window rate limiter. */
export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
}): RateLimiter {
  const { limit, windowMs } = options;
  const buckets = new Map<string, number[]>();

  return {
    check(key: string, nowMs = Date.now()): RateLimitResult {
      const cutoff = nowMs - windowMs;
      const existing = buckets.get(key) ?? [];
      const active = existing.filter((ts) => ts > cutoff);

      if (active.length >= limit) {
        const oldest = active[0] ?? nowMs;
        const resetAtMs = oldest + windowMs;
        const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));
        buckets.set(key, active);
        return {
          allowed: false,
          limit,
          remaining: 0,
          retryAfterSeconds,
          resetAtMs,
        };
      }

      active.push(nowMs);
      if (buckets.size >= MAX_TRACKED_KEYS && !buckets.has(key)) {
        const firstKey = buckets.keys().next().value;
        if (firstKey !== undefined) buckets.delete(firstKey);
      }
      buckets.set(key, active);

      const oldest = active[0] ?? nowMs;
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - active.length),
        retryAfterSeconds: 0,
        resetAtMs: oldest + windowMs,
      };
    },
  };
}

/** Formats a standard HTTP 429 JSON error with Retry-After and quota headers. */
export function rateLimitResponse(result: RateLimitResult, contextLabel: string): Response {
  return jsonResponse(
    {
      error: `${contextLabel} rate limit exceeded. Try again in ${result.retryAfterSeconds}s.`,
      retryAfterSeconds: result.retryAfterSeconds,
    },
    429,
    {
      'Retry-After': String(result.retryAfterSeconds),
      'X-RateLimit-Limit': String(result.limit),
      'X-RateLimit-Remaining': '0',
    }
  );
}
