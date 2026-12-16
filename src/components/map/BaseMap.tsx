'use client';

import React, { useEffect, useRef, useState } from 'react';
import Map, { MapRef } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import { setWorkerUrl } from 'maplibre-gl';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { LayerControl } from './LayerControl';
import { MapLegend } from './MapLegend';
import { BoundaryLayer } from '../layers/BoundaryLayer';
import { PopulationLayer } from '../layers/PopulationLayer';
import { EcommerceLayer } from '../layers/EcommerceLayer';
import { PoiLayer } from '../layers/PoiLayer';
import { SiteBufferLayer } from '../layers/SiteBufferLayer';
import { resolveRegionBbox } from '@/lib/boundaries';
import {
  COUNTRY_DEFAULT_CENTER,
  COUNTRY_DEFAULT_ZOOM,
  ZERO_PADDING,
  executeRegionCamera,
  getCameraPadding,
} from '@/lib/camera';
import { loadSiteScoringDatasets } from '@/lib/siteDataCache';
import { evaluateSiteAtCoordinates } from '@/lib/siteEvaluation';

const MAP_STYLE_LIGHT =
  'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
const MAP_STYLE_DARK =
  'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

if (typeof window !== 'undefined') {
  setWorkerUrl(
    new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).toString()
  );
}

export default function BaseMap() {
  const mapRef = useRef<MapRef>(null);
  const isMountedRef = useRef(true);
  const clickSeqRef = useRef(0);

  // Uncontrolled Map viewport (synced to Zustand onMoveEnd to avoid 60fps re-renders)
  const [initialViewState] = useState(() => useMapStore.getState().viewState);
  const setViewState = useMapStore((s) => s.setViewState);
  const cameraCommand = useMapStore((s) => s.cameraCommand);
  const showBoundary = useMapStore((s) => s.layers.boundary);
  const showDemographics = useMapStore((s) => s.layers.demographics);
  const showEcommerce = useMapStore((s) => s.layers.ecommerce);
  const showPois = useMapStore((s) => s.layers.pois);
  const theme = useMapStore((s) => s.theme);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSiteSelectionActive = useMapStore((s) => s.setSiteSelectionActive);
  const selectedRegion = useMapStore((s) => s.selectedRegion);
  const isCompareMode = useMapStore((s) => s.isCompareMode);

  const isDrawerOpen = Boolean(selectedRegion && !isCompareMode);
  const wasDemographicsRef = useRef(showDemographics);
  const lastCameraSeqRef = useRef(0);
  const cameraHandledThisCommitRef = useRef(false);

  const { t } = useTranslation();

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Execute unified, bbox-aware, drawer-padded camera commands smoothly
  useEffect(() => {
    if (!cameraCommand || cameraCommand.seq === lastCameraSeqRef.current) return;
    lastCameraSeqRef.current = cameraCommand.seq;
    cameraHandledThisCommitRef.current = true;

    const map = mapRef.current?.getMap();
    if (!map) return;

    const shouldFlatten = !useMapStore.getState().layers.demographics;

    if (cameraCommand.kind === 'reset') {
      map.flyTo({
        center: COUNTRY_DEFAULT_CENTER,
        zoom: COUNTRY_DEFAULT_ZOOM,
        padding: ZERO_PADDING,
        duration: cameraCommand.duration ?? 750,
        essential: true,
        ...(shouldFlatten ? { pitch: 0, bearing: 0 } : {}),
      });
      return;
    }

    let cancelled = false;
    const run = async () => {
      const resolvedBbox =
        cameraCommand.bbox ??
        (cameraCommand.code
          ? await resolveRegionBbox({
              code: cameraCommand.code,
              level: cameraCommand.level,
              parentCode: cameraCommand.parentCode,
              bbox: cameraCommand.bbox,
            })
          : undefined);

      if (cancelled || !isMountedRef.current) return;

      const activeMap = mapRef.current?.getMap();
      if (!activeMap) return;

      const {
        selectedRegion: activeRegion,
        isCompareMode: activeCompare,
        layers: activeLayers,
      } = useMapStore.getState();
      const hasLeftDrawer = Boolean(activeRegion && !activeCompare);
      const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const padding = getCameraPadding(hasLeftDrawer, viewportWidth);

      executeRegionCamera(
        activeMap,
        {
          level: cameraCommand.level,
          center: cameraCommand.center,
          bbox: resolvedBbox,
          areaKm2: cameraCommand.areaKm2,
          maxZoom: cameraCommand.maxZoom,
          preserveCloserZoom: cameraCommand.preserveCloserZoom,
          duration: cameraCommand.duration,
          flatten3d: !activeLayers.demographics,
        },
        padding
      );
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [cameraCommand]);

  // Smoothly flatten 3D camera when leaving the demographics layer without a concurrent cameraCommand
  useEffect(() => {
    const wasActive = wasDemographicsRef.current;
    wasDemographicsRef.current = showDemographics;

    if (cameraHandledThisCommitRef.current || !wasActive || showDemographics) return;

    const map = mapRef.current?.getMap();
    if (map) {
      if (Math.abs(map.getPitch()) > 0.01 || Math.abs(map.getBearing()) > 0.01) {
        map.easeTo({ pitch: 0, bearing: 0, duration: 650 });
      }
    } else {
      const { pitch, bearing } = useMapStore.getState().viewState;
      if (pitch !== 0 || bearing !== 0) {
        setViewState({ pitch: 0, bearing: 0 });
      }
    }
  }, [showDemographics, setViewState]);

  useEffect(() => {
    cameraHandledThisCommitRef.current = false;
  });

  // Warm cached scoring datasets as soon as Site Selection Mode is activated
  useEffect(() => {
    if (isSiteSelectionActive) {
      void loadSiteScoringDatasets().catch((err) => {
        console.error('Failed to warm site scoring datasets:', err);
      });
    }
  }, [isSiteSelectionActive]);

  const handleMapClick = async (e: { lngLat: { lng: number; lat: number } }) => {
    if (!useMapStore.getState().isSiteSelectionActive) return;

    const { lng, lat } = e.lngLat;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

    const requestId = ++clickSeqRef.current;
    try {
      const result = await evaluateSiteAtCoordinates([lng, lat], {
        weights: useSiteScoringStore.getState().weights,
        locale: useMapStore.getState().language,
        shouldCancel: () =>
          !isMountedRef.current ||
          requestId !== clickSeqRef.current ||
          !useMapStore.getState().isSiteSelectionActive,
      });
      if (!result) return;

      useSiteScoringStore.getState().setDetailedResult(result);
    } catch (err) {
      console.error('Failed to evaluate candidate site:', err);
    }
  };

  const currentMapStyle = theme === 'dark' ? MAP_STYLE_DARK : MAP_STYLE_LIGHT;

  return (
    <div className="relative w-full h-full">
      <Map
        ref={mapRef}
        initialViewState={initialViewState}
        onMoveEnd={(evt) => setViewState(evt.viewState)}
        mapStyle={currentMapStyle}
        style={{ width: '100%', height: '100%' }}
        cursor={isSiteSelectionActive ? 'crosshair' : undefined}
        onClick={(e) => {
          void handleMapClick(e);
        }}
      >
        {/* Layer 1: Administrative Boundaries (Member 2) */}
        {showBoundary && <BoundaryLayer />}

        {/* Layer 2: Population & Demographics (Member 3) */}
        {showDemographics && <PopulationLayer />}

        {/* Layer 3: Purchasing Power & EBI (Member 4) */}
        {showEcommerce && <EcommerceLayer />}

        {/* Layer 4: Logistics POIs & Retail Hubs (Member 5) */}
        {showPois && <PoiLayer />}

        {/* 3-Concentric-Ring Site Evaluation Overlay */}
        <SiteBufferLayer />
      </Map>

      {/* Floating Layer Control on Top-Right */}
      <div className="absolute top-4 right-4 z-10">
        <LayerControl />
      </div>

      {/* Map Legend on Bottom-Left (shifts beside DetailDrawer when open) */}
      <div
        className={`absolute bottom-6 z-10 transition-all ${
          isDrawerOpen ? 'hidden lg:block lg:left-[432px]' : 'left-4'
        }`}
      >
        <MapLegend />
      </div>

      {/* Active Site Selection Banner */}
      {isSiteSelectionActive && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 bg-amber-500 text-white px-4 py-2 rounded-full shadow-lg text-sm font-medium flex items-center gap-3">
          <span>{t.siteSelection.clickPrompt}</span>
          <button
            type="button"
            onClick={() => setSiteSelectionActive(false)}
            className="bg-black/20 hover:bg-black/40 px-2 py-0.5 rounded-full text-xs cursor-pointer"
          >
            {t.siteSelection.close}
          </button>
        </div>
      )}
    </div>
  );
}
