'use client';

import React from 'react';
import {
  AlertOctagon,
  Building2,
  Info,
  MapPin,
  PackageCheck,
  ShoppingBag,
  Target,
  Users,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type {
  ConsultationRegionContext,
  DataProvenance,
  SiteEvaluationContext,
} from '@/types/ai-consultant';
import type { AdminLevel } from '@/types/market';

interface ContextSummaryCardProps {
  regionContext: ConsultationRegionContext;
  siteEvaluation?: SiteEvaluationContext | null;
  onToggleSiteAttachment?: (nextAttached: boolean) => void;
  disableSiteToggle?: boolean;
}

function getTierLabel(
  level: AdminLevel,
  t: ReturnType<typeof useTranslation>['t']
): string {
  switch (level) {
    case 'country':
      return t.aiDialog.tierCountry;
    case 'province':
      return t.aiDialog.tierProvince;
    case 'ward':
      return t.aiDialog.tierWard;
  }
}

function getProvenanceBadge(
  provenance: DataProvenance,
  t: ReturnType<typeof useTranslation>['t']
): { label: string; className: string } {
  if (provenance === 'official') {
    return {
      label: t.aiDialog.provenanceOfficial,
      className:
        'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50',
    };
  }
  if (provenance === 'estimated') {
    return {
      label: t.aiDialog.provenanceEstimated,
      className:
        'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50',
    };
  }
  return {
    label: t.aiDialog.provenanceMissing,
    className:
      'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700',
  };
}

function MetricTile({
  icon,
  label,
  value,
  isMissing,
  missingText,
  provenanceBadge,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  isMissing: boolean;
  missingText: string;
  provenanceBadge?: { label: string; className: string };
}) {
  return (
    <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-800/40 p-2.5 space-y-1">
      <div className="flex items-center justify-between gap-1">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate">
          {icon}
          <span className="truncate">{label}</span>
        </span>
        {provenanceBadge && (
          <span
            className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${provenanceBadge.className}`}
          >
            {provenanceBadge.label}
          </span>
        )}
      </div>
      <div
        className={`text-xs font-bold ${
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
  onToggleSiteAttachment,
  disableSiteToggle = false,
}: ContextSummaryCardProps) {
  const { t, language } = useTranslation();
  const { demographics, ecommerce, poiSummary } = regionContext;

  const tierLabel = getTierLabel(regionContext.level, t);
  const demoProv = getProvenanceBadge(demographics.provenance, t);
  const ecomProv = getProvenanceBadge(ecommerce.provenance, t);
  const poiProv = getProvenanceBadge(poiSummary.provenance, t);

  const populationValue =
    demographics.population !== null
      ? `${demographics.population.toLocaleString('en-US')}${
          demographics.density !== null
            ? ` (${demographics.density.toLocaleString('en-US')} ${t.drawer.densityUnit})`
            : ''
        }`
      : '';

  const ebiValue =
    ecommerce.ebiScore !== null
      ? `${ecommerce.ebiScore}/100${
          typeof ecommerce.ebiRank === 'number' ? ` (#${ecommerce.ebiRank}/34)` : ''
        }`
      : '';
  const incomeValue =
    ecommerce.avgMonthlyIncome !== null
      ? `${ecommerce.avgMonthlyIncome.toLocaleString('en-US')} VND`
      : '';
  const aovValue =
    ecommerce.avgOrderValue !== null
      ? `${ecommerce.avgOrderValue.toLocaleString('en-US')} VND`
      : '';
  const isAovEstimated = Boolean(ecommerce.estimatedFields?.includes('avgOrderValue'));
  const aovProv =
    ecommerce.avgOrderValue === null
      ? undefined
      : isAovEstimated
      ? {
          label: t.aiDialog.provenanceEstimatedWeighted,
          className:
            'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50',
        }
      : undefined;

  const logisticsValue =
    poiSummary.logisticsCount !== null
      ? `${poiSummary.logisticsCount} ${language === 'vi' ? 'điểm' : 'hubs'}`
      : '';
  const retailValue =
    poiSummary.retailCount !== null
      ? `${poiSummary.retailCount} ${language === 'vi' ? 'điểm' : 'sites'}`
      : '';

  return (
    <section
      aria-label={t.aiDialog.systemContextTitle}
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
          {t.aiDialog.systemContextTitle}
        </span>
      </div>

      {regionContext.isWardParentReference && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {language === 'vi'
              ? `Phường/Xã không có thống kê GSO/EBI riêng. Các chỉ số Dân số, EBI, Thu nhập dưới đây tham chiếu từ Tỉnh/Thành chủ quản (${regionContext.parentProvinceName ?? regionContext.parentCode ?? ''}); diện tích & POI phản ánh trực tiếp địa bàn.`
              : `No ward-level GSO/EBI table exists. Population, EBI, and Income below reference the parent province (${regionContext.parentProvinceName ?? regionContext.parentCode ?? ''}), while area and POIs reflect this ward directly.`}
          </span>
        </div>
      )}

      {regionContext.isNationalFallback && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t.aiDialog.selectPrompt}</span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <MetricTile
          icon={<Users className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
          label={t.aiDialog.population}
          value={populationValue}
          isMissing={demographics.population === null}
          missingText={t.aiDialog.noData}
          provenanceBadge={demoProv}
        />
        <MetricTile
          icon={<ShoppingBag className="w-3.5 h-3.5 text-indigo-500 shrink-0" />}
          label={t.aiDialog.ebiScore}
          value={ebiValue}
          isMissing={ecommerce.ebiScore === null}
          missingText={t.aiDialog.noData}
          provenanceBadge={ecomProv}
        />
        <MetricTile
          icon={<ShoppingBag className="w-3.5 h-3.5 text-violet-500 shrink-0" />}
          label={t.aiDialog.avgIncome}
          value={incomeValue}
          isMissing={ecommerce.avgMonthlyIncome === null}
          missingText={t.aiDialog.noData}
        />
        <MetricTile
          icon={<ShoppingBag className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
          label={t.aiDialog.avgOrderValue}
          value={aovValue}
          isMissing={ecommerce.avgOrderValue === null}
          missingText={t.aiDialog.noData}
          provenanceBadge={aovProv}
        />
        <MetricTile
          icon={<PackageCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
          label={t.aiDialog.logisticsPois}
          value={logisticsValue}
          isMissing={!poiSummary.hasPoiCoverage || poiSummary.logisticsCount === null}
          missingText={t.aiDialog.noData}
          provenanceBadge={poiProv}
        />
        <MetricTile
          icon={<Building2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
          label={t.aiDialog.retailPois}
          value={retailValue}
          isMissing={!poiSummary.hasPoiCoverage || poiSummary.retailCount === null}
          missingText={t.aiDialog.noData}
        />
      </div>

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
            <div className="flex items-center gap-2 min-w-0">
              <Target className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                {t.aiDialog.siteSectionTitle}
              </span>
              {siteEvaluation.isExclusionTriggered && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60">
                  <AlertOctagon className="w-3 h-3" />
                  <span>{t.aiDialog.siteExclusionBadge}</span>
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
                  ? t.aiDialog.siteAttachToggle
                  : t.aiDialog.siteDetachToggle}
              </button>
            )}
          </div>

          {!siteEvaluation.isWithinSelectedRegion && (
            <div className="flex items-start gap-1.5 text-[11px] text-amber-800 dark:text-amber-300">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{t.aiDialog.siteOutOfRegionNote}</span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2.5 py-1.5">
              <span className="text-zinc-500 dark:text-zinc-400 block">
                {t.aiDialog.siteScoreLabel}
              </span>
              <span
                className={`font-bold ${
                  siteEvaluation.isExclusionTriggered
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {siteEvaluation.suitabilityScore}/100
              </span>
            </div>
            <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2.5 py-1.5">
              <span className="text-zinc-500 dark:text-zinc-400 block">
                {t.aiDialog.sitePopulationLabel}
              </span>
              <span className="font-bold text-zinc-900 dark:text-zinc-100">
                ~{siteEvaluation.estimatedPopulation.toLocaleString('en-US')}
              </span>
            </div>
            <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2.5 py-1.5">
              <span className="text-zinc-500 dark:text-zinc-400 block">
                {t.aiDialog.siteLogisticsLabel}
              </span>
              <span className="font-bold text-zinc-900 dark:text-zinc-100">
                {siteEvaluation.logisticsHubCount}
              </span>
            </div>
            <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-2.5 py-1.5">
              <span className="text-zinc-500 dark:text-zinc-400 block">
                {t.aiDialog.siteCompetitorsLabel}
              </span>
              <span className="font-bold text-zinc-900 dark:text-zinc-100">
                {siteEvaluation.competitorCount}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
