import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { resolveAiMode } from '@/lib/ai/mock';
import { createRateLimiter } from '@/lib/ai/rateLimit';
import { resolvePublicOrigin } from '@/lib/wemap/server/proxySecurity';
import type { AiServerMode } from '@/types/ai-consultant';

export const AI_SESSION_COOKIE_NAME = 'atlasiq_ai_session';
export const AI_SESSION_TTL_SECONDS = 86_400; // 24 hours
export const AI_LOGIN_MAX_FAILURES = 5;
export const AI_LOGIN_WINDOW_MS = 15 * 60_000; // 15 minutes

const SESSION_PAYLOAD_VERSION = 1;
const MAX_FUTURE_IAT_SKEW_SECONDS = 60;
const BASE64URL_SEGMENT_REGEX = /^[A-Za-z0-9_-]+$/;
const SIGNING_KEY_DOMAIN_PREFIX = 'atlasiq:ai-session:v1:';

export interface AiAuthConfig {
  mode: AiServerMode;
  password: string;
  secret: string;
  authRequired: boolean;
  configured: boolean;
}

export interface AiSessionState {
  mode: AiServerMode;
  authRequired: boolean;
  configured: boolean;
  authenticated: boolean;
  expiresAt: number | null;
}

export interface CreateSessionTokenParams {
  secret: string;
  password: string;
  nowMs?: number;
  ttlSeconds?: number;
}

export interface CreateSessionTokenResult {
  token: string;
  expiresAt: number;
}

export interface VerifySessionTokenParams {
  secret: string;
  password: string;
  nowMs?: number;
}

export type VerifySessionTokenResult =
  | { valid: true; expiresAt: number }
  | { valid: false };

export interface VerifyAuthOriginResult {
  ok: boolean;
  reason?: string;
}

interface SessionPayload {
  v: number;
  iat: number;
  exp: number;
  jti: string;
}

export function resolveAiAuthConfig(
  env: NodeJS.ProcessEnv = process.env,
): AiAuthConfig {
  const mode = resolveAiMode(env.AI_MODE);
  const password = env.AI_ACCESS_PASSWORD?.trim() ?? '';
  const secret = env.AI_SESSION_SECRET?.trim() ?? '';
  const authRequired = mode === 'live';
  const configured = password.length > 0 && secret.length > 0;

  return {
    mode,
    password,
    secret,
    authRequired,
    configured,
  };
}

/**
 * Derives a session signing key bound to both AI_SESSION_SECRET and AI_ACCESS_PASSWORD
 * so rotating either env var immediately invalidates all active cookies.
 */
export function deriveSigningKey(secret: string, password: string): Buffer {
  const passwordDigest = createHash('sha256').update(password, 'utf8').digest();
  return createHmac('sha256', secret)
    .update(SIGNING_KEY_DOMAIN_PREFIX, 'utf8')
    .update(passwordDigest)
    .digest();
}

/**
 * Compares submitted password against configured password using HMAC-SHA256 digests
 * and constant-time comparison to avoid length/content timing leaks.
 */
export function verifyAccessPassword(
  submitted: string,
  configuredPassword: string,
  sessionSecret: string,
): boolean {
  if (!submitted || !configuredPassword || !sessionSecret) {
    return false;
  }

  const submittedDigest = createHmac('sha256', sessionSecret)
    .update(`pwd:${submitted}`, 'utf8')
    .digest();
  const configuredDigest = createHmac('sha256', sessionSecret)
    .update(`pwd:${configuredPassword}`, 'utf8')
    .digest();

  return (
    submittedDigest.byteLength === configuredDigest.byteLength &&
    timingSafeEqual(submittedDigest, configuredDigest)
  );
}

export function createSessionToken({
  secret,
  password,
  nowMs = Date.now(),
  ttlSeconds = AI_SESSION_TTL_SECONDS,
}: CreateSessionTokenParams): CreateSessionTokenResult {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + ttlSeconds;
  const jti = randomBytes(16).toString('hex');

  const payload: SessionPayload = {
    v: SESSION_PAYLOAD_VERSION,
    iat,
    exp,
    jti,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', deriveSigningKey(secret, password))
    .update(encodedPayload, 'utf8')
    .digest('base64url');

  return {
    token: `${encodedPayload}.${sig}`,
    expiresAt: exp * 1000,
  };
}

export function verifySessionToken(
  token: string,
  { secret, password, nowMs = Date.now() }: VerifySessionTokenParams,
): VerifySessionTokenResult {
  if (!token || !secret || !password) {
    return { valid: false };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false };
  }

  const [encodedPayload, encodedSig] = parts;
  if (
    !encodedPayload ||
    !encodedSig ||
    !BASE64URL_SEGMENT_REGEX.test(encodedPayload) ||
    !BASE64URL_SEGMENT_REGEX.test(encodedSig)
  ) {
    return { valid: false };
  }

  const expectedSig = createHmac('sha256', deriveSigningKey(secret, password))
    .update(encodedPayload, 'utf8')
    .digest();
  const actualSig = Buffer.from(encodedSig, 'base64url');

  if (
    actualSig.byteLength !== expectedSig.byteLength ||
    !timingSafeEqual(actualSig, expectedSig)
  ) {
    return { valid: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    return { valid: false };
  }

  if (parsed === null || typeof parsed !== 'object') {
    return { valid: false };
  }

  const payload = parsed as Partial<SessionPayload>;
  const nowSec = Math.floor(nowMs / 1000);

  if (
    payload.v !== SESSION_PAYLOAD_VERSION ||
    !Number.isInteger(payload.iat) ||
    !Number.isInteger(payload.exp) ||
    typeof payload.jti !== 'string' ||
    payload.jti.length === 0
  ) {
    return { valid: false };
  }

  const iat = payload.iat as number;
  const exp = payload.exp as number;

  if (exp <= nowSec || iat > nowSec + MAX_FUTURE_IAT_SKEW_SECONDS) {
    return { valid: false };
  }

  return {
    valid: true,
    expiresAt: exp * 1000,
  };
}

export function parseCookieHeader(
  cookieHeader: string | null,
  name: string,
): string | null {
  if (!cookieHeader || !name) {
    return null;
  }

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const rawName = pair.slice(0, eqIndex).trim();
    if (rawName !== name) continue;
    const rawValue = pair.slice(eqIndex + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }

  return null;
}

export function shouldSetSecureCookie(req: Request): boolean {
  if (process.env.VERCEL === '1') {
    return true;
  }

  const forwardedProto = req.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === 'https') {
    return true;
  }

  try {
    if (new URL(req.url).protocol === 'https:') {
      return true;
    }
  } catch {
    // Ignore malformed request URLs and fall back to non-Secure cookie.
  }

  return false;
}

export function buildSessionSetCookieHeader(
  token: string,
  req: Request,
  ttlSeconds: number = AI_SESSION_TTL_SECONDS,
): string {
  const secure = shouldSetSecureCookie(req) ? '; Secure' : '';
  return `${AI_SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ttlSeconds}${secure}`;
}

export function buildClearSessionCookieHeader(req: Request): string {
  const secure = shouldSetSecureCookie(req) ? '; Secure' : '';
  return `${AI_SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function verifyAuthOrigin(req: Request): VerifyAuthOriginResult {
  const secFetchSite = req.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return {
      ok: false,
      reason: `Blocked request with Sec-Fetch-Site: ${secFetchSite}.`,
    };
  }

  const rawOrigin = req.headers.get('origin')?.trim();
  if (rawOrigin) {
    if (rawOrigin.toLowerCase() === 'null') {
      return {
        ok: false,
        reason: 'Origin header must not be null.',
      };
    }

    let origin: string;
    try {
      origin = new URL(rawOrigin).origin;
    } catch {
      return {
        ok: false,
        reason: 'Invalid Origin header.',
      };
    }

    const publicOrigin = resolvePublicOrigin(req);
    let requestOrigin: string | null = null;
    try {
      requestOrigin = new URL(req.url).origin;
    } catch {
      requestOrigin = null;
    }

    if (origin !== publicOrigin && origin !== requestOrigin) {
      return {
        ok: false,
        reason: 'Origin header does not match this application origin.',
      };
    }
  }

  return { ok: true };
}

export function verifyAiSessionRequest(
  req: Request,
  env: NodeJS.ProcessEnv = process.env,
): AiSessionState {
  const config = resolveAiAuthConfig(env);

  if (!config.authRequired) {
    return {
      mode: config.mode,
      authRequired: false,
      configured: config.configured,
      authenticated: true,
      expiresAt: null,
    };
  }

  if (!config.configured) {
    return {
      mode: config.mode,
      authRequired: true,
      configured: false,
      authenticated: false,
      expiresAt: null,
    };
  }

  const token = parseCookieHeader(req.headers.get('cookie'), AI_SESSION_COOKIE_NAME);
  if (!token) {
    return {
      mode: config.mode,
      authRequired: true,
      configured: true,
      authenticated: false,
      expiresAt: null,
    };
  }

  const verified = verifySessionToken(token, {
    secret: config.secret,
    password: config.password,
  });

  return {
    mode: config.mode,
    authRequired: true,
    configured: true,
    authenticated: verified.valid,
    expiresAt: verified.valid ? verified.expiresAt : null,
  };
}

export const aiLoginRateLimiter = createRateLimiter({
  limit: AI_LOGIN_MAX_FAILURES,
  windowMs: AI_LOGIN_WINDOW_MS,
});
