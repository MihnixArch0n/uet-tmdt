import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGeocoderProvider,
  createPublicNominatimProvider,
  PUBLIC_NOMINATIM_BASE_URL,
} from '@/lib/wemap/config';
import {
  createOsrmRoutingProvider,
  formatOsrmManeuverInstruction,
  mapOsrmResponseToRoutes,
  mapProfileToOsrm,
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

describe('createGeocoderProvider & createPublicNominatimProvider (tokenless)', () => {
  const originalToken = process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN;
  });

  afterEach(() => {
    if (originalToken === undefined) {
      delete process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN;
    } else {
      process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN = originalToken;
    }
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
