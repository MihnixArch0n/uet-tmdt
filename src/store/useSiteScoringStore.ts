import { create } from 'zustand';
import { useMapStore, type SiteAnalysisSummary } from '@/store/useMapStore';
import {
  DEFAULT_SITE_WEIGHTS,
  SITE_WEIGHT_PRESETS,
  type ConcentricSiteAnalysisResult,
  type SitePresetId,
  type SiteWeights,
} from '@/types/site-selection';

interface SiteScoringStore {
  weights: SiteWeights;
  preset: SitePresetId;
  detailedResult: ConcentricSiteAnalysisResult | null;
  setWeights: (partial: Partial<SiteWeights>) => void;
  applyPreset: (preset: Exclude<SitePresetId, 'custom'>) => void;
  setPreset: (preset: Exclude<SitePresetId, 'custom'>) => void;
  resetWeights: () => void;
  setDetailedResult: (result: ConcentricSiteAnalysisResult | null) => void;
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

export const useSiteScoringStore = create<SiteScoringStore>((set) => ({
  weights: { ...DEFAULT_SITE_WEIGHTS },
  preset: 'default',
  detailedResult: null,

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
    set({ detailedResult: result });
  },

  clearSiteAnalysis: () => {
    useMapStore.getState().setSiteAnalysisResult(null);
    set({ detailedResult: null });
  },
}));
