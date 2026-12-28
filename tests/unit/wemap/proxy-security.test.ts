import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_STYLE_IDS,
  ALLOWED_TILESETS,
  WEMAP_UPSTREAM_BASE,
  buildUpstreamUrl,
  classifyAndValidateProxyPath,
  getServerWeMapToken,
  isServerWeMapEnabled,
} from '@/lib/wemap/server/proxyConfig';
import {
  containsSecret,
  redactJsonSecrets,
  redactSecrets,
  resolvePublicOrigin,
  rewriteWeMapJsonPayload,
  rewriteWeMapUrlString,
  verifySameOriginRequest,
  wemapApiRateLimiter,
  wemapTileRateLimiter,
} from '@/lib/wemap/server/proxySecurity';
import { createRateLimiter } from '@/lib/ai/rateLimit';

describe('server proxyConfig token helpers', () => {
  it('reads WEMAP_ACCESS_TOKEN and ignores NEXT_PUBLIC_WEMAP_ACCESS_TOKEN', () => {
    const prevServer = process.env.WEMAP_ACCESS_TOKEN;
    const prevPublic = process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN;
    try {
      delete process.env.WEMAP_ACCESS_TOKEN;
      process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN = 'public-token-must-be-ignored';
      assert.equal(getServerWeMapToken(), '');
      assert.equal(isServerWeMapEnabled(), false);

      process.env.WEMAP_ACCESS_TOKEN = '  server-secret-token  ';
      assert.equal(getServerWeMapToken(), 'server-secret-token');
      assert.equal(isServerWeMapEnabled(), true);
    } finally {
      if (prevServer === undefined) delete process.env.WEMAP_ACCESS_TOKEN;
      else process.env.WEMAP_ACCESS_TOKEN = prevServer;
      if (prevPublic === undefined) delete process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN;
      else process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN = prevPublic;
    }
  });
});

describe('classifyAndValidateProxyPath', () => {
  it('allows all 6 configured styles and sprite assets', () => {
    for (const styleId of ALLOWED_STYLE_IDS) {
      const styleRes = classifyAndValidateProxyPath(
        ['styles', styleId, 'style.json'],
        new URLSearchParams(),
      );
      assert.equal(styleRes.ok, true);
      if (styleRes.ok) {
        assert.equal(styleRes.kind, 'style');
        assert.equal(styleRes.tier, 'tile');
        assert.equal(styleRes.contentType, 'application/json; charset=utf-8');
        assert.match(styleRes.cacheControl, /public, max-age=300/);
      }

      for (const file of ['sprite.json', 'sprite.png', 'sprite@2x.json', 'sprite@2x.png']) {
        const spriteRes = classifyAndValidateProxyPath(
          ['styles', styleId, file],
          new URLSearchParams(),
        );
        assert.equal(spriteRes.ok, true);
        if (spriteRes.ok) {
          assert.equal(spriteRes.kind, 'sprite');
          assert.equal(spriteRes.tier, 'tile');
          assert.equal(
            spriteRes.contentType,
            file.endsWith('.png') ? 'image/png' : 'application/json; charset=utf-8',
          );
          assert.match(spriteRes.cacheControl, /max-age=86400/);
        }
      }
    }
  });

  it('allows tilejson and vector tiles for allowed tilesets only', () => {
    for (const tileset of ALLOWED_TILESETS) {
      const tj = classifyAndValidateProxyPath(
        ['data', `${tileset}.json`],
        new URLSearchParams(),
      );
      assert.equal(tj.ok, true);
      if (tj.ok) {
        assert.equal(tj.kind, 'tilejson');
        assert.equal(tj.tier, 'tile');
      }

      const tile = classifyAndValidateProxyPath(
        ['data', tileset, '14', '13092', '7465.pbf'],
        new URLSearchParams(),
      );
      assert.equal(tile.ok, true);
      if (tile.ok) {
        assert.equal(tile.kind, 'tile');
        assert.equal(tile.tier, 'tile');
        assert.equal(tile.contentType, 'application/x-protobuf');
      }
    }

    const unknownTileset = classifyAndValidateProxyPath(
      ['data', 'secret', '14', '1', '2.pbf'],
      new URLSearchParams(),
    );
    assert.equal(unknownTileset.ok, false);
    if (!unknownTileset.ok) {
      assert.equal(unknownTileset.status, 404);
      assert.equal(unknownTileset.code, 'DISALLOWED_PATH');
    }

    const badZoom = classifyAndValidateProxyPath(
      ['data', 'vietnam', '25', '1', '2.pbf'],
      new URLSearchParams(),
    );
    assert.equal(badZoom.ok, false);
    if (!badZoom.ok) assert.equal(badZoom.status, 404);

    const outOfRangeTile = classifyAndValidateProxyPath(
      ['data', 'vietnam', '0', '1', '0.pbf'],
      new URLSearchParams(),
    );
    assert.equal(outOfRangeTile.ok, false);
    if (!outOfRangeTile.ok) {
      assert.equal(outOfRangeTile.status, 404);
      assert.equal(outOfRangeTile.code, 'DISALLOWED_PATH');
    }

    const validBoundaryTile = classifyAndValidateProxyPath(
      ['data', 'vietnam', '1', '1', '1.pbf'],
      new URLSearchParams(),
    );
    assert.equal(validBoundaryTile.ok, true);
  });

  it('allows font stacks with spaces and commas and URL-encodes upstream path', () => {
    const res = classifyAndValidateProxyPath(
      ['fonts', 'Noto Sans Bold,Arial Unicode MS Bold', '0-255.pbf'],
      new URLSearchParams(),
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.kind, 'font');
      assert.equal(res.tier, 'tile');
      assert.equal(res.contentType, 'application/x-protobuf');
      const upstream = buildUpstreamUrl(res, 'TEST_KEY');
      assert.equal(
        upstream,
        `${WEMAP_UPSTREAM_BASE}/fonts/Noto%20Sans%20Bold%2CArial%20Unicode%20MS%20Bold/0-255.pbf?key=TEST_KEY`,
      );
    }
  });

  it('rejects traversal, null bytes, slashes, backslashes, and encoded traversal tokens', () => {
    const badPaths: string[][] = [
      [],
      [''],
      ['styles', '..', 'style.json'],
      ['styles', 'osm-bright', 'style.json\0.png'],
      ['styles', 'osm-bright/../../evil', 'style.json'],
      ['styles', 'osm-bright\\secret', 'style.json'],
      ['styles', 'osm-bright%2fsecret', 'style.json'],
      ['styles', 'osm-bright%5csecret', 'style.json'],
      ['styles', '%2e%2e', 'style.json'],
      ['styles', 'osm-bright%2Ejson', 'style.json'],
      ['fonts', 'Noto Sans;drop', '0-255.pbf'],
      ['geocode-1', 'search'],
      ['raster', '12', '3252', '1802.png'],
      ['https://evil.example', 'steal'],
    ];

    for (const segments of badPaths) {
      const res = classifyAndValidateProxyPath(segments, new URLSearchParams());
      assert.equal(res.ok, false, `Expected rejection for ${JSON.stringify(segments)}`);
      if (!res.ok) {
        assert.ok(res.status === 400 || res.status === 404);
      }
    }
  });

  it('validates geocode-2 search & reverse Nominatim jsonv2 allowlists and strips client key/unknown params', () => {
    const searchParams = new URLSearchParams({
      q: 'Đại Nội Huế',
      limit: '8',
      countrycodes: 'vn',
      'accept-language': 'vi',
      addressdetails: '1',
      bounded: '1',
      viewbox: '107.0,16.0,108.2,16.8',
      key: 'attacker-key',
      evil: 'inject',
    });

    const searchRes = classifyAndValidateProxyPath(
      ['geocode-2', 'search'],
      searchParams,
    );
    assert.equal(searchRes.ok, true);
    if (searchRes.ok) {
      assert.equal(searchRes.kind, 'geocode');
      assert.equal(searchRes.tier, 'api');
      assert.equal(searchRes.cacheControl, 'private, max-age=60');
      assert.equal(searchRes.query.get('format'), 'jsonv2');
      assert.equal(searchRes.query.get('q'), 'Đại Nội Huế');
      assert.equal(searchRes.query.get('limit'), '8');
      assert.equal(searchRes.query.get('countrycodes'), 'vn');
      assert.equal(searchRes.query.get('accept-language'), 'vi');
      assert.equal(searchRes.query.get('addressdetails'), '1');
      assert.equal(searchRes.query.get('bounded'), '1');
      assert.equal(searchRes.query.get('viewbox'), '107,16,108.2,16.8');
      assert.equal(searchRes.query.has('key'), false);
      assert.equal(searchRes.query.has('evil'), false);
      const upstream = new URL(buildUpstreamUrl(searchRes, 'SERVER_KEY'));
      assert.equal(upstream.searchParams.get('key'), 'SERVER_KEY');
      assert.equal(upstream.searchParams.get('q'), 'Đại Nội Huế');
      assert.equal(upstream.searchParams.get('format'), 'jsonv2');
      assert.equal(upstream.searchParams.has('evil'), false);
    }

    const searchJsonFormat = classifyAndValidateProxyPath(
      ['geocode-2', 'search'],
      new URLSearchParams({ q: 'Huế', format: 'json' }),
    );
    assert.equal(searchJsonFormat.ok, true);
    if (searchJsonFormat.ok) {
      assert.equal(searchJsonFormat.query.get('format'), 'json');
    }

    const badFormat = classifyAndValidateProxyPath(
      ['geocode-2', 'search'],
      new URLSearchParams({ q: 'Huế', format: 'xml' }),
    );
    assert.equal(badFormat.ok, false);
    if (!badFormat.ok) assert.equal(badFormat.status, 400);

    const emptySearch = classifyAndValidateProxyPath(
      ['geocode-2', 'search'],
      new URLSearchParams({ q: '   ' }),
    );
    assert.equal(emptySearch.ok, false);
    if (!emptySearch.ok) assert.equal(emptySearch.status, 400);

    const overlongSearch = classifyAndValidateProxyPath(
      ['geocode-2', 'search'],
      new URLSearchParams({ q: 'a'.repeat(201) }),
    );
    assert.equal(overlongSearch.ok, false);

    const badViewbox = classifyAndValidateProxyPath(
      ['geocode-2', 'search'],
      new URLSearchParams({ q: 'Huế', viewbox: '107.0,16.0,999,16.8' }),
    );
    assert.equal(badViewbox.ok, false);

    const badCountrycodes = classifyAndValidateProxyPath(
      ['geocode-2', 'search'],
      new URLSearchParams({ q: 'Huế', countrycodes: 'vn;drop' }),
    );
    assert.equal(badCountrycodes.ok, false);

    const reverseRes = classifyAndValidateProxyPath(
      ['geocode-2', 'reverse'],
      new URLSearchParams({
        lat: '16.4637',
        lon: '107.5909',
        zoom: '18',
        addressdetails: '1',
        'accept-language': 'vi',
        key: 'spoofed',
        extra: 'bad',
      }),
    );
    assert.equal(reverseRes.ok, true);
    if (reverseRes.ok) {
      assert.equal(reverseRes.kind, 'geocode');
      assert.equal(reverseRes.query.get('format'), 'jsonv2');
      assert.equal(reverseRes.query.get('lat'), '16.4637');
      assert.equal(reverseRes.query.get('lon'), '107.5909');
      assert.equal(reverseRes.query.get('zoom'), '18');
      assert.equal(reverseRes.query.get('addressdetails'), '1');
      assert.equal(reverseRes.query.get('accept-language'), 'vi');
      assert.equal(reverseRes.query.has('extra'), false);
      assert.equal(reverseRes.query.has('key'), false);
    }

    const badReverse = classifyAndValidateProxyPath(
      ['geocode-2', 'reverse'],
      new URLSearchParams({ lon: '999', lat: '16.46' }),
    );
    assert.equal(badReverse.ok, false);
    if (!badReverse.ok) assert.equal(badReverse.status, 400);

    const badZoom = classifyAndValidateProxyPath(
      ['geocode-2', 'reverse'],
      new URLSearchParams({ lon: '107.59', lat: '16.46', zoom: '25' }),
    );
    assert.equal(badZoom.ok, false);
    if (!badZoom.ok) assert.equal(badZoom.status, 400);
  });

  it('validates route-api/route allowlist, defaults profile to car, and strips key/unknown params', () => {
    const params = new URLSearchParams();
    params.append('point', '16.4637,107.5909');
    params.append('point', '16.4701,107.6012');
    params.set('locale', 'vi');
    params.set('elevation', 'false');
    params.set('instructions', 'true');
    params.set('algorithm', 'alternative_route');
    params.set('alternative_route.max_paths', '3');
    params.set('points_encoded', 'false');
    params.set('key', 'attacker-key');
    params.set('custom_ssrf', 'http://169.254.169.254');

    const res = classifyAndValidateProxyPath(['route-api', 'route'], params);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.kind, 'route');
      assert.equal(res.tier, 'api');
      assert.equal(res.cacheControl, 'no-store');
      assert.equal(res.query.get('profile'), 'car');
      assert.deepEqual(res.query.getAll('point'), [
        '16.4637,107.5909',
        '16.4701,107.6012',
      ]);
      assert.equal(res.query.has('key'), false);
      assert.equal(res.query.has('custom_ssrf'), false);
    }

    const onePoint = new URLSearchParams();
    onePoint.append('point', '16.4637,107.5909');
    assert.equal(
      classifyAndValidateProxyPath(['route-api', 'route'], onePoint).ok,
      false,
    );

    const elevenPoints = new URLSearchParams();
    for (let i = 0; i < 11; i++) {
      elevenPoints.append('point', `16.4${i},107.5${i}`);
    }
    assert.equal(
      classifyAndValidateProxyPath(['route-api', 'route'], elevenPoints).ok,
      false,
    );

    const badProfile = new URLSearchParams();
    badProfile.append('point', '16.4637,107.5909');
    badProfile.append('point', '16.4701,107.6012');
    badProfile.set('profile', 'teleport');
    assert.equal(
      classifyAndValidateProxyPath(['route-api', 'route'], badProfile).ok,
      false,
    );
  });
});

describe('proxySecurity helpers', () => {
  it('resolves public origin only from trusted or allowlisted forwarded headers and falls back safely', () => {
    const reqForwarded = new Request('http://internal:3000/api/wemap/styles/osm-bright/style.json', {
      headers: {
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'atlasiq.example.com:443',
      },
    });
    assert.equal(
      resolvePublicOrigin(reqForwarded, { trustForwardedHeaders: false }),
      'http://internal:3000',
    );
    assert.equal(
      resolvePublicOrigin(reqForwarded, {
        trustForwardedHeaders: false,
        allowedOriginsEnv: 'https://atlasiq.example.com',
      }),
      'https://atlasiq.example.com',
    );
    assert.equal(
      resolvePublicOrigin(reqForwarded, { trustForwardedHeaders: true }),
      'https://atlasiq.example.com',
    );

    const reqSpoofed = new Request('http://localhost:3000/api/wemap/styles/osm-bright/style.json', {
      headers: {
        'x-forwarded-proto': 'javascript',
        'x-forwarded-host': 'evil.com/path',
      },
    });
    assert.equal(
      resolvePublicOrigin(reqSpoofed, { trustForwardedHeaders: true }),
      'http://localhost:3000',
    );

    const reqLoopbackHost = new Request(
      'http://localhost:3100/api/wemap/styles/osm-bright/style.json',
      {
        headers: {
          host: '127.0.0.1:3100',
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'evil.example',
        },
      },
    );
    assert.equal(
      resolvePublicOrigin(reqLoopbackHost, { trustForwardedHeaders: false }),
      'http://127.0.0.1:3100',
    );
  });

  it('detects raw and URL-encoded secrets with containsSecret', () => {
    const secret = 'tok/en+1=2%3';
    assert.equal(containsSecret(`prefix ${secret} suffix`, secret), true);
    assert.equal(
      containsSecret(`prefix ${encodeURIComponent(secret)} suffix`, secret),
      true,
    );
    assert.equal(containsSecret('clean payload', secret), false);
    assert.equal(containsSecret('anything', ''), false);
  });

  it('enforces Same-Origin via Sec-Fetch-Site and Origin/Referer fallback plus WEMAP_ALLOWED_ORIGINS', () => {
    const expected = 'https://app.atlasiq.vn';

    const sameOriginFetch = new Request(`${expected}/api/wemap/status`, {
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    assert.equal(verifySameOriginRequest(sameOriginFetch, expected).ok, true);

    const sameOriginWithMismatch = new Request(`${expected}/api/wemap/status`, {
      headers: {
        'sec-fetch-site': 'same-origin',
        origin: 'https://evil.example',
      },
    });
    assert.equal(verifySameOriginRequest(sameOriginWithMismatch, expected).ok, false);

    for (const sfs of ['cross-site', 'same-site', 'none']) {
      const blocked = new Request(`${expected}/api/wemap/status`, {
        headers: { 'sec-fetch-site': sfs },
      });
      assert.equal(verifySameOriginRequest(blocked, expected).ok, false);
    }

    const fallbackOriginOk = new Request(`${expected}/api/wemap/status`, {
      headers: { origin: 'https://preview.atlasiq.vn' },
    });
    assert.equal(
      verifySameOriginRequest(
        fallbackOriginOk,
        expected,
        'https://preview.atlasiq.vn, https://staging.atlasiq.vn',
      ).ok,
      true,
    );

    const fallbackRefererOk = new Request(`${expected}/api/wemap/status`, {
      headers: { referer: `${expected}/map?tab=site` },
    });
    assert.equal(verifySameOriginRequest(fallbackRefererOk, expected).ok, true);

    const noHeaders = new Request(`${expected}/api/wemap/status`);
    assert.equal(verifySameOriginRequest(noHeaders, expected).ok, false);
  });

  it('rewrites WeMap v2 URLs preserving template placeholders verbatim and stripping keys', () => {
    const secret = 'my/secret+token=123';
    const origin = 'https://app.atlasiq.vn';

    assert.equal(
      rewriteWeMapUrlString(
        `https://apis.wemap.asia/v2/data/vietnam/{z}/{x}/{y}.pbf?key=${encodeURIComponent(secret)}&v=2`,
        origin,
        secret,
      ),
      `${origin}/api/wemap/data/vietnam/{z}/{x}/{y}.pbf?v=2`,
    );

    assert.equal(
      rewriteWeMapUrlString(
        `https://apis.wemap.asia/v2/fonts/{fontstack}/{range}.pbf?key=${secret}`,
        origin,
        secret,
      ),
      `${origin}/api/wemap/fonts/{fontstack}/{range}.pbf`,
    );

    const payload = {
      sprite: `https://apis.wemap.asia/v2/styles/osm-bright/sprite?key=${secret}`,
      glyphs: `https://apis.wemap.asia/v2/fonts/{fontstack}/{range}.pbf?key=${secret}`,
      sources: {
        vietnam: {
          url: `https://apis.wemap.asia/v2/data/vietnam.json?key=${secret}`,
          tiles: [`https://apis.wemap.asia/v2/data/vietnam/{z}/{x}/{y}.pbf?key=${secret}`],
        },
      },
      debug: `leaked ${secret} and ${encodeURIComponent(secret)} and ?key=otherKey`,
    };

    const rewritten = rewriteWeMapJsonPayload(payload, origin, secret) as typeof payload;
    const serialized = JSON.stringify(rewritten);
    assert.equal(serialized.includes(secret), false);
    assert.equal(serialized.includes(encodeURIComponent(secret)), false);
    assert.equal(serialized.includes('otherKey'), false);
    assert.equal(serialized.includes('apis.wemap.asia'), false);
    assert.equal(
      rewritten.glyphs,
      `${origin}/api/wemap/fonts/{fontstack}/{range}.pbf`,
    );
    assert.equal(
      rewritten.sources.vietnam.tiles[0],
      `${origin}/api/wemap/data/vietnam/{z}/{x}/{y}.pbf`,
    );
  });

  it('redacts raw secret, URL-encoded secret, and key query parameters', () => {
    const secret = 'tok/en+1=2';
    const raw = `Error fetching https://example.com?key=${encodeURIComponent(secret)}&alt=${secret}&foo=bar`;
    const redacted = redactSecrets(raw, secret);
    assert.equal(redacted.includes(secret), false);
    assert.equal(redacted.includes(encodeURIComponent(secret)), false);
    assert.match(redacted, /\?key=\[REDACTED\]/);

    const jsonRedacted = redactJsonSecrets({ msg: raw, nested: [secret] }, secret);
    const s = JSON.stringify(jsonRedacted);
    assert.equal(s.includes(secret), false);
    assert.equal(s.includes(encodeURIComponent(secret)), false);
  });

  it('configures split-tier rate limiters independently', () => {
    assert.equal(typeof wemapTileRateLimiter.check, 'function');
    assert.equal(typeof wemapApiRateLimiter.check, 'function');

    const now = 10_000;
    const tile = createRateLimiter({ limit: 3, windowMs: 60_000, now: () => now });
    const api = createRateLimiter({ limit: 1, windowMs: 60_000, now: () => now });

    assert.equal(api.check('10.0.0.1').allowed, true);
    assert.equal(api.check('10.0.0.1').allowed, false);
    // Tile limiter remains unaffected
    assert.equal(tile.check('10.0.0.1').allowed, true);
  });

  it('enforces server proxy source hygiene rules', () => {
    const repoRoot = process.cwd();
    const serverDir = path.join(repoRoot, 'src/lib/wemap/server');
    const apiDir = path.join(repoRoot, 'src/app/api/wemap');

    const collectTsFiles = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...collectTsFiles(full));
        else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
          files.push(full);
        }
      }
      return files;
    };

    const serverFiles = collectTsFiles(serverDir);
    const apiFiles = collectTsFiles(apiDir);

    assert.ok(serverFiles.length >= 2);
    assert.ok(apiFiles.length >= 2);

    const forbiddenPublicToken = ['NEXT_PUBLIC', 'WEMAP_ACCESS_TOKEN'].join('_');
    for (const file of [...serverFiles, ...apiFiles]) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        content.includes(forbiddenPublicToken),
        false,
        `Forbidden reference to ${forbiddenPublicToken} found in ${file}`,
      );
    }

    for (const file of apiFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        content.includes('apis.wemap.asia'),
        false,
        `apis.wemap.asia must only be referenced inside src/lib/wemap/server/, found in ${file}`,
      );
    }
  });
});
