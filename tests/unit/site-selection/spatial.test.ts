import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as turf from '@turf/turf';
import {
  analyzeSiteBuffer,
  assignPoiRing,
  createConcentricRingsGeoJson,
  minMaxNormalize,
  recomputeConcentricSiteScore,
  resolveLocationMarketMetrics,
} from '@/lib/spatial';
import {
  clearSiteDataCache,
  loadCachedPois,
  loadDemographicsIndex,
} from '@/lib/siteDataCache';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { SITE_WEIGHT_PRESETS } from '@/types/site-selection';
import type { DemographicMetric, EcommerceMetric, PoiCategory } from '@/types/market';

const CENTER: [number, number] = [105.79, 21.03]; // Cau Giay, Hanoi

function makeBoxPolygon(
  code: string,
  name: string,
  minLng: number,
  minLat: number,
  maxLng: number,
  maxLat: number,
  parentCode?: string
): GeoJSON.Feature<GeoJSON.Polygon> {
  return {
    type: 'Feature',
    properties: { code, name, level: parentCode ? 'district' : 'province', parentCode },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [minLng, minLat],
          [maxLng, minLat],
          [maxLng, maxLat],
          [minLng, maxLat],
          [minLng, minLat],
        ],
      ],
    },
  };
}

function makePoiAtDistance(
  id: string,
  distanceKm: number,
  bearingDeg: number,
  category: PoiCategory
): GeoJSON.Feature<GeoJSON.Point> {
  const dest = turf.destination(turf.point(CENTER), distanceKm, bearingDeg, {
    units: 'kilometers',
  });
  return {
    type: 'Feature',
    geometry: dest.geometry,
    properties: {
      id,
      name: `POI ${id}`,
      category,
      address: 'Hanoi',
      regionCode: 'VN-HN',
    },
  };
}

function makeMetrics(
  code: string,
  density: number,
  ebiScore: number
): { demo: DemographicMetric; ecom: EcommerceMetric } {
  return {
    demo: {
      code,
      population: density * 10,
      density,
      genderRatio: { male: 50, female: 50 },
      ageGroups: { under18: 22, genZ: 18, workingAge: 45, above45: 15 },
      urbanizationRate: 85,
    },
    ecom: {
      code,
      ebiScore,
      avgMonthlyIncome: 9_000_000,
      monthlyOnlineOrders: 5,
      avgOrderValue: 300_000,
      topCategories: [],
    },
  };
}

describe('spatial.ts — 3-Concentric-Ring Site Scoring Engine', () => {
  it('minMaxNormalize clamps strictly within [0, 100]', () => {
    assert.equal(minMaxNormalize(0, 5_000, 500_000), 0);
    assert.equal(minMaxNormalize(5_000, 5_000, 500_000), 0);
    assert.equal(minMaxNormalize(500_000, 5_000, 500_000), 100);
    assert.equal(minMaxNormalize(999_999, 5_000, 500_000), 100);
    assert.equal(minMaxNormalize(-10, 0, 100), 0);
    assert.equal(minMaxNormalize(50, 0, 100), 50);
    assert.equal(minMaxNormalize(Number.NaN, 0, 100), 0);
  });

  it('assignPoiRing enforces mutually exclusive ring boundaries (0-1, 1-2, 2-3km)', () => {
    assert.equal(assignPoiRing(0), 1);
    assert.equal(assignPoiRing(0.5), 1);
    assert.equal(assignPoiRing(1.0), 1);
    assert.equal(assignPoiRing(1.001), 2);
    assert.equal(assignPoiRing(1.5), 2);
    assert.equal(assignPoiRing(2.0), 2);
    assert.equal(assignPoiRing(2.001), 3);
    assert.equal(assignPoiRing(2.5), 3);
    assert.equal(assignPoiRing(3.0), 3);
    assert.equal(assignPoiRing(3.001), null);
    assert.equal(assignPoiRing(-0.5), null);
  });

  it('enforces < 5,000 population exclusion rule (suitabilityScore === 0)', () => {
    // 9 * pi * 150 ≈ 4,241 < 5,000
    const { demo, ecom } = makeMetrics('VN-RURAL', 150, 85);
    const ruralBoundary: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [makeBoxPolygon('VN-RURAL', 'Rural Area', 105.7, 20.95, 105.9, 21.1)],
    };

    const result = analyzeSiteBuffer(CENTER, 3, null, {
      demographics: [demo],
      ecommerce: [ecom],
      boundaries: [ruralBoundary],
      poisGeoJson: {
        type: 'FeatureCollection',
        features: [makePoiAtDistance('log1', 0.4, 90, 'warehouse')],
      },
      locale: 'en',
    });

    assert.equal(result.isExclusionTriggered, true);
    assert.ok(result.estimatedPopulation < 5000);
    assert.equal(result.suitabilityScore, 0);
  });

  it('triggers exclusion cleanly (Score = 0, no NaN) for offshore points outside all polygons', () => {
    const { demo, ecom } = makeMetrics('VN-HN', 25000, 87.5);
    const hnBoundary: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [makeBoxPolygon('VN-HN', 'Hanoi', 105.7, 20.95, 105.9, 21.1)],
    };

    const offshore: [number, number] = [112.0, 12.0];
    const result = analyzeSiteBuffer(offshore, 3, null, {
      demographics: [demo],
      ecommerce: [ecom],
      boundaries: [hnBoundary],
    });

    assert.equal(result.resolvedRegionCode, null);
    assert.equal(result.estimatedPopulation, 0);
    assert.equal(result.isExclusionTriggered, true);
    assert.equal(result.suitabilityScore, 0);
    assert.ok(!Number.isNaN(result.suitabilityScore));
  });

  it('applies exact ring exclusivity, distance decay, and Min-Max normalization', () => {
    const { demo, ecom } = makeMetrics('VN-HN', 10_000, 80);
    const hnBoundary: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [makeBoxPolygon('VN-HN', 'Hanoi', 105.7, 20.95, 105.9, 21.1)],
    };

    const pois: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        // Ring 1 (<= 1km): 2 logistics (1.0 decay each), 1 retail (1.0 decay)
        makePoiAtDistance('l1a', 0.4, 0, 'post_office'),
        makePoiAtDistance('l1b', 0.99, 90, 'warehouse'),
        makePoiAtDistance('c1a', 0.8, 180, 'mall'),
        // Ring 2 (1-2km): 1 logistics (0.6 decay), 2 retail (0.5 decay each)
        makePoiAtDistance('l2a', 1.5, 45, 'logistics_hub'),
        makePoiAtDistance('c2a', 1.2, 135, 'supermarket'),
        makePoiAtDistance('c2b', 1.99, 225, 'supermarket'),
        // Ring 3 (2-3km): 1 logistics (0.3 decay), 1 retail (0.2 decay)
        makePoiAtDistance('l3a', 2.5, 270, 'post_office'),
        makePoiAtDistance('c3a', 2.95, 315, 'mall'),
        // Outside 3km: must be ignored
        makePoiAtDistance('out1', 3.2, 60, 'warehouse'),
        makePoiAtDistance('out2', 4.5, 120, 'mall'),
      ],
    };

    const result = analyzeSiteBuffer(CENTER, 3, pois, {
      demographics: [demo],
      ecommerce: [ecom],
      boundaries: [hnBoundary],
      weights: SITE_WEIGHT_PRESETS.default,
    });

    assert.equal(result.isExclusionTriggered, false);
    assert.equal(result.logisticsHubCount, 4);
    assert.equal(result.competitorCount, 4);

    // Check per-ring non-double-counted counts
    assert.equal(result.rings[0].logisticsCount, 2);
    assert.equal(result.rings[0].competitorCount, 1);
    assert.equal(result.rings[1].logisticsCount, 1);
    assert.equal(result.rings[1].competitorCount, 2);
    assert.equal(result.rings[2].logisticsCount, 1);
    assert.equal(result.rings[2].competitorCount, 1);

    // Check exact decayed values:
    // L_adj = 2*1.0 + 1*0.6 + 1*0.3 = 2.9 -> lNorm = (2.9 / 25) * 100 = 11.6
    // C_adj = 1*1.0 + 2*0.5 + 1*0.2 = 2.2 -> cNorm = (2.2 / 20) * 100 = 11.0
    assert.equal(result.normalized.rawAdjustedLogistics, 2.9);
    assert.equal(result.normalized.rawAdjustedCompetition, 2.2);
    assert.equal(result.normalized.lNorm, 11.6);
    assert.equal(result.normalized.cNorm, 11);
    assert.equal(result.normalized.eNorm, 80);

    // Pop decay: (1*pi*1.0 + 3*pi*0.7 + 5*pi*0.4) * 10000 = 5.2 * pi * 10000 ≈ 163362.82
    const expectedPopAdj = (Math.PI * 1 + 3 * Math.PI * 0.7 + 5 * Math.PI * 0.4) * 10_000;
    const expectedDNorm = ((expectedPopAdj - 5_000) / (500_000 - 5_000)) * 100;
    const expectedScore = Math.round(
      0.35 * expectedDNorm + 0.35 * 80 + 0.30 * 11.6 - 0.20 * 11
    );
    assert.equal(result.suitabilityScore, expectedScore);
  });

  it('recomputes score sensitively across presets and clamps extreme weights to [0, 100]', () => {
    const { demo, ecom } = makeMetrics('VN-SG', 22_000, 91.1);
    const sgBoundary: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [makeBoxPolygon('VN-SG', 'HCMC', 105.7, 20.95, 105.9, 21.1)],
    };

    const pois: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        makePoiAtDistance('m1', 0.4, 0, 'mall'),
        makePoiAtDistance('m2', 0.6, 60, 'mall'),
        makePoiAtDistance('m3', 0.7, 120, 'supermarket'),
        makePoiAtDistance('m4', 0.8, 180, 'supermarket'),
        makePoiAtDistance('w1', 0.5, 240, 'warehouse'),
      ],
    };

    const base = analyzeSiteBuffer(CENTER, 3, pois, {
      demographics: [demo],
      ecommerce: [ecom],
      boundaries: [sgBoundary],
      weights: SITE_WEIGHT_PRESETS.default,
    });

    const o2o = recomputeConcentricSiteScore(
      base,
      SITE_WEIGHT_PRESETS.o2o_showroom,
      'en'
    );
    const hub = recomputeConcentricSiteScore(
      base,
      SITE_WEIGHT_PRESETS.last_mile_logistics,
      'en'
    );

    // Logistics preset penalizes competition much less (0.05 vs 0.25)
    assert.notEqual(o2o.suitabilityScore, hub.suitabilityScore);

    // Zero positive weights + high competition penalty must clamp cleanly to 0
    const extremePenalty = recomputeConcentricSiteScore(base, {
      population: 0,
      ebi: 0,
      logistics: 0,
      competition: 1,
    });
    assert.equal(extremePenalty.suitabilityScore, 0);
    assert.equal(extremePenalty.isExclusionTriggered, false);

    // Max positive weights + zero penalty must clamp cleanly to 100
    const extremePositive = recomputeConcentricSiteScore(base, {
      population: 1,
      ebi: 1,
      logistics: 1,
      competition: 0,
    });
    assert.equal(extremePositive.suitabilityScore, 100);
  });

  it('creates 3 valid concentric ring GeoJSON features', () => {
    const rings = createConcentricRingsGeoJson(CENTER);
    assert.equal(rings.type, 'FeatureCollection');
    assert.equal(rings.features.length, 3);
    assert.deepEqual(
      rings.features.map((f) => f.properties?.ring),
      [3, 2, 1]
    );
  });

  it('keeps excluded sites at Score = 0 across weight changes and syncs useSiteScoringStore -> useMapStore', () => {
    const { demo, ecom } = makeMetrics('VN-LOW', 120, 95);
    const lowBoundary: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [makeBoxPolygon('VN-LOW', 'Low Density', 105.7, 20.95, 105.9, 21.1)],
    };

    const excluded = analyzeSiteBuffer(CENTER, 3, null, {
      demographics: [demo],
      ecommerce: [ecom],
      boundaries: [lowBoundary],
    });
    assert.equal(excluded.isExclusionTriggered, true);
    assert.equal(excluded.suitabilityScore, 0);

    const boosted = recomputeConcentricSiteScore(excluded, {
      population: 1,
      ebi: 1,
      logistics: 1,
      competition: 0,
    });
    assert.equal(boosted.suitabilityScore, 0);

    useSiteScoringStore.getState().setDetailedResult(boosted);
    assert.equal(useSiteScoringStore.getState().detailedResult?.suitabilityScore, 0);
    assert.equal(useMapStore.getState().lastSiteAnalysis?.suitabilityScore, 0);
    assert.deepEqual(useMapStore.getState().lastSiteAnalysis?.center, CENTER);

    useSiteScoringStore.getState().setPreset('o2o_showroom');
    assert.equal(useSiteScoringStore.getState().preset, 'o2o_showroom');
    assert.deepEqual(
      useSiteScoringStore.getState().weights,
      SITE_WEIGHT_PRESETS.o2o_showroom
    );

    useSiteScoringStore.getState().clearSiteAnalysis();
    assert.equal(useSiteScoringStore.getState().detailedResult, null);
    assert.equal(useMapStore.getState().lastSiteAnalysis, null);
  });

  it('guards against cyclic parentCode chains, non-finite coordinates, and malformed POIs', () => {
    const cyclicBoundaries: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        makeBoxPolygon('A', 'Zone A', 105.7, 20.95, 105.9, 21.1, 'B'),
        makeBoxPolygon('B', 'Zone B', 105.7, 20.95, 105.9, 21.1, 'A'),
      ],
    };

    const resolved = resolveLocationMarketMetrics(CENTER, [], [], [cyclicBoundaries]);
    assert.equal(resolved.regionCode, 'A');
    assert.equal(resolved.density, 0);
    assert.equal(resolved.ebiScore, null);

    const badRings = createConcentricRingsGeoJson([Number.NaN, 21.03]);
    assert.equal(badRings.features.length, 0);

    const badCenterResult = analyzeSiteBuffer([Number.NaN, 21.03], 3, {
      type: 'FeatureCollection',
      features: [makePoiAtDistance('w1', 0.5, 0, 'warehouse')],
    });
    assert.equal(badCenterResult.isExclusionTriggered, true);
    assert.equal(badCenterResult.suitabilityScore, 0);
    assert.deepEqual(badCenterResult.center, [0, 0]);

    const { demo, ecom } = makeMetrics('VN-HN', 10_000, 80);
    const hnBoundary: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [makeBoxPolygon('VN-HN', 'Hanoi', 105.7, 20.95, 105.9, 21.1)],
    };
    const dirtyPois: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [Number.NaN, 21.03] },
          properties: { id: 'bad', name: 'Bad POI', category: 'warehouse', address: '', regionCode: 'VN-HN' },
        },
        makePoiAtDistance('good', 0.5, 0, 'warehouse'),
      ],
    };
    const dirtyRes = analyzeSiteBuffer(CENTER, 3, dirtyPois, {
      demographics: [demo],
      ecommerce: [ecom],
      boundaries: [hnBoundary],
    });
    assert.equal(dirtyRes.logisticsHubCount, 1);
    assert.ok(Number.isFinite(dirtyRes.suitabilityScore));
  });

  it('clamps out-of-range weights and ignores NaN in useSiteScoringStore.setWeights', () => {
    useSiteScoringStore.getState().resetWeights();
    useSiteScoringStore.getState().setWeights({
      population: 2.5,
      ebi: -0.4,
      logistics: Number.NaN,
      competition: 0.45,
    });
    assert.deepEqual(useSiteScoringStore.getState().weights, {
      population: 1,
      ebi: 0,
      logistics: 0.3,
      competition: 0.45,
    });
    useSiteScoringStore.getState().resetWeights();
  });

  it('deduplicates concurrent cache loads and does not cache transient fetch failures', async () => {
    clearSiteDataCache();
    const originalWindow = (globalThis as Record<string, unknown>).window;
    const originalFetch = globalThis.fetch;
    let demoCalls = 0;
    let poiCalls = 0;
    let shouldFailDemo = true;

    (globalThis as Record<string, unknown>).window = {};
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/data/demographics.json') {
        demoCalls += 1;
        if (shouldFailDemo) {
          return new Response(null, { status: 500 });
        }
        return new Response(JSON.stringify([{ code: 'VN-HN', population: 8500000, density: 2500 }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/data/pois.geojson') {
        poiCalls += 1;
        return new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    try {
      const failedIdx = await loadDemographicsIndex();
      assert.deepEqual(failedIdx, {});

      shouldFailDemo = false;
      const [idxA, idxB, poisA, poisB] = await Promise.all([
        loadDemographicsIndex(),
        loadDemographicsIndex(),
        loadCachedPois(),
        loadCachedPois(),
      ]);

      assert.equal(idxA['VN-HN']?.population, 8500000);
      assert.equal(idxB['VN-HN']?.population, 8500000);
      assert.equal(demoCalls, 2); // 1 failed + 1 deduped retry
      assert.equal(poiCalls, 1); // deduped concurrent calls
      assert.deepEqual(poisA?.features, []);
      assert.deepEqual(poisB?.features, []);
    } finally {
      clearSiteDataCache();
      globalThis.fetch = originalFetch;
      if (originalWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = originalWindow;
      }
    }
  });
});
