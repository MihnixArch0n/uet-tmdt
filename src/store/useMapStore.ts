'use client';

import { create } from 'zustand';
import { ACTIVE_PROVINCE } from '@/config/province';
import {
  DEFAULT_LAYER_VISIBILITY,
  DEFAULT_MARKET_FILTERS,
  type LayerCounts,
  type LayerKey,
  type LayerVisibilityState,
  type MarketResearchFilters,
  type PopulationMetricMode,
  type PopulationRenderMode,
  type SelectedEntity,
} from '@/types/market';

export type ThemeMode = 'light' | 'dark';
export type LanguageCode = 'vi' | 'en';
export type NavbarPopoverId = 'none' | 'filter' | 'site';
export type RightPanelMode = 'none' | 'detail' | 'filter' | 'site';

export interface CameraCommand {
  id: number;
  type: 'flyTo' | 'fitBounds' | 'resetProvince';
  center?: [number, number];
  zoom?: number;
  bbox?: [number, number, number, number];
  pitch?: number;
  bearing?: number;
  duration?: number;
}

export interface RoutingEndpoint {
  coords: [number, number];
  label?: string;
}

export type RoutingCommand =
  | { id: number; type: 'open' | 'close' | 'toggle' }
  | {
      id: number;
      type: 'route';
      origin?: RoutingEndpoint;
      destination?: RoutingEndpoint;
    };

export interface SiteAnalysisSummary {
  center: [number, number];
  radiusKm: number;
  totalScore: number;
  reachablePopulation3km: number;
  businessDensity: number;
  roadLengthKm: number;
  poiCount: number;
  companyCount: number;
  competitionCount: number;
  excludedReason?: string;
}

export interface MapStoreState {
  // Theme & Language
  theme: ThemeMode;
  language: LanguageCode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setLanguage: (lang: LanguageCode) => void;
  hydratePreferences: () => void;

  // 6-Layer Visibility & Population Display Mode
  layers: LayerVisibilityState;
  toggleLayer: (key: LayerKey) => void;
  setLayer: (key: LayerKey, visible: boolean) => void;
  populationRenderMode: PopulationRenderMode;
  setPopulationRenderMode: (mode: PopulationRenderMode) => void;
  populationMetricMode: PopulationMetricMode;
  setPopulationMetricMode: (mode: PopulationMetricMode) => void;

  // Lightweight Badge Counts
  layerCounts: Partial<LayerCounts>;
  setLayerCount: (key: LayerKey, count: number) => void;

  // Entity Selection (DetailDrawer)
  selectedEntity: SelectedEntity | null;
  setSelectedEntity: (entity: SelectedEntity | null) => void;
  clearSelectedEntity: () => void;

  // Multi-Criteria Filters
  filters: MarketResearchFilters;
  setFilters: (partial: Partial<MarketResearchFilters>) => void;
  resetFilters: () => void;

  // Camera Commands
  cameraCommand: CameraCommand | null;
  flyTo: (
    center: [number, number],
    zoom?: number,
    options?: { pitch?: number; bearing?: number; duration?: number },
  ) => void;
  fitBounds: (
    bbox: [number, number, number, number],
    options?: { duration?: number; pitch?: number; bearing?: number },
  ) => void;
  resetProvinceView: () => void;
  clearCameraCommand: () => void;

  // Site Selection & AI Consultant
  isSiteSelectionActive: boolean;
  setSiteSelectionActive: (active: boolean) => void;
  siteRadiusKm: number;
  setSiteRadiusKm: (radiusKm: number) => void;
  siteAnalysisResult: SiteAnalysisSummary | null;
  setSiteAnalysisResult: (result: SiteAnalysisSummary | null) => void;
  isAiModalOpen: boolean;
  setAiModalOpen: (open: boolean) => void;

  // WeRouting Panel & Command Channel
  isRoutingOpen: boolean;
  setRoutingOpen: (open: boolean) => void;
  routingCommand: RoutingCommand | null;
  dispatchRoutingCommand: (
    cmd:
      | { type: 'open' | 'close' | 'toggle' }
      | {
          type: 'route';
          origin?: RoutingEndpoint;
          destination?: RoutingEndpoint;
        },
  ) => void;
  clearRoutingCommand: () => void;

  // Mutually Exclusive Navbar Popovers & Right Panel (Detail / Filter / Site Selection)
  activeNavbarPopover: NavbarPopoverId;
  setActiveNavbarPopover: (popover: NavbarPopoverId) => void;
  activeRightPanel: RightPanelMode;
  setActiveRightPanel: (panel: RightPanelMode) => void;

  // Floating Map Overlays & Mobile Search
  isLayerControlCollapsed: boolean;
  setLayerControlCollapsed: (collapsed: boolean) => void;
  isMapLegendCollapsed: boolean;
  setMapLegendCollapsed: (collapsed: boolean) => void;
  isMobileSearchOpen: boolean;
  setMobileSearchOpen: (open: boolean) => void;
}

const THEME_STORAGE_KEY = 'app_theme';
const LANG_STORAGE_KEY = 'app_lang';

let cameraSeq = 1;
let routingSeq = 1;

function applyThemeClass(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') root.classList.add('dark');
  else root.classList.remove('dark');
}

function applyDocumentLanguage(language: LanguageCode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language;
}

export const useMapStore = create<MapStoreState>((set) => ({
  // Theme & Language (SSR-safe deterministic defaults; hydrated via hydratePreferences)
  theme: 'light',
  language: 'vi',
  setTheme: (theme) => {
    applyThemeClass(theme);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, theme);
      } catch {
        // Ignore storage errors (private mode / quota)
      }
    }
    set({ theme });
  },
  toggleTheme: () =>
    set((state) => {
      const next: ThemeMode = state.theme === 'dark' ? 'light' : 'dark';
      applyThemeClass(next);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, next);
        } catch {
          // Ignore storage errors
        }
      }
      return { theme: next };
    }),
  setLanguage: (language) => {
    applyDocumentLanguage(language);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LANG_STORAGE_KEY, language);
      } catch {
        // Ignore storage errors
      }
    }
    set({ language });
  },
  hydratePreferences: () => {
    if (typeof window === 'undefined') return;
    try {
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
      const savedLang = window.localStorage.getItem(LANG_STORAGE_KEY);
      const prefersDark =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const nextTheme: ThemeMode =
        savedTheme === 'dark' || savedTheme === 'light'
          ? savedTheme
          : prefersDark
            ? 'dark'
            : 'light';
      const nextLang: LanguageCode = savedLang === 'en' ? 'en' : 'vi';
      applyThemeClass(nextTheme);
      applyDocumentLanguage(nextLang);
      set({ theme: nextTheme, language: nextLang });
    } catch {
      // Ignore storage access errors
    }
  },

  // 6-Layer Visibility
  layers: { ...DEFAULT_LAYER_VISIBILITY },
  toggleLayer: (key) =>
    set((state) => ({
      layers: { ...state.layers, [key]: !state.layers[key] },
    })),
  setLayer: (key, visible) =>
    set((state) => ({
      layers: { ...state.layers, [key]: visible },
    })),
  populationRenderMode: '2d',
  setPopulationRenderMode: (populationRenderMode) => set({ populationRenderMode }),
  populationMetricMode: 'density',
  setPopulationMetricMode: (populationMetricMode) => set({ populationMetricMode }),

  // Layer Counts
  layerCounts: {},
  setLayerCount: (key, count) =>
    set((state) => {
      if (state.layerCounts[key] === count) return state;
      return { layerCounts: { ...state.layerCounts, [key]: count } };
    }),

  // Selected Entity
  selectedEntity: null,
  setSelectedEntity: (selectedEntity) =>
    set((state) => {
      if (selectedEntity !== null) {
        return {
          selectedEntity,
          activeRightPanel: 'detail',
          activeNavbarPopover: 'none',
          isMobileSearchOpen: false,
        };
      }
      return {
        selectedEntity: null,
        ...(state.activeRightPanel === 'detail' ? { activeRightPanel: 'none' } : {}),
      };
    }),
  clearSelectedEntity: () =>
    set((state) => ({
      selectedEntity: null,
      ...(state.activeRightPanel === 'detail' ? { activeRightPanel: 'none' } : {}),
    })),

  // Multi-Criteria Filters
  filters: { ...DEFAULT_MARKET_FILTERS },
  setFilters: (partial) =>
    set((state) => ({
      filters: { ...state.filters, ...partial },
    })),
  resetFilters: () => set({ filters: { ...DEFAULT_MARKET_FILTERS } }),

  // Camera Commands
  cameraCommand: null,
  flyTo: (center, zoom, options) =>
    set({
      cameraCommand: {
        id: cameraSeq++,
        type: 'flyTo',
        center,
        zoom,
        pitch: options?.pitch,
        bearing: options?.bearing,
        duration: options?.duration,
      },
    }),
  fitBounds: (bbox, options) =>
    set({
      cameraCommand: {
        id: cameraSeq++,
        type: 'fitBounds',
        bbox,
        duration: options?.duration,
        pitch: options?.pitch,
        bearing: options?.bearing,
      },
    }),
  resetProvinceView: () =>
    set({
      cameraCommand: {
        id: cameraSeq++,
        type: 'resetProvince',
        center: ACTIVE_PROVINCE.center,
        bbox: ACTIVE_PROVINCE.bbox,
        zoom: ACTIVE_PROVINCE.defaultZoom,
        pitch: 0,
        bearing: 0,
        duration: 900,
      },
    }),
  clearCameraCommand: () => set({ cameraCommand: null }),

  // Site Selection & AI Consultant
  isSiteSelectionActive: false,
  setSiteSelectionActive: (isSiteSelectionActive) => set({ isSiteSelectionActive }),
  siteRadiusKm: 3,
  setSiteRadiusKm: (siteRadiusKm) => set({ siteRadiusKm }),
  siteAnalysisResult: null,
  setSiteAnalysisResult: (siteAnalysisResult) => set({ siteAnalysisResult }),
  isAiModalOpen: false,
  setAiModalOpen: (isAiModalOpen) => set({ isAiModalOpen }),

  // WeRouting Panel & Command Channel
  isRoutingOpen: false,
  setRoutingOpen: (isRoutingOpen) => set({ isRoutingOpen }),
  routingCommand: null,
  dispatchRoutingCommand: (cmd) =>
    set({
      routingCommand:
        cmd.type === 'route'
          ? {
              id: routingSeq++,
              type: 'route',
              origin: cmd.origin,
              destination: cmd.destination,
            }
          : {
              id: routingSeq++,
              type: cmd.type,
            },
    }),
  clearRoutingCommand: () => set({ routingCommand: null }),

  // Mutually Exclusive Navbar Popovers & Right Panel
  activeNavbarPopover: 'none',
  setActiveNavbarPopover: (activeNavbarPopover) =>
    set((state) => {
      if (activeNavbarPopover === 'filter' || activeNavbarPopover === 'site') {
        return {
          activeNavbarPopover,
          activeRightPanel: activeNavbarPopover,
          isMobileSearchOpen: false,
        };
      }
      return {
        activeNavbarPopover: 'none',
        ...(state.activeRightPanel === 'filter' || state.activeRightPanel === 'site'
          ? { activeRightPanel: 'none' }
          : {}),
      };
    }),
  activeRightPanel: 'none',
  setActiveRightPanel: (panel) =>
    set({
      activeRightPanel: panel,
      activeNavbarPopover: panel === 'filter' || panel === 'site' ? panel : 'none',
      ...(panel !== 'none' ? { isMobileSearchOpen: false } : {}),
    }),

  // Floating Map Overlays & Mobile Search
  isLayerControlCollapsed: false,
  setLayerControlCollapsed: (isLayerControlCollapsed) => set({ isLayerControlCollapsed }),
  isMapLegendCollapsed: false,
  setMapLegendCollapsed: (isMapLegendCollapsed) => set({ isMapLegendCollapsed }),
  isMobileSearchOpen: false,
  setMobileSearchOpen: (open) =>
    set(
      open
        ? {
            isMobileSearchOpen: true,
            activeRightPanel: 'none',
            activeNavbarPopover: 'none',
          }
        : { isMobileSearchOpen: false },
    ),
}));
