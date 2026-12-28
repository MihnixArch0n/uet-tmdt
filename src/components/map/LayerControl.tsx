'use client';

import React, { useEffect, useRef } from 'react';
import {
  Activity,
  Box,
  Building2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Landmark,
  Layers,
  Layers2,
  Map as MapIcon,
  MapPin,
  Route,
  Users,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { useMapStore } from '@/store/useMapStore';
import type { LayerKey } from '@/types/market';

interface LayerItemDef {
  key: LayerKey;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
}

const ADMIN_POPULATION_LAYERS: LayerItemDef[] = [
  { key: 'provinceBoundary', icon: Landmark, color: 'text-sky-600 dark:text-sky-400' },
  { key: 'wardBoundaries', icon: MapIcon, color: 'text-indigo-600 dark:text-indigo-400' },
  { key: 'wardPopulation', icon: Users, color: 'text-emerald-600 dark:text-emerald-400' },
];

const INFRA_BUSINESS_LAYERS: LayerItemDef[] = [
  { key: 'roads', icon: Route, color: 'text-red-500 dark:text-red-400' },
  { key: 'pois', icon: MapPin, color: 'text-amber-500 dark:text-amber-400' },
  { key: 'companies', icon: Building2, color: 'text-violet-600 dark:text-violet-400' },
];

const ALL_LAYER_KEYS: LayerKey[] = [
  ...ADMIN_POPULATION_LAYERS.map((l) => l.key),
  ...INFRA_BUSINESS_LAYERS.map((l) => l.key),
];

export function LayerControl() {
  const isCollapsed = useMapStore((s) => s.isLayerControlCollapsed);
  const setLayerControlCollapsed = useMapStore((s) => s.setLayerControlCollapsed);
  const didInitCollapseRef = useRef(false);

  useEffect(() => {
    if (didInitCollapseRef.current) return;
    didInitCollapseRef.current = true;
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setLayerControlCollapsed(true);
    }
  }, [setLayerControlCollapsed]);

  const layers = useMapStore((s) => s.layers);
  const layerCounts = useMapStore((s) => s.layerCounts);
  const toggleLayer = useMapStore((s) => s.toggleLayer);
  const setLayer = useMapStore((s) => s.setLayer);
  const populationRenderMode = useMapStore((s) => s.populationRenderMode);
  const setPopulationRenderMode = useMapStore((s) => s.setPopulationRenderMode);
  const populationMetricMode = useMapStore((s) => s.populationMetricMode);
  const setPopulationMetricMode = useMapStore((s) => s.setPopulationMetricMode);
  const { t, language } = useTranslation();

  const collapseLabel = isCollapsed
    ? language === 'vi'
      ? 'Mở rộng bảng lớp dữ liệu'
      : 'Expand map layers panel'
    : language === 'vi'
    ? 'Thu gọn bảng lớp dữ liệu'
    : 'Collapse map layers panel';

  const group1Title =
    language === 'vi' ? 'Hành chính & Dân số' : 'Admin & Population';
  const group2Title =
    language === 'vi' ? 'Hạ tầng, POI & Doanh nghiệp' : 'Roads, POI & Business';

  const renderItem = (item: LayerItemDef) => {
    const Icon = item.icon;
    const isChecked = layers[item.key];
    const count = layerCounts[item.key];
    const meta = t.layers.items[item.key];

    return (
      <div key={item.key}>
        <label
          title={meta.description}
          className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-colors ${
            isChecked
              ? 'bg-zinc-100/90 dark:bg-zinc-800/80'
              : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40 text-zinc-400'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <input
              type="checkbox"
              data-testid={`layer-toggle-${item.key}`}
              checked={isChecked}
              onChange={() => toggleLayer(item.key)}
              className="rounded border-zinc-300 dark:border-zinc-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
            />
            <Icon className={`w-3.5 h-3.5 shrink-0 ${isChecked ? item.color : 'text-zinc-400'}`} />
            <span
              className={`font-medium text-xs truncate ${
                isChecked
                  ? 'text-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {meta.label}
            </span>
          </div>
          {typeof count === 'number' && (
            <span
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums shrink-0 ${
                isChecked
                  ? 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700'
                  : 'text-zinc-400'
              }`}
            >
              {count}
            </span>
          )}
        </label>

        {item.key === 'wardPopulation' && isChecked && (
          <div
            data-testid="population-layer-controls"
            className="mt-1.5 ml-5 pl-2 border-l-2 border-emerald-400/60 space-y-1.5 pb-1"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                {t.layers.populationModeLabel}
              </span>
              <span className="text-[10px] font-semibold px-1.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50">
                {populationRenderMode.toUpperCase()}
              </span>
            </div>

            {/* 2D vs 3D */}
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                aria-pressed={populationRenderMode === '2d'}
                onClick={() => setPopulationRenderMode('2d')}
                className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                  populationRenderMode === '2d'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70'
                }`}
              >
                <Layers2 className="w-3 h-3 shrink-0" />
                <span>{language === 'vi' ? '2D Phẳng' : '2D Flat'}</span>
              </button>
              <button
                type="button"
                aria-pressed={populationRenderMode === '3d'}
                onClick={() => setPopulationRenderMode('3d')}
                className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                  populationRenderMode === '3d'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70'
                }`}
              >
                <Box className="w-3 h-3 shrink-0" />
                <span>{language === 'vi' ? '3D Khối' : '3D Extrude'}</span>
              </button>
            </div>

            {/* Density vs Population */}
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                aria-pressed={populationMetricMode === 'density'}
                onClick={() => setPopulationMetricMode('density')}
                className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium border transition-all cursor-pointer ${
                  populationMetricMode === 'density'
                    ? 'border-orange-400 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300'
                    : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                }`}
              >
                <Activity className="w-3 h-3 shrink-0" />
                <span>{language === 'vi' ? 'Mật độ' : 'Density'}</span>
              </button>
              <button
                type="button"
                aria-pressed={populationMetricMode === 'population'}
                onClick={() => setPopulationMetricMode('population')}
                className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium border transition-all cursor-pointer ${
                  populationMetricMode === 'population'
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                }`}
              >
                <Users className="w-3 h-3 shrink-0" />
                <span>{language === 'vi' ? 'Dân số' : 'Population'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      data-testid="layer-control"
      className="bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-xl p-3 shadow-xl border border-zinc-200 dark:border-zinc-800 w-[272px] text-sm transition-colors"
    >
      <div
        className={`flex items-center justify-between gap-2 font-semibold text-zinc-900 dark:text-zinc-100 ${
          isCollapsed ? '' : 'pb-2 border-b border-zinc-200 dark:border-zinc-800'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-indigo-500 shrink-0" />
          <span className="truncate text-xs font-bold">{t.layers.title}</span>
        </div>
        <button
          type="button"
          onClick={() => setLayerControlCollapsed(!isCollapsed)}
          aria-expanded={!isCollapsed}
          aria-label={collapseLabel}
          title={collapseLabel}
          className="p-1 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
        >
          {isCollapsed ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronUp className="w-4 h-4" />
          )}
        </button>
      </div>

      {!isCollapsed && (
        <div className="space-y-2.5 mt-2 max-h-[calc(100vh-19rem)] overflow-y-auto pr-0.5">
          {/* Quick Actions */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => ALL_LAYER_KEYS.forEach((k) => setLayer(k, true))}
              className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-md text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700/80 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              <Eye className="w-3 h-3" />
              <span>{t.layers.showAll}</span>
            </button>
            <button
              type="button"
              onClick={() => ALL_LAYER_KEYS.forEach((k) => setLayer(k, false))}
              className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-md text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700/80 text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              <EyeOff className="w-3 h-3" />
              <span>{t.layers.hideAll}</span>
            </button>
          </div>

          {/* Group 1: Administrative & Population */}
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-1">
              {group1Title}
            </div>
            {ADMIN_POPULATION_LAYERS.map(renderItem)}
          </div>

          {/* Group 2: Infrastructure, POI & Business */}
          <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-1">
              {group2Title}
            </div>
            {INFRA_BUSINESS_LAYERS.map(renderItem)}
          </div>
        </div>
      )}
    </div>
  );
}
