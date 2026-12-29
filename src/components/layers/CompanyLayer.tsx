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
import {
  DEFAULT_MARKET_FILTERS,
  type CompanyCollection,
  type CompanyEmployeeBand,
  type CompanyIndustry,
  type CompanyProperties,
  type GeocodePrecision,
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

const VALID_EMPLOYEE_BANDS = new Set<CompanyEmployeeBand>(['micro', 'small', 'medium', 'large']);
const VALID_GEOCODE_PRECISIONS = new Set<GeocodePrecision>([
  'exact',
  'street',
  'industrial_zone',
  'ward',
]);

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

function buildCompanyRadiusExpr(selectedId: string): wemapgl.ExpressionSpecification {
  return [
    'case',
    ['==', ['get', 'id'], selectedId],
    10.5,
    [
      'match',
      ['coalesce', ['get', 'employeeBand'], 'default'],
      'large',
      9,
      'medium',
      7.8,
      'small',
      6.8,
      'micro',
      5.8,
      7.2,
    ],
  ];
}

function buildCompanyStrokeWidthExpr(selectedId: string): wemapgl.ExpressionSpecification {
  return ['case', ['==', ['get', 'id'], selectedId], 3.2, 2.2];
}

export function CompanyLayer() {
  const { map, isLoaded, styleVersion } = useWeMapContext();
  const wardCode = useMapStore((s) => s.filters.wardCode);
  const companyIndustries = useMapStore((s) => s.filters.companyIndustries);
  const searchQuery = useMapStore((s) => s.filters.searchQuery);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const setLayerCount = useMapStore((s) => s.setLayerCount);

  const [rawCompanies, setRawCompanies] = useState<CompanyCollection | null>(null);
  const filteredCompaniesRef = useRef<CompanyCollection | null>(null);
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
    return filterCompanies(rawCompanies, {
      ...DEFAULT_MARKET_FILTERS,
      wardCode,
      companyIndustries,
      searchQuery,
    });
  }, [rawCompanies, wardCode, companyIndustries, searchQuery]);

  const hasFilteredCompanies = filteredCompanies !== null;

  useEffect(() => {
    filteredCompaniesRef.current = filteredCompanies;
  }, [filteredCompanies]);

  useEffect(() => {
    if (!filteredCompanies) return;
    setLayerCount('companies', filteredCompanies.features.length);
  }, [filteredCompanies, setLayerCount]);

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map) || !filteredCompanies) return;
    try {
      const source = map.getSource(SOURCE_ID) as wemapgl.GeoJSONSource | undefined;
      if (source && typeof source.setData === 'function') {
        source.setData(filteredCompanies as unknown as GeoJSON.FeatureCollection);
      }
    } catch {
      // Ignore transient errors during style transitions
    }
  }, [map, isLoaded, styleVersion, filteredCompanies]);

  const selectedCompanyId = selectedEntity?.type === 'company' ? selectedEntity.id : '';

  useEffect(() => {
    if (!map || !isLoaded || !isMapAlive(map)) return;
    try {
      if (map.getLayer(POINT_LAYER_ID)) {
        map.setPaintProperty(
          POINT_LAYER_ID,
          'circle-radius',
          buildCompanyRadiusExpr(selectedCompanyId),
        );
        map.setPaintProperty(
          POINT_LAYER_ID,
          'circle-stroke-width',
          buildCompanyStrokeWidthExpr(selectedCompanyId),
        );
      }
    } catch {
      // Ignore transient errors during style transitions
    }
  }, [map, isLoaded, styleVersion, selectedCompanyId]);

  useWeMapStyleEffect(
    (map: wemapgl.Map) => {
      const initialCompanies = filteredCompaniesRef.current;
      if (!initialCompanies) return;

      const initialSelected = useMapStore.getState().selectedEntity;
      const initialSelectedCompanyId =
        initialSelected?.type === 'company' ? initialSelected.id : '';

      safeSetGeoJsonData(map, SOURCE_ID, initialCompanies, {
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
          'text-font': resolveMapTextFont(map, 'bold'),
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
          'circle-radius': buildCompanyRadiusExpr(initialSelectedCompanyId),
          'circle-stroke-width': buildCompanyStrokeWidthExpr(initialSelectedCompanyId),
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
        const band =
          typeof props.employeeBand === 'string' &&
          VALID_EMPLOYEE_BANDS.has(props.employeeBand as CompanyEmployeeBand)
            ? (props.employeeBand as CompanyEmployeeBand)
            : null;
        const geocodePrecision =
          typeof props.geocodePrecision === 'string' &&
          VALID_GEOCODE_PRECISIONS.has(props.geocodePrecision as GeocodePrecision)
            ? (props.geocodePrecision as GeocodePrecision)
            : undefined;
        const revenueBand = props.revenueBand ? String(props.revenueBand) : null;
        const foundedYear =
          typeof props.foundedYear === 'number' &&
          Number.isFinite(props.foundedYear) &&
          props.foundedYear > 0
            ? props.foundedYear
            : null;

        const companyProps: CompanyProperties = {
          id: String(props.id),
          name: String(props.name),
          taxCode: String(props.taxCode ?? ''),
          industry,
          employeeBand: band,
          revenueBand,
          foundedYear,
          address: String(props.address ?? ''),
          wardCode: String(props.wardCode ?? ''),
          wardName: String(props.wardName ?? ''),
          provinceCode: String(props.provinceCode ?? ''),
          status: 'active',
          dataSource: props.dataSource === 'official' ? 'official' : 'mock',
          ...(props.legalType ? { legalType: String(props.legalType) } : {}),
          ...(props.mainIndustryCode ? { mainIndustryCode: String(props.mainIndustryCode) } : {}),
          ...(props.mainIndustryName ? { mainIndustryName: String(props.mainIndustryName) } : {}),
          ...(geocodePrecision ? { geocodePrecision } : {}),
          ...(props.sourceUrl ? { sourceUrl: String(props.sourceUrl) } : {}),
        };

        removePopup();
        setSelectedEntity({
          type: 'company',
          id: companyProps.id,
          name: companyProps.name,
          properties: companyProps,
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
        const feature = e.features?.[0];
        if (!feature || feature.geometry.type !== 'Point') {
          removePopup();
          return;
        }

        const props = feature.properties as unknown as Partial<CompanyProperties> | undefined;
        if (!props?.id || !props?.name || !props?.industry) {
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

        const industry = props.industry as CompanyIndustry;
        const band =
          typeof props.employeeBand === 'string' &&
          VALID_EMPLOYEE_BANDS.has(props.employeeBand as CompanyEmployeeBand)
            ? (props.employeeBand as CompanyEmployeeBand)
            : null;
        const legalType = props.legalType ? String(props.legalType) : '';
        const taxCode = String(props.taxCode ?? '');
        const revenueBand = props.revenueBand ? String(props.revenueBand) : '';
        const subtitle = String(props.address || props.wardName || '');

        const lang = useMapStore.getState().language;
        const color = COMPANY_INDUSTRY_COLORS[industry] ?? '#6366f1';
        const industryLabel = getCompanyIndustryLabel(industry, lang);
        const secondaryPill = band
          ? `<span class="gis-popup-pill">
                ${escapeHtml(getEmployeeBandLabel(band, lang))}
              </span>`
          : legalType
          ? `<span class="gis-popup-pill">
                ${escapeHtml(legalType)}
              </span>`
          : '';
        const taxLabel = lang === 'vi' ? 'MST' : 'Tax';
        const revLabel = lang === 'vi' ? 'Doanh thu' : 'Revenue';
        const revLine = revenueBand
          ? `<div class="gis-popup-row"><span class="gis-popup-muted">${revLabel}:</span><strong>${escapeHtml(revenueBand)}</strong></div>`
          : '';

        const html = `
          <div class="gis-popup-card">
            <div class="gis-popup-badges">
              <span class="gis-popup-pill" style="color:#ffffff;background:${color};">
                ${escapeHtml(industryLabel)}
              </span>
              ${secondaryPill}
            </div>
            <div class="gis-popup-title">${escapeHtml(props.name)}</div>
            <div class="gis-popup-row"><span class="gis-popup-muted">${taxLabel}:</span><strong style="font-family:monospace;">${escapeHtml(taxCode)}</strong></div>
            ${revLine}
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

      const onClusterEnter = () => {
        if (!useMapStore.getState().isSiteSelectionActive) {
          map.getCanvas().style.cursor = 'pointer';
        }
      };

      const onClusterLeave = () => {
        if (!useMapStore.getState().isSiteSelectionActive) {
          map.getCanvas().style.cursor = '';
        }
      };

      map.on('click', CLUSTER_LAYER_ID, onClusterClick);
      map.on('click', POINT_LAYER_ID, onCompanyClick);
      map.on('mouseenter', POINT_LAYER_ID, onPointHover);
      map.on('mousemove', POINT_LAYER_ID, onPointHover);
      map.on('mouseleave', POINT_LAYER_ID, onPointLeave);
      map.on('mouseenter', CLUSTER_LAYER_ID, onClusterEnter);
      map.on('mouseleave', CLUSTER_LAYER_ID, onClusterLeave);

      return () => {
        removePopup();
        if (isMapAlive(map)) {
          map.off('click', CLUSTER_LAYER_ID, onClusterClick);
          map.off('click', POINT_LAYER_ID, onCompanyClick);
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
    [hasFilteredCompanies, setSelectedEntity],
  );

  return null;
}
