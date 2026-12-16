'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Search, Sparkles, X } from 'lucide-react';
import type { DemographicMetric, EcommerceMetric, RegionProperties } from '@/types/market';
import type { RegionSearchEntry } from '@/types/boundaries';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  getBoundaryTranslations,
  getLocalizedRegionName,
  getLocalizedWardUnitType,
} from '@/lib/i18n/boundaryTranslations';
import {
  buildSearchIndex,
  createRegionSearchFuse,
  getRecommendedZoom,
  loadAllRegionProperties,
  resolveDrillStateForRegion,
  searchRegions,
} from '@/lib/boundaries';
import { loadEcommerceIndex } from '@/lib/ecommerceData';
import { loadDemographicsIndex } from '@/lib/siteDataCache';
import { cn } from '@/lib/utils';

const QUICK_ACCESS_CODES = ['01', '79', '48', '31', '92'];

export function SearchBar() {
  const [query, setQuery] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<RegionSearchEntry | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [entries, setEntries] = useState<RegionSearchEntry[]>([]);
  const [allRegions, setAllRegions] = useState<Record<string, RegionProperties>>({});
  const [demoByCode, setDemoByCode] = useState<Record<string, DemographicMetric>>({});
  const [ecomByCode, setEcomByCode] = useState<Record<string, EcommerceMetric>>({});

  const containerRef = useRef<HTMLDivElement>(null);

  const setSelectedRegion = useMapStore((s) => s.setSelectedRegion);
  const drillDownTo = useMapStore((s) => s.drillDownTo);
  const showDemographics = useMapStore((s) => s.layers.demographics);
  const showEcommerce = useMapStore((s) => s.layers.ecommerce);
  const isThematicMode = showDemographics || showEcommerce;

  const { language } = useTranslation();
  const bt = getBoundaryTranslations(language);

  useEffect(() => {
    let mounted = true;

    Promise.all([
      buildSearchIndex(),
      loadAllRegionProperties().catch(() => ({} as Record<string, RegionProperties>)),
      loadDemographicsIndex().catch(() => ({} as Record<string, DemographicMetric>)),
      loadEcommerceIndex().catch(() => ({} as Record<string, EcommerceMetric>)),
    ])
      .then(([searchEntries, regionsMap, demoIdx, ecomIdx]) => {
        if (!mounted) return;
        setEntries(searchEntries);
        setAllRegions(regionsMap);
        setDemoByCode(demoIdx);
        setEcomByCode(ecomIdx);
      })
      .catch((err) => console.error('Failed to initialize location search index:', err));

    return () => {
      mounted = false;
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const searchableEntries = useMemo(
    () => (isThematicMode ? entries.filter((e) => e.level !== 'ward') : entries),
    [entries, isThematicMode]
  );

  const fuse = useMemo(
    () => createRegionSearchFuse(searchableEntries),
    [searchableEntries]
  );

  const displayQuery = selectedEntry
    ? getLocalizedRegionName(selectedEntry, language)
    : query;

  const results = useMemo<RegionSearchEntry[]>(() => {
    const trimmed = displayQuery.trim();
    if (!trimmed) {
      const byCode = new Map(searchableEntries.map((e) => [e.code, e]));
      return QUICK_ACCESS_CODES.map((code) => byCode.get(code)).filter(
        (e): e is RegionSearchEntry => Boolean(e)
      );
    }
    return searchRegions(fuse, trimmed, 8);
  }, [searchableEntries, fuse, displayQuery]);

  const clampedActiveIndex =
    results.length > 0 ? Math.min(activeIndex, results.length - 1) : 0;

  const handleSelect = (entry: RegionSearchEntry) => {
    const region: RegionProperties = allRegions[entry.code] ?? {
      code: entry.code,
      name: entry.name,
      ...(entry.nameEn ? { nameEn: entry.nameEn } : {}),
      level: entry.level,
      parentCode: entry.parentCode,
      center: entry.center,
      ...(entry.unitType ? { unitType: entry.unitType } : {}),
      ...(entry.areaKm2 !== undefined ? { areaKm2: entry.areaKm2 } : {}),
    };

    if (isThematicMode) {
      const targetLevel = entry.level === 'country' ? 'country' : 'province';
      const zoom = getRecommendedZoom(targetLevel, false, region.areaKm2);
      setSelectedRegion(
        region,
        demoByCode[entry.code] ?? null,
        ecomByCode[entry.code] ?? null
      );
      drillDownTo(region, targetLevel, zoom);
    } else {
      const { nextLevel, trail, zoom } = resolveDrillStateForRegion(region, allRegions);
      setSelectedRegion(
        region,
        entry.level === 'ward' ? null : demoByCode[entry.code] ?? null,
        entry.level === 'ward' ? null : ecomByCode[entry.code] ?? null
      );
      drillDownTo(region, nextLevel, zoom, trail);
    }

    setSelectedEntry(entry);
    setQuery(getLocalizedRegionName(entry, language));
    setIsOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setIsOpen(true);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[clampedActiveIndex] ?? results[0];
      if (target) {
        handleSelect(target);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const showDropdown = isOpen && (displayQuery.trim().length > 0 || results.length > 0);
  const activeOptionId =
    showDropdown && results[clampedActiveIndex]
      ? `region-search-option-${results[clampedActiveIndex].code}`
      : undefined;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 absolute left-3 text-zinc-400 pointer-events-none" />
        <input
          type="text"
          role="combobox"
          aria-controls="region-search-listbox"
          aria-activedescendant={activeOptionId}
          value={displayQuery}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setSelectedEntry(null);
            setQuery(e.target.value);
            setActiveIndex(0);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={bt.search.placeholder}
          aria-label={bt.search.placeholder}
          aria-expanded={showDropdown}
          aria-autocomplete="list"
          className="w-full h-9 pl-9 pr-8 py-0 bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 rounded-xl text-sm border border-transparent focus:border-indigo-500 focus:bg-white dark:focus:bg-zinc-900 focus:outline-none transition-all"
        />
        {displayQuery && (
          <button
            type="button"
            onClick={() => {
              setSelectedEntry(null);
              setQuery('');
              setActiveIndex(0);
              setIsOpen(true);
            }}
            aria-label={bt.search.clearLabel}
            className="absolute right-2.5 p-0.5 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {showDropdown && (
        <div
          id="region-search-listbox"
          role="listbox"
          className="absolute top-full left-0 w-full mt-1.5 bg-white dark:bg-zinc-900 rounded-xl shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden z-50 text-sm"
        >
          {entries.length === 0 ? (
            <div className="px-3 py-3 text-zinc-400 text-xs text-center">
              {bt.search.loading}
            </div>
          ) : results.length > 0 ? (
            <>
              <div className="max-h-72 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {results.map((entry, idx) => {
                  const isActive = idx === clampedActiveIndex;
                  const mergedFromList =
                    (language === 'en' && entry.mergedFromEn?.length
                      ? entry.mergedFromEn
                      : entry.mergedFrom) ?? [];
                  const tierLabel = entry.unitType
                    ? (getLocalizedWardUnitType(entry.unitType, language) ?? bt.search.tierLabels[entry.level])
                    : bt.search.tierLabels[entry.level];
                  const entryName = getLocalizedRegionName(entry, language);
                  const parentLabel =
                    language === 'en'
                      ? (entry.parentNameEn ?? entry.parentName)
                      : entry.parentName;

                  return (
                    <button
                      key={entry.code}
                      id={`region-search-option-${entry.code}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(entry)}
                      className={cn(
                        'w-full px-3 py-2 text-left flex items-start justify-between gap-2 transition-colors cursor-pointer',
                        isActive
                          ? 'bg-indigo-50 dark:bg-indigo-950/60'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/70'
                      )}
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-indigo-500 mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {entryName}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-zinc-500 dark:text-zinc-400">
                            {parentLabel && (
                              <span className="truncate">{parentLabel}</span>
                            )}
                            {entry.level === 'ward' &&
                              typeof entry.areaKm2 === 'number' &&
                              Number.isFinite(entry.areaKm2) && (
                                <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500">
                                  • {entry.areaKm2.toFixed(2)} km²
                                </span>
                              )}
                            {mergedFromList.length > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 px-1.5 py-0.2 rounded max-w-full">
                                <Sparkles className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">
                                  {language === 'vi' ? 'Sáp nhập từ:' : 'Merged from:'}{' '}
                                  {mergedFromList.join(', ')}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 shrink-0 mt-0.5">
                        {tierLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="px-3 py-1.5 bg-zinc-50 dark:bg-zinc-950/60 border-t border-zinc-100 dark:border-zinc-800 text-[10px] text-zinc-400 flex items-center justify-between">
                <span>{bt.search.keyboardHint}</span>
                <span className="font-mono">{searchableEntries.length}</span>
              </div>
            </>
          ) : (
            <div className="px-3 py-3 text-zinc-400 text-xs text-center">
              {bt.search.noResults}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
