'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { recomputeConcentricSiteScore } from '@/lib/spatial';
import {
  MIN_POPULATION_THRESHOLD,
  SITE_WEIGHT_PRESETS,
  type SitePresetId,
  type SiteWeights,
} from '@/types/site-selection';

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

export function SiteSelectionTool() {
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSiteSelectionActive = useMapStore((s) => s.setSiteSelectionActive);
  const siteAnalysisResult = useMapStore((s) => s.siteAnalysisResult);
  const setAiModalOpen = useMapStore((s) => s.setAiModalOpen);

  const weights = useSiteScoringStore((s) => s.weights);
  const preset = useSiteScoringStore((s) => s.preset);
  const detailedResult = useSiteScoringStore((s) => s.detailedResult);
  const setWeights = useSiteScoringStore((s) => s.setWeights);
  const applyPreset = useSiteScoringStore((s) => s.applyPreset);
  const resetWeights = useSiteScoringStore((s) => s.resetWeights);
  const setDetailedResult = useSiteScoringStore((s) => s.setDetailedResult);
  const clearSiteAnalysis = useSiteScoringStore((s) => s.clearSiteAnalysis);

  const { t, language } = useTranslation();
  const locale = language === 'en' ? 'en' : 'vi';
  const copy = SITE_PANEL_COPY[locale];
  const numberLocale = locale === 'vi' ? 'vi-VN' : 'en-US';

  const activeResult = siteAnalysisResult ? detailedResult : null;
  const isExcluded = Boolean(
    siteAnalysisResult &&
      (activeResult
        ? activeResult.isExclusionTriggered
        : siteAnalysisResult.reachablePopulation3km < MIN_POPULATION_THRESHOLD),
  );

  const handlePresetClick = (presetId: Exclude<SitePresetId, 'custom'>) => {
    applyPreset(presetId);
    if (activeResult) {
      setDetailedResult(
        recomputeConcentricSiteScore(
          activeResult,
          SITE_WEIGHT_PRESETS[presetId],
          locale,
        ),
      );
    }
  };

  const handleWeightSlider = (key: keyof SiteWeights, rawVal: number) => {
    if (!Number.isFinite(rawVal)) return;
    const nextValue = Math.min(1, Math.max(0, Number(rawVal.toFixed(2))));
    const nextWeights: SiteWeights = { ...weights, [key]: nextValue };
    setWeights({ [key]: nextValue });
    if (activeResult) {
      setDetailedResult(
        recomputeConcentricSiteScore(activeResult, nextWeights, locale),
      );
    }
  };

  const handleResetWeights = () => {
    resetWeights();
    if (activeResult) {
      setDetailedResult(
        recomputeConcentricSiteScore(
          activeResult,
          SITE_WEIGHT_PRESETS.default,
          locale,
        ),
      );
    }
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

      {siteAnalysisResult && (
        <div className="absolute top-full right-0 mt-2 w-[calc(100vw-2rem)] sm:w-[27rem] max-h-[calc(100vh-5.5rem)] overflow-y-auto bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 p-4 z-50 text-sm space-y-3 transition-colors">
          {/* Header */}
          <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-1.5 min-w-0">
              <Target className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs truncate">
                {t.site.title}
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 shrink-0">
                {copy.radiusBadge}
              </span>
            </div>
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

          {/* Composite Score Banner */}
          {isExcluded ? (
            <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl p-3 space-y-1.5">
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
            </div>
          ) : (
            <div className="flex items-center justify-between bg-amber-50 dark:bg-amber-950/40 p-3 rounded-xl border border-amber-200/70 dark:border-amber-800/50">
              <div className="min-w-0">
                <span className="text-xs text-amber-900 dark:text-amber-200 font-semibold block">
                  {t.site.scoreLabel}
                </span>
                {activeResult && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-800/80 dark:text-amber-300/80 truncate">
                    <MapPin className="w-3 h-3 shrink-0" />
                    {language === 'en'
                      ? (activeResult.resolvedRegionNameEn ??
                        activeResult.resolvedRegionName ??
                        activeResult.resolvedRegionCode ??
                        copy.provinceFallback)
                      : (activeResult.resolvedRegionName ??
                        activeResult.resolvedRegionCode ??
                        copy.provinceFallback)}
                  </span>
                )}
              </div>
              <span className="text-xl font-black text-amber-600 dark:text-amber-400 shrink-0">
                {siteAnalysisResult.totalScore}/100
              </span>
            </div>
          )}

          {/* 3km Summary Stats (all 6 layers) */}
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-xl border border-zinc-100 dark:border-zinc-800">
              <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
                {t.site.population3km}
              </span>
              <p className="font-bold text-zinc-900 dark:text-zinc-100 mt-0.5 tabular-nums">
                ~{siteAnalysisResult.reachablePopulation3km.toLocaleString(numberLocale)}
              </p>
            </div>
            <div className="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-xl border border-zinc-100 dark:border-zinc-800">
              <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
                {t.site.companies}
              </span>
              <p className="font-bold text-indigo-600 dark:text-indigo-400 mt-0.5 tabular-nums">
                {siteAnalysisResult.companyCount}
                <span className="text-[9px] font-normal text-zinc-400 ml-1">
                  ({siteAnalysisResult.businessDensity.toFixed(1)} {copy.densityUnit})
                </span>
              </p>
            </div>
            <div className="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-xl border border-zinc-100 dark:border-zinc-800">
              <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block truncate">
                {t.site.roadLength}
              </span>
              <p className="font-bold text-sky-600 dark:text-sky-400 mt-0.5 tabular-nums">
                {siteAnalysisResult.roadLengthKm.toFixed(1)} {copy.roadUnit}
                {activeResult && (
                  <span className="text-[9px] font-normal text-zinc-400 ml-1">
                    ({activeResult.roadSegmentsCount} {copy.segmentsLabel})
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* 3-Concentric-Ring Breakdown Table */}
          {activeResult && (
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
                {activeResult.rings.map((ring) => (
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
          {activeResult && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 block">
                {copy.normalizedTitle}
              </span>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                {(
                  [
                    {
                      label: copy.factors.population,
                      value: activeResult.normalized.dNorm,
                      barClass: 'bg-emerald-500',
                    },
                    {
                      label: copy.factors.businessDensity,
                      value: activeResult.normalized.bNorm,
                      barClass: 'bg-indigo-500',
                    },
                    {
                      label: copy.factors.logistics,
                      value: activeResult.normalized.lNorm,
                      barClass: 'bg-amber-500',
                    },
                    {
                      label: copy.factors.competition,
                      value: activeResult.normalized.cNorm,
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
                        style={{ width: `${Math.min(100, Math.max(0, item.value))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Scenario Presets & Interactive Weight Sliders */}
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

          {/* Quantitative Findings */}
          {activeResult && activeResult.recommendations.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-zinc-200 dark:border-zinc-800">
              <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 block">
                {copy.findingsTitle}
              </span>
              {activeResult.recommendations.map((rec, idx) => (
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

          {/* Analyze with AI Consultant CTA */}
          <button
            type="button"
            onClick={() => setAiModalOpen(true)}
            className="w-full py-2.5 px-3 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-xl font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>{copy.analyzeWithAi}</span>
          </button>
        </div>
      )}
    </div>
  );
}
