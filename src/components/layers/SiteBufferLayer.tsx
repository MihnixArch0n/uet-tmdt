'use client';

import { useEffect, useMemo } from 'react';
import wemapgl from 'wemap-gl-js';
import { createConcentricRingsGeoJson } from '@/lib/spatial';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import type { GeoJsonFeatureCollection, GeoJsonPoint, GeoJsonPolygon } from '@/types/market';
import {
  isMapAlive,
  safeAddLayer,
  safeRemoveLayer,
  safeRemoveSource,
  safeSetGeoJsonData,
  useWeMapContext,
  useWeMapStyleEffect,
} from '../map/WeMapContext';

const RINGS_A_SOURCE_ID = 'site-buffer-rings-source';
const RINGS_A_FILL_LAYER_ID = 'site-buffer-rings-fill';
const RINGS_A_LINE_LAYER_ID = 'site-buffer-rings-line';
const PIN_A_SOURCE_ID = 'site-buffer-pin-source';
const PIN_A_HALO_LAYER_ID = 'site-buffer-pin-halo';
const PIN_A_CORE_LAYER_ID = 'site-buffer-pin-core';

const RINGS_B_SOURCE_ID = 'site-buffer-b-rings-source';
const RINGS_B_FILL_LAYER_ID = 'site-buffer-b-rings-fill';
const RINGS_B_LINE_LAYER_ID = 'site-buffer-b-rings-line';
const PIN_B_SOURCE_ID = 'site-buffer-b-pin-source';
const PIN_B_HALO_LAYER_ID = 'site-buffer-b-pin-halo';
const PIN_B_CORE_LAYER_ID = 'site-buffer-b-pin-core';

function createPinBadgeElement(slot: 'A' | 'B', isExcluded: boolean): HTMLDivElement {
  const el = document.createElement('div');
  el.textContent = slot;
  el.setAttribute('data-testid', slot === 'A' ? 'site-pin-badge-a' : 'site-pin-badge-b');
  el.style.pointerEvents = 'none';
  el.style.userSelect = 'none';
  el.style.display = 'inline-flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.width = '22px';
  el.style.height = '22px';
  el.style.borderRadius = '9999px';
  el.style.fontSize = '11px';
  el.style.fontWeight = '700';
  el.style.lineHeight = '1';
  el.style.color = '#ffffff';
  el.style.border = '2px solid #ffffff';
  el.style.boxShadow = '0 2px 6px rgba(0, 0, 0, 0.35)';
  el.style.backgroundColor = isExcluded
    ? '#dc2626'
    : slot === 'A'
      ? '#f59e0b'
      : '#8b5cf6';
  return el;
}

/**
 * Renders 3 concentric buffer rings (0–1km, 1–2km, 2–3km) and candidate site markers
 * for Site A (and Site B when comparing) directly on the WeMap GL JS instance using
 * atomic Zustand selectors.
 */
export function SiteBufferLayer() {
  const { map, isLoaded } = useWeMapContext();
  const siteAnalysisResult = useMapStore((s) => s.siteAnalysisResult);
  const siteA = useSiteScoringStore((s) => s.siteA);
  const siteB = useSiteScoringStore((s) => s.siteB);
  const isCompareMode = useSiteScoringStore((s) => s.isCompareMode);

  const centerA = siteA?.center ?? siteAnalysisResult?.center ?? null;
  const centerALng = centerA?.[0];
  const centerALat = centerA?.[1];
  const isExcludedA = Boolean(
    siteA?.isExclusionTriggered || siteAnalysisResult?.excludedReason,
  );
  const scoreA = siteA?.suitabilityScore ?? siteAnalysisResult?.totalScore ?? 0;

  const centerB = isCompareMode ? (siteB?.center ?? null) : null;
  const centerBLng = centerB?.[0];
  const centerBLat = centerB?.[1];
  const isExcludedB = Boolean(isCompareMode && siteB?.isExclusionTriggered);
  const scoreB = isCompareMode ? (siteB?.suitabilityScore ?? 0) : 0;

  const showBadges = Boolean(isCompareMode && (centerA || centerB));

  const ringsAGeoJson = useMemo(() => {
    if (centerALng === undefined || centerALat === undefined) return null;
    return createConcentricRingsGeoJson([centerALng, centerALat]) as unknown as GeoJsonFeatureCollection<
      GeoJsonPolygon,
      { ring: number; label: string; maxKm: number }
    >;
  }, [centerALng, centerALat]);

  const pinAGeoJson = useMemo<GeoJsonFeatureCollection<
    GeoJsonPoint,
    { score: number; excluded: boolean }
  > | null>(() => {
    if (centerALng === undefined || centerALat === undefined) return null;
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            score: scoreA,
            excluded: isExcludedA,
          },
          geometry: {
            type: 'Point',
            coordinates: [centerALng, centerALat],
          },
        },
      ],
    };
  }, [centerALng, centerALat, scoreA, isExcludedA]);

  const ringsBGeoJson = useMemo(() => {
    if (centerBLng === undefined || centerBLat === undefined) return null;
    return createConcentricRingsGeoJson([centerBLng, centerBLat]) as unknown as GeoJsonFeatureCollection<
      GeoJsonPolygon,
      { ring: number; label: string; maxKm: number }
    >;
  }, [centerBLng, centerBLat]);

  const pinBGeoJson = useMemo<GeoJsonFeatureCollection<
    GeoJsonPoint,
    { score: number; excluded: boolean }
  > | null>(() => {
    if (centerBLng === undefined || centerBLat === undefined) return null;
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            score: scoreB,
            excluded: isExcludedB,
          },
          geometry: {
            type: 'Point',
            coordinates: [centerBLng, centerBLat],
          },
        },
      ],
    };
  }, [centerBLng, centerBLat, scoreB, isExcludedB]);

  // Site A concentric buffer rings & pin
  useWeMapStyleEffect(
    (activeMap: wemapgl.Map) => {
      if (!ringsAGeoJson || !pinAGeoJson) return;

      safeSetGeoJsonData(activeMap, RINGS_A_SOURCE_ID, ringsAGeoJson);
      safeSetGeoJsonData(activeMap, PIN_A_SOURCE_ID, pinAGeoJson);

      safeAddLayer(activeMap, {
        id: RINGS_A_FILL_LAYER_ID,
        type: 'fill',
        source: RINGS_A_SOURCE_ID,
        paint: {
          'fill-color': isExcludedA
            ? ['match', ['get', 'ring'], 1, '#ef4444', 2, '#f87171', '#fca5a5']
            : ['match', ['get', 'ring'], 1, '#10b981', 2, '#f59e0b', '#3b82f6'],
          'fill-opacity': ['match', ['get', 'ring'], 1, 0.24, 2, 0.15, 0.09],
        },
      });

      safeAddLayer(activeMap, {
        id: RINGS_A_LINE_LAYER_ID,
        type: 'line',
        source: RINGS_A_SOURCE_ID,
        paint: {
          'line-color': isExcludedA
            ? ['match', ['get', 'ring'], 1, '#dc2626', 2, '#ef4444', '#f87171']
            : ['match', ['get', 'ring'], 1, '#059669', 2, '#d97706', '#2563eb'],
          'line-width': ['match', ['get', 'ring'], 1, 2.2, 2, 1.8, 1.5],
          'line-dasharray': [3, 2],
        },
      });

      safeAddLayer(activeMap, {
        id: PIN_A_HALO_LAYER_ID,
        type: 'circle',
        source: PIN_A_SOURCE_ID,
        paint: {
          'circle-radius': 14,
          'circle-color': isExcludedA ? '#ef4444' : '#f59e0b',
          'circle-opacity': 0.28,
        },
      });

      safeAddLayer(activeMap, {
        id: PIN_A_CORE_LAYER_ID,
        type: 'circle',
        source: PIN_A_SOURCE_ID,
        paint: {
          'circle-radius': 7.5,
          'circle-color': isExcludedA ? '#dc2626' : '#f59e0b',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#ffffff',
        },
      });

      return () => {
        safeRemoveLayer(activeMap, PIN_A_CORE_LAYER_ID);
        safeRemoveLayer(activeMap, PIN_A_HALO_LAYER_ID);
        safeRemoveLayer(activeMap, RINGS_A_LINE_LAYER_ID);
        safeRemoveLayer(activeMap, RINGS_A_FILL_LAYER_ID);
        safeRemoveSource(activeMap, PIN_A_SOURCE_ID);
        safeRemoveSource(activeMap, RINGS_A_SOURCE_ID);
      };
    },
    [ringsAGeoJson, pinAGeoJson, isExcludedA],
  );

  // Site B concentric buffer rings & pin (violet / cyan / indigo palette)
  useWeMapStyleEffect(
    (activeMap: wemapgl.Map) => {
      if (!ringsBGeoJson || !pinBGeoJson) return;

      safeSetGeoJsonData(activeMap, RINGS_B_SOURCE_ID, ringsBGeoJson);
      safeSetGeoJsonData(activeMap, PIN_B_SOURCE_ID, pinBGeoJson);

      safeAddLayer(activeMap, {
        id: RINGS_B_FILL_LAYER_ID,
        type: 'fill',
        source: RINGS_B_SOURCE_ID,
        paint: {
          'fill-color': isExcludedB
            ? ['match', ['get', 'ring'], 1, '#ef4444', 2, '#f87171', '#fca5a5']
            : ['match', ['get', 'ring'], 1, '#8b5cf6', 2, '#06b6d4', '#6366f1'],
          'fill-opacity': ['match', ['get', 'ring'], 1, 0.24, 2, 0.15, 0.09],
        },
      });

      safeAddLayer(activeMap, {
        id: RINGS_B_LINE_LAYER_ID,
        type: 'line',
        source: RINGS_B_SOURCE_ID,
        paint: {
          'line-color': isExcludedB
            ? ['match', ['get', 'ring'], 1, '#dc2626', 2, '#ef4444', '#f87171']
            : ['match', ['get', 'ring'], 1, '#7c3aed', 2, '#0891b2', '#4f46e5'],
          'line-width': ['match', ['get', 'ring'], 1, 2.2, 2, 1.8, 1.5],
          'line-dasharray': [3, 2],
        },
      });

      safeAddLayer(activeMap, {
        id: PIN_B_HALO_LAYER_ID,
        type: 'circle',
        source: PIN_B_SOURCE_ID,
        paint: {
          'circle-radius': 14,
          'circle-color': isExcludedB ? '#ef4444' : '#8b5cf6',
          'circle-opacity': 0.28,
        },
      });

      safeAddLayer(activeMap, {
        id: PIN_B_CORE_LAYER_ID,
        type: 'circle',
        source: PIN_B_SOURCE_ID,
        paint: {
          'circle-radius': 7.5,
          'circle-color': isExcludedB ? '#dc2626' : '#8b5cf6',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#ffffff',
        },
      });

      return () => {
        safeRemoveLayer(activeMap, PIN_B_CORE_LAYER_ID);
        safeRemoveLayer(activeMap, PIN_B_HALO_LAYER_ID);
        safeRemoveLayer(activeMap, RINGS_B_LINE_LAYER_ID);
        safeRemoveLayer(activeMap, RINGS_B_FILL_LAYER_ID);
        safeRemoveSource(activeMap, PIN_B_SOURCE_ID);
        safeRemoveSource(activeMap, RINGS_B_SOURCE_ID);
      };
    },
    [ringsBGeoJson, pinBGeoJson, isExcludedB],
  );

  // DOM A/B badges (font-glyph independent across WeMap & CartoDB fallback styles)
  useEffect(() => {
    if (!map || !isLoaded || !showBadges || !isMapAlive(map)) return;

    const markers: wemapgl.Marker[] = [];

    if (centerALng !== undefined && centerALat !== undefined) {
      const markerA = new wemapgl.Marker({
        element: createPinBadgeElement('A', isExcludedA),
        offset: [0, -22],
      })
        .setLngLat([centerALng, centerALat])
        .addTo(map);
      markers.push(markerA);
    }

    if (centerBLng !== undefined && centerBLat !== undefined) {
      const markerB = new wemapgl.Marker({
        element: createPinBadgeElement('B', isExcludedB),
        offset: [0, -22],
      })
        .setLngLat([centerBLng, centerBLat])
        .addTo(map);
      markers.push(markerB);
    }

    return () => {
      for (const marker of markers) {
        try {
          marker.remove();
        } catch {
          // Ignore errors when map instance was already disposed
        }
      }
    };
  }, [map, isLoaded, showBadges, centerALng, centerALat, centerBLng, centerBLat, isExcludedA, isExcludedB]);

  return null;
}
