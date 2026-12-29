import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearSiteDataCache,
  loadSiteScoringDatasets,
} from '@/lib/siteDataCache';
import { evaluateSiteAtCoordinates } from '@/lib/siteEvaluation';
import { DEFAULT_SITE_WEIGHTS } from '@/types/site-selection';
import type {
  WardBoundaryCollection,
  WardDemographicMetric,
} from '@/types/market';

const CENTER: [number, number] = [107.59, 16.46];

const VALID_WARDS: WardBoundaryCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        code: '19750',
        name: 'Phường Thuận Hóa',
        unitType: 'Phường',
        provinceCode: '46',
        provinceName: 'Thành phố Huế',
        areaKm2: 10,
        center: CENTER,
        bbox: [107.4, 16.3, 107.8, 16.6],
        dataSource: 'official',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [107.4, 16.3],
            [107.8, 16.3],
            [107.8, 16.6],
            [107.4, 16.6],
            [107.4, 16.3],
          ],
        ],
      },
    },
  ],
};

const VALID_DEMOS: WardDemographicMetric[] = [
  {
    code: '19750',
    name: 'Phường Thuận Hóa',
    level: 'ward',
    areaKm2: 10,
    population: 50_000,
    density: 5_000,
    households: 12_500,
    genderRatio: { male: 49, female: 51 },
    ageGroups: { age0To14: 22, age15To64: 68, age65Plus: 10 },
    urbanizationRate: 100,
    avgMonthlyIncome: 6_500_000,
    dataSource: 'official',
  },
];

describe('siteEvaluation.ts & siteDataCache.ts', () => {
  let originalWindow: unknown;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    clearSiteDataCache();
    originalWindow = (globalThis as Record<string, unknown>).window;
    originalFetch = globalThis.fetch;
    (globalThis as Record<string, unknown>).window = {};
  });

  afterEach(() => {
    clearSiteDataCache();
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  });

  it('returns null for non-finite coordinates without fetching datasets', async () => {
    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      return new Response(null, { status: 500 });
    }) as typeof fetch;

    const r1 = await evaluateSiteAtCoordinates([Number.NaN, 16.46], {
      weights: DEFAULT_SITE_WEIGHTS,
      locale: 'vi',
    });
    const r2 = await evaluateSiteAtCoordinates([107.59, Number.POSITIVE_INFINITY], {
      weights: DEFAULT_SITE_WEIGHTS,
      locale: 'en',
    });

    assert.equal(r1, null);
    assert.equal(r2, null);
    assert.equal(fetchCount, 0);
  });

  it('returns null when shouldCancel returns true after dataset load', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/data/wards.geojson') {
        return Response.json(VALID_WARDS);
      }
      if (url === '/data/ward_demographics.json') {
        return Response.json(VALID_DEMOS);
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const result = await evaluateSiteAtCoordinates(CENTER, {
      weights: DEFAULT_SITE_WEIGHTS,
      locale: 'en',
      shouldCancel: () => true,
    });

    assert.equal(result, null);
  });

  it('throws descriptive error when required wards dataset fails or is empty', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/data/wards.geojson') {
        return new Response(null, { status: 500 });
      }
      if (url === '/data/ward_demographics.json') {
        return Response.json(VALID_DEMOS);
      }
      return Response.json({ type: 'FeatureCollection', features: [] });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        evaluateSiteAtCoordinates(CENTER, {
          weights: DEFAULT_SITE_WEIGHTS,
          locale: 'en',
        }),
      /ward boundaries/i,
    );

    clearSiteDataCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/data/wards.geojson') {
        return Response.json({ type: 'FeatureCollection', features: [] });
      }
      if (url === '/data/ward_demographics.json') {
        return Response.json(VALID_DEMOS);
      }
      return Response.json({ type: 'FeatureCollection', features: [] });
    }) as typeof fetch;

    await assert.rejects(
      () => loadSiteScoringDatasets(),
      /ward boundaries.*empty/i,
    );
  });

  it('throws descriptive error when required ward demographics fail or are empty', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/data/wards.geojson') {
        return Response.json(VALID_WARDS);
      }
      if (url === '/data/ward_demographics.json') {
        return Promise.reject(new TypeError('Network offline'));
      }
      return Response.json({ type: 'FeatureCollection', features: [] });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        evaluateSiteAtCoordinates(CENTER, {
          weights: DEFAULT_SITE_WEIGHTS,
          locale: 'en',
        }),
      /ward demographics.*Network offline/i,
    );

    clearSiteDataCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/data/wards.geojson') {
        return Response.json(VALID_WARDS);
      }
      if (url === '/data/ward_demographics.json') {
        return Response.json([]);
      }
      return Response.json({ type: 'FeatureCollection', features: [] });
    }) as typeof fetch;

    await assert.rejects(
      () => loadSiteScoringDatasets(),
      /ward demographics.*empty/i,
    );
  });

  it('degrades gracefully when optional layers fail and never fetches search_index.json', async () => {
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === '/data/wards.geojson') {
        return Response.json(VALID_WARDS);
      }
      if (url === '/data/ward_demographics.json') {
        return Response.json(VALID_DEMOS);
      }
      return Promise.reject(new Error(`Optional layer unavailable: ${url}`));
    }) as typeof fetch;

    const datasets = await loadSiteScoringDatasets();
    assert.equal(requestedUrls.includes('/data/search_index.json'), false);
    assert.equal(datasets.poisGeoJson, null);
    assert.equal(datasets.companiesGeoJson, null);
    assert.equal(datasets.roadsGeoJson, null);
    assert.equal(datasets.provinceGeoJson, null);
    assert.equal(datasets.boundaries.length, 1);

    const result = await evaluateSiteAtCoordinates(CENTER, {
      weights: DEFAULT_SITE_WEIGHTS,
      locale: 'en',
    });
    assert.ok(result);
    assert.equal(result.isExclusionTriggered, false);
    assert.equal(result.resolvedRegionCode, '19750');
    assert.equal(result.logisticsHubCount, 0);
    assert.equal(result.companyCount, 0);
    assert.equal(result.roadSegmentsCount, 0);
    assert.ok(result.suitabilityScore > 0);
  });
});
