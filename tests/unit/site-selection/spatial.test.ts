import { describe, it, beforeEach, afterEach } from 'node:test';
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
import { loadPois } from '@/lib/marketData';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { SITE_SCORING_BOUNDS, SITE_WEIGHT_PRESETS } from '@/types/site-selection';
import type {
  CompanyCollection,
  CompanyFeature,
  PoiCategory,
  PoiCollection,
  PoiFeature,
  RoadCollection,
  WardBoundaryCollection,
  WardDemographicMetric,
} from '@/types/market';

const CENTER: [number, number] = [107.08, 20.95]; // Ha Long, Quang Ninh

function makeWardBox(
  code: string,
  name: string,
  minLng: number,
  minLat: number,
  maxLng: number,
  maxLat: number,
): WardBoundaryCollection['features'][number] {
  return {
    type: 'Feature',
    properties: {
      code,
      name,
      unitType: 'Phường',
      provinceCode: '22',
      provinceName: 'Thành phố Quảng Ninh',
      areaKm2: 100,
      center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2],
      bbox: [minLng, minLat, maxLng, maxLat],
      dataSource: 'official',
    },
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
  category: PoiCategory,
): PoiFeature {
  const dest = turf.destination(turf.point(CENTER), distanceKm, bearingDeg, {
    units: 'kilometers',
  });
  return {
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: dest.geometry.coordinates as [number, number],
    },
    properties: {
      id,
      name: `POI ${id}`,
      category,
      subCategory: category,
      address: 'Ha Long',
      wardCode: '06673',
      wardName: 'Phường Hạ Long',
      regionCode: '22',
      dataSource: 'official',
    },
  };
}

function makeCompanyAtDistance(
  id: string,
  distanceKm: number,
  bearingDeg: number,
): CompanyFeature {
  const dest = turf.destination(turf.point(CENTER), distanceKm, bearingDeg, {
    units: 'kilometers',
  });
  return {
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: dest.geometry.coordinates as [number, number],
    },
    properties: {
      id,
      name: `Company ${id}`,
      taxCode: `5700${id}`,
      industry: 'trade_retail',
      employeeBand: 'small',
      revenueBand: '10-50 tỷ',
      foundedYear: 2019,
      address: 'Ha Long',
      wardCode: '06673',
      wardName: 'Phường Hạ Long',
      provinceCode: '22',
      status: 'active',
      dataSource: 'mock',
    },
  };
}

function makeDemo(code: string, density: number): WardDemographicMetric {
  return {
    code,
    name: `Ward ${code}`,
    level: 'ward',
    areaKm2: 100,
    population: Math.round(density * 100),
    density,
    households: Math.round((density * 100) / 3.8),
    genderRatio: { male: 50, female: 50 },
    ageGroups: { age0To14: 23.4, age15To64: 66.1, age65Plus: 10.5 },
    urbanizationRate: 85,
    avgMonthlyIncome: 8_500_000,
    dataSource: 'mock',
  };
}

function makeRoadAcrossCenter(): RoadCollection {
  const west = turf.destination(turf.point(CENTER), 2.5, 270, { units: 'kilometers' });
  const east = turf.destination(turf.point(CENTER), 2.5, 90, { units: 'kilometers' });
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [west.geometry.coordinates, east.geometry.coordinates],
        },
        properties: {
          id: 'r-ql18',
          name: 'Quốc lộ 18',
          roadClass: 'arterial',
          wardCode: '06673',
          wardName: 'Phường Hạ Long',
          lengthKm: 5,
          lanes: 4,
          surface: 'asphalt',
          dataSource: 'mock',
        },
      },
    ],
  };
}

describe('spatial.ts — 6-layer 3-Concentric-Ring Site Scoring Engine', () => {
  beforeEach(() => {
    useSiteScoringStore.getState().clearSiteAnalysis();
    useSiteScoringStore.getState().resetWeights();
    useMapStore.getState().setLanguage('vi');
  });

  afterEach(() => {
    useSiteScoringStore.getState().clearSiteAnalysis();
    useSiteScoringStore.getState().resetWeights();
    useMapStore.getState().setLanguage('vi');
  });

  it('every preset in SITE_WEIGHT_PRESETS sums to 1.00', () => {
    for (const [presetId, weights] of Object.entries(SITE_WEIGHT_PRESETS)) {
      const sum =
        weights.population +
        weights.businessDensity +
        weights.logistics +
        weights.competition;
      assert.ok(
        Math.abs(sum - 1.0) < 1e-9,
        `Preset "${presetId}" weights sum to ${sum}, expected 1.00`,
      );
    }
  });

  it('minMaxNormalize clamps strictly within [0, 100]', () => {
    assert.equal(minMaxNormalize(0, 5_000, 120_000), 0);
    assert.equal(minMaxNormalize(5_000, 5_000, 120_000), 0);
    assert.equal(minMaxNormalize(120_000, 5_000, 120_000), 100);
    assert.equal(minMaxNormalize(999_999, 5_000, 120_000), 100);
    assert.equal(minMaxNormalize(-10, 0, 100), 0);
    assert.equal(minMaxNormalize(50, 0, 100), 50);
    assert.equal(minMaxNormalize(Number.NaN, 0, 100), 0);
  });

  it('assignPoiRing enforces mutually exclusive ring boundaries (0-1, 1-2, 2-3km)', () => {
    assert.equal(assignPoiRing(0), 1);
    assert.equal(assignPoiRing(0.5), 1);
    assert.equal(assignPoiRing(1.0), 1);
    assert.equal(assignPoiRing(1.001), 2);
    assert.equal(assignPoiRing(2.0), 2);
    assert.equal(assignPoiRing(2.001), 3);
    assert.equal(assignPoiRing(3.0), 3);
    assert.equal(assignPoiRing(3.001), null);
    assert.equal(assignPoiRing(-0.5), null);
  });

  it('enforces < 5,000 population exclusion rule (suitabilityScore === 0)', () => {
    // 9 * pi * 100 ≈ 2,827 < 5,000
    const wards: WardBoundaryCollection = {
      type: 'FeatureCollection',
      features: [makeWardBox('06673', 'Rural Ward', 106.9, 20.8, 107.2, 21.1)],
    };

    const result = analyzeSiteBuffer(CENTER, 3, null, {
      demographics: [makeDemo('06673', 100)],
      boundaries: [wards],
      poisGeoJson: {
        type: 'FeatureCollection',
        features: [makePoiAtDistance('l1', 0.4, 90, 'logistics')],
      },
      locale: 'en',
    });

    assert.equal(result.isExclusionTriggered, true);
    assert.ok(result.estimatedPopulation < 5000);
    assert.equal(result.suitabilityScore, 0);
  });

  it('returns Score = 0 without NaN for offshore coordinates outside all polygons', () => {
    const wards: WardBoundaryCollection = {
      type: 'FeatureCollection',
      features: [makeWardBox('06673', 'Ha Long', 106.9, 20.8, 107.2, 21.1)],
    };

    const result = analyzeSiteBuffer([112.0, 12.0], 3, null, {
      demographics: [makeDemo('06673', 4000)],
      boundaries: [wards],
    });

    assert.equal(result.resolvedRegionCode, null);
    assert.equal(result.estimatedPopulation, 0);
    assert.equal(result.isExclusionTriggered, true);
    assert.equal(result.suitabilityScore, 0);
    assert.ok(Number.isFinite(result.suitabilityScore));
  });

  it('computes area-overlap ring population, roadLengthKm, roadSegmentsCount, companies, and POIs', () => {
    const wards: WardBoundaryCollection = {
      type: 'FeatureCollection',
      features: [makeWardBox('06673', 'Ha Long', 106.9, 20.8, 107.2, 21.1)],
    };
    const pois: PoiCollection = {
      type: 'FeatureCollection',
      features: [
        // Ring 1 (0–1km): 2 logistics, 1 retail
        makePoiAtDistance('l1a', 0.4, 0, 'logistics'),
        makePoiAtDistance('l1b', 0.9, 90, 'logistics'),
        makePoiAtDistance('c1a', 0.8, 180, 'retail'),
        // Ring 2 (1–2km): 1 logistics, 2 retail
        makePoiAtDistance('l2a', 1.5, 45, 'logistics'),
        makePoiAtDistance('c2a', 1.2, 135, 'retail'),
        makePoiAtDistance('c2b', 1.9, 225, 'retail'),
        // Ring 3 (2–3km): 1 logistics, 1 retail
        makePoiAtDistance('l3a', 2.5, 270, 'logistics'),
        makePoiAtDistance('c3a', 2.9, 315, 'retail'),
        // Non-logistics / non-retail category ignored for scoring counts
        makePoiAtDistance('fnb1', 0.5, 30, 'fnb'),
        // Outside 3km ignored
        makePoiAtDistance('out1', 3.4, 60, 'logistics'),
      ],
    };
    const companies: CompanyCollection = {
      type: 'FeatureCollection',
      features: [
        makeCompanyAtDistance('1', 0.5, 0),
        makeCompanyAtDistance('2', 0.8, 180),
        makeCompanyAtDistance('3', 1.5, 90),
        makeCompanyAtDistance('4', 2.5, 270),
        makeCompanyAtDistance('out', 4.0, 45),
      ],
    };

    const result = analyzeSiteBuffer(CENTER, 3, pois, {
      demographics: [makeDemo('06673', 2000)],
      boundaries: [wards],
      companiesGeoJson: companies,
      roadsGeoJson: makeRoadAcrossCenter(),
      weights: SITE_WEIGHT_PRESETS.default,
    });

    assert.equal(result.isExclusionTriggered, false);
    assert.equal(result.logisticsHubCount, 4);
    assert.equal(result.competitorCount, 4);
    assert.equal(result.companyCount, 4);
    assert.equal(result.roadSegmentsCount, 1);
    assert.ok(result.roadLengthKm > 4.5 && result.roadLengthKm < 5.5);
    assert.ok(result.rings[0].roadLengthKm > 1.7 && result.rings[0].roadLengthKm < 2.3);
    assert.ok(result.rings[1].roadLengthKm > 1.7 && result.rings[1].roadLengthKm < 2.3);
    assert.ok(result.rings[2].roadLengthKm > 0.7 && result.rings[2].roadLengthKm < 1.3);
    assert.ok(result.businessDensity > 0);

    // Check raw decayed business density: (2*1.0 + 1*0.7 + 1*0.4) / (9 * pi)
    const expectedDecayedDensity = 3.1 / (Math.PI * 9);
    assert.equal(
      result.normalized.rawAdjustedBusiness,
      Number(expectedDecayedDensity.toFixed(4)),
    );
    assert.equal(
      result.normalized.bNorm,
      Number(
        (
          (expectedDecayedDensity / SITE_SCORING_BOUNDS.businessDensity.max) *
          100
        ).toFixed(2),
      ),
    );
    // Logistics: 2*1.0 + 1*0.6 + 1*0.3 = 2.9 -> lNorm = 2.9/6 * 100 = 48.33
    assert.equal(result.normalized.rawAdjustedLogistics, 2.9);
    assert.equal(result.normalized.lNorm, 48.33);
    // Competition: 1*1.0 + 2*0.5 + 1*0.2 = 2.2 -> cNorm = 2.2/8 * 100 = 27.5
    assert.equal(result.normalized.rawAdjustedCompetition, 2.2);
    assert.equal(result.normalized.cNorm, 27.5);
    // Nearest logistics & retail tracked in the single POI pass
    assert.equal(result.nearestLogistics?.id, 'l1a');
    assert.equal(result.nearestCompetitor?.id, 'c1a');
    assert.ok(result.suitabilityScore > 0 && result.suitabilityScore <= 100);
  });

  it('recomputes sensitively across presets and clamps extreme weights to [0, 100]', () => {
    const wards: WardBoundaryCollection = {
      type: 'FeatureCollection',
      features: [makeWardBox('06673', 'Ha Long', 106.9, 20.8, 107.2, 21.1)],
    };
    const pois: PoiCollection = {
      type: 'FeatureCollection',
      features: [
        makePoiAtDistance('m1', 0.4, 0, 'retail'),
        makePoiAtDistance('m2', 0.6, 60, 'retail'),
        makePoiAtDistance('m3', 0.7, 120, 'retail'),
        makePoiAtDistance('m4', 0.8, 180, 'retail'),
        makePoiAtDistance('w1', 0.5, 240, 'logistics'),
        makePoiAtDistance('w2', 0.6, 300, 'logistics'),
      ],
    };

    const base = analyzeSiteBuffer(CENTER, 3, pois, {
      demographics: [makeDemo('06673', 6000)],
      boundaries: [wards],
      companiesGeoJson: {
        type: 'FeatureCollection',
        features: [
          makeCompanyAtDistance('1', 0.4, 0),
          makeCompanyAtDistance('2', 0.5, 90),
          makeCompanyAtDistance('3', 0.6, 180),
          makeCompanyAtDistance('4', 0.7, 270),
        ],
      },
      roadsGeoJson: makeRoadAcrossCenter(),
      weights: SITE_WEIGHT_PRESETS.default,
    });

    const o2o = recomputeConcentricSiteScore(base, SITE_WEIGHT_PRESETS.o2o_showroom, 'en');
    const hub = recomputeConcentricSiteScore(base, SITE_WEIGHT_PRESETS.last_mile_logistics, 'en');
    assert.equal(o2o.normalized.bNorm, base.normalized.bNorm);
    assert.equal(hub.normalized.bNorm, base.normalized.bNorm);
    assert.notEqual(o2o.suitabilityScore, hub.suitabilityScore);

    const extremePenalty = recomputeConcentricSiteScore(base, {
      population: 0,
      businessDensity: 0,
      logistics: 0,
      competition: 1,
    });
    assert.equal(extremePenalty.suitabilityScore, 0);

    const extremePositive = recomputeConcentricSiteScore(base, {
      population: 1,
      businessDensity: 1,
      logistics: 1,
      competition: 0,
    });
    assert.equal(extremePositive.suitabilityScore, 100);
  });

  it('creates 3 valid concentric ring GeoJSON features and rejects NaN centers', () => {
    const rings = createConcentricRingsGeoJson(CENTER);
    assert.equal(rings.features.length, 3);
    assert.deepEqual(
      rings.features.map((f) => f.properties.ring),
      [3, 2, 1],
    );

    const bad = createConcentricRingsGeoJson([Number.NaN, 20.95]);
    assert.equal(bad.features.length, 0);
  });

  it('syncs useSiteScoringStore -> useMapStore.siteAnalysisResult and clamps weights', () => {
    const wards: WardBoundaryCollection = {
      type: 'FeatureCollection',
      features: [makeWardBox('06673', 'Low Density', 106.9, 20.8, 107.2, 21.1)],
    };
    const excluded = analyzeSiteBuffer(CENTER, 3, null, {
      demographics: [makeDemo('06673', 50)],
      boundaries: [wards],
      roadsGeoJson: makeRoadAcrossCenter(),
    });
    assert.equal(excluded.isExclusionTriggered, true);
    assert.equal(excluded.suitabilityScore, 0);

    useSiteScoringStore.getState().setDetailedResult(excluded);
    const summary = useMapStore.getState().siteAnalysisResult;
    assert.ok(summary);
    assert.equal(summary.totalScore, 0);
    assert.equal(summary.excludedReason, 'population_below_5000');
    assert.ok(summary.roadLengthKm > 0);

    useSiteScoringStore.getState().resetWeights();
    useSiteScoringStore.getState().setWeights({
      population: 2.5,
      businessDensity: -0.4,
      logistics: Number.NaN,
      competition: 0.45,
    });
    assert.deepEqual(useSiteScoringStore.getState().weights, {
      population: 1,
      businessDensity: 0,
      logistics: 0.25,
      competition: 0.45,
    });

    useSiteScoringStore.getState().applyPreset('o2o_showroom');
    assert.equal(useSiteScoringStore.getState().preset, 'o2o_showroom');
    assert.deepEqual(useSiteScoringStore.getState().weights, SITE_WEIGHT_PRESETS.o2o_showroom);

    useSiteScoringStore.getState().clearSiteAnalysis();
    assert.equal(useSiteScoringStore.getState().detailedResult, null);
    assert.equal(useMapStore.getState().siteAnalysisResult, null);
  });

  it('resolveLocationMarketMetrics returns fallback province density when boundaries absent', () => {
    const resolved = resolveLocationMarketMetrics(CENTER, [
      { ...makeDemo('22', 230), level: 'province' },
    ]);
    assert.equal(resolved.regionCode, '22');
    assert.equal(resolved.density, 230);
  });

  it('deduplicates concurrent cache loads and does not cache transient failures', async () => {
    clearSiteDataCache();
    const originalWindow = (globalThis as Record<string, unknown>).window;
    const originalFetch = globalThis.fetch;
    let demoCalls = 0;
    let poiCalls = 0;
    let shouldFail = true;

    (globalThis as Record<string, unknown>).window = {};
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/data/ward_demographics.json') {
        demoCalls += 1;
        if (shouldFail) return new Response(null, { status: 500 });
        return new Response(JSON.stringify([makeDemo('06673', 3840)]), {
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

      shouldFail = false;
      const [idxA, idxB, poisA, poisB] = await Promise.all([
        loadDemographicsIndex(),
        loadDemographicsIndex(),
        loadCachedPois(),
        loadCachedPois(),
      ]);

      assert.equal(idxA['06673']?.density, 3840);
      assert.equal(idxB['06673']?.density, 3840);
      assert.equal(demoCalls, 2);
      assert.equal(poiCalls, 1);
      assert.deepEqual(poisA?.features, []);
      assert.deepEqual(poisB?.features, []);
    } finally {
      clearSiteDataCache();
      globalThis.fetch = originalFetch;
      if (originalWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = originalWindow;
    }
  });

  it('evicts cache entry and recovers after a network Promise.reject', async () => {
    clearSiteDataCache();
    const originalFetch = globalThis.fetch;
    let calls = 0;

    globalThis.fetch = (async () => {
      calls += 1;
      if (calls === 1) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return Response.json({ type: 'FeatureCollection', features: [] });
    }) as typeof fetch;

    try {
      await assert.rejects(() => loadPois(), /Failed to fetch/);
      const recovered = await loadPois();
      assert.deepEqual(recovered.features, []);
      assert.equal(calls, 2);
    } finally {
      clearSiteDataCache();
      globalThis.fetch = originalFetch;
    }
  });
});
