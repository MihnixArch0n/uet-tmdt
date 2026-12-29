import { isIP } from 'node:net';
import type { RateLimitBucket } from '@/types/ai-consultant';

export interface ExtractClientIpOptions {
  trustVercel?: boolean;
  trustCloudflare?: boolean;
  trustProxyHeaders?: boolean;
}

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

function stripIpv4MappedPrefix(ipv6: string): string {
  const mappedMatch = ipv6.match(/^::ffff:(.+)$/i);
  if (mappedMatch && isIP(mappedMatch[1]) === 4) {
    return mappedMatch[1];
  }
  return ipv6.toLowerCase();
}

function normalizeIpCandidate(raw: string | null): string | null {
  if (!raw) return null;
  const firstHop = raw.split(',')[0]?.trim();
  if (!firstHop || firstHop.length > MAX_IP_KEY_LENGTH) return null;

  const directVersion = isIP(firstHop);
  if (directVersion === 4) {
    return firstHop;
  }
  if (directVersion === 6) {
    return stripIpv4MappedPrefix(firstHop);
  }

  // Bracketed IPv6 with optional :port (e.g. "[::1]:54321" or "[::ffff:203.0.113.1]:8443")
  if (firstHop.startsWith('[')) {
    const closeIdx = firstHop.indexOf(']');
    if (closeIdx <= 1) return null;
    const tail = firstHop.slice(closeIdx + 1);
    if (tail !== '' && !/^:\d+$/.test(tail)) return null;
    const inside = firstHop.slice(1, closeIdx);
    if (isIP(inside) === 6) {
      return stripIpv4MappedPrefix(inside);
    }
    return null;
  }

  // IPv4 with optional :port (e.g. "203.0.113.1:54321")
  const ipv4PortMatch = firstHop.match(/^([^:]+):(\d+)$/);
  if (ipv4PortMatch && isIP(ipv4PortMatch[1]) === 4) {
    return ipv4PortMatch[1];
  }

  return null;
}

/**
 * Extracts a validated client IP key from proxy headers gated by explicit trust options.
 */
export function extractClientIp(
  req: Request,
  options?: ExtractClientIpOptions
): string {
  const isVercel = process.env.VERCEL === '1';
  const trustVercel = options?.trustVercel ?? isVercel;
  const trustCloudflare =
    options?.trustCloudflare ?? process.env.TRUST_CLOUDFLARE_PROXY === '1';
  const trustProxyHeaders =
    options?.trustProxyHeaders ??
    (process.env.TRUST_PROXY_HEADERS === '1' || isVercel);

  if (trustVercel) {
    const vercelIp = normalizeIpCandidate(req.headers.get('x-vercel-forwarded-for'));
    if (vercelIp) return vercelIp;
  }

  if (trustCloudflare) {
    const cfIp = normalizeIpCandidate(req.headers.get('cf-connecting-ip'));
    if (cfIp) return cfIp;
  }

  if (trustProxyHeaders) {
    for (const headerName of ['x-real-ip', 'x-forwarded-for'] as const) {
      const normalized = normalizeIpCandidate(req.headers.get(headerName));
      if (normalized) return normalized;
    }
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
    // Hard cap on active buckets: only evict when inserting a brand-new key
    if (!existing && buckets.size >= MAX_BUCKETS) {
      while (buckets.size >= MAX_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
    }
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
