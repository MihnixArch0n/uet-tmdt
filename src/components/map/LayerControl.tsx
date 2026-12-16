'use client';

import React, { useState } from 'react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { EcommerceMetricKey } from '@/types/market';
import {
  Activity,
  Box,
  ChevronDown,
  ChevronUp,
  Layers,
  Layers2,
  MapPin,
  ShoppingBag,
  Users,
} from 'lucide-react';

export function LayerControl() {
  const [isCollapsed, setIsCollapsed] = useState(false);

  const layers = useMapStore((s) => s.layers);
  const toggleLayer = useMapStore((s) => s.toggleLayer);
  const activeEcommerceMetric = useMapStore((s) => s.activeEcommerceMetric);
  const setActiveEcommerceMetric = useMapStore((s) => s.setActiveEcommerceMetric);
  const populationRenderMode = useMapStore((s) => s.populationRenderMode);
  const setPopulationRenderMode = useMapStore((s) => s.setPopulationRenderMode);
  const populationMetricMode = useMapStore((s) => s.populationMetricMode);
  const setPopulationMetricMode = useMapStore((s) => s.setPopulationMetricMode);
  const { t, language } = useTranslation();

  const baseLayerItems = [
    {
      key: 'boundary' as const,
      label: t.layers.boundary,
      icon: Layers,
      color: 'text-blue-500',
    },
    {
      key: 'demographics' as const,
      label: t.layers.demographics,
      icon: Users,
      color: 'text-emerald-500',
    },
    {
      key: 'ecommerce' as const,
      label: t.layers.ecommerce,
      icon: ShoppingBag,
      color: 'text-amber-500',
    },
  ];

  const overlayLayerItems = [
    {
      key: 'pois' as const,
      label: t.layers.pois,
      icon: MapPin,
      color: 'text-rose-500',
    },
  ];

  const metricOptions: Array<{ key: EcommerceMetricKey; label: string }> = [
    { key: 'ebiScore', label: t.ecommerceMetrics.ebiScore },
    { key: 'avgMonthlyIncome', label: t.ecommerceMetrics.avgMonthlyIncome },
    { key: 'totalRetailSales', label: t.ecommerceMetrics.totalRetailSales },
  ];

  const collapseLabel = isCollapsed
    ? language === 'vi'
      ? 'Mở rộng bảng lớp dữ liệu'
      : 'Expand map layers panel'
    : language === 'vi'
    ? 'Thu gọn bảng lớp dữ liệu'
    : 'Collapse map layers panel';

  return (
    <div className="bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-xl p-3 shadow-xl border border-zinc-200 dark:border-zinc-800 w-64 text-sm transition-colors">
      <div
        className={`flex items-center justify-between gap-2 font-semibold text-zinc-900 dark:text-zinc-100 ${
          isCollapsed ? '' : 'pb-2 border-b border-zinc-200 dark:border-zinc-800'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-indigo-500 shrink-0" />
          <span className="truncate">{t.layers.panelTitle}</span>
        </div>
        <button
          type="button"
          onClick={() => setIsCollapsed((prev) => !prev)}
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
        <div className="space-y-2 mt-2 max-h-[calc(100vh-10rem)] overflow-y-auto pr-0.5">
          {/* Group 1: Mutually exclusive polygon layers */}
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-1">
              {t.layers.baseLayersGroup}
            </div>
            {baseLayerItems.map((item) => {
              const Icon = item.icon;
              const isChecked = layers[item.key];
              return (
                <div key={item.key}>
                  <label
                    className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors ${
                      isChecked
                        ? 'bg-zinc-100 dark:bg-zinc-800/80'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40 text-zinc-400'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleLayer(item.key)}
                        className="appearance-none w-4 h-4 rounded-full border-2 border-zinc-300 dark:border-zinc-600 checked:border-indigo-600 dark:checked:border-indigo-400 grid place-content-center before:content-[''] before:w-2 before:h-2 before:rounded-full before:scale-0 checked:before:scale-100 before:transition-transform before:bg-indigo-600 dark:before:bg-indigo-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer shrink-0 transition-colors"
                      />
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isChecked ? item.color : 'text-zinc-400'
                        }`}
                      />
                      <span className="font-medium text-xs text-zinc-800 dark:text-zinc-200 truncate">
                        {item.label}
                      </span>
                    </div>
                  </label>

                  {item.key === 'demographics' && isChecked && (
                    <div
                      data-testid="population-layer-controls"
                      className="mt-1.5 ml-6 pl-2 border-l-2 border-emerald-400/60 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                          {language === 'vi' ? 'Hiển thị Dân số' : 'Population Display'}
                        </span>
                        <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50">
                          {populationRenderMode.toUpperCase()}
                        </span>
                      </div>

                      {/* 2D Choropleth vs 3D Extrusion Toggle */}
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

                      {/* Metric Toggle: Density vs Total Population */}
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
                          <span>{language === 'vi' ? 'Quy mô' : 'Population'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {item.key === 'ecommerce' && isChecked && (
                    <div className="mt-1.5 ml-6 pl-2 border-l-2 border-amber-400/60 space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        {t.ecommerceMetrics.label}
                      </div>
                      {metricOptions.map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          aria-pressed={activeEcommerceMetric === opt.key}
                          onClick={() => setActiveEcommerceMetric(opt.key)}
                          className={`w-full text-left px-2 py-1 rounded-md text-[11px] transition-colors cursor-pointer ${
                            activeEcommerceMetric === opt.key
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold'
                              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Group 2: Independent point overlay */}
          <div className="pt-2 mt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-1">
              {t.layers.overlayLayersGroup}
            </div>
            {overlayLayerItems.map((item) => {
              const Icon = item.icon;
              const isChecked = layers[item.key];
              return (
                <label
                  key={item.key}
                  className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors ${
                    isChecked
                      ? 'bg-zinc-100 dark:bg-zinc-800/80'
                      : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40 text-zinc-400'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleLayer(item.key)}
                      className="rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                    />
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isChecked ? item.color : 'text-zinc-400'
                      }`}
                    />
                    <span className="font-medium text-xs text-zinc-800 dark:text-zinc-200 truncate">
                      {item.label}
                    </span>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
