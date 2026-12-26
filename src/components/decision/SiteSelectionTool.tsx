'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  GitCompareArrows,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { computeCombinedSitesBbox } from '@/lib/siteComparison';
import {
  SITE_WEIGHT_PRESETS,
  type ConcentricSiteAnalysisResult,
  type NearestPoiMatch,
  type SiteAddressState,
  type SitePresetId,
  type SiteSlot,
  type SiteWeights,
} from '@/types/site-selection';
import { SiteCompareTable } from './SiteCompareTable';
import {
  SiteSlotDetailsCard,
  getSiteOriginLabel,
} from './SiteSlotDetailsCard';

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

export function SiteSelectionTool() {
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSiteSelectionActive = useMapStore((s) => s.setSiteSelectionActive);
  const siteAnalysisResult = useMapStore((s) => s.siteAnalysisResult);
  const setAiModalOpen = useMapStore((s) => s.setAiModalOpen);
  const activeNavbarPopover = useMapStore((s) => s.activeNavbarPopover);
  const setActiveNavbarPopover = useMapStore((s) => s.setActiveNavbarPopover);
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
  const recomputeAllSites = useSiteScoringStore((s) => s.recomputeAllSites);
  const startCompareMode = useSiteScoringStore((s) => s.startCompareMode);
  const exitCompareMode = useSiteScoringStore((s) => s.exitCompareMode);
  const setActiveCompareSlot = useSiteScoringStore((s) => s.setActiveCompareSlot);
  const swapSites = useSiteScoringStore((s) => s.swapSites);
  const clearSiteAnalysis = useSiteScoringStore((s) => s.clearSiteAnalysis);

  const [compareTab, setCompareTab] = useState<'overview' | 'A' | 'B'>('overview');
  const containerRef = useRef<HTMLDivElement>(null);

  const { t, language } = useTranslation();
  const locale = language === 'en' ? 'en' : 'vi';
  const copy = t.site.panel;

  const hasAnyResult = Boolean(siteAnalysisResult || isCompareMode);
  const isPopoverOpen = activeNavbarPopover === 'site' && hasAnyResult;
  const activeResult = siteAnalysisResult ? detailedResult : null;

  // Auto-open site popover when a site is newly evaluated or Compare mode is entered.
  // Keyed on coordinates so recomputes (sliders / locale changes) do not reopen a dismissed popover.
  const prevSiteAKeyRef = useRef<string | null>(
    siteA ? `${siteA.center[0]},${siteA.center[1]}` : null,
  );
  const prevSiteBKeyRef = useRef<string | null>(
    siteB ? `${siteB.center[0]},${siteB.center[1]}` : null,
  );
  const prevSummaryKeyRef = useRef<string | null>(
    siteAnalysisResult
      ? `${siteAnalysisResult.center[0]},${siteAnalysisResult.center[1]}`
      : null,
  );
  const prevCompareModeRef = useRef<boolean>(isCompareMode);

  useEffect(() => {
    const nextAKey = siteA ? `${siteA.center[0]},${siteA.center[1]}` : null;
    const nextBKey = siteB ? `${siteB.center[0]},${siteB.center[1]}` : null;
    const nextSummaryKey = siteAnalysisResult
      ? `${siteAnalysisResult.center[0]},${siteAnalysisResult.center[1]}`
      : null;

    const aChanged = nextAKey !== null && nextAKey !== prevSiteAKeyRef.current;
    const bChanged = nextBKey !== null && nextBKey !== prevSiteBKeyRef.current;
    const summaryChanged =
      nextSummaryKey !== null && nextSummaryKey !== prevSummaryKeyRef.current;
    const enteredCompare = isCompareMode && !prevCompareModeRef.current;

    prevSiteAKeyRef.current = nextAKey;
    prevSiteBKeyRef.current = nextBKey;
    prevSummaryKeyRef.current = nextSummaryKey;
    prevCompareModeRef.current = isCompareMode;

    if (aChanged || bChanged || summaryChanged || enteredCompare) {
      setActiveNavbarPopover('site');
    }
  }, [siteA, siteB, siteAnalysisResult, isCompareMode, setActiveNavbarPopover]);

  // Re-localize recommendations immediately on VI <-> EN switch when any site exists
  const prevLocaleRef = useRef<'vi' | 'en'>(locale);
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    const { siteA: currentA, siteB: currentB, weights: currentWeights } =
      useSiteScoringStore.getState();
    if (currentA || currentB) {
      recomputeAllSites(currentWeights, locale);
    }
  }, [locale, recomputeAllSites]);

  // Dismiss popover on Escape (keeping siteA/siteB) or outside click when not actively picking on map
  useEffect(() => {
    if (!isPopoverOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (useMapStore.getState().isAiModalOpen) return;
      setActiveNavbarPopover('none');
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (useMapStore.getState().isSiteSelectionActive) return;
      const target = e.target as Element | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (target.closest?.('.we-routing-wrapper')) return;
      setActiveNavbarPopover('none');
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isPopoverOpen, setActiveNavbarPopover]);

  const handlePresetClick = (presetId: Exclude<SitePresetId, 'custom'>) => {
    recomputeAllSites(SITE_WEIGHT_PRESETS[presetId], locale, presetId);
  };

  const handleWeightSlider = (key: keyof SiteWeights, rawVal: number) => {
    if (!Number.isFinite(rawVal)) return;
    const nextValue = Math.min(1, Math.max(0, Number(rawVal.toFixed(2))));
    const nextWeights: SiteWeights = { ...weights, [key]: nextValue };
    recomputeAllSites(nextWeights, locale, 'custom');
  };

  const handleResetWeights = () => {
    recomputeAllSites(SITE_WEIGHT_PRESETS.default, locale, 'default');
  };

  const handleStartCompare = () => {
    startCompareMode();
    setCompareTab('overview');
    setActiveNavbarPopover('site');
    setSiteSelectionActive(true);
  };

  const handleClearSiteAnalysis = () => {
    clearSiteAnalysis();
    if (activeNavbarPopover === 'site') {
      setActiveNavbarPopover('none');
    }
  };

  const handleToggleButtonClick = () => {
    if (!isPopoverOpen && hasAnyResult) {
      setActiveNavbarPopover('site');
      return;
    }
    setSiteSelectionActive(!isSiteSelectionActive);
  };

  const handleOpenAiConsultant = () => {
    setAiModalOpen(true);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setActiveNavbarPopover('none');
    }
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

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-pressed={isSiteSelectionActive}
        aria-label={t.site.title}
        title={t.site.activeHint}
        onClick={handleToggleButtonClick}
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

      {isPopoverOpen && (
        <div
          data-testid={isCompareMode ? 'site-compare-panel' : undefined}
          className={`fixed left-3 right-3 top-[4.5rem] lg:absolute lg:left-auto lg:right-0 lg:top-full lg:mt-2 w-auto max-w-[calc(100vw-1.5rem)] ${
            isCompareMode
              ? 'md:left-auto md:right-3 md:w-[34rem] lg:right-0'
              : 'md:left-auto md:right-3 md:w-[27rem] lg:right-0'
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
                  data-testid="exit-compare-btn"
                  onClick={handleExitCompare}
                  className="px-2 py-1 rounded-lg text-[10px] font-medium text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  {t.site.compareExit}
                </button>
              )}
              <button
                type="button"
                onClick={handleClearSiteAnalysis}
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
              <SiteSlotDetailsCard
                slot="A"
                result={siteA ?? activeResult}
                fallbackSummary={siteAnalysisResult}
                address={addressA}
                showCompareStart={false}
                onSelectSlot={handleSelectSlot}
                onStartCompare={handleStartCompare}
                onRouteToMatch={handleRouteToMatch}
              />
            ) : (
              <SiteSlotDetailsCard
                slot="B"
                result={siteB}
                address={addressB}
                showCompareStart={false}
                onSelectSlot={handleSelectSlot}
                onStartCompare={handleStartCompare}
                onRouteToMatch={handleRouteToMatch}
              />
            )
          ) : (
            <SiteSlotDetailsCard
              slot="A"
              result={activeResult}
              fallbackSummary={siteAnalysisResult}
              address={addressA}
              showCompareStart={true}
              onSelectSlot={handleSelectSlot}
              onStartCompare={handleStartCompare}
              onRouteToMatch={handleRouteToMatch}
            />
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
            onClick={handleOpenAiConsultant}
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
