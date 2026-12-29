import { NextResponse } from 'next/server';
import {
  aiLoginRateLimiter,
  buildSessionSetCookieHeader,
  createSessionToken,
  resolveAiAuthConfig,
  verifyAccessPassword,
  verifyAuthOrigin,
} from '@/lib/ai/auth';
import { extractClientIp } from '@/lib/ai/rateLimit';

const MAX_LOGIN_BODY_BYTES = 4096;
const MAX_PASSWORD_LENGTH = 256;
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

export async function POST(req: Request) {
  const originCheck = verifyAuthOrigin(req);
  if (!originCheck.ok) {
    return NextResponse.json(
      {
        code: 'FORBIDDEN_ORIGIN',
        message: originCheck.reason ?? 'Cross-origin authentication request blocked.',
      },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_LOGIN_BODY_BYTES) {
      return NextResponse.json(
        {
          code: 'VALIDATION_ERROR',
          message: 'Request payload exceeds maximum allowed size.',
        },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }
  }

  let rawBody: unknown;
  try {
    const rawText = await req.text();
    if (new TextEncoder().encode(rawText).byteLength > MAX_LOGIN_BODY_BYTES) {
      return NextResponse.json(
        {
          code: 'VALIDATION_ERROR',
          message: 'Request payload exceeds maximum allowed size.',
        },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }
    rawBody = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      {
        code: 'VALIDATION_ERROR',
        message: 'Invalid JSON request body.',
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const password =
    rawBody !== null && typeof rawBody === 'object'
      ? (rawBody as { password?: unknown }).password
      : undefined;

  if (
    typeof password !== 'string' ||
    password.length === 0 ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return NextResponse.json(
      {
        code: 'VALIDATION_ERROR',
        message: 'Password must be a non-empty string up to 256 characters.',
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const config = resolveAiAuthConfig();
  if (!config.authRequired) {
    return NextResponse.json(
      {
        ok: true,
        mode: 'mock',
        authRequired: false,
        authenticated: true,
        expiresAt: null,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }

  if (!config.configured) {
    return NextResponse.json(
      {
        code: 'AUTH_NOT_CONFIGURED',
        message: 'Live AI authentication is not configured on the server.',
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const clientIp = extractClientIp(req);
  const decision = aiLoginRateLimiter.check(clientIp);
  if (!decision.allowed) {
    return NextResponse.json(
      {
        code: 'RATE_LIMITED',
        retryAfterSeconds: decision.retryAfterSeconds,
        message: `Too many failed login attempts. Please wait ${decision.retryAfterSeconds}s before retrying.`,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          'Retry-After': String(decision.retryAfterSeconds),
        },
      },
    );
  }

  if (!verifyAccessPassword(password, config.password, config.secret)) {
    return NextResponse.json(
      {
        code: 'INVALID_CREDENTIALS',
        remainingAttempts: decision.remaining,
        message: 'Invalid access password.',
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  aiLoginRateLimiter.refund(clientIp, decision.timestamp);

  const { token, expiresAt } = createSessionToken({
    secret: config.secret,
    password: config.password,
  });

  return NextResponse.json(
    {
      ok: true,
      mode: 'live',
      authRequired: true,
      authenticated: true,
      expiresAt,
    },
    {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        'Set-Cookie': buildSessionSetCookieHeader(token, req),
      },
    },
  );
}
