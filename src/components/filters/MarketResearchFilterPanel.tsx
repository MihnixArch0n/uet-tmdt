'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Filter, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
  type CompanyIndustry,
  type LayerCounts,
  type MarketResearchFilters,
  type PoiCategory,
  type RoadClass,
} from '@/types/market';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  COMPANY_INDUSTRY_COLORS,
  getCompanyIndustryLabel,
  getPoiCategoryLabel,
  getRoadClassLabel,
  POI_CATEGORY_COLORS,
  ROAD_CLASS_COLORS,
} from '@/lib/i18n/categoryTranslations';
import { findWardByCode, listWardsSorted } from '@/lib/boundaries';
import { cn } from '@/lib/utils';

function toggleItem<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

function countActiveFilters(filters: MarketResearchFilters): number {
  let count = 0;
  if (filters.wardCode) count += 1;
  if (filters.poiCategories.length > 0) count += filters.poiCategories.length;
  if (filters.companyIndustries.length > 0) count += filters.companyIndustries.length;
  if (filters.roadClasses.length > 0) count += filters.roadClasses.length;
  if (filters.minDensity !== null && filters.minDensity > 0) count += 1;
  if (filters.minPopulation !== null && filters.minPopulation > 0) count += 1;
  return count;
}

export function MarketResearchFilterTrigger() {
  const isOpen = useMapStore((s) => s.activeRightPanel === 'filter');
  const setActiveRightPanel = useMapStore((s) => s.setActiveRightPanel);
  const filters = useMapStore((s) => s.filters);
  const { t, language } = useTranslation();

  const activeFilterCount = useMemo(() => countActiveFilters(filters), [filters]);

  return (
    <button
      type="button"
      data-testid="filter-panel-toggle"
      aria-expanded={isOpen}
      aria-controls="market-research-filter-panel"
      aria-label={language === 'vi' ? 'Bộ lọc' : 'Filters'}
      title={t.filters.title}
      onClick={() => setActiveRightPanel(isOpen ? 'none' : 'filter')}
      className={cn(
        'h-8 min-w-8 px-1.5 sm:h-9 sm:px-2.5 xl:px-3 whitespace-nowrap shrink-0 flex items-center justify-center gap-1 sm:gap-1.5 rounded-xl border text-sm font-medium shadow-sm transition-all cursor-pointer',
        isOpen || activeFilterCount > 0
          ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-500'
          : 'bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700/80 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200',
      )}
    >
      <Filter className="w-4 h-4 shrink-0" />
      <span className="hidden xl:inline">{language === 'vi' ? 'Bộ lọc' : 'Filters'}</span>
      {activeFilterCount > 0 && (
        <span
          data-testid="filter-active-badge"
          className="inline-flex items-center justify-center min-w-[16px] h-[16px] px-0.5 text-[9px] sm:min-w-[18px] sm:h-[18px] sm:px-1 sm:text-[10px] font-bold rounded-full bg-white text-indigo-700"
        >
          {activeFilterCount}
        </span>
      )}
    </button>
  );
}

export function MarketResearchFilterPanelDrawer() {
  const [wards, setWards] = useState<Array<{ code: string; name: string; unitType: string }>>([]);

  const setActiveRightPanel = useMapStore((s) => s.setActiveRightPanel);
  const filters = useMapStore((s) => s.filters);
  const setFilters = useMapStore((s) => s.setFilters);
  const resetFilters = useMapStore((s) => s.resetFilters);
  const fitBounds = useMapStore((s) => s.fitBounds);
  const resetProvinceView = useMapStore((s) => s.resetProvinceView);
  const layerCounts = useMapStore((s) => s.layerCounts);

  const { t, language } = useTranslation();

  useEffect(() => {
    let mounted = true;
    listWardsSorted()
      .then((items) => {
        if (mounted) setWards(items);
      })
      .catch((err) => console.error('Failed to load ward list for filter panel:', err));
    return () => {
      mounted = false;
    };
  }, []);

  const activeFilterCount = useMemo(() => countActiveFilters(filters), [filters]);

  const handleWardChange = async (wardCode: string) => {
    const nextCode = wardCode || null;
    setFilters({ wardCode: nextCode });

    if (!nextCode) {
      resetProvinceView();
      return;
    }

    try {
      const wf = await findWardByCode(nextCode);
      if (wf?.properties.bbox) {
        fitBounds(wf.properties.bbox, { duration: 850 });
      }
    } catch {
      // Non-fatal: filter still applies immediately
    }
  };

  const handleTogglePoi = (category: PoiCategory) => {
    setFilters({ poiCategories: toggleItem(filters.poiCategories, category) });
  };

  const handleToggleIndustry = (industry: CompanyIndustry) => {
    setFilters({ companyIndustries: toggleItem(filters.companyIndustries, industry) });
  };

  const handleToggleRoad = (roadClass: RoadClass) => {
    setFilters({ roadClasses: toggleItem(filters.roadClasses, roadClass) });
  };

  const handleDensityChange = (raw: string) => {
    if (raw.trim() === '') {
      setFilters({ minDensity: null });
      return;
    }
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 0) {
      setFilters({ minDensity: null });
    } else {
      setFilters({ minDensity: Math.round(val) });
    }
  };

  const isEmptyFilteredResult = useMemo(() => {
    if (activeFilterCount === 0) return false;

    const constrainedLayers: Array<keyof LayerCounts> = [];
    if (
      (filters.minDensity !== null && filters.minDensity > 0) ||
      (filters.minPopulation !== null && filters.minPopulation > 0)
    ) {
      constrainedLayers.push('wardBoundaries');
    }
    if (filters.poiCategories.length > 0) constrainedLayers.push('pois');
    if (filters.companyIndustries.length > 0) constrainedLayers.push('companies');
    if (filters.roadClasses.length > 0) constrainedLayers.push('roads');

    if (constrainedLayers.length > 0) {
      if (constrainedLayers.some((key) => layerCounts[key] === undefined)) {
        return false;
      }
      return constrainedLayers.some((key) => layerCounts[key] === 0);
    }

    if (filters.wardCode) {
      const wardScopedKeys: Array<keyof LayerCounts> = [
        'wardBoundaries',
        'roads',
        'pois',
        'companies',
      ];
      const loadedCounts = wardScopedKeys
        .map((key) => layerCounts[key])
        .filter((count): count is number => count !== undefined);
      return loadedCounts.length > 0 && loadedCounts.every((count) => count === 0);
    }

    return false;
  }, [
    activeFilterCount,
    filters.minDensity,
    filters.minPopulation,
    filters.poiCategories.length,
    filters.companyIndustries.length,
    filters.roadClasses.length,
    filters.wardCode,
    layerCounts,
  ]);

  return (
    <div
      id="market-research-filter-panel"
      data-testid="filter-panel"
      role="dialog"
      aria-label={t.filters.title}
      className="h-full flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-4 pb-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/80">
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="w-4 h-4 text-indigo-500 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
              {t.filters.title}
            </h2>
            {activeFilterCount > 0 && (
              <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
                {activeFilterCount} {t.filters.activeCount}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t.filters.reset}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveRightPanel('none')}
            aria-label={t.filters.close}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Filter Sections */}
      <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4 text-xs">
        {isEmptyFilteredResult && (
          <div
            role="status"
            data-testid="filter-empty-state"
            className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/35 px-3 py-2.5 flex items-start justify-between gap-2.5"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
                {language === 'vi'
                  ? 'Không có đối tượng khớp với tổ hợp bộ lọc hiện tại.'
                  : 'No features match the current filter combination.'}
              </p>
            </div>
            <button
              type="button"
              onClick={resetFilters}
              className="shrink-0 px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-amber-900/40 text-[10px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {language === 'vi' ? 'Xóa bộ lọc' : 'Clear filters'}
            </button>
          </div>
        )}
        {/* 1. Ward Scope Selector */}
        <section className="space-y-1.5">
          <label
            htmlFor="filter-ward-select"
            className="block font-semibold text-zinc-700 dark:text-zinc-300"
          >
            {t.filters.wardLabel}
          </label>
          <select
            id="filter-ward-select"
            value={filters.wardCode ?? ''}
            onChange={(e) => void handleWardChange(e.target.value)}
            className="w-full h-9 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:outline-none focus:border-indigo-500"
          >
            <option value="">
              {t.filters.allWards} ({wards.length})
            </option>
            {wards.map((ward) => (
              <option key={ward.code} value={ward.code}>
                {ward.name}
              </option>
            ))}
          </select>
        </section>

        {/* 2. POI Category Multi-Select Chips */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">
              {t.filters.poiCategories}
            </span>
            {filters.poiCategories.length > 0 && (
              <button
                type="button"
                onClick={() => setFilters({ poiCategories: [] })}
                className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {t.filters.reset}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_POI_CATEGORIES.map((category) => {
              const active = filters.poiCategories.includes(category);
              const color = POI_CATEGORY_COLORS[category];
              return (
                <button
                  key={category}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleTogglePoi(category)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-all cursor-pointer',
                    active
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                      : 'bg-zinc-50 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-500',
                  )}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span>{getPoiCategoryLabel(category, language)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Company Industry Multi-Select Chips */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">
              {t.filters.companyIndustries}
            </span>
            {filters.companyIndustries.length > 0 && (
              <button
                type="button"
                onClick={() => setFilters({ companyIndustries: [] })}
                className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {t.filters.reset}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_COMPANY_INDUSTRIES.map((industry) => {
              const active = filters.companyIndustries.includes(industry);
              const color = COMPANY_INDUSTRY_COLORS[industry];
              return (
                <button
                  key={industry}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleIndustry(industry)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-all cursor-pointer',
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-zinc-50 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-indigo-400',
                  )}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span>{getCompanyIndustryLabel(industry, language)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. Road Class Toggles */}
        <section className="space-y-1.5">
          <div className="font-semibold text-zinc-700 dark:text-zinc-300">
            {t.filters.roadClasses}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_ROAD_CLASSES.map((roadClass) => {
              const active = filters.roadClasses.includes(roadClass);
              const color = ROAD_CLASS_COLORS[roadClass];
              return (
                <button
                  key={roadClass}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleRoad(roadClass)}
                  className={cn(
                    'flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-all cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                      : 'bg-zinc-50 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-400',
                  )}
                >
                  <span
                    className="w-3 h-0.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span>{getRoadClassLabel(roadClass, language)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 5. Minimum Population Density Slider & Input */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="filter-min-density"
              className="font-semibold text-zinc-700 dark:text-zinc-300"
            >
              {t.filters.minDensity}
            </label>
            <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold tabular-nums">
              {filters.minDensity
                ? `≥ ${filters.minDensity.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US')}`
                : language === 'vi'
                  ? 'Không giới hạn'
                  : 'Any'}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <input
              type="range"
              min={0}
              max={15000}
              step={100}
              value={filters.minDensity ?? 0}
              onChange={(e) => handleDensityChange(e.target.value)}
              aria-label={t.filters.minDensity}
              className="flex-1 accent-indigo-600 cursor-pointer"
            />
            <input
              id="filter-min-density"
              type="number"
              min={0}
              max={15000}
              step={100}
              value={filters.minDensity ?? ''}
              placeholder="0"
              onChange={(e) => handleDensityChange(e.target.value)}
              className="w-20 h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-mono tabular-nums focus:outline-none focus:border-indigo-500"
            />
          </div>
        </section>
      </div>
    </div>
  );
}
