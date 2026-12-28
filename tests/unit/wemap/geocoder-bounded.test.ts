import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_PROVINCE } from '@/config/province';
import {
  createBoundedHueGeocoderProvider,
  createHueRoutingGeocoderProvider,
  formatGeocoderLabel,
  isPointInProvinceBbox,
  PUBLIC_NOMINATIM_BASE_URL,
  searchHueExternalPlaces,
  setWeMapProxyEnabled,
  WEMAP_PROXY_GEOCODE_BASE_URL,
  type GeocoderFeature,
  type GeocoderProvider,
} from '@/lib/wemap/config';
import type { MarketSearchEntry } from '@/types/boundaries';

function makeFeature(overrides: Partial<GeocoderFeature> = {}): GeocoderFeature {
  return {
    id: 'feat-1',
    place_name: 'Chè Hẻm — 1 Hùng Vương, Phú Hội, Huế',
    address: 'Chè Hẻm, 1 Hùng Vương, Phường Phú Hội, Thành phố Huế, Việt Nam',
    center: [107.5909, 16.4637],
    place_type: ['amenity'],
    engine: 'nominatim',
    properties: {
      name: 'Chè Hẻm',
      display_name: 'Chè Hẻm, 1 Hùng Vương, Phường Phú Hội, Thành phố Huế, Việt Nam',
    },
    ...overrides,
  };
}

describe('wemap/config.ts — bounded Huế geocoder helpers', () => {
  it('isPointInProvinceBbox accepts Huế center, rejects Hanoi/HCMC and non-finite coords', () => {
    assert.equal(isPointInProvinceBbox(ACTIVE_PROVINCE.center), true);
    assert.equal(isPointInProvinceBbox([107.5909, 16.4637]), true); // Urban Huế
    assert.equal(isPointInProvinceBbox([105.8342, 21.0278]), false); // Hanoi
    assert.equal(isPointInProvinceBbox([106.6602, 10.7626]), false); // HCMC
    assert.equal(isPointInProvinceBbox([Number.NaN, 16.4637]), false);
    assert.equal(isPointInProvinceBbox([107.5909, Number.POSITIVE_INFINITY]), false);
    assert.equal(isPointInProvinceBbox([107.5909] as unknown as [number, number]), false);
  });

  it('formatGeocoderLabel returns clean title and subtitle without duplication or " — " pollution', () => {
    const withProps = formatGeocoderLabel(makeFeature());
    assert.equal(withProps.title, 'Chè Hẻm');
    assert.equal(
      withProps.subtitle,
      'Chè Hẻm, 1 Hùng Vương, Phường Phú Hội, Thành phố Huế, Việt Nam',
    );

    const pollutedPlaceName = formatGeocoderLabel(
      makeFeature({
        address: undefined,
        place_name: 'Quán Cà Phê Muối — 142 Đặng Thái Thân, Thuận Hoá',
        properties: {},
      }),
    );
    assert.equal(pollutedPlaceName.title, 'Quán Cà Phê Muối');
    assert.equal(pollutedPlaceName.title.includes(' — '), false);

    const sameTitleAndDisplay = formatGeocoderLabel(
      makeFeature({
        address: 'Cầu Trường Tiền',
        place_name: 'Cầu Trường Tiền',
        properties: { name: 'Cầu Trường Tiền', display_name: 'Cầu Trường Tiền' },
      }),
    );
    assert.equal(sameTitleAndDisplay.title, 'Cầu Trường Tiền');
    assert.equal(sameTitleAndDisplay.subtitle, '');
  });

  it('createBoundedHueGeocoderProvider forwards Hue bounds, filters out-of-province hits, enriches place_name, and swallows errors', async () => {
    let capturedOpts: Parameters<GeocoderProvider['search']>[1];
    const fakeInner: GeocoderProvider = {
      async search(_query, opts) {
        capturedOpts = opts;
        return [
          makeFeature({
            id: 'hue-ok',
            place_name: 'Chè Hẻm',
            address: 'Chè Hẻm, 1 Hùng Vương, Phường Phú Hội, Thành phố Huế, 530000, Việt Nam',
            center: [107.5909, 16.4637],
            properties: {
              name: 'Chè Hẻm',
              display_name:
                'Chè Hẻm, 1 Hùng Vương, Phường Phú Hội, Thành phố Huế, 530000, Việt Nam',
            },
          }),
          makeFeature({
            id: 'hanoi-out',
            place_name: 'Chè Hẻm Hà Nội',
            center: [105.8342, 21.0278],
          }),
          makeFeature({
            id: 'hcmc-out',
            place_name: 'Chè Hẻm Sài Gòn',
            center: [106.6602, 10.7626],
          }),
        ];
      },
      async reverse(coords) {
        return makeFeature({ center: coords });
      },
    };

    const bounded = createBoundedHueGeocoderProvider('vi', fakeInner);
    const results = await bounded.search('Chè Hẻm', { limit: 6 });

    assert.equal(capturedOpts?.bounded, 1);
    assert.equal(capturedOpts?.countries, 'vn');
    assert.equal(capturedOpts?.viewbox, ACTIVE_PROVINCE.bbox.join(','));
    assert.equal(capturedOpts?.language, 'vi');

    assert.equal(results.length, 1);
    assert.equal(results[0].id, 'hue-ok');
    assert.equal(
      results[0].place_name,
      'Chè Hẻm — 1 Hùng Vương, Phường Phú Hội, Thành phố Huế',
    );

    // Upstream Error and AbortError should return [] for search and null for reverse
    const errorInner: GeocoderProvider = {
      async search() {
        throw new Error('Upstream 502');
      },
      async reverse() {
        throw new Error('Reverse failed');
      },
    };
    const errorBounded = createBoundedHueGeocoderProvider('vi', errorInner);
    assert.deepEqual(await errorBounded.search('Huế'), []);
    assert.equal(await errorBounded.reverse([107.59, 16.46]), null);

    const abortInner: GeocoderProvider = {
      async search() {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      },
      async reverse() {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      },
    };
    const abortBounded = createBoundedHueGeocoderProvider('vi', abortInner);
    assert.deepEqual(await abortBounded.search('Huế'), []);
    assert.equal(await abortBounded.reverse([107.59, 16.46]), null);
  });

  it('searchHueExternalPlaces enforces min 2 chars, deduplicates nearby same-title hits, and keeps clean title/subtitle', async () => {
    let calls = 0;
    const fakeInner: GeocoderProvider = {
      async search() {
        calls += 1;
        return [
          makeFeature({
            id: 'dup-1',
            center: [107.5909, 16.4637],
            address: 'Quán Cà Phê Muối, 142 Đặng Thái Thân, Thành phố Huế, Việt Nam',
            properties: {
              name: 'Quán Cà Phê Muối',
              display_name: 'Quán Cà Phê Muối, 142 Đặng Thái Thân, Thành phố Huế, Việt Nam',
            },
          }),
          // Same normalized title within 0.0002 deg -> should deduplicate
          makeFeature({
            id: 'dup-2',
            center: [107.591, 16.4638],
            address: 'Quan Ca Phe Muoi, 142 Đặng Thái Thân, Thành phố Huế, Việt Nam',
            properties: {
              name: 'Quan Ca Phe Muoi',
              display_name: 'Quan Ca Phe Muoi, 142 Đặng Thái Thân, Thành phố Huế, Việt Nam',
            },
          }),
          // Same title but far away (> 0.0002 deg) -> keep
          makeFeature({
            id: 'far-branch',
            center: [107.605, 16.47],
            address: 'Quán Cà Phê Muối, 10 Nguyễn Lương Bằng, Thành phố Huế, Việt Nam',
            properties: {
              name: 'Quán Cà Phê Muối',
              display_name: 'Quán Cà Phê Muối, 10 Nguyễn Lương Bằng, Thành phố Huế, Việt Nam',
            },
          }),
        ];
      },
      async reverse() {
        return null;
      },
    };

    const tooShort = await searchHueExternalPlaces('a', 'vi', undefined, {
      provider: fakeInner,
    });
    assert.deepEqual(tooShort, []);
    assert.equal(calls, 0);

    const results = await searchHueExternalPlaces('Cà phê muối', 'vi', undefined, {
      provider: fakeInner,
    });
    assert.equal(calls, 1);
    assert.equal(results.length, 2);
    assert.equal(results[0].id, 'dup-1');
    assert.equal(results[0].title, 'Quán Cà Phê Muối');
    assert.equal(results[0].title.includes(' — '), false);
    assert.equal(
      results[0].subtitle,
      'Quán Cà Phê Muối, 142 Đặng Thái Thân, Thành phố Huế, Việt Nam',
    );
    assert.equal(results[1].id, 'far-branch');
  });

  it('createBoundedHueGeocoderProvider enforces strict polygon check, retries with ", Huế" when empty, and falls back on failure', async () => {
    const queriesSeen: Array<{ q: string; bounded?: number }> = [];
    const primary: GeocoderProvider = {
      async search(q, opts) {
        queriesSeen.push({ q, bounded: opts?.bounded });
        if (q === 'Aeon Mall') {
          // Simulate bounded query only returning an out-of-polygon Da Nang hit inside Hue bbox
          return [
            makeFeature({
              id: 'danang-leak',
              place_name: 'Hòa Khánh, Đà Nẵng',
              center: [108.151, 16.071],
            }),
          ];
        }
        if (q === 'Aeon Mall, Huế') {
          return [
            makeFeature({
              id: 'aeon-hue',
              place_name: 'AEON MALL Huế',
              address: 'AEON MALL Huế, 8 Võ Nguyên Giáp, Phường An Đông, Thành phố Huế, Việt Nam',
              center: [107.6062, 16.4548],
              properties: {
                name: 'AEON MALL Huế',
                display_name:
                  'AEON MALL Huế, 8 Võ Nguyên Giáp, Phường An Đông, Thành phố Huế, Việt Nam',
              },
            }),
          ];
        }
        return [];
      },
      async reverse() {
        return null;
      },
    };

    // Mock polygon check: rejects Da Nang [108.151, 16.071] even though it sits inside Hue bbox
    const strictPolygon = ([lng, lat]: [number, number]) =>
      lng < 108.1 && lat > 16.1;

    const bounded = createBoundedHueGeocoderProvider('vi', primary, {
      isInProvince: strictPolygon,
    });
    const hits = await bounded.search('Aeon Mall', { limit: 6 });

    assert.deepEqual(queriesSeen, [
      { q: 'Aeon Mall', bounded: 1 },
      { q: 'Aeon Mall, Huế', bounded: 0 },
    ]);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, 'aeon-hue');
    assert.equal(
      hits[0].place_name,
      'AEON MALL Huế — 8 Võ Nguyên Giáp, Phường An Đông, Thành phố Huế',
    );

    // Fallback provider triggers when primary throws a non-AbortError
    const failingPrimary: GeocoderProvider = {
      async search() {
        throw new Error('WeMap 503');
      },
      async reverse() {
        throw new Error('WeMap 503');
      },
    };
    const nominatimFallback: GeocoderProvider = {
      async search() {
        return [
          makeFeature({
            id: 'nom-1',
            place_name: 'Bệnh viện Trung ương Huế',
            address: 'Bệnh viện Trung ương Huế, 16 Lê Lợi, Thành phố Huế, Việt Nam',
            center: [107.5866, 16.4631],
            properties: {
              name: 'Bệnh viện Trung ương Huế',
              display_name:
                'Bệnh viện Trung ương Huế, 16 Lê Lợi, Thành phố Huế, Việt Nam',
            },
          }),
        ];
      },
      async reverse(coords) {
        return makeFeature({ id: 'rev-fb', center: coords });
      },
    };
    const withFallback = createBoundedHueGeocoderProvider('vi', failingPrimary, {
      fallbackProvider: nominatimFallback,
      isInProvince: strictPolygon,
    });
    const fbHits = await withFallback.search('Bệnh viện Trung ương', { limit: 6 });
    assert.equal(fbHits.length, 1);
    assert.equal(fbHits[0].id, 'nom-1');
    const revFb = await withFallback.reverse([107.5866, 16.4631]);
    assert.equal(revFb?.id, 'rev-fb');
  });

  it('createHueRoutingGeocoderProvider puts local 6-layer results first and appends deduplicated external Hue places', async () => {
    const localEntries: MarketSearchEntry[] = [
      {
        code: 'poi-1',
        name: 'Chợ Đông Ba',
        normalizedName: 'cho dong ba',
        entityType: 'poi',
        center: [107.5889, 16.4694],
        zoom: 15,
        subtitle: 'Phường Phú Xuân · retail',
      },
      {
        code: 'comp-1',
        name: 'Công ty TNHH Cà Phê Huế',
        normalizedName: 'cong ty tnhh ca phe hue',
        entityType: 'company',
        center: [107.592, 16.465],
        zoom: 15,
        subtitle: 'Phường Thuận Hóa',
      },
    ];

    const externalProvider: GeocoderProvider = {
      async search() {
        return [
          // Duplicate of local Chợ Đông Ba (within 0.0004 deg) -> deduplicated
          makeFeature({
            id: 'ext-dup',
            place_name: 'Chợ Đông Ba',
            address: 'Chợ Đông Ba, Trần Hưng Đạo, Thành phố Huế, Việt Nam',
            center: [107.589, 16.4695],
            properties: {
              name: 'Chợ Đông Ba',
              display_name: 'Chợ Đông Ba, Trần Hưng Đạo, Thành phố Huế, Việt Nam',
            },
          }),
          // Distinct external place not in local dataset -> kept after local results
          makeFeature({
            id: 'ext-new',
            place_name: 'Bến xe phía Bắc Huế',
            address: 'Bến xe phía Bắc Huế, 97 An Dương Vương, Thành phố Huế, Việt Nam',
            center: [107.561, 16.489],
            properties: {
              name: 'Bến xe phía Bắc Huế',
              display_name:
                'Bến xe phía Bắc Huế, 97 An Dương Vương, Thành phố Huế, Việt Nam',
            },
          }),
        ];
      },
      async reverse(coords) {
        return makeFeature({ id: 'rev-1', center: coords });
      },
    };

    const routingGeocoder = createHueRoutingGeocoderProvider('vi', {
      externalProvider,
      fallbackProvider: null,
      isInProvince: () => true,
      localSearch: async () => localEntries,
    });

    const results = await routingGeocoder.search('Chợ Đông Ba', { limit: 8 });
    assert.equal(results.length, 3);
    assert.equal(results[0].id, 'local-poi-poi-1');
    assert.equal(results[1].id, 'local-company-comp-1');
    assert.equal(results[2].id, 'ext-new');
    assert.equal(results[0].place_name, 'Chợ Đông Ba — Phường Phú Xuân · retail');
  });

  const originalFetch = globalThis.fetch;
  afterEach(() => {
    setWeMapProxyEnabled(false);
    globalThis.fetch = originalFetch;
  });

  it('createBoundedHueGeocoderProvider automatically falls back to public Nominatim when proxy is enabled and fails', async () => {
    const calledUrls: string[] = [];
    globalThis.fetch = (async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.startsWith(WEMAP_PROXY_GEOCODE_BASE_URL)) {
        return new Response('proxy down', { status: 503 });
      }
      return new Response(
        JSON.stringify([
          {
            place_id: 901,
            name: 'Cầu Trường Tiền',
            display_name: 'Cầu Trường Tiền, Phú Hội, Thành phố Huế, Việt Nam',
            lat: '16.4694',
            lon: '107.5892',
            type: 'attraction',
          },
        ]),
        { status: 200 },
      );
    }) as typeof fetch;

    setWeMapProxyEnabled(true);
    const bounded = createBoundedHueGeocoderProvider('vi', undefined, {
      isInProvince: () => true,
    });
    const hits = await bounded.search('Cầu Trường Tiền', { limit: 5 });

    assert.equal(hits.length, 1);
    assert.equal(hits[0].engine, 'nominatim');
    assert.ok(calledUrls.some((u) => u.startsWith(`${WEMAP_PROXY_GEOCODE_BASE_URL}/search?`)));
    assert.ok(calledUrls.some((u) => u.startsWith(`${PUBLIC_NOMINATIM_BASE_URL}/search?`)));
    assert.ok(calledUrls.every((u) => !u.includes('key=') && !u.includes('apis.wemap.asia')));
  });
});
