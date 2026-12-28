import { create } from 'zustand';
import { recomputeConcentricSiteScore } from '@/lib/spatial';
import { useMapStore, type SiteAnalysisSummary } from '@/store/useMapStore';
import {
  DEFAULT_SITE_WEIGHTS,
  SITE_WEIGHT_PRESETS,
  type ConcentricSiteAnalysisResult,
  type ReverseGeocodeStatus,
  type SiteAddressState,
  type SitePresetId,
  type SiteSlot,
  type SiteWeights,
} from '@/types/site-selection';

const IDLE_ADDRESS: SiteAddressState = { status: 'idle', text: null };

interface SiteScoringStore {
  weights: SiteWeights;
  preset: SitePresetId;
  detailedResult: ConcentricSiteAnalysisResult | null;
  siteA: ConcentricSiteAnalysisResult | null;
  siteB: ConcentricSiteAnalysisResult | null;
  addressA: SiteAddressState;
  addressB: SiteAddressState;
  isCompareMode: boolean;
  activeCompareSlot: SiteSlot;
  setWeights: (partial: Partial<SiteWeights>) => void;
  applyPreset: (preset: Exclude<SitePresetId, 'custom'>) => void;
  setPreset: (preset: Exclude<SitePresetId, 'custom'>) => void;
  resetWeights: () => void;
  setDetailedResult: (result: ConcentricSiteAnalysisResult | null) => void;
  setSiteForSlot: (
    slot: SiteSlot,
    result: ConcentricSiteAnalysisResult | null,
  ) => void;
  setSlotAddress: (
    slot: SiteSlot,
    status: ReverseGeocodeStatus,
    text: string | null,
    expectedCenter?: [number, number],
  ) => void;
  startCompareMode: () => void;
  exitCompareMode: () => void;
  setActiveCompareSlot: (slot: SiteSlot) => void;
  swapSites: () => void;
  recomputeAllSites: (
    weights: Partial<SiteWeights>,
    locale?: 'vi' | 'en',
    preset?: SitePresetId,
  ) => void;
  clearSiteAnalysis: () => void;
}

function clampSiteWeights(
  current: SiteWeights,
  partial: Partial<SiteWeights>,
): SiteWeights {
  const next: SiteWeights = { ...current };
  const keys: Array<keyof SiteWeights> = [
    'population',
    'businessDensity',
    'logistics',
    'competition',
  ];
  for (const key of keys) {
    const val = partial[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      next[key] = Math.min(1, Math.max(0, val));
    }
  }
  return next;
}

function isSameCenter(
  prev: ConcentricSiteAnalysisResult | null,
  next: ConcentricSiteAnalysisResult | null,
): boolean {
  if (!prev || !next) return false;
  return prev.center[0] === next.center[0] && prev.center[1] === next.center[1];
}

function toSiteAnalysisSummary(
  result: ConcentricSiteAnalysisResult,
): SiteAnalysisSummary {
  return {
    center: result.center,
    radiusKm: result.radiusKm,
    totalScore: result.suitabilityScore,
    reachablePopulation3km: result.estimatedPopulation,
    businessDensity: result.businessDensity,
    roadLengthKm: result.roadLengthKm,
    poiCount: result.logisticsHubCount + result.competitorCount,
    companyCount: result.companyCount,
    competitionCount: result.competitorCount,
    ...(result.isExclusionTriggered
      ? { excludedReason: 'population_below_5000' }
      : {}),
  };
}

export const useSiteScoringStore = create<SiteScoringStore>((set, get) => ({
  weights: { ...DEFAULT_SITE_WEIGHTS },
  preset: 'default',
  detailedResult: null,
  siteA: null,
  siteB: null,
  addressA: { ...IDLE_ADDRESS },
  addressB: { ...IDLE_ADDRESS },
  isCompareMode: false,
  activeCompareSlot: 'A',

  setWeights: (partial) =>
    set((state) => ({
      weights: clampSiteWeights(state.weights, partial),
      preset: 'custom',
    })),

  applyPreset: (preset) =>
    set({
      preset,
      weights: { ...SITE_WEIGHT_PRESETS[preset] },
    }),

  setPreset: (preset) =>
    set({
      preset,
      weights: { ...SITE_WEIGHT_PRESETS[preset] },
    }),

  resetWeights: () =>
    set({
      preset: 'default',
      weights: { ...DEFAULT_SITE_WEIGHTS },
    }),

  setDetailedResult: (result) => {
    useMapStore
      .getState()
      .setSiteAnalysisResult(result ? toSiteAnalysisSummary(result) : null);
    set((state) => ({
      detailedResult: result,
      siteA: result,
      addressA: isSameCenter(state.siteA, result)
        ? state.addressA
        : { ...IDLE_ADDRESS },
    }));
  },

  setSiteForSlot: (slot, result) => {
    if (slot === 'A') {
      useMapStore
        .getState()
        .setSiteAnalysisResult(result ? toSiteAnalysisSummary(result) : null);
      set((state) => ({
        siteA: result,
        detailedResult: result,
        addressA: isSameCenter(state.siteA, result)
          ? state.addressA
          : { ...IDLE_ADDRESS },
      }));
      return;
    }

    set((state) => ({
      siteB: result,
      addressB: isSameCenter(state.siteB, result)
        ? state.addressB
        : { ...IDLE_ADDRESS },
    }));
  },

  setSlotAddress: (slot, status, text, expectedCenter) =>
    set((state) => {
      let targetSlot: SiteSlot = slot;
      if (expectedCenter) {
        const matchesCenter = (site: ConcentricSiteAnalysisResult | null) =>
          Boolean(
            site &&
              site.center[0] === expectedCenter[0] &&
              site.center[1] === expectedCenter[1],
          );
        const primarySite = slot === 'A' ? state.siteA : state.siteB;
        if (!matchesCenter(primarySite)) {
          const otherSlot: SiteSlot = slot === 'A' ? 'B' : 'A';
          const otherSite = otherSlot === 'A' ? state.siteA : state.siteB;
          if (!matchesCenter(otherSite)) {
            return state;
          }
          targetSlot = otherSlot;
        }
      }
      return targetSlot === 'A'
        ? { addressA: { status, text } }
        : { addressB: { status, text } };
    }),

  startCompareMode: () =>
    set((state) => ({
      isCompareMode: true,
      activeCompareSlot: state.siteA ? 'B' : 'A',
    })),

  exitCompareMode: () =>
    set({
      isCompareMode: false,
      activeCompareSlot: 'A',
    }),

  setActiveCompareSlot: (activeCompareSlot) => set({ activeCompareSlot }),

  swapSites: () => {
    const state = get();
    const nextSiteA = state.siteB;
    const nextSiteB = state.siteA;
    set({
      siteA: nextSiteA,
      siteB: nextSiteB,
      detailedResult: nextSiteA,
      addressA: state.addressB,
      addressB: state.addressA,
    });
    useMapStore
      .getState()
      .setSiteAnalysisResult(
        nextSiteA ? toSiteAnalysisSummary(nextSiteA) : null,
      );
  },

  recomputeAllSites: (weights, locale, preset) => {
    const state = get();
    const resolvedLocale = locale ?? useMapStore.getState().language;
    const nextWeights = clampSiteWeights(state.weights, weights);
    const nextSiteA = state.siteA
      ? recomputeConcentricSiteScore(state.siteA, nextWeights, resolvedLocale)
      : null;
    const nextSiteB = state.siteB
      ? recomputeConcentricSiteScore(state.siteB, nextWeights, resolvedLocale)
      : null;

    set({
      weights: nextWeights,
      ...(preset ? { preset } : {}),
      siteA: nextSiteA,
      siteB: nextSiteB,
      detailedResult: nextSiteA,
    });
    useMapStore
      .getState()
      .setSiteAnalysisResult(
        nextSiteA ? toSiteAnalysisSummary(nextSiteA) : null,
      );
  },

  clearSiteAnalysis: () => {
    useMapStore.getState().setSiteAnalysisResult(null);
    set({
      detailedResult: null,
      siteA: null,
      siteB: null,
      addressA: { ...IDLE_ADDRESS },
      addressB: { ...IDLE_ADDRESS },
      isCompareMode: false,
      activeCompareSlot: 'A',
    });
  },
}));
