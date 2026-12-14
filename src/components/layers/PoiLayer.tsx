'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Layer, Popup, Source, useMap } from 'react-map-gl/maplibre';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import { Building2, MapPin, Package, Store, Target, Truck, X } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { loadCachedPois, loadSiteScoringDatasets } from '@/lib/siteDataCache';
import { analyzeSiteBuffer } from '@/lib/spatial';
import { siteTranslations } from '@/lib/i18n/siteTranslations';
import { SITE_EVALUATION_RADIUS_KM } from '@/types/site-selection';
import {
  POI_CLUSTER_LAYER_ID,
  POI_LOGISTICS_LAYER_ID,
  POI_RETAIL_LAYER_ID,
} from '@/lib/mapInteractions';
import type { PoiCategory, PoiProperties } from '@/types/market';

const POI_SOURCE_ID = 'pois-source';
const CLUSTER_LAYER_ID = POI_CLUSTER_LAYER_ID;
const CLUSTER_COUNT_LAYER_ID = 'poi-cluster-count';
const LOGISTICS_LAYER_ID = POI_LOGISTICS_LAYER_ID;
const RETAIL_LAYER_ID = POI_RETAIL_LAYER_ID;

const LOGISTICS_CATEGORIES: PoiCategory[] = [
  'warehouse',
  'post_office',
  'logistics_hub',
];
const RETAIL_CATEGORIES: PoiCategory[] = ['mall', 'supermarket'];

const POI_ICON_IDS: Record<PoiCategory, string> = {
  warehouse: 'poi-icon-warehouse',
  post_office: 'poi-icon-post_office',
  logistics_hub: 'poi-icon-logistics_hub',
  mall: 'poi-icon-mall',
  supermarket: 'poi-icon-supermarket',
};

const POI_ICON_COLORS: Record<PoiCategory, { bg: string; ring: string }> = {
  warehouse: { bg: '#dc2626', ring: '#fecaca' },
  post_office: { bg: '#f97316', ring: '#fed7aa' },
  logistics_hub: { bg: '#ea580c', ring: '#ffedd5' },
  mall: { bg: '#2563eb', ring: '#bfdbfe' },
  supermarket: { bg: '#7c3aed', ring: '#ddd6fe' },
};

interface SelectedPoiPopup {
  lngLat: [number, number];
  properties: PoiProperties;
}

function createCategoryIconImageData(category: PoiCategory): ImageData | null {
  if (typeof document === 'undefined') return null;
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const { bg, ring } = POI_ICON_COLORS[category];
  const cx = size / 2;
  const cy = size / 2;

  // Outer drop halo + white border + colored badge
  ctx.beginPath();
  ctx.arc(cx, cy, 20, 0, Math.PI * 2);
  ctx.fillStyle = ring;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 17, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 14.5, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();

  // Crisp white category glyph
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (category === 'warehouse') {
    // Warehouse roof + box
    ctx.beginPath();
    ctx.moveTo(15, 22);
    ctx.lineTo(24, 15);
    ctx.lineTo(33, 22);
    ctx.lineTo(33, 32);
    ctx.lineTo(15, 32);
    ctx.closePath();
    ctx.stroke();
    ctx.fillRect(21, 25, 6, 7);
  } else if (category === 'post_office') {
    // Envelope
    ctx.strokeRect(15.5, 18.5, 17, 11.5);
    ctx.beginPath();
    ctx.moveTo(15.5, 19);
    ctx.lineTo(24, 25);
    ctx.lineTo(32.5, 19);
    ctx.stroke();
  } else if (category === 'logistics_hub') {
    // Hub nodes / truck diamond
    ctx.beginPath();
    ctx.moveTo(24, 15.5);
    ctx.lineTo(32.5, 24);
    ctx.lineTo(24, 32.5);
    ctx.lineTo(15.5, 24);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(24, 24, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (category === 'mall') {
    // Shopping bag
    ctx.strokeRect(17, 20, 14, 12.5);
    ctx.beginPath();
    ctx.arc(24, 20, 4, Math.PI, 0);
    ctx.stroke();
  } else {
    // Supermarket basket / cart
    ctx.beginPath();
    ctx.moveTo(15, 18);
    ctx.lineTo(18.5, 18);
    ctx.lineTo(20.5, 28);
    ctx.lineTo(31, 28);
    ctx.lineTo(33, 21);
    ctx.lineTo(19, 21);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(21.5, 31.5, 1.6, 0, Math.PI * 2);
    ctx.arc(29.5, 31.5, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  return ctx.getImageData(0, 0, size, size);
}

function ensurePoiIcons(map: ReturnType<typeof useMap>['current']): void {
  if (!map) return;
  const nativeMap = map.getMap();
  (Object.keys(POI_ICON_IDS) as PoiCategory[]).forEach((category) => {
    const iconId = POI_ICON_IDS[category];
    if (!nativeMap.hasImage(iconId)) {
      const imageData = createCategoryIconImageData(category);
      if (imageData) {
        nativeMap.addImage(iconId, imageData, { pixelRatio: 2 });
      }
    }
  });
}

function isLogisticsCategory(category: PoiCategory): boolean {
  return LOGISTICS_CATEGORIES.includes(category);
}

function CategoryIcon({ category }: { category: PoiCategory }) {
  if (category === 'warehouse') return <Package className="w-3.5 h-3.5" />;
  if (category === 'post_office') return <MapPin className="w-3.5 h-3.5" />;
  if (category === 'logistics_hub') return <Truck className="w-3.5 h-3.5" />;
  if (category === 'mall') return <Building2 className="w-3.5 h-3.5" />;
  return <Store className="w-3.5 h-3.5" />;
}

/**
 * =============================================================================
 * LAYER 4: Logistics Infrastructure & Retail POIs
 * Features:
 * 1. Clustered Point rendering from offline OSM PBF extract (pois.geojson)
 * 2. Distinct Logistics vs. Retail symbols & color coding
 * 3. Smooth cluster click expansion & rich POI detail popup
 * =============================================================================
 */
export function PoiLayer() {
  const { current: mapRef } = useMap();
  const isMountedRef = useRef(true);
  const language = useMapStore((s) => s.language);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);
  const setSiteSelectionActive = useMapStore((s) => s.setSiteSelectionActive);

  const [pois, setPois] = useState<GeoJSON.FeatureCollection | null>(null);
  const [selectedPoi, setSelectedPoi] = useState<SelectedPoiPopup | null>(null);

  const st = siteTranslations[language] ?? siteTranslations.vi;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadCachedPois()
      .then((data) => {
        if (active && data) setPois(data);
      })
      .catch((err) => console.error('Failed to load POIs:', err));
    return () => {
      active = false;
    };
  }, []);

  // Register and preserve crisp category icons across Light/Dark mapStyle reloads
  useEffect(() => {
    if (!mapRef) return;
    const nativeMap = mapRef.getMap();
    ensurePoiIcons(mapRef);

    const handleStyleLoad = () => ensurePoiIcons(mapRef);
    const handleMissingImage = (e: { id: string }) => {
      const matchedCategory = (Object.keys(POI_ICON_IDS) as PoiCategory[]).find(
        (cat) => POI_ICON_IDS[cat] === e.id
      );
      if (matchedCategory && !nativeMap.hasImage(e.id)) {
        const imageData = createCategoryIconImageData(matchedCategory);
        if (imageData) {
          nativeMap.addImage(e.id, imageData, { pixelRatio: 2 });
        }
      }
    };

    nativeMap.on('style.load', handleStyleLoad);
    nativeMap.on('styleimagemissing', handleMissingImage);
    return () => {
      nativeMap.off('style.load', handleStyleLoad);
      nativeMap.off('styleimagemissing', handleMissingImage);
    };
  }, [mapRef]);

  // Cluster expansion & POI click popup interactions (disabled during Site Selection Mode)
  useEffect(() => {
    if (!mapRef || !pois) return;
    let disposed = false;
    const nativeMap = mapRef.getMap();
    const interactiveLayers = [
      CLUSTER_LAYER_ID,
      LOGISTICS_LAYER_ID,
      RETAIL_LAYER_ID,
    ];

    const handleClusterClick = async (e: MapLayerMouseEvent) => {
      if (useMapStore.getState().isSiteSelectionActive) return;
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== 'Point') return;
      const clusterId = feature.properties?.cluster_id as number | undefined;
      if (clusterId === undefined) return;

      const source = nativeMap.getSource(POI_SOURCE_ID) as
        | GeoJSONSource
        | undefined;
      if (!source || typeof source.getClusterExpansionZoom !== 'function') return;

      try {
        const zoom = await source.getClusterExpansionZoom(clusterId);
        if (disposed) return;
        const [lng, lat] = feature.geometry.coordinates as [number, number];
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
        nativeMap.easeTo({
          center: [lng, lat],
          zoom: Math.min(zoom + 0.5, 17),
          duration: 500,
        });
      } catch {
        // Ignore transient cluster query failures during zoom animation
      }
    };

    const handlePoiClick = (e: MapLayerMouseEvent) => {
      if (useMapStore.getState().isSiteSelectionActive) return;
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== 'Point') return;

      const props = feature.properties as unknown as Partial<PoiProperties> | undefined;
      if (!props?.id || !props?.name || !props?.category) return;
      if (!(props.category in POI_ICON_IDS)) return;

      const [lng, lat] = feature.geometry.coordinates as [number, number];
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
      setSelectedPoi({
        lngLat: [lng, lat],
        properties: {
          id: String(props.id),
          name: String(props.name),
          category: props.category,
          brand: props.brand ? String(props.brand) : undefined,
          address: String(props.address ?? ''),
          regionCode: String(props.regionCode ?? ''),
        },
      });
    };

    const handleMouseEnter = () => {
      if (!useMapStore.getState().isSiteSelectionActive) {
        nativeMap.getCanvas().style.cursor = 'pointer';
      }
    };

    const handleMouseLeave = () => {
      if (!useMapStore.getState().isSiteSelectionActive) {
        nativeMap.getCanvas().style.cursor = '';
      }
    };

    nativeMap.on('click', CLUSTER_LAYER_ID, handleClusterClick);
    nativeMap.on('click', LOGISTICS_LAYER_ID, handlePoiClick);
    nativeMap.on('click', RETAIL_LAYER_ID, handlePoiClick);

    interactiveLayers.forEach((layerId) => {
      nativeMap.on('mouseenter', layerId, handleMouseEnter);
      nativeMap.on('mouseleave', layerId, handleMouseLeave);
    });

    return () => {
      disposed = true;
      nativeMap.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
        ? 'crosshair'
        : '';
      nativeMap.off('click', CLUSTER_LAYER_ID, handleClusterClick);
      nativeMap.off('click', LOGISTICS_LAYER_ID, handlePoiClick);
      nativeMap.off('click', RETAIL_LAYER_ID, handlePoiClick);
      interactiveLayers.forEach((layerId) => {
        nativeMap.off('mouseenter', layerId, handleMouseEnter);
        nativeMap.off('mouseleave', layerId, handleMouseLeave);
      });
    };
  }, [mapRef, pois]);

  // Dismiss POI popup on outside map click or Escape key
  useEffect(() => {
    if (!selectedPoi || !mapRef) return;
    const nativeMap = mapRef.getMap();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedPoi(null);
      }
    };

    const handleMapClick = (e: MapLayerMouseEvent) => {
      const existingPoiLayers = [LOGISTICS_LAYER_ID, RETAIL_LAYER_ID].filter((id) =>
        Boolean(nativeMap.getLayer(id))
      );
      if (existingPoiLayers.length > 0) {
        const hits = nativeMap.queryRenderedFeatures(e.point, {
          layers: existingPoiLayers,
        });
        if (hits.length > 0) return;
      }
      setSelectedPoi(null);
    };

    window.addEventListener('keydown', handleKeyDown);
    nativeMap.on('click', handleMapClick);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      nativeMap.off('click', handleMapClick);
    };
  }, [selectedPoi, mapRef]);

  const handleEvaluateAtPoi = async (coords: [number, number]) => {
    try {
      const datasets = await loadSiteScoringDatasets();
      if (!isMountedRef.current) return;
      const latestWeights = useSiteScoringStore.getState().weights;
      const latestLanguage = useMapStore.getState().language;

      const result = analyzeSiteBuffer(
        coords,
        SITE_EVALUATION_RADIUS_KM,
        datasets.poisGeoJson ?? pois,
        {
          demographics: datasets.demographics,
          ecommerce: datasets.ecommerce,
          boundaries: datasets.boundaries,
          weights: latestWeights,
          locale: latestLanguage,
        }
      );
      useSiteScoringStore.getState().setDetailedResult(result);
      setSiteSelectionActive(true);
      setSelectedPoi(null);
    } catch (err) {
      console.error('Failed to evaluate site at POI:', err);
    }
  };

  if (!pois) return null;

  return (
    <>
      <Source
        id={POI_SOURCE_ID}
        type="geojson"
        data={pois}
        cluster={true}
        clusterMaxZoom={14}
        clusterRadius={50}
      >
        {/* Clustered circles */}
        <Layer
          id={CLUSTER_LAYER_ID}
          type="circle"
          filter={['has', 'point_count']}
          paint={{
            'circle-color': [
              'step',
              ['get', 'point_count'],
              '#f59e0b',
              10,
              '#ea580c',
              50,
              '#dc2626',
            ],
            'circle-radius': [
              'step',
              ['get', 'point_count'],
              16,
              10,
              22,
              50,
              28,
            ],
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff',
            'circle-opacity': 0.92,
          }}
        />

        {/* Cluster count labels */}
        <Layer
          id={CLUSTER_COUNT_LAYER_ID}
          type="symbol"
          filter={['has', 'point_count']}
          layout={{
            'text-field': ['get', 'point_count_abbreviated'],
            'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
            'text-size': 12,
            'text-allow-overlap': true,
          }}
          paint={{
            'text-color': '#ffffff',
          }}
        />

        {/* Unclustered Logistics Infrastructure (warehouse, post_office, logistics_hub) */}
        <Layer
          id={LOGISTICS_LAYER_ID}
          type="symbol"
          filter={[
            'all',
            ['!', ['has', 'point_count']],
            ['in', ['get', 'category'], ['literal', LOGISTICS_CATEGORIES]],
          ]}
          layout={{
            'icon-image': [
              'match',
              ['get', 'category'],
              'warehouse',
              POI_ICON_IDS.warehouse,
              'post_office',
              POI_ICON_IDS.post_office,
              POI_ICON_IDS.logistics_hub,
            ],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.72, 15, 0.96],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          }}
        />

        {/* Unclustered Retail Competitors (mall, supermarket) */}
        <Layer
          id={RETAIL_LAYER_ID}
          type="symbol"
          filter={[
            'all',
            ['!', ['has', 'point_count']],
            ['in', ['get', 'category'], ['literal', RETAIL_CATEGORIES]],
          ]}
          layout={{
            'icon-image': [
              'match',
              ['get', 'category'],
              'mall',
              POI_ICON_IDS.mall,
              POI_ICON_IDS.supermarket,
            ],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.72, 15, 0.96],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          }}
        />
      </Source>

      {selectedPoi && !isSiteSelectionActive && (
        <Popup
          longitude={selectedPoi.lngLat[0]}
          latitude={selectedPoi.lngLat[1]}
          anchor="bottom"
          offset={14}
          maxWidth="none"
          closeButton={false}
          closeOnClick={false}
          onClose={() => setSelectedPoi(null)}
          className="gis-map-popup poi-detail-popup z-30"
        >
          <div className="w-64 rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 shadow-xl p-3 space-y-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    isLogisticsCategory(selectedPoi.properties.category)
                      ? 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
                      : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                  }`}
                >
                  <CategoryIcon category={selectedPoi.properties.category} />
                  {st.poiPopup.categories[selectedPoi.properties.category]}
                </span>
                {selectedPoi.properties.brand && (
                  <span className="px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[10px] font-medium">
                    {selectedPoi.properties.brand}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedPoi(null)}
                aria-label="Close"
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <h4 className="font-bold text-sm leading-snug text-zinc-900 dark:text-zinc-100">
              {selectedPoi.properties.name}
            </h4>

            <div className="space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
              <p>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {st.poiPopup.address}:{' '}
                </span>
                {selectedPoi.properties.address}
              </p>
              <p className="flex items-center justify-between">
                <span>
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    {st.poiPopup.regionCode}:{' '}
                  </span>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800">
                    {selectedPoi.properties.regionCode}
                  </span>
                </span>
                <span className="text-[10px] text-zinc-400">
                  {selectedPoi.lngLat[1].toFixed(4)}, {selectedPoi.lngLat[0].toFixed(4)}
                </span>
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleEvaluateAtPoi(selectedPoi.lngLat)}
              className="w-full py-1.5 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-semibold text-[11px] flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              <Target className="w-3.5 h-3.5" />
              <span>{st.poiPopup.evaluateHere}</span>
            </button>
          </div>
        </Popup>
      )}
    </>
  );
}
