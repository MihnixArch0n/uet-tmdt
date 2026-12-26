'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Compass,
  Landmark,
  MapPin,
  Route,
  Search,
  X,
} from 'lucide-react';
import type { MarketSearchEntry, SearchEntityType } from '@/types/boundaries';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { getSearchEntityLabel, localizeUnitType } from '@/lib/i18n/boundaryTranslations';
import { searchMarketEntities } from '@/lib/boundaries';
import { loadAllMarketDatasets } from '@/lib/marketData';
import { cn } from '@/lib/utils';

function localizeSearchSubtitle(subtitle: string, language: 'vi' | 'en'): string {
  if (language !== 'en' || !subtitle) return subtitle;
  return subtitle
    .split(' · ')
    .map((part) => {
      const trimmed = part.trim();
      if (trimmed === 'Phường' || trimmed === 'Xã' || trimmed === 'Đặc khu') {
        return localizeUnitType(trimmed, 'en');
      }
      if (trimmed.startsWith('Phường ')) {
        return `${trimmed.slice('Phường '.length)} Ward`;
      }
      if (trimmed.startsWith('Xã ')) {
        return `${trimmed.slice('Xã '.length)} Commune`;
      }
      if (trimmed.startsWith('Đặc khu ')) {
        return `${trimmed.slice('Đặc khu '.length)} Special Zone`;
      }
      if (trimmed === 'Thành phố Huế') {
        return 'Hue City';
      }
      return part;
    })
    .join(' · ');
}

const ENTITY_BADGE_STYLES: Record<SearchEntityType, string> = {
  province:
    'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70',
  ward:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
  company:
    'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800/70',
  poi:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
  road:
    'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70',
};

function EntityIcon({ type }: { type: SearchEntityType }) {
  switch (type) {
    case 'province':
      return <Compass className="w-3.5 h-3.5 text-indigo-500 mt-0.5 shrink-0" />;
    case 'ward':
      return <Landmark className="w-3.5 h-3.5 text-emerald-500 mt-0.5 shrink-0" />;
    case 'company':
      return <Building2 className="w-3.5 h-3.5 text-violet-500 mt-0.5 shrink-0" />;
    case 'poi':
      return <MapPin className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0" />;
    case 'road':
      return <Route className="w-3.5 h-3.5 text-rose-500 mt-0.5 shrink-0" />;
  }
}

export function SearchBar({
  onAfterSelect,
  autoFocus = false,
}: {
  onAfterSelect?: () => void;
  autoFocus?: boolean;
} = {}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MarketSearchEntry[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const keyboardNavRef = useRef(false);
  const settledQueryRef = useRef<string | null>(null);
  const searchSeqRef = useRef(0);

  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const flyTo = useMapStore((s) => s.flyTo);
  const fitBounds = useMapStore((s) => s.fitBounds);
  const resetProvinceView = useMapStore((s) => s.resetProvinceView);

  const { t, language } = useTranslation();

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  // Query Fuse.js local search index
  useEffect(() => {
    if (!isOpen) return;
    const seq = ++searchSeqRef.current;
    const trimmed = query.trim();

    const timer = window.setTimeout(() => {
      if (searchSeqRef.current === seq) setIsSearching(true);
      searchMarketEntities(query, { limit: 12 })
        .then((items) => {
          if (searchSeqRef.current !== seq) return;
          settledQueryRef.current = trimmed;
          setResults(items);
          setActiveIndex(0);
        })
        .catch((err) => {
          console.error('Local search failed:', err);
          if (searchSeqRef.current === seq) {
            settledQueryRef.current = trimmed;
            setResults([]);
          }
        })
        .finally(() => {
          if (searchSeqRef.current === seq) setIsSearching(false);
        });
    }, trimmed ? 90 : 0);

    return () => window.clearTimeout(timer);
  }, [query, isOpen]);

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

  const clampedActiveIndex =
    results.length > 0 ? Math.min(activeIndex, results.length - 1) : 0;

  useEffect(() => {
    if (!isOpen || !keyboardNavRef.current) return;
    keyboardNavRef.current = false;
    optionRefs.current[clampedActiveIndex]?.scrollIntoView({ block: 'nearest' });
  }, [clampedActiveIndex, isOpen]);

  const handleSelect = async (entry: MarketSearchEntry) => {
    const displayName = language === 'en' && entry.nameEn ? entry.nameEn : entry.name;
    setQuery(displayName);
    settledQueryRef.current = displayName.trim();
    setIsOpen(false);
    setActiveIndex(0);
    onAfterSelect?.();

    try {
      if (entry.entityType === 'province') {
        setSelectedEntity({
          type: 'province',
          code: entry.code,
          name: displayName,
        });
        resetProvinceView();
        return;
      }

      const datasets = await loadAllMarketDatasets();

      if (entry.entityType === 'ward') {
        const wf = datasets.wards.features.find((w) => w.properties.code === entry.code);
        setSelectedEntity({
          type: 'ward',
          code: entry.code,
          name: wf?.properties.name ?? entry.name,
          unitType: wf?.properties.unitType,
          areaKm2: wf?.properties.areaKm2 ?? null,
        });
        const bbox = wf?.properties.bbox ?? entry.bbox;
        if (bbox) fitBounds(bbox, { duration: 900 });
        else flyTo(entry.center, entry.zoom || 12.6);
        return;
      }

      if (entry.entityType === 'company') {
        const cf = datasets.companies.features.find((c) => c.properties.id === entry.code);
        if (cf) {
          const [lng, lat] = cf.geometry.coordinates;
          const coords: [number, number] = [lng, lat];
          setSelectedEntity({
            type: 'company',
            id: cf.properties.id,
            name: cf.properties.name,
            properties: cf.properties,
            coordinates: coords,
          });
          flyTo(coords, 15);
        } else {
          flyTo(entry.center, entry.zoom || 15);
        }
        return;
      }

      if (entry.entityType === 'poi') {
        const pf = datasets.pois.features.find((p) => p.properties.id === entry.code);
        if (pf) {
          const [lng, lat] = pf.geometry.coordinates;
          const coords: [number, number] = [lng, lat];
          setSelectedEntity({
            type: 'poi',
            id: pf.properties.id,
            name: pf.properties.name,
            properties: pf.properties,
            coordinates: coords,
          });
          flyTo(coords, 15);
        } else {
          flyTo(entry.center, entry.zoom || 15);
        }
        return;
      }

      if (entry.entityType === 'road') {
        const rf = datasets.roads.features.find((r) => r.properties.id === entry.code);
        if (rf) {
          setSelectedEntity({
            type: 'road',
            id: rf.properties.id,
            name: rf.properties.name,
            properties: rf.properties,
            center: entry.center,
          });
        }
        if (entry.bbox) fitBounds(entry.bbox, { duration: 900 });
        else flyTo(entry.center, entry.zoom || 14.5);
      }
    } catch (err) {
      console.error('Failed to resolve selected search entry:', err);
      if (entry.bbox) fitBounds(entry.bbox, { duration: 900 });
      else flyTo(entry.center, entry.zoom || 14);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setIsOpen(true);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) {
        keyboardNavRef.current = true;
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) {
        keyboardNavRef.current = true;
        setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const trimmed = query.trim();
      if (trimmed !== settledQueryRef.current) {
        const seq = ++searchSeqRef.current;
        void (async () => {
          try {
            const fresh = await searchMarketEntities(query, { limit: 12 });
            if (searchSeqRef.current !== seq) return;
            settledQueryRef.current = trimmed;
            setResults(fresh);
            setActiveIndex(0);
            if (fresh[0]) {
              await handleSelect(fresh[0]);
            }
          } catch (err) {
            console.error('Local search failed:', err);
          }
        })();
        return;
      }
      const target = results[clampedActiveIndex] ?? results[0];
      if (target) {
        void handleSelect(target);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      inputRef.current?.blur();
    }
  };

  const activeOption = results[clampedActiveIndex];
  const activeOptionId =
    isOpen && activeOption
      ? `market-search-option-${activeOption.entityType}-${activeOption.code}`
      : undefined;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 absolute left-3 text-zinc-400 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          data-testid="search-input"
          aria-controls="market-search-listbox"
          aria-activedescendant={activeOptionId}
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-label={t.search.placeholder}
          placeholder={t.search.placeholder}
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="w-full h-9 pl-9 pr-8 bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 rounded-xl text-sm border border-transparent focus:border-indigo-500 focus:bg-white dark:focus:bg-zinc-900 focus:outline-none transition-all"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setActiveIndex(0);
              setIsOpen(false);
            }}
            aria-label={t.search.clear}
            className="absolute right-2.5 p-0.5 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          id="market-search-listbox"
          role="listbox"
          data-testid="search-results"
          className="absolute top-full left-0 w-full mt-1.5 bg-white dark:bg-zinc-900 rounded-xl shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden z-50 text-sm"
        >
          {isSearching && results.length === 0 ? (
            <div className="px-3 py-3 text-zinc-400 text-xs text-center">
              {t.app.loadingData}
            </div>
          ) : results.length > 0 ? (
            <>
              <div className="max-h-80 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {results.map((entry, idx) => {
                  const isActive = idx === clampedActiveIndex;
                  const entryName =
                    language === 'en' && entry.nameEn ? entry.nameEn : entry.name;
                  const typeLabel = getSearchEntityLabel(entry.entityType, language);

                  return (
                    <button
                      key={`${entry.entityType}-${entry.code}`}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      id={`market-search-option-${entry.entityType}-${entry.code}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => void handleSelect(entry)}
                      className={cn(
                        'w-full px-3 py-2 text-left flex items-start justify-between gap-2 transition-colors cursor-pointer',
                        isActive
                          ? 'bg-indigo-50 dark:bg-indigo-950/60'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/70'
                      )}
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <EntityIcon type={entry.entityType} />
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {entryName}
                          </div>
                          {entry.subtitle && (
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                              {localizeSearchSubtitle(entry.subtitle, language)}
                            </div>
                          )}
                        </div>
                      </div>
                      <span
                        className={cn(
                          'text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 mt-0.5 whitespace-nowrap',
                          ENTITY_BADGE_STYLES[entry.entityType]
                        )}
                      >
                        {typeLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="px-3 py-1.5 bg-zinc-50 dark:bg-zinc-950/60 border-t border-zinc-100 dark:border-zinc-800 text-[10px] text-zinc-400 flex items-center justify-between">
                <span>↑↓ {language === 'vi' ? 'chọn · Enter mở · Esc đóng' : 'navigate · Enter open · Esc close'}</span>
                <span className="font-mono">{results.length}</span>
              </div>
            </>
          ) : (
            <div className="px-3 py-3 text-zinc-400 text-xs text-center">
              {t.search.noResults}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
