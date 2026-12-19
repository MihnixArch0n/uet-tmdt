'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import wemapgl from 'wemap-gl-js';
import {
  COMPANY_INDUSTRY_COLORS,
  getCompanyIndustryLabel,
  getEmployeeBandLabel,
} from '@/lib/i18n/categoryTranslations';
import { filterCompanies, loadCompanies } from '@/lib/marketData';
import { escapeHtml } from '@/lib/wemap/config';
import { useMapStore } from '@/store/useMapStore';
import type {
  CompanyCollection,
  CompanyEmployeeBand,
  CompanyIndustry,
  CompanyProperties,
} from '@/types/market';
import {
  isMapAlive,
  safeAddLayer,
  safeRemoveLayer,
  safeRemoveSource,
  safeSetGeoJsonData,
  useWeMapStyleEffect,
} from '../map/WeMapContext';

const SOURCE_ID = 'companies-source';
const CLUSTER_LAYER_ID = 'company-clusters';
const CLUSTER_COUNT_LAYER_ID = 'company-cluster-count';
const POINT_LAYER_ID = 'company-unclustered-circle';

const INDUSTRY_COLOR_MATCH_EXPR: wemapgl.ExpressionSpecification = [
  'match',
  ['get', 'industry'],
  'manufacturing',
  COMPANY_INDUSTRY_COLORS.manufacturing,
  'trade_retail',
  COMPANY_INDUSTRY_COLORS.trade_retail,
  'logistics_port',
  COMPANY_INDUSTRY_COLORS.logistics_port,
  'tourism_hospitality',
  COMPANY_INDUSTRY_COLORS.tourism_hospitality,
  'tech_services',
  COMPANY_INDUSTRY_COLORS.tech_services,
  'construction_real_estate',
  COMPANY_INDUSTRY_COLORS.construction_real_estate,
  'agriculture_fishery',
  COMPANY_INDUSTRY_COLORS.agriculture_fishery,
  '#6366f1',
];

export function CompanyLayer() {
  const filters = useMapStore((s) => s.filters);
  const language = useMapStore((s) => s.language);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [rawCompanies, setRawCompanies] = useState<CompanyCollection | null>(null);
  const popupRef = useRef<wemapgl.Popup | null>(null);

  useEffect(() => {
    let active = true;
    loadCompanies()
      .then((collection) => {
        if (active) setRawCompanies(collection);
      })
      .catch((err) => console.error('Failed to load companies:', err));
    return () => {
      active = false;
    };
  }, []);

  const filteredCompanies = useMemo<CompanyCollection | null>(() => {
    if (!rawCompanies) return null;
    return filterCompanies(rawCompanies, filters);
  }, [rawCompanies, filters]);

  useEffect(() => {
    if (!filteredCompanies) return;
    setLayerCount('companies', filteredCompanies.features.length);
  }, [filteredCompanies, setLayerCount]);

  const selectedCompanyId = selectedEntity?.type === 'company' ? selectedEntity.id : '';

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      if (!filteredCompanies) return;

      safeSetGeoJsonData(map, SOURCE_ID, filteredCompanies, {
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 46,
      });

      // Distinct indigo/violet clusters for Companies
      safeAddLayer(map, {
        id: CLUSTER_LAYER_ID,
        type: 'circle',
        source: SOURCE_ID,
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': [
            'step',
            ['get', 'point_count'],
            '#6366f1',
            15,
            '#7c3aed',
            40,
            '#4f46e5',
          ],
          'circle-radius': [
            'step',
            ['get', 'point_count'],
            14,
            15,
            20,
            40,
            25,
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
          'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
          'text-size': 11.5,
          'text-allow-overlap': true,
        },
        paint: {
          'text-color': '#ffffff',
        },
      });

      // Unclustered industry-colored markers with crisp white ring border
      safeAddLayer(map, {
        id: POINT_LAYER_ID,
        type: 'circle',
        source: SOURCE_ID,
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': INDUSTRY_COLOR_MATCH_EXPR,
          'circle-radius': [
            'case',
            ['==', ['get', 'id'], selectedCompanyId],
            10.5,
            [
              'match',
              ['get', 'employeeBand'],
              'large',
              9,
              'medium',
              7.5,
              'small',
              6.5,
              5.5,
            ],
          ],
          'circle-stroke-width': [
            'case',
            ['==', ['get', 'id'], selectedCompanyId],
            3.2,
            2.2,
          ],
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

      const onClusterClick = (
        e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] },
      ) => {
        if (useMapStore.getState().isSiteSelectionActive) return;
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

      const onCompanyClick = (
        e: wemapgl.MapMouseEvent & { features?: wemapgl.GeoJSONFeature[] },
      ) => {
        if (useMapStore.getState().isSiteSelectionActive) return;
        const feature = e.features?.[0];
        if (!feature || feature.geometry.type !== 'Point') return;

        const props = feature.properties as unknown as Partial<CompanyProperties> | undefined;
        if (!props?.id || !props?.name || !props?.industry) return;

        const [lng, lat] = (feature.geometry as { type: 'Point'; coordinates: [number, number] })
          .coordinates;
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

        const industry = props.industry as CompanyIndustry;
        const band = (props.employeeBand ?? 'micro') as CompanyEmployeeBand;

        const companyProps: CompanyProperties = {
          id: String(props.id),
          name: String(props.name),
          taxCode: String(props.taxCode ?? ''),
          industry,
          employeeBand: band,
          revenueBand: String(props.revenueBand ?? ''),
          foundedYear: Number(props.foundedYear ?? 0),
          address: String(props.address ?? ''),
          wardCode: String(props.wardCode ?? ''),
          wardName: String(props.wardName ?? ''),
          provinceCode: String(props.provinceCode ?? ''),
          status: 'active',
          dataSource: props.dataSource === 'official' ? 'official' : 'mock',
        };

        setSelectedEntity({
          type: 'company',
          id: companyProps.id,
          name: companyProps.name,
          properties: companyProps,
          coordinates: [lng, lat],
        });

        const lang = useMapStore.getState().language;
        const color = COMPANY_INDUSTRY_COLORS[industry] ?? '#6366f1';
        const industryLabel = getCompanyIndustryLabel(industry, lang);
        const bandLabel = getEmployeeBandLabel(band, lang);
        const taxLabel = lang === 'vi' ? 'MST' : 'Tax';
        const revLabel = lang === 'vi' ? 'Doanh thu' : 'Revenue';

        const html = `
          <div style="min-width:210px;max-width:265px;font-family:system-ui,sans-serif;font-size:12px;color:#0f172a;line-height:1.4;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:5px;">
              <span style="padding:1px 7px;border-radius:999px;font-size:10px;font-weight:700;color:#ffffff;background:${color};">
                ${escapeHtml(industryLabel)}
              </span>
              <span style="padding:1px 6px;border-radius:4px;font-size:10px;font-weight:600;background:#eef2ff;color:#4338ca;">
                ${escapeHtml(bandLabel)}
              </span>
            </div>
            <div style="font-weight:700;font-size:13px;color:#0f172a;margin-bottom:4px;">${escapeHtml(companyProps.name)}</div>
            <div style="font-size:11px;color:#475569;">
              <div>${taxLabel}: <strong style="font-family:monospace;color:#0f172a;">${escapeHtml(companyProps.taxCode)}</strong></div>
              <div>${revLabel}: <strong style="color:#0f172a;">${escapeHtml(companyProps.revenueBand)}</strong></div>
              <div style="margin-top:3px;color:#64748b;">${escapeHtml(companyProps.address || companyProps.wardName)}</div>
            </div>
          </div>
        `;

        removePopup();
        popupRef.current = new wemapgl.Popup({
          closeButton: true,
          closeOnClick: true,
          maxWidth: '280px',
          offset: 12,
        })
          .setLngLat([lng, lat])
          .setHTML(html)
          .addTo(map);
      };

      const onEnter = () => {
        if (!useMapStore.getState().isSiteSelectionActive) {
          map.getCanvas().style.cursor = 'pointer';
        }
      };

      const onLeave = () => {
        if (!useMapStore.getState().isSiteSelectionActive) {
          map.getCanvas().style.cursor = '';
        }
      };

      map.on('click', CLUSTER_LAYER_ID, onClusterClick);
      map.on('click', POINT_LAYER_ID, onCompanyClick);
      [CLUSTER_LAYER_ID, POINT_LAYER_ID].forEach((id) => {
        map.on('mouseenter', id, onEnter);
        map.on('mouseleave', id, onLeave);
      });

      return () => {
        removePopup();
        if (isMapAlive(map)) {
          map.off('click', CLUSTER_LAYER_ID, onClusterClick);
          map.off('click', POINT_LAYER_ID, onCompanyClick);
          [CLUSTER_LAYER_ID, POINT_LAYER_ID].forEach((id) => {
            map.off('mouseenter', id, onEnter);
            map.off('mouseleave', id, onLeave);
          });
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
    [filteredCompanies, language, selectedCompanyId, setSelectedEntity],
  );

  return null;
}
