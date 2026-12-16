'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Filter, SlidersHorizontal, RotateCcw, MapPin } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { getLocalizedRegionName } from '@/lib/i18n/boundaryTranslations';
import {
  DemographicMetric,
  EcommerceMetric,
  ProductCategoryKey,
  RegionProperties,
} from '@/types/market';
import {
  formatMetricValue,
  inferAdminLevelFromCode,
  loadEcommerceIndex,
} from '@/lib/ecommerceData';
import {
  evaluateMarketFilters,
  hasActiveMarketFilters,
} from '@/lib/ecommerceFilter';
import {
  getRecommendedZoom,
  loadAllRegionProperties,
  resolveDrillStateForRegion,
} from '@/lib/boundaries';
import { loadDemographicsIndex } from '@/lib/siteDataCache';

const CATEGORY_OPTIONS: ProductCategoryKey[] = ['F&B', 'Fashion', 'Tech', 'FMCG'];

function parseFiniteInput(rawValue: string, multiplier = 1): number | undefined {
  if (rawValue.trim() === '') return undefined;
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) return undefined;
  return parsed * multiplier;
}

export function MarketFilterPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const [recordsByCode, setRecordsByCode] = useState<Record<string, EcommerceMetric>>({});
  const [demoByCode, setDemoByCode] = useState<Record<string, DemographicMetric>>({});
  const [regionsByCode, setRegionsByCode] = useState<Record<string, RegionProperties>>({});

  const containerRef = useRef<HTMLDivElement>(null);

  const filters = useMapStore((s) => s.filters);
  const setFilters = useMapStore((s) => s.setFilters);
  const resetFilters = useMapStore((s) => s.resetFilters);
  const setMatchedRegionCodes = useMapStore((s) => s.setMatchedRegionCodes);
  const setSelectedRegion = useMapStore((s) => s.setSelectedRegion);
  const drillDownTo = useMapStore((s) => s.drillDownTo);
  const setLayer = useMapStore((s) => s.setLayer);

  const { t, language } = useTranslation();

  useEffect(() => {
    let mounted = true;
    loadEcommerceIndex()
      .then((index) => {
        if (mounted) setRecordsByCode(index);
      })
      .catch(() => {});

    loadDemographicsIndex()
      .then((idx) => {
        if (mounted) setDemoByCode(idx);
      })
      .catch(() => {});

    loadAllRegionProperties()
      .then((map) => {
        if (mounted) setRegionsByCode(map);
      })
      .catch(() => {});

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

  const isFilterActive = hasActiveMarketFilters(filters);

  const filterResult = useMemo(
    () => evaluateMarketFilters(recordsByCode, 'province', filters),
    [recordsByCode, filters]
  );

  useEffect(() => {
    if (!isFilterActive) {
      setMatchedRegionCodes(null);
    } else {
      setMatchedRegionCodes(Array.from(filterResult.matchedCodes));
    }
  }, [isFilterActive, filterResult.matchedCodes, setMatchedRegionCodes]);

  const handleNumericFilterChange = (
    key: 'minEbi' | 'maxEbi' | 'minIncome' | 'maxIncome',
    rawValue: string,
    multiplier = 1
  ) => {
    const val = parseFiniteInput(rawValue, multiplier);
    setFilters({ [key]: val });
    if (val !== undefined) {
      setLayer('ecommerce', true);
    }
  };

  const toggleCategory = (cat: ProductCategoryKey) => {
    const current = new Set(filters.selectedCategories ?? []);
    if (current.has(cat)) {
      current.delete(cat);
    } else {
      current.add(cat);
    }
    setFilters({ selectedCategories: Array.from(current) });
    if (current.size > 0) {
      setLayer('ecommerce', true);
    }
  };

  const handleFocusRegion = (metric: EcommerceMetric) => {
    const regionProps: RegionProperties = regionsByCode[metric.code] ?? {
      code: metric.code,
      name: metric.code,
      level: inferAdminLevelFromCode(metric.code),
      center: [106.0, 16.0],
    };
    const { layers } = useMapStore.getState();
    const isThematicMode = layers.demographics || layers.ecommerce;
    setSelectedRegion(regionProps, demoByCode[metric.code] ?? null, metric);
    if (isThematicMode) {
      const targetLevel = regionProps.level === 'country' ? 'country' : 'province';
      const zoom = getRecommendedZoom(targetLevel, false, regionProps.areaKm2);
      drillDownTo(regionProps, targetLevel, zoom);
    } else {
      const { nextLevel, trail, zoom } = resolveDrillStateForRegion(regionProps, regionsByCode);
      drillDownTo(regionProps, nextLevel, zoom, trail);
    }
  };

  const minIncomeMillions =
    typeof filters.minIncome === 'number' && Number.isFinite(filters.minIncome)
      ? filters.minIncome / 1_000_000
      : '';
  const maxIncomeMillions =
    typeof filters.maxIncome === 'number' && Number.isFinite(filters.maxIncome)
      ? filters.maxIncome / 1_000_000
      : '';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-controls="market-filter-popover"
        aria-label={t.filters.title}
        title={t.filters.title}
        className="h-9 px-2.5 xl:px-3 whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700/80 rounded-xl border border-zinc-200 dark:border-zinc-700 text-sm font-medium text-zinc-700 dark:text-zinc-200 shadow-sm transition-all cursor-pointer"
      >
        <Filter className="w-4 h-4 text-indigo-500 shrink-0" />
        <span className="hidden xl:inline">{t.filters.buttonLabel}</span>
        {isFilterActive && (
          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-indigo-500 text-white shrink-0">
            {filterResult.matchedCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          id="market-filter-popover"
          className="absolute top-full right-0 mt-2 w-80 bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 p-4 z-50 text-sm space-y-4 transition-colors"
        >
          <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-indigo-500" />
              {t.filters.title}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs text-zinc-500 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              {t.filters.reset}
            </button>
          </div>

          {/* EBI Score Min-Max */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {t.ecommerceMetrics.ebiScore} (0–100)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                max={100}
                aria-label={t.filters.minEbi}
                placeholder={t.filters.minEbi}
                value={
                  typeof filters.minEbi === 'number' && Number.isFinite(filters.minEbi)
                    ? filters.minEbi
                    : ''
                }
                onChange={(e) => handleNumericFilterChange('minEbi', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
              />
              <input
                type="number"
                min={0}
                max={100}
                aria-label={t.filters.maxEbi}
                placeholder={t.filters.maxEbi}
                value={
                  typeof filters.maxEbi === 'number' && Number.isFinite(filters.maxEbi)
                    ? filters.maxEbi
                    : ''
                }
                onChange={(e) => handleNumericFilterChange('maxEbi', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>

          {/* Monthly Income Min-Max (Millions VND) */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {t.ecommerceMetrics.avgMonthlyIncome}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                step="any"
                aria-label={t.filters.minIncome}
                placeholder={t.filters.minIncome}
                value={minIncomeMillions}
                onChange={(e) =>
                  handleNumericFilterChange('minIncome', e.target.value, 1_000_000)
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
              />
              <input
                type="number"
                min={0}
                step="any"
                aria-label={t.filters.maxIncome}
                placeholder={t.filters.maxIncome}
                value={maxIncomeMillions}
                onChange={(e) =>
                  handleNumericFilterChange('maxIncome', e.target.value, 1_000_000)
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>

          {/* Multi-select Product Categories */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {t.filters.categories}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_OPTIONS.map((cat) => {
                const selected = (filters.selectedCategories ?? []).includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    data-category={cat}
                    aria-pressed={selected}
                    onClick={() => toggleCategory(cat)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                    }`}
                  >
                    {t.filters.categoryLabels[cat]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Match Count & Quick List */}
          <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              <span>{t.filters.matchedRegions}</span>
              <span className="text-indigo-600 dark:text-indigo-400">
                {t.filters.matchCount
                  .replace('{matched}', String(filterResult.matchedCount))
                  .replace('{total}', String(filterResult.totalCount))}
              </span>
            </div>

            {filterResult.matchedCount === 0 ? (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 text-xs space-y-1">
                <div className="font-semibold text-amber-800 dark:text-amber-300">
                  {t.filters.emptyTitle}
                </div>
                <p className="text-amber-700 dark:text-amber-400/90 text-[11px]">
                  {t.filters.emptyHint}
                </p>
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                {filterResult.matchingRecords.slice(0, 34).map((rec) => {
                  const region = regionsByCode[rec.code];
                  const label = region ? getLocalizedRegionName(region, language) : rec.code;
                  return (
                    <button
                      key={rec.code}
                      type="button"
                      onClick={() => handleFocusRegion(rec)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200 truncate">
                        <MapPin className="w-3 h-3 text-indigo-500 shrink-0" />
                        <span className="truncate">{label}</span>
                      </span>
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 shrink-0 ml-2">
                        {formatMetricValue(rec.ebiScore, 'ebiScore', language)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
