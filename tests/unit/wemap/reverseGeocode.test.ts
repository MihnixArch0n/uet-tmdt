import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { GeocoderFeature, GeocoderProvider } from '@/lib/wemap/config';
import {
  clearReverseGeocodeCache,
  formatGeocoderFeatureAddress,
  REVERSE_GEOCODE_CACHE_MAX_SIZE,
  reverseGeocodeCoordinates,
} from '@/lib/wemap/reverseGeocode';

function makeFeature(overrides: Partial<GeocoderFeature> = {}): GeocoderFeature {
  return {
    id: '1',
    place_name: 'Bưu điện',
    address: '8 Hoàng Hoa Thám, Phường Vĩnh Ninh, Thành phố Huế, 530000, Việt Nam',
    center: [107.5909, 16.4637],
    place_type: ['amenity'],
    engine: 'nominatim',
    ...overrides,
  };
}

describe('formatGeocoderFeatureAddress', () => {
  it('prefers feature.address over feature.place_name and strips country and postal code', () => {
    const formatted = formatGeocoderFeatureAddress(makeFeature());
    assert.equal(formatted, '8 Hoàng Hoa Thám, Phường Vĩnh Ninh, Thành phố Huế');
  });

  it('deduplicates repeated segments and strips English Vietnam suffix', () => {
    const formatted = formatGeocoderFeatureAddress(
      makeFeature({
        address: '12 Lê Lợi, Vĩnh Ninh, vĩnh ninh, Huế, 53000, Vietnam',
      }),
    );
    assert.equal(formatted, '12 Lê Lợi, Vĩnh Ninh, Huế');
  });

  it('builds concise address from properties.address when feature.address is absent', () => {
    const formatted = formatGeocoderFeatureAddress(
      makeFeature({
        address: undefined,
        place_name: 'POI Generic Name',
        properties: {
          address: {
            house_number: '24',
            road: 'Nguyễn Huệ',
            suburb: 'Phường Vĩnh Ninh',
            city_district: 'Quận Thuận Hóa',
            city: 'Thành phố Huế',
            postcode: '530000',
            country: 'Việt Nam',
          },
        },
      }),
    );
    assert.equal(
      formatted,
      '24 Nguyễn Huệ, Phường Vĩnh Ninh, Quận Thuận Hóa, Thành phố Huế',
    );
  });

  it('falls back to feature.place_name when both address and structured properties are absent', () => {
    const formatted = formatGeocoderFeatureAddress(
      makeFeature({
        address: '   ',
        place_name: 'Cầu Trường Tiền, Việt Nam',
        properties: undefined,
      }),
    );
    assert.equal(formatted, 'Cầu Trường Tiền');
  });

  it('returns null for null/undefined/empty feature', () => {
    assert.equal(formatGeocoderFeatureAddress(null), null);
    assert.equal(formatGeocoderFeatureAddress(undefined), null);
    assert.equal(
      formatGeocoderFeatureAddress(
        makeFeature({ address: '', place_name: '', properties: {} }),
      ),
      null,
    );
  });
});

describe('reverseGeocodeCoordinates', () => {
  beforeEach(() => {
    clearReverseGeocodeCache();
  });

  it('returns fallback without calling provider for invalid coordinates', async () => {
    let calls = 0;
    const provider: GeocoderProvider = {
      search: async () => [],
      reverse: async () => {
        calls += 1;
        return makeFeature();
      },
    };

    const res = await reverseGeocodeCoordinates([999, 16.46], {
      language: 'vi',
      provider,
    });
    assert.deepEqual(res, { status: 'fallback', address: null });
    assert.equal(calls, 0);
  });

  it('caches resolved addresses by language and rounded coordinates (4 decimals)', async () => {
    let calls = 0;
    const provider: GeocoderProvider = {
      search: async () => [],
      reverse: async () => {
        calls += 1;
        return makeFeature({
          address: '12 Lê Lợi, Phường Vĩnh Ninh, Thành phố Huế, Việt Nam',
        });
      },
    };

    const first = await reverseGeocodeCoordinates([107.59091, 16.46371], {
      language: 'vi',
      provider,
    });
    const second = await reverseGeocodeCoordinates([107.59092, 16.46372], {
      language: 'vi',
      provider,
    });
    const otherLang = await reverseGeocodeCoordinates([107.59092, 16.46372], {
      language: 'en',
      provider,
    });

    assert.deepEqual(first, {
      status: 'resolved',
      address: '12 Lê Lợi, Phường Vĩnh Ninh, Thành phố Huế',
    });
    assert.deepEqual(second, first);
    assert.deepEqual(otherLang, first);
    assert.equal(calls, 2);
  });

  it('evicts the oldest cache entry when exceeding REVERSE_GEOCODE_CACHE_MAX_SIZE', async () => {
    let calls = 0;
    const provider: GeocoderProvider = {
      search: async () => [],
      reverse: async (coords) => {
        calls += 1;
        return makeFeature({ address: `Addr ${coords[0].toFixed(4)}` });
      },
    };

    for (let i = 0; i <= REVERSE_GEOCODE_CACHE_MAX_SIZE; i += 1) {
      await reverseGeocodeCoordinates([107.0 + i * 0.001, 16.46], {
        language: 'vi',
        provider,
      });
    }
    assert.equal(calls, REVERSE_GEOCODE_CACHE_MAX_SIZE + 1);

    // Entry 1 should still be cached (only entry 0 was evicted).
    await reverseGeocodeCoordinates([107.001, 16.46], {
      language: 'vi',
      provider,
    });
    assert.equal(calls, REVERSE_GEOCODE_CACHE_MAX_SIZE + 1);

    // Entry 0 was evicted so it must re-fetch.
    await reverseGeocodeCoordinates([107.0, 16.46], {
      language: 'vi',
      provider,
    });
    assert.equal(calls, REVERSE_GEOCODE_CACHE_MAX_SIZE + 2);
  });

  it('returns fallback on timeout, abort, error, or null without caching failures', async () => {
    let calls = 0;
    let shouldFail = true;

    const flakyProvider: GeocoderProvider = {
      search: async () => [],
      reverse: async () => {
        calls += 1;
        if (shouldFail) throw new Error('Network down');
        return makeFeature({ address: 'Recovered Address' });
      },
    };

    const failRes = await reverseGeocodeCoordinates([107.59, 16.46], {
      language: 'vi',
      provider: flakyProvider,
    });
    assert.deepEqual(failRes, { status: 'fallback', address: null });

    shouldFail = false;
    const okRes = await reverseGeocodeCoordinates([107.59, 16.46], {
      language: 'vi',
      provider: flakyProvider,
    });
    assert.deepEqual(okRes, {
      status: 'resolved',
      address: 'Recovered Address',
    });
    assert.equal(calls, 2);

    const slowProvider: GeocoderProvider = {
      search: async () => [],
      reverse: async () =>
        new Promise((resolve) => setTimeout(() => resolve(makeFeature()), 500)),
    };
    const timedOut = await reverseGeocodeCoordinates([107.61, 16.48], {
      language: 'vi',
      timeoutMs: 25,
      provider: slowProvider,
    });
    assert.deepEqual(timedOut, { status: 'fallback', address: null });

    const preAborted = new AbortController();
    preAborted.abort();
    const abortedRes = await reverseGeocodeCoordinates([107.62, 16.49], {
      language: 'vi',
      signal: preAborted.signal,
      provider: slowProvider,
    });
    assert.deepEqual(abortedRes, { status: 'fallback', address: null });
  });
});
