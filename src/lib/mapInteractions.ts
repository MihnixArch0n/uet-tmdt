import { booleanPointInPolygon, point as turfPoint } from '@turf/turf';
import type { RegionProperties } from '@/types/market';
import { extractRegionProperties, parseBbox } from '@/lib/boundaries';

export const POI_CLUSTER_LAYER_ID = 'poi-clusters';
export const POI_LOGISTICS_LAYER_ID = 'poi-unclustered-logistics';
export const POI_RETAIL_LAYER_ID = 'poi-unclustered-retail';

export const POI_INTERACTIVE_LAYER_IDS = [
  POI_CLUSTER_LAYER_ID,
  POI_LOGISTICS_LAYER_ID,
  POI_RETAIL_LAYER_ID,
] as const;

export interface MapLayerQueryDriver {
  getLayer(id: string): unknown;
  queryRenderedFeatures(
    point: [number, number],
    options?: { layers?: string[] }
  ): unknown[];
}

/**
 * Returns true when the clicked screen point hits an active POI cluster or
 * unclustered POI symbol layer, so underlying boundary/thematic layers ignore
 * the click instead of firing a competing selection or camera transition.
 */
export function isPoiClickTarget(
  map: MapLayerQueryDriver | null | undefined,
  point: { x: number; y: number } | [number, number]
): boolean {
  if (!map) return false;
  const activePoiLayers = POI_INTERACTIVE_LAYER_IDS.filter((id) =>
    Boolean(map.getLayer(id))
  );
  if (activePoiLayers.length === 0) return false;

  const queryPoint: [number, number] = Array.isArray(point)
    ? point
    : [point.x, point.y];

  try {
    const hits = map.queryRenderedFeatures(queryPoint, { layers: activePoiLayers });
    return Array.isArray(hits) && hits.length > 0;
  } catch {
    return false;
  }
}

const SPECIAL_ZONE_BBOX_TOLERANCE_DEG = 0.005;

function isPointInsidePaddedBbox(
  lng: number,
  lat: number,
  bbox: [number, number, number, number],
  toleranceDeg: number
): boolean {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  return (
    lng >= minLng - toleranceDeg &&
    lng <= maxLng + toleranceDeg &&
    lat >= minLat - toleranceDeg &&
    lat <= maxLat + toleranceDeg
  );
}

/**
 * Checks whether a `[lng, lat]` click falls inside an island special zone
 * (`Đặc khu`) within a province's ward FeatureCollection.
 *
 * Uses exact point-in-polygon matching first, then falls back to a small
 * padded bbox hit check (~0.005°, ~500m) for clicks along simplified island
 * coastlines.
 */
export function findClickedSpecialZone(
  clickLngLat: [number, number],
  wardsCollection: GeoJSON.FeatureCollection | null | undefined
): RegionProperties | null {
  if (!wardsCollection || !Array.isArray(wardsCollection.features)) return null;
  const [lng, lat] = clickLngLat;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;

  const specialZones = wardsCollection.features.filter(
    (feature) =>
      (feature.properties as Record<string, unknown> | undefined)?.unitType === 'Đặc khu'
  );
  if (specialZones.length === 0) return null;

  const clickPt = turfPoint([lng, lat]);

  // 1. Exact polygon/multipolygon containment
  for (const feature of specialZones) {
    const geom = feature.geometry;
    if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) continue;
    try {
      if (
        booleanPointInPolygon(
          clickPt,
          feature as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
        )
      ) {
        return extractRegionProperties(
          feature.properties as Record<string, unknown>,
          'ward',
          clickLngLat
        );
      }
    } catch {
      // Ignore malformed geometry and continue checking
    }
  }

  // 2. Fallback: small padded bbox tolerance for clicks on simplified island edges
  let bestFallback: { region: RegionProperties; distSq: number } | null = null;
  for (const feature of specialZones) {
    const props = feature.properties as Record<string, unknown> | undefined;
    const bbox = parseBbox(props?.bbox);
    if (!bbox) continue;
    if (!isPointInsidePaddedBbox(lng, lat, bbox, SPECIAL_ZONE_BBOX_TOLERANCE_DEG)) {
      continue;
    }
    const region = extractRegionProperties(props, 'ward', clickLngLat);
    if (!region) continue;
    const dx = lng - region.center[0];
    const dy = lat - region.center[1];
    const distSq = dx * dx + dy * dy;
    if (!bestFallback || distSq < bestFallback.distSq) {
      bestFallback = { region, distSq };
    }
  }

  return bestFallback?.region ?? null;
}
