'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompareArrows,
  Loader2,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Store,
  Target,
  Truck,
  X,
} from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { computeCombinedSitesBbox } from '@/lib/spatial';
import {
  MIN_POPULATION_THRESHOLD,
  SITE_WEIGHT_PRESETS,
  type ConcentricSiteAnalysisResult,
  type NearestPoiMatch,
  type SiteAddressState,
  type SitePresetId,
  type SiteSlot,
  type SiteWeights,
} from '@/types/site-selection';
import { SiteCompareTable } from './SiteCompareTable';

const PRESET_OPTIONS: Array<Exclude<SitePresetId, 'custom'>> = [
  'default',
  'o2o_showroom',
  'last_mile_logistics',
];

const WEIGHT_FIELDS: Array<{
  key: keyof SiteWeights;
  accentClass: string;
}> = [
  { key: 'population', accentClass: 'accent-emerald-500' },
  { key: 'businessDensity', accentClass: 'accent-indigo-500' },
  { key: 'logistics', accentClass: 'accent-amber-500' },
  { key: 'competition', accentClass: 'accent-rose-500' },
];

const SITE_PANEL_COPY = {
  vi: {
    radiusBadge: '0–3 km',
    provinceFallback: 'Toàn tỉnh',
    ringBreakdownTitle: 'Chi tiết theo 3 vòng đồng tâm',
    ringHeaders: {
      ring: 'Vòng',
      population: 'Dân số',
      companies: 'DN',
      roads: 'Đường',
      logistics: 'Log.',
      retail: 'Bán lẻ',
    },
    ringShort: {
      1: '0–1km',
      2: '1–2km',
      3: '2–3km',
    } as Record<1 | 2 | 3, string>,
    normalizedTitle: 'Điểm chuẩn hóa [0–100]',
    factors: {
      population: 'Dân số (D)',
      businessDensity: 'Doanh nghiệp (B)',
      logistics: 'Logistics (L)',
      competition: 'Cạnh tranh (-C)',
    },
    presetsTitle: 'Kịch bản trọng số',
    resetWeights: 'Đặt lại',
    presets: {
      default: 'Cân bằng',
      o2o_showroom: 'Showroom O2O',
      last_mile_logistics: 'Logistics',
    },
    weightsTitle: 'Tùy chỉnh trọng số [0–1]',
    weightLabels: {
      population: 'Dân số tiếp cận (D)',
      businessDensity: 'Mật độ doanh nghiệp (B)',
      logistics: 'Hạ tầng Logistics (L)',
      competition: 'Phạt cạnh tranh bán lẻ (-C)',
    },
    findingsTitle: 'Nhận định định lượng',
    analyzeWithAi: 'Phân tích sâu bằng AI',
    roadUnit: 'km',
    segmentsLabel: 'đoạn',
    densityUnit: 'DN/km²',
  },
  en: {
    radiusBadge: '0–3 km',
    provinceFallback: 'Province',
    ringBreakdownTitle: '3-Concentric-Ring Breakdown',
    ringHeaders: {
      ring: 'Ring',
      population: 'Pop',
      companies: 'Firms',
      roads: 'Roads',
      logistics: 'Log.',
      retail: 'Retail',
    },
    ringShort: {
      1: '0–1km',
      2: '1–2km',
      3: '2–3km',
    } as Record<1 | 2 | 3, string>,
    normalizedTitle: 'Normalized Factors [0–100]',
    factors: {
      population: 'Population (D)',
      businessDensity: 'Business (B)',
      logistics: 'Logistics (L)',
      competition: 'Competition (-C)',
    },
    presetsTitle: 'Weight Presets',
    resetWeights: 'Reset',
    presets: {
      default: 'Balanced',
      o2o_showroom: 'O2O Showroom',
      last_mile_logistics: 'Logistics',
    },
    weightsTitle: 'Custom Weights [0–1]',
    weightLabels: {
      population: 'Reachable Population (D)',
      businessDensity: 'Business Density (B)',
      logistics: 'Logistics Access (L)',
      competition: 'Retail Competition Penalty (-C)',
    },
    findingsTitle: 'Quantitative Findings',
    analyzeWithAi: 'Deep Dive with AI',
    roadUnit: 'km',
    segmentsLabel: 'seg',
    densityUnit: 'firms/km²',
  },
} as const;

function formatCoords(coords: [number, number]): string {
  return `${coords[1].toFixed(4)}, ${coords[0].toFixed(4)}`;
}

function getRegionLabel(
  result: ConcentricSiteAnalysisResult,
  locale: 'vi' | 'en',
  fallback: string,
): string {
  return locale === 'en'
    ? (result.resolvedRegionNameEn ??
        result.resolvedRegionName ??
        result.resolvedRegionCode ??
        fallback)
    : (result.resolvedRegionName ?? result.resolvedRegionCode ?? fallback);
}

function getSiteOriginLabel(
  result: ConcentricSiteAnalysisResult,
  address: SiteAddressState,
  locale: 'vi' | 'en',
  slot: SiteSlot,
): string {
  if (address.status === 'resolved' && address.text) return address.text;
  const region = getRegionLabel(
    result,
    locale,
    locale === 'vi' ? `Vị trí ${slot}` : `Site ${slot}`,
  );
  return region;
}

export function SiteSelectionTool() {
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSiteSelectionActive = useMapStore((s) => s.setSiteSelectionActive);
  const siteAnalysisResult = useMapStore((s) => s.siteAnalysisResult);
  const setAiModalOpen = useMapStore((s) => s.setAiModalOpen);
  const flyTo = useMapStore((s) => s.flyTo);
  const fitBounds = useMapStore((s) => s.fitBounds);
  const dispatchRoutingCommand = useMapStore((s) => s.dispatchRoutingCommand);

  const weights = useSiteScoringStore((s) => s.weights);
  const preset = useSiteScoringStore((s) => s.preset);
  const detailedResult = useSiteScoringStore((s) => s.detailedResult);
  const siteA = useSiteScoringStore((s) => s.siteA);
  const siteB = useSiteScoringStore((s) => s.siteB);
  const addressA = useSiteScoringStore((s) => s.addressA);
  const addressB = useSiteScoringStore((s) => s.addressB);
  const isCompareMode = useSiteScoringStore((s) => s.isCompareMode);
  const activeCompareSlot = useSiteScoringStore((s) => s.activeCompareSlot);
  const setWeights = useSiteScoringStore((s) => s.setWeights);
  const applyPreset = useSiteScoringStore((s) => s.applyPreset);
  const resetWeights = useSiteScoringStore((s) => s.resetWeights);
  const recomputeAllSites = useSiteScoringStore((s) => s.recomputeAllSites);
  const startCompareMode = useSiteScoringStore((s) => s.startCompareMode);
  const exitCompareMode = useSiteScoringStore((s) => s.exitCompareMode);
  const setActiveCompareSlot = useSiteScoringStore((s) => s.setActiveCompareSlot);
  const swapSites = useSiteScoringStore((s) => s.swapSites);
  const clearSiteAnalysis = useSiteScoringStore((s) => s.clearSiteAnalysis);

  const [compareTab, setCompareTab] = useState<'overview' | 'A' | 'B'>('overview');

  const { t, language } = useTranslation();
  const locale = language === 'en' ? 'en' : 'vi';
  const copy = SITE_PANEL_COPY[locale];
  const numberLocale = locale === 'vi' ? 'vi-VN' : 'en-US';

  const isPanelOpen = Boolean(siteAnalysisResult || isCompareMode);
  const activeResult = siteAnalysisResult ? detailedResult : null;

  const handlePresetClick = (presetId: Exclude<SitePresetId, 'custom'>) => {
    applyPreset(presetId);
    if (siteA || siteB) {
      recomputeAllSites(SITE_WEIGHT_PRESETS[presetId], locale);
    }
  };

  const handleWeightSlider = (key: keyof SiteWeights, rawVal: number) => {
    if (!Number.isFinite(rawVal)) return;
    const nextValue = Math.min(1, Math.max(0, Number(rawVal.toFixed(2))));
    const nextWeights: SiteWeights = { ...weights, [key]: nextValue };
    setWeights({ [key]: nextValue });
    if (siteA || siteB) {
      recomputeAllSites(nextWeights, locale);
    }
  };

  const handleResetWeights = () => {
    resetWeights();
    if (siteA || siteB) {
      recomputeAllSites(SITE_WEIGHT_PRESETS.default, locale);
    }
  };

  const handleStartCompare = () => {
    startCompareMode();
    setCompareTab('overview');
    setSiteSelectionActive(true);
  };

  const handleExitCompare = () => {
    exitCompareMode();
    setCompareTab('overview');
  };

  const handleSelectSlot = (slot: SiteSlot) => {
    setActiveCompareSlot(slot);
    setSiteSelectionActive(true);
  };

  const handleFocusSite = (slot: SiteSlot) => {
    const target = slot === 'A' ? siteA : siteB;
    if (!target) return;
    flyTo(target.center, 14, { pitch: 0 });
  };

  const handleFitBoth = () => {
    if (!siteA || !siteB) return;
    fitBounds(computeCombinedSitesBbox(siteA.center, siteB.center, 3));
  };

  const handleRouteAtoB = () => {
    if (!siteA || !siteB) return;
    dispatchRoutingCommand({
      type: 'route',
      origin: {
        coords: siteA.center,
        label: getSiteOriginLabel(siteA, addressA, locale, 'A'),
      },
      destination: {
        coords: siteB.center,
        label: getSiteOriginLabel(siteB, addressB, locale, 'B'),
      },
    });
  };

  const handleRouteToMatch = (
    originResult: ConcentricSiteAnalysisResult,
    originAddress: SiteAddressState,
    slot: SiteSlot,
    match: NearestPoiMatch,
  ) => {
    dispatchRoutingCommand({
      type: 'route',
      origin: {
        coords: originResult.center,
        label: getSiteOriginLabel(originResult, originAddress, locale, slot),
      },
      destination: {
        coords: match.coordinates,
        label: match.name,
      },
    });
  };

  const renderSlotDetails = (
    slot: SiteSlot,
    result: ConcentricSiteAnalysisResult | null,
    address: SiteAddressState,
    showCompareStart: boolean,
  ) => {
    const fallbackSummary = slot === 'A' ? siteAnalysisResult : null;
    const displayScore = result ? result.suitabilityScore : (fallbackSummary?.totalScore ?? 0);
    const displayPop = result
      ? result.estimatedPopulation
      : (fallbackSummary?.reachablePopulation3km ?? 0);
    const displayCompanies = result
      ? result.companyCount
      : (fallbackSummary?.companyCount ?? 0);
    const displayDensity = result
      ? result.businessDensity
      : (fallbackSummary?.businessDensity ?? 0);
    const displayRoadLength = result
      ? result.roadLengthKm
      : (fallbackSummary?.roadLengthKm ?? 0);
    const displayCenter = result ? result.center : fallbackSummary?.center;

    if (!result && !fallbackSummary) {
      return (
        <button
          type="button"
          onClick={() => handleSelectSlot(slot)}
          className={`w-full rounded-xl border-2 border-dashed p-4 text-center space-y-1.5 transition-colors cursor-pointer ${
            slot === 'A'
              ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/30 dark:bg-amber-950/15 hover:bg-amber-50/60 dark:hover:bg-amber-950/30'
              : 'border-violet-300 dark:border-violet-700/80 bg-violet-50/30 dark:bg-violet-950/15 hover:bg-violet-50/60 dark:hover:bg-violet-950/30'
          }`}
        >
          <MapPin
            className={`w-5 h-5 mx-auto ${
              slot === 'A' ? 'text-amber-500' : 'text-violet-500'
            }`}
          />
          <p className="text-xs font-medium text-zinc-700 dark:text-zinc-200">
            {slot === 'A' ? t.site.compareHintA : t.site.compareWaitingB}
          </p>
        </button>
      );
    }

    const isExcluded = result
      ? result.isExclusionTriggered
      : displayPop < MIN_POPULATION_THRESHOLD;
    const regionText = result
      ? getRegionLabel(result, locale, copy.provinceFallback)
      : copy.provinceFallback;
    const fallbackAddressText = displayCenter
      ? `${regionText} · ${formatCoords(displayCenter)}`
      : regionText;

    const addressElement = (
      <div
        data-testid={`site-address-${slot.toLowerCase()}`}
        className={`flex items-start gap-1 text-[11px] leading-snug mt-1 ${
          isExcluded
            ? 'text-rose-700/85 dark:text-rose-300/85'
            : 'text-amber-800/85 dark:text-amber-300/85'
        }`}
      >
        {address.status === 'loading' ? (
          <>
            <Loader2 className="w-3 h-3 shrink-0 mt-0.5 animate-spin" />
            <span>{t.site.reverseGeocodeLoading}</span>
          </>
        ) : (
          <>
            <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
            <span className="break-words">
              {address.status === 'resolved' && address.text
                ? address.text
                : fallbackAddressText}
            </span>
          </>
        )}
      </div>
    );

    return (
      <div className="space-y-3">
        {/* Composite Score Banner */}
        {isExcluded ? (
          <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl p-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {t.site.excludedTitle}
              </span>
              <span className="text-lg font-black text-rose-600 dark:text-rose-400">
                0/100
              </span>
            </div>
            <p className="text-[11px] text-rose-700/90 dark:text-rose-300/90 leading-relaxed">
              {t.site.excludedDesc}
            </p>
            {addressElement}
          </div>
        ) : (
          <div className="flex items-start justify-between gap-2 bg-amber-50 dark:bg-amber-950/40 p-3 rounded-xl border border-amber-200/70 dark:border-amber-800/50">
            <div className="min-w-0 flex-1">
              <span className="text-xs text-amber-900 dark:text-amber-200 font-semibold block">
                {t.site.scoreLabel}
              </span>
              {addressElement}
            </div>
            <span className="text-xl font-black text-amber-600 dark:text-amber-400 shrink-0 tabular-nums">
              {displayScore}/100
            </span>
          </div>
        )}

        {/* Quick-Action Row: Compare with B & Nearest Logistics/Competitor */}
        {(showCompareStart ||
          result?.nearestLogistics ||
          result?.nearestCompetitor) && (
          <div className="flex flex-wrap gap-1.5">
            {showCompareStart && (
              <button
                type="button"
                data-testid="start-compare-btn"
                onClick={handleStartCompare}
                className="flex-1 min-w-[9rem] h-8 px-2.5 rounded-lg border border-violet-200 dark:border-violet-800/70 bg-violet-50 dark:bg-violet-950/40 hover:bg-violet-100 dark:hover:bg-violet-950/70 text-violet-700 dark:text-violet-300 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.site.compareStart}</span>
              </button>
            )}
            {result?.nearestLogistics && (
              <button
                type="button"
                data-testid="route-nearest-logistics-btn"
                onClick={() =>
                  handleRouteToMatch(
                    result,
                    address,
                    slot,
                    result.nearestLogistics!,
                  )
                }
                title={result.nearestLogistics.name}
                className="flex-1 min-w-[9rem] h-8 px-2.5 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70 text-sky-700 dark:text-sky-300 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                <span className="truncate">{t.routing.routeToLogistics}</span>
                <span className="px-1 py-0.5 rounded bg-sky-100 dark:bg-sky-900/70 text-[9px] font-bold tabular-nums shrink-0">
                  ~{result.nearestLogistics.distanceKm.toFixed(1)} km
                </span>
              </button>
            )}
            {result?.nearestCompetitor && (
              <button
                type="button"
                data-testid="route-nearest-competitor-btn"
                onClick={() =>
                  handleRouteToMatch(
                    result,
                    address,
                    slot,
                    result.nearestCompetitor!,
                  )
                }
                title={result.nearestCompetitor.name}
                className="flex-1 min-w-[9rem] h-8 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Store className="w-3.5 h-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                <span className="truncate">{t.routing.routeToCompetitor}</span>
                <span className="px-1 py-0.5 rounded bg-rose-100 dark:bg-rose-900/70 text-[9px] font-bold tabular-nums shrink-0">
                  ~{result.nearestCompetitor.distanceKm.toFixed(1)} km
                </span>
              </button>
            )}
          </div>
        )}

        {/* 3km Summary Stats (all 6 layers) */}
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-xl border border-zinc-100 dark:border-zinc-800">
            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
              {t.site.population3km}
            </span>
            <p className="font-bold text-zinc-900 dark:text-zinc-100 mt-0.5 tabular-nums">
              ~{displayPop.toLocaleString(numberLocale)}
            </p>
          </div>
          <div className="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-xl border border-zinc-100 dark:border-zinc-800">
            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
              {t.site.companies}
            </span>
            <p className="font-bold text-indigo-600 dark:text-indigo-400 mt-0.5 tabular-nums">
              {displayCompanies}
              <span className="text-[9px] font-normal text-zinc-400 ml-1">
                ({displayDensity.toFixed(1)} {copy.densityUnit})
              </span>
            </p>
          </div>
          <div className="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-xl border border-zinc-100 dark:border-zinc-800">
            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
              {t.site.roadLength}
            </span>
            <p className="font-bold text-sky-600 dark:text-sky-400 mt-0.5 tabular-nums">
              {displayRoadLength.toFixed(1)} {copy.roadUnit}
              {result && (
                <span className="text-[9px] font-normal text-zinc-400 ml-1">
                  ({result.roadSegmentsCount} {copy.segmentsLabel})
                </span>
              )}
            </p>
          </div>
        </div>

        {/* 3-Concentric-Ring Breakdown Table */}
        {result && (
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 block">
              {copy.ringBreakdownTitle}
            </span>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden text-[10px]">
              <div className="grid grid-cols-6 bg-zinc-100/80 dark:bg-zinc-800/80 px-2 py-1.5 font-semibold text-zinc-600 dark:text-zinc-300">
                <span>{copy.ringHeaders.ring}</span>
                <span className="text-right">{copy.ringHeaders.population}</span>
                <span className="text-right">{copy.ringHeaders.companies}</span>
                <span className="text-right">{copy.ringHeaders.roads}</span>
                <span className="text-right">{copy.ringHeaders.logistics}</span>
                <span className="text-right">{copy.ringHeaders.retail}</span>
              </div>
              {result.rings.map((ring) => (
                <div
                  key={ring.ring}
                  className="grid grid-cols-6 px-2 py-1.5 border-t border-zinc-100 dark:border-zinc-800/80 text-zinc-700 dark:text-zinc-300 items-center"
                >
                  <span className="font-medium flex items-center gap-1 whitespace-nowrap">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        ring.ring === 1
                          ? 'bg-emerald-500'
                          : ring.ring === 2
                            ? 'bg-amber-500'
                            : 'bg-blue-500'
                      }`}
                    />
                    {copy.ringShort[ring.ring]}
                  </span>
                  <span className="text-right tabular-nums">
                    {ring.estimatedPopulation.toLocaleString(numberLocale)}
                  </span>
                  <span className="text-right tabular-nums font-medium text-indigo-600 dark:text-indigo-400">
                    {ring.companyCount}
                  </span>
                  <span className="text-right tabular-nums font-medium text-sky-600 dark:text-sky-400">
                    {ring.roadLengthKm.toFixed(1)}
                  </span>
                  <span className="text-right tabular-nums font-medium text-orange-600 dark:text-orange-400">
                    {ring.logisticsCount}
                  </span>
                  <span className="text-right tabular-nums font-medium text-rose-600 dark:text-rose-400">
                    {ring.competitorCount}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Min-Max Normalized Factors */}
        {result && (
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 block">
              {copy.normalizedTitle}
            </span>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              {(
                [
                  {
                    label: copy.factors.population,
                    value: result.normalized.dNorm,
                    barClass: 'bg-emerald-500',
                  },
                  {
                    label: copy.factors.businessDensity,
                    value: result.normalized.bNorm,
                    barClass: 'bg-indigo-500',
                  },
                  {
                    label: copy.factors.logistics,
                    value: result.normalized.lNorm,
                    barClass: 'bg-amber-500',
                  },
                  {
                    label: copy.factors.competition,
                    value: result.normalized.cNorm,
                    barClass: 'bg-rose-500',
                  },
                ] as const
              ).map((item) => (
                <div
                  key={item.label}
                  className="bg-zinc-50 dark:bg-zinc-800/50 rounded-lg p-2 space-y-1"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                      {item.label}
                    </span>
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                      {Math.round(item.value)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${item.barClass}`}
                      style={{
                        width: `${Math.min(100, Math.max(0, item.value))}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Quantitative Findings */}
        {result && result.recommendations.length > 0 && (
          <div className="space-y-1.5 pt-1 border-t border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 block">
              {copy.findingsTitle}
            </span>
            {result.recommendations.map((rec, idx) => (
              <div
                key={idx}
                className="flex items-start gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-300"
              >
                <CheckCircle2
                  className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                    isExcluded && idx === 0
                      ? 'text-rose-500'
                      : 'text-emerald-500'
                  }`}
                />
                <span>{rec}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-pressed={isSiteSelectionActive}
        aria-label={t.site.title}
        title={t.site.activeHint}
        onClick={() => setSiteSelectionActive(!isSiteSelectionActive)}
        className={`h-9 px-2.5 xl:px-3 whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
          isSiteSelectionActive
            ? 'bg-amber-500 text-white border-amber-600 shadow-md'
            : 'bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700/80 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 shadow-sm'
        }`}
      >
        <Target
          className={`w-4 h-4 shrink-0 ${
            isSiteSelectionActive ? 'text-white' : 'text-amber-500'
          }`}
        />
        <span className="hidden xl:inline">{t.site.toggle}</span>
      </button>

      {isPanelOpen && (
        <div
          data-testid={isCompareMode ? 'site-compare-panel' : undefined}
          className={`absolute top-full right-0 mt-2 w-[calc(100vw-2rem)] ${
            isCompareMode ? 'sm:w-[34rem]' : 'sm:w-[27rem]'
          } max-h-[calc(100vh-5.5rem)] overflow-y-auto bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 p-4 z-50 text-sm space-y-3 transition-all`}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-1.5 min-w-0">
              {isCompareMode ? (
                <GitCompareArrows className="w-4 h-4 text-violet-500 shrink-0" />
              ) : (
                <Target className="w-4 h-4 text-amber-500 shrink-0" />
              )}
              <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs truncate">
                {isCompareMode ? t.site.compareTitle : t.site.title}
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 shrink-0">
                {copy.radiusBadge}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {isCompareMode && (
                <button
                  type="button"
                  onClick={handleExitCompare}
                  className="px-2 py-1 rounded-lg text-[10px] font-medium text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  {t.site.compareExit}
                </button>
              )}
              <button
                type="button"
                onClick={clearSiteAnalysis}
                aria-label={t.site.clear}
                title={t.site.clear}
                className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Compare Mode Sub-tabs */}
          {isCompareMode && (
            <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl border border-zinc-200/70 dark:border-zinc-700/70">
              {(
                [
                  { id: 'overview', label: t.site.compareTabOverview },
                  { id: 'A', label: t.site.compareTabA },
                  { id: 'B', label: t.site.compareTabB },
                ] as const
              ).map((tab) => {
                const active = compareTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCompareTab(tab.id)}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer truncate ${
                      active
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Main Content: Compare Overview / Slot A / Slot B / Single-Site */}
          {isCompareMode ? (
            compareTab === 'overview' ? (
              <SiteCompareTable
                siteA={siteA}
                siteB={siteB}
                addressA={addressA}
                addressB={addressB}
                activeCompareSlot={activeCompareSlot}
                onSelectSlot={handleSelectSlot}
                onFocusSite={handleFocusSite}
                onSwap={swapSites}
                onFitBoth={handleFitBoth}
                onRouteAtoB={handleRouteAtoB}
              />
            ) : compareTab === 'A' ? (
              renderSlotDetails('A', siteA ?? activeResult, addressA, false)
            ) : (
              renderSlotDetails('B', siteB, addressB, false)
            )
          ) : (
            renderSlotDetails('A', activeResult, addressA, true)
          )}

          {/* Scenario Presets & Interactive Weight Sliders (live-recomputes BOTH A & B) */}
          <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-500" />
                {copy.presetsTitle}
              </span>
              <button
                type="button"
                onClick={handleResetWeights}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                {copy.resetWeights}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {PRESET_OPTIONS.map((presetId) => (
                <button
                  key={presetId}
                  type="button"
                  aria-pressed={preset === presetId}
                  onClick={() => handlePresetClick(presetId)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer truncate ${
                    preset === presetId
                      ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                      : 'border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  {copy.presets[presetId]}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <span className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400 block">
                {copy.weightsTitle}
              </span>
              {WEIGHT_FIELDS.map(({ key, accentClass }) => (
                <label key={key} className="block space-y-0.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-600 dark:text-zinc-300">
                      {copy.weightLabels[key]}
                    </span>
                    <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                      {weights[key].toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={weights[key]}
                    onChange={(e) =>
                      handleWeightSlider(key, parseFloat(e.target.value))
                    }
                    className={`w-full h-1.5 bg-zinc-200 dark:bg-zinc-700 rounded-lg cursor-pointer ${accentClass}`}
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Analyze with AI Consultant CTA */}
          <button
            type="button"
            onClick={() => setAiModalOpen(true)}
            className="w-full py-2.5 px-3 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-xl font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>
              {isCompareMode && siteA && siteB
                ? t.site.compareAnalyzeAi
                : copy.analyzeWithAi}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
