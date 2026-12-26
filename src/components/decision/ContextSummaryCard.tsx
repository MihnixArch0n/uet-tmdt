'use client';

import React from 'react';
import {
  AlertOctagon,
  Briefcase,
  Info,
  MapPin,
  PackageCheck,
  Route,
  Target,
  Users,
  Wallet,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { AI_DIALOG_COPY } from '@/lib/ai/copy';
import type {
  ConsultationRegionContext,
  SiteComparisonPayload,
  SiteEvaluationContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';

interface ContextSummaryCardProps {
  regionContext: ConsultationRegionContext;
  siteEvaluation?: SiteEvaluationContext | null;
  comparisonSites?: SiteComparisonPayload | null;
  onToggleSiteAttachment?: (nextAttached: boolean) => void;
  disableSiteToggle?: boolean;
}

function CompareSiteSummaryBox({
  label,
  site,
  accentClass,
  exclusionBadge,
  addressLabel,
  numberLocale,
  kpiLabels,
}: {
  label: string;
  site: SiteEvaluationPayload;
  accentClass: string;
  exclusionBadge: string;
  addressLabel: string;
  numberLocale: string;
  kpiLabels: {
    pop: string;
    companies: string;
    road: string;
    logistics: string;
    competitors: string;
  };
}) {
  return (
    <div className="rounded-lg bg-white/85 dark:bg-zinc-900/75 border border-zinc-200/80 dark:border-zinc-800 p-2.5 space-y-1.5 min-w-0">
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <span className={`inline-flex items-center gap-1 text-[10px] font-bold ${accentClass}`}>
          {label}
        </span>
        <div className="flex items-center gap-1">
          {site.isExclusionTriggered && (
            <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60">
              <AlertOctagon className="w-2.5 h-2.5" />
              <span>{exclusionBadge}</span>
            </span>
          )}
          <span
            className={`text-[11px] font-bold tabular-nums ${
              site.isExclusionTriggered
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {site.suitabilityScore}/100
          </span>
        </div>
      </div>
      {site.resolvedAddress && (
        <div className="text-[10px] text-zinc-700 dark:text-zinc-300 truncate" title={site.resolvedAddress}>
          <span className="text-zinc-500 dark:text-zinc-400">{addressLabel}: </span>
          {site.resolvedAddress}
        </div>
      )}
      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
        {site.resolvedRegionName ??
          `${site.center[1].toFixed(4)}, ${site.center[0].toFixed(4)}`}
      </div>
      <div className="grid grid-cols-3 gap-x-2 gap-y-1 pt-1.5 border-t border-zinc-200/70 dark:border-zinc-800/80 text-[10px]">
        <div className="min-w-0">
          <span className="text-[9px] text-zinc-500 dark:text-zinc-400 block truncate">
            {kpiLabels.pop}
          </span>
          <span className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
            ~{site.estimatedPopulation.toLocaleString(numberLocale)}
          </span>
        </div>
        <div className="min-w-0">
          <span className="text-[9px] text-zinc-500 dark:text-zinc-400 block truncate">
            {kpiLabels.companies}
          </span>
          <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
            {site.companyCount.toLocaleString(numberLocale)}
          </span>
        </div>
        <div className="min-w-0">
          <span className="text-[9px] text-zinc-500 dark:text-zinc-400 block truncate">
            {kpiLabels.road}
          </span>
          <span className="font-bold text-sky-600 dark:text-sky-400 tabular-nums">
            {site.roadLengthKm.toFixed(1)} km
          </span>
        </div>
        <div className="min-w-0">
          <span className="text-[9px] text-zinc-500 dark:text-zinc-400 block truncate">
            {kpiLabels.logistics}
          </span>
          <span className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
            {site.logisticsHubCount.toLocaleString(numberLocale)}
          </span>
        </div>
        <div className="min-w-0">
          <span className="text-[9px] text-zinc-500 dark:text-zinc-400 block truncate">
            {kpiLabels.competitors}
          </span>
          <span className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
            {site.competitorCount.toLocaleString(numberLocale)}
          </span>
        </div>
      </div>
    </div>
  );
}

function MetricTile({
  icon,
  label,
  value,
  isMissing,
  missingText,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  isMissing: boolean;
  missingText: string;
}) {
  return (
    <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-800/40 p-2.5 space-y-1">
      <div className="flex items-center justify-between gap-1">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate">
          {icon}
          <span className="truncate">{label}</span>
        </span>
      </div>
      <div
        className={`text-xs font-bold tabular-nums ${
          isMissing
            ? 'text-zinc-500 dark:text-zinc-400 italic'
            : 'text-zinc-900 dark:text-zinc-100'
        }`}
      >
        {isMissing ? missingText : value}
      </div>
    </div>
  );
}

export function ContextSummaryCard({
  regionContext,
  siteEvaluation = null,
  comparisonSites = null,
  onToggleSiteAttachment,
  disableSiteToggle = false,
}: ContextSummaryCardProps) {
  const { language } = useTranslation();
  const copy = AI_DIALOG_COPY[language];
  const numberLocale = language === 'vi' ? 'vi-VN' : 'en-US';
  const currency = language === 'vi' ? 'VNĐ' : 'VND';
  const { demographics, companySummary, poiSummary, roadSummary } = regionContext;

  const tierLabel =
    regionContext.level === 'province' ? copy.tierProvince : copy.tierWard;

  const populationValue =
    demographics.population !== null
      ? `${demographics.population.toLocaleString(numberLocale)}${
          demographics.density !== null
            ? ` (${demographics.density.toLocaleString(numberLocale)} ${copy.densityUnit})`
            : ''
        }`
      : '';

  const incomeValue =
    demographics.avgMonthlyIncome !== null
      ? `${demographics.avgMonthlyIncome.toLocaleString(numberLocale)} ${currency}`
      : '';

  const roadValue = `${roadSummary.totalLengthKm.toFixed(1)} km (${roadSummary.totalSegments.toLocaleString(numberLocale)})`;
  const poiValue = `${poiSummary.totalPois.toLocaleString(numberLocale)} (${poiSummary.logisticsCount.toLocaleString(numberLocale)} / ${poiSummary.retailCount.toLocaleString(numberLocale)})`;
  const companyValue = `${companySummary.totalCompanies.toLocaleString(numberLocale)}`;
  const logRetValue = `${poiSummary.logisticsCount.toLocaleString(numberLocale)} / ${poiSummary.retailCount.toLocaleString(numberLocale)}`;
  const compareKpiLabels = {
    pop: copy.sitePopulationLabel,
    companies: copy.siteCompaniesLabel,
    road: copy.siteRoadLabel,
    logistics: copy.siteLogisticsLabel,
    competitors: copy.siteCompetitorsLabel,
  };

  return (
    <section
      aria-label={copy.systemContextTitle}
      className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-3.5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <MapPin className="w-4 h-4 text-indigo-500 shrink-0" />
          <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
            {regionContext.name}
          </span>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/70 dark:border-indigo-800/60">
            {regionContext.unitType ?? tierLabel}
          </span>
          {typeof regionContext.areaKm2 === 'number' &&
            Number.isFinite(regionContext.areaKm2) && (
              <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                {regionContext.areaKm2.toFixed(regionContext.areaKm2 < 100 ? 2 : 0)} km²
              </span>
            )}
        </div>
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          {copy.systemContextTitle}
        </span>
      </div>

      {regionContext.level === 'province' && (
        <div className="flex items-start gap-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/40 px-3 py-2 text-xs text-indigo-800 dark:text-indigo-300">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{copy.provinceDefaultNote}</span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <MetricTile
          icon={<Users className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
          label={copy.population}
          value={populationValue}
          isMissing={demographics.population === null}
          missingText={copy.noData}
        />
        <MetricTile
          icon={<Wallet className="w-3.5 h-3.5 text-violet-500 shrink-0" />}
          label={copy.avgIncome}
          value={incomeValue}
          isMissing={demographics.avgMonthlyIncome === null}
          missingText={copy.noData}
        />
        <MetricTile
          icon={<Route className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
          label={copy.roads}
          value={roadValue}
          isMissing={roadSummary.provenance === 'missing'}
          missingText={copy.noData}
        />
        <MetricTile
          icon={<PackageCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
          label={copy.pois}
          value={poiValue}
          isMissing={!poiSummary.hasPoiCoverage}
          missingText={copy.noData}
        />
        <MetricTile
          icon={<Briefcase className="w-3.5 h-3.5 text-indigo-500 shrink-0" />}
          label={copy.companies}
          value={companyValue}
          isMissing={companySummary.provenance === 'missing'}
          missingText={copy.noData}
        />
        <MetricTile
          icon={<MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
          label={copy.logisticsAndRetail}
          value={logRetValue}
          isMissing={!poiSummary.hasPoiCoverage}
          missingText={copy.noData}
        />
      </div>

      <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
        {copy.mockDataNote}
      </p>

      {/* 3-Concentric-Ring Site Evaluation Sub-Card */}
      {siteEvaluation && (
        <div
          className={`rounded-xl border p-3 space-y-2 transition-colors ${
            siteEvaluation.attached
              ? 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30'
              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <Target className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                {comparisonSites ? copy.compareSectionTitle : copy.siteSectionTitle}
              </span>
              {comparisonSites && (
                <span className="inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60">
                  {copy.compareBadge}
                </span>
              )}
              {!comparisonSites && siteEvaluation.isExclusionTriggered && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60">
                  <AlertOctagon className="w-3 h-3" />
                  <span>{copy.siteExclusionBadge}</span>
                </span>
              )}
            </div>

            {onToggleSiteAttachment && (
              <button
                type="button"
                disabled={disableSiteToggle}
                onClick={() => onToggleSiteAttachment(!siteEvaluation.attached)}
                aria-pressed={siteEvaluation.attached}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                  siteEvaluation.attached
                    ? 'bg-amber-500 text-white border-amber-600 hover:bg-amber-600'
                    : 'bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                }`}
              >
                {siteEvaluation.attached
                  ? copy.siteAttachToggle
                  : copy.siteDetachToggle}
              </button>
            )}
          </div>

          {!siteEvaluation.isWithinSelectedRegion && (
            <div className="flex items-start gap-1.5 text-[11px] text-amber-800 dark:text-amber-300">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{copy.siteOutOfRegionNote}</span>
            </div>
          )}

          {comparisonSites ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <CompareSiteSummaryBox
                label={copy.compareSiteALabel}
                site={comparisonSites.siteA}
                accentClass="text-indigo-600 dark:text-indigo-400"
                exclusionBadge={copy.siteExclusionBadge}
                addressLabel={copy.siteAddressLabel}
                numberLocale={numberLocale}
                kpiLabels={compareKpiLabels}
              />
              <CompareSiteSummaryBox
                label={copy.compareSiteBLabel}
                site={comparisonSites.siteB}
                accentClass="text-emerald-600 dark:text-emerald-400"
                exclusionBadge={copy.siteExclusionBadge}
                addressLabel={copy.siteAddressLabel}
                numberLocale={numberLocale}
                kpiLabels={compareKpiLabels}
              />
            </div>
          ) : (
            <>
              {siteEvaluation.resolvedAddress && (
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-700 dark:text-zinc-300 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="font-semibold shrink-0">{copy.siteAddressLabel}:</span>
                  <span className="truncate" title={siteEvaluation.resolvedAddress}>
                    {siteEvaluation.resolvedAddress}
                  </span>
                  {siteEvaluation.resolvedRegionName && (
                    <span className="text-zinc-500 dark:text-zinc-400 shrink-0">
                      ({siteEvaluation.resolvedRegionName})
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px]">
                <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2 py-1.5">
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
                    {copy.siteScoreLabel}
                  </span>
                  <span
                    className={`font-bold tabular-nums ${
                      siteEvaluation.isExclusionTriggered
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {siteEvaluation.suitabilityScore}/100
                  </span>
                </div>
                <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2 py-1.5">
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
                    {copy.sitePopulationLabel}
                  </span>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    ~{siteEvaluation.estimatedPopulation.toLocaleString(numberLocale)}
                  </span>
                </div>
                <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2 py-1.5">
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
                    {copy.siteCompaniesLabel}
                  </span>
                  <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {siteEvaluation.companyCount.toLocaleString(numberLocale)}
                  </span>
                </div>
                <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2 py-1.5">
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
                    {copy.siteRoadLabel}
                  </span>
                  <span className="font-bold text-sky-600 dark:text-sky-400 tabular-nums">
                    {siteEvaluation.roadLengthKm.toFixed(1)} km
                  </span>
                </div>
                <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2 py-1.5">
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
                    {copy.siteLogisticsLabel}
                  </span>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {siteEvaluation.logisticsHubCount.toLocaleString(numberLocale)}
                  </span>
                </div>
                <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2 py-1.5">
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
                    {copy.siteCompetitorsLabel}
                  </span>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {siteEvaluation.competitorCount.toLocaleString(numberLocale)}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
