'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import wemapgl from 'wemap-gl-js';
import 'wemap-gl-js/dist/wemap-gl.css';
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
  createGeocoderProvider,
  getAvailableStyles,
  getWeMapAccessToken,
  hasWeMapToken,
  resolveMapStyle,
} from '@/lib/wemap/config';
import { reverseGeocodeCoordinates } from '@/lib/wemap/reverseGeocode';
import { createRoutingProvider } from '@/lib/wemap/routing';
import { useMapStore } from '@/store/useMapStore';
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
import { isMapAlive, WeMapProvider } from './WeMapContext';

const ROUTING_SOURCE_ID = 'wemap-routing';
const ROUTING_LAYER_ID = 'wemap-route-line';
const ROUTING_ALT_LAYER_ID = 'wemap-route-line-alt';

type WeRoutingInstance = InstanceType<typeof wemapgl.WeRouting>;
type WeRoutingGeocoderOption = NonNullable<
  ConstructorParameters<typeof wemapgl.WeRouting>[0]['geocoder']
>;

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
      map.addLayer({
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
      map.addLayer({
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
  const geocoderRef = useRef<InstanceType<typeof wemapgl.WeGeocoder> | null>(null);
  const routingRef = useRef<WeRoutingInstance | null>(null);
  const isMountedRef = useRef(true);
  const clickSeqRef = useRef<{ A: number; B: number }>({ A: 0, B: 0 });
  const reverseAbortRef = useRef<{
    A: AbortController | null;
    B: AbortController | null;
  }>({ A: null, B: null });
  const didMountThemeRef = useRef(false);
  const lastThemeRef = useRef<string | null>(null);
  const didMountLanguageRef = useRef(false);
  const lastLanguageRef = useRef<string | null>(null);
  const prev3dActiveRef = useRef(false);
  const lastCameraCmdIdRef = useRef<number | null>(null);
  const lastRoutingCmdIdRef = useRef<number | null>(null);

  const [mapInstance, setMapInstance] = useState<wemapgl.Map | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [styleVersion, setStyleVersion] = useState(0);
  const [usingFallback] = useState(() => !hasWeMapToken());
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
  const isCompareMode = useSiteScoringStore((s) => s.isCompareMode);
  const activeCompareSlot = useSiteScoringStore((s) => s.activeCompareSlot);
  const setActiveCompareSlot = useSiteScoringStore((s) => s.setActiveCompareSlot);
  const hasSiteA = useSiteScoringStore((s) => s.siteA !== null);
  const hasSiteB = useSiteScoringStore((s) => s.siteB !== null);

  const { t } = useTranslation();

  // Track mount lifecycle
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Initialize WeMap GL JS instance once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const token = getWeMapAccessToken();
    const useWeMap = token.length > 0;
    const initialTheme = useMapStore.getState().theme;
    const initialLang = useMapStore.getState().language;
    const initialStyle = resolveMapStyle(initialTheme, useWeMap);

    const map = new wemapgl.Map({
      container,
      style: initialStyle.url,
      center: ACTIVE_PROVINCE.center,
      zoom: ACTIVE_PROVINCE.defaultZoom,
      ...(useWeMap ? { accessToken: token } : {}),
    });

    mapRef.current = map;

    // Attach WeMap plugins & standard controls
    const geocoder = new wemapgl.WeGeocoder({
      provider: createGeocoderProvider(initialLang),
      language: initialLang,
      placeholder:
        initialLang === 'vi'
          ? 'Tìm địa điểm, địa chỉ...'
          : 'Search places, addresses...',
      zoom: 14,
      flyTo: true,
      countries: 'vn',
      minLength: 3,
      debounce: 350,
      ...(useWeMap ? { apiKey: token } : {}),
    });
    map.addControl(geocoder, 'top-left');
    geocoderRef.current = geocoder;

    // Guard WeGeoCoder map-click handler so Site Selection clicks do not trigger reverse-geocode popups
    const originalOnMapClick = (
      geocoder as unknown as { _onMapClick?: (e: wemapgl.MapMouseEvent) => void }
    )._onMapClick;
    const guardedGeocoderClick = (e: wemapgl.MapMouseEvent) => {
      if (useMapStore.getState().isSiteSelectionActive) return;
      originalOnMapClick?.(e);
    };
    if (originalOnMapClick) {
      map.off('click', originalOnMapClick);
      map.on('click', guardedGeocoderClick);
    }

    const routing = new wemapgl.WeRouting({
      position: 'top-left',
      units: 'metric',
      profile: 'driving',
      alternatives: true,
      language: initialLang,
      provider: createRoutingProvider(() => useMapStore.getState().language),
      geoCodingProvider: createGeocoderProvider(initialLang),
      geocoder: geocoder as unknown as WeRoutingGeocoderOption,
      ...(useWeMap ? { apiKey: token } : {}),
    });
    map.addControl(routing, 'top-left');
    routingRef.current = routing;
    useMapStore.getState().setRoutingOpen(false);

    const handleRoutingShow = () => useMapStore.getState().setRoutingOpen(true);
    const handleRoutingHide = () => {
      useMapStore.getState().setRoutingOpen(false);
      setShowNoOriginHint(false);
    };
    routing.on('show', handleRoutingShow);
    routing.on('hide', handleRoutingHide);

    const styleSelector = new wemapgl.WeStyleSelector({
      selectedId: initialStyle.id,
      styleList: getAvailableStyles(useWeMap),
      ...(useWeMap ? { apiKey: token } : {}),
    });
    styleSelector.on('select', (evt: unknown) => {
      const payload = evt as { styleId?: string; styleUrl?: string } | undefined;
      if (payload?.styleUrl && isMapAlive(map)) {
        map.setStyle(
          payload.styleUrl,
          { diff: false } as Parameters<wemapgl.Map['setStyle']>[1],
        );
      }
    });
    map.addControl(styleSelector, 'bottom-right');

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
      setMapInstance(map);
      setIsLoaded(true);
      fitToBbox(map, ACTIVE_PROVINCE.bbox, {
        padding: 48,
        duration: 0,
        maxZoom: ACTIVE_PROVINCE.defaultZoom + 1.2,
      });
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
          if (!result) return;
          if (!isMountedRef.current || requestId !== clickSeqRef.current[targetSlot]) {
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
          console.error('Failed to evaluate candidate site:', err);
        });

      void reverseGeocodeCoordinates([lng, lat], {
        language: locale,
        signal: controller.signal,
      })
        .then((rev) => {
          if (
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
    map.on('click', handleSiteClick);

    return () => {
      reverseAborts.A?.abort();
      reverseAborts.B?.abort();
      reverseAborts.A = null;
      reverseAborts.B = null;
      routing.off('show', handleRoutingShow);
      routing.off('hide', handleRoutingHide);
      routingRef.current = null;
      geocoderRef.current = null;
      if (originalOnMapClick) {
        map.off('click', guardedGeocoderClick);
      }
      map.off('style.load', handleStyleLoad);
      map.off('load', handleLoad);
      map.off('click', handleSiteClick);
      map.remove();
      mapRef.current = null;
      setMapInstance(null);
      setIsLoaded(false);
    };
  }, []);

  // Switch basemap style smoothly when app theme actually changes (never on initial load)
  useEffect(() => {
    if (!didMountThemeRef.current) {
      didMountThemeRef.current = true;
      lastThemeRef.current = theme;
      return;
    }
    if (lastThemeRef.current === theme) return;
    const map = mapRef.current;
    if (!map || !isLoaded || !isMapAlive(map)) return;
    lastThemeRef.current = theme;
    const nextStyle = resolveMapStyle(theme, hasWeMapToken());
    map.setStyle(
      nextStyle.url,
      { diff: false } as Parameters<wemapgl.Map['setStyle']>[1],
    );
  }, [theme, isLoaded]);

  // Sync runtime VI ↔ EN language changes onto WeRouting and WeGeocoder controls
  useEffect(() => {
    if (!didMountLanguageRef.current) {
      didMountLanguageRef.current = true;
      lastLanguageRef.current = language;
      return;
    }
    if (lastLanguageRef.current === language || !isLoaded) return;
    lastLanguageRef.current = language;

    const nextGeocoderProvider = createGeocoderProvider(language);

    const routing = routingRef.current;
    if (routing) {
      try {
        const routingAny = routing as unknown as {
          _option?: { language?: string };
          geoCodingProvider?: ReturnType<typeof createGeocoderProvider>;
        };
        if (routingAny._option) {
          routingAny._option.language = language;
        }
        routingAny.geoCodingProvider = nextGeocoderProvider;
      } catch {
        // Ignore transient errors if WeRouting internals differ
      }
    }

    const geocoder = geocoderRef.current;
    if (geocoder) {
      try {
        const geocoderAny = geocoder as unknown as {
          _option?: { language?: string; placeholder?: string };
          provider?: ReturnType<typeof createGeocoderProvider>;
          _input?: HTMLInputElement;
        };
        if (geocoderAny._option) {
          geocoderAny._option.language = language;
        }
        if ('provider' in geocoderAny) {
          geocoderAny.provider = nextGeocoderProvider;
        }
        const nextPlaceholder =
          language === 'vi'
            ? 'Tìm địa điểm, địa chỉ...'
            : 'Search places, addresses...';
        if (geocoderAny._option) {
          geocoderAny._option.placeholder = nextPlaceholder;
        }
        if (geocoderAny._input) {
          geocoderAny._input.placeholder = nextPlaceholder;
        }
      } catch {
        // Ignore transient errors if WeGeocoder internals differ
      }
    }
  }, [language, isLoaded]);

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
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const hasDrawer = Boolean(useMapStore.getState().selectedEntity);
    const padding = getCameraPadding(hasDrawer, viewportWidth);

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
      if (routingCommand.origin) {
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
      }
      if (routingCommand.destination) {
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
    prev3dActiveRef.current = is3dActive;

    const map = mapRef.current;
    if (!map || !isLoaded || !isMapAlive(map)) return;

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
    <div className="relative w-full h-full">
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

      {/* Dismissible fallback notice when NEXT_PUBLIC_WEMAP_ACCESS_TOKEN is missing */}
      {usingFallback && !dismissFallbackNotice && (
        <div
          data-testid="wemap-fallback-notice"
          className="absolute top-16 left-4 z-10 max-w-xs bg-amber-50/95 dark:bg-amber-950/90 backdrop-blur-md border border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-100 rounded-lg px-3 py-2 shadow-lg text-[11px] flex items-start gap-2"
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

      {/* Floating Layer Control (Top-Right) */}
      <div className="absolute top-4 right-4 z-10">
        <LayerControl />
      </div>

      {/* Dynamic Map Legend (Bottom-Left) */}
      <div className="absolute bottom-10 left-4 z-10 transition-all">
        <MapLegend />
      </div>

      {/* Dismissible hint when routing opens with destination only (no origin set) */}
      {showNoOriginHint && (
        <div
          data-testid="routing-no-origin-hint"
          role="status"
          className="absolute bottom-24 left-1/2 -translate-x-1/2 z-20 max-w-md bg-amber-50/95 dark:bg-amber-950/90 backdrop-blur-md border border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-100 rounded-full px-3.5 py-1.5 shadow-lg text-xs flex items-center gap-2"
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
      )}

      {/* Active Site Selection Banner */}
      {isSiteSelectionActive && (
        isCompareMode ? (
          <div
            data-testid="site-compare-banner"
            className={`absolute top-4 left-1/2 -translate-x-1/2 z-20 text-white px-3 py-1.5 rounded-full shadow-lg text-xs sm:text-sm font-medium flex items-center gap-2 transition-colors ${
              activeCompareSlot === 'A' ? 'bg-amber-600' : 'bg-violet-600'
            }`}
          >
            <div className="flex items-center gap-1 bg-black/20 rounded-full p-0.5">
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
            <span className="max-w-[260px] sm:max-w-none truncate">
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
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 bg-amber-500 text-white px-4 py-2 rounded-full shadow-lg text-sm font-medium flex items-center gap-3">
            <span>{t.site.activeHint}</span>
            <button
              type="button"
              onClick={() => setSiteSelectionActive(false)}
              className="bg-black/20 hover:bg-black/40 px-2.5 py-0.5 rounded-full text-xs cursor-pointer"
            >
              {language === 'vi' ? 'Đóng' : 'Close'}
            </button>
          </div>
        )
      )}
    </div>
  );
}
