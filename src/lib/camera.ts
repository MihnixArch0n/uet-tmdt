import type { AdminLevel, WardUnitType } from '@/types/market';

export type LngLatBbox = [number, number, number, number];

export interface CameraPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface RegionCameraTarget {
  level: AdminLevel;
  center: [number, number];
  bbox?: LngLatBbox;
  areaKm2?: number | null;
  maxZoom?: number;
  preserveCloserZoom?: boolean;
  duration?: number;
  flatten3d?: boolean;
}

export type CameraCenterLike =
  | [number, number]
  | { lng: number; lat: number }
  | { lon: number; lat: number };

export interface MapCameraDriver {
  getZoom(): number;
  cameraForBounds(
    bounds: [[number, number], [number, number]],
    options?: { padding?: CameraPadding; maxZoom?: number }
  ): { center?: CameraCenterLike; zoom?: number } | undefined;
  flyTo(options: {
    center: [number, number];
    zoom: number;
    padding?: CameraPadding;
    duration?: number;
    essential?: boolean;
    pitch?: number;
    bearing?: number;
  }): unknown;
  easeTo(options: {
    center: [number, number];
    zoom: number;
    padding?: CameraPadding;
    duration?: number;
    essential?: boolean;
    pitch?: number;
    bearing?: number;
  }): unknown;
}

export const COUNTRY_DEFAULT_CENTER: [number, number] = [106.0, 16.0];
export const COUNTRY_DEFAULT_ZOOM = 5.5;

export const MAX_ZOOM_BY_LEVEL: Record<AdminLevel, number> = {
  country: 5.5,
  province: 8.5,
  ward: 11.5,
};

export const ISLAND_SPECIAL_ZONE_MAX_ZOOM = 13.5;

/**
 * Returns the maximum camera zoom cap for a region tier, allowing small island
 * special zones (`Đặc khu`) to frame closer (~13.5) while keeping mainland
 * wards capped at 11.5.
 */
export function getMaxZoomForRegion(
  level: AdminLevel,
  unitType?: WardUnitType
): number {
  if (level === 'ward' && unitType === 'Đặc khu') {
    return ISLAND_SPECIAL_ZONE_MAX_ZOOM;
  }
  return MAX_ZOOM_BY_LEVEL[level];
}

export const MIN_ZOOM_BY_LEVEL: Record<AdminLevel, number> = {
  country: 5.0,
  province: 6.5,
  ward: 9.2,
};

export const DRAWER_WIDTH_DESKTOP_PX = 416;
export const DESKTOP_BREAKPOINT_PX = 1024;

export const ZERO_PADDING: CameraPadding = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

/**
 * Computes comfortable viewport padding, reserving space on the left when
 * the desktop DetailDrawer (~416px) is visible so selected regions stay framed
 * in the unobstructed map canvas.
 */
export function getCameraPadding(
  hasLeftDrawer: boolean,
  viewportWidth: number
): CameraPadding {
  const isDesktop = viewportWidth >= DESKTOP_BREAKPOINT_PX;
  return {
    top: 72,
    right: 64,
    bottom: 72,
    left: hasLeftDrawer && isDesktop ? DRAWER_WIDTH_DESKTOP_PX + 48 : 48,
  };
}

/**
 * Estimates a balanced fallback zoom level from region area (km²) when a bbox
 * is unavailable, always clamped below the per-tier maxZoom cap.
 */
export function estimateZoomFromArea(
  level: AdminLevel,
  areaKm2?: number | null,
  maxZoomOverride?: number
): number {
  if (level === 'country') {
    return COUNTRY_DEFAULT_ZOOM;
  }

  const maxZoom =
    typeof maxZoomOverride === 'number' && Number.isFinite(maxZoomOverride)
      ? maxZoomOverride
      : MAX_ZOOM_BY_LEVEL[level];
  const minZoom = MIN_ZOOM_BY_LEVEL[level];

  if (typeof areaKm2 !== 'number' || !Number.isFinite(areaKm2) || areaKm2 <= 0) {
    return level === 'province' ? 8.2 : 11.2;
  }

  // Physically calibrated log-area curve (-0.5 * log2(areaKm2) since 4x area = -1 zoom):
  // ~20,000 km² province -> 6.8; ~3,360 km² (Hanoi) -> 8.0; ~900 km² -> 8.5 (capped)
  // ~250 km² rural commune -> 9.9; ~50 km² -> 11.1; ~2.5 km² urban ward -> 11.5 (capped)
  const raw = 13.9 - 0.5 * Math.log2(areaKm2);
  const clamped = Math.max(minZoom, Math.min(maxZoom, raw));
  return Math.round(clamped * 10) / 10;
}

function normalizeCenter(
  raw: CameraCenterLike | undefined,
  fallback: [number, number]
): [number, number] {
  if (!raw) return fallback;
  if (Array.isArray(raw) && raw.length >= 2) {
    return [raw[0], raw[1]];
  }
  if (!Array.isArray(raw)) {
    const lng = 'lng' in raw ? raw.lng : raw.lon;
    if (typeof lng === 'number' && typeof raw.lat === 'number') {
      return [lng, raw.lat];
    }
  }
  return fallback;
}

function isValidBbox(bbox?: LngLatBbox): bbox is LngLatBbox {
  if (!bbox || bbox.length !== 4) return false;
  const [minLng, minLat, maxLng, maxLat] = bbox;
  return (
    bbox.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    maxLng >= minLng &&
    maxLat >= minLat
  );
}

/**
 * Executes a smooth, bbox-aware, maxZoom-capped camera transition on MapLibre.
 *
 * - When `bbox` is provided, uses `map.cameraForBounds` with asymmetric drawer
 *   padding and `maxZoom` so the full region fits comfortably without zooming too close.
 * - When `preserveCloserZoom` is enabled (ward clicks) and the user has already
 *   zoomed in closer than the target zoom, pans gently to the ward while keeping
 *   their current zoom level instead of forcing a jarring zoom-out.
 */
export function executeRegionCamera(
  map: MapCameraDriver,
  target: RegionCameraTarget,
  padding: CameraPadding
): { center: [number, number]; zoom: number; mode: 'pan' | 'fly' } {
  const maxZoom = target.maxZoom ?? MAX_ZOOM_BY_LEVEL[target.level];
  const currentZoom = map.getZoom();

  let targetCenter: [number, number] = target.center;
  let targetZoom = Math.min(
    estimateZoomFromArea(target.level, target.areaKm2, maxZoom),
    maxZoom
  );
  let centerAlreadyPadded = false;

  if (isValidBbox(target.bbox)) {
    const [minLng, minLat, maxLng, maxLat] = target.bbox;
    const cam = map.cameraForBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding, maxZoom }
    );
    if (cam && typeof cam.zoom === 'number' && Number.isFinite(cam.zoom)) {
      targetZoom = Math.min(cam.zoom, maxZoom);
      targetCenter = normalizeCenter(cam.center, target.center);
      centerAlreadyPadded = true;
    }
  }

  const flattenOpts = target.flatten3d ? { pitch: 0, bearing: 0 } : {};

  if (target.preserveCloserZoom && Number.isFinite(currentZoom) && currentZoom > targetZoom) {
    map.easeTo({
      center: target.center,
      zoom: currentZoom,
      padding,
      duration: target.duration ?? 550,
      essential: true,
      ...flattenOpts,
    });
    return { center: target.center, zoom: currentZoom, mode: 'pan' };
  }

  // `cameraForBounds` already bakes the asymmetric padding offset into `targetCenter`.
  // Passing `ZERO_PADDING` avoids double-shifting and clears any lingering easeTo padding.
  map.flyTo({
    center: targetCenter,
    zoom: targetZoom,
    padding: centerAlreadyPadded ? ZERO_PADDING : padding,
    duration: target.duration ?? (target.level === 'province' ? 800 : 650),
    essential: true,
    ...flattenOpts,
  });

  return { center: targetCenter, zoom: targetZoom, mode: 'fly' };
}
