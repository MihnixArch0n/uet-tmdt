'use client';

import { useMemo } from 'react';
import type wemapgl from 'wemap-gl-js';
import { createConcentricRingsGeoJson } from '@/lib/spatial';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import type { GeoJsonFeatureCollection, GeoJsonPoint, GeoJsonPolygon } from '@/types/market';
import {
  safeAddLayer,
  safeRemoveLayer,
  safeRemoveSource,
  safeSetGeoJsonData,
  useWeMapStyleEffect,
} from '../map/WeMapContext';

const RINGS_SOURCE_ID = 'site-buffer-rings-source';
const RINGS_FILL_LAYER_ID = 'site-buffer-rings-fill';
const RINGS_LINE_LAYER_ID = 'site-buffer-rings-line';
const PIN_SOURCE_ID = 'site-buffer-pin-source';
const PIN_HALO_LAYER_ID = 'site-buffer-pin-halo';
const PIN_CORE_LAYER_ID = 'site-buffer-pin-core';

/**
 * Renders the 3 concentric buffer rings (0–1km, 1–2km, 2–3km) and candidate site marker
 * directly on the WeMap GL JS instance using atomic Zustand selectors.
 */
export function SiteBufferLayer() {
  const siteAnalysisResult = useMapStore((s) => s.siteAnalysisResult);
  const detailedResult = useSiteScoringStore((s) => s.detailedResult);

  const activeCenter = siteAnalysisResult?.center ?? detailedResult?.center ?? null;
  const centerLng = activeCenter?.[0];
  const centerLat = activeCenter?.[1];

  const isExcluded = Boolean(
    siteAnalysisResult?.excludedReason || detailedResult?.isExclusionTriggered,
  );
  const score = siteAnalysisResult?.totalScore ?? detailedResult?.suitabilityScore ?? 0;

  const ringsGeoJson = useMemo(() => {
    if (centerLng === undefined || centerLat === undefined) return null;
    return createConcentricRingsGeoJson([centerLng, centerLat]) as unknown as GeoJsonFeatureCollection<
      GeoJsonPolygon,
      { ring: number; label: string; maxKm: number }
    >;
  }, [centerLng, centerLat]);

  const pinGeoJson = useMemo<GeoJsonFeatureCollection<
    GeoJsonPoint,
    { score: number; excluded: boolean }
  > | null>(() => {
    if (centerLng === undefined || centerLat === undefined) return null;
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            score,
            excluded: isExcluded,
          },
          geometry: {
            type: 'Point',
            coordinates: [centerLng, centerLat],
          },
        },
      ],
    };
  }, [centerLng, centerLat, score, isExcluded]);

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      if (!ringsGeoJson || !pinGeoJson) return;

      safeSetGeoJsonData(map, RINGS_SOURCE_ID, ringsGeoJson);
      safeSetGeoJsonData(map, PIN_SOURCE_ID, pinGeoJson);

      safeAddLayer(map, {
        id: RINGS_FILL_LAYER_ID,
        type: 'fill',
        source: RINGS_SOURCE_ID,
        paint: {
          'fill-color': isExcluded
            ? ['match', ['get', 'ring'], 1, '#ef4444', 2, '#f87171', '#fca5a5']
            : ['match', ['get', 'ring'], 1, '#10b981', 2, '#f59e0b', '#3b82f6'],
          'fill-opacity': ['match', ['get', 'ring'], 1, 0.24, 2, 0.15, 0.09],
        },
      });

      safeAddLayer(map, {
        id: RINGS_LINE_LAYER_ID,
        type: 'line',
        source: RINGS_SOURCE_ID,
        paint: {
          'line-color': isExcluded
            ? ['match', ['get', 'ring'], 1, '#dc2626', 2, '#ef4444', '#f87171']
            : ['match', ['get', 'ring'], 1, '#059669', 2, '#d97706', '#2563eb'],
          'line-width': ['match', ['get', 'ring'], 1, 2.2, 2, 1.8, 1.5],
          'line-dasharray': [3, 2],
        },
      });

      safeAddLayer(map, {
        id: PIN_HALO_LAYER_ID,
        type: 'circle',
        source: PIN_SOURCE_ID,
        paint: {
          'circle-radius': 14,
          'circle-color': isExcluded ? '#ef4444' : '#f59e0b',
          'circle-opacity': 0.28,
        },
      });

      safeAddLayer(map, {
        id: PIN_CORE_LAYER_ID,
        type: 'circle',
        source: PIN_SOURCE_ID,
        paint: {
          'circle-radius': 7.5,
          'circle-color': isExcluded ? '#dc2626' : '#f59e0b',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#ffffff',
        },
      });

      return () => {
        safeRemoveLayer(map, PIN_CORE_LAYER_ID);
        safeRemoveLayer(map, PIN_HALO_LAYER_ID);
        safeRemoveLayer(map, RINGS_LINE_LAYER_ID);
        safeRemoveLayer(map, RINGS_FILL_LAYER_ID);
        safeRemoveSource(map, PIN_SOURCE_ID);
        safeRemoveSource(map, RINGS_SOURCE_ID);
      };
    },
    [ringsGeoJson, pinGeoJson, isExcluded],
  );

  return null;
}
