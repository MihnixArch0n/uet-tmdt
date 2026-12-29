'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import wemapgl from 'wemap-gl-js';
import { getRoadClassLabel, ROAD_CLASS_COLORS } from '@/lib/i18n/categoryTranslations';
import { filterRoads, loadRoads } from '@/lib/marketData';
import { escapeHtml } from '@/lib/wemap/config';
import { useMapStore } from '@/store/useMapStore';
import {
  DEFAULT_MARKET_FILTERS,
  type RoadClass,
  type RoadCollection,
  type RoadProperties,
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

const SOURCE_ID = 'roads-source';
const CASING_LAYER_ID = 'roads-casing';
const ALLEY_LAYER_ID = 'roads-alley';
const STREET_LAYER_ID = 'roads-street';
const ARTERIAL_LAYER_ID = 'roads-arterial';
const LABEL_LAYER_ID = 'roads-label';

const INTERACTIVE_ROAD_LAYERS = [ARTERIAL_LAYER_ID, STREET_LAYER_ID, ALLEY_LAYER_ID];
const HIGHER_PRIORITY_POINT_LAYERS = [
  'company-clusters',
  'company-unclustered-circle',
  'poi-clusters',
  'poi-unclustered-circle',
];

function computeLineStringMidpoint(coords: number[][]): [number, number] | null {
  if (coords.length === 0) return null;
  const first = coords[0];
  if (coords.length === 1) {
    return Number.isFinite(first[0]) && Number.isFinite(first[1])
      ? [first[0], first[1]]
      : null;
  }

  const toRad = Math.PI / 180;
  const segLengths: number[] = [];
  let total = 0;

  for (let i = 1; i < coords.length; i += 1) {
    const a = coords[i - 1];
    const b = coords[i];
    const dLat = (b[1] - a[1]) * toRad;
    const dLng = (b[0] - a[0]) * toRad;
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const h =
      sinLat * sinLat +
      Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * sinLng * sinLng;
    const dist = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
    segLengths.push(dist);
    total += dist;
  }

  if (total === 0) {
    return Number.isFinite(first[0]) && Number.isFinite(first[1])
      ? [first[0], first[1]]
      : null;
  }

  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < segLengths.length; i += 1) {
    const segLen = segLengths[i];
    if (acc + segLen >= half) {
      const a = coords[i];
      const b = coords[i + 1];
      const t = segLen > 0 ? (half - acc) / segLen : 0;
      const lng = a[0] + (b[0] - a[0]) * t;
      const lat = a[1] + (b[1] - a[1]) * t;
      return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
    }
    acc += segLen;
  }

  const last = coords[coords.length - 1];
  return Number.isFinite(last[0]) && Number.isFinite(last[1])
    ? [last[0], last[1]]
    : null;
}

function buildRoadColorExpr(
  roadClass: RoadClass,
  selectedId: string,
): wemapgl.ExpressionSpecification {
  return [
    'case',
    ['==', ['get', 'id'], selectedId],
    '#4f46e5',
    ROAD_CLASS_COLORS[roadClass],
  ];
}

function buildAlleyWidthExpr(selectedId: string): wemapgl.ExpressionSpecification {
  return ['case', ['==', ['get', 'id'], selectedId], 3.0, 1.6];
}

function buildStreetWidthExpr(selectedId: string): wemapgl.ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    8,
    1.2,
    14,
    ['case', ['==', ['get', 'id'], selectedId], 4.6, 2.8],
  ];
}

function buildArterialWidthExpr(selectedId: string): wemapgl.ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    8,
    2.2,
    14,
    ['case', ['==', ['get', 'id'], selectedId], 6.2, 4.4],
  ];
}

export function RoadNetworkLayer() {
  const { map, isLoaded, styleVersion } = useWeMapContext();
  const wardCode = useMapStore((s) => s.filters.wardCode);
  const roadClasses = useMapStore((s) => s.filters.roadClasses);
  const searchQuery = useMapStore((s) => s.filters.searchQuery);
  const theme = useMapStore((s) => s.theme);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [rawRoads, setRawRoads] = useState<RoadCollection | null>(null);
  const rawRoadsRef = useRef<RoadCollection | null>(null);
  const filteredRoadsRef = useRef<RoadCollection | null>(null);
  const popupRef = useRef<wemapgl.Popup | null>(null);

  useEffect(() => {
    if (!isSiteSelectionActive) return;
    if (popupRef.current) {
      popupRef.current.remove();
      popupRef.current = null;
    }
  }, [isSiteSelectionActive]);

  useEffect(() => {
    rawRoadsRef.current = rawRoads;
  }, [rawRoads]);

  useEffect(() => {
    let active = true;
    loadRoads()
      .then((collection) => {
        if (active) setRawRoads(collection);
      })
      .catch((err) => console.error('Failed to load roads:', err));
    return () => {
      active = false;
    };
  }, []);

  const filteredRoads = useMemo<RoadCollection | null>(() => {
    if (!rawRoads) return null;
    return filterRoads(rawRoads, {
      ...DEFAULT_MARKET_FILTERS,
      wardCode,
      roadClasses,
      searchQuery,
    });
  }, [rawRoads, wardCode, roadClasses, searchQuery]);

  const hasFilteredRoads = filteredRoads !== null;

  useEffect(() => {
    filteredRoadsRef.current = filteredRoads;
  }, [filteredRoads]);

  useEffect(() => {
    if (!filteredRoads) return;
    setLayerCount('roads', filteredRoads.features.length);
  }, [filteredRoads, setLayerCount]);

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map) || !filteredRoads) return;
    try {
      const source = map.getSource(SOURCE_ID) as wemapgl.GeoJSONSource | undefined;
      if (source && typeof source.setData === 'function') {
        source.setData(filteredRoads as unknown as GeoJSON.FeatureCollection);
      }
    } catch {
      // Ignore transient errors during style transitions
    }
  }, [map, isLoaded, styleVersion, filteredRoads]);

  const selectedRoadId = selectedEntity?.type === 'road' ? selectedEntity.id : '';

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map)) return;
    try {
      if (map.getLayer(CASING_LAYER_ID)) {
        map.setPaintProperty(
          CASING_LAYER_ID,
          'line-color',
          theme === 'dark' ? '#0f172a' : '#ffffff',
        );
      }
      if (map.getLayer(ALLEY_LAYER_ID)) {
        map.setPaintProperty(ALLEY_LAYER_ID, 'line-color', buildRoadColorExpr('alley', selectedRoadId));
        map.setPaintProperty(ALLEY_LAYER_ID, 'line-width', buildAlleyWidthExpr(selectedRoadId));
      }
      if (map.getLayer(STREET_LAYER_ID)) {
        map.setPaintProperty(STREET_LAYER_ID, 'line-color', buildRoadColorExpr('street', selectedRoadId));
        map.setPaintProperty(STREET_LAYER_ID, 'line-width', buildStreetWidthExpr(selectedRoadId));
      }
      if (map.getLayer(ARTERIAL_LAYER_ID)) {
        map.setPaintProperty(
          ARTERIAL_LAYER_ID,
          'line-color',
          buildRoadColorExpr('arterial', selectedRoadId),
        );
        map.setPaintProperty(ARTERIAL_LAYER_ID, 'line-width', buildArterialWidthExpr(selectedRoadId));
      }
      if (map.getLayer(LABEL_LAYER_ID)) {
        map.setPaintProperty(
          LABEL_LAYER_ID,
          'text-color',
          theme === 'dark' ? '#e2e8f0' : '#1e293b',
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
  }, [map, isLoaded, styleVersion, theme, selectedRoadId]);

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      const initialRoads = filteredRoadsRef.current;
      if (!initialRoads) return;

      safeSetGeoJsonData(map, SOURCE_ID, initialRoads);

      const initialTheme = useMapStore.getState().theme;
      const initialSelected = useMapStore.getState().selectedEntity;
      const initialSelectedRoadId =
        initialSelected?.type === 'road' ? initialSelected.id : '';
      const casingColor = initialTheme === 'dark' ? '#0f172a' : '#ffffff';

      // Subtle casing under arterial & street roads for crisp figure-ground contrast
      safeAddLayer(map, {
        id: CASING_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        filter: ['in', ['get', 'roadClass'], ['literal', ['arterial', 'street']]],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': casingColor,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            8,
            ['match', ['get', 'roadClass'], 'arterial', 3.4, 2.0],
            14,
            ['match', ['get', 'roadClass'], 'arterial', 6.8, 4.4],
          ],
          'line-opacity': 0.72,
        },
      });

      // Alleys (dashed, visible at zoom >= 12)
      safeAddLayer(map, {
        id: ALLEY_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        minzoom: 12,
        filter: ['==', ['get', 'roadClass'], 'alley'],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': buildRoadColorExpr('alley', initialSelectedRoadId),
          'line-width': buildAlleyWidthExpr(initialSelectedRoadId),
          'line-dasharray': [2, 1.5],
          'line-opacity': 0.85,
        },
      });

      // Streets
      safeAddLayer(map, {
        id: STREET_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        filter: ['==', ['get', 'roadClass'], 'street'],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': buildRoadColorExpr('street', initialSelectedRoadId),
          'line-width': buildStreetWidthExpr(initialSelectedRoadId),
          'line-opacity': 0.9,
        },
      });

      // Arterials (topmost road class)
      safeAddLayer(map, {
        id: ARTERIAL_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        filter: ['==', ['get', 'roadClass'], 'arterial'],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': buildRoadColorExpr('arterial', initialSelectedRoadId),
          'line-width': buildArterialWidthExpr(initialSelectedRoadId),
          'line-opacity': 0.94,
        },
      });

      // Road labels at street zoom
      safeAddLayer(map, {
        id: LABEL_LAYER_ID,
        type: 'symbol',
        source: SOURCE_ID,
        minzoom: 12.2,
        filter: ['in', ['get', 'roadClass'], ['literal', ['arterial', 'street']]],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['get', 'name'],
          'text-font': resolveMapTextFont(map, 'regular'),
          'text-size': 10.5,
          'text-max-angle': 30,
        },
        paint: {
          'text-color': initialTheme === 'dark' ? '#e2e8f0' : '#1e293b',
          'text-halo-color': initialTheme === 'dark' ? '#0f172a' : '#ffffff',
          'text-halo-width': 1.2,
        },
      });

      const removePopup = () => {
        if (popupRef.current) {
          popupRef.current.remove();
          popupRef.current = null;
        }
      };

      const makeOnMouseMove = (layerId: string) => {
        const higherRoadLayers =
          layerId === ALLEY_LAYER_ID
            ? [ARTERIAL_LAYER_ID, STREET_LAYER_ID]
            : layerId === STREET_LAYER_ID
              ? [ARTERIAL_LAYER_ID]
              : [];

        return (e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] }) => {
          const pointLayers = HIGHER_PRIORITY_POINT_LAYERS.filter((id) =>
            Boolean(map.getLayer(id)),
          );
          if (
            pointLayers.length > 0 &&
            map.queryRenderedFeatures(e.point, { layers: pointLayers }).length > 0
          ) {
            removePopup();
            return;
          }

          // Yield hover popup to higher road classes at intersections
          const activeHigherRoads = higherRoadLayers.filter((id) => Boolean(map.getLayer(id)));
          if (
            activeHigherRoads.length > 0 &&
            map.queryRenderedFeatures(e.point, { layers: activeHigherRoads }).length > 0
          ) {
            return;
          }

          const feature = e.features?.[0];
          const props = feature?.properties as unknown as Partial<RoadProperties> | undefined;
          if (!props?.id || !props?.name) return;

          const siteMode = useMapStore.getState().isSiteSelectionActive;
          map.getCanvas().style.cursor = siteMode ? 'crosshair' : 'pointer';
          if (siteMode) {
            removePopup();
            return;
          }

          const lang = useMapStore.getState().language;
          const rc = (props.roadClass ?? 'street') as RoadClass;
          const classLabel = getRoadClassLabel(rc, lang);
          const classColor = ROAD_CLASS_COLORS[rc] ?? '#64748b';
          const lenLabel = lang === 'vi' ? 'Chiều dài' : 'Length';
          const lanesLabel = lang === 'vi' ? 'Số làn' : 'Lanes';

          const html = `
          <div class="gis-popup-card">
            <div class="gis-popup-title">${escapeHtml(props.name)}</div>
            <div class="gis-popup-badges">
              <span style="display:inline-block;width:12px;height:3px;border-radius:2px;background:${classColor};"></span>
              <span class="gis-popup-sub" style="margin:0;">${escapeHtml(classLabel)}</span>
            </div>
            <div class="gis-popup-row">
              <span class="gis-popup-muted">${lenLabel}: <strong>${Number(props.lengthKm ?? 0).toFixed(2)} km</strong></span>
              <span class="gis-popup-muted">${lanesLabel}: <strong>${escapeHtml(props.lanes)}</strong></span>
            </div>
          </div>
        `;

          if (!isMapAlive(map)) return;
          if (!popupRef.current) {
            popupRef.current = new wemapgl.Popup({
              closeButton: false,
              closeOnClick: false,
              className: 'gis-map-popup gis-map-popup-hover',
              maxWidth: '240px',
              offset: 10,
            });
          }
          popupRef.current.setLngLat(e.lngLat).setHTML(html).addTo(map);
        };
      };

      const onMouseLeave = () => {
        removePopup();
        map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
          ? 'crosshair'
          : '';
      };

      // Single prioritized click handler: arterial > street > alley (never overwritten at intersections)
      const onClick = (e: wemapgl.MapMouseEvent) => {
        if (useMapStore.getState().isSiteSelectionActive) return;

        // Yield to point layers (POI / Company) if overlapping
        const pointLayers = HIGHER_PRIORITY_POINT_LAYERS.filter((id) => Boolean(map.getLayer(id)));
        if (
          pointLayers.length > 0 &&
          map.queryRenderedFeatures(e.point, { layers: pointLayers }).length > 0
        ) {
          return;
        }

        let topFeature: wemapgl.GeoJSONFeature | undefined;
        for (const layerId of INTERACTIVE_ROAD_LAYERS) {
          if (!map.getLayer(layerId)) continue;
          const hits = map.queryRenderedFeatures(e.point, { layers: [layerId] });
          if (hits.length > 0) {
            topFeature = hits[0];
            break;
          }
        }
        if (!topFeature) return;

        const props = topFeature.properties as unknown as Partial<RoadProperties> | undefined;
        if (!props?.id || !props?.name) return;

        const roadId = String(props.id);
        const matchedRoad = rawRoadsRef.current?.features.find(
          (f) => f.properties.id === roadId,
        );
        const midpoint =
          matchedRoad?.geometry.type === 'LineString'
            ? computeLineStringMidpoint(matchedRoad.geometry.coordinates)
            : null;
        const center: [number, number] = midpoint ?? [e.lngLat.lng, e.lngLat.lat];
        const roadProps: RoadProperties = {
          id: roadId,
          name: String(props.name),
          roadClass: (props.roadClass ?? 'street') as RoadClass,
          wardCode: String(props.wardCode ?? ''),
          wardName: String(props.wardName ?? ''),
          lengthKm: Number(props.lengthKm ?? 0),
          lanes: Number(props.lanes ?? 2),
          surface: String(props.surface ?? 'asphalt'),
          dataSource: props.dataSource === 'official' ? 'official' : 'mock',
        };

        removePopup();
        setSelectedEntity({
          type: 'road',
          id: roadProps.id,
          name: roadProps.name,
          properties: roadProps,
          center,
        });
      };

      const mouseMoveHandlers = INTERACTIVE_ROAD_LAYERS.map((layerId) => ({
        layerId,
        handler: makeOnMouseMove(layerId),
      }));

      mouseMoveHandlers.forEach(({ layerId, handler }) => {
        map.on('mousemove', layerId, handler);
        map.on('mouseleave', layerId, onMouseLeave);
      });
      map.on('click', onClick);

      return () => {
        removePopup();
        if (isMapAlive(map)) {
          mouseMoveHandlers.forEach(({ layerId, handler }) => {
            map.off('mousemove', layerId, handler);
            map.off('mouseleave', layerId, onMouseLeave);
          });
          map.off('click', onClick);
          map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
            ? 'crosshair'
            : '';
        }
        safeRemoveLayer(map, LABEL_LAYER_ID);
        safeRemoveLayer(map, ARTERIAL_LAYER_ID);
        safeRemoveLayer(map, STREET_LAYER_ID);
        safeRemoveLayer(map, ALLEY_LAYER_ID);
        safeRemoveLayer(map, CASING_LAYER_ID);
        safeRemoveSource(map, SOURCE_ID);
      };
    },
    [hasFilteredRoads, setSelectedEntity],
  );

  return null;
}
