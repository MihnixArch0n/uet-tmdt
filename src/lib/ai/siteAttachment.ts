import * as turf from '@turf/turf';
import { createCachedJsonLoader } from '@/lib/ai/format';
import type { RegionProperties } from '@/types/market';

/**
 * Fetches and caches provincial boundary GeoJSON for client-side containment checks.
 */
export const loadCachedBoundaryGeoJson =
  createCachedJsonLoader<GeoJSON.FeatureCollection>(
    '/data/boundaries/provinces_sample.geojson'
  );

/**
 * Pure spatial containment check using @turf/turf booleanPointInPolygon with distance fallback.
 * Strictly expects [longitude, latitude] coordinate ordering.
 */
export function isSitePointWithinRegion(
  siteCenter: [number, number],
  selectedRegion: RegionProperties | null,
  boundaryCollection: GeoJSON.FeatureCollection | null
): boolean {
  if (!selectedRegion || selectedRegion.level === 'country') {
    return true;
  }

  const point = turf.point(siteCenter);

  if (boundaryCollection && Array.isArray(boundaryCollection.features)) {
    const matchedFeature = boundaryCollection.features.find(
      (feature) => feature.properties?.code === selectedRegion.code
    );

    if (
      matchedFeature &&
      (matchedFeature.geometry.type === 'Polygon' ||
        matchedFeature.geometry.type === 'MultiPolygon')
    ) {
      return turf.booleanPointInPolygon(
        point,
        matchedFeature as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
      );
    }
  }

  if (Array.isArray(selectedRegion.center) && selectedRegion.center.length === 2) {
    const distanceKm = turf.distance(point, turf.point(selectedRegion.center), {
      units: 'kilometers',
    });
    const maxRadiusKm = selectedRegion.level === 'ward' ? 10 : 50;
    return distanceKm <= maxRadiusKm;
  }

  return false;
}
