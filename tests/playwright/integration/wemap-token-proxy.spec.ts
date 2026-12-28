import http from 'node:http';
import { expect, test } from '../fixtures/app.fixture';

function makeMinimalGlStyle(bgColor: string) {
  return {
    version: 8,
    sources: {},
    glyphs: 'https://basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf',
    layers: [
      {
        id: 'bg',
        type: 'background',
        paint: {
          'background-color': bgColor,
        },
      },
    ],
  };
}

function sendRawGet(
  baseUrl: string,
  rawPath: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: string }> {
  const parsed = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 80,
        path: rawPath,
        method: 'GET',
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test.describe('WeMap server-side token proxy integration', () => {
  test('GET /api/wemap/status returns tokenless disabled state with no-store', async ({
    request,
  }) => {
    const res = await request.get('/api/wemap/status');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control'] ?? '').toContain('no-store');
    const body = (await res.json()) as { enabled?: unknown };
    expect(body).toEqual({ enabled: false });
  });

  test('proxy enforces same-origin, path allowlist, traversal rejection, and 503 when tokenless', async ({
    request,
    baseURL,
  }) => {
    const resolvedBase = baseURL ?? 'http://127.0.0.1:3100';
    const sameOrigin = new URL(resolvedBase).origin;
    const sameOriginHeaders = {
      Origin: sameOrigin,
      'Sec-Fetch-Site': 'same-origin',
    };

    // Cross-origin request must be rejected with 403
    const crossOriginRes = await request.get(
      '/api/wemap/styles/osm-bright/style.json',
      {
        headers: {
          Origin: 'https://evil.example',
          'Sec-Fetch-Site': 'cross-site',
        },
      },
    );
    expect(crossOriginRes.status()).toBe(403);

    // Unknown style id must be rejected with 400 or 404
    const unknownStyleRes = await request.get(
      '/api/wemap/styles/unknown/style.json',
      { headers: sameOriginHeaders },
    );
    expect([400, 404]).toContain(unknownStyleRes.status());

    // Double-encoded traversal reaches the route handler raw and must return 400.
    // (Note: Next.js normalizes single-encoded styles/%2e%2e/data/vietnam.json safely inside the allowlist.)
    const doubleEncodedTraversal = await sendRawGet(
      resolvedBase,
      '/api/wemap/styles/%252e%252e/data/vietnam.json',
      sameOriginHeaders,
    );
    expect(doubleEncodedTraversal.status).toBe(400);

    // Traversal targeting a non-allowlisted path must be rejected with 404.
    const passwdTraversal = await sendRawGet(
      resolvedBase,
      '/api/wemap/styles/%2e%2e/etc/passwd',
      sameOriginHeaders,
    );
    expect(passwdTraversal.status).toBe(404);

    // Same-origin valid style request returns 503 when WEMAP_ACCESS_TOKEN is unset
    const tokenlessRes = await request.get(
      '/api/wemap/styles/osm-bright/style.json',
      { headers: sameOriginHeaders },
    );
    expect(tokenlessRes.status()).toBe(503);
    expect(tokenlessRes.headers()['cache-control'] ?? '').toContain('no-store');
  });

  test('GET / returns baseline security headers', async ({ request }) => {
    const res = await request.get('/');
    expect(res.status()).toBe(200);
    const headers = res.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy'] ?? '').toContain('geolocation=(self)');
  });

  test('proxied WeMap mode loads via /api/wemap/* with zero direct WeMap calls or key params', async ({
    page,
    gotoApp,
  }) => {
    const requestedUrls: string[] = [];
    const styleUrls: string[] = [];

    page.on('request', (req) => {
      requestedUrls.push(req.url());
    });

    await page.route('**/api/wemap/status', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Cache-Control': 'no-store' },
        body: JSON.stringify({ enabled: true }),
      });
    });

    await page.route('**/api/wemap/styles/*/style.json', async (route) => {
      const url = route.request().url();
      styleUrls.push(url);
      const isDark = url.includes('tomtom-night');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(makeMinimalGlStyle(isDark ? '#111827' : '#f4f4f5')),
      });
    });

    await page.route('**/api/wemap/geocode-2/**', async (route) => {
      const isReverse = route.request().url().includes('/reverse');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(isReverse ? { error: 'Unable to geocode' } : []),
      });
    });

    await page.route('**/api/wemap/route-api/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ paths: [] }),
      });
    });

    await gotoApp('/');

    await expect
      .poll(() =>
        styleUrls.some((u) => u.includes('/api/wemap/styles/osm-bright/style.json')),
      )
      .toBe(true);

    // Fallback notice must remain hidden in healthy proxied WeMap mode
    await expect(page.getByTestId('wemap-fallback-notice')).toBeHidden();

    // Wait briefly for map 'load' handler so theme switch triggers setStyle
    await page.waitForTimeout(300);
    const themeToggle = page.getByRole('button', {
      name: /Chế độ tối|Dark mode/i,
    });
    await themeToggle.click();

    await expect
      .poll(() =>
        styleUrls.some((u) => u.includes('/api/wemap/styles/tomtom-night/style.json')),
      )
      .toBe(true);

    await expect(page.getByTestId('wemap-fallback-notice')).toBeHidden();

    // Verify zero requests to apis.wemap.asia and zero key= query params anywhere
    const directWeMapCalls = requestedUrls.filter((u) =>
      u.includes('apis.wemap.asia'),
    );
    expect(directWeMapCalls).toEqual([]);

    const keyParamCalls = requestedUrls.filter((raw) => {
      try {
        return new URL(raw).searchParams.has('key');
      } catch {
        return /[?&]key=/i.test(raw);
      }
    });
    expect(keyParamCalls).toEqual([]);
  });

  test('upstream proxy 503 falls back cleanly to CartoDB style and shows fallback notice', async ({
    page,
    gotoApp,
  }) => {
    const cartoStyleCalls: string[] = [];
    const requestedUrls: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      requestedUrls.push(url);
      if (url.includes('basemaps.cartocdn.com/gl/') && url.endsWith('/style.json')) {
        cartoStyleCalls.push(url);
      }
    });

    await page.route('**/api/wemap/status', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Cache-Control': 'no-store' },
        body: JSON.stringify({ enabled: true }),
      });
    });

    await page.route('**/api/wemap/styles/*/style.json', async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'WEMAP_UNCONFIGURED',
          message: 'WeMap server proxy is not configured.',
        }),
      });
    });

    await gotoApp('/');

    await expect(page.getByTestId('wemap-fallback-notice')).toBeVisible({
      timeout: 15_000,
    });
    await expect.poll(() => cartoStyleCalls.length).toBeGreaterThan(0);

    const directWeMapCalls = requestedUrls.filter((u) =>
      u.includes('apis.wemap.asia'),
    );
    expect(directWeMapCalls).toEqual([]);
  });
});
