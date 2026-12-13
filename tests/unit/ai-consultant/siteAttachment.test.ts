import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSitePointWithinRegion } from '@/lib/ai/siteAttachment';
import type { RegionProperties } from '@/types/market';

const sampleBoundary: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { code: '01', name: 'Thành phố Hà Nội', level: 'province' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [105.7, 20.95],
            [105.9, 20.95],
            [105.9, 21.1],
            [105.7, 21.1],
            [105.7, 20.95],
          ],
        ],
      },
    },
  ],
};

const hanoiRegion: RegionProperties = {
  code: '01',
  name: 'Thành phố Hà Nội',
  level: 'province',
  center: [105.8, 21.02],
};

describe('isSitePointWithinRegion', () => {
  it('returns true for national overview or country tier', () => {
    assert.equal(isSitePointWithinRegion([106.7, 10.77], null, sampleBoundary), true);
    assert.equal(
      isSitePointWithinRegion(
        [106.7, 10.77],
        { code: 'VN', name: 'Việt Nam', level: 'country', center: [106, 16] },
        sampleBoundary
      ),
      true
    );
  });

  it('uses polygon containment when boundary polygon exists', () => {
    assert.equal(
      isSitePointWithinRegion([105.8, 21.02], hanoiRegion, sampleBoundary),
      true
    );
    assert.equal(
      isSitePointWithinRegion([106.66, 10.76], hanoiRegion, sampleBoundary),
      false
    );
  });

  it('falls back to radius distance check when boundary polygon is unavailable', () => {
    const wardRegion: RegionProperties = {
      code: '00004',
      name: 'Phường Ba Đình',
      level: 'ward',
      parentCode: '01',
      center: [105.838, 21.038],
    };

    // ~2km away from ward center (within 10km ward fallback radius)
    assert.equal(
      isSitePointWithinRegion([105.84, 21.04], wardRegion, null),
      true
    );
    // ~1,100km away (outside 10km ward fallback radius)
    assert.equal(
      isSitePointWithinRegion([106.66, 10.76], wardRegion, null),
      false
    );
  });

  it('returns false safely when coordinates are non-finite', () => {
    assert.equal(
      isSitePointWithinRegion([Number.NaN, 21.02], hanoiRegion, sampleBoundary),
      false
    );
    assert.equal(
      isSitePointWithinRegion(
        [105.8, 21.02],
        { ...hanoiRegion, center: [Number.POSITIVE_INFINITY, 21] },
        null
      ),
      false
    );
  });
});
