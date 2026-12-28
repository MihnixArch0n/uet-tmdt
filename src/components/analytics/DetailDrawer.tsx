'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  ChevronRight,
  Compass,
  Filter,
  Home,
  Landmark,
  Loader2,
  MapPin,
  Navigation,
  RotateCcw,
  Route,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  ALL_ROAD_CLASSES,
  type CompanyFeature,
  type PoiFeature,
  type ProvinceSummaryMetrics,
  type WardSummaryMetrics,
} from '@/types/market';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  COMPANY_INDUSTRY_COLORS,
  getCompanyIndustryLabel,
  getPoiCategoryLabel,
  getRoadClassLabel,
  POI_CATEGORY_COLORS,
  ROAD_CLASS_COLORS,
} from '@/lib/i18n/categoryTranslations';
import { localizeUnitType } from '@/lib/i18n/boundaryTranslations';
import {
  clearMarketDataCache,
  computeProvinceSummary,
  computeWardSummary,
  loadAllMarketDatasets,
  type AllMarketDatasets,
} from '@/lib/marketData';
import {
  AgeGenderCharts,
  CompanyIndustryChart,
  PoiCategoryChart,
  TopWardsChart,
} from './DemographicCharts';
import {
  CompanyDetailCard,
  DataSourceBadge,
  ExternalPlaceDetailCard,
  PoiDetailCard,
  RoadDetailCard,
} from './EntityDetailCards';
import {
  formatAreaKm2,
  formatCount,
  formatCurrencyVnd,
  formatDensity,
  formatPercent,
  formatRoadLengthKm,
} from './demographicHelpers';

function KpiTile({
  label,
  value,
  subValue,
  icon,
}: {
  label: string;
  value: string;
  subValue?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-3 min-w-0">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1 text-base font-bold text-zinc-900 dark:text-zinc-100 tabular-nums truncate">
        {value}
      </div>
      {subValue && (
        <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
          {subValue}
        </div>
      )}
    </div>
  );
}

export function DetailDrawer() {
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const clearSelectedEntity = useMapStore((s) => s.clearSelectedEntity);
  const setFilters = useMapStore((s) => s.setFilters);
  const flyTo = useMapStore((s) => s.flyTo);
  const fitBounds = useMapStore((s) => s.fitBounds);
  const setAiModalOpen = useMapStore((s) => s.setAiModalOpen);

  const { t, language } = useTranslation();

  const [datasets, setDatasets] = useState<AllMarketDatasets | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);

  const needsDatasets =
    selectedEntity?.type === 'province' || selectedEntity?.type === 'ward';
  const isLoading = needsDatasets && !datasets && !loadFailed;

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [selectedEntity]);

  useEffect(() => {
    if (!selectedEntity || datasets) return;
    let mounted = true;
    loadAllMarketDatasets()
      .then((data) => {
        if (mounted) {
          setDatasets(data);
          setLoadFailed(false);
        }
      })
      .catch((err) => {
        console.error('Failed to load market datasets for drawer:', err);
        if (mounted) setLoadFailed(true);
      });
    return () => {
      mounted = false;
    };
  }, [selectedEntity, datasets, retryNonce]);

  const handleRetryLoad = () => {
    clearMarketDataCache();
    setLoadFailed(false);
    setRetryNonce((n) => n + 1);
  };

  const provinceSummary: ProvinceSummaryMetrics | null = useMemo(() => {
    if (selectedEntity?.type !== 'province' || !datasets) return null;
    return computeProvinceSummary(datasets);
  }, [selectedEntity, datasets]);

  const wardSummary: WardSummaryMetrics | null = useMemo(() => {
    if (selectedEntity?.type !== 'ward' || !datasets) return null;
    return computeWardSummary(selectedEntity.code, datasets);
  }, [selectedEntity, datasets]);

  const wardCompanies: CompanyFeature[] = useMemo(() => {
    if (selectedEntity?.type !== 'ward' || !datasets) return [];
    return datasets.companies.features.filter(
      (c) => c.properties.wardCode === selectedEntity.code
    );
  }, [selectedEntity, datasets]);

  const wardPois: PoiFeature[] = useMemo(() => {
    if (selectedEntity?.type !== 'ward' || !datasets) return [];
    return datasets.pois.features.filter(
      (p) => p.properties.wardCode === selectedEntity.code
    );
  }, [selectedEntity, datasets]);

  if (!selectedEntity) return null;

  const handleJumpToWard = async (wardCode: string) => {
    const loaded = datasets ?? (await loadAllMarketDatasets());
    if (!datasets) setDatasets(loaded);
    const wf = loaded.wards.features.find((w) => w.properties.code === wardCode);
    if (!wf) return;
    setSelectedEntity({
      type: 'ward',
      code: wf.properties.code,
      name: wf.properties.name,
      unitType: wf.properties.unitType,
      areaKm2: wf.properties.areaKm2,
    });
    if (wf.properties.bbox) fitBounds(wf.properties.bbox, { duration: 850 });
    else if (wf.properties.center) flyTo(wf.properties.center, 12.6);
  };

  const handleZoomToWard = async (wardCode: string) => {
    const loaded = datasets ?? (await loadAllMarketDatasets());
    if (!datasets) setDatasets(loaded);
    const wf = loaded.wards.features.find((w) => w.properties.code === wardCode);
    if (!wf) return;
    if (wf.properties.bbox) fitBounds(wf.properties.bbox, { duration: 850 });
    else if (wf.properties.center) flyTo(wf.properties.center, 12.6);
  };

  const handleSelectCompany = (cf: CompanyFeature) => {
    const coords: [number, number] = [cf.geometry.coordinates[0], cf.geometry.coordinates[1]];
    setSelectedEntity({
      type: 'company',
      id: cf.properties.id,
      name: cf.properties.name,
      properties: cf.properties,
      coordinates: coords,
    });
    flyTo(coords, 15.2);
  };

  const handleSelectPoi = (pf: PoiFeature) => {
    const coords: [number, number] = [pf.geometry.coordinates[0], pf.geometry.coordinates[1]];
    setSelectedEntity({
      type: 'poi',
      id: pf.properties.id,
      name: pf.properties.name,
      properties: pf.properties,
      coordinates: coords,
    });
    flyTo(coords, 15.2);
  };

  const badgeIcon = (() => {
    switch (selectedEntity.type) {
      case 'province':
        return <Compass className="w-3 h-3 text-indigo-500" />;
      case 'ward':
        return <Landmark className="w-3 h-3 text-emerald-500" />;
      case 'company':
        return <Building2 className="w-3 h-3 text-violet-500" />;
      case 'poi':
        return <MapPin className="w-3 h-3 text-amber-500" />;
      case 'road':
        return <Route className="w-3 h-3 text-rose-500" />;
      case 'place':
        return <MapPin className="w-3 h-3 text-sky-500" />;
    }
  })();

  const sourceKind =
    selectedEntity.type === 'company' ||
    selectedEntity.type === 'poi' ||
    selectedEntity.type === 'road'
      ? selectedEntity.properties.dataSource
      : selectedEntity.type === 'province'
        ? provinceSummary?.demographics?.dataSource
        : wardSummary?.demographics?.dataSource;

  return (
    <aside
      data-testid="detail-drawer"
      aria-label={selectedEntity.name}
      className="h-full flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded border border-indigo-100 dark:border-indigo-900/50">
              {badgeIcon}
              <span>{t.drawer.entityLabels[selectedEntity.type]}</span>
            </span>
            {(selectedEntity.type === 'province' || selectedEntity.type === 'ward') && (
              <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
                {selectedEntity.code}
              </span>
            )}
            {sourceKind && <DataSourceBadge source={sourceKind} />}
          </div>
          <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100 mt-1.5 leading-snug break-words">
            {selectedEntity.name}
          </h2>
          {selectedEntity.type === 'ward' && selectedEntity.unitType && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              {localizeUnitType(selectedEntity.unitType, language)}
              {wardSummary ? ` · ${formatAreaKm2(wardSummary.areaKm2, language)}` : ''}
            </p>
          )}
          {selectedEntity.type === 'place' && (selectedEntity.wardName || selectedEntity.address) && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
              {selectedEntity.wardName || selectedEntity.address}
            </p>
          )}
        </div>
        <button
          type="button"
          data-testid="detail-drawer-close"
          onClick={clearSelectedEntity}
          aria-label={t.drawer.close}
          className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div ref={bodyRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {needsDatasets && loadFailed && !datasets ? (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-5 flex flex-col items-center justify-center gap-3 text-center">
            <AlertCircle className="w-6 h-6 text-rose-500" />
            <div className="space-y-1">
              <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                {language === 'vi'
                  ? 'Không thể tải dữ liệu thị trường'
                  : 'Unable to load market data'}
              </p>
              <p className="text-[11px] text-rose-700/90 dark:text-rose-300/90">
                {language === 'vi'
                  ? 'Đã xảy ra lỗi khi tải 6 lớp dữ liệu. Vui lòng thử lại.'
                  : 'An error occurred while fetching the 6 data layers. Please try again.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRetryLoad}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{language === 'vi' ? 'Thử lại' : 'Retry'}</span>
            </button>
          </div>
        ) : needsDatasets && isLoading && !datasets ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
            <span>{t.app.loadingData}</span>
          </div>
        ) : null}

        {/* ── PROVINCE VIEW ───────────────────────────────────────────── */}
        {selectedEntity.type === 'province' && provinceSummary && (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <KpiTile
                icon={<Users className="w-3 h-3 text-indigo-500" />}
                label={t.drawer.metrics.population}
                value={formatCount(provinceSummary.demographics?.population, language)}
                subValue={formatDensity(provinceSummary.demographics?.density, language)}
              />
              <KpiTile
                icon={<Landmark className="w-3 h-3 text-emerald-500" />}
                label={t.drawer.metrics.wards}
                value={formatCount(provinceSummary.wardCount, language)}
                subValue={formatAreaKm2(provinceSummary.areaKm2, language)}
              />
              <KpiTile
                icon={<Building2 className="w-3 h-3 text-violet-500" />}
                label={t.drawer.metrics.companies}
                value={formatCount(provinceSummary.totalCompanies, language)}
                subValue={
                  provinceSummary.demographics?.households != null
                    ? `${formatCount(provinceSummary.demographics.households, language)} ${
                        language === 'vi' ? 'hộ' : 'hh'
                      }`
                    : `${Object.values(provinceSummary.companyCountsByIndustry).filter((c) => c > 0).length} ${
                        language === 'vi' ? 'ngành' : 'industries'
                      }`
                }
              />
              <KpiTile
                icon={<MapPin className="w-3 h-3 text-amber-500" />}
                label={t.drawer.metrics.pois}
                value={formatCount(provinceSummary.totalPois, language)}
                subValue={
                  provinceSummary.mockPoiCount === 0
                    ? `${provinceSummary.officialPoiCount} ${t.sourceBadges.official}`
                    : `${provinceSummary.officialPoiCount} OSM · ${provinceSummary.mockPoiCount} ${t.sourceBadges.mock}`
                }
              />
              <KpiTile
                icon={<Route className="w-3 h-3 text-rose-500" />}
                label={t.drawer.metrics.roadLength}
                value={formatRoadLengthKm(provinceSummary.totalRoadLengthKm, language)}
                subValue={`${provinceSummary.totalRoads} ${t.layers.units.segments}`}
              />
              <KpiTile
                icon={<Wallet className="w-3 h-3 text-teal-500" />}
                label={t.drawer.metrics.avgIncome}
                value={formatCurrencyVnd(provinceSummary.demographics?.avgMonthlyIncome, language)}
                subValue={`${t.drawer.metrics.urbanization}: ${formatPercent(
                  provinceSummary.demographics?.urbanizationRate,
                  language
                )}`}
              />
            </div>

            <TopWardsChart
              topWards={provinceSummary.topWardsByPopulation}
              topWardsByDensity={provinceSummary.topWardsByDensity}
              onSelectWard={(code) => void handleJumpToWard(code)}
            />

            <CompanyIndustryChart counts={provinceSummary.companyCountsByIndustry} />

            <PoiCategoryChart counts={provinceSummary.poiCountsByCategory} />

            <AgeGenderCharts demographics={provinceSummary.demographics} />
          </>
        )}

        {/* ── WARD VIEW ───────────────────────────────────────────────── */}
        {selectedEntity.type === 'ward' && wardSummary && (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              {wardSummary.demographics?.households == null &&
              wardSummary.demographics?.urbanizationRate == null &&
              wardSummary.demographics?.avgMonthlyIncome == null ? (
                <>
                  <KpiTile
                    icon={<Users className="w-3 h-3 text-indigo-500" />}
                    label={t.drawer.metrics.population}
                    value={formatCount(wardSummary.demographics?.population, language)}
                    subValue={formatDensity(wardSummary.demographics?.density, language)}
                  />
                  <KpiTile
                    icon={<Landmark className="w-3 h-3 text-emerald-500" />}
                    label={t.drawer.metrics.area}
                    value={formatAreaKm2(wardSummary.areaKm2, language)}
                    subValue={localizeUnitType(wardSummary.unitType, language)}
                  />
                  <KpiTile
                    icon={<Building2 className="w-3 h-3 text-violet-500" />}
                    label={t.drawer.metrics.companies}
                    value={formatCount(wardSummary.companyCount, language)}
                  />
                  <KpiTile
                    icon={<MapPin className="w-3 h-3 text-amber-500" />}
                    label={t.drawer.metrics.pois}
                    value={formatCount(wardSummary.poiCount, language)}
                  />
                </>
              ) : (
                <>
                  <KpiTile
                    icon={<Users className="w-3 h-3 text-indigo-500" />}
                    label={t.drawer.metrics.population}
                    value={formatCount(wardSummary.demographics?.population, language)}
                    subValue={formatDensity(wardSummary.demographics?.density, language)}
                  />
                  <KpiTile
                    icon={<Home className="w-3 h-3 text-sky-500" />}
                    label={t.drawer.metrics.households}
                    value={formatCount(wardSummary.demographics?.households, language)}
                    subValue={formatAreaKm2(wardSummary.areaKm2, language)}
                  />
                  <KpiTile
                    label={t.drawer.metrics.urbanization}
                    value={formatPercent(wardSummary.demographics?.urbanizationRate, language)}
                  />
                  <KpiTile
                    icon={<Wallet className="w-3 h-3 text-teal-500" />}
                    label={t.drawer.metrics.avgIncome}
                    value={formatCurrencyVnd(wardSummary.demographics?.avgMonthlyIncome, language)}
                  />
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFilters({ wardCode: wardSummary.code })}
                title={t.drawer.actions.filterByWard}
                className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Filter className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.drawer.actions.filterByWard}</span>
              </button>
              <button
                type="button"
                data-testid="ward-zoom-btn"
                onClick={() => void handleZoomToWard(wardSummary.code)}
                title={t.drawer.actions.zoomToWard}
                className="shrink-0 h-9 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>{t.drawer.actions.zoomToWard}</span>
              </button>
            </div>

            {/* Local Road Network Summary */}
            <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 flex items-center gap-1.5">
                  <Route className="w-3.5 h-3.5 text-rose-500" />
                  <span>{language === 'vi' ? 'Mạng lưới đường nội bộ' : 'Local Road Network'}</span>
                </h3>
                <span className="text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {formatRoadLengthKm(wardSummary.roadLengthKm, language)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-center">
                {ALL_ROAD_CLASSES.map((rc) => (
                  <div
                    key={rc}
                    className="rounded-lg bg-white dark:bg-zinc-800/80 border border-zinc-200/70 dark:border-zinc-700/70 py-1.5 px-1"
                  >
                    <div className="flex items-center justify-center gap-1 text-[10px] text-zinc-500 dark:text-zinc-400">
                      <span
                        className="w-2.5 h-0.5 rounded-full"
                        style={{ backgroundColor: ROAD_CLASS_COLORS[rc] }}
                      />
                      <span className="truncate">{getRoadClassLabel(rc, language)}</span>
                    </div>
                    <div className="text-xs font-bold font-mono text-zinc-900 dark:text-zinc-100 tabular-nums mt-0.5">
                      {wardSummary.roadCountsByClass[rc] ?? 0}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {wardSummary.demographics?.households == null &&
            wardSummary.demographics?.genderRatio == null &&
            wardSummary.demographics?.ageGroups == null &&
            wardSummary.demographics?.avgMonthlyIncome == null ? (
              <div className="rounded-xl border border-emerald-200/70 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 px-3 py-2.5 text-[11px] leading-relaxed text-emerald-900 dark:text-emerald-200">
                {language === 'vi'
                  ? 'Dân số & diện tích theo Nghị quyết 1675/NQ-UBTVQH15 (2025). Các chỉ tiêu giới tính, đô thị hóa và thu nhập được GSO công bố ở cấp toàn thành phố.'
                  : 'Population & area per Resolution 1675/NQ-UBTVQH15 (2025). Gender ratio, urbanization, and income are published by GSO at the city/province level.'}
              </div>
            ) : (
              <AgeGenderCharts demographics={wardSummary.demographics} />
            )}

            {/* Companies in Ward */}
            <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 overflow-hidden">
              <div className="px-3 py-2.5 border-b border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-violet-500" />
                  <span>{t.drawer.metrics.companies}</span>
                </h3>
                <span className="text-[11px] font-mono font-bold text-violet-600 dark:text-violet-400">
                  {wardCompanies.length}
                </span>
              </div>
              {wardCompanies.length === 0 ? (
                <div className="px-3 py-4 text-xs text-zinc-400 text-center">
                  {t.app.noData}
                </div>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {wardCompanies.map((cf) => (
                    <button
                      key={cf.properties.id}
                      type="button"
                      onClick={() => handleSelectCompany(cf)}
                      className="w-full px-3 py-2 text-left hover:bg-white dark:hover:bg-zinc-800/70 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {cf.properties.name}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{
                              backgroundColor: COMPANY_INDUSTRY_COLORS[cf.properties.industry],
                            }}
                          />
                          <span className="truncate">
                            {getCompanyIndustryLabel(cf.properties.industry, language)}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* POIs in Ward */}
            <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 overflow-hidden">
              <div className="px-3 py-2.5 border-b border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-amber-500" />
                  <span>{t.drawer.metrics.pois}</span>
                </h3>
                <span className="text-[11px] font-mono font-bold text-amber-600 dark:text-amber-400">
                  {wardPois.length}
                </span>
              </div>
              {wardPois.length === 0 ? (
                <div className="px-3 py-4 text-xs text-zinc-400 text-center">
                  {t.app.noData}
                </div>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {wardPois.map((pf) => (
                    <button
                      key={pf.properties.id}
                      type="button"
                      onClick={() => handleSelectPoi(pf)}
                      className="w-full px-3 py-2 text-left hover:bg-white dark:hover:bg-zinc-800/70 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {pf.properties.name}
                          </span>
                          {pf.properties.dataSource === 'official' && (
                            <span className="text-[9px] font-semibold px-1 py-0 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 shrink-0">
                              {t.sourceBadges.official}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{
                              backgroundColor: POI_CATEGORY_COLORS[pf.properties.category],
                            }}
                          />
                          <span className="truncate">
                            {getPoiCategoryLabel(pf.properties.category, language)}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ── COMPANY / POI / ROAD VIEWS ──────────────────────────────── */}
        {selectedEntity.type === 'company' && (
          <CompanyDetailCard
            properties={selectedEntity.properties}
            coordinates={selectedEntity.coordinates}
            onJumpToWard={(code) => void handleJumpToWard(code)}
          />
        )}

        {selectedEntity.type === 'poi' && (
          <PoiDetailCard
            properties={selectedEntity.properties}
            coordinates={selectedEntity.coordinates}
            onJumpToWard={(code) => void handleJumpToWard(code)}
          />
        )}

        {selectedEntity.type === 'road' && (
          <RoadDetailCard
            properties={selectedEntity.properties}
            center={selectedEntity.center}
            onJumpToWard={(code) => void handleJumpToWard(code)}
          />
        )}

        {selectedEntity.type === 'place' && (
          <ExternalPlaceDetailCard
            address={selectedEntity.address}
            coordinates={selectedEntity.coordinates}
            wardCode={selectedEntity.wardCode}
            wardName={selectedEntity.wardName}
            placeType={selectedEntity.placeType}
            entityName={selectedEntity.name}
            onJumpToWard={(code) => void handleJumpToWard(code)}
          />
        )}
      </div>

      {/* Footer CTA: Ask AI Consultant */}
      <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/80 shrink-0">
        <button
          type="button"
          data-testid="drawer-ask-ai-btn"
          onClick={() => setAiModalOpen(true)}
          className="w-full h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-semibold shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-amber-300" />
          <span>{t.drawer.actions.askAi}</span>
        </button>
      </div>
    </aside>
  );
}
