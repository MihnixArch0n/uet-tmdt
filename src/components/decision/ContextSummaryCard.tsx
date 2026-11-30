'use client';

import React from 'react';
import {
  Building2,
  MapPin,
  PackageCheck,
  ShoppingBag,
  Users,
  Info,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type {
  ConsultationRegionContext,
  DataProvenance,
} from '@/types/ai-consultant';
import type { AdminLevel } from '@/types/market';

interface ContextSummaryCardProps {
  regionContext: ConsultationRegionContext;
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
    case 'district':
    default:
      return t.aiDialog.tierDistrict;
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

export function ContextSummaryCard({ regionContext }: ContextSummaryCardProps) {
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

  const ebiValue = ecommerce.ebiScore !== null ? `${ecommerce.ebiScore}/100` : '';
  const incomeValue =
    ecommerce.avgMonthlyIncome !== null
      ? `${ecommerce.avgMonthlyIncome.toLocaleString('en-US')} VND`
      : '';
  const aovValue =
    ecommerce.avgOrderValue !== null
      ? `${ecommerce.avgOrderValue.toLocaleString('en-US')} VND`
      : '';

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
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="w-4 h-4 text-indigo-500 shrink-0" />
          <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
            {regionContext.name}
          </span>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/70 dark:border-indigo-800/60">
            {tierLabel}
          </span>
        </div>
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          {t.aiDialog.systemContextTitle}
        </span>
      </div>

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
    </section>
  );
}
