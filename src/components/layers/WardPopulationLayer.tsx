'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import wemapgl from 'wemap-gl-js';
import {
  buildDemographicIndex,
  getMatchingWardCodes,
  loadWardBoundaries,
  loadWardDemographics,
} from '@/lib/marketData';
import { escapeHtml } from '@/lib/wemap/config';
import { useMapStore } from '@/store/useMapStore';
import {
  DEFAULT_MARKET_FILTERS,
  type GeoJsonFeatureCollection,
  type GeoJsonMultiPolygon,
  type GeoJsonPolygon,
  type WardBoundaryCollection,
  type WardDemographicMetric,
  type WardUnitType,
} from '@/types/market';
import {
  isMapAlive,
  safeAddLayer,
  safeRemoveLayer,
  safeRemoveSource,
  safeSetGeoJsonData,
  useWeMapContext,
  useWeMapStyleEffect,
} from '../map/WeMapContext';
import {
  DENSITY_COLOR_EXPR,
  DENSITY_HEIGHT_EXPR,
  getPopulationExtrusionColorExpr,
  POPULATION_COLOR_EXPR,
  POPULATION_HEIGHT_EXPR,
  WARD_POPULATION_EXTRUSION_ID,
  WARD_POPULATION_FILL_ID,
  WARD_POPULATION_OUTLINE_ID,
  WARD_POPULATION_SOURCE_ID,
} from './populationConstants';

interface JoinedWardProps {
  code: string;
  name: string;
  unitType: WardUnitType;
  areaKm2: number;
  bbox: [number, number, number, number];
  population: number;
  density: number;
  urbanizationRate: number;
  avgMonthlyIncome: number;
  hasPopulation: boolean;
  hasDensity: boolean;
  meetsFilter: boolean;
}

type JoinedWardCollection = GeoJsonFeatureCollection<
  GeoJsonPolygon | GeoJsonMultiPolygon,
  JoinedWardProps
>;

const HIGHER_PRIORITY_LAYERS = [
  'company-clusters',
  'company-unclustered-circle',
  'poi-clusters',
  'poi-unclustered-circle',
  'roads-arterial',
  'roads-street',
  'roads-alley',
];

function formatNumber(val: number, lang: 'vi' | 'en'): string {
  return new Intl.NumberFormat(lang === 'vi' ? 'vi-VN' : 'en-US').format(val);
}

function buildPopulationFillOpacityExpr(
  selectedCode: string,
): wemapgl.ExpressionSpecification {
  return [
    'case',
    ['!=', ['get', 'meetsFilter'], true],
    0.12,
    ['boolean', ['feature-state', 'hover'], false],
    0.86,
    ['==', ['get', 'code'], selectedCode],
    0.84,
    0.68,
  ];
}

function buildPopulationOutlineColorExpr(
  selectedCode: string,
  theme: 'light' | 'dark',
): wemapgl.ExpressionSpecification {
  return [
    'case',
    ['==', ['get', 'code'], selectedCode],
    '#4f46e5',
    ['boolean', ['feature-state', 'hover'], false],
    theme === 'dark' ? '#f8fafc' : '#0f172a',
    theme === 'dark' ? '#475569' : '#64748b',
  ];
}

function buildPopulationOutlineWidthExpr(
  selectedCode: string,
): wemapgl.ExpressionSpecification {
  return [
    'case',
    ['==', ['get', 'code'], selectedCode],
    2.8,
    ['boolean', ['feature-state', 'hover'], false],
    2.0,
    0.9,
  ];
}

export function WardPopulationLayer() {
  const { map, isLoaded, styleVersion } = useWeMapContext();
  const renderMode = useMapStore((s) => s.populationRenderMode);
  const metricMode = useMapStore((s) => s.populationMetricMode);
  const wardCode = useMapStore((s) => s.filters.wardCode);
  const minPopulation = useMapStore((s) => s.filters.minPopulation);
  const minDensity = useMapStore((s) => s.filters.minDensity);
  const searchQuery = useMapStore((s) => s.filters.searchQuery);
  const theme = useMapStore((s) => s.theme);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [wards, setWards] = useState<WardBoundaryCollection | null>(null);
  const [demographics, setDemographics] = useState<WardDemographicMetric[]>([]);
  const joinedGeoJsonRef = useRef<JoinedWardCollection | null>(null);
  const hoveredIdRef = useRef<string | number | null>(null);
  const popupRef = useRef<wemapgl.Popup | null>(null);

  useEffect(() => {
    if (!isSiteSelectionActive) return;
    if (popupRef.current) {
      popupRef.current.remove();
      popupRef.current = null;
    }
  }, [isSiteSelectionActive]);

  useEffect(() => {
    let active = true;
    Promise.all([loadWardBoundaries(), loadWardDemographics()])
      .then(([w, d]) => {
        if (!active) return;
        setWards(w);
        setDemographics(d);
      })
      .catch((err) => console.error('Failed to load ward population datasets:', err));
    return () => {
      active = false;
    };
  }, []);

  const demoIndex = useMemo(() => buildDemographicIndex(demographics), [demographics]);

  const matchingCodes = useMemo(() => {
    if (!wards) return new Set<string>();
    return getMatchingWardCodes(wards, demographics, {
      ...DEFAULT_MARKET_FILTERS,
      wardCode,
      minPopulation,
      minDensity,
      searchQuery,
    });
  }, [wards, demographics, wardCode, minPopulation, minDensity, searchQuery]);

  const joinedGeoJson = useMemo<JoinedWardCollection | null>(() => {
    if (!wards) return null;

    const features = wards.features.map((wf, idx) => {
      const code = wf.properties.code;
      const metric = demoIndex.get(code) ?? null;

      const hasPopulation = typeof metric?.population === 'number' && Number.isFinite(metric.population);
      const hasDensity = typeof metric?.density === 'number' && Number.isFinite(metric.density);

      const population = hasPopulation ? (metric!.population as number) : -1;
      const density = hasDensity ? (metric!.density as number) : -1;
      const urbanizationRate =
        typeof metric?.urbanizationRate === 'number' ? metric.urbanizationRate : -1;
      const avgMonthlyIncome =
        typeof metric?.avgMonthlyIncome === 'number' ? metric.avgMonthlyIncome : -1;

      const meetsFilter = matchingCodes.has(code);

      return {
        type: 'Feature' as const,
        id: idx + 1,
        geometry: wf.geometry,
        properties: {
          code,
          name: wf.properties.name,
          unitType: wf.properties.unitType,
          areaKm2: wf.properties.areaKm2,
          bbox: wf.properties.bbox,
          population,
          density,
          urbanizationRate,
          avgMonthlyIncome,
          hasPopulation,
          hasDensity,
          meetsFilter,
        },
      };
    });

    return { type: 'FeatureCollection', features };
  }, [wards, demoIndex, matchingCodes]);

  const hasJoinedGeoJson = joinedGeoJson !== null;

  useEffect(() => {
    joinedGeoJsonRef.current = joinedGeoJson;
  }, [joinedGeoJson]);

  useEffect(() => {
    if (!wards) return;
    setLayerCount('wardPopulation', matchingCodes.size);
  }, [wards, matchingCodes, setLayerCount]);

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map) || !joinedGeoJson) return;
    try {
      const source = map.getSource(WARD_POPULATION_SOURCE_ID) as wemapgl.GeoJSONSource | undefined;
      if (source && typeof source.setData === 'function') {
        source.setData(joinedGeoJson as unknown as GeoJSON.FeatureCollection);
      }
    } catch {
      // Ignore transient errors during style transitions
    }
  }, [map, isLoaded, styleVersion, joinedGeoJson]);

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
      if (map.getLayer(WARD_POPULATION_FILL_ID)) {
        map.setPaintProperty(
          WARD_POPULATION_FILL_ID,
          'fill-color',
          metricMode === 'density' ? DENSITY_COLOR_EXPR : POPULATION_COLOR_EXPR,
        );
        map.setPaintProperty(
          WARD_POPULATION_FILL_ID,
          'fill-opacity',
          buildPopulationFillOpacityExpr(selectedWardCode),
        );
      }
      if (map.getLayer(WARD_POPULATION_EXTRUSION_ID)) {
        map.setPaintProperty(
          WARD_POPULATION_EXTRUSION_ID,
          'fill-extrusion-color',
          getPopulationExtrusionColorExpr(metricMode, theme),
        );
        map.setPaintProperty(
          WARD_POPULATION_EXTRUSION_ID,
          'fill-extrusion-height',
          metricMode === 'density' ? DENSITY_HEIGHT_EXPR : POPULATION_HEIGHT_EXPR,
        );
      }
      if (map.getLayer(WARD_POPULATION_OUTLINE_ID)) {
        map.setPaintProperty(
          WARD_POPULATION_OUTLINE_ID,
          'line-color',
          buildPopulationOutlineColorExpr(selectedWardCode, theme),
        );
        map.setPaintProperty(
          WARD_POPULATION_OUTLINE_ID,
          'line-width',
          buildPopulationOutlineWidthExpr(selectedWardCode),
        );
      }
    } catch {
      // Ignore transient errors during style transitions
    }
  }, [map, isLoaded, styleVersion, renderMode, metricMode, theme, selectedWardCode]);

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      const initialGeoJson = joinedGeoJsonRef.current;
      if (!initialGeoJson) return;

      safeSetGeoJsonData(map, WARD_POPULATION_SOURCE_ID, initialGeoJson);

      const state = useMapStore.getState();
      const initialTheme = state.theme;
      const initialMetricMode = state.populationMetricMode;
      const initialSelectedWardCode =
        state.selectedEntity?.type === 'ward'
          ? state.selectedEntity.code
          : state.selectedEntity?.type === 'company' ||
            state.selectedEntity?.type === 'poi' ||
            state.selectedEntity?.type === 'road'
          ? state.selectedEntity.properties.wardCode
          : '';

      const activeColorExpr =
        initialMetricMode === 'density' ? DENSITY_COLOR_EXPR : POPULATION_COLOR_EXPR;
      const activeHeightExpr =
        initialMetricMode === 'density' ? DENSITY_HEIGHT_EXPR : POPULATION_HEIGHT_EXPR;
      const activeLayerId =
        renderMode === '3d' ? WARD_POPULATION_EXTRUSION_ID : WARD_POPULATION_FILL_ID;
      const inactiveLayerId =
        renderMode === '3d' ? WARD_POPULATION_FILL_ID : WARD_POPULATION_EXTRUSION_ID;

      safeRemoveLayer(map, inactiveLayerId);

      if (renderMode === '2d') {
        safeAddLayer(map, {
          id: WARD_POPULATION_FILL_ID,
          type: 'fill',
          source: WARD_POPULATION_SOURCE_ID,
          paint: {
            'fill-color': activeColorExpr,
            'fill-opacity': buildPopulationFillOpacityExpr(initialSelectedWardCode),
          },
        });
      } else {
        safeAddLayer(map, {
          id: WARD_POPULATION_EXTRUSION_ID,
          type: 'fill-extrusion',
          source: WARD_POPULATION_SOURCE_ID,
          paint: {
            'fill-extrusion-color': getPopulationExtrusionColorExpr(
              initialMetricMode,
              initialTheme,
            ),
            'fill-extrusion-height': activeHeightExpr,
            'fill-extrusion-base': 0,
            'fill-extrusion-opacity': 0.86,
          },
        });
      }

      safeAddLayer(map, {
        id: WARD_POPULATION_OUTLINE_ID,
        type: 'line',
        source: WARD_POPULATION_SOURCE_ID,
        paint: {
          'line-color': buildPopulationOutlineColorExpr(initialSelectedWardCode, initialTheme),
          'line-width': buildPopulationOutlineWidthExpr(initialSelectedWardCode),
        },
      });

      const removePopup = () => {
        if (popupRef.current) {
          popupRef.current.remove();
          popupRef.current = null;
        }
      };

      const clearHover = () => {
        if (hoveredIdRef.current !== null && isMapAlive(map)) {
          try {
            if (map.getSource(WARD_POPULATION_SOURCE_ID)) {
              map.setFeatureState(
                { source: WARD_POPULATION_SOURCE_ID, id: hoveredIdRef.current },
                { hover: false },
              );
            }
          } catch {
            // ignore
          }
        }
        hoveredIdRef.current = null;
        removePopup();
      };

      const onMouseMove = (e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] }) => {
        const topLayers = HIGHER_PRIORITY_LAYERS.filter((id) => Boolean(map.getLayer(id)));
        if (
          topLayers.length > 0 &&
          map.queryRenderedFeatures(e.point, { layers: topLayers }).length > 0
        ) {
          clearHover();
          return;
        }

        const feature = e.features?.[0];
        if (!feature || !feature.properties) {
          clearHover();
          return;
        }

        const siteMode = useMapStore.getState().isSiteSelectionActive;
        map.getCanvas().style.cursor = siteMode ? 'crosshair' : 'pointer';

        if (feature.id !== undefined && hoveredIdRef.current !== feature.id) {
          if (hoveredIdRef.current !== null) {
            try {
              map.setFeatureState(
                { source: WARD_POPULATION_SOURCE_ID, id: hoveredIdRef.current },
                { hover: false },
              );
            } catch {
              // ignore
            }
          }
          hoveredIdRef.current = feature.id;
          try {
            map.setFeatureState(
              { source: WARD_POPULATION_SOURCE_ID, id: feature.id },
              { hover: true },
            );
          } catch {
            // ignore
          }
        }

        if (siteMode) {
          removePopup();
          return;
        }

        const props = feature.properties as unknown as Partial<JoinedWardProps>;
        const lang = useMapStore.getState().language;
        const popLabel = lang === 'vi' ? 'Dân số' : 'Population';
        const densLabel = lang === 'vi' ? 'Mật độ' : 'Density';
        const urbLabel = lang === 'vi' ? 'Đô thị hóa' : 'Urbanization';
        const densUnit = lang === 'vi' ? 'ng/km²' : 'ppl/km²';
        const noData = lang === 'vi' ? 'Chưa có' : 'N/A';

        const popText =
          typeof props.population === 'number' && props.population >= 0
            ? formatNumber(props.population, lang)
            : noData;
        const densText =
          typeof props.density === 'number' && props.density >= 0
            ? `${formatNumber(Math.round(props.density), lang)} ${densUnit}`
            : noData;
        const urbText =
          typeof props.urbanizationRate === 'number' && props.urbanizationRate >= 0
            ? `${props.urbanizationRate.toFixed(1)}%`
            : noData;

        const html = `
          <div class="gis-popup-card">
            <div class="gis-popup-header">
              <strong class="gis-popup-title" style="margin:0;">${escapeHtml(props.name)}</strong>
            </div>
            <div class="gis-popup-row">
              <span class="gis-popup-muted">${popLabel}:</span>
              <strong>${escapeHtml(popText)}</strong>
            </div>
            <div class="gis-popup-row">
              <span class="gis-popup-muted">${densLabel}:</span>
              <strong style="color:#ea580c;">${escapeHtml(densText)}</strong>
            </div>
            <div class="gis-popup-row">
              <span class="gis-popup-muted">${urbLabel}:</span>
              <strong style="color:#059669;">${escapeHtml(urbText)}</strong>
            </div>
          </div>
        `;

        if (!isMapAlive(map)) return;
        if (!popupRef.current) {
          popupRef.current = new wemapgl.Popup({
            closeButton: false,
            closeOnClick: false,
            className: 'gis-map-popup gis-map-popup-hover',
            maxWidth: '260px',
            offset: 12,
          });
        }
        popupRef.current.setLngLat(e.lngLat).setHTML(html).addTo(map);
      };

      const onMouseLeave = () => {
        clearHover();
        map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
          ? 'crosshair'
          : '';
      };

      const onClick = (e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] }) => {
        if (useMapStore.getState().isSiteSelectionActive) return;

        const topLayers = HIGHER_PRIORITY_LAYERS.filter((id) => Boolean(map.getLayer(id)));
        if (topLayers.length > 0) {
          const hits = map.queryRenderedFeatures(e.point, { layers: topLayers });
          if (hits.length > 0) return;
        }

        const feature = e.features?.[0];
        const props = feature?.properties as Record<string, unknown> | undefined;
        if (!props?.code || !props?.name) return;

        removePopup();
        setSelectedEntity({
          type: 'ward',
          code: String(props.code),
          name: String(props.name),
          unitType: props.unitType as WardUnitType | undefined,
          areaKm2: typeof props.areaKm2 === 'number' ? props.areaKm2 : null,
        });
      };

      map.on('mousemove', activeLayerId, onMouseMove);
      map.on('mouseleave', activeLayerId, onMouseLeave);
      map.on('click', activeLayerId, onClick);

      return () => {
        clearHover();
        if (isMapAlive(map)) {
          map.off('mousemove', activeLayerId, onMouseMove);
          map.off('mouseleave', activeLayerId, onMouseLeave);
          map.off('click', activeLayerId, onClick);
          map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
            ? 'crosshair'
            : '';
        }
        safeRemoveLayer(map, WARD_POPULATION_OUTLINE_ID);
        safeRemoveLayer(map, WARD_POPULATION_FILL_ID);
        safeRemoveLayer(map, WARD_POPULATION_EXTRUSION_ID);
        safeRemoveSource(map, WARD_POPULATION_SOURCE_ID);
      };
    },
    [hasJoinedGeoJson, renderMode, setSelectedEntity],
  );

  return null;
}
