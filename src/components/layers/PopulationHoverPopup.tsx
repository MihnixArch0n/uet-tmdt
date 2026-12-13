'use client';

import { useEffect, useRef, useState } from 'react';
import { Popup, useMap } from 'react-map-gl/maplibre';
import type { MapLayerMouseEvent } from 'maplibre-gl';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  DataProvenance,
  DemographicRecord,
  formatCount,
  formatPercent,
  getMissingDataLabel,
  getProvenanceLabel,
  isFiniteNumber,
  resolveDemographicProvenance,
} from '@/components/analytics/demographicHelpers';
import { parseAdminLevel, POPULATION_SOURCE_ID } from './populationConstants';

interface HoverInfo {
  longitude: number;
  latitude: number;
  name: string;
  code: string;
  population: number | null;
  density: number | null;
  urbanizationRate: number | null;
  provenance: DataProvenance;
}

interface PopulationHoverPopupProps {
  activeLayerId: string;
  demoByCode: Map<string, DemographicRecord>;
}

/**
 * Isolated hover tooltip & feature-state controller for Layer 2.
 * Keeping mousemove state here prevents 60-120Hz re-renders of the parent
 * PopulationLayer <Source>/<Layer> tree while smoothly positioning a MapLibre <Popup>.
 */
export function PopulationHoverPopup({ activeLayerId, demoByCode }: PopulationHoverPopupProps) {
  const { current: mapRef } = useMap();
  const { language } = useTranslation();

  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const hoveredFeatureIdRef = useRef<string | number | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const pendingHoverRef = useRef<HoverInfo | null>(null);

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

    const setHoverFeatureState = (featureId: string | number, hover: boolean) => {
      if (!map.getSource(POPULATION_SOURCE_ID)) return;
      try {
        map.setFeatureState(
          { source: POPULATION_SOURCE_ID, id: featureId },
          { hover }
        );
      } catch {
        // Ignore transient MapLibre feature-state errors during style/source swaps
      }
    };

    const clearHoverState = () => {
      cancelPendingFrame();
      if (hoveredFeatureIdRef.current !== null) {
        setHoverFeatureState(hoveredFeatureIdRef.current, false);
        hoveredFeatureIdRef.current = null;
      }
      map.getCanvas().style.cursor = useMapStore.getState().isSiteSelectionActive
        ? 'crosshair'
        : '';
      setHoverInfo(null);
    };

    const scheduleHoverUpdate = (next: HoverInfo) => {
      pendingHoverRef.current = next;
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (pendingHoverRef.current) {
          setHoverInfo(pendingHoverRef.current);
        }
      });
    };

    const handleMouseMove = (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      if (!feature) {
        clearHoverState();
        return;
      }

      const siteMode = useMapStore.getState().isSiteSelectionActive;
      map.getCanvas().style.cursor = siteMode ? 'crosshair' : 'pointer';

      if (hoveredFeatureIdRef.current !== null && hoveredFeatureIdRef.current !== feature.id) {
        setHoverFeatureState(hoveredFeatureIdRef.current, false);
      }

      if (feature.id !== undefined) {
        hoveredFeatureIdRef.current = feature.id;
        setHoverFeatureState(feature.id, true);
      }

      if (siteMode) {
        cancelPendingFrame();
        setHoverInfo(null);
        return;
      }

      const props = feature.properties ?? {};
      const code = String(props.code ?? '');
      const record = demoByCode.get(code) ?? null;
      const level = parseAdminLevel(props.level);

      scheduleHoverUpdate({
        longitude: e.lngLat.lng,
        latitude: e.lngLat.lat,
        name: String(props.name ?? code),
        code,
        population: isFiniteNumber(record?.population) ? record.population : null,
        density: isFiniteNumber(record?.density) ? record.density : null,
        urbanizationRate: isFiniteNumber(record?.urbanizationRate)
          ? record.urbanizationRate
          : null,
        provenance: resolveDemographicProvenance(record, level),
      });
    };

    const handleMouseLeave = () => {
      clearHoverState();
    };

    map.on('mousemove', activeLayerId, handleMouseMove);
    map.on('mouseleave', activeLayerId, handleMouseLeave);

    return () => {
      map.off('mousemove', activeLayerId, handleMouseMove);
      map.off('mouseleave', activeLayerId, handleMouseLeave);
      clearHoverState();
    };
  }, [mapRef, activeLayerId, demoByCode]);

  if (!hoverInfo) return null;

  const missingLabel = getMissingDataLabel(language);

  return (
    <Popup
      longitude={hoverInfo.longitude}
      latitude={hoverInfo.latitude}
      closeButton={false}
      closeOnClick={false}
      anchor="bottom"
      offset={12}
      className="z-30"
    >
      <div className="w-56 text-xs text-zinc-900">
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-200">
          <span className="font-semibold text-zinc-900 truncate">{hoverInfo.name}</span>
          <span className="text-[10px] font-mono text-zinc-500 shrink-0">{hoverInfo.code}</span>
        </div>
        <div className="mt-1.5 space-y-1 text-[11px]">
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">
              {language === 'vi' ? 'Dân số:' : 'Population:'}
            </span>
            <span className="font-semibold text-zinc-900">
              {formatCount(hoverInfo.population, language)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">
              {language === 'vi' ? 'Mật độ:' : 'Density:'}
            </span>
            <span className="font-semibold text-orange-600">
              {hoverInfo.density !== null
                ? `${formatCount(hoverInfo.density, language)} ${
                    language === 'vi' ? 'ng/km²' : 'ppl/km²'
                  }`
                : missingLabel}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">
              {language === 'vi' ? 'Đô thị hóa:' : 'Urbanization:'}
            </span>
            <span className="font-semibold text-emerald-600">
              {formatPercent(hoverInfo.urbanizationRate, language)}
            </span>
          </div>
          <div className="pt-1 mt-1 border-t border-zinc-200 flex items-center justify-between">
            <span className="text-[10px] text-zinc-500">
              {language === 'vi' ? 'Nguồn:' : 'Source:'}
            </span>
            <span
              className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                hoverInfo.provenance === 'official'
                  ? 'bg-emerald-50 text-emerald-700'
                  : hoverInfo.provenance === 'estimated'
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-zinc-100 text-zinc-600'
              }`}
            >
              {getProvenanceLabel(hoverInfo.provenance, language)}
            </span>
          </div>
        </div>
      </div>
    </Popup>
  );
}
