import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as turf from '@turf/turf';
import {
  buildSiteComparisonSummary,
  computeCombinedSitesBbox,
  findNearestPoiByCategory,
} from '@/lib/siteComparison';
import {
  analyzeSiteBuffer,
  recomputeConcentricSiteScore,
} from '@/lib/spatial';
import type { PoiCategory, PoiCollection, PoiFeature } from '@/types/market';
import type { ConcentricSiteAnalysisResult } from '@/types/site-selection';

const CENTER_A: [number, number] = [107.5909, 16.4637];
const CENTER_B: [number, number] = [107.6209, 16.4837];

function makePoi(
  id: string,
  coords: [number, number],
  category: PoiCategory,
  address = 'Huế',
): PoiFeature {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: coords },
    properties: {
      id,
      name: `POI ${id}`,
      category,
      subCategory: category,
      address,
      wardCode: '19750',
      wardName: 'Phường Vĩnh Ninh',
      regionCode: '46',
      dataSource: 'official',
    },
  };
}

function makeMockSite(
  overrides: Partial<ConcentricSiteAnalysisResult> = {},
): ConcentricSiteAnalysisResult {
  return {
    center: CENTER_A,
    radiusKm: 3,
    estimatedPopulation: 50_000,
    competitorCount: 4,
    logisticsHubCount: 3,
    companyCount: 40,
    roadLengthKm: 25.5,
    roadSegmentsCount: 120,
    businessDensity: 1.41,
    suitabilityScore: 68,
    isExclusionTriggered: false,
    resolvedRegionCode: '19750',
    resolvedRegionName: 'Phường Vĩnh Ninh',
    resolvedDensity: 8000,
    rings: [
      {
        ring: 1,
        minKm: 0,
        maxKm: 1,
        areaKm2: Math.PI,
        estimatedPopulation: 10_000,
        logisticsCount: 1,
        competitorCount: 1,
        companyCount: 10,
        roadLengthKm: 5,
        roadSegmentsCount: 20,
        decayPopulationWeight: 1,
        decayBusinessWeight: 1,
        decayLogisticsWeight: 1,
        decayCompetitionWeight: 1,
      },
      {
        ring: 2,
        minKm: 1,
        maxKm: 2,
        areaKm2: 3 * Math.PI,
        estimatedPopulation: 20_000,
        logisticsCount: 1,
        competitorCount: 1,
        companyCount: 15,
        roadLengthKm: 10,
        roadSegmentsCount: 40,
        decayPopulationWeight: 0.7,
        decayBusinessWeight: 0.7,
        decayLogisticsWeight: 0.6,
        decayCompetitionWeight: 0.5,
      },
      {
        ring: 3,
        minKm: 2,
        maxKm: 3,
        areaKm2: 5 * Math.PI,
        estimatedPopulation: 20_000,
        logisticsCount: 1,
        competitorCount: 2,
        companyCount: 15,
        roadLengthKm: 10.5,
        roadSegmentsCount: 60,
        decayPopulationWeight: 0.4,
        decayBusinessWeight: 0.4,
        decayLogisticsWeight: 0.3,
        decayCompetitionWeight: 0.2,
      },
    ],
    normalized: {
      rawAdjustedPopulation: 32_000,
      rawAdjustedBusiness: 26.5,
      rawAdjustedLogistics: 1.9,
      rawAdjustedCompetition: 1.9,
      dNorm: 23.48,
      bNorm: 100,
      lNorm: 31.67,
      cNorm: 23.75,
    },
    weights: {
      population: 0.35,
      businessDensity: 0.25,
      logistics: 0.25,
      competition: 0.15,
    },
    recommendations: [],
    ...overrides,
  };
}

describe('findNearestPoiByCategory', () => {
  it('returns nearest matching POI and ignores other categories and invalid coordinates', () => {
    const nearLog = turf.destination(turf.point(CENTER_A), 0.8, 90, {
      units: 'kilometers',
    }).geometry.coordinates as [number, number];
    const farLog = turf.destination(turf.point(CENTER_A), 2.5, 90, {
      units: 'kilometers',
    }).geometry.coordinates as [number, number];
    const closestRetail = turf.destination(turf.point(CENTER_A), 0.2, 0, {
      units: 'kilometers',
    }).geometry.coordinates as [number, number];

    const pois: PoiCollection = {
      type: 'FeatureCollection',
      features: [
        makePoi('bad', [NaN, 16.46], 'logistics'),
        makePoi('ret1', closestRetail, 'retail', '1 Lê Lợi'),
        makePoi('log-far', farLog, 'logistics', 'Far Hub'),
        makePoi('log-near', nearLog, 'logistics', 'Near Hub'),
      ],
    };

    const nearestLog = findNearestPoiByCategory(CENTER_A, pois, 'logistics');
    assert.ok(nearestLog);
    assert.equal(nearestLog.id, 'log-near');
    assert.equal(nearestLog.category, 'logistics');
    assert.equal(nearestLog.address, 'Near Hub');
    assert.ok(Math.abs(nearestLog.distanceKm - 0.8) < 0.05);

    assert.equal(findNearestPoiByCategory(CENTER_A, pois, 'healthcare'), null);
    assert.equal(findNearestPoiByCategory([999, 16], pois, 'logistics'), null);
    assert.equal(findNearestPoiByCategory(CENTER_A, null, 'logistics'), null);
  });

  it('is populated by analyzeSiteBuffer and preserved by recomputeConcentricSiteScore', () => {
    const logCoords = turf.destination(turf.point(CENTER_A), 0.6, 45, {
      units: 'kilometers',
    }).geometry.coordinates as [number, number];
    const retCoords = turf.destination(turf.point(CENTER_A), 1.1, 180, {
      units: 'kilometers',
    }).geometry.coordinates as [number, number];

    const pois: PoiCollection = {
      type: 'FeatureCollection',
      features: [
        makePoi('l1', logCoords, 'logistics'),
        makePoi('r1', retCoords, 'retail'),
      ],
    };

    const result = analyzeSiteBuffer(CENTER_A, 3, pois, {
      demographics: [
        {
          code: '46',
          name: 'Huế',
          level: 'province',
          population: 1_000_000,
          areaKm2: 100,
          density: 10_000,
          households: null,
          genderRatio: null,
          ageGroups: null,
          urbanizationRate: null,
          avgMonthlyIncome: null,
          dataSource: 'official',
        },
      ],
    });
    assert.equal(result.nearestLogistics?.id, 'l1');
    assert.equal(result.nearestCompetitor?.id, 'r1');

    const recomputed = recomputeConcentricSiteScore(result, { logistics: 0.5 }, 'en');
    assert.equal(recomputed.nearestLogistics?.id, 'l1');
    assert.equal(recomputed.nearestCompetitor?.id, 'r1');
  });
});

describe('buildSiteComparisonSummary', () => {
  it('compares all 7 metrics in order and treats competitorCount as lowerIsBetter', () => {
    const siteA = makeMockSite({
      suitabilityScore: 72,
      estimatedPopulation: 60_000,
      companyCount: 50,
      businessDensity: 1.77,
      roadLengthKm: 30,
      logisticsHubCount: 4,
      competitorCount: 6,
    });
    const siteB = makeMockSite({
      center: CENTER_B,
      suitabilityScore: 65,
      estimatedPopulation: 60_000,
      companyCount: 65,
      businessDensity: 2.3,
      roadLengthKm: 30.0000001, // noise < 1e-6 -> tie
      logisticsHubCount: 2,
      competitorCount: 3,
    });

    const summary = buildSiteComparisonSummary(siteA, siteB);
    assert.deepEqual(
      summary.metrics.map((m) => m.key),
      [
        'suitabilityScore',
        'estimatedPopulation',
        'companyCount',
        'businessDensity',
        'roadLengthKm',
        'logisticsHubCount',
        'competitorCount',
      ],
    );

    const byKey = new Map(summary.metrics.map((m) => [m.key, m]));
    assert.equal(byKey.get('suitabilityScore')?.winner, 'A');
    assert.equal(byKey.get('suitabilityScore')?.delta, 7);
    assert.equal(byKey.get('estimatedPopulation')?.winner, 'tie');
    assert.equal(byKey.get('companyCount')?.winner, 'B');
    assert.equal(byKey.get('roadLengthKm')?.winner, 'tie');
    assert.equal(byKey.get('roadLengthKm')?.delta, 0);
    assert.equal(byKey.get('competitorCount')?.lowerIsBetter, true);
    assert.equal(byKey.get('competitorCount')?.winner, 'B');
    assert.equal(byKey.get('competitorCount')?.delta, 3);
    assert.equal(summary.overallWinner, 'A');
    assert.equal(summary.scoreDelta, 7);
    assert.equal(summary.excludedA, false);
    assert.equal(summary.excludedB, false);
  });

  it('overrides score comparison when one or both sites are excluded', () => {
    const excludedA = makeMockSite({
      isExclusionTriggered: true,
      suitabilityScore: 80,
    });
    const validB = makeMockSite({
      isExclusionTriggered: false,
      suitabilityScore: 20,
    });

    const res1 = buildSiteComparisonSummary(excludedA, validB);
    assert.equal(res1.overallWinner, 'B');
    assert.equal(res1.excludedA, true);
    assert.equal(res1.excludedB, false);

    const res2 = buildSiteComparisonSummary(validB, excludedA);
    assert.equal(res2.overallWinner, 'A');

    const res3 = buildSiteComparisonSummary(excludedA, { ...excludedA });
    assert.equal(res3.overallWinner, 'tie');
    assert.equal(res3.excludedA, true);
    assert.equal(res3.excludedB, true);
  });
});

describe('computeCombinedSitesBbox', () => {
  it('encloses both circular 3km buffers around Site A and Site B', () => {
    const bbox = computeCombinedSitesBbox(CENTER_A, CENTER_B, 3);
    const [minLng, minLat, maxLng, maxLat] = bbox;
    assert.equal(bbox.length, 4);
    assert.ok(minLng < CENTER_A[0] && maxLng > CENTER_B[0]);
    assert.ok(minLat < CENTER_A[1] && maxLat > CENTER_B[1]);

    // Check 3km west of A and 3km east of B are inside bbox
    const westA = turf.destination(turf.point(CENTER_A), 2.95, -90, {
      units: 'kilometers',
    }).geometry.coordinates;
    const eastB = turf.destination(turf.point(CENTER_B), 2.95, 90, {
      units: 'kilometers',
    }).geometry.coordinates;
    assert.ok(minLng <= westA[0]);
    assert.ok(maxLng >= eastB[0]);
  });
});
