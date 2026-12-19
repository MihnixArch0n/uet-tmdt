'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import wemapgl from 'wemap-gl-js';
import { getRoadClassLabel, ROAD_CLASS_COLORS } from '@/lib/i18n/categoryTranslations';
import { filterRoads, loadRoads } from '@/lib/marketData';
import { escapeHtml } from '@/lib/wemap/config';
import { useMapStore } from '@/store/useMapStore';
import type { RoadClass, RoadCollection, RoadProperties } from '@/types/market';
import {
  isMapAlive,
  safeAddLayer,
  safeRemoveLayer,
  safeRemoveSource,
  safeSetGeoJsonData,
  useWeMapStyleEffect,
} from '../map/WeMapContext';

const SOURCE_ID = 'roads-source';
const CASING_LAYER_ID = 'roads-casing';
const ALLEY_LAYER_ID = 'roads-alley';
const STREET_LAYER_ID = 'roads-street';
const ARTERIAL_LAYER_ID = 'roads-arterial';
const LABEL_LAYER_ID = 'roads-label';

const INTERACTIVE_ROAD_LAYERS = [ARTERIAL_LAYER_ID, STREET_LAYER_ID, ALLEY_LAYER_ID];

export function RoadNetworkLayer() {
  const filters = useMapStore((s) => s.filters);
  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const flyTo = useMapStore((s) => s.flyTo);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [rawRoads, setRawRoads] = useState<RoadCollection | null>(null);
  const popupRef = useRef<wemapgl.Popup | null>(null);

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
    return filterRoads(rawRoads, filters);
  }, [rawRoads, filters]);

  useEffect(() => {
    if (!filteredRoads) return;
    setLayerCount('roads', filteredRoads.features.length);
  }, [filteredRoads, setLayerCount]);

  const selectedRoadId = selectedEntity?.type === 'road' ? selectedEntity.id : '';

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      if (!filteredRoads) return;

      safeSetGeoJsonData(map, SOURCE_ID, filteredRoads);

      const casingColor = theme === 'dark' ? '#0f172a' : '#ffffff';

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
          'line-color': [
            'case',
            ['==', ['get', 'id'], selectedRoadId],
            '#4f46e5',
            ROAD_CLASS_COLORS.alley,
          ],
          'line-width': [
            'case',
            ['==', ['get', 'id'], selectedRoadId],
            3.0,
            1.6,
          ],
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
          'line-color': [
            'case',
            ['==', ['get', 'id'], selectedRoadId],
            '#4f46e5',
            ROAD_CLASS_COLORS.street,
          ],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            8,
            1.2,
            14,
            ['case', ['==', ['get', 'id'], selectedRoadId], 4.6, 2.8],
          ],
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
          'line-color': [
            'case',
            ['==', ['get', 'id'], selectedRoadId],
            '#4f46e5',
            ROAD_CLASS_COLORS.arterial,
          ],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            8,
            2.2,
            14,
            ['case', ['==', ['get', 'id'], selectedRoadId], 6.2, 4.4],
          ],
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
          'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
          'text-size': 10.5,
          'text-max-angle': 30,
        },
        paint: {
          'text-color': theme === 'dark' ? '#e2e8f0' : '#1e293b',
          'text-halo-color': theme === 'dark' ? '#0f172a' : '#ffffff',
          'text-halo-width': 1.2,
        },
      });

      const removePopup = () => {
        if (popupRef.current) {
          popupRef.current.remove();
          popupRef.current = null;
        }
      };

      const onMouseMove = (e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] }) => {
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
          <div style="min-width:170px;font-family:system-ui,sans-serif;font-size:12px;color:#0f172a;line-height:1.4;">
            <div style="font-weight:700;margin-bottom:3px;">${escapeHtml(props.name)}</div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
              <span style="display:inline-block;width:12px;height:3px;border-radius:2px;background:${classColor};"></span>
              <span style="font-size:11px;color:#475569;">${escapeHtml(classLabel)}</span>
            </div>
            <div style="font-size:11px;color:#64748b;">
              ${lenLabel}: <strong style="color:#0f172a;">${Number(props.lengthKm ?? 0).toFixed(2)} km</strong> · ${lanesLabel}: <strong style="color:#0f172a;">${escapeHtml(props.lanes)}</strong>
            </div>
          </div>
        `;

        if (!popupRef.current) {
          popupRef.current = new wemapgl.Popup({
            closeButton: false,
            closeOnClick: false,
            maxWidth: '240px',
            offset: 10,
          });
        }
        popupRef.current.setLngLat(e.lngLat).setHTML(html).addTo(map);
      };

      const onMouseLeave = () => {
        removePopup();
        map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
          ? 'crosshair'
          : '';
      };

      const onClick = (e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] }) => {
        if (useMapStore.getState().isSiteSelectionActive) return;

        // Yield to point layers (POI / Company) if overlapping
        const pointLayers = [
          'company-clusters',
          'company-unclustered-circle',
          'poi-clusters',
          'poi-unclustered-circle',
        ].filter((id) => Boolean(map.getLayer(id)));
        if (pointLayers.length > 0 && map.queryRenderedFeatures(e.point, { layers: pointLayers }).length > 0) {
          return;
        }

        const feature = e.features?.[0];
        const props = feature?.properties as unknown as Partial<RoadProperties> | undefined;
        if (!props?.id || !props?.name) return;

        const center: [number, number] = [e.lngLat.lng, e.lngLat.lat];
        const roadProps: RoadProperties = {
          id: String(props.id),
          name: String(props.name),
          roadClass: (props.roadClass ?? 'street') as RoadClass,
          wardCode: String(props.wardCode ?? ''),
          wardName: String(props.wardName ?? ''),
          lengthKm: Number(props.lengthKm ?? 0),
          lanes: Number(props.lanes ?? 2),
          surface: String(props.surface ?? 'asphalt'),
          dataSource: props.dataSource === 'official' ? 'official' : 'mock',
        };

        setSelectedEntity({
          type: 'road',
          id: roadProps.id,
          name: roadProps.name,
          properties: roadProps,
          center,
        });
        flyTo(center, Math.max(map.getZoom(), 13.5), { duration: 700 });
      };

      INTERACTIVE_ROAD_LAYERS.forEach((layerId) => {
        map.on('mousemove', layerId, onMouseMove);
        map.on('mouseleave', layerId, onMouseLeave);
        map.on('click', layerId, onClick);
      });

      return () => {
        removePopup();
        if (isMapAlive(map)) {
          INTERACTIVE_ROAD_LAYERS.forEach((layerId) => {
            map.off('mousemove', layerId, onMouseMove);
            map.off('mouseleave', layerId, onMouseLeave);
            map.off('click', layerId, onClick);
          });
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
    [filteredRoads, theme, language, selectedRoadId, setSelectedEntity, flyTo],
  );

  return null;
}
