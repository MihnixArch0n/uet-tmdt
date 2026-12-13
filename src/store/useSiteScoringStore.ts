import { create } from 'zustand';
import { useMapStore } from '@/store/useMapStore';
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
  setPreset: (preset: Exclude<SitePresetId, 'custom'>) => void;
  resetWeights: () => void;
  setDetailedResult: (result: ConcentricSiteAnalysisResult | null) => void;
  clearSiteAnalysis: () => void;
}

function clampSiteWeights(
  current: SiteWeights,
  partial: Partial<SiteWeights>
): SiteWeights {
  const next: SiteWeights = { ...current };
  const keys: Array<keyof SiteWeights> = ['population', 'ebi', 'logistics', 'competition'];
  for (const key of keys) {
    const val = partial[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      next[key] = Math.min(1, Math.max(0, val));
    }
  }
  return next;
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
    useMapStore.getState().setLastSiteAnalysis(result);
    set({ detailedResult: result });
  },

  clearSiteAnalysis: () => {
    useMapStore.getState().setLastSiteAnalysis(null);
    set({ detailedResult: null });
  },
}));
