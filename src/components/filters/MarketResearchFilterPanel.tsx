'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Filter, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_EMPLOYEE_BANDS,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
  type CompanyEmployeeBand,
  type CompanyIndustry,
  type DataSourceFilter,
  type PoiCategory,
  type RoadClass,
} from '@/types/market';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  COMPANY_INDUSTRY_COLORS,
  getCompanyIndustryLabel,
  getEmployeeBandLabel,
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

export function MarketResearchFilterPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const [wards, setWards] = useState<Array<{ code: string; name: string; unitType: string }>>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const filters = useMapStore((s) => s.filters);
  const setFilters = useMapStore((s) => s.setFilters);
  const resetFilters = useMapStore((s) => s.resetFilters);
  const fitBounds = useMapStore((s) => s.fitBounds);
  const resetProvinceView = useMapStore((s) => s.resetProvinceView);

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

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.wardCode) count += 1;
    if (filters.poiCategories.length > 0) count += filters.poiCategories.length;
    if (filters.companyIndustries.length > 0) count += filters.companyIndustries.length;
    if (filters.employeeBands.length > 0) count += filters.employeeBands.length;
    if (filters.roadClasses.length > 0) count += filters.roadClasses.length;
    if (filters.minDensity !== null && filters.minDensity > 0) count += 1;
    if (filters.minPopulation !== null && filters.minPopulation > 0) count += 1;
    if (filters.dataSourceFilter !== 'all') count += 1;
    return count;
  }, [filters]);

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

  const handleToggleBand = (band: CompanyEmployeeBand) => {
    setFilters({ employeeBands: toggleItem(filters.employeeBands, band) });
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

  const dataSourceOptions: Array<{ value: DataSourceFilter; label: string }> = [
    { value: 'all', label: t.dataSource.all },
    { value: 'official', label: t.dataSource.official },
    { value: 'mock', label: t.dataSource.mock },
  ];

  return (
    <div ref={containerRef} className="relative shrink-0">
      {/* Toggle Button */}
      <button
        type="button"
        data-testid="filter-panel-toggle"
        aria-expanded={isOpen}
        aria-controls="market-research-filter-panel"
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          'h-9 px-2.5 xl:px-3 whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 rounded-xl border text-sm font-medium shadow-sm transition-all cursor-pointer',
          isOpen || activeFilterCount > 0
            ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-500'
            : 'bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700/80 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200'
        )}
      >
        <Filter className="w-4 h-4 shrink-0" />
        <span className="hidden xl:inline">{language === 'vi' ? 'Bộ lọc' : 'Filters'}</span>
        {activeFilterCount > 0 && (
          <span
            data-testid="filter-active-badge"
            className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold rounded-full bg-white text-indigo-700"
          >
            {activeFilterCount}
          </span>
        )}
      </button>

      {/* Popover Panel */}
      {isOpen && (
        <div
          id="market-research-filter-panel"
          data-testid="filter-panel"
          role="dialog"
          aria-label={t.filters.title}
          className="fixed sm:absolute right-3 sm:right-0 top-18 sm:top-full sm:mt-2 w-[calc(100vw-1.5rem)] sm:w-[390px] max-h-[calc(100vh-6rem)] flex flex-col bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 z-50 overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/80">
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
            <div className="flex items-center gap-1">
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
                onClick={() => setIsOpen(false)}
                aria-label={t.drawer.close}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Filter Sections */}
          <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4 text-xs">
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

            {/* 2. Data Source Filter */}
            <section className="space-y-1.5">
              <div className="font-semibold text-zinc-700 dark:text-zinc-300">
                {t.filters.dataSource}
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
                {dataSourceOptions.map((opt) => {
                  const active = filters.dataSourceFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFilters({ dataSourceFilter: opt.value })}
                      className={cn(
                        'py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer truncate',
                        active
                          ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3. POI Category Multi-Select Chips */}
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
                          : 'bg-zinc-50 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-500'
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

            {/* 4. Company Industry Multi-Select Chips */}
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
                          : 'bg-zinc-50 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-indigo-400'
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

            {/* 5. Employee Band Pills */}
            <section className="space-y-1.5">
              <div className="font-semibold text-zinc-700 dark:text-zinc-300">
                {t.filters.employeeBands}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {ALL_EMPLOYEE_BANDS.map((band) => {
                  const active = filters.employeeBands.includes(band);
                  return (
                    <button
                      key={band}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleToggleBand(band)}
                      className={cn(
                        'px-2.5 py-1.5 rounded-xl border text-[11px] font-medium text-center transition-all cursor-pointer',
                        active
                          ? 'bg-violet-600 text-white border-violet-600'
                          : 'bg-zinc-50 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-violet-400'
                      )}
                    >
                      {getEmployeeBandLabel(band, language)}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 6. Road Class Toggles */}
            <section className="space-y-1.5">
              <div className="font-semibold text-zinc-700 dark:text-zinc-300">
                {t.filters.roadClasses}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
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
                        'flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-xl border text-[11px] font-medium transition-all cursor-pointer',
                        active
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                          : 'bg-zinc-50 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-400'
                      )}
                    >
                      <span
                        className="w-3 h-0.5 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <span className="truncate">{getRoadClassLabel(roadClass, language)}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 7. Minimum Population Density Slider & Input */}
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
                  max={10000}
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
                  max={20000}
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
      )}
    </div>
  );
}
