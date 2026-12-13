'use client';

import { Activity, Box, Layers2, Users } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { PopulationRenderMode } from './populationConstants';

interface PopulationControlCardProps {
  unitCount: number;
  onToggleRenderMode: (nextMode: PopulationRenderMode) => void;
}

/**
 * Compact Layer 2 display control card (2D/3D mode + Density/Population metric).
 * Color scale legend is intentionally centralized in MapLegend.tsx to avoid duplication.
 * Shifts smoothly beside DetailDrawer (on left-4) when a region is selected.
 */
export function PopulationControlCard({
  unitCount,
  onToggleRenderMode,
}: PopulationControlCardProps) {
  const { language } = useTranslation();

  const renderMode = useMapStore((s) => s.populationRenderMode);
  const metricMode = useMapStore((s) => s.populationMetricMode);
  const setMetricMode = useMapStore((s) => s.setPopulationMetricMode);
  const selectedRegion = useMapStore((s) => s.selectedRegion);
  const isCompareMode = useMapStore((s) => s.isCompareMode);

  const isDrawerOpen = Boolean(selectedRegion) && !isCompareMode;

  return (
    <div
      className={`absolute top-4 z-10 w-60 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md rounded-xl p-3 shadow-lg border border-zinc-200 dark:border-zinc-800 text-xs transition-all ${
        isDrawerOpen ? 'hidden lg:block lg:left-[420px]' : 'left-4'
      }`}
    >
      <div className="flex items-center justify-between pb-2 border-b border-zinc-200/80 dark:border-zinc-800">
        <div className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
          <Users className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span className="truncate">
            {language === 'vi' ? 'Trực Quan Dân Số (Lớp 2)' : 'Population View (Layer 2)'}
          </span>
        </div>
        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50 shrink-0">
          {renderMode.toUpperCase()}
        </span>
      </div>

      {/* 2D Choropleth vs 3D Extrusion Toggle */}
      <div className="grid grid-cols-2 gap-1.5 mt-2.5">
        <button
          type="button"
          aria-pressed={renderMode === '2d'}
          onClick={() => onToggleRenderMode('2d')}
          className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg font-medium whitespace-nowrap transition-all cursor-pointer ${
            renderMode === '2d'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70'
          }`}
        >
          <Layers2 className="w-3.5 h-3.5 shrink-0" />
          <span>{language === 'vi' ? '2D Phẳng' : '2D Flat'}</span>
        </button>
        <button
          type="button"
          aria-pressed={renderMode === '3d'}
          onClick={() => onToggleRenderMode('3d')}
          className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg font-medium whitespace-nowrap transition-all cursor-pointer ${
            renderMode === '3d'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70'
          }`}
        >
          <Box className="w-3.5 h-3.5 shrink-0" />
          <span>{language === 'vi' ? '3D Khối' : '3D Extrude'}</span>
        </button>
      </div>

      {/* Metric Toggle: Density vs Total Population */}
      <div className="grid grid-cols-2 gap-1.5 mt-2">
        <button
          type="button"
          aria-pressed={metricMode === 'density'}
          onClick={() => setMetricMode('density')}
          className={`flex items-center justify-center gap-1 py-1 px-2 rounded-lg text-[11px] font-medium border transition-all cursor-pointer ${
            metricMode === 'density'
              ? 'border-orange-400 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300'
              : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
          }`}
        >
          <Activity className="w-3 h-3 shrink-0" />
          <span>{language === 'vi' ? 'Mật độ' : 'Density'}</span>
        </button>
        <button
          type="button"
          aria-pressed={metricMode === 'population'}
          onClick={() => setMetricMode('population')}
          className={`flex items-center justify-center gap-1 py-1 px-2 rounded-lg text-[11px] font-medium border transition-all cursor-pointer ${
            metricMode === 'population'
              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
              : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
          }`}
        >
          <Users className="w-3 h-3 shrink-0" />
          <span>{language === 'vi' ? 'Quy mô dân số' : 'Population'}</span>
        </button>
      </div>

      <div className="flex items-center justify-between mt-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800 text-[10px] text-zinc-400 dark:text-zinc-500">
        <span>
          {language === 'vi' ? 'Nhấp vào vùng để xem chi tiết' : 'Click a region to inspect'}
        </span>
        <span className="font-mono shrink-0 ml-1">{unitCount}</span>
      </div>
    </div>
  );
}
