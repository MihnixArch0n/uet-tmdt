import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSitePointWithinRegion } from '@/lib/ai/siteAttachment';
import type { ProvinceBoundaryCollection, WardBoundaryCollection } from '@/types/market';

const provinceCollection: ProvinceBoundaryCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        code: '22',
        name: 'Thành phố Quảng Ninh',
        center: [107.2, 21.2],
        bbox: [106.4, 20.7, 108.1, 21.7],
        areaKm2: 6231,
        wardCount: 54,
        dataSource: 'official',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [[[106.4, 20.7], [108.1, 20.7], [108.1, 21.7], [106.4, 21.7], [106.4, 20.7]]],
      },
    },
  ],
};

const wardsCollection: WardBoundaryCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        code: '06673',
        name: 'Phường Hạ Long',
        unitType: 'Phường',
        provinceCode: '22',
        provinceName: 'Thành phố Quảng Ninh',
        areaKm2: 12.5,
        center: [107.08, 20.95],
        bbox: [107.0, 20.9, 107.2, 21.05],
        dataSource: 'official',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [[[107.0, 20.9], [107.2, 20.9], [107.2, 21.05], [107.0, 21.05], [107.0, 20.9]]],
      },
    },
  ],
};

describe('isSitePointWithinRegion', () => {
  it('checks province polygon containment accurately', () => {
    assert.equal(
      isSitePointWithinRegion([107.08, 20.95], 'province', '22', provinceCollection, wardsCollection),
      true,
    );
    assert.equal(
      isSitePointWithinRegion([105.85, 21.03], 'province', '22', provinceCollection, wardsCollection),
      false,
    );
  });

  it('checks ward polygon containment accurately', () => {
    assert.equal(
      isSitePointWithinRegion([107.08, 20.95], 'ward', '06673', provinceCollection, wardsCollection),
      true,
    );
    assert.equal(
      isSitePointWithinRegion([107.6, 21.2], 'ward', '06673', provinceCollection, wardsCollection),
      false,
    );
  });

  it('defaults to true when boundary polygons are not yet loaded', () => {
    assert.equal(isSitePointWithinRegion([107.08, 20.95], 'ward', '06673', null, null), true);
  });

  it('returns false safely for non-finite coordinates', () => {
    assert.equal(
      isSitePointWithinRegion([Number.NaN, 20.95], 'province', '22', provinceCollection, wardsCollection),
      false,
    );
  });
});
