'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import wemapgl from 'wemap-gl-js';
import { ACTIVE_PROVINCE } from '@/config/province';
import {
  fitToBbox,
  flyToPoint,
  getCameraPadding,
  resetToProvince,
} from '@/lib/camera';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { loadSiteScoringDatasets } from '@/lib/siteDataCache';
import { evaluateSiteAtCoordinates } from '@/lib/siteEvaluation';
import {
  createHueRoutingGeocoderProvider,
  fetchWeMapProxyStatus,
  getAvailableStyles,
  getWeMapStyleUrl,
  resolveMapStyle,
  setWeMapProxyEnabled,
  type GeocoderFeature,
  type GeocoderProvider,
} from '@/lib/wemap/config';
import {
  attachWeMapControlLocalizer,
  localizeWeMapControls,
} from '@/lib/wemap/localizeControls';
import { reverseGeocodeCoordinates } from '@/lib/wemap/reverseGeocode';
import { createRoutingProvider } from '@/lib/wemap/routing';
import { useMapStore, type LanguageCode, type ThemeMode } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import type { SiteSlot } from '@/types/site-selection';
import { CompanyLayer } from '../layers/CompanyLayer';
import { PoiLayer } from '../layers/PoiLayer';
import { ProvinceBoundaryLayer } from '../layers/ProvinceBoundaryLayer';
import { RoadNetworkLayer } from '../layers/RoadNetworkLayer';
import { SiteBufferLayer } from '../layers/SiteBufferLayer';
import { WardBoundaryLayer } from '../layers/WardBoundaryLayer';
import { WardPopulationLayer } from '../layers/WardPopulationLayer';
import { LayerControl } from './LayerControl';
import { MapLegend } from './MapLegend';
import { useLayerCountsSync } from './useLayerCountsSync';
import { isMapAlive, safeAddLayer, WeMapProvider } from './WeMapContext';

const ROUTING_SOURCE_ID = 'wemap-routing';
const ROUTING_LAYER_ID = 'wemap-route-line';
const ROUTING_ALT_LAYER_ID = 'wemap-route-line-alt';

type WeRoutingInstance = InstanceType<typeof wemapgl.WeRouting>;
type WeStyleSelectorInstance = InstanceType<typeof wemapgl.WeStyleSelector>;

interface WeStyleItemLike {
  id: string;
  name: string;
  thumb: string;
  url: string;
  isDark?: boolean;
}

interface WeStyleSelectorInternals {
  _selectedId?: string;
  _styleList?: WeStyleItemLike[];
  _formatUrl?: (rawUrl: string) => string;
  renderStyles?: () => void;
  fire?: (event: string, data?: Record<string, unknown>) => void;
  selectStyle?: (id: string) => void;
}

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return useMapStore.getState().theme;
  try {
    const saved = window.localStorage.getItem('app_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
  } catch {
    // Ignore storage access errors
  }
  return useMapStore.getState().theme;
}

function readInitialLanguage(): LanguageCode {
  if (typeof window === 'undefined') return useMapStore.getState().language;
  try {
    const saved = window.localStorage.getItem('app_lang');
    if (saved === 'en' || saved === 'vi') return saved;
  } catch {
    // Ignore storage access errors
  }
  return useMapStore.getState().language;
}

interface RoutingPointState {
  state: string;
  query: string;
  coordinates?: [number, number];
}

interface WeRoutingInternals {
  _points?: RoutingPointState[];
  _from?: RoutingPointState;
  _fromInput?: HTMLInputElement | null;
  _suggestionsContainer?: HTMLElement | null;
  _debounceTimeout?: ReturnType<typeof setTimeout>;
  geoCodingProvider?: GeocoderProvider;
  _option?: {
    language?: string;
    limit?: number;
    countries?: string;
    apiKey?: string;
    debounce?: number;
    geoCodingProvider?: GeocoderProvider;
  };
  _debounceSearch?: (query: string) => void;
  _renderSuggestions?: (features: GeocoderFeature[], query: string) => void;
  _hideSuggestions?: () => void;
  _ui?: {
    _syncInput?: (el: HTMLInputElement, point: RoutingPointState) => void;
  };
  _renderer?: {
    _map?: wemapgl.Map;
    _drawRoute?: (routes: unknown) => void;
    _updateMarker?: (field: 'from' | 'to', point: RoutingPointState) => void;
    _onMouseMove?: (e: wemapgl.MapMouseEvent) => void;
    _onMapClick?: (e: wemapgl.MapMouseEvent) => void;
  };
}

function restoreWeRoutingLayers(map: wemapgl.Map, routing: WeRoutingInstance | null): void {
  if (!routing || !isMapAlive(map)) return;
  const routes = routing._routes;
  if (!Array.isArray(routes) || routes.length === 0) return;

  const selectedIndex = routing._selectedRouteIndex ?? 0;
  const features = routes
    .filter((r) => Boolean(r && r.geometry))
    .map((r, index) => ({
      type: 'Feature' as const,
      geometry: r.geometry as GeoJSON.Geometry,
      properties: {
        routeIndex: index,
        selected: index === selectedIndex,
      },
    }));

  if (features.length === 0) return;

  const geojson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features,
  };

  try {
    const existingSource = map.getSource(ROUTING_SOURCE_ID) as wemapgl.GeoJSONSource | undefined;
    if (existingSource && typeof existingSource.setData === 'function') {
      existingSource.setData(geojson);
    } else {
      map.addSource(ROUTING_SOURCE_ID, {
        type: 'geojson',
        data: geojson,
      });
    }

    if (!map.getLayer(ROUTING_ALT_LAYER_ID)) {
      safeAddLayer(map, {
        id: ROUTING_ALT_LAYER_ID,
        type: 'line',
        source: ROUTING_SOURCE_ID,
        filter: ['==', ['get', 'selected'], false],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#8ab4f8',
          'line-width': 6,
          'line-opacity': 0.85,
        },
      });
    }

    if (!map.getLayer(ROUTING_LAYER_ID)) {
      safeAddLayer(map, {
        id: ROUTING_LAYER_ID,
        type: 'line',
        source: ROUTING_SOURCE_ID,
        filter: ['==', ['get', 'selected'], true],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#007cbf',
          'line-width': 6,
          'line-opacity': 0.85,
        },
      });
    }
  } catch {
    // Ignore transient errors during style transitions
  }
}

export default function BaseMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<wemapgl.Map | null>(null);
  const routingRef = useRef<WeRoutingInstance | null>(null);
  const styleSelectorRef = useRef<WeStyleSelectorInstance | null>(null);
  const placeMarkerRef = useRef<wemapgl.Marker | null>(null);
  const isMountedRef = useRef(true);
  const useWeMapRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);
  const fallbackTriggeredRef = useRef(false);
  const clickSeqRef = useRef<{ A: number; B: number }>({ A: 0, B: 0 });
  const reverseAbortRef = useRef<{
    A: AbortController | null;
    B: AbortController | null;
  }>({ A: null, B: null });
  const lastThemeRef = useRef<ThemeMode | null>(null);
  const lastLanguageRef = useRef<LanguageCode | null>(null);
  const prev3dActiveRef = useRef(false);
  const lastCameraCmdIdRef = useRef<number | null>(null);
  const lastRoutingCmdIdRef = useRef<number | null>(null);

  const [mapInstance, setMapInstance] = useState<wemapgl.Map | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [styleVersion, setStyleVersion] = useState(0);
  const [usingFallback, setUsingFallback] = useState(false);
  const [dismissFallbackNotice, setDismissFallbackNotice] = useState(false);
  const [showNoOriginHint, setShowNoOriginHint] = useState(false);

  // Atomic Zustand selectors
  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const showProvinceBoundary = useMapStore((s) => s.layers.provinceBoundary);
  const showWardBoundaries = useMapStore((s) => s.layers.wardBoundaries);
  const showRoads = useMapStore((s) => s.layers.roads);
  const showPois = useMapStore((s) => s.layers.pois);
  const showWardPopulation = useMapStore((s) => s.layers.wardPopulation);
  const showCompanies = useMapStore((s) => s.layers.companies);
  const populationRenderMode = useMapStore((s) => s.populationRenderMode);
  const cameraCommand = useMapStore((s) => s.cameraCommand);
  const clearCameraCommand = useMapStore((s) => s.clearCameraCommand);
  const routingCommand = useMapStore((s) => s.routingCommand);
  const clearRoutingCommand = useMapStore((s) => s.clearRoutingCommand);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSiteSelectionActive = useMapStore((s) => s.setSiteSelectionActive);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const activeRightPanel = useMapStore((s) => s.activeRightPanel);
  const isLayerControlCollapsed = useMapStore((s) => s.isLayerControlCollapsed);
  const setLayerControlCollapsed = useMapStore((s) => s.setLayerControlCollapsed);
  const isRoutingOpen = useMapStore((s) => s.isRoutingOpen);
  const isCompareMode = useSiteScoringStore((s) => s.isCompareMode);
  const activeCompareSlot = useSiteScoringStore((s) => s.activeCompareSlot);
  const setActiveCompareSlot = useSiteScoringStore((s) => s.setActiveCompareSlot);
  const hasSiteA = useSiteScoringStore((s) => s.siteA !== null);
  const hasSiteB = useSiteScoringStore((s) => s.siteB !== null);

  const hasRightPanel = activeRightPanel !== 'none';
  const isRightPanelWide = activeRightPanel === 'site' && isCompareMode;

  const { t } = useTranslation();

  // Keep LayerControl badge counts synced across filter changes even when layers are off
  useLayerCountsSync();

  // Track mount lifecycle
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Initialize WeMap GL JS instance once after discovering server proxy status
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    let cancelled = false;
    const statusController = new AbortController();
    let teardown: (() => void) | null = null;

    void (async () => {
      const useWeMap = await fetchWeMapProxyStatus({
        signal: statusController.signal,
      });
      if (
        cancelled ||
        !isMountedRef.current ||
        !containerRef.current ||
        mapRef.current
      ) {
        return;
      }

      const origin = window.location.origin;
      useWeMapRef.current = useWeMap;
      hasLoadedOnceRef.current = false;
      fallbackTriggeredRef.current = false;
      setUsingFallback(!useWeMap);

      const initialTheme = readInitialTheme();
      const initialLang = readInitialLanguage();
      lastThemeRef.current = initialTheme;
      lastLanguageRef.current = initialLang;
      const initialStyle = resolveMapStyle(initialTheme, useWeMap, origin);

      const map = new wemapgl.Map({
        container,
        style: initialStyle.url,
        center: ACTIVE_PROVINCE.center,
        zoom: ACTIVE_PROVINCE.defaultZoom,
      });

      mapRef.current = map;

      const routing = new wemapgl.WeRouting({
        position: 'top-left',
        units: 'metric',
        profile: 'driving',
        alternatives: true,
        countries: 'vn',
        language: initialLang,
        limit: 8,
        provider: createRoutingProvider(() => useMapStore.getState().language),
        geoCodingProvider: createHueRoutingGeocoderProvider(initialLang),
      });
      map.addControl(routing, 'top-left');
      routingRef.current = routing;
      routing.hide();
      useMapStore.getState().setRoutingOpen(false);

      // Patch WeRouting internals: responsive fitBounds padding, crosshair guard, & search UX (abort + loading + empty state)
      const routingInternals = routing as unknown as WeRoutingInternals;
      let routingSearchAbort: AbortController | null = null;
      let routingSearchSeq = 0;

      const renderRoutingSuggestionStatus = (
        kind: 'loading' | 'empty',
      ) => {
        const containerEl = routingInternals._suggestionsContainer;
        if (!containerEl) return;
        const lang = useMapStore.getState().language;
        const message =
          kind === 'loading'
            ? lang === 'en'
              ? 'Searching places in Hue City...'
              : 'Đang tìm địa điểm tại TP. Huế...'
            : lang === 'en'
              ? 'No places found in Hue City'
              : 'Không tìm thấy địa điểm trong TP. Huế';
        containerEl.innerHTML = '';
        const row = document.createElement('div');
        row.className = `we-routing-suggestions-status we-routing-suggestions-status--${kind}`;
        row.setAttribute('role', 'status');
        row.textContent = message;
        containerEl.appendChild(row);
        containerEl.style.display = 'block';
      };

      routingInternals._debounceSearch = (rawQuery: string) => {
        if (routingInternals._debounceTimeout) {
          clearTimeout(routingInternals._debounceTimeout);
        }
        routingSearchAbort?.abort();
        routingSearchAbort = null;
        const seq = ++routingSearchSeq;
        const trimmed = rawQuery.trim();
        if (!trimmed) {
          routingInternals._hideSuggestions?.();
          return;
        }

        renderRoutingSuggestionStatus('loading');

        const delay = routingInternals._option?.debounce ?? 240;
        routingInternals._debounceTimeout = setTimeout(async () => {
          const provider = routingInternals._option?.geoCodingProvider;
          if (!provider || seq !== routingSearchSeq || !isMountedRef.current) return;

          const controller = new AbortController();
          routingSearchAbort = controller;

          let viewbox: string | undefined;
          let proximity: [number, number] | undefined;
          if (isMapAlive(map)) {
            const bounds = map.getBounds();
            if (bounds) {
              viewbox = `${bounds.getWest()},${bounds.getNorth()},${bounds.getEast()},${bounds.getSouth()}`;
            }
            const center = map.getCenter();
            if (center) {
              proximity = [center.lng, center.lat];
            }
          }

          try {
            const results = await provider.search(
              trimmed,
              {
                language: useMapStore.getState().language,
                limit: routingInternals._option?.limit ?? 8,
                countries: routingInternals._option?.countries ?? 'vn',
                viewbox,
                proximity,
              },
              controller.signal,
            );
            if (
              controller.signal.aborted ||
              seq !== routingSearchSeq ||
              !isMountedRef.current
            ) {
              return;
            }
            if (Array.isArray(results) && results.length > 0) {
              routingInternals._renderSuggestions?.(results, trimmed);
            } else {
              renderRoutingSuggestionStatus('empty');
            }
          } catch {
            if (
              controller.signal.aborted ||
              seq !== routingSearchSeq ||
              !isMountedRef.current
            ) {
              return;
            }
            renderRoutingSuggestionStatus('empty');
          }
        }, delay);
      };
      const routingRenderer = routingInternals._renderer;
      const originalDrawRoute = routingRenderer?._drawRoute?.bind(routingRenderer);
      if (routingRenderer && originalDrawRoute) {
        routingRenderer._drawRoute = (routes: unknown) => {
          const targetMap = routingRenderer._map ?? map;
          const originalFitBounds = targetMap.fitBounds.bind(targetMap);
          targetMap.fitBounds = ((bounds, options) => {
            const viewportWidth =
              typeof window !== 'undefined' ? window.innerWidth : 1280;
            const panelOpen = useMapStore.getState().activeRightPanel !== 'none';
            let left = viewportWidth >= 1280 ? 470 : viewportWidth >= 1024 ? 380 : 32;
            let right = panelOpen && viewportWidth >= 1024 ? 450 : 48;
            const maxHorizontal = Math.floor(viewportWidth * 0.65);
            if (viewportWidth > 0 && left + right > maxHorizontal) {
              const scale = maxHorizontal / (left + right);
              left = Math.floor(left * scale);
              right = Math.floor(right * scale);
            }
            return originalFitBounds(bounds, {
              ...(options ?? {}),
              padding: { top: 80, bottom: 80, left, right },
              maxZoom: 15.5,
            });
          }) as wemapgl.Map['fitBounds'];
          try {
            return originalDrawRoute(routes);
          } finally {
            targetMap.fitBounds = originalFitBounds;
          }
        };
      }

      const originalRoutingMouseMove = routingRenderer?._onMouseMove;
      let routingSetCursor = false;
      const guardedRoutingMouseMove = (e: wemapgl.MapMouseEvent) => {
        if (useMapStore.getState().isSiteSelectionActive) {
          routingSetCursor = false;
          return;
        }
        const routeLayers = [ROUTING_LAYER_ID, ROUTING_ALT_LAYER_ID].filter((id) =>
          Boolean(map.getLayer(id)),
        );
        if (routeLayers.length === 0) {
          if (routingSetCursor) {
            map.getCanvas().style.cursor = '';
            routingSetCursor = false;
          }
          return;
        }
        const hits = map.queryRenderedFeatures(e.point, { layers: routeLayers });
        if (hits && hits.length > 0) {
          map.getCanvas().style.cursor = 'pointer';
          routingSetCursor = true;
        } else if (routingSetCursor) {
          map.getCanvas().style.cursor = '';
          routingSetCursor = false;
        }
      };
      if (routingRenderer && originalRoutingMouseMove) {
        map.off('mousemove', originalRoutingMouseMove);
        routingRenderer._onMouseMove = guardedRoutingMouseMove;
        map.on('mousemove', guardedRoutingMouseMove);
      }

      const originalRoutingMapClick = routingRenderer?._onMapClick;
      const guardedRoutingMapClick = (e: wemapgl.MapMouseEvent) => {
        if (useMapStore.getState().isSiteSelectionActive) return;
        originalRoutingMapClick?.(e);
      };
      if (routingRenderer && originalRoutingMapClick) {
        map.off('click', originalRoutingMapClick);
        routingRenderer._onMapClick = guardedRoutingMapClick;
        map.on('click', guardedRoutingMapClick);
      }

      const handleRoutingShow = () => useMapStore.getState().setRoutingOpen(true);
      const handleRoutingHide = () => {
        routingSearchAbort?.abort();
        routingSearchAbort = null;
        routingSearchSeq += 1;
        useMapStore.getState().setRoutingOpen(false);
        setShowNoOriginHint(false);
      };
      const handleRouteReady = () => {
        setShowNoOriginHint(false);
      };
      routing.on('show', handleRoutingShow);
      routing.on('hide', handleRoutingHide);
      routing.on('route:ready', handleRouteReady);

      const handleOriginInput = (e: Event) => {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          target.closest('.we-routing-container .input-fields .input-wrapper:first-child input')
        ) {
          setShowNoOriginHint(false);
        }
      };
      container.addEventListener('input', handleOriginInput);

      const styleSelector = new wemapgl.WeStyleSelector({
        selectedId: initialStyle.id,
        styleList: getAvailableStyles(useWeMap, origin),
      });
      // Wrap selectStyle so map.setStyle({ diff: false }) runs exactly once and syncs app theme
      const styleSelectorInternals = styleSelector as unknown as WeStyleSelectorInternals;
      styleSelectorInternals.selectStyle = (id: string) => {
        if (id === styleSelectorInternals._selectedId) return;
        styleSelectorInternals._selectedId = id;
        styleSelectorInternals.renderStyles?.();
        const selectedOption = styleSelectorInternals._styleList?.find(
          (item) => item.id === id,
        );
        const rawStyleUrl =
          selectedOption?.url || getWeMapStyleUrl(id, window.location.origin);
        const styleJsonUrl = styleSelectorInternals._formatUrl
          ? styleSelectorInternals._formatUrl(rawStyleUrl)
          : rawStyleUrl;
        const nextTheme: ThemeMode = selectedOption?.isDark ? 'dark' : 'light';
        if (useMapStore.getState().theme !== nextTheme) {
          lastThemeRef.current = nextTheme;
          useMapStore.getState().setTheme(nextTheme);
        }
        if (isMapAlive(map)) {
          map.setStyle(
            styleJsonUrl,
            { diff: false } as Parameters<wemapgl.Map['setStyle']>[1],
          );
        }
        styleSelectorInternals.fire?.('select', {
          styleId: id,
          styleUrl: styleJsonUrl,
        });
      };
      map.addControl(styleSelector, 'bottom-right');
      styleSelectorRef.current = styleSelector;

      // Localize hardcoded Vietnamese DOM inside WeRouting & WeStyleSelector
      const detachLocalizer = attachWeMapControlLocalizer(
        container,
        () => useMapStore.getState().language,
      );

      map.addControl(
        new wemapgl.GeolocateControl({
          positionOptions: { enableHighAccuracy: true },
          trackUserLocation: false,
          showUserLocation: true,
        }),
        'bottom-right',
      );
      map.addControl(new wemapgl.NavigationControl({ visualizePitch: true }), 'bottom-right');
      map.addControl(new wemapgl.FullscreenControl(), 'bottom-right');
      map.addControl(new wemapgl.ScaleControl({ unit: 'metric' }), 'bottom-left');

      // Re-hydrate all 6 layers + SiteBufferLayer + WeRouting route layers on every style switch
      const handleStyleLoad = () => {
        if (!isMountedRef.current) return;
        restoreWeRoutingLayers(map, routingRef.current);
        setStyleVersion((v) => v + 1);
      };

      const handleLoad = () => {
        if (!isMountedRef.current) return;
        hasLoadedOnceRef.current = true;
        setMapInstance(map);
        setIsLoaded(true);
        fitToBbox(map, ACTIVE_PROVINCE.bbox, {
          padding: 48,
          duration: 0,
          maxZoom: ACTIVE_PROVINCE.defaultZoom + 1.2,
        });
      };

      // Automatic single-shot fallback to CartoDB GL styles if initial WeMap proxy style/tile load fails
      const handleError = () => {
        if (
          !isMountedRef.current ||
          !useWeMapRef.current ||
          hasLoadedOnceRef.current ||
          fallbackTriggeredRef.current ||
          mapRef.current !== map ||
          Boolean((map as unknown as { _removed?: boolean })._removed)
        ) {
          return;
        }
        fallbackTriggeredRef.current = true;
        useWeMapRef.current = false;
        setWeMapProxyEnabled(false);
        const fallbackGeocoder = createHueRoutingGeocoderProvider(
          useMapStore.getState().language,
        );
        if (routingRef.current) {
          const fallbackRoutingInternals =
            routingRef.current as unknown as WeRoutingInternals;
          fallbackRoutingInternals.geoCodingProvider = fallbackGeocoder;
          if (fallbackRoutingInternals._option) {
            fallbackRoutingInternals._option.geoCodingProvider =
              fallbackGeocoder;
          }
        }
        const currentOrigin = window.location.origin;
        const fallbackTheme = lastThemeRef.current ?? useMapStore.getState().theme;
        const fallbackStyle = resolveMapStyle(fallbackTheme, false, currentOrigin);
        setUsingFallback(true);
        const selectorInternals = styleSelectorRef.current as unknown as WeStyleSelectorInternals | null;
        if (selectorInternals) {
          selectorInternals._styleList = getAvailableStyles(false, currentOrigin);
          selectorInternals._selectedId = fallbackStyle.id;
          selectorInternals.renderStyles?.();
        }
        try {
          map.setStyle(
            fallbackStyle.url,
            { diff: false } as Parameters<wemapgl.Map['setStyle']>[1],
          );
        } catch {
          // ignore if map was disposed mid-transition
        }
      };

      const reverseAborts = reverseAbortRef.current;

      const handleSiteClick = (e: wemapgl.MapMouseEvent) => {
        if (!useMapStore.getState().isSiteSelectionActive) return;

        const { lng, lat } = e.lngLat;
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

        const scoring = useSiteScoringStore.getState();
        const targetSlot: SiteSlot = scoring.isCompareMode
          ? scoring.activeCompareSlot
          : 'A';
        const requestId = ++clickSeqRef.current[targetSlot];
        const locale = useMapStore.getState().language;

        const prevSite = targetSlot === 'A' ? scoring.siteA : scoring.siteB;
        const prevAddress =
          targetSlot === 'A' ? { ...scoring.addressA } : { ...scoring.addressB };
        let scoringAborted = false;

        const restorePreviousAddress = () => {
          const latestScoring = useSiteScoringStore.getState();
          if (!prevSite) {
            const currentSite =
              targetSlot === 'A' ? latestScoring.siteA : latestScoring.siteB;
            if (!currentSite) {
              latestScoring.setSlotAddress(targetSlot, 'idle', null);
            }
            return;
          }
          latestScoring.setSlotAddress(
            targetSlot,
            prevAddress.status,
            prevAddress.text,
            prevSite.center,
          );
        };

        reverseAborts[targetSlot]?.abort();
        const controller = new AbortController();
        reverseAborts[targetSlot] = controller;

        // Track race between scoring and reverse geocoding so neither overwrites the other
        let resolvedReverse: {
          status: 'resolved' | 'fallback';
          address: string | null;
        } | null = null;

        scoring.setSlotAddress(targetSlot, 'loading', null);

        void evaluateSiteAtCoordinates([lng, lat], {
          weights: scoring.weights,
          locale,
          shouldCancel: () =>
            !isMountedRef.current ||
            requestId !== clickSeqRef.current[targetSlot] ||
            !useMapStore.getState().isSiteSelectionActive,
        })
          .then((result) => {
            if (!result) {
              scoringAborted = true;
              controller.abort();
              if (isMountedRef.current && requestId === clickSeqRef.current[targetSlot]) {
                restorePreviousAddress();
              }
              return;
            }
            if (!isMountedRef.current || requestId !== clickSeqRef.current[targetSlot]) {
              scoringAborted = true;
              controller.abort();
              return;
            }
            const latestScoring = useSiteScoringStore.getState();
            latestScoring.setSiteForSlot(targetSlot, result);
            if (resolvedReverse) {
              latestScoring.setSlotAddress(
                targetSlot,
                resolvedReverse.status,
                resolvedReverse.address,
                [lng, lat],
              );
            } else {
              latestScoring.setSlotAddress(targetSlot, 'loading', null, [lng, lat]);
            }
            if (
              latestScoring.isCompareMode &&
              targetSlot === 'A' &&
              !latestScoring.siteB
            ) {
              latestScoring.setActiveCompareSlot('B');
            }
          })
          .catch((err) => {
            scoringAborted = true;
            controller.abort();
            console.error('Failed to evaluate candidate site:', err);
            if (isMountedRef.current && requestId === clickSeqRef.current[targetSlot]) {
              restorePreviousAddress();
            }
          });

        void reverseGeocodeCoordinates([lng, lat], {
          language: locale,
          signal: controller.signal,
        })
          .then((rev) => {
            if (
              scoringAborted ||
              controller.signal.aborted ||
              !isMountedRef.current ||
              requestId !== clickSeqRef.current[targetSlot]
            ) {
              return;
            }
            resolvedReverse = rev;
            useSiteScoringStore
              .getState()
              .setSlotAddress(targetSlot, rev.status, rev.address, [lng, lat]);
          })
          .catch(() => {
            if (
              scoringAborted ||
              controller.signal.aborted ||
              !isMountedRef.current ||
              requestId !== clickSeqRef.current[targetSlot]
            ) {
              return;
            }
            resolvedReverse = { status: 'fallback', address: null };
            useSiteScoringStore
              .getState()
              .setSlotAddress(targetSlot, 'fallback', null, [lng, lat]);
          });
      };

      map.on('style.load', handleStyleLoad);
      map.on('load', handleLoad);
      map.on('error', handleError);
      map.on('click', handleSiteClick);

      teardown = () => {
        reverseAborts.A?.abort();
        reverseAborts.B?.abort();
        reverseAborts.A = null;
        reverseAborts.B = null;
        routingSearchAbort?.abort();
        routingSearchAbort = null;
        if (routingInternals._debounceTimeout) {
          clearTimeout(routingInternals._debounceTimeout);
        }
        placeMarkerRef.current?.remove();
        placeMarkerRef.current = null;
        detachLocalizer();
        container.removeEventListener('input', handleOriginInput);
        routing.off('show', handleRoutingShow);
        routing.off('hide', handleRoutingHide);
        routing.off('route:ready', handleRouteReady);
        if (routingRenderer && originalRoutingMouseMove) {
          map.off('mousemove', guardedRoutingMouseMove);
        }
        if (routingRenderer && originalRoutingMapClick) {
          map.off('click', guardedRoutingMapClick);
        }
        routingRef.current = null;
        styleSelectorRef.current = null;
        map.off('style.load', handleStyleLoad);
        map.off('load', handleLoad);
        map.off('error', handleError);
        map.off('click', handleSiteClick);
        map.remove();
        mapRef.current = null;
        setMapInstance(null);
        setIsLoaded(false);
      };
    })();

    return () => {
      cancelled = true;
      statusController.abort();
      teardown?.();
      teardown = null;
    };
  }, []);

  // Switch basemap style smoothly when app theme actually changes (never on initial hydration)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isLoaded || !isMapAlive(map)) return;
    if (!lastThemeRef.current || lastThemeRef.current === theme) return;
    lastThemeRef.current = theme;
    const nextStyle = resolveMapStyle(
      theme,
      useWeMapRef.current,
      window.location.origin,
    );
    const styleSelector = styleSelectorRef.current as unknown as WeStyleSelectorInternals | null;
    if (styleSelector) {
      styleSelector._selectedId = nextStyle.id;
      styleSelector.renderStyles?.();
    }
    map.setStyle(
      nextStyle.url,
      { diff: false } as Parameters<wemapgl.Map['setStyle']>[1],
    );
  }, [theme, isLoaded]);

  // Sync runtime VI ↔ EN language changes onto WeRouting controls
  useEffect(() => {
    if (!isLoaded) return;
    if (!lastLanguageRef.current || lastLanguageRef.current === language) return;
    lastLanguageRef.current = language;

    const nextGeocoderProvider = createHueRoutingGeocoderProvider(language);

    const routing = routingRef.current;
    if (routing) {
      try {
        const routingAny = routing as unknown as {
          _option?: { language?: string };
          geoCodingProvider?: ReturnType<typeof createHueRoutingGeocoderProvider>;
        };
        if (routingAny._option) {
          routingAny._option.language = language;
        }
        routingAny.geoCodingProvider = nextGeocoderProvider;
      } catch {
        // Ignore transient errors if WeRouting internals differ
      }
    }

    localizeWeMapControls(containerRef.current, language);
  }, [language, isLoaded]);

  // Temporary clean pin marker for external geocoded places
  useEffect(() => {
    placeMarkerRef.current?.remove();
    placeMarkerRef.current = null;
    const map = mapRef.current;
    if (
      !selectedEntity ||
      selectedEntity.type !== 'place' ||
      !map ||
      !isLoaded ||
      !isMapAlive(map)
    ) {
      return;
    }
    const marker = new wemapgl.Marker({ color: '#4f46e5' })
      .setLngLat(selectedEntity.coordinates)
      .addTo(map);
    placeMarkerRef.current = marker;
    return () => {
      marker.remove();
      if (placeMarkerRef.current === marker) {
        placeMarkerRef.current = null;
      }
    };
  }, [selectedEntity, isLoaded]);

  // Auto-collapse LayerControl when competing overlays crowd narrow viewports
  useEffect(() => {
    if (!hasRightPanel && !isRoutingOpen) return;
    if (typeof window === 'undefined') return;
    const width = window.innerWidth;
    if (width < 1280 || (isRoutingOpen && isRightPanelWide && width < 1536)) {
      setLayerControlCollapsed(true);
    }
  }, [hasRightPanel, isRoutingOpen, isRightPanelWide, setLayerControlCollapsed]);

  // Abort any in-flight reverse-geocode request when its site slot is cleared
  useEffect(() => {
    if (!hasSiteA && reverseAbortRef.current.A) {
      reverseAbortRef.current.A.abort();
      reverseAbortRef.current.A = null;
    }
    if (!hasSiteB && reverseAbortRef.current.B) {
      reverseAbortRef.current.B.abort();
      reverseAbortRef.current.B = null;
    }
  }, [hasSiteA, hasSiteB]);

  // Execute camera commands from Zustand using drawer-aware padding
  useEffect(() => {
    if (!cameraCommand || cameraCommand.id === lastCameraCmdIdRef.current) return;
    const map = mapRef.current;
    if (!map || !isLoaded || !isMapAlive(map)) return;

    lastCameraCmdIdRef.current = cameraCommand.id;
    const state = useMapStore.getState();
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const panelOpen = state.activeRightPanel !== 'none';
    const padding = getCameraPadding(panelOpen, viewportWidth, state.isRoutingOpen);

    if (cameraCommand.type === 'resetProvince') {
      resetToProvince(map, {
        duration: cameraCommand.duration ?? 900,
        padding,
      });
    } else if (cameraCommand.type === 'fitBounds' && cameraCommand.bbox) {
      fitToBbox(map, cameraCommand.bbox, {
        padding,
        duration: cameraCommand.duration ?? 850,
        pitch: cameraCommand.pitch,
        bearing: cameraCommand.bearing,
      });
    } else if (cameraCommand.type === 'flyTo' && cameraCommand.center) {
      flyToPoint(map, cameraCommand.center, cameraCommand.zoom ?? 14, {
        pitch: cameraCommand.pitch,
        bearing: cameraCommand.bearing,
        duration: cameraCommand.duration ?? 850,
        padding,
      });
    }

    clearCameraCommand();
  }, [cameraCommand, isLoaded, clearCameraCommand]);

  // Execute WeRouting commands from Zustand
  useEffect(() => {
    if (!routingCommand || routingCommand.id === lastRoutingCmdIdRef.current) return;
    const routing = routingRef.current;
    if (!routing || !isLoaded) return;

    lastRoutingCmdIdRef.current = routingCommand.id;

    if (routingCommand.type === 'open') {
      routing.show();
    } else if (routingCommand.type === 'close') {
      routing.hide();
      queueMicrotask(() => {
        if (isMountedRef.current) setShowNoOriginHint(false);
      });
    } else if (routingCommand.type === 'toggle') {
      if (useMapStore.getState().isRoutingOpen) {
        routing.hide();
      } else {
        routing.show();
      }
    } else if (routingCommand.type === 'route') {
      routing.show();
      if (routingCommand.origin && routingCommand.destination) {
        // Populate origin directly without invoking `_tryRoute()` twice
        const originLabel =
          routingCommand.origin.label ||
          `${routingCommand.origin.coords[0].toFixed(6)}, ${routingCommand.origin.coords[1].toFixed(6)}`;
        const originPoint: RoutingPointState = {
          state: 'selected',
          query: originLabel,
          coordinates: routingCommand.origin.coords,
        };
        const internals = routing as unknown as WeRoutingInternals;
        if (Array.isArray(internals._points)) {
          internals._points[0] = originPoint;
        } else {
          internals._from = originPoint;
        }
        const fromInput = internals._fromInput;
        if (fromInput && internals._ui?._syncInput) {
          internals._ui._syncInput(fromInput, originPoint);
        }
        internals._renderer?._updateMarker?.('from', originPoint);

        queueMicrotask(() => {
          if (isMountedRef.current) setShowNoOriginHint(false);
        });
        routing.setDestination(
          routingCommand.destination.coords,
          routingCommand.destination.label,
        );
      } else if (routingCommand.origin) {
        routing.setOrigin(routingCommand.origin.coords, routingCommand.origin.label);
        queueMicrotask(() => {
          if (isMountedRef.current) setShowNoOriginHint(false);
        });
      } else if (routingCommand.destination) {
        queueMicrotask(() => {
          if (isMountedRef.current && useMapStore.getState().isRoutingOpen) {
            setShowNoOriginHint(true);
          }
        });
        routing.setDestination(
          routingCommand.destination.coords,
          routingCommand.destination.label,
        );
      }
    }

    clearRoutingCommand();
  }, [routingCommand, isLoaded, clearRoutingCommand]);

  // Smoothly pitch to 48° when Ward Population 3D mode is active, flatten to 0° when leaving
  useEffect(() => {
    const is3dActive = showWardPopulation && populationRenderMode === '3d';
    const was3dActive = prev3dActiveRef.current;

    const map = mapRef.current;
    if (!map || !isLoaded || !isMapAlive(map)) return;

    prev3dActiveRef.current = is3dActive;

    if (is3dActive && !was3dActive) {
      map.easeTo({ pitch: 48, bearing: -15, duration: 700 });
    } else if (!is3dActive && was3dActive) {
      map.easeTo({ pitch: 0, bearing: 0, duration: 650 });
    }
  }, [showWardPopulation, populationRenderMode, isLoaded]);

  // Keep cursor synchronized with Site Selection Mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isLoaded || !isMapAlive(map)) return;
    map.getCanvas().style.cursor = isSiteSelectionActive ? 'crosshair' : '';
    if (isSiteSelectionActive) {
      void loadSiteScoringDatasets().catch((err) => {
        console.error('Failed to warm site scoring datasets:', err);
      });
    }
  }, [isSiteSelectionActive, isLoaded]);

  return (
    <div
      className="relative w-full h-full"
      data-drawer-open={hasRightPanel ? 'true' : undefined}
      data-right-panel-open={hasRightPanel ? 'true' : undefined}
      data-right-panel-wide={isRightPanelWide ? 'true' : undefined}
    >
      <div ref={containerRef} className="w-full h-full" />

      <WeMapProvider
        value={{
          map: mapInstance,
          styleVersion,
          isLoaded,
          usingFallback,
        }}
      >
        {/* Canonical Layer Stack (Z-Order enforced by WeMapContext.CANONICAL_LAYER_ORDER) */}
        {showProvinceBoundary && <ProvinceBoundaryLayer />}
        {showWardBoundaries && <WardBoundaryLayer />}
        {showWardPopulation && <WardPopulationLayer />}
        {showRoads && <RoadNetworkLayer />}
        {showPois && <PoiLayer />}
        {showCompanies && <CompanyLayer />}
        <SiteBufferLayer />
      </WeMapProvider>

      {/* Dismissible fallback notice when server-side WeMap proxy is unavailable or fails */}
      {usingFallback && !dismissFallbackNotice && (
        <div
          data-testid="wemap-fallback-notice"
          className={`absolute top-4 left-4 z-10 max-w-xs bg-amber-50/95 dark:bg-amber-950/90 backdrop-blur-md border border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-100 rounded-lg px-3 py-2 shadow-lg text-[11px] flex items-start gap-2 ${
            isRoutingOpen ? 'hidden lg:flex' : ''
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="font-bold text-[10px] uppercase tracking-wide text-amber-700 dark:text-amber-300">
              {t.wemap.fallbackBadge}
            </div>
            <p className="leading-snug mt-0.5 opacity-90">{t.wemap.fallbackNotice}</p>
          </div>
          <button
            type="button"
            onClick={() => setDismissFallbackNotice(true)}
            aria-label={t.wemap.dismiss}
            className="text-amber-600 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-100 p-0.5 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating Layer Control (Top-Right, shifts left when Right Workspace Dock is open) */}
      <div
        className={`absolute top-4 z-10 transition-all duration-200 ${
          hasRightPanel
            ? `hidden lg:block lg:right-[444px] ${
                isRightPanelWide ? 'xl:right-[524px]' : 'xl:right-[444px]'
              }`
            : 'right-3 lg:right-4 xl:right-4'
        }`}
      >
        <LayerControl />
      </div>

      {/* Dynamic Map Legend (Bottom-Left, clears ScaleControl and WeRouting) */}
      <div
        className={`absolute bottom-20 left-3 z-10 transition-all duration-200 ${
          isRoutingOpen
            ? 'hidden xl:block xl:left-[486px]'
            : hasRightPanel
              ? 'hidden sm:block'
              : ''
        }`}
      >
        <MapLegend />
      </div>

      {/* Dismissible hint when routing opens with destination only (no origin set) */}
      {showNoOriginHint && (
        <div
          className={`pointer-events-none absolute bottom-20 z-[18] flex justify-center px-3 transition-all duration-200 ${
            isRoutingOpen ? 'left-0 xl:left-[462px]' : 'left-0'
          } ${
            hasRightPanel
              ? `right-0 lg:right-[444px] ${
                  isRightPanelWide ? 'xl:right-[524px]' : 'xl:right-[444px]'
                }`
              : 'right-0'
          }`}
        >
          <div
            data-testid="routing-no-origin-hint"
            role="status"
            className="pointer-events-auto max-w-full bg-amber-50/95 dark:bg-amber-950/90 backdrop-blur-md border border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-100 rounded-full px-3.5 py-1.5 shadow-lg text-xs flex items-center gap-2"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate">{t.routing.noOriginHint}</span>
            <button
              type="button"
              onClick={() => setShowNoOriginHint(false)}
              aria-label={t.wemap.dismiss}
              className="text-amber-600 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-100 p-0.5 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Active Site Selection Banner */}
      {isSiteSelectionActive && (
        <div
          className={`pointer-events-none absolute top-16 sm:top-4 z-[18] flex justify-center px-3 transition-all duration-200 ${
            isRoutingOpen ? 'left-0 xl:left-[462px]' : 'left-0'
          } ${
            hasRightPanel
              ? isLayerControlCollapsed
                ? `right-0 lg:right-[444px] ${
                    isRightPanelWide ? 'xl:right-[524px]' : 'xl:right-[444px]'
                  }`
                : isRoutingOpen
                  ? `right-0 lg:right-[444px] ${
                      isRightPanelWide ? 'xl:right-[524px]' : 'xl:right-[444px]'
                    }`
                  : `right-0 lg:right-[732px] ${
                      isRightPanelWide ? 'xl:right-[812px]' : 'xl:right-[732px]'
                    }`
              : isLayerControlCollapsed
                ? 'right-0'
                : 'right-0 lg:right-[296px]'
          }`}
        >
          {isCompareMode ? (
            <div
              data-testid="site-compare-banner"
              className={`pointer-events-auto max-w-full text-white px-3 py-1.5 rounded-full shadow-lg text-xs sm:text-sm font-medium flex items-center gap-2 ${
                activeCompareSlot === 'A' ? 'bg-amber-600' : 'bg-violet-600'
              }`}
            >
              <div className="flex items-center gap-1 bg-black/20 rounded-full p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveCompareSlot('A')}
                  data-testid="site-compare-slot-a-pill"
                  className={`px-2 py-0.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                    activeCompareSlot === 'A'
                      ? 'bg-amber-400 text-zinc-950 shadow-sm'
                      : 'text-white/80 hover:text-white'
                  }`}
                >
                  A
                </button>
                <button
                  type="button"
                  onClick={() => setActiveCompareSlot('B')}
                  data-testid="site-compare-slot-b-pill"
                  className={`px-2 py-0.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                    activeCompareSlot === 'B'
                      ? 'bg-violet-300 text-zinc-950 shadow-sm'
                      : 'text-white/80 hover:text-white'
                  }`}
                >
                  B
                </button>
              </div>
              <span className="truncate">
                {activeCompareSlot === 'A' ? t.site.compareHintA : t.site.compareHintB}
              </span>
              <button
                type="button"
                onClick={() => setSiteSelectionActive(false)}
                className="bg-black/20 hover:bg-black/40 px-2.5 py-0.5 rounded-full text-xs cursor-pointer shrink-0"
              >
                {language === 'vi' ? 'Đóng' : 'Close'}
              </button>
            </div>
          ) : (
            <div
              data-testid="site-selection-banner"
              className="pointer-events-auto max-w-full bg-amber-500 text-white px-4 py-2 rounded-full shadow-lg text-xs sm:text-sm font-medium flex items-center gap-3"
            >
              <span className="truncate">{t.site.activeHint}</span>
              <button
                type="button"
                onClick={() => setSiteSelectionActive(false)}
                className="bg-black/20 hover:bg-black/40 px-2.5 py-0.5 rounded-full text-xs cursor-pointer shrink-0"
              >
                {language === 'vi' ? 'Đóng' : 'Close'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
