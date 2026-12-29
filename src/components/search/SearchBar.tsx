'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Compass,
  Landmark,
  Loader2,
  MapPin,
  Route,
  Search,
  X,
} from 'lucide-react';
import type { MarketSearchEntry, SearchEntityType } from '@/types/boundaries';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { getSearchEntityLabel, localizeUnitType } from '@/lib/i18n/boundaryTranslations';
import { resolveWardForCoordinates, searchMarketEntities } from '@/lib/boundaries';
import { loadAllMarketDatasets, normalizeQuery } from '@/lib/marketData';
import {
  searchHueExternalPlaces,
  type ExternalPlaceResult,
} from '@/lib/wemap/config';
import { cn } from '@/lib/utils';

type SearchOption =
  | { kind: 'local'; key: string; entry: MarketSearchEntry }
  | { kind: 'external'; key: string; place: ExternalPlaceResult };

function isDuplicateExternalPlace(
  place: ExternalPlaceResult,
  localItems: MarketSearchEntry[],
): boolean {
  const placeTitle = normalizeQuery(place.title);
  if (!placeTitle) return false;
  const [pLng, pLat] = place.center;

  return localItems.some((item) => {
    const [lLng, lLat] = item.center;
    if (Math.abs(pLng - lLng) > 0.0004 || Math.abs(pLat - lLat) > 0.0004) {
      return false;
    }
    const localName = normalizeQuery(item.name);
    const localNameEn = item.nameEn ? normalizeQuery(item.nameEn) : '';
    const matchesName =
      localName === placeTitle ||
      localName.includes(placeTitle) ||
      placeTitle.includes(localName) ||
      (localNameEn.length > 0 &&
        (localNameEn === placeTitle ||
          localNameEn.includes(placeTitle) ||
          placeTitle.includes(localNameEn)));
    return matchesName;
  });
}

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
  const [localResults, setLocalResults] = useState<MarketSearchEntry[]>([]);
  const [externalResults, setExternalResults] = useState<ExternalPlaceResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearchingLocal, setIsSearchingLocal] = useState(false);
  const [isSearchingExternal, setIsSearchingExternal] = useState(false);
  const [settledExternalQuery, setSettledExternalQuery] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const keyboardNavRef = useRef(false);
  const settledLocalQueryRef = useRef<string | null>(null);
  const settledExternalQueryRef = useRef<string | null>(null);
  const externalAbortRef = useRef<AbortController | null>(null);
  const localSeqRef = useRef(0);
  const externalSeqRef = useRef(0);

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

  // Query local 6-layer search index (90ms debounce)
  useEffect(() => {
    if (!isOpen) return;
    const seq = ++localSeqRef.current;
    const trimmed = query.trim();

    const timer = window.setTimeout(() => {
      if (localSeqRef.current === seq) setIsSearchingLocal(true);
      searchMarketEntities(query, { limit: 8 })
        .then((items) => {
          if (localSeqRef.current !== seq) return;
          settledLocalQueryRef.current = trimmed;
          setLocalResults(items);
          setActiveIndex(0);
        })
        .catch((err) => {
          console.error('Local search failed:', err);
          if (localSeqRef.current === seq) {
            settledLocalQueryRef.current = trimmed;
            setLocalResults([]);
          }
        })
        .finally(() => {
          if (localSeqRef.current === seq) setIsSearchingLocal(false);
        });
    }, trimmed ? 90 : 0);

    return () => window.clearTimeout(timer);
  }, [query, isOpen]);

  // Query external Hue-bounded geocoder in parallel (250ms debounce, min 2 chars)
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    const seq = ++externalSeqRef.current;

    if (trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    externalAbortRef.current = controller;
    const timer = window.setTimeout(() => {
      if (externalSeqRef.current === seq) setIsSearchingExternal(true);
      searchHueExternalPlaces(trimmed, language, controller.signal, { limit: 5 })
        .then((items) => {
          if (externalSeqRef.current !== seq || controller.signal.aborted) return;
          setExternalResults(items);
          settledExternalQueryRef.current = trimmed;
          setSettledExternalQuery(trimmed);
        })
        .catch(() => {
          if (externalSeqRef.current !== seq || controller.signal.aborted) return;
          setExternalResults([]);
          settledExternalQueryRef.current = trimmed;
          setSettledExternalQuery(trimmed);
        })
        .finally(() => {
          if (externalSeqRef.current === seq) {
            setIsSearchingExternal(false);
          }
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      if (externalAbortRef.current === controller) {
        externalAbortRef.current = null;
      }
    };
  }, [query, isOpen, language]);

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

  const visibleExternalResults = useMemo(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || settledExternalQuery !== trimmed) return [];
    return externalResults.filter(
      (place) => !isDuplicateExternalPlace(place, localResults),
    );
  }, [externalResults, localResults, query, settledExternalQuery]);

  const flatOptions = useMemo<SearchOption[]>(() => {
    const combined: SearchOption[] = localResults.map((entry) => ({
      kind: 'local',
      key: `local-${entry.entityType}-${entry.code}`,
      entry,
    }));
    for (const place of visibleExternalResults) {
      combined.push({
        kind: 'external',
        key: `external-${place.id}`,
        place,
      });
    }
    return combined;
  }, [localResults, visibleExternalResults]);

  const clampedActiveIndex =
    flatOptions.length > 0 ? Math.min(activeIndex, flatOptions.length - 1) : 0;

  useEffect(() => {
    if (!isOpen || !keyboardNavRef.current) return;
    keyboardNavRef.current = false;
    optionRefs.current[clampedActiveIndex]?.scrollIntoView({ block: 'nearest' });
  }, [clampedActiveIndex, isOpen]);

  const handleSelectLocal = async (entry: MarketSearchEntry) => {
    const displayName = language === 'en' && entry.nameEn ? entry.nameEn : entry.name;
    setQuery(displayName);
    settledLocalQueryRef.current = displayName.trim();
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

  const handleSelectExternal = async (place: ExternalPlaceResult) => {
    setQuery(place.title);
    settledLocalQueryRef.current = place.title.trim();
    settledExternalQueryRef.current = place.title.trim();
    setSettledExternalQuery(place.title.trim());
    setIsOpen(false);
    setActiveIndex(0);
    onAfterSelect?.();

    let ward: { code: string; name: string } | null = null;
    try {
      ward = await resolveWardForCoordinates(place.center);
    } catch {
      ward = null;
    }

    setSelectedEntity({
      type: 'place',
      id: place.id,
      name: place.title,
      address: place.subtitle || place.title,
      coordinates: place.center,
      wardCode: ward?.code ?? null,
      wardName: ward?.name ?? null,
      placeType: place.placeType,
      bbox: place.bbox,
    });

    if (
      place.bbox &&
      place.bbox.length === 4 &&
      place.bbox[0] !== place.bbox[2]
    ) {
      fitBounds(place.bbox, { duration: 850 });
    } else {
      flyTo(place.center, 16);
    }
  };

  const handleSelectOption = (option: SearchOption) => {
    if (option.kind === 'local') {
      void handleSelectLocal(option.entry);
    } else {
      void handleSelectExternal(option.place);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setIsOpen(true);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatOptions.length > 0) {
        keyboardNavRef.current = true;
        setActiveIndex((prev) => (prev + 1) % flatOptions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatOptions.length > 0) {
        keyboardNavRef.current = true;
        setActiveIndex((prev) => (prev - 1 + flatOptions.length) % flatOptions.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const trimmed = query.trim();
      if (trimmed !== settledLocalQueryRef.current) {
        const seq = ++localSeqRef.current;
        void (async () => {
          try {
            const fresh = await searchMarketEntities(query, { limit: 8 });
            if (localSeqRef.current !== seq) return;
            settledLocalQueryRef.current = trimmed;
            setLocalResults(fresh);
            setActiveIndex(0);
            if (fresh[0]) {
              await handleSelectLocal(fresh[0]);
            } else if (
              settledExternalQueryRef.current === trimmed &&
              visibleExternalResults[0]
            ) {
              await handleSelectExternal(visibleExternalResults[0]);
            }
          } catch (err) {
            console.error('Local search failed:', err);
          }
        })();
        return;
      }
      const target = flatOptions[clampedActiveIndex] ?? flatOptions[0];
      if (target) {
        handleSelectOption(target);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      inputRef.current?.blur();
    }
  };

  const trimmedQuery = query.trim();
  const showExternalSection = trimmedQuery.length >= 2;
  const externalSettledForCurrent = settledExternalQuery === trimmedQuery;
  const activeOption = flatOptions[clampedActiveIndex];
  const activeOptionId =
    isOpen && activeOption ? `market-search-option-${activeOption.key}` : undefined;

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
            const nextVal = e.target.value;
            setQuery(nextVal);
            if (nextVal.trim().length < 2) {
              setExternalResults([]);
              setIsSearchingExternal(false);
              settledExternalQueryRef.current = null;
              setSettledExternalQuery(null);
            }
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="w-full h-9 pl-9 pr-8 bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 rounded-xl text-sm border border-transparent focus:border-indigo-500 focus:bg-white dark:focus:bg-zinc-900 focus:outline-none transition-all"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              localSeqRef.current += 1;
              externalSeqRef.current += 1;
              externalAbortRef.current?.abort();
              externalAbortRef.current = null;
              settledLocalQueryRef.current = '';
              settledExternalQueryRef.current = '';
              setQuery('');
              setLocalResults([]);
              setExternalResults([]);
              setSettledExternalQuery('');
              setIsSearchingLocal(false);
              setIsSearchingExternal(false);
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
          {isSearchingLocal && flatOptions.length === 0 && !showExternalSection ? (
            <div className="px-3 py-3 text-zinc-400 text-xs text-center">
              {t.app.loadingData}
            </div>
          ) : flatOptions.length > 0 || showExternalSection ? (
            <>
              <div className="max-h-96 overflow-y-auto">
                {localResults.length > 0 && (
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                    <div className="px-3 py-1.5 bg-zinc-50/90 dark:bg-zinc-950/60 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 border-b border-zinc-100 dark:border-zinc-800">
                      {t.search.localGroupLabel}
                    </div>
                    {localResults.map((entry, idx) => {
                      const isActive = idx === clampedActiveIndex;
                      const entryName =
                        language === 'en' && entry.nameEn ? entry.nameEn : entry.name;
                      const typeLabel = getSearchEntityLabel(entry.entityType, language);
                      const optionKey = `local-${entry.entityType}-${entry.code}`;

                      return (
                        <button
                          key={optionKey}
                          ref={(el) => {
                            optionRefs.current[idx] = el;
                          }}
                          id={`market-search-option-${optionKey}`}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => void handleSelectLocal(entry)}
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
                )}

                {showExternalSection && (
                  <div
                    className={cn(
                      'divide-y divide-zinc-100 dark:divide-zinc-800/80',
                      localResults.length > 0 && 'border-t border-zinc-200 dark:border-zinc-800',
                    )}
                  >
                    <div className="px-3 py-1.5 bg-zinc-50/90 dark:bg-zinc-950/60 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                      <span>{t.search.externalGroupLabel}</span>
                      {(isSearchingExternal || !externalSettledForCurrent) && (
                        <Loader2 className="w-3 h-3 animate-spin text-indigo-500 shrink-0" />
                      )}
                    </div>

                    {isSearchingExternal && visibleExternalResults.length === 0 ? (
                      <div className="px-3 py-2.5 text-zinc-400 text-xs flex items-center justify-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t.search.searchingExternal}</span>
                      </div>
                    ) : visibleExternalResults.length > 0 ? (
                      visibleExternalResults.map((place, extIdx) => {
                        const flatIdx = localResults.length + extIdx;
                        const isActive = flatIdx === clampedActiveIndex;
                        const optionKey = `external-${place.id}`;

                        return (
                          <button
                            key={optionKey}
                            ref={(el) => {
                              optionRefs.current[flatIdx] = el;
                            }}
                            id={`market-search-option-${optionKey}`}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            onClick={() => void handleSelectExternal(place)}
                            className={cn(
                              'w-full px-3 py-2 text-left flex items-start justify-between gap-2 transition-colors cursor-pointer',
                              isActive
                                ? 'bg-indigo-50 dark:bg-indigo-950/60'
                                : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/70'
                            )}
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <MapPin className="w-3.5 h-3.5 text-sky-500 mt-0.5 shrink-0" />
                              <div className="min-w-0">
                                <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                  {place.title}
                                </div>
                                {place.subtitle && (
                                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2">
                                    {place.subtitle}
                                  </div>
                                )}
                              </div>
                            </div>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 mt-0.5 whitespace-nowrap bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/70">
                              Huế
                            </span>
                          </button>
                        );
                      })
                    ) : externalSettledForCurrent && !isSearchingExternal ? (
                      <div className="px-3 py-2.5 text-zinc-400 text-xs text-center">
                        {t.search.externalEmpty}
                      </div>
                    ) : (
                      <div className="px-3 py-2.5 text-zinc-400 text-xs flex items-center justify-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t.search.searchingExternal}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="px-3 py-1.5 bg-zinc-50 dark:bg-zinc-950/60 border-t border-zinc-100 dark:border-zinc-800 text-[10px] text-zinc-400 flex items-center justify-between">
                <span>↑↓ {language === 'vi' ? 'chọn · Enter mở · Esc đóng' : 'navigate · Enter open · Esc close'}</span>
                <span className="font-mono">{flatOptions.length}</span>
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
