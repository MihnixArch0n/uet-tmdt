'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/maplibre';
import type { MapLayerMouseEvent } from 'maplibre-gl';
import type { DemographicMetric, EcommerceMetric } from '@/types/market';
import { useMapStore } from '@/store/useMapStore';
import { extractRegionProperties, loadFilteredBoundaries } from '@/lib/boundaries';
import { loadEcommerceIndex } from '@/lib/ecommerceData';
import { loadCachedDemographicsList } from '@/lib/siteDataCache';
import {
  DemographicRecord,
  isFiniteNumber,
  resolveDemographicProvenance,
} from '@/components/analytics/demographicHelpers';
import {
  DENSITY_COLOR_EXPR,
  DENSITY_HEIGHT_EXPR,
  parseAdminLevel,
  POPULATION_COLOR_EXPR,
  POPULATION_HEIGHT_EXPR,
  POPULATION_LAYER_2D_ID,
  POPULATION_LAYER_3D_ID,
  POPULATION_LAYER_OUTLINE_ID,
  POPULATION_SOURCE_ID,
  PopulationRenderMode,
} from './populationConstants';
import { PopulationHoverPopup } from './PopulationHoverPopup';
import { PopulationControlCard } from './PopulationControlCard';

/**
 * =============================================================================
 * LAYER 2: Population & Demographic Distribution (2D Choropleth & 3D Extrusion)
 * OWNED BY: MEMBER 3 (Đàm Hồng Quân)
 * Responsibilities:
 * 1. Join demographics.json with administrative boundaries using `code`
 * 2. Render interactive 2D Choropleth and 3D Extrusion by density / population
 * 3. Delegate hover state/Popup to PopulationHoverPopup (zero mousemove re-renders here)
 * 4. Sync display controls with MapLegend via atomic Zustand selectors
 * =============================================================================
 */
export function PopulationLayer() {
  const { current: mapRef } = useMap();

  // Atomic Zustand selectors (strictly adhering to state-zustand.md)
  const selectedRegion = useMapStore((state) => state.selectedRegion);
  const setSelectedRegion = useMapStore((state) => state.setSelectedRegion);
  const minPopulation = useMapStore((state) => state.filters.minPopulation);
  const isSiteSelectionActive = useMapStore((state) => state.isSiteSelectionActive);
  const isCompareMode = useMapStore((state) => state.isCompareMode);
  const assignCompareRegion = useMapStore((state) => state.assignCompareRegion);
  const setViewState = useMapStore((state) => state.setViewState);
  const renderMode = useMapStore((state) => state.populationRenderMode);
  const setRenderMode = useMapStore((state) => state.setPopulationRenderMode);
  const metricMode = useMapStore((state) => state.populationMetricMode);
  const activeAdminLevel = useMapStore((state) => state.activeAdminLevel);
  const drillParentCode = useMapStore((state) => state.drillParentCode);

  const [boundaries, setBoundaries] = useState<GeoJSON.FeatureCollection | null>(null);
  const [demographics, setDemographics] = useState<DemographicRecord[]>([]);
  const [ecomByCode, setEcomByCode] = useState<Record<string, EcommerceMetric>>({});

  useEffect(() => {
    let isCancelled = false;

    Promise.all([loadCachedDemographicsList(), loadEcommerceIndex()])
      .then(([demoData, ecomIdx]) => {
        if (!isCancelled) {
          setDemographics(demoData);
          setEcomByCode(ecomIdx);
        }
      })
      .catch((err) => {
        console.error('Failed to load Layer 2 population datasets:', err);
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  useEffect(() => {
    if (activeAdminLevel === 'ward') {
      return;
    }

    let isCancelled = false;

    loadFilteredBoundaries(activeAdminLevel, drillParentCode)
      .then((boundaryData) => {
        if (!isCancelled) {
          setBoundaries(boundaryData);
        }
      })
      .catch((err) => {
        console.error('Failed to load filtered Layer 2 boundaries:', err);
      });

    return () => {
      isCancelled = true;
    };
  }, [activeAdminLevel, drillParentCode]);

  const demoByCode = useMemo(() => {
    const map = new Map<string, DemographicRecord>();
    for (const item of demographics) {
      map.set(item.code, item);
    }
    return map;
  }, [demographics]);

  // Join boundary geometries with demographic attributes by administrative code
  const joinedGeoJson = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!boundaries || activeAdminLevel === 'ward') return null;

    return {
      type: 'FeatureCollection',
      features: boundaries.features.map((feature, index) => {
        const code = String(feature.properties?.code ?? '');
        const level = parseAdminLevel(feature.properties?.level);
        const metric = demoByCode.get(code) ?? null;

        const hasPopulation = isFiniteNumber(metric?.population);
        const hasDensity = isFiniteNumber(metric?.density);
        const hasUrbanization = isFiniteNumber(metric?.urbanizationRate);

        const populationValue = hasPopulation ? metric!.population : null;
        const densityValue = hasDensity ? metric!.density : null;
        const urbanizationValue = hasUrbanization ? metric!.urbanizationRate : null;

        const meetsFilter =
          !minPopulation || (populationValue !== null && populationValue >= minPopulation);
        const provenance = resolveDemographicProvenance(metric, level);

        return {
          ...feature,
          id: index + 1,
          properties: {
            ...feature.properties,
            // Numeric attributes guarded by explicit has* booleans for MapLibre expressions
            population: populationValue ?? -1,
            density: densityValue ?? -1,
            urbanizationRate: urbanizationValue ?? -1,
            hasPopulation,
            hasDensity,
            hasUrbanization,
            provenance,
            meetsFilter,
          },
        };
      }),
    };
  }, [boundaries, demoByCode, minPopulation, activeAdminLevel]);

  const activeLayerId = renderMode === '3d' ? POPULATION_LAYER_3D_ID : POPULATION_LAYER_2D_ID;
  const activeColorExpr = metricMode === 'density' ? DENSITY_COLOR_EXPR : POPULATION_COLOR_EXPR;
  const activeHeightExpr = metricMode === 'density' ? DENSITY_HEIGHT_EXPR : POPULATION_HEIGHT_EXPR;
  const selectedCode = selectedRegion?.code ?? '';

  // Trigger smooth 650ms MapLibre camera easeTo and let BaseMap's onMove sync viewState.
  // Only fall back to setViewState directly when map instance is unavailable.
  const handleToggleRenderMode = useCallback(
    (nextMode: PopulationRenderMode) => {
      setRenderMode(nextMode);
      const map = mapRef?.getMap();
      const targetPitch = nextMode === '3d' ? 48 : 0;
      const targetBearing = nextMode === '3d' ? -15 : 0;

      if (map) {
        map.easeTo({
          pitch: targetPitch,
          bearing: targetBearing,
          duration: 650,
        });
      } else {
        setViewState({ pitch: targetPitch, bearing: targetBearing });
      }
    },
    [mapRef, setRenderMode, setViewState]
  );

  // Click handler for region inspection or Compare Mode assignment
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || !joinedGeoJson) return;

    const handleClick = (e: MapLayerMouseEvent) => {
      if (isSiteSelectionActive) return;

      const feature = e.features?.[0];
      if (!feature?.properties) return;

      const props = feature.properties;
      const region = extractRegionProperties(
        props as Record<string, unknown>,
        activeAdminLevel,
        [e.lngLat.lng, e.lngLat.lat]
      );
      if (!region) return;

      if (isCompareMode) {
        assignCompareRegion(region);
        return;
      }

      const demo = (
        region.level === 'ward' ? null : demoByCode.get(region.code) ?? null
      ) as DemographicMetric | null;
      const ecom = region.level === 'ward' ? null : ecomByCode[region.code] ?? null;

      setSelectedRegion(region, demo, ecom);
    };

    map.on('click', activeLayerId, handleClick);
    return () => {
      map.off('click', activeLayerId, handleClick);
    };
  }, [
    mapRef,
    joinedGeoJson,
    activeLayerId,
    activeAdminLevel,
    demoByCode,
    ecomByCode,
    isSiteSelectionActive,
    isCompareMode,
    assignCompareRegion,
    setSelectedRegion,
  ]);

  if (activeAdminLevel === 'ward' || !joinedGeoJson) return null;

  return (
    <>
      <Source id={POPULATION_SOURCE_ID} type="geojson" data={joinedGeoJson}>
        {/* 2D Choropleth Fill Layer */}
        {renderMode === '2d' && (
          <Layer
            id={POPULATION_LAYER_2D_ID}
            type="fill"
            paint={{
              'fill-color': activeColorExpr,
              'fill-opacity': [
                'case',
                ['!=', ['get', 'meetsFilter'], true],
                0.14,
                ['boolean', ['feature-state', 'hover'], false],
                0.86,
                ['==', ['get', 'code'], selectedCode],
                0.84,
                0.7,
              ],
            }}
          />
        )}

        {/* 3D Extrusion Layer */}
        {renderMode === '3d' && (
          <Layer
            id={POPULATION_LAYER_3D_ID}
            type="fill-extrusion"
            paint={{
              'fill-extrusion-color': activeColorExpr,
              'fill-extrusion-height': activeHeightExpr,
              'fill-extrusion-base': 0,
              'fill-extrusion-opacity': 0.85,
            }}
          />
        )}

        {/* Interactive Highlight Border */}
        <Layer
          id={POPULATION_LAYER_OUTLINE_ID}
          type="line"
          paint={{
            'line-color': [
              'case',
              ['==', ['get', 'code'], selectedCode],
              '#4f46e5',
              ['boolean', ['feature-state', 'hover'], false],
              '#0f172a',
              '#64748b',
            ],
            'line-width': [
              'case',
              ['==', ['get', 'code'], selectedCode],
              2.8,
              ['boolean', ['feature-state', 'hover'], false],
              2.2,
              1.1,
            ],
          }}
        />
      </Source>

      {/* Isolated Hover Listener + MapLibre Popup (does not re-render Source/Layer) */}
      <PopulationHoverPopup activeLayerId={activeLayerId} demoByCode={demoByCode} />

      {/* Compact Layer 2 Control Card */}
      <PopulationControlCard
        unitCount={demographics.length}
        onToggleRenderMode={handleToggleRenderMode}
      />
    </>
  );
}
