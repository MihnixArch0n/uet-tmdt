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
  timestamp?: number;
}

export interface SlidingWindowRateLimiter {
  check: (ipKey: string) => RateLimitDecision;
  refund: (ipKey: string, timestamp?: number) => void;
  reset: () => void;
}

const DEFAULT_LIMIT = 5;
const DEFAULT_WINDOW_MS = 60_000;
const PRUNE_THRESHOLD = 500;
const MAX_BUCKETS = 5_000;
const MAX_IP_KEY_LENGTH = 64;

const IPV4_REGEX =
  /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6_REGEX = /^[0-9a-fA-F:]{2,45}$/;

function normalizeIpCandidate(raw: string | null): string | null {
  if (!raw) return null;
  const firstHop = raw.split(',')[0]?.trim();
  if (!firstHop || firstHop.length > MAX_IP_KEY_LENGTH) return null;

  // Strip optional :port on IPv4 addresses (e.g. "203.0.113.1:54321")
  const ipv4WithoutPort = firstHop.includes('.')
    ? firstHop.replace(/:\d+$/, '')
    : firstHop;

  if (IPV4_REGEX.test(ipv4WithoutPort)) {
    return ipv4WithoutPort;
  }

  // Strip brackets around IPv6 (e.g. "[::1]:54321" -> "::1")
  const ipv6Candidate = firstHop.startsWith('[')
    ? firstHop.slice(1, firstHop.indexOf(']') > 0 ? firstHop.indexOf(']') : undefined)
    : firstHop;

  if (ipv6Candidate.includes(':') && IPV6_REGEX.test(ipv6Candidate)) {
    return ipv6Candidate.toLowerCase();
  }

  return null;
}

/**
 * Extracts a validated client IP key from proxy headers, prioritizing edge-verified headers.
 */
export function extractClientIp(req: Request): string {
  const headerCandidates = [
    req.headers.get('x-vercel-forwarded-for'),
    req.headers.get('cf-connecting-ip'),
    req.headers.get('x-real-ip'),
    req.headers.get('x-forwarded-for'),
  ];

  for (const candidate of headerCandidates) {
    const normalized = normalizeIpCandidate(candidate);
    if (normalized) return normalized;
  }

  return 'anonymous';
}

/**
 * Creates an in-memory sliding-window rate limiter (5 requests / 60s default per FR-015).
 */
export function createRateLimiter(
  options: RateLimiterOptions = {}
): SlidingWindowRateLimiter {
  const limit =
    typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit >= 1
      ? Math.floor(options.limit)
      : DEFAULT_LIMIT;
  const windowMs =
    typeof options.windowMs === 'number' &&
    Number.isFinite(options.windowMs) &&
    options.windowMs >= 1
      ? Math.floor(options.windowMs)
      : DEFAULT_WINDOW_MS;
  const getNow = options.now ?? (() => Date.now());
  const buckets = new Map<string, RateLimitBucket>();
  let lastPruneAt = -Infinity;

  function pruneStaleBuckets(currentMs: number, cutoff: number) {
    if (buckets.size >= PRUNE_THRESHOLD && currentMs - lastPruneAt >= windowMs) {
      lastPruneAt = currentMs;
      for (const [key, bucket] of buckets.entries()) {
        const fresh = bucket.timestamps.filter((ts) => ts > cutoff);
        if (fresh.length === 0) {
          buckets.delete(key);
        } else {
          bucket.timestamps = fresh;
        }
      }
    }

    // Hard cap on active buckets to prevent memory exhaustion under spoofed/distributed floods
    while (buckets.size >= MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  function setBucketLru(ipKey: string, timestamps: number[]) {
    buckets.delete(ipKey);
    buckets.set(ipKey, {
      ipKey,
      timestamps,
      limit,
      windowMs,
    });
  }

  function check(rawIpKey: string): RateLimitDecision {
    const ipKey = rawIpKey.trim().slice(0, MAX_IP_KEY_LENGTH) || 'anonymous';
    const currentMs = getNow();
    const cutoff = currentMs - windowMs;

    pruneStaleBuckets(currentMs, cutoff);

    const existing = buckets.get(ipKey);
    const recentTimestamps = existing
      ? existing.timestamps.filter((ts) => ts > cutoff)
      : [];

    if (recentTimestamps.length >= limit) {
      const oldestInWindow = recentTimestamps[0] ?? currentMs;
      const retryAfterMs = Math.max(1, oldestInWindow + windowMs - currentMs);
      const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));

      setBucketLru(ipKey, recentTimestamps);

      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    recentTimestamps.push(currentMs);
    setBucketLru(ipKey, recentTimestamps);

    return {
      allowed: true,
      remaining: Math.max(0, limit - recentTimestamps.length),
      retryAfterSeconds: 0,
      timestamp: currentMs,
    };
  }

  function refund(rawIpKey: string, timestamp?: number) {
    const ipKey = rawIpKey.trim().slice(0, MAX_IP_KEY_LENGTH) || 'anonymous';
    const existing = buckets.get(ipKey);
    if (!existing || existing.timestamps.length === 0) {
      return;
    }

    if (typeof timestamp === 'number') {
      const idx = existing.timestamps.lastIndexOf(timestamp);
      if (idx === -1) return;
      existing.timestamps.splice(idx, 1);
    } else {
      existing.timestamps.pop();
    }

    if (existing.timestamps.length === 0) {
      buckets.delete(ipKey);
    }
  }

  function reset() {
    buckets.clear();
    lastPruneAt = -Infinity;
  }

  return { check, refund, reset };
}

export const analyzeRateLimiter = createRateLimiter({
  limit: DEFAULT_LIMIT,
  windowMs: DEFAULT_WINDOW_MS,
});
