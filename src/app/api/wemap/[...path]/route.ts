import { NextResponse, type NextRequest } from 'next/server';
import type { SlidingWindowRateLimiter } from '@/lib/ai/rateLimit';
import {
  buildUpstreamUrl,
  classifyAndValidateProxyPath,
  getServerWeMapToken,
} from '@/lib/wemap/server/proxyConfig';
import {
  containsSecret,
  extractClientIp,
  redactJsonSecrets,
  resolvePublicOrigin,
  rewriteWeMapJsonPayload,
  verifySameOriginRequest,
  wemapApiRateLimiter,
  wemapTileRateLimiter,
} from '@/lib/wemap/server/proxySecurity';

const DEFAULT_UPSTREAM_TIMEOUT_MS = 10_000;

export interface WeMapProxyDeps {
  fetchImpl?: typeof fetch;
  token?: string;
  tileLimiter?: SlidingWindowRateLimiter;
  apiLimiter?: SlidingWindowRateLimiter;
  allowedOriginsEnv?: string;
  trustForwardedHeaders?: boolean;
  timeoutMs?: number;
}

function jsonError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>,
  extraBody?: Record<string, unknown>,
): Response {
  return NextResponse.json(
    {
      code,
      message,
      ...(extraBody ?? {}),
    },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...(extraHeaders ?? {}),
      },
    },
  );
}

function parseSafeRetryAfter(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const seconds = Number(trimmed);
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 3600) {
    return null;
  }
  return String(seconds);
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function linkAbortSignals(
  requestSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; didTimeout: () => boolean; cleanup: () => void } {
  const controller = new AbortController();
  let timedOut = false;

  const onRequestAbort = () => {
    controller.abort(requestSignal?.reason);
  };

  if (requestSignal) {
    if (requestSignal.aborted) {
      controller.abort(requestSignal.reason);
    } else {
      requestSignal.addEventListener('abort', onRequestAbort, { once: true });
    }
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timeoutId);
      requestSignal?.removeEventListener('abort', onRequestAbort);
    },
  };
}

/**
 * Core GET handler for the hardened WeMap v2 proxy, exported for deterministic unit tests.
 */
export async function handleWeMapProxyGet(
  req: Request,
  path: string[],
  deps?: WeMapProxyDeps,
): Promise<Response> {
  // 0. Parse request URL up front before resolving origin / searchParams
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(req.url);
  } catch {
    return jsonError(400, 'INVALID_PATH', 'Invalid request URL.');
  }

  // 1. Same-Origin protection
  const allowedOriginsEnv =
    deps?.allowedOriginsEnv !== undefined
      ? deps.allowedOriginsEnv
      : process.env.WEMAP_ALLOWED_ORIGINS;
  const publicOrigin = resolvePublicOrigin(req, {
    allowedOriginsEnv,
    trustForwardedHeaders: deps?.trustForwardedHeaders,
  });
  const originCheck = verifySameOriginRequest(
    req,
    publicOrigin,
    allowedOriginsEnv,
  );
  if (!originCheck.ok) {
    return jsonError(
      403,
      'FORBIDDEN_ORIGIN',
      'Cross-origin proxy requests are not allowed.',
      { Vary: 'Origin' },
    );
  }

  // 2. Path & query allowlist validation
  const target = classifyAndValidateProxyPath(path, parsedUrl.searchParams);
  if (!target.ok) {
    return jsonError(target.status, target.code, target.message);
  }

  // 3. Split-tier rate limiting
  const limiter =
    target.tier === 'tile'
      ? (deps?.tileLimiter ?? wemapTileRateLimiter)
      : (deps?.apiLimiter ?? wemapApiRateLimiter);
  const clientIp = extractClientIp(req);
  const rateLimit = limiter.check(clientIp);
  if (!rateLimit.allowed) {
    return jsonError(
      429,
      'RATE_LIMITED',
      'Too many WeMap proxy requests. Please retry shortly.',
      { 'Retry-After': String(rateLimit.retryAfterSeconds) },
      { retryAfterSeconds: rateLimit.retryAfterSeconds },
    );
  }

  // 4. Server-only token availability check
  const token =
    deps?.token !== undefined ? deps.token.trim() : getServerWeMapToken();
  if (!token) {
    return jsonError(
      503,
      'WEMAP_UNCONFIGURED',
      'WeMap server proxy is not configured.',
    );
  }

  // 5. Upstream fetch & body consumption guarded by a single timeout + client abort signal
  const fetchFn = deps?.fetchImpl ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const upstreamUrl = buildUpstreamUrl(target, token);
  const { signal, didTimeout, cleanup } = linkAbortSignals(
    req.signal,
    timeoutMs,
  );

  const mapUpstreamError = (err: unknown): Response => {
    if (didTimeout()) {
      return jsonError(
        504,
        'WEMAP_UPSTREAM_TIMEOUT',
        'Upstream WeMap service timed out.',
      );
    }
    if (isAbortError(err) && req.signal?.aborted) {
      return new Response(null, { status: 499 });
    }
    return jsonError(
      502,
      'WEMAP_UPSTREAM_ERROR',
      'Upstream WeMap service could not be reached.',
    );
  };

  try {
    let upstream: Response;
    try {
      const acceptHeader =
        target.kind === 'tile' || target.kind === 'font'
          ? 'application/x-protobuf, application/octet-stream, */*'
          : target.kind === 'sprite' && target.contentType === 'image/png'
            ? 'image/png, */*'
            : 'application/json';

      upstream = await fetchFn(upstreamUrl, {
        method: 'GET',
        headers: { Accept: acceptHeader },
        redirect: 'error',
        signal,
      });
    } catch (err) {
      return mapUpstreamError(err);
    }

    // 6. Sanitized upstream error mapping (never echoes upstream body or URL)
    if (!upstream.ok) {
      void upstream.body?.cancel().catch(() => {});
      switch (upstream.status) {
        case 404:
          return jsonError(
            404,
            'WEMAP_NOT_FOUND',
            'Requested WeMap resource was not found.',
          );
        case 400:
          return jsonError(
            400,
            'WEMAP_BAD_REQUEST',
            'Upstream WeMap service rejected the request parameters.',
          );
        case 429: {
          const retryAfter = parseSafeRetryAfter(
            upstream.headers.get('retry-after'),
          );
          return jsonError(
            429,
            'WEMAP_UPSTREAM_RATE_LIMITED',
            'Upstream WeMap service rate limit exceeded.',
            retryAfter ? { 'Retry-After': retryAfter } : undefined,
          );
        }
        case 401:
        case 403:
          return jsonError(
            502,
            'WEMAP_UPSTREAM_AUTH',
            'Upstream WeMap authentication failed.',
          );
        default:
          return jsonError(
            502,
            'WEMAP_UPSTREAM_ERROR',
            'Upstream WeMap service returned an error.',
          );
      }
    }

    // 7. Rewritten style/TileJSON responses
    if (target.kind === 'style' || target.kind === 'tilejson') {
      let parsedJson: unknown;
      try {
        parsedJson = await upstream.json();
      } catch (err) {
        if (didTimeout() || (isAbortError(err) && req.signal?.aborted)) {
          return mapUpstreamError(err);
        }
        if (err instanceof SyntaxError) {
          return jsonError(
            502,
            'WEMAP_INVALID_UPSTREAM_JSON',
            'Upstream WeMap service returned malformed JSON.',
          );
        }
        return mapUpstreamError(err);
      }

      const rewritten = rewriteWeMapJsonPayload(parsedJson, publicOrigin, token);
      const serialized = JSON.stringify(rewritten);
      if (containsSecret(serialized, token)) {
        return jsonError(
          502,
          'WEMAP_REDACTION_FAILED',
          'Upstream response could not be safely sanitized.',
        );
      }

      return new Response(serialized, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': target.cacheControl,
          Vary: 'Origin, Sec-Fetch-Site, X-Forwarded-Host',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // 8. Redacted JSON API responses (geocode, route)
    if (target.kind === 'geocode' || target.kind === 'route') {
      let parsedJson: unknown;
      try {
        const rawText = await upstream.text();
        parsedJson = JSON.parse(rawText);
      } catch (err) {
        if (didTimeout() || (isAbortError(err) && req.signal?.aborted)) {
          return mapUpstreamError(err);
        }
        if (err instanceof SyntaxError) {
          return jsonError(
            502,
            'WEMAP_INVALID_UPSTREAM_JSON',
            'Upstream WeMap service returned malformed JSON.',
          );
        }
        return mapUpstreamError(err);
      }

      const sanitized = redactJsonSecrets(parsedJson, token);
      const serialized = JSON.stringify(sanitized);
      if (containsSecret(serialized, token)) {
        return jsonError(
          502,
          'WEMAP_REDACTION_FAILED',
          'Upstream response could not be safely sanitized.',
        );
      }

      return new Response(serialized, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': target.cacheControl,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // 9. Binary passthrough (tile, font, sprite) — explicit safe headers only
    let bodyBuffer: ArrayBuffer;
    try {
      bodyBuffer = await upstream.arrayBuffer();
    } catch (err) {
      return mapUpstreamError(err);
    }

    return new Response(bodyBuffer, {
      status: 200,
      headers: {
        'Content-Type': target.contentType,
        'Cache-Control': target.cacheControl,
        Vary: 'Origin, Sec-Fetch-Site',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } finally {
    cleanup();
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  return handleWeMapProxyGet(req, path);
}
