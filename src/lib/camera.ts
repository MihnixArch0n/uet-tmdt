import { ACTIVE_PROVINCE } from '@/config/province';

export type LngLatBbox = [number, number, number, number];

export interface CameraPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Minimal duck-typed map camera interface compatible with WeMap GL JS `Map`,
 * MapLibre/Mapbox-like instances, and lightweight unit test stubs.
 */
export interface MapCameraLike {
  fitBounds(
    bounds: [[number, number], [number, number]],
    options?: {
      padding?: number | CameraPadding;
      duration?: number;
      maxZoom?: number;
      pitch?: number;
      bearing?: number;
    },
  ): unknown;
  flyTo(options: {
    center: [number, number];
    zoom?: number;
    pitch?: number;
    bearing?: number;
    duration?: number;
    essential?: boolean;
    padding?: CameraPadding;
  }): unknown;
  easeTo(options: {
    center?: [number, number];
    zoom?: number;
    pitch?: number;
    bearing?: number;
    duration?: number;
    essential?: boolean;
    padding?: CameraPadding;
  }): unknown;
  getPitch(): number;
  getBearing(): number;
  getZoom(): number;
}

export const DEFAULT_PROVINCE_CENTER: [number, number] = ACTIVE_PROVINCE.center;
export const DEFAULT_PROVINCE_BBOX: LngLatBbox = ACTIVE_PROVINCE.bbox;
export const DEFAULT_PROVINCE_ZOOM = ACTIVE_PROVINCE.defaultZoom;

export const DRAWER_WIDTH_DESKTOP_PX = 420;
export const DESKTOP_BREAKPOINT_PX = 1024;

export function getCameraPadding(
  hasRightDrawer: boolean,
  viewportWidth: number,
  isRoutingOpen = false,
): CameraPadding {
  let right =
    hasRightDrawer && viewportWidth >= DESKTOP_BREAKPOINT_PX
      ? DRAWER_WIDTH_DESKTOP_PX + 32
      : 48;
  let left = isRoutingOpen && viewportWidth >= 1280 ? 470 : 48;
  const maxHorizontal = Math.floor(viewportWidth * 0.68);
  if (viewportWidth > 0 && left + right > maxHorizontal) {
    const scale = maxHorizontal / (left + right);
    left = Math.floor(left * scale);
    right = Math.floor(right * scale);
  }
  return {
    top: 80,
    right,
    bottom: 64,
    left,
  };
}

export function isValidBbox(bbox?: LngLatBbox | null): bbox is LngLatBbox {
  if (!bbox || bbox.length !== 4) return false;
  const [minLng, minLat, maxLng, maxLat] = bbox;
  return (
    bbox.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    maxLng >= minLng &&
    maxLat >= minLat
  );
}

export function bboxToLngLatBounds(bbox: LngLatBbox): [[number, number], [number, number]] {
  return [
    [bbox[0], bbox[1]],
    [bbox[2], bbox[3]],
  ];
}

export function flyToPoint(
  map: MapCameraLike,
  center: [number, number],
  zoom = 14,
  options?: { pitch?: number; bearing?: number; duration?: number; padding?: CameraPadding },
): void {
  const pitch = options?.pitch ?? map.getPitch();
  const bearing = options?.bearing ?? map.getBearing();
  map.flyTo({
    center,
    zoom,
    ...(pitch !== undefined ? { pitch } : {}),
    ...(bearing !== undefined ? { bearing } : {}),
    duration: options?.duration ?? 900,
    ...(options?.padding ? { padding: options.padding } : {}),
    essential: true,
  });
}

export function fitToBbox(
  map: MapCameraLike,
  bbox: LngLatBbox,
  options?: { padding?: number | CameraPadding; maxZoom?: number; duration?: number; pitch?: number; bearing?: number },
): void {
  if (!isValidBbox(bbox)) return;
  map.fitBounds(bboxToLngLatBounds(bbox), {
    padding: options?.padding ?? 48,
    maxZoom: options?.maxZoom ?? 15,
    duration: options?.duration ?? 900,
    ...(options?.pitch !== undefined ? { pitch: options.pitch } : {}),
    ...(options?.bearing !== undefined ? { bearing: options.bearing } : {}),
  });
}

export function resetToProvince(
  map: MapCameraLike,
  options?: { duration?: number; padding?: number | CameraPadding },
): void {
  if (isValidBbox(ACTIVE_PROVINCE.bbox)) {
    map.fitBounds(bboxToLngLatBounds(ACTIVE_PROVINCE.bbox), {
      padding: options?.padding ?? 48,
      duration: options?.duration ?? 900,
      maxZoom: ACTIVE_PROVINCE.defaultZoom + 1.2,
      pitch: 0,
      bearing: 0,
    });
    return;
  }

  map.easeTo({
    center: ACTIVE_PROVINCE.center,
    zoom: ACTIVE_PROVINCE.defaultZoom,
    pitch: 0,
    bearing: 0,
    duration: options?.duration ?? 900,
    essential: true,
  });
}
