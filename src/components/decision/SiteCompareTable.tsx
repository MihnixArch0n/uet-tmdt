'use client';

import React from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Crosshair,
  Loader2,
  MapPin,
  Maximize2,
  Route,
  Trophy,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { buildSiteComparisonSummary } from '@/lib/siteComparison';
import type {
  ConcentricSiteAnalysisResult,
  SiteAddressState,
  SiteComparisonMetricKey,
  SiteSlot,
} from '@/types/site-selection';

export interface SiteCompareTableProps {
  siteA: ConcentricSiteAnalysisResult | null;
  siteB: ConcentricSiteAnalysisResult | null;
  addressA: SiteAddressState;
  addressB: SiteAddressState;
  activeCompareSlot: SiteSlot;
  onSelectSlot: (slot: SiteSlot) => void;
  onFocusSite: (slot: SiteSlot) => void;
  onSwap: () => void;
  onFitBoth: () => void;
  onRouteAtoB: () => void;
}

const METRIC_LABELS = {
  vi: {
    suitabilityScore: 'Điểm tổng hợp',
    estimatedPopulation: 'Dân số tiếp cận',
    companyCount: 'Số doanh nghiệp',
    businessDensity: 'Mật độ DN',
    roadLengthKm: 'Chiều dài đường',
    logisticsHubCount: 'Điểm Logistics',
    competitorCount: 'Đối thủ bán lẻ (↓)',
  },
  en: {
    suitabilityScore: 'Suitability score',
    estimatedPopulation: 'Reachable pop.',
    companyCount: 'Companies',
    businessDensity: 'Biz density',
    roadLengthKm: 'Road length',
    logisticsHubCount: 'Logistics hubs',
    competitorCount: 'Competitors (↓)',
  },
} as const satisfies Record<'vi' | 'en', Record<SiteComparisonMetricKey, string>>;

function formatCoords(coords: [number, number]): string {
  return `${coords[1].toFixed(4)}, ${coords[0].toFixed(4)}`;
}

function getRegionFallback(
  site: ConcentricSiteAnalysisResult,
  locale: 'vi' | 'en',
): string {
  const region =
    locale === 'en'
      ? (site.resolvedRegionNameEn ?? site.resolvedRegionName ?? site.resolvedRegionCode)
      : (site.resolvedRegionName ?? site.resolvedRegionCode);
  const coords = formatCoords(site.center);
  return region ? `${region} · ${coords}` : coords;
}

function formatMetricValue(
  key: SiteComparisonMetricKey,
  value: number,
  numberLocale: string,
): string {
  switch (key) {
    case 'suitabilityScore':
      return `${Math.round(value)}/100`;
    case 'estimatedPopulation':
      return `~${Math.round(value).toLocaleString(numberLocale)}`;
    case 'companyCount':
    case 'logisticsHubCount':
    case 'competitorCount':
      return Math.round(value).toLocaleString(numberLocale);
    case 'businessDensity':
      return value.toFixed(1);
    case 'roadLengthKm':
      return `${value.toFixed(1)} km`;
  }
}

function formatMetricDelta(
  key: SiteComparisonMetricKey,
  delta: number,
  numberLocale: string,
): string {
  if (Math.abs(delta) < 1e-6) return '0';
  const sign = delta > 0 ? '+' : '−';
  const abs = Math.abs(delta);
  switch (key) {
    case 'suitabilityScore':
      return `${sign}${Math.round(abs)}`;
    case 'estimatedPopulation':
    case 'companyCount':
    case 'logisticsHubCount':
    case 'competitorCount':
      return `${sign}${Math.round(abs).toLocaleString(numberLocale)}`;
    case 'businessDensity':
      return `${sign}${abs.toFixed(1)}`;
    case 'roadLengthKm':
      return `${sign}${abs.toFixed(1)} km`;
  }
}

function SlotHeaderCard({
  slot,
  site,
  address,
  isActive,
  locale,
  onFocus,
  onRepick,
}: {
  slot: SiteSlot;
  site: ConcentricSiteAnalysisResult | null;
  address: SiteAddressState;
  isActive: boolean;
  locale: 'vi' | 'en';
  onFocus: () => void;
  onRepick: () => void;
}) {
  const { t } = useTranslation();
  const isA = slot === 'A';

  const badgeClass = isA
    ? 'bg-amber-500 text-white'
    : 'bg-violet-500 text-white';
  const cardBorderClass = isA
    ? isActive
      ? 'border-amber-400 dark:border-amber-500 ring-1 ring-amber-400/50 bg-amber-50/70 dark:bg-amber-950/30'
      : 'border-amber-200/80 dark:border-amber-800/50 bg-amber-50/40 dark:bg-amber-950/20'
    : isActive
      ? 'border-violet-400 dark:border-violet-500 ring-1 ring-violet-400/50 bg-violet-50/70 dark:bg-violet-950/30'
      : 'border-violet-200/80 dark:border-violet-800/50 bg-violet-50/40 dark:bg-violet-950/20';

  if (!site) {
    return (
      <button
        type="button"
        data-testid={`compare-waiting-${slot.toLowerCase()}`}
        onClick={onRepick}
        className={`w-full rounded-xl border-2 border-dashed p-3 text-left transition-colors cursor-pointer ${
          isA
            ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/30 dark:bg-amber-950/15 hover:bg-amber-50/60 dark:hover:bg-amber-950/30'
            : 'border-violet-300 dark:border-violet-700/80 bg-violet-50/30 dark:bg-violet-950/15 hover:bg-violet-50/60 dark:hover:bg-violet-950/30'
        }`}
      >
        <div className="flex items-center gap-2">
          <span
            className={`w-5 h-5 rounded-md text-[11px] font-black flex items-center justify-center shrink-0 ${badgeClass}`}
          >
            {slot}
          </span>
          <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
            {isA ? t.site.compareSlotA : t.site.compareSlotB}
          </span>
        </div>
        <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug flex items-start gap-1.5">
          <MapPin
            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
              isA ? 'text-amber-500' : 'text-violet-500'
            }`}
          />
          <span>{isA ? t.site.compareHintA : t.site.compareWaitingB}</span>
        </p>
      </button>
    );
  }

  return (
    <div
      data-testid={`compare-slot-card-${slot.toLowerCase()}`}
      className={`rounded-xl border p-2.5 space-y-2 transition-colors min-w-0 ${cardBorderClass}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-5 h-5 rounded-md text-[11px] font-black flex items-center justify-center shrink-0 ${badgeClass}`}
          >
            {slot}
          </span>
          <span className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-100 truncate">
            {isA ? t.site.compareSlotA : t.site.compareSlotB}
          </span>
        </div>
        <div className="flex flex-col items-end shrink-0">
          <span
            className={`text-sm font-black tabular-nums leading-none ${
              site.isExclusionTriggered
                ? 'text-rose-600 dark:text-rose-400'
                : isA
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-violet-600 dark:text-violet-400'
            }`}
          >
            {site.isExclusionTriggered ? '0' : Math.round(site.suitabilityScore)}/100
          </span>
          {site.isExclusionTriggered && (
            <span className="mt-0.5 inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full text-[9px] font-semibold bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70">
              <AlertTriangle className="w-2.5 h-2.5" />
              {t.site.compareExcludedBadge}
            </span>
          )}
        </div>
      </div>

      <div
        data-testid={`compare-address-${slot.toLowerCase()}`}
        className="text-[10px] text-zinc-600 dark:text-zinc-300 leading-snug min-h-[2rem] flex items-start gap-1"
      >
        {address.status === 'loading' ? (
          <>
            <Loader2 className="w-3 h-3 animate-spin shrink-0 mt-0.5 text-zinc-400" />
            <span className="text-zinc-500 dark:text-zinc-400">
              {t.site.reverseGeocodeLoading}
            </span>
          </>
        ) : (
          <>
            <MapPin
              className={`w-3 h-3 shrink-0 mt-0.5 ${
                isA ? 'text-amber-500' : 'text-violet-500'
              }`}
            />
            <span className="line-clamp-2 break-words">
              {address.status === 'resolved' && address.text
                ? address.text
                : getRegionFallback(site, locale)}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={onFocus}
          title={t.site.compareFocus}
          className="flex-1 h-7 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white/80 dark:bg-zinc-900/70 hover:bg-white dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-[10px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
        >
          <Crosshair className="w-3 h-3 shrink-0" />
          <span className="truncate">{t.site.compareFocus}</span>
        </button>
        <button
          type="button"
          onClick={onRepick}
          title={t.site.compareRepick}
          className="flex-1 h-7 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white/80 dark:bg-zinc-900/70 hover:bg-white dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-[10px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
        >
          <MapPin className="w-3 h-3 shrink-0" />
          <span className="truncate">{t.site.compareRepick}</span>
        </button>
      </div>
    </div>
  );
}

export function SiteCompareTable({
  siteA,
  siteB,
  addressA,
  addressB,
  activeCompareSlot,
  onSelectSlot,
  onFocusSite,
  onSwap,
  onFitBoth,
  onRouteAtoB,
}: SiteCompareTableProps) {
  const { t, language } = useTranslation();
  const locale = language === 'en' ? 'en' : 'vi';
  const numberLocale = locale === 'vi' ? 'vi-VN' : 'en-US';
  const metricLabels = METRIC_LABELS[locale];

  const summary =
    siteA && siteB ? buildSiteComparisonSummary(siteA, siteB) : null;

  const winnerBanner = (() => {
    if (!summary) return null;
    const deltaPts = Math.abs(Math.round(summary.scoreDelta));
    const unit = locale === 'vi' ? 'đ' : 'pts';
    if (summary.overallWinner === 'A') {
      return {
        label: t.site.compareWinnerA,
        badge: deltaPts > 0 ? `+${deltaPts} ${unit}` : null,
        containerClass:
          'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200',
        badgeClass:
          'bg-amber-500 text-white',
      };
    }
    if (summary.overallWinner === 'B') {
      return {
        label: t.site.compareWinnerB,
        badge: deltaPts > 0 ? `+${deltaPts} ${unit}` : null,
        containerClass:
          'bg-violet-50 dark:bg-violet-950/40 border-violet-200 dark:border-violet-800/60 text-violet-800 dark:text-violet-200',
        badgeClass:
          'bg-violet-500 text-white',
      };
    }
    return {
      label: t.site.compareWinnerTie,
      badge: null,
      containerClass:
        'bg-zinc-100 dark:bg-zinc-800/80 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200',
      badgeClass: '',
    };
  })();

  return (
    <div className="space-y-3">
      {/* Side-by-side Slot Cards */}
      <div className="grid grid-cols-2 gap-2">
        <SlotHeaderCard
          slot="A"
          site={siteA}
          address={addressA}
          isActive={activeCompareSlot === 'A'}
          locale={locale}
          onFocus={() => onFocusSite('A')}
          onRepick={() => onSelectSlot('A')}
        />
        <SlotHeaderCard
          slot="B"
          site={siteB}
          address={addressB}
          isActive={activeCompareSlot === 'B'}
          locale={locale}
          onFocus={() => onFocusSite('B')}
          onRepick={() => onSelectSlot('B')}
        />
      </div>

      {/* Winner Banner, 4-Column Comparison Table & Actions */}
      {summary && winnerBanner && (
        <>
          <div
            data-testid="compare-winner-banner"
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-semibold ${winnerBanner.containerClass}`}
          >
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <Trophy className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{winnerBanner.label}</span>
            </span>
            {winnerBanner.badge && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${winnerBanner.badgeClass}`}
              >
                {winnerBanner.badge}
              </span>
            )}
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto text-[11px]">
            <table className="w-full min-w-[20rem] border-collapse">
              <thead>
                <tr className="bg-zinc-100/90 dark:bg-zinc-800/90 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
                  <th className="py-1.5 px-2 text-left font-semibold">
                    {t.site.compareMetricLabel}
                  </th>
                  <th className="py-1.5 px-2 text-right font-semibold text-amber-700 dark:text-amber-300">
                    A
                  </th>
                  <th className="py-1.5 px-2 text-right font-semibold text-violet-700 dark:text-violet-300">
                    B
                  </th>
                  <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">
                    Δ (A−B)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {summary.metrics.map((row) => {
                  const aWins = row.winner === 'A';
                  const bWins = row.winner === 'B';
                  return (
                    <tr
                      key={row.key}
                      className="text-zinc-700 dark:text-zinc-300"
                    >
                      <td className="py-1.5 px-2 text-left font-medium text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                        {metricLabels[row.key]}
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right tabular-nums whitespace-nowrap ${
                          aWins
                            ? 'bg-amber-50/90 dark:bg-amber-950/40 font-bold text-amber-700 dark:text-amber-300'
                            : ''
                        }`}
                      >
                        {formatMetricValue(row.key, row.valueA, numberLocale)}
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right tabular-nums whitespace-nowrap ${
                          bWins
                            ? 'bg-violet-50/90 dark:bg-violet-950/40 font-bold text-violet-700 dark:text-violet-300'
                            : ''
                        }`}
                      >
                        {formatMetricValue(row.key, row.valueB, numberLocale)}
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right tabular-nums whitespace-nowrap font-mono text-[10px] ${
                          aWins
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : bWins
                              ? 'text-violet-600 dark:text-violet-400 font-semibold'
                              : 'text-zinc-400 dark:text-zinc-500'
                        }`}
                      >
                        {formatMetricDelta(row.key, row.delta, numberLocale)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              data-testid="route-a-to-b-btn"
              onClick={onRouteAtoB}
              className="h-8 px-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 shadow-xs transition-colors cursor-pointer"
            >
              <Route className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.routing.routeAtoB}</span>
            </button>
            <button
              type="button"
              data-testid="fit-both-sites-btn"
              onClick={onFitBoth}
              className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.site.compareFitBoth}</span>
            </button>
            <button
              type="button"
              data-testid="swap-sites-btn"
              onClick={onSwap}
              className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.site.compareSwap}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
