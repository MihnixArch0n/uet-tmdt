'use client';

import React, { useMemo } from 'react';
import { Layer, Source } from 'react-map-gl/maplibre';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { createConcentricRingsGeoJson } from '@/lib/spatial';
import { MIN_POPULATION_THRESHOLD } from '@/types/site-selection';

const RINGS_SOURCE_ID = 'site-buffer-rings-source';
const RINGS_FILL_LAYER_ID = 'site-buffer-rings-fill';
const RINGS_LINE_LAYER_ID = 'site-buffer-rings-line';
const PIN_SOURCE_ID = 'site-buffer-pin-source';
const PIN_HALO_LAYER_ID = 'site-buffer-pin-halo';
const PIN_CORE_LAYER_ID = 'site-buffer-pin-core';

/**
 * Renders the 3 concentric buffer rings (0–1km, 1–2km, 2–3km) and candidate site pin
 * inside MapLibre GL using atomic Zustand selectors.
 */
export function SiteBufferLayer() {
  const lastSiteAnalysis = useMapStore((s) => s.lastSiteAnalysis);
  const detailedResult = useSiteScoringStore((s) => s.detailedResult);

  const activeCenter = lastSiteAnalysis
    ? detailedResult?.center ?? lastSiteAnalysis.center
    : null;
  const centerLng = activeCenter?.[0];
  const centerLat = activeCenter?.[1];

  const isExcluded = Boolean(
    lastSiteAnalysis &&
      (detailedResult
        ? detailedResult.isExclusionTriggered
        : lastSiteAnalysis.estimatedPopulation < MIN_POPULATION_THRESHOLD)
  );

  const ringsGeoJson = useMemo(() => {
    if (centerLng === undefined || centerLat === undefined) return null;
    return createConcentricRingsGeoJson([centerLng, centerLat]);
  }, [centerLng, centerLat]);

  const pinGeoJson = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (centerLng === undefined || centerLat === undefined) return null;
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            score: lastSiteAnalysis?.suitabilityScore ?? 0,
            excluded: isExcluded,
          },
          geometry: {
            type: 'Point',
            coordinates: [centerLng, centerLat],
          },
        },
      ],
    };
  }, [centerLng, centerLat, lastSiteAnalysis?.suitabilityScore, isExcluded]);

  if (!ringsGeoJson || !pinGeoJson) return null;

  return (
    <>
      <Source id={RINGS_SOURCE_ID} type="geojson" data={ringsGeoJson}>
        <Layer
          id={RINGS_FILL_LAYER_ID}
          type="fill"
          paint={{
            'fill-color': isExcluded
              ? [
                  'match',
                  ['get', 'ring'],
                  1,
                  '#ef4444',
                  2,
                  '#f87171',
                  '#fca5a5',
                ]
              : [
                  'match',
                  ['get', 'ring'],
                  1,
                  '#10b981',
                  2,
                  '#f59e0b',
                  '#3b82f6',
                ],
            'fill-opacity': [
              'match',
              ['get', 'ring'],
              1,
              0.24,
              2,
              0.15,
              0.09,
            ],
          }}
        />
        <Layer
          id={RINGS_LINE_LAYER_ID}
          type="line"
          paint={{
            'line-color': isExcluded
              ? [
                  'match',
                  ['get', 'ring'],
                  1,
                  '#dc2626',
                  2,
                  '#ef4444',
                  '#f87171',
                ]
              : [
                  'match',
                  ['get', 'ring'],
                  1,
                  '#059669',
                  2,
                  '#d97706',
                  '#2563eb',
                ],
            'line-width': ['match', ['get', 'ring'], 1, 2.2, 2, 1.8, 1.5],
            'line-dasharray': [3, 2],
          }}
        />
      </Source>

      <Source id={PIN_SOURCE_ID} type="geojson" data={pinGeoJson}>
        <Layer
          id={PIN_HALO_LAYER_ID}
          type="circle"
          paint={{
            'circle-radius': 13,
            'circle-color': isExcluded ? '#ef4444' : '#f59e0b',
            'circle-opacity': 0.28,
          }}
        />
        <Layer
          id={PIN_CORE_LAYER_ID}
          type="circle"
          paint={{
            'circle-radius': 7,
            'circle-color': isExcluded ? '#dc2626' : '#f59e0b',
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#ffffff',
          }}
        />
      </Source>
    </>
  );
}
