'use client';

import { useEffect, useRef, useState } from 'react';
import type wemapgl from 'wemap-gl-js';
import { loadProvinceBoundary } from '@/lib/marketData';
import { useMapStore } from '@/store/useMapStore';
import type { ProvinceBoundaryCollection } from '@/types/market';
import {
  isMapAlive,
  safeAddLayer,
  safeRemoveLayer,
  safeRemoveSource,
  safeSetGeoJsonData,
  useWeMapContext,
  useWeMapStyleEffect,
} from '../map/WeMapContext';

const SOURCE_ID = 'province-boundary-source';
const FILL_LAYER_ID = 'province-boundary-fill';
const LINE_LAYER_ID = 'province-boundary-line';

export function ProvinceBoundaryLayer() {
  const { map, isLoaded, styleVersion } = useWeMapContext();
  const theme = useMapStore((s) => s.theme);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [data, setData] = useState<ProvinceBoundaryCollection | null>(null);
  const dataRef = useRef<ProvinceBoundaryCollection | null>(null);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    let active = true;
    loadProvinceBoundary()
      .then((collection) => {
        if (!active) return;
        setData(collection);
        setLayerCount('provinceBoundary', collection.features.length);
      })
      .catch((err) => console.error('Failed to load province boundary:', err));
    return () => {
      active = false;
    };
  }, [setLayerCount]);

  const hasData = data !== null;
  const isProvinceSelected = selectedEntity?.type === 'province';

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map)) return;
    try {
      const lineColor = isProvinceSelected
        ? '#4f46e5'
        : theme === 'dark'
          ? '#38bdf8'
          : '#0369a1';
      const fillColor = theme === 'dark' ? '#0ea5e9' : '#0284c7';

      if (map.getLayer(FILL_LAYER_ID)) {
        map.setPaintProperty(FILL_LAYER_ID, 'fill-color', fillColor);
        map.setPaintProperty(
          FILL_LAYER_ID,
          'fill-opacity',
          isProvinceSelected ? 0.08 : 0.025,
        );
      }
      if (map.getLayer(LINE_LAYER_ID)) {
        map.setPaintProperty(LINE_LAYER_ID, 'line-color', lineColor);
        map.setPaintProperty(
          LINE_LAYER_ID,
          'line-width',
          isProvinceSelected ? 3.5 : 2.6,
        );
      }
    } catch {
      // Ignore transient errors during style transitions
    }
  }, [map, isLoaded, styleVersion, theme, isProvinceSelected]);

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      const currentData = dataRef.current;
      if (!currentData) return;

      safeSetGeoJsonData(map, SOURCE_ID, currentData);

      const state = useMapStore.getState();
      const initialTheme = state.theme;
      const initialSelected = state.selectedEntity?.type === 'province';

      const lineColor = initialSelected
        ? '#4f46e5'
        : initialTheme === 'dark'
          ? '#38bdf8'
          : '#0369a1';
      const fillColor = initialTheme === 'dark' ? '#0ea5e9' : '#0284c7';

      safeAddLayer(map, {
        id: FILL_LAYER_ID,
        type: 'fill',
        source: SOURCE_ID,
        paint: {
          'fill-color': fillColor,
          'fill-opacity': initialSelected ? 0.08 : 0.025,
        },
      });

      safeAddLayer(map, {
        id: LINE_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': lineColor,
          'line-width': initialSelected ? 3.5 : 2.6,
          'line-opacity': 0.92,
        },
      });

      return () => {
        safeRemoveLayer(map, LINE_LAYER_ID);
        safeRemoveLayer(map, FILL_LAYER_ID);
        safeRemoveSource(map, SOURCE_ID);
      };
    },
    [hasData],
  );

  return null;
}
