'use client';

import { useEffect, useMemo, useState } from 'react';
import * as turf from '@turf/turf';
import {
  ArrowUpRight,
  MapPin,
  Package,
  Ruler,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  getLocalizedRegionName,
  getLocalizedWardUnitType,
} from '@/lib/i18n/boundaryTranslations';
import { loadAllRegionProperties, loadWardsForProvince } from '@/lib/boundaries';
import { loadEcommerceIndex } from '@/lib/ecommerceData';
import { loadCachedPois, loadDemographicsIndex } from '@/lib/siteDataCache';
import type {
  DemographicMetric,
  EcommerceMetric,
  PoiCategory,
  RegionProperties,
} from '@/types/market';
import { formatAreaKm2 } from './demographicHelpers';

const LOGISTICS_CATEGORIES = new Set<PoiCategory>([
  'warehouse',
  'post_office',
  'logistics_hub',
]);
const RETAIL_CATEGORIES = new Set<PoiCategory>(['mall', 'supermarket']);

interface LocalWardPoiItem {
  id: string;
  name: string;
  category: PoiCategory;
  brand?: string;
}

function getPoiCategoryLabel(category: PoiCategory, language: 'vi' | 'en'): string {
  switch (category) {
    case 'warehouse':
      return language === 'vi' ? 'Kho hàng' : 'Warehouse';
    case 'post_office':
      return language === 'vi' ? 'Bưu cục' : 'Post Office';
    case 'logistics_hub':
      return language === 'vi' ? 'Trạm trung chuyển' : 'Logistics Hub';
    case 'mall':
      return language === 'vi' ? 'TTTM' : 'Mall';
    case 'supermarket':
      return language === 'vi' ? 'Siêu thị' : 'Supermarket';
  }
}

interface WardDetailViewProps {
  selectedRegion: RegionProperties;
}

/**
 * Ward-tier DetailDrawer view enforcing the Strict No-Fabrication Ward UI Policy (FR-008):
 * displays only authentic ward area, local OSM POIs within the ward polygon,
 * a 1-click jump to the parent province, and AI Strategic Consultation.
 */
export function WardDetailView({ selectedRegion }: WardDetailViewProps) {
  const breadcrumbTrail = useMapStore((state) => state.breadcrumbTrail);
  const setSelectedRegion = useMapStore((state) => state.setSelectedRegion);
  const setAiModalOpen = useMapStore((state) => state.setAiModalOpen);

  const { t, language } = useTranslation();

  const [allRegions, setAllRegions] = useState<Record<string, RegionProperties>>({});
  const [demoByCode, setDemoByCode] = useState<Record<string, DemographicMetric>>({});
  const [ecomByCode, setEcomByCode] = useState<Record<string, EcommerceMetric>>({});
  const [poisGeoJson, setPoisGeoJson] = useState<GeoJSON.FeatureCollection | null>(null);
  const [wardCollection, setWardCollection] = useState<GeoJSON.FeatureCollection | null>(null);
  const [loadedWardKey, setLoadedWardKey] = useState<string | null>(null);

  const wardParentCode = selectedRegion.parentCode;
  const targetWardKey = `${selectedRegion.code}:${wardParentCode ?? ''}`;
  const isLoadingWardPois = loadedWardKey !== targetWardKey;

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      loadAllRegionProperties().catch(() => ({} as Record<string, RegionProperties>)),
      loadDemographicsIndex().catch(() => ({} as Record<string, DemographicMetric>)),
      loadEcommerceIndex().catch(() => ({} as Record<string, EcommerceMetric>)),
      loadCachedPois().catch(() => null),
      wardParentCode && /^\d{2}$/.test(wardParentCode)
        ? loadWardsForProvince(wardParentCode).catch(() => null)
        : Promise.resolve(null),
    ]).then(([regionsMap, demoIdx, ecomIdx, pois, wards]) => {
      if (cancelled) return;
      setAllRegions(regionsMap);
      setDemoByCode(demoIdx);
      setEcomByCode(ecomIdx);
      setPoisGeoJson(pois);
      setWardCollection(wards);
      setLoadedWardKey(targetWardKey);
    });

    return () => {
      cancelled = true;
    };
  }, [wardParentCode, targetWardKey]);

  const wardPoiSummary = useMemo(() => {
    if (!poisGeoJson?.features) {
      return {
        total: 0,
        logisticsCount: 0,
        retailCount: 0,
        items: [] as LocalWardPoiItem[],
        polygonMatched: false,
      };
    }

    const wardFeature = wardCollection?.features.find(
      (f) => f.properties?.code === selectedRegion.code
    );

    if (
      !wardFeature ||
      !wardFeature.geometry ||
      (wardFeature.geometry.type !== 'Polygon' &&
        wardFeature.geometry.type !== 'MultiPolygon')
    ) {
      return {
        total: 0,
        logisticsCount: 0,
        retailCount: 0,
        items: [] as LocalWardPoiItem[],
        polygonMatched: false,
      };
    }

    const bbox = wardFeature.properties?.bbox as
      | [number, number, number, number]
      | undefined;
    const poly = wardFeature as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;

    let logisticsCount = 0;
    let retailCount = 0;
    const items: LocalWardPoiItem[] = [];

    for (const feat of poisGeoJson.features) {
      if (feat.geometry?.type !== 'Point') continue;
      const coords = feat.geometry.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const [lng, lat] = coords;
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;

      if (Array.isArray(bbox) && bbox.length >= 4) {
        if (lng < bbox[0] || lng > bbox[2] || lat < bbox[1] || lat > bbox[3]) {
          continue;
        }
      }

      let inside = false;
      try {
        inside = turf.booleanPointInPolygon(turf.point([lng, lat]), poly);
      } catch {
        inside = false;
      }
      if (!inside) continue;

      const props = (feat.properties ?? {}) as Record<string, unknown>;
      const category = props.category as PoiCategory | undefined;
      if (category && LOGISTICS_CATEGORIES.has(category)) logisticsCount += 1;
      if (category && RETAIL_CATEGORIES.has(category)) retailCount += 1;

      if (category) {
        items.push({
          id: String(props.id ?? `${lng}-${lat}-${items.length}`),
          name: String(props.name ?? getPoiCategoryLabel(category, language)),
          category,
          brand: typeof props.brand === 'string' && props.brand ? props.brand : undefined,
        });
      }
    }

    return {
      total: items.length,
      logisticsCount,
      retailCount,
      items: items.slice(0, 6),
      polygonMatched: true,
    };
  }, [selectedRegion, poisGeoJson, wardCollection, language]);

  const regionDisplayName = getLocalizedRegionName(selectedRegion, language);
  const parentCode = selectedRegion.parentCode;
  const parentRegionFromMap = parentCode ? allRegions[parentCode] : undefined;
  const parentBreadcrumb = parentCode
    ? breadcrumbTrail.find((b) => b.code === parentCode)
    : undefined;
  const parentName = parentRegionFromMap
    ? getLocalizedRegionName(parentRegionFromMap, language)
    : parentBreadcrumb
      ? getLocalizedRegionName(parentBreadcrumb, language)
      : parentCode ?? '';
  const wardBadge = selectedRegion.unitType
    ? (getLocalizedWardUnitType(selectedRegion.unitType, language) ?? t.drawer.levelWard)
    : t.drawer.levelWard;

  const handleInspectParentProvince = () => {
    if (!parentCode) return;
    const parentRegion: RegionProperties = parentRegionFromMap ?? {
      code: parentCode,
      name: parentBreadcrumb?.name ?? parentCode,
      ...(parentBreadcrumb?.nameEn ? { nameEn: parentBreadcrumb.nameEn } : {}),
      level: 'province',
      parentCode: 'VN',
      center: parentBreadcrumb?.center ?? selectedRegion.center,
      hasChildren: true,
    };
    setSelectedRegion(
      parentRegion,
      demoByCode[parentCode] ?? null,
      ecomByCode[parentCode] ?? null
    );
  };

  return (
    <aside
      aria-label={regionDisplayName}
      className="absolute top-4 bottom-4 left-4 w-[400px] max-w-[calc(100vw-2rem)] bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 p-5 z-20 flex flex-col overflow-hidden transition-colors"
    >
      {/* Ward Header */}
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded border border-indigo-100 dark:border-indigo-900/50">
              {wardBadge}
            </span>
            <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
              {selectedRegion.code}
            </span>
          </div>
          <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mt-1.5 truncate">
            {regionDisplayName}
          </h2>
          {parentName && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
              {t.drawer.parentProvinceLabel}:{' '}
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {parentName}
              </span>
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setSelectedRegion(null)}
          title={t.drawer.close}
          aria-label={t.drawer.close}
          className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Ward Authentic Metadata & Local POIs */}
      <div className="flex-1 overflow-y-auto pr-1 mt-3 space-y-3.5">
        {/* Real Area Metric */}
        <div className="bg-zinc-50 dark:bg-zinc-800/60 p-3.5 rounded-xl border border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
            <Ruler className="w-4 h-4 text-indigo-500 shrink-0" />
            <span className="font-medium">{t.drawer.areaKm2}</span>
          </div>
          <span className="text-base font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
            {formatAreaKm2(selectedRegion.areaKm2, language)}
          </span>
        </div>

        {/* Local OSM POIs inside Ward Polygon */}
        <div className="bg-zinc-50 dark:bg-zinc-800/50 p-3.5 rounded-xl border border-zinc-200/70 dark:border-zinc-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              <span>{t.drawer.localPoisTitle}</span>
            </div>
            <span className="text-[11px] font-bold font-mono px-2 py-0.5 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200">
              {isLoadingWardPois ? '...' : wardPoiSummary.total}
            </span>
          </div>

          {wardPoiSummary.total > 0 ? (
            <>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800">
                  <span className="flex items-center gap-1 text-zinc-500 dark:text-zinc-400">
                    <Package className="w-3 h-3 text-rose-500" />
                    <span>{language === 'vi' ? 'Kho / Bưu cục' : 'Logistics'}</span>
                  </span>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100">
                    {wardPoiSummary.logisticsCount}
                  </span>
                </div>
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800">
                  <span className="flex items-center gap-1 text-zinc-500 dark:text-zinc-400">
                    <Store className="w-3 h-3 text-blue-500" />
                    <span>{language === 'vi' ? 'TTTM / Siêu thị' : 'Retail'}</span>
                  </span>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100">
                    {wardPoiSummary.retailCount}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 pt-0.5">
                {wardPoiSummary.items.map((poi) => (
                  <div
                    key={poi.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900/60 border border-zinc-100 dark:border-zinc-800 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                        {poi.name}
                      </div>
                      {poi.brand && (
                        <div className="text-[10px] text-zinc-400 truncate">{poi.brand}</div>
                      )}
                    </div>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 shrink-0">
                      {getPoiCategoryLabel(poi.category, language)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 italic">
              {isLoadingWardPois
                ? language === 'vi'
                  ? 'Đang đối chiếu POI trong ranh giới...'
                  : 'Checking POIs within ward boundary...'
                : t.drawer.zeroLocalPois}
            </p>
          )}
        </div>

        {/* 1-Click Parent Province Inspection CTA */}
        {parentCode && (
          <button
            type="button"
            onClick={handleInspectParentProvince}
            className="w-full py-2.5 px-3.5 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 font-semibold text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="truncate">
              {t.drawer.inspectParentProvince}
              {parentName ? `: ${parentName}` : ''}
            </span>
            <ArrowUpRight className="w-4 h-4 shrink-0" />
          </button>
        )}

        {/* AI Strategic Consultation trigger (uses parent-province reference + ward POIs) */}
        <button
          type="button"
          onClick={() => setAiModalOpen(true)}
          className="w-full py-2.5 px-4 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-xl font-medium text-xs flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 transition-all cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-amber-300" />
          <span>{t.drawer.askAi}</span>
        </button>
      </div>
    </aside>
  );
}
