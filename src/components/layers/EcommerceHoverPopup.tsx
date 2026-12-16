'use client';

import { useEffect, useRef, useState } from 'react';
import { Popup, useMap } from 'react-map-gl/maplibre';
import type { MapLayerMouseEvent } from 'maplibre-gl';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { getLocalizedRegionName } from '@/lib/i18n/boundaryTranslations';
import { formatMetricValue, getMetricValue } from '@/lib/ecommerceData';
import type {
  EcommerceMetric,
  EcommerceMetricKey,
  RegionProperties,
} from '@/types/market';

interface HoveredRegion {
  longitude: number;
  latitude: number;
  name: string;
  nameEn?: string;
  valueText: string;
}

interface EcommerceHoverPopupProps {
  layerId: string;
  recordsByCode: Record<string, EcommerceMetric>;
  activeEcommerceMetric: EcommerceMetricKey;
}

/**
 * Isolated hover tooltip controller for Layer 3 (E-Commerce & EBI).
 * Keeping mousemove state here prevents re-rendering the parent EcommerceLayer
 * <Source>/<Layer> tree on every cursor movement.
 */
export function EcommerceHoverPopup({
  layerId,
  recordsByCode,
  activeEcommerceMetric,
}: EcommerceHoverPopupProps) {
  const { current: mapRef } = useMap();
  const { language } = useTranslation();

  const [hovered, setHovered] = useState<HoveredRegion | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const pendingHoverRef = useRef<HoveredRegion | null>(null);

  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map) return;

    const cancelPendingFrame = () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      pendingHoverRef.current = null;
    };

    const scheduleHoverUpdate = (next: HoveredRegion) => {
      pendingHoverRef.current = next;
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (pendingHoverRef.current) {
          setHovered(pendingHoverRef.current);
        }
      });
    };

    const handleMouseMove = (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      if (!feature) {
        cancelPendingFrame();
        setHovered(null);
        return;
      }

      const siteMode = useMapStore.getState().isSiteSelectionActive;
      map.getCanvas().style.cursor = siteMode ? 'crosshair' : 'pointer';
      if (siteMode) {
        cancelPendingFrame();
        setHovered(null);
        return;
      }

      const props = (feature.properties ?? {}) as Partial<RegionProperties>;
      const code = props.code ?? '';
      const record = recordsByCode[code];
      const val = getMetricValue(record, activeEcommerceMetric);
      scheduleHoverUpdate({
        longitude: e.lngLat.lng,
        latitude: e.lngLat.lat,
        name: props.name ?? code,
        ...(typeof props.nameEn === 'string' && props.nameEn
          ? { nameEn: props.nameEn }
          : {}),
        valueText: formatMetricValue(val, activeEcommerceMetric, language),
      });
    };

    const handleMouseLeave = () => {
      cancelPendingFrame();
      map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
        ? 'crosshair'
        : '';
      setHovered(null);
    };

    map.on('mousemove', layerId, handleMouseMove);
    map.on('mouseleave', layerId, handleMouseLeave);

    return () => {
      cancelPendingFrame();
      map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
        ? 'crosshair'
        : '';
      map.off('mousemove', layerId, handleMouseMove);
      map.off('mouseleave', layerId, handleMouseLeave);
    };
  }, [mapRef, layerId, recordsByCode, activeEcommerceMetric, language]);

  if (!hovered) return null;

  return (
    <Popup
      longitude={hovered.longitude}
      latitude={hovered.latitude}
      closeButton={false}
      closeOnClick={false}
      anchor="bottom"
      offset={10}
      maxWidth="none"
      className="gis-map-popup gis-map-popup-hover z-30"
    >
      <div className="rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 shadow-lg px-3 py-2 text-xs">
        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
          {getLocalizedRegionName(hovered, language)}
        </div>
        <div className="text-zinc-600 dark:text-zinc-400">{hovered.valueText}</div>
      </div>
    </Popup>
  );
}
