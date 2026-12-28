import { createRateLimiter, extractClientIp } from '@/lib/ai/rateLimit';

export { extractClientIp };

export const wemapTileRateLimiter = createRateLimiter({
  limit: 360,
  windowMs: 60_000,
});

export const wemapApiRateLimiter = createRateLimiter({
  limit: 40,
  windowMs: 60_000,
});

const FORWARDED_HOST_REGEX = /^[a-z0-9.-]+(:\d{1,5})?$/i;
const WEMAP_V2_URL_REGEX =
  /^https?:\/\/apis\.wemap\.asia\/v2(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i;
const KEY_QUERY_PARAM_REGEX = /([?&])key=[^&\s"'<>]+/gi;

function parseOriginHeader(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

function parseAllowedOriginsEnv(allowedOriginsEnv?: string): string[] {
  if (!allowedOriginsEnv) return [];
  const origins: string[] = [];
  for (const part of allowedOriginsEnv.split(',')) {
    const parsed = parseOriginHeader(part);
    if (parsed) origins.push(parsed);
  }
  return origins;
}

export interface ResolvePublicOriginOptions {
  allowedOriginsEnv?: string;
  trustForwardedHeaders?: boolean;
}

/**
 * Resolves the public origin for rewriting style/TileJSON URLs so WebWorkers
 * spawned from blob: URLs receive absolute same-origin proxy URLs.
 *
 * Only accepts `x-forwarded-proto` / `x-forwarded-host` when running behind a
 * trusted proxy (Vercel by default, or explicit `trustForwardedHeaders`), when
 * matching the request URL origin, or when explicitly listed in `WEMAP_ALLOWED_ORIGINS`.
 */
export function resolvePublicOrigin(
  req: Request,
  options?: ResolvePublicOriginOptions,
): string {
  const requestUrl = new URL(req.url);
  const requestOrigin = requestUrl.origin;
  const rawHeaderHost = req.headers.get('host')?.trim();
  const hostOrigin =
    rawHeaderHost &&
    FORWARDED_HOST_REGEX.test(rawHeaderHost) &&
    (requestUrl.protocol === 'http:' || requestUrl.protocol === 'https:')
      ? parseOriginHeader(`${requestUrl.protocol}//${rawHeaderHost}`)
      : null;
  const fallbackOrigin = hostOrigin ?? requestOrigin;

  const rawProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const rawHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();

  if (
    (rawProto === 'http' || rawProto === 'https') &&
    rawHost &&
    FORWARDED_HOST_REGEX.test(rawHost)
  ) {
    const candidateOrigin = parseOriginHeader(`${rawProto}://${rawHost}`);
    if (candidateOrigin) {
      const trustForwarded =
        options?.trustForwardedHeaders ?? process.env.VERCEL === '1';
      const allowedOrigins = new Set(
        parseAllowedOriginsEnv(options?.allowedOriginsEnv),
      );
      if (
        trustForwarded ||
        candidateOrigin === fallbackOrigin ||
        candidateOrigin === requestOrigin ||
        allowedOrigins.has(candidateOrigin)
      ) {
        return candidateOrigin;
      }
    }
  }

  return fallbackOrigin;
}

export interface SameOriginCheckResult {
  ok: boolean;
  reason?: string;
}

/**
 * Enforces Same-Origin access control using Sec-Fetch-Site with Origin/Referer fallback.
 */
export function verifySameOriginRequest(
  req: Request,
  expectedOrigin: string,
  allowedOriginsEnv?: string,
): SameOriginCheckResult {
  const normalizedExpected = parseOriginHeader(expectedOrigin) ?? expectedOrigin;
  const allowedOrigins = new Set<string>([
    normalizedExpected,
    ...parseAllowedOriginsEnv(allowedOriginsEnv),
  ]);

  const rawSecFetchSite = req.headers.get('sec-fetch-site')?.trim().toLowerCase();
  const rawOriginHeader = req.headers.get('origin');
  const parsedOrigin = parseOriginHeader(rawOriginHeader);

  if (rawSecFetchSite) {
    if (rawSecFetchSite === 'same-origin') {
      if (rawOriginHeader && rawOriginHeader.trim().toLowerCase() !== 'null') {
        if (!parsedOrigin || !allowedOrigins.has(parsedOrigin)) {
          return {
            ok: false,
            reason: 'Origin header does not match allowed origins.',
          };
        }
      }
      return { ok: true };
    }

    return {
      ok: false,
      reason: `Blocked request with Sec-Fetch-Site: ${rawSecFetchSite}.`,
    };
  }

  if (rawOriginHeader && rawOriginHeader.trim().toLowerCase() !== 'null') {
    if (parsedOrigin && allowedOrigins.has(parsedOrigin)) {
      return { ok: true };
    }
    return {
      ok: false,
      reason: 'Origin header is not in the allowed origins list.',
    };
  }

  const parsedRefererOrigin = parseOriginHeader(req.headers.get('referer'));
  if (parsedRefererOrigin && allowedOrigins.has(parsedRefererOrigin)) {
    return { ok: true };
  }

  return {
    ok: false,
    reason: 'Missing valid same-origin Sec-Fetch-Site, Origin, or Referer header.',
  };
}

/**
 * Checks whether a serialized payload contains the secret in raw or URL-encoded form.
 */
export function containsSecret(serialized: string, secret: string): boolean {
  if (!secret) return false;
  if (serialized.includes(secret)) return true;
  const encoded = encodeURIComponent(secret);
  return Boolean(encoded && encoded !== secret && serialized.includes(encoded));
}

/**
 * Strips raw secret, URL-encoded secret, and any `key=` query parameter values.
 */
export function redactSecrets(input: string, secret: string): string {
  let result = input;
  if (secret) {
    result = result.split(secret).join('[REDACTED]');
    const encoded = encodeURIComponent(secret);
    if (encoded && encoded !== secret) {
      result = result.split(encoded).join('[REDACTED]');
    }
  }
  result = result.replace(KEY_QUERY_PARAM_REGEX, '$1key=[REDACTED]');
  return result;
}

function stripKeyParamsFromQueryString(queryPart: string): string {
  if (!queryPart || queryPart === '?') return '';
  const body = queryPart.startsWith('?') ? queryPart.slice(1) : queryPart;
  const kept = body
    .split('&')
    .filter((pair) => {
      if (!pair) return false;
      const eqIdx = pair.indexOf('=');
      const rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
      return rawKey.toLowerCase() !== 'key';
    });
  return kept.length > 0 ? `?${kept.join('&')}` : '';
}

/**
 * Rewrites upstream WeMap v2 URLs to `${publicOrigin}/api/wemap/...` WITHOUT passing
 * the path through `new URL()`, preserving MapLibre template tokens such as
 * `{z}`, `{x}`, `{y}`, `{fontstack}`, and `{range}` verbatim.
 */
export function rewriteWeMapUrlString(
  value: string,
  publicOrigin: string,
  secret: string,
): string {
  const match = value.match(WEMAP_V2_URL_REGEX);
  if (!match) {
    return redactSecrets(value, secret);
  }

  const pathPart = match[1] ?? '';
  const queryPart = stripKeyParamsFromQueryString(match[2] ?? '');
  const hashPart = match[3] ?? '';
  const rewritten = `${publicOrigin}/api/wemap${pathPart}${queryPart}${hashPart}`;
  return redactSecrets(rewritten, secret);
}

/**
 * Recursively rewrites WeMap v2 URLs and redacts secrets across all string values
 * inside a parsed JSON payload (e.g. style.json or TileJSON).
 */
export function rewriteWeMapJsonPayload(
  data: unknown,
  publicOrigin: string,
  secret: string,
): unknown {
  if (typeof data === 'string') {
    return rewriteWeMapUrlString(data, publicOrigin, secret);
  }
  if (Array.isArray(data)) {
    return data.map((item) =>
      rewriteWeMapJsonPayload(item, publicOrigin, secret),
    );
  }
  if (data !== null && typeof data === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      out[key] = rewriteWeMapJsonPayload(value, publicOrigin, secret);
    }
    return out;
  }
  return data;
}

/**
 * Recursively redacts secrets from all string values inside a JSON payload
 * without rewriting URLs.
 */
export function redactJsonSecrets(data: unknown, secret: string): unknown {
  if (typeof data === 'string') {
    return redactSecrets(data, secret);
  }
  if (Array.isArray(data)) {
    return data.map((item) => redactJsonSecrets(item, secret));
  }
  if (data !== null && typeof data === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      out[key] = redactJsonSecrets(value, secret);
    }
    return out;
  }
  return data;
}
