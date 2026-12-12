'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/maplibre';
import type { MapLayerMouseEvent } from 'maplibre-gl';
import type { DemographicMetric, EcommerceMetric } from '@/types/market';
import { useMapStore } from '@/store/useMapStore';
import {
  extractRegionProperties,
  getRecommendedZoom,
  hasSubordinateBoundaries,
  loadFilteredBoundaries,
} from '@/lib/boundaries';
import { loadEcommerceIndex } from '@/lib/ecommerceData';

const BOUNDARY_SOURCE_ID = 'boundary-source';
const BOUNDARY_FILL_LAYER_ID = 'boundary-fill';
const BOUNDARY_LINE_LAYER_ID = 'boundary-line';

let cachedDemoIndex: Record<string, DemographicMetric> | null = null;
let demoIndexPromise: Promise<Record<string, DemographicMetric>> | null = null;

async function loadDemographicsIndex(): Promise<Record<string, DemographicMetric>> {
  if (cachedDemoIndex) return cachedDemoIndex;
  if (demoIndexPromise) return demoIndexPromise;

  demoIndexPromise = fetch('/data/demographics.json')
    .then((res) => (res.ok ? (res.json() as Promise<DemographicMetric[]>) : []))
    .then((rows) => {
      const idx: Record<string, DemographicMetric> = {};
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row?.code) idx[row.code] = row;
        }
      }
      cachedDemoIndex = idx;
      return idx;
    })
    .finally(() => {
      demoIndexPromise = null;
    });

  return demoIndexPromise;
}

/**
 * LAYER 1: Administrative Boundaries (Country -> Province -> District -> Ward)
 * Handles 4-tier geojson rendering, MapLibre hover feature-state highlights,
 * active-selection outlines, and subordinate-aware drill-down navigation.
 */
export function BoundaryLayer() {
  const { current: mapRef } = useMap();

  const activeAdminLevel = useMapStore((s) => s.activeAdminLevel);
  const drillParentCode = useMapStore((s) => s.drillParentCode);
  const selectedRegion = useMapStore((s) => s.selectedRegion);
  const isCompareMode = useMapStore((s) => s.isCompareMode);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const theme = useMapStore((s) => s.theme);
  const setSelectedRegion = useMapStore((s) => s.setSelectedRegion);
  const drillDownTo = useMapStore((s) => s.drillDownTo);
  const flyToRegion = useMapStore((s) => s.flyToRegion);

  const [rawGeoData, setRawGeoData] = useState<GeoJSON.FeatureCollection | null>(null);
  const [demoByCode, setDemoByCode] = useState<Record<string, DemographicMetric>>({});
  const [ecomByCode, setEcomByCode] = useState<Record<string, EcommerceMetric>>({});
  const hoveredFeatureIdRef = useRef<number | string | null>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([loadDemographicsIndex(), loadEcommerceIndex()])
      .then(([demoIdx, ecomIdx]) => {
        if (!mounted) return;
        setDemoByCode(demoIdx);
        setEcomByCode(ecomIdx);
      })
      .catch((err) => console.error('Failed to load region metric indexes:', err));

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    hoveredFeatureIdRef.current = null;

    loadFilteredBoundaries(activeAdminLevel, drillParentCode)
      .then((data) => {
        if (mounted) setRawGeoData(data);
      })
      .catch((err) => console.error('Failed to load Layer 1 boundary GeoJSON:', err));

    return () => {
      mounted = false;
    };
  }, [activeAdminLevel, drillParentCode]);

  // Assign deterministic numeric IDs required by MapLibre setFeatureState
  const indexedGeoData = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!rawGeoData) return null;
    return {
      type: 'FeatureCollection',
      features: rawGeoData.features.map((feature, index) => ({
        ...feature,
        id: index + 1,
      })),
    };
  }, [rawGeoData]);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !indexedGeoData) return;

    const clearHoverState = () => {
      if (hoveredFeatureIdRef.current !== null && map.getSource(BOUNDARY_SOURCE_ID)) {
        try {
          map.setFeatureState(
            { source: BOUNDARY_SOURCE_ID, id: hoveredFeatureIdRef.current },
            { hover: false }
          );
        } catch {
          // ignore if source reloaded mid-transition
        }
      }
      hoveredFeatureIdRef.current = null;
    };

    const handleMouseMove = (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      if (!feature || feature.id === undefined) return;

      map.getCanvas().style.cursor = isSiteSelectionActive ? 'crosshair' : 'pointer';

      if (hoveredFeatureIdRef.current !== feature.id) {
        clearHoverState();
        hoveredFeatureIdRef.current = feature.id;
        if (map.getSource(BOUNDARY_SOURCE_ID)) {
          try {
            map.setFeatureState(
              { source: BOUNDARY_SOURCE_ID, id: feature.id },
              { hover: true }
            );
          } catch {
            // ignore transient state errors
          }
        }
      }
    };

    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = '';
      clearHoverState();
    };

    const handleClick = (e: MapLayerMouseEvent) => {
      if (isCompareMode || isSiteSelectionActive) return;

      const feature = e.features?.[0];
      if (!feature?.properties) return;

      const region = extractRegionProperties(
        feature.properties as Record<string, unknown>,
        activeAdminLevel
      );
      if (!region) return;

      const demo = demoByCode[region.code] ?? null;
      const ecom = ecomByCode[region.code] ?? null;
      setSelectedRegion(region, demo, ecom);

      if (region.level === 'country') {
        drillDownTo(region, 'province', 5.5);
        map.flyTo({ center: [106.0, 16.0], zoom: 5.5, duration: 850 });
        return;
      }

      if (region.level === 'province') {
        if (hasSubordinateBoundaries(region.code, 'province')) {
          const zoom = getRecommendedZoom('province', true);
          drillDownTo(region, 'district', zoom);
          map.flyTo({ center: region.center, zoom, duration: 900 });
        } else {
          const zoom = getRecommendedZoom('province', false);
          flyToRegion(region.center, zoom);
          map.flyTo({ center: region.center, zoom, duration: 750 });
        }
        return;
      }

      if (region.level === 'district') {
        if (hasSubordinateBoundaries(region.code, 'district')) {
          const zoom = getRecommendedZoom('district', true);
          drillDownTo(region, 'ward', zoom);
          map.flyTo({ center: region.center, zoom, duration: 900 });
        } else {
          const zoom = getRecommendedZoom('district', false);
          flyToRegion(region.center, zoom);
          map.flyTo({ center: region.center, zoom, duration: 750 });
        }
        return;
      }

      // Ward leaf tier: smooth focus onto selected ward
      const wardZoom = getRecommendedZoom('ward', false);
      flyToRegion(region.center, wardZoom);
      map.flyTo({ center: region.center, zoom: wardZoom, duration: 700 });
    };

    map.on('mousemove', BOUNDARY_FILL_LAYER_ID, handleMouseMove);
    map.on('mouseleave', BOUNDARY_FILL_LAYER_ID, handleMouseLeave);
    map.on('click', BOUNDARY_FILL_LAYER_ID, handleClick);

    return () => {
      clearHoverState();
      map.off('mousemove', BOUNDARY_FILL_LAYER_ID, handleMouseMove);
      map.off('mouseleave', BOUNDARY_FILL_LAYER_ID, handleMouseLeave);
      map.off('click', BOUNDARY_FILL_LAYER_ID, handleClick);
    };
  }, [
    mapRef,
    indexedGeoData,
    activeAdminLevel,
    isCompareMode,
    isSiteSelectionActive,
    demoByCode,
    ecomByCode,
    setSelectedRegion,
    drillDownTo,
    flyToRegion,
  ]);

  if (!indexedGeoData) return null;

  const selectedCode = selectedRegion?.code ?? '';
  const hoverLineColor = theme === 'dark' ? '#f8fafc' : '#0f172a';
  const defaultLineColor = theme === 'dark' ? '#94a3b8' : '#64748b';

  return (
    <Source id={BOUNDARY_SOURCE_ID} type="geojson" data={indexedGeoData}>
      {/* Interactive polygon fill layer for hover highlights and drill-down click targets */}
      <Layer
        id={BOUNDARY_FILL_LAYER_ID}
        type="fill"
        paint={{
          'fill-color': [
            'case',
            ['==', ['get', 'code'], selectedCode],
            '#4f46e5',
            ['boolean', ['feature-state', 'hover'], false],
            '#6366f1',
            '#3b82f6',
          ],
          'fill-opacity': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            0.18,
            ['==', ['get', 'code'], selectedCode],
            0.14,
            0.03,
          ],
        }}
      />

      {/* Administrative boundary stroke */}
      <Layer
        id={BOUNDARY_LINE_LAYER_ID}
        type="line"
        paint={{
          'line-color': [
            'case',
            ['==', ['get', 'code'], selectedCode],
            '#4f46e5',
            ['boolean', ['feature-state', 'hover'], false],
            hoverLineColor,
            defaultLineColor,
          ],
          'line-width': [
            'case',
            ['==', ['get', 'code'], selectedCode],
            2.6,
            ['boolean', ['feature-state', 'hover'], false],
            2.2,
            activeAdminLevel === 'ward' ? 1.5 : 1.2,
          ],
        }}
      />
    </Source>
  );
}
