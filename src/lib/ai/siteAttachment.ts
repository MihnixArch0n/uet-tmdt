import * as turf from '@turf/turf';
import { loadProvinceBoundary, loadWardBoundaries } from '@/lib/marketData';
import type {
  ProvinceBoundaryCollection,
  WardBoundaryCollection,
} from '@/types/market';

type TurfPolyFeature = Parameters<typeof turf.booleanPointInPolygon>[1];

export async function loadCachedBoundaryCollections(): Promise<{
  province: ProvinceBoundaryCollection | null;
  wards: WardBoundaryCollection | null;
}> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return { province: null, wards: null };
  }
  const [province, wards] = await Promise.all([
    loadProvinceBoundary().catch(() => null),
    loadWardBoundaries().catch(() => null),
  ]);
  return { province, wards };
}

function isFiniteCoordPair(coords: unknown): coords is [number, number] {
  return (
    Array.isArray(coords) &&
    coords.length >= 2 &&
    typeof coords[0] === 'number' &&
    typeof coords[1] === 'number' &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1])
  );
}

/**
 * Pure spatial containment check using @turf/turf booleanPointInPolygon.
 * Strictly expects [longitude, latitude] coordinate ordering.
 */
export function isSitePointWithinRegion(
  siteCenter: [number, number],
  regionLevel: 'province' | 'ward',
  regionCode: string,
  provinceCollection: ProvinceBoundaryCollection | null,
  wardsCollection: WardBoundaryCollection | null,
): boolean {
  if (!isFiniteCoordPair(siteCenter)) return false;

  const point = turf.point(siteCenter);

  if (regionLevel === 'ward' && wardsCollection) {
    const matched = wardsCollection.features.find(
      (f) => f.properties.code === regionCode,
    );
    if (matched) {
      try {
        return turf.booleanPointInPolygon(
          point,
          matched as unknown as TurfPolyFeature,
        );
      } catch {
        return false;
      }
    }
  }

  if (regionLevel === 'province' && provinceCollection) {
    const matched = provinceCollection.features.find(
      (f) => f.properties.code === regionCode,
    );
    if (matched) {
      try {
        return turf.booleanPointInPolygon(
          point,
          matched as unknown as TurfPolyFeature,
        );
      } catch {
        return false;
      }
    }
  }

  // Default to true when boundary polygons have not loaded yet
  return true;
}
