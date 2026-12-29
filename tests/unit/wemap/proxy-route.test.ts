import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handleWeMapStatusGet } from '@/app/api/wemap/status/route';
import { handleWeMapProxyGet } from '@/app/api/wemap/[...path]/route';
import { createRateLimiter } from '@/lib/ai/rateLimit';

const TEST_ORIGIN = 'https://atlasiq.local';
const TEST_TOKEN = 'super-secret-wemap-token-xyz';

function makeSameOriginRequest(url: string, headers?: Record<string, string>): Request {
  return new Request(url, {
    headers: {
      'sec-fetch-site': 'same-origin',
      'x-real-ip': '203.0.113.42',
      ...(headers ?? {}),
    },
  });
}

describe('GET /api/wemap/status', () => {
  it('returns enabled flag with no-store header and never leaks token or env var name', async () => {
    const prev = process.env.WEMAP_ACCESS_TOKEN;
    try {
      delete process.env.WEMAP_ACCESS_TOKEN;
      const resDisabled = handleWeMapStatusGet();
      assert.equal(resDisabled.status, 200);
      assert.equal(resDisabled.headers.get('cache-control'), 'no-store');
      const bodyDisabled = await resDisabled.text();
      assert.deepEqual(JSON.parse(bodyDisabled), { enabled: false });
      assert.equal(bodyDisabled.includes('WEMAP_ACCESS_TOKEN'), false);

      process.env.WEMAP_ACCESS_TOKEN = TEST_TOKEN;
      const resEnabled = handleWeMapStatusGet();
      assert.equal(resEnabled.status, 200);
      assert.equal(resEnabled.headers.get('cache-control'), 'no-store');
      const bodyEnabled = await resEnabled.text();
      assert.deepEqual(JSON.parse(bodyEnabled), { enabled: true });
      assert.equal(bodyEnabled.includes(TEST_TOKEN), false);
      assert.equal(bodyEnabled.includes('WEMAP_ACCESS_TOKEN'), false);
    } finally {
      if (prev === undefined) delete process.env.WEMAP_ACCESS_TOKEN;
      else process.env.WEMAP_ACCESS_TOKEN = prev;
    }
  });
});

describe('handleWeMapProxyGet', () => {
  it('rejects cross-origin requests with 403 and no-store', async () => {
    const req = new Request(`${TEST_ORIGIN}/api/wemap/styles/osm-bright/style.json`, {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    const res = await handleWeMapProxyGet(
      req,
      ['styles', 'osm-bright', 'style.json'],
      { token: TEST_TOKEN },
    );
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('vary'), 'Origin');
  });

  it('rejects invalid traversal paths with 400 and disallowed paths with 404', async () => {
    const traversalReq = makeSameOriginRequest(
      `${TEST_ORIGIN}/api/wemap/styles/../style.json`,
    );
    const traversalRes = await handleWeMapProxyGet(
      traversalReq,
      ['styles', '..', 'style.json'],
      { token: TEST_TOKEN },
    );
    assert.equal(traversalRes.status, 400);

    const disallowedReq = makeSameOriginRequest(
      `${TEST_ORIGIN}/api/wemap/admin/secrets`,
    );
    const disallowedRes = await handleWeMapProxyGet(
      disallowedReq,
      ['admin', 'secrets'],
      { token: TEST_TOKEN },
    );
    assert.equal(disallowedRes.status, 404);
  });

  it('enforces tier-specific rate limit with 429 and Retry-After', async () => {
    const apiLimiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    const tileLimiter = createRateLimiter({ limit: 5, windowMs: 60_000 });
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify([]), { status: 200 });

    const req = makeSameOriginRequest(
      `${TEST_ORIGIN}/api/wemap/geocode-2/search?q=Hue&format=jsonv2`,
    );

    const first = await handleWeMapProxyGet(req, ['geocode-2', 'search'], {
      token: TEST_TOKEN,
      fetchImpl: mockFetch,
      apiLimiter,
      tileLimiter,
    });
    assert.equal(first.status, 200);

    const second = await handleWeMapProxyGet(req, ['geocode-2', 'search'], {
      token: TEST_TOKEN,
      fetchImpl: mockFetch,
      apiLimiter,
      tileLimiter,
    });
    assert.equal(second.status, 429);
    assert.ok(Number(second.headers.get('retry-after')) >= 1);
    assert.equal(second.headers.get('cache-control'), 'no-store');
  });

  it('returns 503 WEMAP_UNCONFIGURED when server token is missing', async () => {
    const req = makeSameOriginRequest(
      `${TEST_ORIGIN}/api/wemap/styles/osm-bright/style.json`,
    );
    const res = await handleWeMapProxyGet(
      req,
      ['styles', 'osm-bright', 'style.json'],
      {
        token: '',
        tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      },
    );
    assert.equal(res.status, 503);
    const body = (await res.json()) as { code: string };
    assert.equal(body.code, 'WEMAP_UNCONFIGURED');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('rewrites style.json and tilejson URLs, preserves template tokens, sets Vary: Origin, and leaks 0 tokens', async () => {
    let capturedUrl = '';
    const mockFetch: typeof fetch = async (input) => {
      capturedUrl = String(input);
      return new Response(
        JSON.stringify({
          version: 8,
          sprite: `https://apis.wemap.asia/v2/styles/osm-bright/sprite?key=${TEST_TOKEN}`,
          glyphs: `https://apis.wemap.asia/v2/fonts/{fontstack}/{range}.pbf?key=${TEST_TOKEN}`,
          sources: {
            vietnam: {
              type: 'vector',
              url: `https://apis.wemap.asia/v2/data/vietnam.json?key=${TEST_TOKEN}`,
              tiles: [
                `https://apis.wemap.asia/v2/data/vietnam/{z}/{x}/{y}.pbf?key=${TEST_TOKEN}`,
              ],
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const req = makeSameOriginRequest(
      `${TEST_ORIGIN}/api/wemap/styles/osm-bright/style.json`,
    );
    const res = await handleWeMapProxyGet(
      req,
      ['styles', 'osm-bright', 'style.json'],
      {
        token: TEST_TOKEN,
        fetchImpl: mockFetch,
        tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      },
    );

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('vary'), 'Origin, Sec-Fetch-Site, X-Forwarded-Host');
    assert.equal(
      res.headers.get('content-type'),
      'application/json; charset=utf-8',
    );
    assert.match(capturedUrl, new RegExp(`key=${TEST_TOKEN}`));

    const text = await res.text();
    assert.equal(text.includes(TEST_TOKEN), false);
    assert.equal(text.includes('apis.wemap.asia'), false);
    assert.ok(text.includes(`${TEST_ORIGIN}/api/wemap/fonts/{fontstack}/{range}.pbf`));
    assert.ok(
      text.includes(`${TEST_ORIGIN}/api/wemap/data/vietnam/{z}/{x}/{y}.pbf`),
    );
  });

  it('passes binary .pbf tiles through with safe headers and strips Content-Encoding/Set-Cookie/WWW-Authenticate', async () => {
    const pbfBytes = new Uint8Array([0x1a, 0x05, 0x48, 0x75, 0x65, 0x21]);
    const mockFetch: typeof fetch = async () =>
      new Response(pbfBytes, {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'content-encoding': 'gzip',
          'content-length': '999',
          'set-cookie': 'session=secret',
          'www-authenticate': 'Bearer realm="wemap"',
        },
      });

    const req = makeSameOriginRequest(
      `${TEST_ORIGIN}/api/wemap/data/vietnam/14/13092/7465.pbf`,
    );
    const res = await handleWeMapProxyGet(
      req,
      ['data', 'vietnam', '14', '13092', '7465.pbf'],
      {
        token: TEST_TOKEN,
        fetchImpl: mockFetch,
        tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      },
    );

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/x-protobuf');
    assert.equal(res.headers.get('content-encoding'), null);
    assert.equal(res.headers.get('content-length'), null);
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(res.headers.get('www-authenticate'), null);
    assert.equal(res.headers.get('vary'), 'Origin, Sec-Fetch-Site');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');

    const received = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual(Array.from(received), Array.from(pbfBytes));
  });

  it('redacts secrets in geocode and route JSON responses', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          paths: [{ distance: 1200 }],
          debugUrl: `https://apis.wemap.asia/v2/route-api/route?key=${TEST_TOKEN}`,
        }),
        { status: 200 },
      );

    const req = makeSameOriginRequest(
      `${TEST_ORIGIN}/api/wemap/route-api/route?point=16.46,107.59&point=16.47,107.60&key=client-ignored`,
    );
    const res = await handleWeMapProxyGet(req, ['route-api', 'route'], {
      token: TEST_TOKEN,
      fetchImpl: mockFetch,
      apiLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const text = await res.text();
    assert.equal(text.includes(TEST_TOKEN), false);
    assert.ok(text.includes('[REDACTED]'));
  });

  it('sanitizes upstream error responses (401/403 -> 502 WEMAP_UPSTREAM_AUTH, 500 -> 502, timeout -> 504)', async () => {
    const makeErrTest = async (
      fetchImpl: typeof fetch,
      expectedStatus: number,
      expectedCode: string,
      timeoutMs = 1000,
    ) => {
      const req = makeSameOriginRequest(
        `${TEST_ORIGIN}/api/wemap/styles/osm-bright/style.json`,
      );
      const res = await handleWeMapProxyGet(
        req,
        ['styles', 'osm-bright', 'style.json'],
        {
          token: TEST_TOKEN,
          fetchImpl,
          tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
          timeoutMs,
        },
      );
      assert.equal(res.status, expectedStatus);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const text = await res.text();
      assert.equal(text.includes(TEST_TOKEN), false);
      assert.equal(text.includes('apis.wemap.asia'), false);
      assert.equal((JSON.parse(text) as { code: string }).code, expectedCode);
    };

    await makeErrTest(
      async () =>
        new Response(`Unauthorized key=${TEST_TOKEN}`, { status: 401 }),
      502,
      'WEMAP_UPSTREAM_AUTH',
    );
    await makeErrTest(
      async () =>
        new Response(`Forbidden https://apis.wemap.asia/v2?key=${TEST_TOKEN}`, {
          status: 403,
        }),
      502,
      'WEMAP_UPSTREAM_AUTH',
    );
    await makeErrTest(
      async () =>
        new Response(`Internal error ${TEST_TOKEN}`, { status: 500 }),
      502,
      'WEMAP_UPSTREAM_ERROR',
    );
    await makeErrTest(
      async () =>
        new Response(`Not found ${TEST_TOKEN}`, { status: 404 }),
      404,
      'WEMAP_NOT_FOUND',
    );
    await makeErrTest(
      async () =>
        new Response(`Bad req ${TEST_TOKEN}`, { status: 400 }),
      400,
      'WEMAP_BAD_REQUEST',
    );
    await makeErrTest(
      async () =>
        new Response(`Rate limit ${TEST_TOKEN}`, {
          status: 429,
          headers: { 'retry-after': '12' },
        }),
      429,
      'WEMAP_UPSTREAM_RATE_LIMITED',
    );
    await makeErrTest(
      async (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
      504,
      'WEMAP_UPSTREAM_TIMEOUT',
      20,
    );
  });

  it('rejects spoofed X-Forwarded-Host Same-Origin bypass with 403 FORBIDDEN_ORIGIN', async () => {
    const req = new Request(
      'http://internal:3000/api/wemap/styles/osm-bright/style.json',
      {
        headers: {
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'evil.example',
          origin: 'https://evil.example',
        },
      },
    );
    const res = await handleWeMapProxyGet(
      req,
      ['styles', 'osm-bright', 'style.json'],
      {
        token: TEST_TOKEN,
        trustForwardedHeaders: false,
      },
    );
    assert.equal(res.status, 403);
    const body = (await res.json()) as { code: string };
    assert.equal(body.code, 'FORBIDDEN_ORIGIN');
  });

  it('returns 499 when the client aborts the request instead of 504 timeout', async () => {
    const clientAbort = new AbortController();
    const req = new Request(
      `${TEST_ORIGIN}/api/wemap/styles/osm-bright/style.json`,
      {
        signal: clientAbort.signal,
        headers: {
          'sec-fetch-site': 'same-origin',
          'x-real-ip': '203.0.113.42',
        },
      },
    );
    const mockFetch: typeof fetch = async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('client aborted');
          err.name = 'AbortError';
          reject(err);
        });
        clientAbort.abort();
      });

    const res = await handleWeMapProxyGet(
      req,
      ['styles', 'osm-bright', 'style.json'],
      {
        token: TEST_TOKEN,
        fetchImpl: mockFetch,
        tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
        timeoutMs: 1000,
      },
    );
    assert.equal(res.status, 499);
  });

  it('returns 502 WEMAP_INVALID_UPSTREAM_JSON on malformed JSON for style and route', async () => {
    const badJsonFetch: typeof fetch = async () =>
      new Response('{not valid json', { status: 200 });

    const styleReq = makeSameOriginRequest(
      `${TEST_ORIGIN}/api/wemap/styles/osm-bright/style.json`,
    );
    const styleRes = await handleWeMapProxyGet(
      styleReq,
      ['styles', 'osm-bright', 'style.json'],
      {
        token: TEST_TOKEN,
        fetchImpl: badJsonFetch,
        tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      },
    );
    assert.equal(styleRes.status, 502);
    assert.equal(
      ((await styleRes.json()) as { code: string }).code,
      'WEMAP_INVALID_UPSTREAM_JSON',
    );

    const routeReq = makeSameOriginRequest(
      `${TEST_ORIGIN}/api/wemap/route-api/route?point=16.46,107.59&point=16.47,107.60`,
    );
    const routeRes = await handleWeMapProxyGet(
      routeReq,
      ['route-api', 'route'],
      {
        token: TEST_TOKEN,
        fetchImpl: badJsonFetch,
        apiLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
      },
    );
    assert.equal(routeRes.status, 502);
    assert.equal(
      ((await routeRes.json()) as { code: string }).code,
      'WEMAP_INVALID_UPSTREAM_JSON',
    );
  });

  it('fails closed with 502 WEMAP_REDACTION_FAILED when raw or URL-encoded token leaks in a JSON key', async () => {
    const specialToken = 'tok/en+1=2';

    const checkKeyLeak = async (leakedKey: string) => {
      const mockFetch: typeof fetch = async () =>
        new Response(JSON.stringify({ [leakedKey]: 'value' }), { status: 200 });

      const styleReq = makeSameOriginRequest(
        `${TEST_ORIGIN}/api/wemap/styles/osm-bright/style.json`,
      );
      const styleRes = await handleWeMapProxyGet(
        styleReq,
        ['styles', 'osm-bright', 'style.json'],
        {
          token: specialToken,
          fetchImpl: mockFetch,
          tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
        },
      );
      assert.equal(styleRes.status, 502);
      const styleText = await styleRes.text();
      assert.equal(styleText.includes(specialToken), false);
      assert.equal(styleText.includes(encodeURIComponent(specialToken)), false);
      assert.equal(
        (JSON.parse(styleText) as { code: string }).code,
        'WEMAP_REDACTION_FAILED',
      );

      const routeReq = makeSameOriginRequest(
        `${TEST_ORIGIN}/api/wemap/route-api/route?point=16.46,107.59&point=16.47,107.60`,
      );
      const routeRes = await handleWeMapProxyGet(
        routeReq,
        ['route-api', 'route'],
        {
          token: specialToken,
          fetchImpl: mockFetch,
          apiLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
        },
      );
      assert.equal(routeRes.status, 502);
      const routeText = await routeRes.text();
      assert.equal(routeText.includes(specialToken), false);
      assert.equal(routeText.includes(encodeURIComponent(specialToken)), false);
      assert.equal(
        (JSON.parse(routeText) as { code: string }).code,
        'WEMAP_REDACTION_FAILED',
      );
    };

    await checkKeyLeak(specialToken);
    await checkKeyLeak(encodeURIComponent(specialToken));
  });

  it('handles body-read timeout (504), abort (499), and arrayBuffer reset (502 WEMAP_UPSTREAM_ERROR)', async () => {
    // 1. arrayBuffer mid-stream socket reset -> 502 WEMAP_UPSTREAM_ERROR
    const resetRes = await handleWeMapProxyGet(
      makeSameOriginRequest(`${TEST_ORIGIN}/api/wemap/data/vietnam/14/13092/7465.pbf`),
      ['data', 'vietnam', '14', '13092', '7465.pbf'],
      {
        token: TEST_TOKEN,
        tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
        fetchImpl: async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.error(new Error('ECONNRESET'));
              },
            }),
            { status: 200 },
          ),
      },
    );
    assert.equal(resetRes.status, 502);
    assert.equal(
      ((await resetRes.json()) as { code: string }).code,
      'WEMAP_UPSTREAM_ERROR',
    );

    // 2. Body-read timeout (headers arrived before timeout, body stalls past timeoutMs) -> 504
    const timeoutRes = await handleWeMapProxyGet(
      makeSameOriginRequest(`${TEST_ORIGIN}/api/wemap/data/vietnam/14/13092/7465.pbf`),
      ['data', 'vietnam', '14', '13092', '7465.pbf'],
      {
        token: TEST_TOKEN,
        tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
        timeoutMs: 25,
        fetchImpl: async (_input, init) =>
          new Response(
            new ReadableStream({
              start(controller) {
                init?.signal?.addEventListener('abort', () => {
                  const err = new Error('aborted');
                  err.name = 'AbortError';
                  controller.error(err);
                });
              },
            }),
            { status: 200 },
          ),
      },
    );
    assert.equal(timeoutRes.status, 504);
    assert.equal(
      ((await timeoutRes.json()) as { code: string }).code,
      'WEMAP_UPSTREAM_TIMEOUT',
    );

    // 3. Body-read client abort -> 499
    const clientAbort = new AbortController();
    const abortReq = new Request(
      `${TEST_ORIGIN}/api/wemap/data/vietnam/14/13092/7465.pbf`,
      {
        signal: clientAbort.signal,
        headers: { 'sec-fetch-site': 'same-origin' },
      },
    );
    const abortRes = await handleWeMapProxyGet(
      abortReq,
      ['data', 'vietnam', '14', '13092', '7465.pbf'],
      {
        token: TEST_TOKEN,
        tileLimiter: createRateLimiter({ limit: 10, windowMs: 60_000 }),
        timeoutMs: 1000,
        fetchImpl: async (_input, init) =>
          new Response(
            new ReadableStream({
              start(controller) {
                init?.signal?.addEventListener('abort', () => {
                  const err = new Error('client aborted');
                  err.name = 'AbortError';
                  controller.error(err);
                });
                clientAbort.abort();
              },
            }),
            { status: 200 },
          ),
      },
    );
    assert.equal(abortRes.status, 499);
  });
});
