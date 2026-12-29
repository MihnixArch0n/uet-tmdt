import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_LOGIN_MAX_FAILURES,
  AI_LOGIN_WINDOW_MS,
  AI_SESSION_COOKIE_NAME,
  AI_SESSION_TTL_SECONDS,
  aiLoginRateLimiter,
  buildClearSessionCookieHeader,
  buildSessionSetCookieHeader,
  createSessionToken,
  deriveSigningKey,
  parseCookieHeader,
  resolveAiAuthConfig,
  shouldSetSecureCookie,
  verifyAccessPassword,
  verifyAiSessionRequest,
  verifyAuthOrigin,
  verifySessionToken,
} from '@/lib/ai/auth';
import { createRateLimiter } from '@/lib/ai/rateLimit';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_PASSWORD = 'hue-live-access-password-2026';

describe('ai auth token creation and verification', () => {
  it('round-trips createSessionToken and verifySessionToken with exact 24h TTL', () => {
    const nowMs = 1_700_000_000_000;
    const { token, expiresAt } = createSessionToken({
      secret: TEST_SECRET,
      password: TEST_PASSWORD,
      nowMs,
    });

    const parts = token.split('.');
    assert.equal(parts.length, 2);
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      v: number;
      iat: number;
      exp: number;
      jti: string;
    };
    assert.equal(payload.v, 1);
    assert.equal(payload.exp - payload.iat, 86_400);
    assert.equal(AI_SESSION_TTL_SECONDS, 86_400);
    assert.equal(payload.jti.length, 32);
    assert.equal(expiresAt, payload.exp * 1000);

    const verified = verifySessionToken(token, {
      secret: TEST_SECRET,
      password: TEST_PASSWORD,
      nowMs: nowMs + 1_000,
    });
    assert.deepEqual(verified, { valid: true, expiresAt });
  });

  it('rejects expired tokens and tokens with future iat beyond +60s skew', () => {
    const nowMs = 1_700_000_000_000;
    const { token } = createSessionToken({
      secret: TEST_SECRET,
      password: TEST_PASSWORD,
      nowMs,
    });

    // At exact expiry (exp <= nowSec), token is invalid
    assert.deepEqual(
      verifySessionToken(token, {
        secret: TEST_SECRET,
        password: TEST_PASSWORD,
        nowMs: nowMs + 86_400_000,
      }),
      { valid: false }
    );

    // 61s before iat (iat > nowSec + 60) -> rejected
    assert.deepEqual(
      verifySessionToken(token, {
        secret: TEST_SECRET,
        password: TEST_PASSWORD,
        nowMs: nowMs - 61_000,
      }),
      { valid: false }
    );

    // 60s before iat (within skew tolerance) -> accepted
    assert.equal(
      verifySessionToken(token, {
        secret: TEST_SECRET,
        password: TEST_PASSWORD,
        nowMs: nowMs - 60_000,
      }).valid,
      true
    );
  });

  it('rejects tampered payload, tampered signature, and malformed strings', () => {
    const nowMs = 1_700_000_000_000;
    const { token } = createSessionToken({
      secret: TEST_SECRET,
      password: TEST_PASSWORD,
      nowMs,
    });
    const [payloadB64, sigB64] = token.split('.');

    // Tampered payload
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      v: number;
      iat: number;
      exp: number;
      jti: string;
    };
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...parsed, exp: parsed.exp + 3_600 }),
      'utf8'
    ).toString('base64url');
    assert.deepEqual(
      verifySessionToken(`${tamperedPayload}.${sigB64}`, {
        secret: TEST_SECRET,
        password: TEST_PASSWORD,
        nowMs,
      }),
      { valid: false }
    );

    // Tampered signature (flip one char)
    const flippedChar = sigB64[0] === 'a' ? 'b' : 'a';
    const tamperedSig = `${flippedChar}${sigB64.slice(1)}`;
    assert.deepEqual(
      verifySessionToken(`${payloadB64}.${tamperedSig}`, {
        secret: TEST_SECRET,
        password: TEST_PASSWORD,
        nowMs,
      }),
      { valid: false }
    );

    // Malformed strings
    for (const bad of ['', 'no-dot', 'a.b.c', '.', `${payloadB64}.`, `.${sigB64}`, 'bad!.sig']) {
      assert.deepEqual(
        verifySessionToken(bad, {
          secret: TEST_SECRET,
          password: TEST_PASSWORD,
          nowMs,
        }),
        { valid: false }
      );
    }
  });

  it('invalidates existing tokens when password or session secret is rotated', () => {
    const nowMs = 1_700_000_000_000;
    const { token } = createSessionToken({
      secret: TEST_SECRET,
      password: TEST_PASSWORD,
      nowMs,
    });

    assert.equal(
      deriveSigningKey(TEST_SECRET, TEST_PASSWORD).equals(
        deriveSigningKey(TEST_SECRET, 'rotated-password')
      ),
      false
    );
    assert.equal(
      deriveSigningKey(TEST_SECRET, TEST_PASSWORD).equals(
        deriveSigningKey('rotated-secret', TEST_PASSWORD)
      ),
      false
    );

    assert.deepEqual(
      verifySessionToken(token, {
        secret: TEST_SECRET,
        password: `${TEST_PASSWORD}-rotated`,
        nowMs,
      }),
      { valid: false }
    );

    assert.deepEqual(
      verifySessionToken(token, {
        secret: `${TEST_SECRET}-rotated`,
        password: TEST_PASSWORD,
        nowMs,
      }),
      { valid: false }
    );
  });
});

describe('verifyAccessPassword', () => {
  it('handles match, same-length mismatch, different-length mismatch, unicode, and empty strings', () => {
    assert.equal(verifyAccessPassword(TEST_PASSWORD, TEST_PASSWORD, TEST_SECRET), true);

    // Same-length mismatch
    const sameLenWrong = `${TEST_PASSWORD.slice(0, -1)}X`;
    assert.equal(sameLenWrong.length, TEST_PASSWORD.length);
    assert.equal(verifyAccessPassword(sameLenWrong, TEST_PASSWORD, TEST_SECRET), false);

    // Different-length mismatch
    assert.equal(verifyAccessPassword('short', TEST_PASSWORD, TEST_SECRET), false);
    assert.equal(
      verifyAccessPassword(`${TEST_PASSWORD}-extra`, TEST_PASSWORD, TEST_SECRET),
      false
    );

    // Unicode passwords
    const unicodePwd = 'Huế-mật-khẩu-🔐-2026';
    assert.equal(verifyAccessPassword(unicodePwd, unicodePwd, TEST_SECRET), true);
    assert.equal(verifyAccessPassword('Hue-mat-khau-🔐-2026', unicodePwd, TEST_SECRET), false);

    // Empty strings
    assert.equal(verifyAccessPassword('', TEST_PASSWORD, TEST_SECRET), false);
    assert.equal(verifyAccessPassword(TEST_PASSWORD, '', TEST_SECRET), false);
    assert.equal(verifyAccessPassword(TEST_PASSWORD, TEST_PASSWORD, ''), false);
  });
});

function makeEnv(overrides: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return { NODE_ENV: 'test', ...overrides };
}

describe('resolveAiAuthConfig and verifyAiSessionRequest', () => {
  it('stays open in mock mode and fails closed in live mode when password or secret is missing', () => {
    const mockCfg = resolveAiAuthConfig(makeEnv({ AI_MODE: 'mock' }));
    assert.equal(mockCfg.mode, 'mock');
    assert.equal(mockCfg.authRequired, false);
    assert.equal(mockCfg.configured, false);

    const mockReq = new Request('http://127.0.0.1:3100/api/auth/session');
    assert.deepEqual(verifyAiSessionRequest(mockReq, makeEnv({ AI_MODE: 'mock' })), {
      mode: 'mock',
      authRequired: false,
      configured: false,
      authenticated: true,
      expiresAt: null,
    });

    const liveNoPassword = resolveAiAuthConfig(
      makeEnv({
        AI_MODE: 'live',
        AI_SESSION_SECRET: TEST_SECRET,
      })
    );
    assert.equal(liveNoPassword.mode, 'live');
    assert.equal(liveNoPassword.authRequired, true);
    assert.equal(liveNoPassword.configured, false);

    const liveNoSecret = resolveAiAuthConfig(
      makeEnv({
        AI_MODE: 'live',
        AI_ACCESS_PASSWORD: TEST_PASSWORD,
        AI_SESSION_SECRET: '   ',
      })
    );
    assert.equal(liveNoSecret.configured, false);

    assert.deepEqual(
      verifyAiSessionRequest(
        mockReq,
        makeEnv({
          AI_MODE: 'live',
          AI_ACCESS_PASSWORD: TEST_PASSWORD,
        })
      ),
      {
        mode: 'live',
        authRequired: true,
        configured: false,
        authenticated: false,
        expiresAt: null,
      }
    );

    const liveEnv = makeEnv({
      AI_MODE: 'live',
      AI_ACCESS_PASSWORD: TEST_PASSWORD,
      AI_SESSION_SECRET: TEST_SECRET,
    });
    const liveConfigured = resolveAiAuthConfig(liveEnv);
    assert.equal(liveConfigured.authRequired, true);
    assert.equal(liveConfigured.configured, true);

    const { token, expiresAt } = createSessionToken({
      secret: TEST_SECRET,
      password: TEST_PASSWORD,
    });
    const authedReq = new Request('http://127.0.0.1:3100/api/analyze', {
      headers: { cookie: `other=1; ${AI_SESSION_COOKIE_NAME}=${token}` },
    });
    assert.deepEqual(verifyAiSessionRequest(authedReq, liveEnv), {
      mode: 'live',
      authRequired: true,
      configured: true,
      authenticated: true,
      expiresAt,
    });
  });
});

describe('cookie flags and parsing helpers', () => {
  it('sets Secure cookie on https URL, x-forwarded-proto: https, and VERCEL=1; omits on plain HTTP', () => {
    const prevVercel = process.env.VERCEL;
    try {
      delete process.env.VERCEL;

      const localHttp = new Request('http://127.0.0.1:3100/api/auth/login');
      assert.equal(shouldSetSecureCookie(localHttp), false);
      const localSetCookie = buildSessionSetCookieHeader('tok123', localHttp);
      assert.match(localSetCookie, /^atlasiq_ai_session=tok123; Path=\/; HttpOnly; SameSite=Lax; Max-Age=86400$/);
      assert.equal(localSetCookie.includes('; Secure'), false);
      assert.equal(
        buildClearSessionCookieHeader(localHttp),
        'atlasiq_ai_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'
      );

      const httpsUrl = new Request('https://atlasiq.example/api/auth/login');
      assert.equal(shouldSetSecureCookie(httpsUrl), true);
      assert.match(buildSessionSetCookieHeader('tok123', httpsUrl), /; Secure$/);

      const forwardedHttps = new Request('http://127.0.0.1:3100/api/auth/login', {
        headers: { 'x-forwarded-proto': 'https, http' },
      });
      assert.equal(shouldSetSecureCookie(forwardedHttps), true);

      process.env.VERCEL = '1';
      assert.equal(shouldSetSecureCookie(localHttp), true);
      assert.match(buildClearSessionCookieHeader(localHttp), /Max-Age=0; Secure$/);
    } finally {
      if (prevVercel === undefined) {
        delete process.env.VERCEL;
      } else {
        process.env.VERCEL = prevVercel;
      }
    }
  });

  it('parses target cookie from header cleanly', () => {
    assert.equal(
      parseCookieHeader('foo=bar; atlasiq_ai_session=abc.def; baz=1', AI_SESSION_COOKIE_NAME),
      'abc.def'
    );
    assert.equal(parseCookieHeader('foo=bar', AI_SESSION_COOKIE_NAME), null);
    assert.equal(parseCookieHeader(null, AI_SESSION_COOKIE_NAME), null);
  });
});

describe('verifyAuthOrigin', () => {
  it('allows same-origin and absent browser headers while blocking cross-site and mismatched origins', () => {
    const sameOrigin = new Request('http://127.0.0.1:3100/api/auth/login', {
      method: 'POST',
      headers: {
        host: '127.0.0.1:3100',
        origin: 'http://127.0.0.1:3100',
        'sec-fetch-site': 'same-origin',
      },
    });
    assert.equal(verifyAuthOrigin(sameOrigin).ok, true);

    const noBrowserHeaders = new Request('http://127.0.0.1:3100/api/auth/login', {
      method: 'POST',
    });
    assert.equal(verifyAuthOrigin(noBrowserHeaders).ok, true);

    const crossSite = new Request('http://127.0.0.1:3100/api/auth/login', {
      method: 'POST',
      headers: {
        'sec-fetch-site': 'cross-site',
      },
    });
    assert.equal(verifyAuthOrigin(crossSite).ok, false);

    const mismatchedOrigin = new Request('http://127.0.0.1:3100/api/auth/login', {
      method: 'POST',
      headers: {
        host: '127.0.0.1:3100',
        origin: 'https://evil.example',
      },
    });
    assert.equal(verifyAuthOrigin(mismatchedOrigin).ok, false);

    const nullOrigin = new Request('http://127.0.0.1:3100/api/auth/login', {
      method: 'POST',
      headers: {
        origin: 'null',
      },
    });
    assert.equal(verifyAuthOrigin(nullOrigin).ok, false);
  });
});

describe('login brute-force rate limiter', () => {
  it('locks out after 5 failures and preserves slot when refunded on valid login', () => {
    assert.equal(AI_LOGIN_MAX_FAILURES, 5);
    assert.equal(AI_LOGIN_WINDOW_MS, 15 * 60_000);

    let clock = 2_000_000;
    const limiter = createRateLimiter({
      limit: AI_LOGIN_MAX_FAILURES,
      windowMs: AI_LOGIN_WINDOW_MS,
      now: () => clock,
    });

    // 4 failed attempts consume 4 slots
    for (let i = 0; i < 4; i += 1) {
      const attempt = limiter.check('203.0.113.42');
      assert.equal(attempt.allowed, true);
      assert.equal(attempt.remaining, 4 - i);
      clock += 1_000;
    }

    // 5th attempt succeeds and is refunded -> 1 slot remains available
    const validAttempt = limiter.check('203.0.113.42');
    assert.equal(validAttempt.allowed, true);
    assert.equal(validAttempt.remaining, 0);
    limiter.refund('203.0.113.42', validAttempt.timestamp);

    // 5th failed attempt consumes the last slot
    const fifthFailure = limiter.check('203.0.113.42');
    assert.equal(fifthFailure.allowed, true);
    assert.equal(fifthFailure.remaining, 0);

    // 6th attempt is locked out
    const locked = limiter.check('203.0.113.42');
    assert.equal(locked.allowed, false);
    assert.equal(locked.remaining, 0);
    assert.ok(locked.retryAfterSeconds > 0);

    // Verify exported singleton behaves identically for an isolated test IP
    const exportedDecision = aiLoginRateLimiter.check('198.51.100.254');
    assert.equal(exportedDecision.allowed, true);
    aiLoginRateLimiter.refund('198.51.100.254', exportedDecision.timestamp);
  });
});
