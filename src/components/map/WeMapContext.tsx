'use client';

import React, { createContext, useContext, useEffect } from 'react';
import type wemapgl from 'wemap-gl-js';
import type { GeoJsonFeatureCollection } from '@/types/market';

export interface WeMapContextValue {
  map: wemapgl.Map | null;
  styleVersion: number;
  isLoaded: boolean;
  usingFallback: boolean;
}

const WeMapContext = createContext<WeMapContextValue>({
  map: null,
  styleVersion: 0,
  isLoaded: false,
  usingFallback: true,
});

export function WeMapProvider({
  value,
  children,
}: {
  value: WeMapContextValue;
  children: React.ReactNode;
}) {
  return <WeMapContext.Provider value={value}>{children}</WeMapContext.Provider>;
}

export function useWeMapContext(): WeMapContextValue {
  return useContext(WeMapContext);
}

/**
 * Canonical z-order from bottom (administrative polygons) to top (site buffer rings).
 * Every layer calls `findBeforeLayerId(map, layerId)` when adding itself so toggling
 * layers off/on or reloading a basemap style always preserves exact visual stacking.
 */
export const CANONICAL_LAYER_ORDER = [
  // Layer 1: Province Boundary
  'province-boundary-fill',
  'province-boundary-line',
  // Layer 2: Ward Boundaries
  'ward-boundaries-fill',
  'ward-boundaries-line',
  'ward-boundaries-label',
  // Layer 5: Ward Population (2D Choropleth / 3D Extrusion)
  'ward-population-fill',
  'ward-population-extrusion',
  'ward-population-outline',
  // Layer 3: Road Network
  'roads-casing',
  'roads-alley',
  'roads-street',
  'roads-arterial',
  'roads-label',
  // Layer 4: POIs (Clustered)
  'poi-clusters',
  'poi-cluster-count',
  'poi-unclustered-circle',
  // Layer 6: Companies (Clustered)
  'company-clusters',
  'company-cluster-count',
  'company-unclustered-circle',
  // Overlay: 3-Concentric-Ring Site Buffer (Site A)
  'site-buffer-rings-fill',
  'site-buffer-rings-line',
  'site-buffer-pin-halo',
  'site-buffer-pin-core',
  // Overlay: 3-Concentric-Ring Site Buffer (Site B)
  'site-buffer-b-rings-fill',
  'site-buffer-b-rings-line',
  'site-buffer-b-pin-halo',
  'site-buffer-b-pin-core',
] as const;

export function isMapAlive(map: wemapgl.Map | null | undefined): map is wemapgl.Map {
  if (!map) return false;
  try {
    return Boolean(map.getStyle());
  } catch {
    return false;
  }
}

export function findBeforeLayerId(map: wemapgl.Map, layerId: string): string | undefined {
  const index = (CANONICAL_LAYER_ORDER as readonly string[]).indexOf(layerId);
  if (index === -1) return undefined;
  for (let i = index + 1; i < CANONICAL_LAYER_ORDER.length; i += 1) {
    const candidate = CANONICAL_LAYER_ORDER[i];
    try {
      if (map.getLayer(candidate)) return candidate;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function safeRemoveLayer(map: wemapgl.Map, id: string): void {
  try {
    if (map.getLayer(id)) {
      map.removeLayer(id);
    }
  } catch {
    // Ignore errors when map/style was already disposed or replaced
  }
}

export function safeRemoveSource(map: wemapgl.Map, id: string): void {
  try {
    if (map.getSource(id)) {
      map.removeSource(id);
    }
  } catch {
    // Ignore errors when source is still referenced or map was disposed
  }
}

export function safeSetGeoJsonData<G, P>(
  map: wemapgl.Map,
  sourceId: string,
  data: GeoJsonFeatureCollection<G, P>,
  sourceOptions?: Omit<wemapgl.GeoJSONSourceSpecification, 'type' | 'data'>,
): void {
  if (!isMapAlive(map)) return;
  try {
    const existing = map.getSource(sourceId) as wemapgl.GeoJSONSource | undefined;
    if (existing && typeof existing.setData === 'function') {
      existing.setData(data as unknown as GeoJSON.FeatureCollection);
      return;
    }
    map.addSource(sourceId, {
      type: 'geojson',
      data: data as unknown as GeoJSON.FeatureCollection,
      ...sourceOptions,
    });
  } catch {
    // Ignore transient errors during style transitions
  }
}

export function safeAddLayer(
  map: wemapgl.Map,
  layer: wemapgl.LayerSpecification,
): void {
  if (!isMapAlive(map)) return;
  try {
    if (map.getLayer(layer.id)) return;
    const beforeId = findBeforeLayerId(map, layer.id);
    map.addLayer(layer, beforeId);
  } catch {
    // Ignore transient errors during style transitions
  }
}

/**
 * Runs a WeMap style/layer setup effect whenever the map is loaded,
 * re-running automatically whenever `styleVersion` increments (after `style.load`),
 * and cleanly tearing down layers/sources/events inside try/catch.
 */
export function useWeMapStyleEffect(
  setup: (map: wemapgl.Map) => void | (() => void),
  deps: React.DependencyList,
): void {
  const { map, styleVersion, isLoaded } = useWeMapContext();

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map)) return;
    let cleanup: void | (() => void);
    try {
      cleanup = setup(map);
      if (typeof (map as { triggerRepaint?: () => void }).triggerRepaint === 'function') {
        map.triggerRepaint();
      }
    } catch {
      // Guard against style transition races
    }
    return () => {
      if (typeof cleanup === 'function') {
        try {
          cleanup();
        } catch {
          // Guard against removed/disposed map instances
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, isLoaded, styleVersion, ...deps]);
}
