import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { POST as logoutPost } from '@/app/api/auth/logout/route';
import { handleAiSessionGet } from '@/app/api/auth/session/route';
import {
  AI_SESSION_COOKIE_NAME,
  aiLoginRateLimiter,
  createSessionToken,
} from '@/lib/ai/auth';

const TEST_ORIGIN = 'https://atlasiq.local';
const TEST_PASSWORD = 'correct-horse-battery-staple';
const TEST_SECRET = 'test-session-secret-key-0123456789';

const ENV_KEYS = [
  'AI_MODE',
  'AI_ACCESS_PASSWORD',
  'AI_SESSION_SECRET',
  'TRUST_PROXY_HEADERS',
  'VERCEL',
] as const;

let savedEnv: Record<string, string | undefined>;

function saveEnv() {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }
}

function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
}

function makeAuthRequest(
  path: string,
  options: {
    method?: string;
    body?: string;
    headers?: Record<string, string>;
  } = {},
): Request {
  return new Request(`${TEST_ORIGIN}${path}`, {
    method: options.method ?? 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      origin: TEST_ORIGIN,
      ...(options.headers ?? {}),
    },
    ...(options.body !== undefined ? { body: options.body } : {}),
  });
}

describe('auth routes (login / logout / session)', () => {
  beforeEach(() => {
    saveEnv();
    aiLoginRateLimiter.reset();
    process.env.AI_MODE = 'live';
    process.env.AI_ACCESS_PASSWORD = TEST_PASSWORD;
    process.env.AI_SESSION_SECRET = TEST_SECRET;
    process.env.TRUST_PROXY_HEADERS = '1';
    delete process.env.VERCEL;
  });

  afterEach(() => {
    aiLoginRateLimiter.reset();
    restoreEnv();
  });

  it('POST /api/auth/login rejects cross-origin requests with 403 FORBIDDEN_ORIGIN', async () => {
    const res = await loginPost(
      makeAuthRequest('/api/auth/login', {
        body: JSON.stringify({ password: TEST_PASSWORD }),
        headers: {
          'sec-fetch-site': 'cross-site',
          origin: 'https://evil.example',
        },
      }),
    );
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(
      ((await res.json()) as { code: string }).code,
      'FORBIDDEN_ORIGIN',
    );
  });

  it('POST /api/auth/login enforces 413 payload limit for declared and actual oversized bodies', async () => {
    const resDeclared = await loginPost(
      makeAuthRequest('/api/auth/login', {
        body: JSON.stringify({ password: 'x' }),
        headers: { 'content-length': '8192' },
      }),
    );
    assert.equal(resDeclared.status, 413);
    assert.equal(resDeclared.headers.get('cache-control'), 'no-store');

    const resActual = await loginPost(
      makeAuthRequest('/api/auth/login', {
        body: JSON.stringify({ password: 'a'.repeat(5000) }),
      }),
    );
    assert.equal(resActual.status, 413);
    assert.equal(resActual.headers.get('cache-control'), 'no-store');
  });

  it('POST /api/auth/login locks out after 5 failed attempts with 429 and Retry-After', async () => {
    const headers = { 'x-real-ip': '203.0.113.88' };
    for (let i = 0; i < 5; i += 1) {
      const failRes = await loginPost(
        makeAuthRequest('/api/auth/login', {
          body: JSON.stringify({ password: 'wrong-password' }),
          headers,
        }),
      );
      assert.equal(failRes.status, 401);
      const body = (await failRes.json()) as {
        code: string;
        remainingAttempts: number;
      };
      assert.equal(body.code, 'INVALID_CREDENTIALS');
      assert.equal(body.remainingAttempts, 4 - i);
    }

    const lockedRes = await loginPost(
      makeAuthRequest('/api/auth/login', {
        body: JSON.stringify({ password: TEST_PASSWORD }),
        headers,
      }),
    );
    assert.equal(lockedRes.status, 429);
    assert.equal(lockedRes.headers.get('cache-control'), 'no-store');
    assert.ok(Number(lockedRes.headers.get('retry-after')) >= 1);
    assert.equal(
      ((await lockedRes.json()) as { code: string }).code,
      'RATE_LIMITED',
    );
  });

  it('POST /api/auth/login issues HttpOnly SameSite=Lax Secure Set-Cookie on valid password', async () => {
    const res = await loginPost(
      makeAuthRequest('/api/auth/login', {
        body: JSON.stringify({ password: TEST_PASSWORD }),
        headers: { 'x-real-ip': '203.0.113.90' },
      }),
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');

    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie);
    assert.ok(setCookie.startsWith(`${AI_SESSION_COOKIE_NAME}=`));
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.match(setCookie, /Secure/i);

    const body = (await res.json()) as {
      ok: boolean;
      mode: string;
      authenticated: boolean;
      expiresAt: number;
    };
    assert.equal(body.ok, true);
    assert.equal(body.mode, 'live');
    assert.equal(body.authenticated, true);
    assert.equal(typeof body.expiresAt, 'number');
  });

  it('POST /api/auth/logout rejects cross-origin CSRF with 403 and clears cookie on same-origin', async () => {
    const csrfRes = await logoutPost(
      makeAuthRequest('/api/auth/logout', {
        headers: {
          'sec-fetch-site': 'cross-site',
          origin: 'https://evil.example',
        },
      }),
    );
    assert.equal(csrfRes.status, 403);
    assert.equal(csrfRes.headers.get('cache-control'), 'no-store');
    assert.equal(
      ((await csrfRes.json()) as { code: string }).code,
      'FORBIDDEN_ORIGIN',
    );

    const okRes = await logoutPost(makeAuthRequest('/api/auth/logout'));
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('cache-control'), 'no-store');
    const setCookie = okRes.headers.get('set-cookie');
    assert.ok(setCookie);
    assert.ok(setCookie.startsWith(`${AI_SESSION_COOKIE_NAME}=;`));
    assert.match(setCookie, /Max-Age=0/i);
    assert.deepEqual(await okRes.json(), { ok: true, authenticated: false });
  });

  it('GET /api/auth/session reports authenticated state with no-store header', async () => {
    const { token } = createSessionToken({
      secret: TEST_SECRET,
      password: TEST_PASSWORD,
    });
    const req = new Request(`${TEST_ORIGIN}/api/auth/session`, {
      method: 'GET',
      headers: {
        cookie: `${AI_SESSION_COOKIE_NAME}=${token}`,
      },
    });
    const res = handleAiSessionGet(req);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = (await res.json()) as {
      mode: string;
      authRequired: boolean;
      configured: boolean;
      authenticated: boolean;
    };
    assert.equal(body.mode, 'live');
    assert.equal(body.authRequired, true);
    assert.equal(body.configured, true);
    assert.equal(body.authenticated, true);
  });
});
