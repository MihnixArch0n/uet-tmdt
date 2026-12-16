'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/maplibre';
import type { MapLayerMouseEvent } from 'maplibre-gl';
import type { DemographicMetric, EcommerceMetric } from '@/types/market';
import type { BreadcrumbItem } from '@/types/boundaries';
import { useMapStore } from '@/store/useMapStore';
import {
  extractRegionProperties,
  getRecommendedZoom,
  hasSubordinateBoundaries,
  loadFilteredBoundaries,
  loadWardsForProvince,
} from '@/lib/boundaries';
import {
  COUNTRY_DEFAULT_CENTER,
  COUNTRY_DEFAULT_ZOOM,
  MAX_ZOOM_BY_LEVEL,
  getMaxZoomForRegion,
} from '@/lib/camera';
import { findClickedSpecialZone, isPoiClickTarget } from '@/lib/mapInteractions';
import { loadEcommerceIndex } from '@/lib/ecommerceData';
import { loadDemographicsIndex } from '@/lib/siteDataCache';

const BOUNDARY_SOURCE_ID = 'boundary-source';
const BOUNDARY_FILL_LAYER_ID = 'boundary-fill';
const BOUNDARY_LINE_LAYER_ID = 'boundary-line';

/**
 * LAYER 1: Administrative Boundaries (Country -> Province -> Ward)
 * Handles 3-tier geojson rendering, MapLibre hover feature-state highlights,
 * active-selection outlines, and lazy per-province ward drill-down navigation.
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
  const requestCamera = useMapStore((s) => s.requestCamera);

  const [rawGeoData, setRawGeoData] = useState<GeoJSON.FeatureCollection | null>(null);
  const [demoByCode, setDemoByCode] = useState<Record<string, DemographicMetric>>({});
  const [ecomByCode, setEcomByCode] = useState<Record<string, EcommerceMetric>>({});
  const hoveredFeatureIdRef = useRef<number | string | null>(null);
  const clickSeqRef = useRef(0);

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
      map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
        ? 'crosshair'
        : '';
      clearHoverState();
    };

    const handleClick = (e: MapLayerMouseEvent) => {
      if (isCompareMode || isSiteSelectionActive) return;
      if (isPoiClickTarget(map, e.point)) return;

      const feature = e.features?.[0];
      if (!feature?.properties) return;

      const region = extractRegionProperties(
        feature.properties as Record<string, unknown>,
        activeAdminLevel
      );
      if (!region) return;

      const seq = ++clickSeqRef.current;
      const demo = region.level === 'ward' ? null : (demoByCode[region.code] ?? null);
      const ecom = region.level === 'ward' ? null : (ecomByCode[region.code] ?? null);

      if (region.level === 'country') {
        setSelectedRegion(region, demo, ecom);
        drillDownTo(region, 'province');
        return;
      }

      if (region.level === 'province') {
        if (hasSubordinateBoundaries(region.code, 'province')) {
          const clickLngLat: [number, number] = [e.lngLat.lng, e.lngLat.lat];
          void loadWardsForProvince(region.code)
            .then((wards) => {
              if (seq !== clickSeqRef.current) return;
              const storeState = useMapStore.getState();
              if (storeState.isCompareMode || storeState.isSiteSelectionActive) return;

              const specialZone = findClickedSpecialZone(clickLngLat, wards);
              if (specialZone) {
                const trail: BreadcrumbItem[] = [
                  {
                    code: 'VN',
                    name: 'Việt Nam',
                    nameEn: 'Vietnam',
                    level: 'country',
                    center: COUNTRY_DEFAULT_CENTER,
                    zoom: COUNTRY_DEFAULT_ZOOM,
                  },
                  {
                    code: region.code,
                    name: region.name,
                    ...(region.nameEn ? { nameEn: region.nameEn } : {}),
                    level: 'province',
                    center: region.center,
                    zoom: getRecommendedZoom('province', true, region.areaKm2),
                    ...(region.bbox ? { bbox: region.bbox } : {}),
                  },
                ];
                setSelectedRegion(specialZone, null, null);
                drillDownTo(specialZone, 'ward', undefined, trail);
                return;
              }

              setSelectedRegion(region, demo, ecom);
              drillDownTo(region, 'ward');
            })
            .catch(() => {
              if (seq !== clickSeqRef.current) return;
              const storeState = useMapStore.getState();
              if (storeState.isCompareMode || storeState.isSiteSelectionActive) return;
              setSelectedRegion(region, demo, ecom);
              drillDownTo(region, 'ward');
            });
        } else {
          setSelectedRegion(region, demo, ecom);
          requestCamera({
            kind: 'region',
            level: 'province',
            code: region.code,
            center: region.center,
            bbox: region.bbox,
            areaKm2: region.areaKm2,
            maxZoom: MAX_ZOOM_BY_LEVEL.province,
            preserveCloserZoom: false,
          });
        }
        return;
      }

      // Ward leaf tier: fit bbox up to per-unit maxZoom (13.5 for island Đặc khu, 11.5 otherwise)
      setSelectedRegion(region, demo, ecom);
      requestCamera({
        kind: 'region',
        level: 'ward',
        code: region.code,
        parentCode: region.parentCode,
        center: region.center,
        bbox: region.bbox,
        areaKm2: region.areaKm2,
        maxZoom: getMaxZoomForRegion('ward', region.unitType),
        preserveCloserZoom: true,
      });
    };

    map.on('mousemove', BOUNDARY_FILL_LAYER_ID, handleMouseMove);
    map.on('mouseleave', BOUNDARY_FILL_LAYER_ID, handleMouseLeave);
    map.on('click', BOUNDARY_FILL_LAYER_ID, handleClick);

    return () => {
      clickSeqRef.current += 1;
      clearHoverState();
      map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
        ? 'crosshair'
        : '';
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
    requestCamera,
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
