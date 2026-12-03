import type { RateLimitBucket } from '@/types/ai-consultant';

export interface RateLimiterOptions {
  limit?: number;
  windowMs?: number;
  now?: () => number;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface SlidingWindowRateLimiter {
  check: (ipKey: string) => RateLimitDecision;
  reset: () => void;
}

const DEFAULT_LIMIT = 5;
const DEFAULT_WINDOW_MS = 60_000;
const PRUNE_THRESHOLD = 500;

/**
 * Extracts a normalized client IP key from Next.js request headers.
 */
export function extractClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const firstHop = forwarded.split(',')[0]?.trim();
    if (firstHop) return firstHop;
  }

  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  return 'anonymous';
}

/**
 * Creates an in-memory sliding-window rate limiter (5 requests / 60s default per FR-015).
 */
export function createRateLimiter(
  options: RateLimiterOptions = {}
): SlidingWindowRateLimiter {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const getNow = options.now ?? (() => Date.now());
  const buckets = new Map<string, RateLimitBucket>();

  function pruneStaleBuckets(cutoff: number) {
    if (buckets.size < PRUNE_THRESHOLD) return;
    for (const [key, bucket] of buckets.entries()) {
      const fresh = bucket.timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        bucket.timestamps = fresh;
      }
    }
  }

  function check(rawIpKey: string): RateLimitDecision {
    const ipKey = rawIpKey.trim() || 'anonymous';
    const currentMs = getNow();
    const cutoff = currentMs - windowMs;

    pruneStaleBuckets(cutoff);

    const existing = buckets.get(ipKey);
    const recentTimestamps = existing
      ? existing.timestamps.filter((ts) => ts > cutoff)
      : [];

    if (recentTimestamps.length >= limit) {
      const oldestInWindow = recentTimestamps[0] ?? currentMs;
      const retryAfterMs = Math.max(1, oldestInWindow + windowMs - currentMs);
      const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));

      buckets.set(ipKey, {
        ipKey,
        timestamps: recentTimestamps,
        limit,
        windowMs,
      });

      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    recentTimestamps.push(currentMs);
    buckets.set(ipKey, {
      ipKey,
      timestamps: recentTimestamps,
      limit,
      windowMs,
    });

    return {
      allowed: true,
      remaining: Math.max(0, limit - recentTimestamps.length),
      retryAfterSeconds: 0,
    };
  }

  function reset() {
    buckets.clear();
  }

  return { check, reset };
}

export const analyzeRateLimiter = createRateLimiter({
  limit: DEFAULT_LIMIT,
  windowMs: DEFAULT_WINDOW_MS,
});
