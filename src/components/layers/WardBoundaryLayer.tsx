'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type wemapgl from 'wemap-gl-js';
import {
  getMatchingWardCodes,
  loadWardBoundaries,
  loadWardDemographics,
} from '@/lib/marketData';
import { useMapStore } from '@/store/useMapStore';
import type {
  WardBoundaryCollection,
  WardDemographicMetric,
  WardUnitType,
} from '@/types/market';
import {
  isMapAlive,
  resolveMapTextFont,
  safeAddLayer,
  safeRemoveLayer,
  safeRemoveSource,
  safeSetGeoJsonData,
  useWeMapContext,
  useWeMapStyleEffect,
} from '../map/WeMapContext';

const SOURCE_ID = 'ward-boundaries-source';
const LABEL_SOURCE_ID = 'ward-boundaries-label-source';
const FILL_LAYER_ID = 'ward-boundaries-fill';
const LINE_LAYER_ID = 'ward-boundaries-line';
const LABEL_LAYER_ID = 'ward-boundaries-label';

function buildWardFillColorExpr(selectedCode: string): wemapgl.ExpressionSpecification {
  return [
    'case',
    ['==', ['get', 'code'], selectedCode],
    '#4f46e5',
    ['boolean', ['feature-state', 'hover'], false],
    '#6366f1',
    '#3b82f6',
  ];
}

function buildWardFillOpacityExpr(
  selectedCode: string,
  showWardPopulation: boolean,
): number | wemapgl.ExpressionSpecification {
  if (showWardPopulation) return 0;
  return [
    'case',
    ['!=', ['get', 'matchesFilter'], true],
    0.01,
    ['==', ['get', 'code'], selectedCode],
    0.16,
    ['boolean', ['feature-state', 'hover'], false],
    0.14,
    0.03,
  ];
}

function buildWardLineColorExpr(
  selectedCode: string,
  theme: 'light' | 'dark',
): wemapgl.ExpressionSpecification {
  const defaultStroke = theme === 'dark' ? '#64748b' : '#475569';
  const hoverStroke = theme === 'dark' ? '#e2e8f0' : '#0f172a';
  return [
    'case',
    ['==', ['get', 'code'], selectedCode],
    '#4f46e5',
    ['boolean', ['feature-state', 'hover'], false],
    hoverStroke,
    defaultStroke,
  ];
}

function buildWardLineWidthExpr(selectedCode: string): wemapgl.ExpressionSpecification {
  return [
    'case',
    ['==', ['get', 'code'], selectedCode],
    2.6,
    ['boolean', ['feature-state', 'hover'], false],
    1.9,
    1.0,
  ];
}

export function WardBoundaryLayer() {
  const { map, isLoaded, styleVersion } = useWeMapContext();
  const theme = useMapStore((s) => s.theme);
  const filters = useMapStore((s) => s.filters);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const showWardPopulation = useMapStore((s) => s.layers.wardPopulation);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const fitBounds = useMapStore((s) => s.fitBounds);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [rawWards, setRawWards] = useState<WardBoundaryCollection | null>(null);
  const [demographics, setDemographics] = useState<WardDemographicMetric[]>([]);
  const hoveredIdRef = useRef<string | number | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([loadWardBoundaries(), loadWardDemographics()])
      .then(([wards, demos]) => {
        if (!active) return;
        setRawWards(wards);
        setDemographics(demos);
      })
      .catch((err) => console.error('Failed to load ward boundaries:', err));
    return () => {
      active = false;
    };
  }, []);

  const hasActiveFilter = Boolean(
    filters.wardCode ||
      filters.minPopulation !== null ||
      filters.minDensity !== null ||
      filters.searchQuery.trim() ||
      filters.dataSourceFilter !== 'all',
  );

  const matchingCodes = useMemo(() => {
    if (!rawWards) return new Set<string>();
    return getMatchingWardCodes(rawWards, demographics, filters);
  }, [rawWards, demographics, filters]);

  const indexedWards = useMemo<WardBoundaryCollection | null>(() => {
    if (!rawWards) return null;
    return {
      type: 'FeatureCollection',
      features: rawWards.features.map((f, idx) => ({
        ...f,
        id: idx + 1,
        properties: {
          ...f.properties,
          // Attach helper flag via type-compatible spread
          ...({
            matchesFilter: !hasActiveFilter || matchingCodes.has(f.properties.code),
          } as Record<string, unknown>),
        },
      })),
    };
  }, [rawWards, hasActiveFilter, matchingCodes]);

  useEffect(() => {
    if (!rawWards) return;
    setLayerCount('wardBoundaries', matchingCodes.size);
  }, [rawWards, matchingCodes, setLayerCount]);

  const selectedWardCode =
    selectedEntity?.type === 'ward'
      ? selectedEntity.code
      : selectedEntity?.type === 'company' ||
        selectedEntity?.type === 'poi' ||
        selectedEntity?.type === 'road'
      ? selectedEntity.properties.wardCode
      : '';

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map)) return;
    try {
      if (map.getLayer(FILL_LAYER_ID)) {
        map.setPaintProperty(FILL_LAYER_ID, 'fill-color', buildWardFillColorExpr(selectedWardCode));
        map.setPaintProperty(
          FILL_LAYER_ID,
          'fill-opacity',
          buildWardFillOpacityExpr(selectedWardCode, showWardPopulation),
        );
      }
      if (map.getLayer(LINE_LAYER_ID)) {
        map.setPaintProperty(
          LINE_LAYER_ID,
          'line-color',
          buildWardLineColorExpr(selectedWardCode, theme),
        );
        map.setPaintProperty(LINE_LAYER_ID, 'line-width', buildWardLineWidthExpr(selectedWardCode));
      }
      if (map.getLayer(LABEL_LAYER_ID)) {
        map.setPaintProperty(
          LABEL_LAYER_ID,
          'text-color',
          theme === 'dark' ? '#cbd5e1' : '#334155',
        );
        map.setPaintProperty(
          LABEL_LAYER_ID,
          'text-halo-color',
          theme === 'dark' ? '#0f172a' : '#ffffff',
        );
      }
    } catch {
      // Ignore transient errors during style transitions
    }
  }, [map, isLoaded, styleVersion, theme, selectedWardCode, showWardPopulation]);

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      if (!indexedWards) return;

      safeSetGeoJsonData(map, SOURCE_ID, indexedWards);
      // Keep symbol labels on a dedicated source so feature-state hover updates on
      // SOURCE_ID never invalidate SymbolBucket paint state in wemap-gl-js.
      safeSetGeoJsonData(map, LABEL_SOURCE_ID, indexedWards);

      const state = useMapStore.getState();
      const initialTheme = state.theme;
      const initialShowWardPopulation = state.layers.wardPopulation;
      const initialSelectedWardCode =
        state.selectedEntity?.type === 'ward'
          ? state.selectedEntity.code
          : state.selectedEntity?.type === 'company' ||
            state.selectedEntity?.type === 'poi' ||
            state.selectedEntity?.type === 'road'
          ? state.selectedEntity.properties.wardCode
          : '';
      const labelColor = initialTheme === 'dark' ? '#cbd5e1' : '#334155';
      const labelHalo = initialTheme === 'dark' ? '#0f172a' : '#ffffff';

      safeAddLayer(map, {
        id: FILL_LAYER_ID,
        type: 'fill',
        source: SOURCE_ID,
        paint: {
          'fill-color': buildWardFillColorExpr(initialSelectedWardCode),
          'fill-opacity': buildWardFillOpacityExpr(
            initialSelectedWardCode,
            initialShowWardPopulation,
          ),
        },
      });

      safeAddLayer(map, {
        id: LINE_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        layout: {
          'line-join': 'round',
        },
        paint: {
          'line-color': buildWardLineColorExpr(initialSelectedWardCode, initialTheme),
          'line-width': buildWardLineWidthExpr(initialSelectedWardCode),
          'line-opacity': [
            'case',
            ['!=', ['get', 'matchesFilter'], true],
            0.25,
            0.78,
          ],
        },
      });

      safeAddLayer(map, {
        id: LABEL_LAYER_ID,
        type: 'symbol',
        source: LABEL_SOURCE_ID,
        minzoom: 10.6,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': resolveMapTextFont(map, 'regular'),
          'text-size': 11,
          'text-max-width': 8,
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': labelColor,
          'text-halo-color': labelHalo,
          'text-halo-width': 1.4,
          'text-opacity': [
            'case',
            ['!=', ['get', 'matchesFilter'], true],
            0.35,
            0.9,
          ],
        },
      });

      const clearHover = () => {
        if (hoveredIdRef.current !== null && isMapAlive(map)) {
          try {
            if (map.getSource(SOURCE_ID)) {
              map.setFeatureState(
                { source: SOURCE_ID, id: hoveredIdRef.current },
                { hover: false },
              );
            }
          } catch {
            // ignore
          }
        }
        hoveredIdRef.current = null;
      };

      const onMouseMove = (e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] }) => {
        const feature = e.features?.[0];
        if (!feature || feature.id === undefined) return;
        const siteMode = useMapStore.getState().isSiteSelectionActive;
        map.getCanvas().style.cursor = siteMode ? 'crosshair' : 'pointer';

        if (hoveredIdRef.current !== feature.id) {
          clearHover();
          hoveredIdRef.current = feature.id;
          try {
            map.setFeatureState({ source: SOURCE_ID, id: feature.id }, { hover: true });
          } catch {
            // ignore
          }
        }
      };

      const onMouseLeave = () => {
        map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
          ? 'crosshair'
          : '';
        clearHover();
      };

      const onClick = (e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] }) => {
        if (useMapStore.getState().isSiteSelectionActive) return;
        if (useMapStore.getState().layers.wardPopulation) return;

        // Avoid intercepting clicks on higher-priority point/road layers
        const topLayers = [
          'company-clusters',
          'company-unclustered-circle',
          'poi-clusters',
          'poi-unclustered-circle',
          'roads-arterial',
          'roads-street',
          'roads-alley',
        ].filter((id) => Boolean(map.getLayer(id)));
        if (topLayers.length > 0) {
          const hits = map.queryRenderedFeatures(e.point, { layers: topLayers });
          if (hits.length > 0) return;
        }

        const feature = e.features?.[0];
        const props = feature?.properties as Record<string, unknown> | undefined;
        if (!props?.code || !props?.name) return;

        const code = String(props.code);
        const name = String(props.name);
        const unitType = props.unitType as WardUnitType | undefined;
        const areaKm2 = typeof props.areaKm2 === 'number' ? props.areaKm2 : null;

        setSelectedEntity({
          type: 'ward',
          code,
          name,
          ...(unitType ? { unitType } : {}),
          areaKm2,
        });

        // Parse bbox safely (WeMap serializes nested arrays as JSON strings in queryRenderedFeatures)
        let bbox: [number, number, number, number] | null = null;
        if (Array.isArray(props.bbox) && props.bbox.length === 4) {
          bbox = props.bbox as [number, number, number, number];
        } else if (typeof props.bbox === 'string') {
          try {
            const parsed = JSON.parse(props.bbox);
            if (Array.isArray(parsed) && parsed.length === 4) {
              bbox = parsed as [number, number, number, number];
            }
          } catch {
            // ignore
          }
        }
        if (bbox) {
          fitBounds(bbox, { duration: 750 });
        }
      };

      map.on('mousemove', FILL_LAYER_ID, onMouseMove);
      map.on('mouseleave', FILL_LAYER_ID, onMouseLeave);
      map.on('click', FILL_LAYER_ID, onClick);

      return () => {
        clearHover();
        if (isMapAlive(map)) {
          map.off('mousemove', FILL_LAYER_ID, onMouseMove);
          map.off('mouseleave', FILL_LAYER_ID, onMouseLeave);
          map.off('click', FILL_LAYER_ID, onClick);
          map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
            ? 'crosshair'
            : '';
        }
        safeRemoveLayer(map, LABEL_LAYER_ID);
        safeRemoveLayer(map, LINE_LAYER_ID);
        safeRemoveLayer(map, FILL_LAYER_ID);
        safeRemoveSource(map, LABEL_SOURCE_ID);
        safeRemoveSource(map, SOURCE_ID);
      };
    },
    [indexedWards, setSelectedEntity, fitBounds],
  );

  return null;
}
