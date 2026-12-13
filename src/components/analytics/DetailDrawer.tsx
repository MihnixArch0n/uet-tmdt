'use client';

import { useEffect, useMemo, useState } from 'react';
import * as turf from '@turf/turf';
import {
  ArrowUpRight,
  Award,
  BadgeCheck,
  Building2,
  CircleAlert,
  Info,
  MapPin,
  Package,
  Ruler,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Store,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { loadAllRegionProperties, loadWardsForProvince } from '@/lib/boundaries';
import { formatMetricValue, loadEcommerceIndex } from '@/lib/ecommerceData';
import { loadCachedPois, loadDemographicsIndex } from '@/lib/siteDataCache';
import type {
  DemographicMetric,
  EcommerceMetric,
  PoiCategory,
  RegionProperties,
} from '@/types/market';
import { DemographicCharts } from './DemographicCharts';
import {
  asDemographicRecord,
  computeCoreShoppers,
  DataProvenance,
  formatAreaKm2,
  formatCount,
  formatCurrencyVnd,
  formatPercent,
  getMissingDataLabel,
  getProvenanceLabel,
  isFiniteNumber,
  resolveDemographicProvenance,
  resolveEcommerceProvenance,
} from './demographicHelpers';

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

function ProvenancePill({
  label,
  provenance,
  language,
}: {
  label: string;
  provenance: DataProvenance;
  language: 'vi' | 'en';
}) {
  const badgeText = getProvenanceLabel(provenance, language);

  const toneClass =
    provenance === 'official'
      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
      : provenance === 'estimated'
      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700';

  const Icon =
    provenance === 'official' ? BadgeCheck : provenance === 'estimated' ? Info : CircleAlert;

  return (
    <div
      className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg border text-[10px] ${toneClass}`}
    >
      <span className="font-medium opacity-85 truncate">{label}</span>
      <span className="inline-flex items-center gap-1 font-semibold shrink-0">
        <Icon className="w-3 h-3 shrink-0" />
        <span>{badgeText}</span>
      </span>
    </div>
  );
}

function EstimatedWeightedPill({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 shrink-0">
      {label}
    </span>
  );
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

/**
 * =============================================================================
 * SIDE DRAWER: Region Demographic & Market Inspector (Left Drawer)
 * Enforces 3-tier hierarchy (Country / Province / Ward) and the Strict
 * No-Fabrication Ward UI Policy (omits unavailable KPIs & Recharts at Ward tier).
 * =============================================================================
 */
export function DetailDrawer() {
  const selectedRegion = useMapStore((state) => state.selectedRegion);
  const selectedDemographics = useMapStore((state) => state.selectedDemographics);
  const selectedEcommerce = useMapStore((state) => state.selectedEcommerce);
  const isCompareMode = useMapStore((state) => state.isCompareMode);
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

  const isWard = selectedRegion?.level === 'ward';
  const wardParentCode = isWard ? selectedRegion?.parentCode : undefined;
  const targetWardKey = isWard ? `${selectedRegion?.code}:${wardParentCode ?? ''}` : null;
  const isLoadingWardPois = Boolean(isWard && loadedWardKey !== targetWardKey);

  useEffect(() => {
    if (!isWard || !targetWardKey) return;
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
  }, [isWard, wardParentCode, targetWardKey]);

  const wardPoiSummary = useMemo(() => {
    if (!isWard || !selectedRegion || !poisGeoJson?.features) {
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
  }, [isWard, selectedRegion, poisGeoJson, wardCollection, language]);

  if (!selectedRegion || isCompareMode) return null;

  const missingLabel = getMissingDataLabel(language);

  // ===========================================================================
  // STRICT NO-FABRICATION WARD VIEW (FR-008)
  // ===========================================================================
  if (selectedRegion.level === 'ward') {
    const parentCode = selectedRegion.parentCode;
    const parentRegionFromMap = parentCode ? allRegions[parentCode] : undefined;
    const parentBreadcrumb = parentCode
      ? breadcrumbTrail.find((b) => b.code === parentCode)
      : undefined;
    const parentName =
      parentRegionFromMap?.name ?? parentBreadcrumb?.name ?? parentCode ?? '';
    const wardBadge = selectedRegion.unitType ?? t.drawer.levelWard;

    const handleInspectParentProvince = () => {
      if (!parentCode) return;
      const parentRegion: RegionProperties = parentRegionFromMap ?? {
        code: parentCode,
        name: parentName || parentCode,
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
        aria-label={selectedRegion.name}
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
              {selectedRegion.name}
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

          {/* Strict No-Fabrication Transparency Notice */}
          <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{t.drawer.wardNoFabricationTitle}</span>
            </div>
            <p className="text-[11px] leading-relaxed text-amber-900/85 dark:text-amber-200/85">
              {t.drawer.wardNoFabricationNotice}
            </p>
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

  // ===========================================================================
  // PROVINCE / COUNTRY VIEW (Official GSO 2025 + VECOM EBI 2026 + Weighted Estimates)
  // ===========================================================================
  const demoRecord = asDemographicRecord(selectedDemographics);

  const displayLevel =
    selectedRegion.level === 'country' ? t.drawer.levelCountry : t.drawer.levelProvince;

  const demoProvenance = resolveDemographicProvenance(demoRecord, selectedRegion.level);
  const ecomProvenance = resolveEcommerceProvenance(selectedEcommerce, selectedRegion.level);
  const { pct: coreShoppersPct, count: coreShoppersCount } = computeCoreShoppers(demoRecord);

  const demoEstimated = new Set(demoRecord?.estimatedFields ?? []);
  const ecomEstimated = new Set(selectedEcommerce?.estimatedFields ?? []);
  const hasAnyEstimatedFields = demoEstimated.size > 0 || ecomEstimated.size > 0;

  const areaKm2Value = demoRecord?.areaKm2 ?? selectedRegion.areaKm2;
  const hasArea = isFiniteNumber(areaKm2Value);
  const hasPopulation = isFiniteNumber(demoRecord?.population);
  const hasDensity = isFiniteNumber(demoRecord?.density);
  const hasUrbanization = isFiniteNumber(demoRecord?.urbanizationRate);
  const hasEbi = isFiniteNumber(selectedEcommerce?.ebiScore);
  const hasEbiRank = isFiniteNumber(selectedEcommerce?.ebiRank);
  const hasOrders = isFiniteNumber(selectedEcommerce?.monthlyOnlineOrders);
  const hasAov = isFiniteNumber(selectedEcommerce?.avgOrderValue);
  const hasAvgIncome = isFiniteNumber(selectedEcommerce?.avgMonthlyIncome);
  const hasTotalRetailSales = isFiniteNumber(selectedEcommerce?.totalRetailSales);

  const subIndices = selectedEcommerce?.ebiSubIndices;
  const hasSubIndices = Boolean(
    subIndices &&
      (isFiniteNumber(subIndices.humanResourcesInfra) ||
        isFiniteNumber(subIndices.b2c) ||
        isFiniteNumber(subIndices.b2b))
  );

  return (
    <aside
      aria-label={selectedRegion.name}
      className="absolute top-4 bottom-4 left-4 w-[400px] max-w-[calc(100vw-2rem)] bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 p-5 z-20 flex flex-col overflow-hidden transition-colors"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded border border-indigo-100 dark:border-indigo-900/50">
              {displayLevel}
            </span>
            <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
              {selectedRegion.code}
            </span>
            {hasEbiRank && (
              <span
                title={t.drawer.ebiRank}
                className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-200/80 dark:border-amber-800/60"
              >
                <Award className="w-3 h-3 shrink-0" />
                <span>#{selectedEcommerce!.ebiRank}/34</span>
              </span>
            )}
            {demoRecord?.referenceYear && (
              <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                • {demoRecord.referenceYear}
              </span>
            )}
          </div>
          <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mt-1.5 truncate">
            {selectedRegion.name}
          </h2>
          {hasArea && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              {t.drawer.areaKm2}:{' '}
              <span className="font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">
                {formatAreaKm2(areaKm2Value, language)}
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

      {/* Scrollable Metrics & Recharts Content */}
      <div className="flex-1 overflow-y-auto pr-1 mt-3 space-y-4">
        {/* Data Transparency / Source Provenance Block */}
        <div className="rounded-xl bg-zinc-50/90 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-800 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            <span>{language === 'vi' ? 'Minh bạch nguồn số liệu' : 'Data Transparency'}</span>
            {hasAnyEstimatedFields && (
              <EstimatedWeightedPill label={t.drawer.estimatedWeightedBadge} />
            )}
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            <ProvenancePill
              label={language === 'vi' ? 'Lớp 2 (Dân số)' : 'Layer 2 (Demographics)'}
              provenance={demoProvenance}
              language={language}
            />
            <ProvenancePill
              label={language === 'vi' ? 'Lớp 3 (Sức mua / EBI)' : 'Layer 3 (EBI / Demand)'}
              provenance={ecomProvenance}
              language={language}
            />
          </div>
          {demoRecord?.sourceLabel && (
            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-snug pt-0.5">
              {language === 'vi' ? 'Nguồn dân số: ' : 'Demographic source: '}
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {demoRecord.sourceLabel}
              </span>
            </p>
          )}
          {selectedEcommerce?.sourceLabel && (
            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-snug">
              {language === 'vi' ? 'Nguồn TMĐT: ' : 'E-commerce source: '}
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {selectedEcommerce.sourceLabel}
              </span>
            </p>
          )}
        </div>

        {/* Primary KPI Grid (Layer 2 + Layer 3 KPIs) */}
        <div className="grid grid-cols-2 gap-2.5">
          {/* Population & Density */}
          <div className="bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-xl border border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 text-xs mb-1">
              <Users className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="truncate">{t.drawer.population}</span>
            </div>
            <div
              className={`font-bold ${
                hasPopulation
                  ? 'text-base text-zinc-900 dark:text-zinc-100'
                  : 'text-xs text-zinc-400 italic'
              }`}
            >
              {formatCount(demoRecord?.population, language)}
            </div>
            <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              {t.drawer.density}:{' '}
              {hasDensity
                ? `${formatCount(demoRecord?.density, language)} ${t.drawer.densityUnit}`
                : missingLabel}
            </div>
          </div>

          {/* EBI Score & Orders */}
          <div className="bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-xl border border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-1 text-zinc-500 dark:text-zinc-400 text-xs mb-1">
              <span className="flex items-center gap-1.5 min-w-0">
                <TrendingUp className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="truncate">{t.drawer.ebiScore}</span>
              </span>
              {hasEbiRank && (
                <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 shrink-0">
                  #{selectedEcommerce!.ebiRank}/34
                </span>
              )}
            </div>
            <div
              className={`font-bold ${
                hasEbi
                  ? 'text-base text-zinc-900 dark:text-zinc-100'
                  : 'text-xs text-zinc-400 italic'
              }`}
            >
              {formatMetricValue(selectedEcommerce?.ebiScore, 'ebiScore', language)}
            </div>
            <div className="flex items-center gap-1 flex-wrap text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              <span>
                {hasOrders
                  ? `${selectedEcommerce!.monthlyOnlineOrders} ${
                      language === 'vi' ? 'đơn/người/tháng' : 'orders/user/mo'
                    }`
                  : missingLabel}
              </span>
              {hasOrders && ecomEstimated.has('monthlyOnlineOrders') && (
                <EstimatedWeightedPill label={t.drawer.estimatedWeightedBadge} />
              )}
            </div>
          </div>

          {/* Core E-Commerce Shoppers (18-45: Gen Z + Working Age) */}
          <div className="bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-xl border border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-1 text-zinc-500 dark:text-zinc-400 text-xs mb-1">
              <span className="flex items-center gap-1.5 min-w-0">
                <UserCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="truncate">
                  {language === 'vi' ? 'Nhóm 18–45 tuổi' : 'Core Age 18–45'}
                </span>
              </span>
            </div>
            <div
              className={`font-bold ${
                coreShoppersPct !== null
                  ? 'text-base text-indigo-600 dark:text-indigo-400'
                  : 'text-xs text-zinc-400 italic'
              }`}
            >
              {formatPercent(coreShoppersPct, language)}
            </div>
            <div className="flex items-center gap-1 flex-wrap text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              <span>
                {coreShoppersCount !== null
                  ? `~${formatCount(coreShoppersCount, language)} ${
                      language === 'vi' ? 'người' : 'ppl'
                    }`
                  : missingLabel}
              </span>
              {coreShoppersPct !== null && demoEstimated.has('ageGroups') && (
                <EstimatedWeightedPill label={t.drawer.estimatedWeightedBadge} />
              )}
            </div>
          </div>

          {/* Urbanization Rate */}
          <div className="bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-xl border border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 text-xs mb-1">
              <Building2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              <span className="truncate">
                {language === 'vi' ? 'Tỷ lệ đô thị hóa' : 'Urbanization'}
              </span>
            </div>
            <div
              className={`font-bold ${
                hasUrbanization
                  ? 'text-base text-zinc-900 dark:text-zinc-100'
                  : 'text-xs text-zinc-400 italic'
              }`}
            >
              {formatPercent(demoRecord?.urbanizationRate, language)}
            </div>
            {hasUrbanization ? (
              <div className="w-full h-1.5 bg-zinc-200 dark:bg-zinc-700 rounded-full overflow-hidden mt-1.5">
                <div
                  className="h-full bg-sky-500 rounded-full transition-all"
                  style={{ width: `${Math.max(0, Math.min(demoRecord!.urbanizationRate!, 100))}%` }}
                />
              </div>
            ) : (
              <div className="text-[10px] text-zinc-400 mt-0.5">{missingLabel}</div>
            )}
          </div>

          {/* Average Monthly Income & AOV */}
          <div className="bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-xl border border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 text-xs mb-1">
              <Wallet className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span className="truncate">{t.drawer.avgIncome}</span>
            </div>
            <div
              className={`font-bold ${
                hasAvgIncome
                  ? 'text-sm text-zinc-900 dark:text-zinc-100'
                  : 'text-xs text-zinc-400 italic'
              }`}
            >
              {formatMetricValue(selectedEcommerce?.avgMonthlyIncome, 'avgMonthlyIncome', language)}
            </div>
            <div className="flex items-center gap-1 flex-wrap text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              <span>
                AOV:{' '}
                {hasAov
                  ? formatCurrencyVnd(selectedEcommerce!.avgOrderValue, language)
                  : missingLabel}
              </span>
              {hasAov && ecomEstimated.has('avgOrderValue') && (
                <EstimatedWeightedPill label={t.drawer.estimatedWeightedBadge} />
              )}
            </div>
          </div>

          {/* Total Retail Sales */}
          <div className="bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-xl border border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 text-xs mb-1">
              <ShoppingBag className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              <span className="truncate">{t.ecommerceMetrics.totalRetailSales}</span>
            </div>
            <div
              className={`font-bold ${
                hasTotalRetailSales
                  ? 'text-sm text-zinc-900 dark:text-zinc-100'
                  : 'text-xs text-zinc-400 italic'
              }`}
            >
              {formatMetricValue(
                selectedEcommerce?.totalRetailSales,
                'totalRetailSales',
                language
              )}
            </div>
          </div>
        </div>

        {/* EBI 2026 Sub-Indices Breakdown Card */}
        {hasSubIndices && subIndices && (
          <div className="bg-zinc-50 dark:bg-zinc-800/40 p-3 rounded-xl border border-zinc-100 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                {t.drawer.ebiSubIndicesTitle}
              </span>
              {hasEbiRank && (
                <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                  {t.drawer.ebiRank}: #{selectedEcommerce!.ebiRank}/34
                </span>
              )}
            </div>
            <div className="space-y-2">
              {(
                [
                  {
                    key: 'humanResourcesInfra',
                    label: t.drawer.ebiSubHumanResourcesInfra,
                    value: subIndices.humanResourcesInfra,
                    barClass: 'bg-indigo-500',
                  },
                  {
                    key: 'b2c',
                    label: t.drawer.ebiSubB2c,
                    value: subIndices.b2c,
                    barClass: 'bg-amber-500',
                  },
                  {
                    key: 'b2b',
                    label: t.drawer.ebiSubB2b,
                    value: subIndices.b2b,
                    barClass: 'bg-emerald-500',
                  },
                ] as const
              ).map((item) => {
                const valid = isFiniteNumber(item.value);
                const pct = valid ? Math.max(0, Math.min(100, item.value!)) : 0;
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-600 dark:text-zinc-400">{item.label}</span>
                      <span className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                        {valid ? `${item.value!.toFixed(1)} / 100` : missingLabel}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${item.barClass}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Top Online Categories Quick Tags */}
        {selectedEcommerce?.topCategories && selectedEcommerce.topCategories.length > 0 && (
          <div className="bg-zinc-50 dark:bg-zinc-800/40 p-3 rounded-xl border border-zinc-100 dark:border-zinc-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                {t.compare.topCategories}
              </div>
              {ecomEstimated.has('topCategories') && (
                <EstimatedWeightedPill label={t.drawer.estimatedWeightedBadge} />
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {selectedEcommerce.topCategories.map((cat, idx) => (
                <span
                  key={`${cat.category}-${idx}`}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
                >
                  <span>{cat.category}</span>
                  <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                    {isFiniteNumber(cat.marketShare) ? `${cat.marketShare}%` : missingLabel}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* AI Strategic Consultation trigger button */}
        <button
          type="button"
          onClick={() => setAiModalOpen(true)}
          className="w-full py-2.5 px-4 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-xl font-medium text-xs flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 transition-all cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-amber-300" />
          <span>{t.drawer.askAi}</span>
        </button>

        {/* Recharts Demographic & Market Visualizations */}
        <DemographicCharts
          demographics={selectedDemographics}
          ecommerce={selectedEcommerce}
        />

        {/* Proxy Demand Analytical Footnote */}
        <p className="text-[10px] leading-relaxed text-zinc-400 dark:text-zinc-500 border-t border-zinc-100 dark:border-zinc-800 pt-2.5 pb-1">
          {language === 'vi'
            ? '* Lưu ý phân tích: Các chỉ số dân số (Lớp 2) và EBI/thu nhập (Lớp 3) đóng vai trò chỉ số đại diện (proxy) để sàng lọc giả thuyết nhu cầu TMĐT trước khi khảo sát thực địa.'
            : '* Analytical note: Layer 2 demographics and Layer 3 EBI/income serve as demand proxies for pre-screening e-commerce potential rather than direct online sales volume.'}
        </p>
      </div>
    </aside>
  );
}
