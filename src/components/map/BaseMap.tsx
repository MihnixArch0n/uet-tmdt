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
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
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

export default function BaseMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<wemapgl.Map | null>(null);
  const isMountedRef = useRef(true);
  const clickSeqRef = useRef(0);
  const didMountThemeRef = useRef(false);
  const lastThemeRef = useRef<string | null>(null);
  const prev3dActiveRef = useRef(false);
  const lastCameraCmdIdRef = useRef<number | null>(null);

  const [mapInstance, setMapInstance] = useState<wemapgl.Map | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [styleVersion, setStyleVersion] = useState(0);
  const [usingFallback] = useState(() => !hasWeMapToken());
  const [dismissFallbackNotice, setDismissFallbackNotice] = useState(false);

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
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSiteSelectionActive = useMapStore((s) => s.setSiteSelectionActive);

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

    map.addControl(new wemapgl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new wemapgl.FullscreenControl(), 'bottom-right');
    map.addControl(new wemapgl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    // Re-hydrate all 6 layers + SiteBufferLayer on every style switch
    const handleStyleLoad = () => {
      if (!isMountedRef.current) return;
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

    const handleSiteClick = (e: wemapgl.MapMouseEvent) => {
      if (!useMapStore.getState().isSiteSelectionActive) return;

      const { lng, lat } = e.lngLat;
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

      const requestId = ++clickSeqRef.current;
      void evaluateSiteAtCoordinates([lng, lat], {
        weights: useSiteScoringStore.getState().weights,
        locale: useMapStore.getState().language,
        shouldCancel: () =>
          !isMountedRef.current ||
          requestId !== clickSeqRef.current ||
          !useMapStore.getState().isSiteSelectionActive,
      })
        .then((result) => {
          if (!result) return;
          useSiteScoringStore.getState().setDetailedResult(result);
        })
        .catch((err) => {
          console.error('Failed to evaluate candidate site:', err);
        });
    };

    map.on('style.load', handleStyleLoad);
    map.on('load', handleLoad);
    map.on('click', handleSiteClick);

    return () => {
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

      {/* Active Site Selection Banner */}
      {isSiteSelectionActive && (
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
      )}
    </div>
  );
}
