import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGeocoderProvider,
  createProxiedWeMapGeocoderProvider,
  createPublicNominatimProvider,
  fetchWeMapProxyStatus,
  getAvailableStyles,
  getWeMapStyleUrl,
  isWeMapProxyEnabled,
  PUBLIC_NOMINATIM_BASE_URL,
  resolveMapStyle,
  setWeMapProxyEnabled,
  WEMAP_PROXY_GEOCODE_BASE_URL,
  WEMAP_PROXY_STATUS_URL,
} from '@/lib/wemap/config';
import {
  createOsrmRoutingProvider,
  createProxiedWeMapRoutingProvider,
  createRoutingProvider,
  decodePolyline,
  formatOsrmManeuverInstruction,
  GH_INSTR_MAP,
  mapGraphHopperResponseToRoutes,
  mapOsrmResponseToRoutes,
  mapProfileToOsrm,
  WEMAP_PROXY_ROUTE_BASE_URL,
  type GraphHopperRouteResponse,
  type OsrmRouteResponse,
} from '@/lib/wemap/routing';

const SAMPLE_OSRM_RESPONSE: OsrmRouteResponse = {
  code: 'Ok',
  routes: [
    {
      distance: 3450.5,
      duration: 420.2,
      geometry: {
        type: 'LineString',
        coordinates: [
          [107.585, 16.463],
          [107.595, 16.468],
          [107.605, 16.472],
        ],
      },
      legs: [
        {
          distance: 3450.5,
          duration: 420.2,
          steps: [
            {
              name: 'Lê Lợi',
              distance: 800,
              duration: 90,
              maneuver: { type: 'depart', bearing_after: 45 },
              geometry: {
                type: 'LineString',
                coordinates: [
                  [107.585, 16.463],
                  [107.59, 16.466],
                ],
              },
            },
            {
              name: 'Hùng Vương',
              distance: 1500,
              duration: 180,
              maneuver: { type: 'turn', modifier: 'right', bearing_after: 135 },
              geometry: {
                type: 'LineString',
                coordinates: [
                  [107.59, 16.466],
                  [107.6, 16.47],
                ],
              },
            },
            {
              name: 'Hùng Vương',
              distance: 0,
              duration: 0,
              maneuver: { type: 'arrive', bearing_after: 135 },
              geometry: {
                type: 'LineString',
                coordinates: [[107.605, 16.472]],
              },
            },
          ],
        },
      ],
    },
  ],
};

describe('mapProfileToOsrm', () => {
  it('maps all 6 WeRouting UI vehicle buttons and aliases to public OSRM profiles', () => {
    assert.equal(mapProfileToOsrm('walking'), 'foot');
    assert.equal(mapProfileToOsrm('cycling'), 'bike');
    assert.equal(mapProfileToOsrm('driving'), 'driving');
    assert.equal(mapProfileToOsrm('motorcycle'), 'driving');
    assert.equal(mapProfileToOsrm('motorbike'), 'driving');
    assert.equal(mapProfileToOsrm('bus'), 'driving');
    assert.equal(mapProfileToOsrm('subway'), 'driving');
    assert.equal(mapProfileToOsrm(undefined), 'driving');
    assert.equal(mapProfileToOsrm('unknown-mode'), 'driving');
  });
});

describe('formatOsrmManeuverInstruction', () => {
  it('produces readable Vietnamese instructions', () => {
    assert.equal(
      formatOsrmManeuverInstruction(
        { name: 'Lê Lợi', maneuver: { type: 'depart' } },
        'vi',
      ),
      'Xuất phát trên Lê Lợi',
    );
    assert.equal(
      formatOsrmManeuverInstruction(
        { name: 'Hùng Vương', maneuver: { type: 'turn', modifier: 'right' } },
        'vi',
      ),
      'Rẽ phải vào Hùng Vương',
    );
    assert.equal(
      formatOsrmManeuverInstruction(
        { name: 'Đống Đa', maneuver: { type: 'roundabout', exit: 2 } },
        'vi',
      ),
      'Vào vòng xuyến và đi theo lối ra thứ 2 vào Đống Đa',
    );
    assert.equal(
      formatOsrmManeuverInstruction({ maneuver: { type: 'arrive' } }, 'vi'),
      'Đã đến nơi',
    );
  });

  it('produces readable English instructions', () => {
    assert.equal(
      formatOsrmManeuverInstruction(
        { name: 'Le Loi', maneuver: { type: 'depart' } },
        'en',
      ),
      'Head out on Le Loi',
    );
    assert.equal(
      formatOsrmManeuverInstruction(
        { name: 'Hung Vuong', maneuver: { type: 'turn', modifier: 'slight left' } },
        'en',
      ),
      'Turn slight left onto Hung Vuong',
    );
    assert.equal(
      formatOsrmManeuverInstruction({ maneuver: { type: 'arrive' } }, 'en'),
      'Arrive at destination',
    );
  });
});

describe('mapOsrmResponseToRoutes', () => {
  it('maps OSRM route response into WeMap Route[] contract with provider osrm', () => {
    const routes = mapOsrmResponseToRoutes(SAMPLE_OSRM_RESPONSE, 'vi');
    assert.equal(routes.length, 1);
    const [route] = routes;
    assert.equal(route.provider, 'osrm');
    assert.equal(route.distance, 3450.5);
    assert.equal(route.duration, 420.2);
    assert.equal(route.geometry.type, 'LineString');
    assert.equal(route.legs.length, 1);
    assert.equal(route.steps.length, 3);
    assert.equal(route.steps[0].streetName, 'Lê Lợi');
    assert.equal(route.steps[0].instruction, 'Xuất phát trên Lê Lợi');
    assert.equal(route.steps[1].instruction, 'Rẽ phải vào Hùng Vương');
    assert.ok(route.raw);
  });

  it('returns empty array for empty or missing routes', () => {
    assert.deepEqual(mapOsrmResponseToRoutes({ code: 'Ok', routes: [] }, 'en'), []);
    assert.deepEqual(mapOsrmResponseToRoutes({}, 'vi'), []);
  });
});

describe('createOsrmRoutingProvider', () => {
  it('builds the expected public OSRM URL and parses routes', async () => {
    let capturedUrl = '';
    let capturedSignal: AbortSignal | undefined;

    const provider = createOsrmRoutingProvider('vi', {
      fetchImpl: (async (input, init) => {
        capturedUrl = String(input);
        capturedSignal = init?.signal ?? undefined;
        return new Response(JSON.stringify(SAMPLE_OSRM_RESPONSE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    });

    const routes = await provider.getRoute(
      [
        [107.585, 16.463],
        [107.605, 16.472],
      ],
      { profile: 'cycling', language: 'en', alternatives: true },
    );

    assert.equal(routes.length, 1);
    assert.equal(routes[0].provider, 'osrm');
    assert.equal(routes[0].steps[0].instruction, 'Head out on Lê Lợi');
    assert.ok(
      capturedUrl.startsWith(
        'https://router.project-osrm.org/route/v1/bike/107.585,16.463;107.605,16.472?',
      ),
    );
    assert.ok(capturedUrl.includes('overview=full'));
    assert.ok(capturedUrl.includes('geometries=geojson'));
    assert.ok(capturedUrl.includes('steps=true'));
    assert.ok(capturedUrl.includes('alternatives=true'));
    assert.ok(!capturedUrl.includes('apis.wemap.asia'));
    assert.ok(capturedSignal instanceof AbortSignal);
  });

  it('resolves dynamic defaultLanguage callback on each getRoute call', async () => {
    let activeLang: 'vi' | 'en' = 'vi';

    const provider = createOsrmRoutingProvider(() => activeLang, {
      fetchImpl: (async () =>
        new Response(JSON.stringify(SAMPLE_OSRM_RESPONSE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch,
    });

    const viRoutes = await provider.getRoute(
      [
        [107.585, 16.463],
        [107.605, 16.472],
      ],
      { profile: 'driving' },
    );
    assert.equal(viRoutes[0].steps[0].instruction, 'Xuất phát trên Lê Lợi');
    assert.equal(viRoutes[0].steps[1].instruction, 'Rẽ phải vào Hùng Vương');

    activeLang = 'en';

    const enRoutes = await provider.getRoute(
      [
        [107.585, 16.463],
        [107.605, 16.472],
      ],
      { profile: 'driving' },
    );
    assert.equal(enRoutes[0].steps[0].instruction, 'Head out on Lê Lợi');
    assert.equal(enRoutes[0].steps[1].instruction, 'Turn right onto Hùng Vương');
  });

  it('throws descriptive errors for invalid waypoints, HTTP errors, OSRM error codes, and empty routes', async () => {
    const providerHttpErr = createOsrmRoutingProvider('vi', {
      fetchImpl: (async () =>
        new Response('Server Error', { status: 503 })) as typeof fetch,
    });

    await assert.rejects(
      () => providerHttpErr.getRoute([[107.585, 16.463]], { profile: 'driving' }),
      /at least 2/,
    );
    await assert.rejects(
      () =>
        providerHttpErr.getRoute(
          [
            [107.585, 16.463],
            [107.605, 16.472],
          ],
          { profile: 'driving' },
        ),
      /HTTP 503/,
    );

    const providerNoRoute = createOsrmRoutingProvider('vi', {
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({ code: 'NoRoute', message: 'Impossible route' }),
          { status: 200 },
        )) as typeof fetch,
    });
    await assert.rejects(
      () =>
        providerNoRoute.getRoute(
          [
            [107.585, 16.463],
            [107.605, 16.472],
          ],
          { profile: 'driving' },
        ),
      /NoRoute/,
    );

    const providerEmpty = createOsrmRoutingProvider('vi', {
      fetchImpl: (async () =>
        new Response(JSON.stringify({ code: 'Ok', routes: [] }), {
          status: 200,
        })) as typeof fetch,
    });
    await assert.rejects(
      () =>
        providerEmpty.getRoute(
          [
            [107.585, 16.463],
            [107.605, 16.472],
          ],
          { profile: 'driving' },
        ),
      /no routes/i,
    );
  });

  it('aborts and throws a timeout error when request exceeds timeoutMs', async () => {
    const provider = createOsrmRoutingProvider('vi', {
      timeoutMs: 25,
      fetchImpl: ((_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        })) as typeof fetch,
    });

    await assert.rejects(
      () =>
        provider.getRoute(
          [
            [107.585, 16.463],
            [107.605, 16.472],
          ],
          { profile: 'walking' },
        ),
      /timed out/i,
    );
  });
});

describe('fetchWeMapProxyStatus & style URL helpers', () => {
  afterEach(() => {
    setWeMapProxyEnabled(false);
  });

  it('fetches /api/wemap/status with no-store and updates runtime proxy flag', async () => {
    let capturedUrl = '';
    let capturedCache: RequestCache | undefined;

    const enabled = await fetchWeMapProxyStatus({
      fetchImpl: (async (input, init) => {
        capturedUrl = String(input);
        capturedCache = init?.cache;
        return new Response(JSON.stringify({ enabled: true }), { status: 200 });
      }) as typeof fetch,
    });

    assert.equal(capturedUrl, WEMAP_PROXY_STATUS_URL);
    assert.equal(capturedCache, 'no-store');
    assert.equal(enabled, true);
    assert.equal(isWeMapProxyEnabled(), true);

    const disabled = await fetchWeMapProxyStatus({
      fetchImpl: (async () =>
        new Response(JSON.stringify({ enabled: false }), {
          status: 200,
        })) as typeof fetch,
    });
    assert.equal(disabled, false);
    assert.equal(isWeMapProxyEnabled(), false);
  });

  it('returns false and never throws on non-OK HTTP or network failure', async () => {
    setWeMapProxyEnabled(true);
    const httpErr = await fetchWeMapProxyStatus({
      fetchImpl: (async () =>
        new Response('unavailable', { status: 503 })) as typeof fetch,
    });
    assert.equal(httpErr, false);
    assert.equal(isWeMapProxyEnabled(), false);

    setWeMapProxyEnabled(true);
    const netErr = await fetchWeMapProxyStatus({
      fetchImpl: (async () => {
        throw new Error('network down');
      }) as typeof fetch,
    });
    assert.equal(netErr, false);
    assert.equal(isWeMapProxyEnabled(), false);
  });

  it('builds absolute same-origin proxy style URLs with no wemap:// scheme', () => {
    assert.equal(
      getWeMapStyleUrl('osm-bright', 'https://atlasiq.example'),
      'https://atlasiq.example/api/wemap/styles/osm-bright/style.json',
    );
    assert.equal(
      getWeMapStyleUrl('osm bright/test', 'https://atlasiq.example/'),
      'https://atlasiq.example/api/wemap/styles/osm%20bright%2Ftest/style.json',
    );
    assert.equal(
      getWeMapStyleUrl('tomtom-night', ''),
      '/api/wemap/styles/tomtom-night/style.json',
    );

    const styles = getAvailableStyles(true, 'https://atlasiq.example');
    assert.equal(styles.length, 6);
    for (const style of styles) {
      assert.ok(
        style.url.startsWith('https://atlasiq.example/api/wemap/styles/'),
      );
      assert.ok(!style.url.includes('wemap://'));
    }

    const darkWeMap = resolveMapStyle('dark', true, 'https://atlasiq.example');
    assert.equal(darkWeMap.id, 'tomtom-night');
    assert.equal(
      darkWeMap.url,
      'https://atlasiq.example/api/wemap/styles/tomtom-night/style.json',
    );

    const lightFallback = resolveMapStyle('light', false, 'https://atlasiq.example');
    assert.equal(lightFallback.id, 'carto-light');
    assert.ok(lightFallback.url.includes('cartocdn.com'));
  });
});

describe('decodePolyline & mapGraphHopperResponseToRoutes', () => {
  it('decodes GraphHopper encoded polyline into GeoJSON [lng, lat] order', () => {
    // Classic Google/GraphHopper polyline example: (38.5, -120.2), (40.7, -120.95), (43.252, -126.453)
    const coords = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
    assert.equal(coords.length, 3);
    assert.ok(Math.abs(coords[0][0] - -120.2) < 1e-5);
    assert.ok(Math.abs(coords[0][1] - 38.5) < 1e-5);
    assert.ok(Math.abs(coords[1][0] - -120.95) < 1e-5);
    assert.ok(Math.abs(coords[1][1] - 40.7) < 1e-5);
    assert.ok(Math.abs(coords[2][0] - -126.453) < 1e-5);
    assert.ok(Math.abs(coords[2][1] - 43.252) < 1e-5);
    assert.deepEqual(decodePolyline(''), []);
  });

  it('handles truncated polyline input cleanly without NaN coordinates', () => {
    const truncated = decodePolyline('_p~iF~ps|U_ulL', 5);
    assert.equal(truncated.length, 1);
    for (const [lng, lat] of truncated) {
      assert.ok(Number.isFinite(lng));
      assert.ok(Number.isFinite(lat));
    }
    assert.ok(Math.abs(truncated[0][0] - -120.2) < 1e-5);
    assert.ok(Math.abs(truncated[0][1] - 38.5) < 1e-5);
  });

  it('maps GraphHopper paths and instructions using GH_INSTR_MAP', () => {
    const sampleGh: GraphHopperRouteResponse = {
      paths: [
        {
          distance: 1850,
          time: 245000,
          points: '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
          instructions: [
            {
              text: 'Đi thẳng trên Lê Lợi',
              distance: 800,
              time: 100000,
              sign: 0,
              heading: 90,
              street_name: 'Lê Lợi',
              interval: [0, 1],
            },
            {
              text: 'Rẽ phải vào Hùng Vương',
              distance: 1050,
              time: 145000,
              sign: 2,
              heading: 180,
              street_name: 'Hùng Vương',
              interval: [1, 2],
            },
          ],
        },
      ],
    };

    assert.equal(GH_INSTR_MAP['-3'], 'sharp-left');
    assert.equal(GH_INSTR_MAP['6'], 'roundabout');
    assert.equal(GH_INSTR_MAP['-98'], 'u-turn-left');
    assert.equal(GH_INSTR_MAP['8'], 'u-turn-right');

    const routes = mapGraphHopperResponseToRoutes(sampleGh);
    assert.equal(routes.length, 1);
    assert.equal(routes[0].provider, 'graphhopper');
    assert.equal(routes[0].distance, 1850);
    assert.equal(routes[0].duration, 245);
    assert.equal(routes[0].geometry.coordinates.length, 3);
    assert.equal(routes[0].legs.length, 1);
    assert.equal(routes[0].steps.length, 2);
    assert.equal(routes[0].steps[0].maneuver.type, 'straight');
    assert.equal(routes[0].steps[0].duration, 100);
    assert.equal(routes[0].steps[1].maneuver.type, 'right');
    assert.equal(routes[0].steps[1].streetName, 'Hùng Vương');
    assert.equal(routes[0].steps[1].geometry.coordinates.length, 2);

    assert.deepEqual(mapGraphHopperResponseToRoutes({ paths: [] }), []);
    assert.deepEqual(mapGraphHopperResponseToRoutes({}), []);
  });
});

describe('createProxiedWeMapRoutingProvider & resilient createRoutingProvider', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    setWeMapProxyEnabled(false);
    globalThis.fetch = originalFetch;
  });

  it('calls /api/wemap/route-api/route with GraphHopper params and never sends key=', async () => {
    let capturedUrl = '';
    const provider = createProxiedWeMapRoutingProvider('vi', {
      fetchImpl: (async (input) => {
        capturedUrl = String(input);
        return new Response(
          JSON.stringify({
            paths: [
              {
                distance: 1200,
                time: 180000,
                points: '_p~iF~ps|U_ulLnnqC',
                instructions: [
                  {
                    text: 'Arrive',
                    distance: 1200,
                    time: 180000,
                    sign: 4,
                    interval: [0, 1],
                  },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    const routes = await provider.getRoute(
      [
        [107.585, 16.463],
        [107.605, 16.472],
      ],
      { profile: 'motorcycle', language: 'en', alternatives: true },
    );

    assert.equal(routes.length, 1);
    assert.equal(routes[0].provider, 'graphhopper');
    assert.equal(routes[0].steps[0].maneuver.type, 'destination');
    assert.ok(capturedUrl.startsWith(`${WEMAP_PROXY_ROUTE_BASE_URL}/route?`));
    assert.ok(capturedUrl.includes('profile=motorcycle'));
    assert.ok(capturedUrl.includes('locale=en'));
    assert.ok(capturedUrl.includes('elevation=false'));
    assert.ok(capturedUrl.includes('instructions=true'));
    assert.ok(capturedUrl.includes('algorithm=alternative_route'));
    assert.ok(capturedUrl.includes('alternative_route.max_paths=3'));
    assert.ok(capturedUrl.includes('point=16.463%2C107.585'));
    assert.ok(capturedUrl.includes('point=16.472%2C107.605'));
    assert.ok(!capturedUrl.includes('key='));
    assert.ok(!capturedUrl.includes('apis.wemap.asia'));
  });

  it('rejects invalid waypoints, non-OK HTTP, empty paths, and timeouts', async () => {
    const httpErrProvider = createProxiedWeMapRoutingProvider('vi', {
      fetchImpl: (async () =>
        new Response('error', { status: 502 })) as typeof fetch,
    });
    await assert.rejects(
      () => httpErrProvider.getRoute([[107.585, 16.463]], { profile: 'driving' }),
      /at least 2/,
    );
    await assert.rejects(
      () =>
        httpErrProvider.getRoute(
          [
            [107.585, 16.463],
            [107.605, 16.472],
          ],
          { profile: 'driving' },
        ),
      /HTTP 502/,
    );

    const emptyProvider = createProxiedWeMapRoutingProvider('vi', {
      fetchImpl: (async () =>
        new Response(JSON.stringify({ paths: [] }), { status: 200 })) as typeof fetch,
    });
    await assert.rejects(
      () =>
        emptyProvider.getRoute(
          [
            [107.585, 16.463],
            [107.605, 16.472],
          ],
          { profile: 'driving' },
        ),
      /no paths/i,
    );

    const timeoutProvider = createProxiedWeMapRoutingProvider('vi', {
      timeoutMs: 25,
      fetchImpl: ((_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })) as typeof fetch,
    });
    await assert.rejects(
      () =>
        timeoutProvider.getRoute(
          [
            [107.585, 16.463],
            [107.605, 16.472],
          ],
          { profile: 'walking' },
        ),
      /timed out/i,
    );
  });

  it('falls back automatically from WeMap proxy to public OSRM when proxy fails', async () => {
    const calledUrls: string[] = [];
    globalThis.fetch = (async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.startsWith(WEMAP_PROXY_ROUTE_BASE_URL)) {
        return new Response('proxy error', { status: 503 });
      }
      return new Response(JSON.stringify(SAMPLE_OSRM_RESPONSE), { status: 200 });
    }) as typeof fetch;

    setWeMapProxyEnabled(true);
    const resilient = createRoutingProvider('vi');
    const routes = await resilient.getRoute(
      [
        [107.585, 16.463],
        [107.605, 16.472],
      ],
      { profile: 'driving' },
    );

    assert.equal(calledUrls.length, 2);
    assert.ok(calledUrls[0].startsWith(`${WEMAP_PROXY_ROUTE_BASE_URL}/route?`));
    assert.ok(calledUrls[1].includes('router.project-osrm.org'));
    assert.equal(routes[0].provider, 'osrm');
  });

  it('goes directly to OSRM when proxy is disabled', async () => {
    const calledUrls: string[] = [];
    globalThis.fetch = (async (input) => {
      calledUrls.push(String(input));
      return new Response(JSON.stringify(SAMPLE_OSRM_RESPONSE), { status: 200 });
    }) as typeof fetch;

    setWeMapProxyEnabled(false);
    const provider = createRoutingProvider('vi');
    const routes = await provider.getRoute(
      [
        [107.585, 16.463],
        [107.605, 16.472],
      ],
      { profile: 'driving' },
    );

    assert.equal(calledUrls.length, 1);
    assert.ok(calledUrls[0].includes('router.project-osrm.org'));
    assert.equal(routes[0].provider, 'osrm');
  });
});

describe('createProxiedWeMapGeocoderProvider (Nominatim jsonv2 proxy)', () => {
  it('calls /api/wemap/geocode-2 search & reverse with Nominatim jsonv2 params and zero key=', async () => {
    const seenUrls: string[] = [];
    const controller = new AbortController();

    const provider = createProxiedWeMapGeocoderProvider('vi', {
      fetchImpl: (async (input, init) => {
        const url = String(input);
        seenUrls.push(url);
        assert.equal(init?.signal, controller.signal);
        assert.ok(!url.includes('key='));
        assert.ok(!url.includes('access_token='));
        assert.ok(!url.includes('apis.wemap.asia'));
        if (url.includes('/search?')) {
          return new Response(
            JSON.stringify([
              {
                place_id: 1001,
                name: 'Đại Nội Huế',
                display_name: 'Đại Nội Huế, Phú Hậu, Thành phố Huế, Việt Nam',
                lat: '16.4698',
                lon: '107.5786',
                type: 'attraction',
                boundingbox: ['16.46', '16.48', '107.57', '107.59'],
              },
            ]),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            place_id: 2002,
            name: '12 Lê Lợi',
            display_name: '12 Lê Lợi, Vĩnh Ninh, Thành phố Huế, Việt Nam',
            lat: '16.4637',
            lon: '107.5909',
            type: 'house',
          }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    const hits = await provider.search(
      'Đại Nội',
      {
        limit: 5,
        viewbox: '107.40,16.60,107.80,16.20',
        bounded: 1,
        params: { key: 'SHOULD_NEVER_LEAK', access_token: 'SHOULD_NEVER_LEAK' },
      },
      controller.signal,
    );
    const rev = await provider.reverse(
      [107.5909, 16.4637],
      { params: { key: 'SHOULD_NEVER_LEAK', access_token: 'SHOULD_NEVER_LEAK' } },
      controller.signal,
    );

    assert.equal(seenUrls.length, 2);
    assert.ok(seenUrls[0].startsWith(`${WEMAP_PROXY_GEOCODE_BASE_URL}/search?`));
    assert.ok(seenUrls[0].includes('q=%C4%90%E1%BA%A1i+N%E1%BB%99i'));
    assert.ok(seenUrls[0].includes('format=jsonv2'));
    assert.ok(seenUrls[0].includes('limit=5'));
    assert.ok(seenUrls[0].includes('accept-language=vi'));
    assert.ok(seenUrls[0].includes('countrycodes=vn'));
    assert.ok(seenUrls[0].includes('addressdetails=1'));
    assert.ok(seenUrls[0].includes('viewbox=107.40%2C16.60%2C107.80%2C16.20'));
    assert.ok(seenUrls[0].includes('bounded=1'));

    assert.ok(seenUrls[1].startsWith(`${WEMAP_PROXY_GEOCODE_BASE_URL}/reverse?`));
    assert.ok(seenUrls[1].includes('format=jsonv2'));
    assert.ok(seenUrls[1].includes('lat=16.4637'));
    assert.ok(seenUrls[1].includes('lon=107.5909'));
    assert.ok(seenUrls[1].includes('zoom=18'));
    assert.ok(seenUrls[1].includes('addressdetails=1'));
    assert.ok(seenUrls[1].includes('accept-language=vi'));

    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, '1001');
    assert.equal(hits[0].engine, 'nominatim');
    assert.deepEqual(hits[0].center, [107.5786, 16.4698]);
    assert.deepEqual(hits[0].bbox, [107.57, 16.46, 107.59, 16.48]);
    assert.deepEqual(hits[0].place_type, ['attraction']);

    assert.equal(rev?.id, '2002');
    assert.equal(rev?.engine, 'nominatim');
    assert.equal(rev?.place_name, '12 Lê Lợi');
    assert.equal(rev?.address, '12 Lê Lợi, Vĩnh Ninh, Thành phố Huế, Việt Nam');
  });

  it('throws clean Error on non-OK HTTP responses', async () => {
    const provider = createProxiedWeMapGeocoderProvider('en', {
      fetchImpl: (async () =>
        new Response('secret upstream error', { status: 503 })) as typeof fetch,
    });
    await assert.rejects(() => provider.search('Hue'), /HTTP 503/);
    await assert.rejects(() => provider.reverse([107.59, 16.46]), /HTTP 503/);
  });
});

describe('createGeocoderProvider & createPublicNominatimProvider (tokenless)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setWeMapProxyEnabled(false);
  });

  afterEach(() => {
    setWeMapProxyEnabled(false);
    globalThis.fetch = originalFetch;
  });

  it('uses public Nominatim URLs and never calls apis.wemap.asia when tokenless', async () => {
    const seenUrls: string[] = [];
    const seenSignals: Array<AbortSignal | undefined> = [];
    const controller = new AbortController();

    globalThis.fetch = (async (input, init) => {
      const urlStr = String(input);
      seenUrls.push(urlStr);
      seenSignals.push(init?.signal ?? undefined);
      assert.ok(!urlStr.includes('apis.wemap.asia'));
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('Accept'), 'application/json');

      if (urlStr.includes('/search')) {
        return new Response(
          JSON.stringify([
            {
              place_id: 101,
              name: 'Đại Nội Huế',
              display_name: 'Đại Nội Huế, Phú Hậu, Huế, Việt Nam',
              lat: '16.4698',
              lon: '107.5786',
              type: 'attraction',
              boundingbox: ['16.46', '16.48', '107.57', '107.59'],
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          place_id: 202,
          name: 'Cửa hàng',
          display_name: '12 Lê Lợi, Vĩnh Ninh, Huế, Việt Nam',
          lat: '16.4637',
          lon: '107.5909',
          type: 'shop',
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const provider = createGeocoderProvider('vi');
    const searchResults = await provider.search('Đại Nội', {}, controller.signal);
    const reverseResult = await provider.reverse(
      [107.5909, 16.4637],
      {},
      controller.signal,
    );

    assert.equal(seenUrls.length, 2);
    assert.ok(seenUrls[0].startsWith(`${PUBLIC_NOMINATIM_BASE_URL}/search?`));
    assert.ok(seenUrls[0].includes('format=jsonv2'));
    assert.ok(seenUrls[0].includes('addressdetails=1'));
    assert.ok(seenUrls[0].includes('accept-language=vi'));
    assert.ok(seenUrls[0].includes('countrycodes=vn'));
    assert.ok(seenUrls[1].startsWith(`${PUBLIC_NOMINATIM_BASE_URL}/reverse?`));
    assert.ok(seenUrls[1].includes('format=jsonv2'));
    assert.ok(seenUrls[1].includes('addressdetails=1'));
    assert.ok(seenUrls[1].includes('accept-language=vi'));
    assert.equal(seenSignals[0], controller.signal);
    assert.equal(seenSignals[1], controller.signal);
    assert.equal(searchResults.length, 1);
    assert.equal(reverseResult?.place_name, 'Cửa hàng');
    assert.equal(reverseResult?.address, '12 Lê Lợi, Vĩnh Ninh, Huế, Việt Nam');
  });

  it('returns null when Nominatim returns item.error and throws on non-OK HTTP status', async () => {
    const errorPayloadProvider = createPublicNominatimProvider('en', {
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: 'Unable to geocode' }), {
          status: 200,
        })) as typeof fetch,
    });
    assert.equal(await errorPayloadProvider.reverse([107.59, 16.46]), null);

    const httpFailProvider = createPublicNominatimProvider('en', {
      fetchImpl: (async () =>
        new Response('Too Many Requests', { status: 429 })) as typeof fetch,
    });
    await assert.rejects(
      () => httpFailProvider.reverse([107.59, 16.46]),
      /HTTP 429/,
    );
  });
});
