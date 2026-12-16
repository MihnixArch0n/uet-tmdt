import { create } from 'zustand';
import {
  AdminLevel,
  LayerVisibilityState,
  FilterCriteria,
  RegionProperties,
  DemographicMetric,
  EcommerceMetric,
  EcommerceMetricKey,
  CompareSelection,
  SiteAnalysisResult 
} from '@/types/market';
import type { BreadcrumbItem } from '@/types/boundaries';
import { Language } from '@/lib/i18n/translations';
import {
  COUNTRY_DEFAULT_CENTER,
  COUNTRY_DEFAULT_ZOOM,
  MAX_ZOOM_BY_LEVEL,
  getMaxZoomForRegion,
  type LngLatBbox,
} from '@/lib/camera';

export type ThemeMode = 'light' | 'dark';

export const EXCLUSIVE_BASE_LAYERS = ['boundary', 'demographics', 'ecommerce'] as const;
export type ExclusiveBaseLayer = (typeof EXCLUSIVE_BASE_LAYERS)[number];

function isExclusiveBaseLayer(layer: keyof LayerVisibilityState): layer is ExclusiveBaseLayer {
  return layer === 'boundary' || layer === 'demographics' || layer === 'ecommerce';
}

export function applyExclusiveLayerVisibility(
  current: LayerVisibilityState,
  target: keyof LayerVisibilityState,
  visible: boolean
): LayerVisibilityState {
  if (!isExclusiveBaseLayer(target)) {
    return { ...current, [target]: visible };
  }
  if (!visible) {
    return { ...current, [target]: false };
  }
  return {
    ...current,
    boundary: target === 'boundary',
    demographics: target === 'demographics',
    ecommerce: target === 'ecommerce',
  };
}

export interface ViewState {
  longitude: number;
  latitude: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

export interface CameraCommand {
  seq: number;
  kind: 'region' | 'reset';
  level: AdminLevel;
  code?: string;
  parentCode?: string;
  center: [number, number];
  bbox?: LngLatBbox;
  areaKm2?: number | null;
  maxZoom?: number;
  preserveCloserZoom?: boolean;
  duration?: number;
}

interface MapStore {
  hydratePreferences: () => void;

  // Theme & Language
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  language: Language;
  setLanguage: (lang: Language) => void;

  // Map Viewport / Camera state
  viewState: ViewState;
  setViewState: (viewState: Partial<ViewState>) => void;
  cameraCommand: CameraCommand | null;
  requestCamera: (cmd: Omit<CameraCommand, 'seq'>) => void;
  flyToRegion: (center: [number, number], zoom?: number) => void;

  // Active Map Layers (Member 1)
  layers: LayerVisibilityState;
  toggleLayer: (layer: keyof LayerVisibilityState) => void;
  setLayer: (layer: keyof LayerVisibilityState, visible: boolean) => void;

  // Active / Selected Region (Inspected in Drawer by Member 3)
  selectedRegion: RegionProperties | null;
  selectedDemographics: DemographicMetric | null;
  selectedEcommerce: EcommerceMetric | null;
  setSelectedRegion: (
    region: RegionProperties | null,
    demo?: DemographicMetric | null,
    ecom?: EcommerceMetric | null
  ) => void;

  // Layer 2 Population Display Modes (Member 3)
  populationRenderMode: '2d' | '3d';
  setPopulationRenderMode: (mode: '2d' | '3d') => void;
  populationMetricMode: 'density' | 'population';
  setPopulationMetricMode: (mode: 'density' | 'population') => void;

  // Region Comparison Mode (Member 4)
  compareRegion: RegionProperties | null;
  setCompareRegion: (region: RegionProperties | null) => void;
  isCompareMode: boolean;
  setCompareMode: (enabled: boolean) => void;
  compareRegions: CompareSelection;
  compareSlotRegions: [RegionProperties | null, RegionProperties | null];
  activeCompareSlot: 0 | 1;
  setActiveCompareSlot: (slot: 0 | 1) => void;
  assignCompareRegion: (region: RegionProperties) => { ok: boolean; reason?: 'duplicate' };
  setCompareSlotRegion: (slot: 0 | 1, region: RegionProperties | null) => { ok: boolean; reason?: 'duplicate' };
  swapCompareRegions: () => void;
  clearCompareSlot: (slot: 0 | 1) => void;
  compareFeedback: string | null;
  clearCompareFeedback: () => void;

  // Layer 3 Thematic Metric & Multi-criteria Market Filters (Member 4)
  activeEcommerceMetric: EcommerceMetricKey;
  setActiveEcommerceMetric: (metric: EcommerceMetricKey) => void;
  matchedRegionCodes: string[] | null;
  setMatchedRegionCodes: (codes: string[] | null) => void;
  filters: FilterCriteria;
  setFilters: (filters: Partial<FilterCriteria>) => void;
  resetFilters: () => void;

  // Site Selection & Radius Buffer Tool (Member 5)
  isSiteSelectionActive: boolean;
  setSiteSelectionActive: (active: boolean) => void;
  siteRadiusKm: number;
  setSiteRadiusKm: (radius: number) => void;
  lastSiteAnalysis: SiteAnalysisResult | null;
  setLastSiteAnalysis: (result: SiteAnalysisResult | null) => void;

  // AI Consultant Modal
  isAiModalOpen: boolean;
  setAiModalOpen: (open: boolean) => void;

  // Layer 1 Administrative Drill-Down & Breadcrumb State (Feature 003)
  activeAdminLevel: AdminLevel;
  drillParentCode: string | null;
  breadcrumbTrail: BreadcrumbItem[];
  drillDownTo: (
    region: RegionProperties,
    nextLevel: AdminLevel,
    zoom?: number,
    trailOverride?: BreadcrumbItem[]
  ) => void;
  navigateToBreadcrumb: (index: number) => void;
  resetDrillDown: () => void;
  setActiveAdminLevelView: (level: AdminLevel) => void;
}

// Default Viewport centered on Vietnam
const DEFAULT_VIEW_STATE: ViewState = {
  longitude: COUNTRY_DEFAULT_CENTER[0],
  latitude: COUNTRY_DEFAULT_CENTER[1],
  zoom: COUNTRY_DEFAULT_ZOOM,
  pitch: 0,
  bearing: 0,
};

const ROOT_BREADCRUMB: BreadcrumbItem = {
  code: 'VN',
  name: 'Việt Nam',
  nameEn: 'Vietnam',
  level: 'country',
  center: COUNTRY_DEFAULT_CENTER,
  zoom: COUNTRY_DEFAULT_ZOOM,
};

let nextCameraSeq = 1;

function createCameraCommand(cmd: Omit<CameraCommand, 'seq'>): CameraCommand {
  return { ...cmd, seq: nextCameraSeq++ };
}

function createResetCameraCommand(duration = 750): CameraCommand {
  return createCameraCommand({
    kind: 'reset',
    level: 'country',
    center: COUNTRY_DEFAULT_CENTER,
    maxZoom: COUNTRY_DEFAULT_ZOOM,
    duration,
  });
}

function readStorage(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota/privacy-mode errors so UI toggles remain functional
  }
}

function applyThemePreference(theme: ThemeMode, persist: boolean): void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
  if (persist) {
    writeStorage('app_theme', theme);
  }
}

function applyLanguagePreference(lang: Language, persist: boolean): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
  if (persist) {
    writeStorage('app_lang', lang);
  }
}

function buildLayerTransitionPatch(
  state: MapStore,
  target: keyof LayerVisibilityState,
  visible: boolean
): Partial<MapStore> {
  const nextLayers = applyExclusiveLayerVisibility(state.layers, target, visible);
  const patch: Partial<MapStore> = { layers: nextLayers };

  if (state.layers.demographics && !nextLayers.demographics && state.populationRenderMode !== '2d') {
    patch.populationRenderMode = '2d';
  }

  if ((nextLayers.demographics || nextLayers.ecommerce) && state.activeAdminLevel === 'ward') {
    patch.activeAdminLevel = 'province';
    patch.drillParentCode = null;
    patch.breadcrumbTrail = [ROOT_BREADCRUMB];
    patch.cameraCommand = createResetCameraCommand();

    if (state.selectedRegion?.level === 'ward') {
      patch.selectedRegion = null;
      patch.selectedDemographics = null;
      patch.selectedEcommerce = null;
    }
  }

  return patch;
}

export const useMapStore = create<MapStore>((set) => ({
  theme: 'dark',
  language: 'vi',
  hydratePreferences: () => {
    if (typeof window === 'undefined') return;

    const savedTheme = readStorage('app_theme');
    let nextTheme: ThemeMode = 'light';
    if (savedTheme === 'dark' || savedTheme === 'light') {
      nextTheme = savedTheme;
    } else if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      nextTheme = 'dark';
    }

    applyThemePreference(nextTheme, false);

    const savedLang = readStorage('app_lang');
    const nextLang: Language = savedLang === 'en' || savedLang === 'vi' ? savedLang : 'vi';
    applyLanguagePreference(nextLang, false);

    set({ theme: nextTheme, language: nextLang });
  },
  setTheme: (theme) => {
    applyThemePreference(theme, true);
    set({ theme });
  },
  toggleTheme: () => {
    set((state) => {
      const nextTheme: ThemeMode = state.theme === 'dark' ? 'light' : 'dark';
      applyThemePreference(nextTheme, true);
      return { theme: nextTheme };
    });
  },

  setLanguage: (lang) => {
    applyLanguagePreference(lang, true);
    set({ language: lang });
  },

  viewState: DEFAULT_VIEW_STATE,
  setViewState: (newView) =>
    set((state) => ({ viewState: { ...state.viewState, ...newView } })),
  cameraCommand: null,
  requestCamera: (cmd) => set({ cameraCommand: createCameraCommand(cmd) }),

  flyToRegion: (center, zoom = MAX_ZOOM_BY_LEVEL.ward) =>
    set({
      cameraCommand: createCameraCommand({
        kind: 'region',
        level: zoom <= 6 ? 'country' : zoom <= MAX_ZOOM_BY_LEVEL.province ? 'province' : 'ward',
        center,
        maxZoom: zoom,
      }),
    }),

  layers: {
    boundary: true,
    demographics: false,
    ecommerce: false,
    pois: true,
  },
  toggleLayer: (layer) =>
    set((state) => buildLayerTransitionPatch(state, layer, !state.layers[layer])),
  setLayer: (layer, visible) =>
    set((state) => buildLayerTransitionPatch(state, layer, visible)),

  selectedRegion: null,
  selectedDemographics: null,
  selectedEcommerce: null,
  setSelectedRegion: (region, demo = null, ecom = null) =>
    set({
      selectedRegion: region,
      selectedDemographics: demo,
      selectedEcommerce: ecom,
    }),

  populationRenderMode: '2d',
  setPopulationRenderMode: (mode) => set({ populationRenderMode: mode }),
  populationMetricMode: 'density',
  setPopulationMetricMode: (mode) => set({ populationMetricMode: mode }),

  compareRegion: null,
  setCompareRegion: (region) => set({ compareRegion: region }),
  isCompareMode: false,
  setCompareMode: (enabled) =>
    set((state) =>
      enabled
        ? {
            ...buildLayerTransitionPatch(state, 'ecommerce', true),
            isCompareMode: true,
            compareFeedback: null,
          }
        : {
            isCompareMode: false,
            compareFeedback: null,
          }
    ),
  compareRegions: [null, null],
  compareSlotRegions: [null, null],
  activeCompareSlot: 0,
  setActiveCompareSlot: (slot) => set({ activeCompareSlot: slot, compareFeedback: null }),
  assignCompareRegion: (region) => {
    let result: { ok: boolean; reason?: 'duplicate' } = { ok: true };
    set((state) => {
      const [codeA, codeB] = state.compareRegions;
      const [slotA, slotB] = state.compareSlotRegions;
      const targetSlot = !codeA ? 0 : !codeB ? 1 : state.activeCompareSlot;
      const otherCode = targetSlot === 0 ? codeB : codeA;

      if (otherCode && otherCode === region.code) {
        result = { ok: false, reason: 'duplicate' };
        return { compareFeedback: 'duplicate' };
      }

      const nextCodes: CompareSelection = targetSlot === 0 ? [region.code, codeB] : [codeA, region.code];
      const nextSlots: [RegionProperties | null, RegionProperties | null] =
        targetSlot === 0 ? [region, slotB] : [slotA, region];
      const nextActiveSlot: 0 | 1 = targetSlot === 0 ? 1 : 0;

      return {
        compareRegions: nextCodes,
        compareSlotRegions: nextSlots,
        activeCompareSlot: nextActiveSlot,
        compareFeedback: null,
      };
    });
    return result;
  },
  setCompareSlotRegion: (slot, region) => {
    let result: { ok: boolean; reason?: 'duplicate' } = { ok: true };
    set((state) => {
      const [codeA, codeB] = state.compareRegions;
      const [slotA, slotB] = state.compareSlotRegions;
      const otherCode = slot === 0 ? codeB : codeA;

      if (region && otherCode && otherCode === region.code) {
        result = { ok: false, reason: 'duplicate' };
        return { compareFeedback: 'duplicate' };
      }

      const nextCodes: CompareSelection =
        slot === 0 ? [region?.code ?? null, codeB] : [codeA, region?.code ?? null];
      const nextSlots: [RegionProperties | null, RegionProperties | null] =
        slot === 0 ? [region, slotB] : [slotA, region];

      return {
        compareRegions: nextCodes,
        compareSlotRegions: nextSlots,
        compareFeedback: null,
      };
    });
    return result;
  },
  swapCompareRegions: () =>
    set((state) => ({
      compareRegions: [state.compareRegions[1], state.compareRegions[0]],
      compareSlotRegions: [state.compareSlotRegions[1], state.compareSlotRegions[0]],
      compareFeedback: null,
    })),
  clearCompareSlot: (slot) =>
    set((state) => ({
      compareRegions: slot === 0 ? [null, state.compareRegions[1]] : [state.compareRegions[0], null],
      compareSlotRegions:
        slot === 0 ? [null, state.compareSlotRegions[1]] : [state.compareSlotRegions[0], null],
      activeCompareSlot: slot,
      compareFeedback: null,
    })),
  compareFeedback: null,
  clearCompareFeedback: () => set({ compareFeedback: null }),

  activeEcommerceMetric: 'ebiScore',
  setActiveEcommerceMetric: (metric) => set({ activeEcommerceMetric: metric }),
  matchedRegionCodes: null,
  setMatchedRegionCodes: (codes) => set({ matchedRegionCodes: codes }),
  filters: {},
  setFilters: (newFilters) =>
    set((state) => ({ filters: { ...state.filters, ...newFilters } })),
  resetFilters: () => set({ filters: {}, matchedRegionCodes: null }),

  isSiteSelectionActive: false,
  setSiteSelectionActive: (active) => set({ isSiteSelectionActive: active }),
  siteRadiusKm: 3,
  setSiteRadiusKm: (radius) => set({ siteRadiusKm: radius }),
  lastSiteAnalysis: null,
  setLastSiteAnalysis: (result) => set({ lastSiteAnalysis: result }),

  isAiModalOpen: false,
  setAiModalOpen: (open) => set({ isAiModalOpen: open }),

  // Layer 1 Administrative Drill-Down & Breadcrumb State (3-Tier: Country -> Province -> Ward)
  activeAdminLevel: 'province',
  drillParentCode: null,
  breadcrumbTrail: [ROOT_BREADCRUMB],
  drillDownTo: (region, nextLevel, zoom, trailOverride) =>
    set((state) => {
      const targetMaxZoom = getMaxZoomForRegion(region.level, region.unitType);
      const resolvedZoom =
        zoom ??
        (region.level === 'country'
          ? COUNTRY_DEFAULT_ZOOM
          : targetMaxZoom);

      let nextTrail: BreadcrumbItem[];
      if (trailOverride && trailOverride.length > 0) {
        nextTrail = trailOverride;
      } else if (nextLevel === 'country' || nextLevel === 'province') {
        nextTrail = [ROOT_BREADCRUMB];
      } else if (region.level === 'ward') {
        nextTrail =
          state.breadcrumbTrail.length > 0 ? state.breadcrumbTrail : [ROOT_BREADCRUMB];
      } else {
        const existingIdx = state.breadcrumbTrail.findIndex((b) => b.code === region.code);
        const entry: BreadcrumbItem = {
          code: region.code,
          name: region.name,
          ...(region.nameEn ? { nameEn: region.nameEn } : {}),
          level: region.level,
          center: region.center,
          zoom: resolvedZoom,
          ...(region.bbox ? { bbox: region.bbox } : {}),
        };
        if (existingIdx >= 0) {
          nextTrail = [...state.breadcrumbTrail.slice(0, existingIdx), entry];
        } else {
          nextTrail = [...state.breadcrumbTrail, entry];
        }
      }

      const nextParentCode =
        nextLevel === 'country' || nextLevel === 'province'
          ? null
          : region.level === 'ward'
          ? region.parentCode ?? state.drillParentCode
          : region.code;

      const cameraCommand: CameraCommand =
        region.level === 'country'
          ? createResetCameraCommand(800)
          : createCameraCommand({
              kind: 'region',
              level: region.level,
              code: region.code,
              parentCode: region.parentCode,
              center: region.center,
              bbox: region.bbox,
              areaKm2: region.areaKm2,
              maxZoom: targetMaxZoom,
              preserveCloserZoom: region.level === 'ward',
            });

      return {
        activeAdminLevel: nextLevel,
        drillParentCode: nextParentCode,
        breadcrumbTrail: nextTrail,
        cameraCommand,
      };
    }),
  navigateToBreadcrumb: (index) =>
    set((state) => {
      const clampedIndex = Math.max(0, Math.min(index, state.breadcrumbTrail.length - 1));
      const target = state.breadcrumbTrail[clampedIndex] ?? ROOT_BREADCRUMB;

      if (clampedIndex === 0) {
        // If already at provincial overview, toggle to unified country view; otherwise ascend to 34-province view
        const nextLevel: AdminLevel =
          state.activeAdminLevel === 'province' && state.drillParentCode === null
            ? 'country'
            : 'province';
        return {
          activeAdminLevel: nextLevel,
          drillParentCode: null,
          breadcrumbTrail: [ROOT_BREADCRUMB],
          cameraCommand: createResetCameraCommand(),
        };
      }

      if (target.level !== 'province') {
        return {
          activeAdminLevel: 'province',
          drillParentCode: null,
          breadcrumbTrail: [ROOT_BREADCRUMB],
          cameraCommand: createResetCameraCommand(),
        };
      }

      return {
        activeAdminLevel: 'ward',
        drillParentCode: target.code,
        breadcrumbTrail: state.breadcrumbTrail.slice(0, clampedIndex + 1),
        cameraCommand: createCameraCommand({
          kind: 'region',
          level: 'province',
          code: target.code,
          center: target.center,
          bbox: target.bbox,
          maxZoom: MAX_ZOOM_BY_LEVEL.province,
          preserveCloserZoom: false,
        }),
      };
    }),
  resetDrillDown: () =>
    set({
      activeAdminLevel: 'province',
      drillParentCode: null,
      breadcrumbTrail: [ROOT_BREADCRUMB],
      cameraCommand: createResetCameraCommand(),
    }),
  setActiveAdminLevelView: (level) =>
    set((state) => ({
      activeAdminLevel: level,
      drillParentCode: level === 'country' || level === 'province' ? null : state.drillParentCode,
      breadcrumbTrail:
        level === 'country' || level === 'province' ? [ROOT_BREADCRUMB] : state.breadcrumbTrail,
      cameraCommand:
        level === 'country' || level === 'province'
          ? createResetCameraCommand()
          : state.cameraCommand,
    })),
}));
