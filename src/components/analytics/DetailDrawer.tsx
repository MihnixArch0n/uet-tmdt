'use client';

import {
  Award,
  Building2,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { getLocalizedRegionName } from '@/lib/i18n/boundaryTranslations';
import { translateCategoryName } from '@/lib/i18n/categoryTranslations';
import { formatMetricValue } from '@/lib/ecommerceData';
import { DemographicCharts } from './DemographicCharts';
import { WardDetailView } from './WardDetailView';
import {
  asDemographicRecord,
  computeCoreShoppers,
  formatAreaKm2,
  formatCount,
  formatCurrencyVnd,
  formatPercent,
  getMissingDataLabel,
  isFiniteNumber,
} from './demographicHelpers';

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
  const setSelectedRegion = useMapStore((state) => state.setSelectedRegion);
  const setAiModalOpen = useMapStore((state) => state.setAiModalOpen);

  const { t, language } = useTranslation();

  if (!selectedRegion || isCompareMode) return null;

  if (selectedRegion.level === 'ward') {
    return <WardDetailView selectedRegion={selectedRegion} />;
  }

  const missingLabel = getMissingDataLabel(language);
  const regionDisplayName = getLocalizedRegionName(selectedRegion, language);

  // ===========================================================================
  // PROVINCE / COUNTRY VIEW (Official GSO 2025 + VECOM EBI 2026)
  // ===========================================================================
  const demoRecord = asDemographicRecord(selectedDemographics);

  const displayLevel =
    selectedRegion.level === 'country' ? t.drawer.levelCountry : t.drawer.levelProvince;

  const { pct: coreShoppersPct, count: coreShoppersCount } = computeCoreShoppers(demoRecord);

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
      aria-label={regionDisplayName}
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
          </div>
          <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mt-1.5 truncate">
            {regionDisplayName}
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
            <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              {hasOrders
                ? `${selectedEcommerce!.monthlyOnlineOrders} ${
                    language === 'vi' ? 'đơn/người/tháng' : 'orders/user/mo'
                  }`
                : missingLabel}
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
            <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              {coreShoppersCount !== null
                ? `~${formatCount(coreShoppersCount, language)} ${
                    language === 'vi' ? 'người' : 'ppl'
                  }`
                : missingLabel}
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
            <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              AOV:{' '}
              {hasAov
                ? formatCurrencyVnd(selectedEcommerce!.avgOrderValue, language)
                : missingLabel}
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
            <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              {t.compare.topCategories}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {selectedEcommerce.topCategories.map((cat, idx) => (
                <span
                  key={`${cat.category}-${idx}`}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
                >
                  <span>{translateCategoryName(cat.category, language)}</span>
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
      </div>
    </aside>
  );
}
