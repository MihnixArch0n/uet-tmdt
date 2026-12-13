'use client';

import {
  BadgeCheck,
  Building2,
  CircleAlert,
  Info,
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
import { formatMetricValue } from '@/lib/ecommerceData';
import { DemographicCharts } from './DemographicCharts';
import {
  asDemographicRecord,
  computeCoreShoppers,
  DataProvenance,
  formatCount,
  formatCurrencyVnd,
  formatPercent,
  getMissingDataLabel,
  getProvenanceLabel,
  isFiniteNumber,
  resolveDemographicProvenance,
  resolveEcommerceProvenance,
} from './demographicHelpers';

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

/**
 * =============================================================================
 * SIDE DRAWER: Region Demographic & Market Inspector (Left Drawer)
 * OWNED BY: MEMBER 3 (Đàm Hồng Quân) — Integrated with Layer 3 KPIs (PR #1)
 * Positioned on left-4 (z-20) and hidden while Compare Mode is active so it
 * never overlaps LayerControl (top-right) or ComparePanel (right-4 z-30).
 * =============================================================================
 */
export function DetailDrawer() {
  // Atomic selectors to prevent unnecessary re-renders on map pan/zoom
  const selectedRegion = useMapStore((state) => state.selectedRegion);
  const selectedDemographics = useMapStore((state) => state.selectedDemographics);
  const selectedEcommerce = useMapStore((state) => state.selectedEcommerce);
  const isCompareMode = useMapStore((state) => state.isCompareMode);
  const setSelectedRegion = useMapStore((state) => state.setSelectedRegion);
  const setAiModalOpen = useMapStore((state) => state.setAiModalOpen);

  const { t, language } = useTranslation();

  if (!selectedRegion || isCompareMode) return null;

  const demoRecord = asDemographicRecord(selectedDemographics);
  const missingLabel = getMissingDataLabel(language);

  const displayLevel =
    selectedRegion.level === 'country'
      ? t.drawer.levelCountry
      : selectedRegion.level === 'district'
      ? t.drawer.levelDistrict
      : selectedRegion.level === 'province'
      ? t.drawer.levelProvince
      : selectedRegion.level === 'ward'
      ? t.drawer.levelWard
      : selectedRegion.level;

  const demoProvenance = resolveDemographicProvenance(demoRecord, selectedRegion.level);
  const ecomProvenance = resolveEcommerceProvenance(selectedEcommerce, selectedRegion.level);
  const { pct: coreShoppersPct, count: coreShoppersCount } = computeCoreShoppers(demoRecord);

  const hasPopulation = isFiniteNumber(demoRecord?.population);
  const hasDensity = isFiniteNumber(demoRecord?.density);
  const hasUrbanization = isFiniteNumber(demoRecord?.urbanizationRate);
  const hasEbi = isFiniteNumber(selectedEcommerce?.ebiScore);
  const hasOrders = isFiniteNumber(selectedEcommerce?.monthlyOnlineOrders);
  const hasAov = isFiniteNumber(selectedEcommerce?.avgOrderValue);
  const hasAvgIncome = isFiniteNumber(selectedEcommerce?.avgMonthlyIncome);
  const hasTotalRetailSales = isFiniteNumber(selectedEcommerce?.totalRetailSales);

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
            {demoRecord?.referenceYear && (
              <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                • {demoRecord.referenceYear}
              </span>
            )}
          </div>
          <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mt-1.5 truncate">
            {selectedRegion.name}
          </h2>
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
        </div>

        {/* Primary KPI Grid (Layer 2 + Layer 3 KPIs including totalRetailSales) */}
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
            <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 text-xs mb-1">
              <TrendingUp className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="truncate">{t.drawer.ebiScore}</span>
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
            <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 text-xs mb-1">
              <UserCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span className="truncate">
                {language === 'vi' ? 'Nhóm 18–45 tuổi' : 'Core Age 18–45'}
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

          {/* Average Monthly Income (PR #1 KPI) */}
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

          {/* Total Retail Sales (PR #1 KPI) */}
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

        {/* Top Online Categories Quick Tags (Preserved from PR #1) */}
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
