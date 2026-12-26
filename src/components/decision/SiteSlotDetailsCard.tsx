'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompareArrows,
  Loader2,
  MapPin,
  Store,
  Truck,
} from 'lucide-react';
import type { SiteAnalysisSummary } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  MIN_POPULATION_THRESHOLD,
  type ConcentricSiteAnalysisResult,
  type NearestPoiMatch,
  type SiteAddressState,
  type SiteSlot,
} from '@/types/site-selection';

export function formatCoords(coords: [number, number]): string {
  return `${coords[1].toFixed(4)}, ${coords[0].toFixed(4)}`;
}

export function getRegionLabel(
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

export function getSiteOriginLabel(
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

export interface SiteSlotDetailsCardProps {
  slot: SiteSlot;
  result: ConcentricSiteAnalysisResult | null;
  fallbackSummary?: SiteAnalysisSummary | null;
  address: SiteAddressState;
  showCompareStart: boolean;
  onSelectSlot: (slot: SiteSlot) => void;
  onStartCompare: () => void;
  onRouteToMatch: (
    originResult: ConcentricSiteAnalysisResult,
    originAddress: SiteAddressState,
    slot: SiteSlot,
    match: NearestPoiMatch,
  ) => void;
}

export function SiteSlotDetailsCard({
  slot,
  result,
  fallbackSummary = null,
  address,
  showCompareStart,
  onSelectSlot,
  onStartCompare,
  onRouteToMatch,
}: SiteSlotDetailsCardProps) {
  const { t, language } = useTranslation();
  const locale = language === 'en' ? 'en' : 'vi';
  const copy = t.site.panel;
  const numberLocale = locale === 'vi' ? 'vi-VN' : 'en-US';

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
        onClick={() => onSelectSlot(slot)}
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
              onClick={onStartCompare}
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
                onRouteToMatch(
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
                onRouteToMatch(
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
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto text-[10px]">
            <div className="min-w-[21rem]">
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
}
