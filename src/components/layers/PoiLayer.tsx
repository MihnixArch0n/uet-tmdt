'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import wemapgl from 'wemap-gl-js';
import {
  getPoiCategoryLabel,
  POI_CATEGORY_COLORS,
} from '@/lib/i18n/categoryTranslations';
import { filterPois, loadPois } from '@/lib/marketData';
import { escapeHtml } from '@/lib/wemap/config';
import { useMapStore } from '@/store/useMapStore';
import {
  DEFAULT_MARKET_FILTERS,
  type PoiCategory,
  type PoiCollection,
  type PoiProperties,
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

const SOURCE_ID = 'pois-source';
const CLUSTER_LAYER_ID = 'poi-clusters';
const CLUSTER_COUNT_LAYER_ID = 'poi-cluster-count';
const POINT_LAYER_ID = 'poi-unclustered-circle';
const HIGHER_PRIORITY_COMPANY_LAYERS = [
  'company-clusters',
  'company-unclustered-circle',
];

const POI_COLOR_MATCH_EXPR: wemapgl.ExpressionSpecification = [
  'match',
  ['get', 'category'],
  'retail',
  POI_CATEGORY_COLORS.retail,
  'logistics',
  POI_CATEGORY_COLORS.logistics,
  'fnb',
  POI_CATEGORY_COLORS.fnb,
  'education',
  POI_CATEGORY_COLORS.education,
  'healthcare',
  POI_CATEGORY_COLORS.healthcare,
  'tourism_service',
  POI_CATEGORY_COLORS.tourism_service,
  '#64748b',
];

function buildPoiRadiusExpr(selectedId: string): wemapgl.ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    9,
    ['case', ['==', ['get', 'id'], selectedId], 10, 5.5],
    13,
    ['case', ['==', ['get', 'id'], selectedId], 11, 7.5],
    16,
    ['case', ['==', ['get', 'id'], selectedId], 12, 9],
  ];
}

function buildPoiStrokeWidthExpr(selectedId: string): wemapgl.ExpressionSpecification {
  return ['case', ['==', ['get', 'id'], selectedId], 3, 2];
}

export function PoiLayer() {
  const { map, isLoaded, styleVersion } = useWeMapContext();
  const wardCode = useMapStore((s) => s.filters.wardCode);
  const poiCategories = useMapStore((s) => s.filters.poiCategories);
  const searchQuery = useMapStore((s) => s.filters.searchQuery);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [rawPois, setRawPois] = useState<PoiCollection | null>(null);
  const filteredPoisRef = useRef<PoiCollection | null>(null);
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
    loadPois()
      .then((collection) => {
        if (active) setRawPois(collection);
      })
      .catch((err) => console.error('Failed to load POIs:', err));
    return () => {
      active = false;
    };
  }, []);

  const filteredPois = useMemo<PoiCollection | null>(() => {
    if (!rawPois) return null;
    return filterPois(rawPois, {
      ...DEFAULT_MARKET_FILTERS,
      wardCode,
      poiCategories,
      searchQuery,
    });
  }, [rawPois, wardCode, poiCategories, searchQuery]);

  const hasFilteredPois = filteredPois !== null;

  useEffect(() => {
    filteredPoisRef.current = filteredPois;
  }, [filteredPois]);

  useEffect(() => {
    if (!filteredPois) return;
    setLayerCount('pois', filteredPois.features.length);
  }, [filteredPois, setLayerCount]);

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map) || !filteredPois) return;
    try {
      const source = map.getSource(SOURCE_ID) as wemapgl.GeoJSONSource | undefined;
      if (source && typeof source.setData === 'function') {
        source.setData(filteredPois as unknown as GeoJSON.FeatureCollection);
      }
    } catch {
      // Ignore transient errors during style transitions
    }
  }, [map, isLoaded, styleVersion, filteredPois]);

  const selectedPoiId = selectedEntity?.type === 'poi' ? selectedEntity.id : '';

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map)) return;
    try {
      if (map.getLayer(POINT_LAYER_ID)) {
        map.setPaintProperty(POINT_LAYER_ID, 'circle-radius', buildPoiRadiusExpr(selectedPoiId));
        map.setPaintProperty(
          POINT_LAYER_ID,
          'circle-stroke-width',
          buildPoiStrokeWidthExpr(selectedPoiId),
        );
      }
    } catch {
      // Ignore transient errors during style transitions
    }
  }, [map, isLoaded, styleVersion, selectedPoiId]);

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      const initialPois = filteredPoisRef.current;
      if (!initialPois) return;

      const initialSelected = useMapStore.getState().selectedEntity;
      const initialSelectedPoiId =
        initialSelected?.type === 'poi' ? initialSelected.id : '';

      safeSetGeoJsonData(map, SOURCE_ID, initialPois, {
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 48,
      });

      // Warm orange/amber clusters for POIs (distinct from indigo/violet company clusters)
      safeAddLayer(map, {
        id: CLUSTER_LAYER_ID,
        type: 'circle',
        source: SOURCE_ID,
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': [
            'step',
            ['get', 'point_count'],
            '#f59e0b',
            10,
            '#ea580c',
            30,
            '#dc2626',
          ],
          'circle-radius': [
            'step',
            ['get', 'point_count'],
            14,
            10,
            19,
            30,
            24,
          ],
          'circle-stroke-width': 2.2,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': 0.92,
        },
      });

      safeAddLayer(map, {
        id: CLUSTER_COUNT_LAYER_ID,
        type: 'symbol',
        source: SOURCE_ID,
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': resolveMapTextFont(map, 'bold'),
          'text-size': 11.5,
          'text-allow-overlap': true,
        },
        paint: {
          'text-color': '#ffffff',
        },
      });

      safeAddLayer(map, {
        id: POINT_LAYER_ID,
        type: 'circle',
        source: SOURCE_ID,
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': POI_COLOR_MATCH_EXPR,
          'circle-radius': buildPoiRadiusExpr(initialSelectedPoiId),
          'circle-stroke-width': buildPoiStrokeWidthExpr(initialSelectedPoiId),
          'circle-stroke-color': '#ffffff',
          'circle-opacity': 0.95,
        },
      });

      const removePopup = () => {
        if (popupRef.current) {
          popupRef.current.remove();
          popupRef.current = null;
        }
      };

      const hasCompanyHit = (point: wemapgl.PointLike): boolean => {
        const companyLayers = HIGHER_PRIORITY_COMPANY_LAYERS.filter((id) =>
          Boolean(map.getLayer(id)),
        );
        return (
          companyLayers.length > 0 &&
          map.queryRenderedFeatures(point, { layers: companyLayers }).length > 0
        );
      };

      const onClusterClick = async (
        e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] },
      ) => {
        if (useMapStore.getState().isSiteSelectionActive) return;
        if (hasCompanyHit(e.point)) return;
        const feature = e.features?.[0];
        if (!feature || feature.geometry.type !== 'Point') return;
        const clusterId = feature.properties?.cluster_id as number | undefined;
        if (clusterId === undefined) return;

        const source = map.getSource(SOURCE_ID) as wemapgl.GeoJSONSource | undefined;
        if (!source || typeof source.getClusterExpansionZoom !== 'function') return;

        source.getClusterExpansionZoom(clusterId, (err, zoom) => {
          if (err || !isMapAlive(map) || zoom === null || zoom === undefined) return;
          const [lng, lat] = (feature.geometry as { type: 'Point'; coordinates: [number, number] }).coordinates;
          if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
          map.easeTo({
            center: [lng, lat],
            zoom: Math.min(zoom + 0.6, 17),
            duration: 500,
          });
        });
      };

      const onPoiClick = (
        e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] },
      ) => {
        if (useMapStore.getState().isSiteSelectionActive) return;
        if (hasCompanyHit(e.point)) return;
        const feature = e.features?.[0];
        if (!feature || feature.geometry.type !== 'Point') return;

        const props = feature.properties as unknown as Partial<PoiProperties> | undefined;
        if (!props?.id || !props?.name || !props?.category) return;

        const coords = (feature.geometry as { type: 'Point'; coordinates: [number, number] })
          .coordinates;
        const [lng, lat] = coords;
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

        const category = props.category as PoiCategory;
        const poiProps: PoiProperties = {
          id: String(props.id),
          name: String(props.name),
          category,
          subCategory: String(props.subCategory ?? ''),
          ...(props.brand ? { brand: String(props.brand) } : {}),
          address: String(props.address ?? ''),
          wardCode: String(props.wardCode ?? ''),
          wardName: String(props.wardName ?? ''),
          regionCode: String(props.regionCode ?? ''),
          dataSource: props.dataSource === 'official' ? 'official' : 'mock',
        };

        removePopup();
        setSelectedEntity({
          type: 'poi',
          id: poiProps.id,
          name: poiProps.name,
          properties: poiProps,
          coordinates: [lng, lat],
        });
      };

      const onPointHover = (
        e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] },
      ) => {
        if (useMapStore.getState().isSiteSelectionActive) {
          removePopup();
          map.getCanvas().style.cursor = 'crosshair';
          return;
        }
        if (hasCompanyHit(e.point)) {
          removePopup();
          return;
        }
        const feature = e.features?.[0];
        if (!feature || feature.geometry.type !== 'Point') {
          removePopup();
          return;
        }

        const props = feature.properties as unknown as Partial<PoiProperties> | undefined;
        if (!props?.id || !props?.name || !props?.category) {
          removePopup();
          return;
        }

        const [lng, lat] = (feature.geometry as { type: 'Point'; coordinates: [number, number] })
          .coordinates;
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
          removePopup();
          return;
        }

        map.getCanvas().style.cursor = 'pointer';

        const category = props.category as PoiCategory;
        const lang = useMapStore.getState().language;
        const catColor = POI_CATEGORY_COLORS[category] ?? '#64748b';
        const catLabel = getPoiCategoryLabel(category, lang);
        const isOfficial = props.dataSource === 'official';
        const mockBadgeHtml = !isOfficial
          ? `<span class="gis-popup-pill">${escapeHtml(lang === 'vi' ? 'Mẫu' : 'Mock')}</span>`
          : '';
        const subtitle = String(props.address || props.wardName || '');

        const html = `
          <div class="gis-popup-card">
            <div class="gis-popup-badges">
              <span class="gis-popup-pill" style="color:#ffffff;background:${catColor};">
                ${escapeHtml(catLabel)}
              </span>
              ${mockBadgeHtml}
            </div>
            <div class="gis-popup-title">${escapeHtml(props.name)}</div>
            <div class="gis-popup-sub">${escapeHtml(subtitle)}</div>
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
        popupRef.current.setLngLat([lng, lat]).setHTML(html).addTo(map);
      };

      const onPointLeave = () => {
        removePopup();
        map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
          ? 'crosshair'
          : '';
      };

      const onClusterEnter = (e: wemapgl.MapMouseEvent) => {
        if (!useMapStore.getState().isSiteSelectionActive && !hasCompanyHit(e.point)) {
          map.getCanvas().style.cursor = 'pointer';
        }
      };

      const onClusterLeave = (e: wemapgl.MapMouseEvent) => {
        if (!useMapStore.getState().isSiteSelectionActive && !hasCompanyHit(e.point)) {
          map.getCanvas().style.cursor = '';
        }
      };

      map.on('click', CLUSTER_LAYER_ID, onClusterClick);
      map.on('click', POINT_LAYER_ID, onPoiClick);
      map.on('mouseenter', POINT_LAYER_ID, onPointHover);
      map.on('mousemove', POINT_LAYER_ID, onPointHover);
      map.on('mouseleave', POINT_LAYER_ID, onPointLeave);
      map.on('mouseenter', CLUSTER_LAYER_ID, onClusterEnter);
      map.on('mouseleave', CLUSTER_LAYER_ID, onClusterLeave);

      return () => {
        removePopup();
        if (isMapAlive(map)) {
          map.off('click', CLUSTER_LAYER_ID, onClusterClick);
          map.off('click', POINT_LAYER_ID, onPoiClick);
          map.off('mouseenter', POINT_LAYER_ID, onPointHover);
          map.off('mousemove', POINT_LAYER_ID, onPointHover);
          map.off('mouseleave', POINT_LAYER_ID, onPointLeave);
          map.off('mouseenter', CLUSTER_LAYER_ID, onClusterEnter);
          map.off('mouseleave', CLUSTER_LAYER_ID, onClusterLeave);
          map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
            ? 'crosshair'
            : '';
        }
        safeRemoveLayer(map, POINT_LAYER_ID);
        safeRemoveLayer(map, CLUSTER_COUNT_LAYER_ID);
        safeRemoveLayer(map, CLUSTER_LAYER_ID);
        safeRemoveSource(map, SOURCE_ID);
      };
    },
    [hasFilteredPois, setSelectedEntity],
  );

  return null;
}
