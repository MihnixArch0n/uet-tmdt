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

export const useSiteScoringStore = create<SiteScoringStore>((set) => ({
  weights: { ...DEFAULT_SITE_WEIGHTS },
  preset: 'default',
  detailedResult: null,

  setWeights: (partial) =>
    set((state) => ({
      weights: { ...state.weights, ...partial },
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
