import * as turf from '@turf/turf';
import type { PoiCategory, PoiCollection } from '@/types/market';
import {
  SITE_EVALUATION_RADIUS_KM,
  type ConcentricSiteAnalysisResult,
  type NearestPoiMatch,
  type SiteComparisonMetricDelta,
  type SiteComparisonMetricKey,
  type SiteComparisonSummary,
} from '@/types/site-selection';

function isValidLngLat(coords: unknown): coords is [number, number] {
  return (
    Array.isArray(coords) &&
    coords.length >= 2 &&
    typeof coords[0] === 'number' &&
    typeof coords[1] === 'number' &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1]) &&
    coords[0] >= -180 &&
    coords[0] <= 180 &&
    coords[1] >= -90 &&
    coords[1] <= 90
  );
}

/**
 * Finds the nearest POI feature matching the given category from a center point.
 * Ignores features with invalid coordinates.
 */
export function findNearestPoiByCategory(
  center: [number, number],
  pois: PoiCollection | null | undefined,
  category: PoiCategory,
): NearestPoiMatch | null {
  if (!isValidLngLat(center) || !pois || !Array.isArray(pois.features)) {
    return null;
  }

  const centerPt = turf.point(center);
  let best: NearestPoiMatch | null = null;
  let minDistanceKm = Infinity;

  for (const feature of pois.features) {
    if (
      feature?.geometry?.type !== 'Point' ||
      !isValidLngLat(feature.geometry.coordinates) ||
      feature.properties?.category !== category
    ) {
      continue;
    }

    const coords: [number, number] = [
      feature.geometry.coordinates[0],
      feature.geometry.coordinates[1],
    ];
    const distKm = turf.distance(centerPt, coords, { units: 'kilometers' });
    if (!Number.isFinite(distKm) || distKm >= minDistanceKm) continue;

    minDistanceKm = distKm;
    const address = feature.properties.address?.trim();
    best = {
      id: feature.properties.id,
      name: feature.properties.name,
      category,
      coordinates: coords,
      distanceKm: Number(distKm.toFixed(3)),
      ...(address ? { address } : {}),
    };
  }

  return best;
}

const COMPARISON_METRICS: ReadonlyArray<{
  key: SiteComparisonMetricKey;
  lowerIsBetter?: boolean;
}> = [
  { key: 'suitabilityScore' },
  { key: 'estimatedPopulation' },
  { key: 'companyCount' },
  { key: 'businessDensity' },
  { key: 'roadLengthKm' },
  { key: 'logisticsHubCount' },
  { key: 'competitorCount', lowerIsBetter: true },
];

const FLOAT_TIE_EPSILON = 1e-6;

/**
 * Builds a structured metric-by-metric comparison summary between Site A and Site B.
 */
export function buildSiteComparisonSummary(
  siteA: ConcentricSiteAnalysisResult,
  siteB: ConcentricSiteAnalysisResult,
): SiteComparisonSummary {
  const metrics: SiteComparisonMetricDelta[] = COMPARISON_METRICS.map(
    ({ key, lowerIsBetter }) => {
      const valueA = siteA[key];
      const valueB = siteB[key];
      const rawDelta = valueA - valueB;
      const isTie = Math.abs(rawDelta) < FLOAT_TIE_EPSILON;
      const delta = isTie ? 0 : Number(rawDelta.toFixed(6));
      let winner: 'A' | 'B' | 'tie' = 'tie';
      if (!isTie) {
        if (lowerIsBetter) {
          winner = valueA < valueB ? 'A' : 'B';
        } else {
          winner = valueA > valueB ? 'A' : 'B';
        }
      }
      return {
        key,
        valueA,
        valueB,
        delta,
        winner,
        ...(lowerIsBetter ? { lowerIsBetter: true } : {}),
      };
    },
  );

  const excludedA = siteA.isExclusionTriggered;
  const excludedB = siteB.isExclusionTriggered;
  const rawScoreDelta = siteA.suitabilityScore - siteB.suitabilityScore;
  const scoreDelta =
    Math.abs(rawScoreDelta) < FLOAT_TIE_EPSILON ? 0 : Number(rawScoreDelta.toFixed(6));

  let overallWinner: 'A' | 'B' | 'tie';
  if (excludedA && !excludedB) {
    overallWinner = 'B';
  } else if (!excludedA && excludedB) {
    overallWinner = 'A';
  } else if (excludedA && excludedB) {
    overallWinner = 'tie';
  } else if (Math.abs(rawScoreDelta) < FLOAT_TIE_EPSILON) {
    overallWinner = 'tie';
  } else {
    overallWinner = rawScoreDelta > 0 ? 'A' : 'B';
  }

  return {
    metrics,
    scoreDelta,
    overallWinner,
    excludedA,
    excludedB,
  };
}

/**
 * Computes a combined `[minLng, minLat, maxLng, maxLat]` bounding box covering
 * both candidate sites' circular buffers.
 */
export function computeCombinedSitesBbox(
  centerA: [number, number],
  centerB: [number, number],
  radiusKm: number = SITE_EVALUATION_RADIUS_KM,
): [number, number, number, number] {
  const safeRadius =
    typeof radiusKm === 'number' && Number.isFinite(radiusKm) && radiusKm > 0
      ? radiusKm
      : SITE_EVALUATION_RADIUS_KM;
  const bufA = turf.buffer(turf.point(centerA), safeRadius, {
    units: 'kilometers',
  });
  const bufB = turf.buffer(turf.point(centerB), safeRadius, {
    units: 'kilometers',
  });
  const features = [bufA, bufB].filter(
    (f): f is NonNullable<typeof f> => Boolean(f),
  );
  return turf.bbox(turf.featureCollection(features)) as [
    number,
    number,
    number,
    number,
  ];
}
