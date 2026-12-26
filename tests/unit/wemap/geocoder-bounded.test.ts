import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_PROVINCE } from '@/config/province';
import {
  createBoundedHueGeocoderProvider,
  formatGeocoderLabel,
  isPointInProvinceBbox,
  searchHueExternalPlaces,
  type GeocoderFeature,
  type GeocoderProvider,
} from '@/lib/wemap/config';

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
});
