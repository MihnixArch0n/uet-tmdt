import * as turf from '@turf/turf';
import type { SiteEvaluationContext } from '@/types/ai-consultant';
import type { RegionProperties, SiteAnalysisResult } from '@/types/market';

let cachedBoundaryGeoJson: GeoJSON.FeatureCollection | null = null;
let boundaryFetchPromise: Promise<GeoJSON.FeatureCollection | null> | null = null;

/**
 * Fetches and caches provincial boundary GeoJSON for client-side containment checks.
 */
export async function loadCachedBoundaryGeoJson(): Promise<GeoJSON.FeatureCollection | null> {
  if (typeof window === 'undefined') return null;
  if (cachedBoundaryGeoJson) return cachedBoundaryGeoJson;
  if (!boundaryFetchPromise) {
    boundaryFetchPromise = fetch('/data/boundaries/provinces_sample.geojson')
      .then((res) => (res.ok ? (res.json() as Promise<GeoJSON.FeatureCollection>) : null))
      .then((data) => {
        cachedBoundaryGeoJson = data;
        return data;
      })
      .catch(() => null);
  }
  return boundaryFetchPromise;
}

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

/**
 * Builds the SiteEvaluationContext with auto-attach/detach defaults based on region containment
 * and manual toggle override.
 */
export async function evaluateSiteRegionAttachment(
  siteAnalysis: SiteAnalysisResult | null,
  selectedRegion: RegionProperties | null,
  manualOverride?: boolean | null
): Promise<SiteEvaluationContext | null> {
  if (!siteAnalysis) return null;

  const boundaryCollection = await loadCachedBoundaryGeoJson();
  const isWithinSelectedRegion = isSitePointWithinRegion(
    siteAnalysis.center,
    selectedRegion,
    boundaryCollection
  );

  const isExclusionTriggered =
    siteAnalysis.estimatedPopulation < 5000 ||
    siteAnalysis.suitabilityScore === 0;

  const attached =
    typeof manualOverride === 'boolean'
      ? manualOverride
      : isWithinSelectedRegion;

  return {
    center: siteAnalysis.center,
    radiusKm: siteAnalysis.radiusKm,
    estimatedPopulation: siteAnalysis.estimatedPopulation,
    competitorCount: siteAnalysis.competitorCount,
    logisticsHubCount: siteAnalysis.logisticsHubCount,
    suitabilityScore: siteAnalysis.suitabilityScore,
    isExclusionTriggered,
    isWithinSelectedRegion,
    attached,
  };
}
