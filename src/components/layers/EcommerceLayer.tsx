'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/maplibre';
import type { MapLayerMouseEvent } from 'maplibre-gl';
import { DemographicMetric, EcommerceMetric, RegionProperties } from '@/types/market';
import { useMapStore } from '@/store/useMapStore';
import { extractRegionProperties, loadFilteredBoundaries } from '@/lib/boundaries';
import {
  computeChoroplethScale,
  getMetricValue,
  loadEcommerceIndex,
  NO_DATA_COLOR_DARK,
  NO_DATA_COLOR_LIGHT,
} from '@/lib/ecommerceData';
import { loadDemographicsIndex } from '@/lib/siteDataCache';
import { isPoiClickTarget } from '@/lib/mapInteractions';
import { EcommerceHoverPopup } from './EcommerceHoverPopup';

const ECOMMERCE_FILL_LAYER_ID = 'ecommerce-choropleth-fill';

/**
 * LAYER 3: Purchasing Power & E-Commerce Readiness (EBI)
 * Renders data-driven MapLibre choropleth fills, filter highlight masks,
 * hover tooltips with explicit "No data" handling, and click routing.
 */
export function EcommerceLayer() {
  const [recordsByCode, setRecordsByCode] = useState<Record<string, EcommerceMetric>>({});
  const [demoByCode, setDemoByCode] = useState<Record<string, DemographicMetric>>({});
  const [boundaryGeo, setBoundaryGeo] = useState<GeoJSON.FeatureCollection | null>(null);

  const activeEcommerceMetric = useMapStore((s) => s.activeEcommerceMetric);
  const matchedRegionCodes = useMapStore((s) => s.matchedRegionCodes);
  const isCompareMode = useMapStore((s) => s.isCompareMode);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const compareRegions = useMapStore((s) => s.compareRegions);
  const theme = useMapStore((s) => s.theme);
  const setSelectedRegion = useMapStore((s) => s.setSelectedRegion);
  const assignCompareRegion = useMapStore((s) => s.assignCompareRegion);
  const activeAdminLevel = useMapStore((s) => s.activeAdminLevel);
  const drillParentCode = useMapStore((s) => s.drillParentCode);

  const { current: mapRef } = useMap();

  useEffect(() => {
    let mounted = true;
    Promise.all([loadEcommerceIndex(), loadDemographicsIndex()])
      .then(([ecomIdx, demoIdx]) => {
        if (!mounted) return;
        setRecordsByCode(ecomIdx);
        setDemoByCode(demoIdx);
      })
      .catch((err) => console.error('Failed to load Layer 3 market metrics:', err));

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (activeAdminLevel === 'ward') {
      return;
    }

    let mounted = true;
    loadFilteredBoundaries(activeAdminLevel, drillParentCode)
      .then((data) => {
        if (mounted) setBoundaryGeo(data);
      })
      .catch((err) => console.error('Failed to load boundary GeoJSON for Layer 3:', err));

    return () => {
      mounted = false;
    };
  }, [activeAdminLevel, drillParentCode]);

  const scopedScaleRecords = useMemo(() => {
    if (!boundaryGeo || activeAdminLevel === 'ward') return [];
    const renderedCodes = new Set(
      boundaryGeo.features
        .map((f) => String(f.properties?.code ?? ''))
        .filter(Boolean)
    );
    return Object.values(recordsByCode).filter((rec) => renderedCodes.has(rec.code));
  }, [boundaryGeo, recordsByCode, activeAdminLevel]);

  const scale = useMemo(() => {
    return computeChoroplethScale(scopedScaleRecords, activeEcommerceMetric);
  }, [scopedScaleRecords, activeEcommerceMetric]);

  const enrichedGeoJson = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!boundaryGeo || activeAdminLevel === 'ward') return null;
    const matchedSet = matchedRegionCodes ? new Set(matchedRegionCodes) : null;
    const [slotACode, slotBCode] = compareRegions;

    return {
      ...boundaryGeo,
      features: boundaryGeo.features.map((feature) => {
        const props = (feature.properties ?? {}) as Partial<RegionProperties>;
        const code = props.code ?? '';
        const metric = recordsByCode[code];
        const activeValue = getMetricValue(metric, activeEcommerceMetric);
        const isMatched = matchedSet ? matchedSet.has(code) : true;
        const compareSlot = isCompareMode
          ? code === slotACode
            ? 'A'
            : code === slotBCode
            ? 'B'
            : ''
          : '';

        return {
          ...feature,
          properties: {
            ...props,
            activeValue: activeValue ?? -1,
            hasData: activeValue !== null,
            isMatched,
            compareSlot,
          },
        };
      }),
    };
  }, [boundaryGeo, recordsByCode, activeEcommerceMetric, matchedRegionCodes, compareRegions, isCompareMode, activeAdminLevel]);

  useEffect(() => {
    if (!mapRef || activeAdminLevel === 'ward') return;
    const map = mapRef.getMap();

    const handleClick = (e: MapLayerMouseEvent) => {
      if (isSiteSelectionActive) return;
      if (isPoiClickTarget(map, e.point)) return;
      const feature = e.features?.[0];
      if (!feature?.properties) return;
      const region = extractRegionProperties(
        feature.properties as Record<string, unknown>,
        activeAdminLevel,
        [e.lngLat.lng, e.lngLat.lat]
      );
      if (!region) return;

      if (isCompareMode) {
        assignCompareRegion(region);
      } else {
        const ecomMetric = region.level === 'ward' ? null : recordsByCode[region.code] ?? null;
        const demoMetric = region.level === 'ward' ? null : demoByCode[region.code] ?? null;
        setSelectedRegion(region, demoMetric, ecomMetric);
      }
    };

    map.on('click', ECOMMERCE_FILL_LAYER_ID, handleClick);

    return () => {
      map.off('click', ECOMMERCE_FILL_LAYER_ID, handleClick);
    };
  }, [
    mapRef,
    recordsByCode,
    demoByCode,
    activeAdminLevel,
    isCompareMode,
    isSiteSelectionActive,
    assignCompareRegion,
    setSelectedRegion,
  ]);

  if (activeAdminLevel === 'ward' || !enrichedGeoJson) return null;

  const noDataColor = theme === 'dark' ? NO_DATA_COLOR_DARK : NO_DATA_COLOR_LIGHT;

  const fillColorExpression: unknown =
    scale.hasData && scale.stops.length >= 2
      ? [
          'case',
          ['!', ['get', 'hasData']],
          noDataColor,
          [
            'interpolate',
            ['linear'],
            ['get', 'activeValue'],
            ...scale.stops.flatMap((stop) => [stop.value, stop.color]),
          ],
        ]
      : noDataColor;

  const fillOpacityExpression: unknown = matchedRegionCodes
    ? ['case', ['get', 'isMatched'], 0.82, 0.15]
    : 0.72;

  return (
    <>
      <Source id="ecommerce-source" type="geojson" data={enrichedGeoJson}>
        <Layer
          id={ECOMMERCE_FILL_LAYER_ID}
          type="fill"
          paint={{
            'fill-color': fillColorExpression as never,
            'fill-opacity': fillOpacityExpression as never,
          }}
        />
        <Layer
          id="ecommerce-choropleth-outline"
          type="line"
          paint={{
            'line-color': [
              'case',
              ['==', ['get', 'compareSlot'], 'A'],
              '#4f46e5',
              ['==', ['get', 'compareSlot'], 'B'],
              '#d97706',
              ['get', 'isMatched'],
              '#1e293b',
              '#94a3b8',
            ] as never,
            'line-width': [
              'case',
              ['!=', ['get', 'compareSlot'], ''],
              3,
              matchedRegionCodes ? ['case', ['get', 'isMatched'], 2, 0.5] : 1,
            ] as never,
          }}
        />
      </Source>

      <EcommerceHoverPopup
        layerId={ECOMMERCE_FILL_LAYER_ID}
        recordsByCode={recordsByCode}
        activeEcommerceMetric={activeEcommerceMetric}
      />
    </>
  );
}
