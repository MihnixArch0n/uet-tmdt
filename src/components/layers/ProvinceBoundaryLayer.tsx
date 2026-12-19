'use client';

import { useEffect, useState } from 'react';
import type wemapgl from 'wemap-gl-js';
import { loadProvinceBoundary } from '@/lib/marketData';
import { useMapStore } from '@/store/useMapStore';
import type { ProvinceBoundaryCollection } from '@/types/market';
import {
  safeAddLayer,
  safeRemoveLayer,
  safeRemoveSource,
  safeSetGeoJsonData,
  useWeMapStyleEffect,
} from '../map/WeMapContext';

const SOURCE_ID = 'province-boundary-source';
const FILL_LAYER_ID = 'province-boundary-fill';
const LINE_LAYER_ID = 'province-boundary-line';

export function ProvinceBoundaryLayer() {
  const theme = useMapStore((s) => s.theme);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [data, setData] = useState<ProvinceBoundaryCollection | null>(null);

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

  const isProvinceSelected = selectedEntity?.type === 'province';

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      if (!data) return;

      safeSetGeoJsonData(map, SOURCE_ID, data);

      const lineColor = isProvinceSelected
        ? '#4f46e5'
        : theme === 'dark'
        ? '#38bdf8'
        : '#0369a1';
      const fillColor = theme === 'dark' ? '#0ea5e9' : '#0284c7';

      safeAddLayer(map, {
        id: FILL_LAYER_ID,
        type: 'fill',
        source: SOURCE_ID,
        paint: {
          'fill-color': fillColor,
          'fill-opacity': isProvinceSelected ? 0.08 : 0.025,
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
          'line-width': isProvinceSelected ? 3.5 : 2.6,
          'line-opacity': 0.92,
        },
      });

      return () => {
        safeRemoveLayer(map, LINE_LAYER_ID);
        safeRemoveLayer(map, FILL_LAYER_ID);
        safeRemoveSource(map, SOURCE_ID);
      };
    },
    [data, theme, isProvinceSelected],
  );

  return null;
}
