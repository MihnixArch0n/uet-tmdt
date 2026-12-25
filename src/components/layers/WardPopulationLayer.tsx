'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import wemapgl from 'wemap-gl-js';
import {
  buildDemographicIndex,
  loadWardBoundaries,
  loadWardDemographics,
} from '@/lib/marketData';
import { escapeHtml } from '@/lib/wemap/config';
import { useMapStore } from '@/store/useMapStore';
import type {
  GeoJsonFeatureCollection,
  GeoJsonMultiPolygon,
  GeoJsonPolygon,
  WardBoundaryCollection,
  WardDemographicMetric,
  WardUnitType,
} from '@/types/market';
import {
  isMapAlive,
  safeAddLayer,
  safeRemoveLayer,
  safeRemoveSource,
  safeSetGeoJsonData,
  useWeMapStyleEffect,
} from '../map/WeMapContext';
import {
  DENSITY_COLOR_EXPR,
  DENSITY_HEIGHT_EXPR,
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

function formatNumber(val: number, lang: 'vi' | 'en'): string {
  return new Intl.NumberFormat(lang === 'vi' ? 'vi-VN' : 'en-US').format(val);
}

export function WardPopulationLayer() {
  const renderMode = useMapStore((s) => s.populationRenderMode);
  const metricMode = useMapStore((s) => s.populationMetricMode);
  const filters = useMapStore((s) => s.filters);
  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const fitBounds = useMapStore((s) => s.fitBounds);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [wards, setWards] = useState<WardBoundaryCollection | null>(null);
  const [demographics, setDemographics] = useState<WardDemographicMetric[]>([]);
  const hoveredIdRef = useRef<string | number | null>(null);
  const popupRef = useRef<wemapgl.Popup | null>(null);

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

  const { joinedGeoJson, matchingCount } = useMemo<{
    joinedGeoJson: JoinedWardCollection | null;
    matchingCount: number;
  }>(() => {
    if (!wards) return { joinedGeoJson: null, matchingCount: 0 };

    let count = 0;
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

      const meetsWard = !filters.wardCode || code === filters.wardCode;
      const meetsMinPop =
        filters.minPopulation === null || (hasPopulation && population >= filters.minPopulation);
      const meetsMinDens =
        filters.minDensity === null || (hasDensity && density >= filters.minDensity);
      const meetsSource =
        filters.dataSourceFilter === 'all' ||
        !metric ||
        metric.dataSource === filters.dataSourceFilter;

      const meetsFilter = meetsWard && meetsMinPop && meetsMinDens && meetsSource;
      if (meetsFilter) count += 1;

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

    return {
      joinedGeoJson: { type: 'FeatureCollection', features },
      matchingCount: count,
    };
  }, [wards, demoIndex, filters]);

  useEffect(() => {
    if (!wards) return;
    setLayerCount('wardPopulation', matchingCount);
  }, [wards, matchingCount, setLayerCount]);

  const selectedWardCode =
    selectedEntity?.type === 'ward'
      ? selectedEntity.code
      : selectedEntity?.type === 'company' ||
        selectedEntity?.type === 'poi' ||
        selectedEntity?.type === 'road'
      ? selectedEntity.properties.wardCode
      : '';

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      if (!joinedGeoJson) return;

      safeSetGeoJsonData(map, WARD_POPULATION_SOURCE_ID, joinedGeoJson);

      const activeColorExpr =
        metricMode === 'density' ? DENSITY_COLOR_EXPR : POPULATION_COLOR_EXPR;
      const activeHeightExpr =
        metricMode === 'density' ? DENSITY_HEIGHT_EXPR : POPULATION_HEIGHT_EXPR;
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
            'fill-opacity': [
              'case',
              ['!=', ['get', 'meetsFilter'], true],
              0.12,
              ['boolean', ['feature-state', 'hover'], false],
              0.86,
              ['==', ['get', 'code'], selectedWardCode],
              0.84,
              0.68,
            ],
          },
        });
      } else {
        safeAddLayer(map, {
          id: WARD_POPULATION_EXTRUSION_ID,
          type: 'fill-extrusion',
          source: WARD_POPULATION_SOURCE_ID,
          paint: {
            'fill-extrusion-color': activeColorExpr,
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
          'line-color': [
            'case',
            ['==', ['get', 'code'], selectedWardCode],
            '#4f46e5',
            ['boolean', ['feature-state', 'hover'], false],
            theme === 'dark' ? '#f8fafc' : '#0f172a',
            theme === 'dark' ? '#475569' : '#64748b',
          ],
          'line-width': [
            'case',
            ['==', ['get', 'code'], selectedWardCode],
            2.8,
            ['boolean', ['feature-state', 'hover'], false],
            2.0,
            0.9,
          ],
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
          <div style="min-width:190px;font-family:system-ui,sans-serif;font-size:12px;color:#0f172a;line-height:1.4;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-bottom:4px;margin-bottom:5px;border-bottom:1px solid #e2e8f0;">
              <strong style="font-size:12px;color:#0f172a;">${escapeHtml(props.name)}</strong>
              <span style="font-family:monospace;font-size:10px;color:#64748b;">${escapeHtml(props.code)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;gap:12px;font-size:11px;">
              <span style="color:#64748b;">${popLabel}:</span>
              <strong style="color:#0f172a;">${escapeHtml(popText)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;gap:12px;font-size:11px;margin-top:2px;">
              <span style="color:#64748b;">${densLabel}:</span>
              <strong style="color:#ea580c;">${escapeHtml(densText)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;gap:12px;font-size:11px;margin-top:2px;">
              <span style="color:#64748b;">${urbLabel}:</span>
              <strong style="color:#059669;">${escapeHtml(urbText)}</strong>
            </div>
          </div>
        `;

        if (!popupRef.current) {
          popupRef.current = new wemapgl.Popup({
            closeButton: false,
            closeOnClick: false,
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

        setSelectedEntity({
          type: 'ward',
          code: String(props.code),
          name: String(props.name),
          unitType: props.unitType as WardUnitType | undefined,
          areaKm2: typeof props.areaKm2 === 'number' ? props.areaKm2 : null,
        });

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
    [
      joinedGeoJson,
      renderMode,
      metricMode,
      theme,
      language,
      selectedWardCode,
      setSelectedEntity,
      fitBounds,
    ],
  );

  return null;
}
