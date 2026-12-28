'use client';

import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  COMPANY_INDUSTRY_COLORS,
  getCompanyIndustryLabel,
  getPoiCategoryLabel,
  getRoadClassLabel,
  POI_CATEGORY_COLORS,
  ROAD_CLASS_COLORS,
} from '@/lib/i18n/categoryTranslations';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { useMapStore } from '@/store/useMapStore';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
} from '@/types/market';
import {
  POPULATION_DENSITY_GRADIENT,
  POPULATION_DENSITY_LEGEND_TICKS,
  POPULATION_MISSING_DATA_COLOR,
  POPULATION_TOTAL_GRADIENT,
  POPULATION_TOTAL_LEGEND_TICKS,
} from '@/components/layers/populationConstants';

export function MapLegend() {
  const isCollapsed = useMapStore((s) => s.isMapLegendCollapsed);
  const setMapLegendCollapsed = useMapStore((s) => s.setMapLegendCollapsed);
  const didInitCollapseRef = useRef(false);

  useEffect(() => {
    if (didInitCollapseRef.current) return;
    didInitCollapseRef.current = true;
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setMapLegendCollapsed(true);
    }
  }, [setMapLegendCollapsed]);

  const showWardPopulation = useMapStore((s) => s.layers.wardPopulation);
  const showRoads = useMapStore((s) => s.layers.roads);
  const showPois = useMapStore((s) => s.layers.pois);
  const showCompanies = useMapStore((s) => s.layers.companies);
  const populationMetricMode = useMapStore((s) => s.populationMetricMode);
  const { t, language } = useTranslation();

  const hasAnyLegend = showWardPopulation || showRoads || showPois || showCompanies;
  if (!hasAnyLegend) return null;

  const isPopulationTotal = populationMetricMode === 'population';
  const populationGradient = isPopulationTotal
    ? POPULATION_TOTAL_GRADIENT
    : POPULATION_DENSITY_GRADIENT;
  const populationTicks = isPopulationTotal
    ? POPULATION_TOTAL_LEGEND_TICKS
    : POPULATION_DENSITY_LEGEND_TICKS;

  return (
    <div
      data-testid="map-legend"
      className="bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-xl p-2.5 shadow-xl border border-zinc-200 dark:border-zinc-800 text-xs w-64 transition-colors"
    >
      <button
        type="button"
        onClick={() => setMapLegendCollapsed(!isCollapsed)}
        className="w-full flex items-center justify-between gap-2 text-[11px] font-bold text-zinc-900 dark:text-zinc-100 cursor-pointer"
      >
        <span>{t.layers.legendTitle}</span>
        {isCollapsed ? (
          <ChevronUp className="w-3.5 h-3.5 text-zinc-500" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
        )}
      </button>

      {!isCollapsed && (
        <div className="mt-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5 max-h-[42vh] overflow-y-auto pr-0.5">
          {/* Ward Population Gradient */}
          {showWardPopulation && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                  {isPopulationTotal
                    ? language === 'vi'
                      ? 'Dân số phường/xã'
                      : 'Ward Population'
                    : language === 'vi'
                    ? 'Mật độ dân số'
                    : 'Population Density'}
                </span>
                <span className="text-zinc-400">
                  {isPopulationTotal
                    ? language === 'vi'
                      ? 'người'
                      : 'ppl'
                    : language === 'vi'
                    ? 'ng/km²'
                    : 'ppl/km²'}
                </span>
              </div>
              <div
                className="h-2.5 w-full rounded-full border border-zinc-200/70 dark:border-zinc-700/70"
                style={{ background: populationGradient }}
              />
              <div className="flex justify-between text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                {populationTicks.map((tick) => (
                  <span key={tick}>{tick}</span>
                ))}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                <span
                  className="w-2.5 h-2 rounded-sm border border-zinc-300 dark:border-zinc-600 inline-block shrink-0"
                  style={{ backgroundColor: POPULATION_MISSING_DATA_COLOR }}
                />
                <span>{t.app.noData}</span>
              </div>
            </div>
          )}

          {/* Road Network Swatches */}
          {showRoads && (
            <div
              className={`space-y-1 ${
                showWardPopulation ? 'pt-2 border-t border-zinc-200/80 dark:border-zinc-800' : ''
              }`}
            >
              <div className="text-[10px] font-semibold text-zinc-700 dark:text-zinc-300">
                {t.layers.items.roads.label}
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[10px] text-zinc-600 dark:text-zinc-400">
                {ALL_ROAD_CLASSES.map((rc) => (
                  <span key={rc} className="flex items-center gap-1 min-w-0">
                    <span
                      className="inline-block w-4 shrink-0"
                      style={
                        rc === 'alley'
                          ? {
                              borderTop: `2px dashed ${ROAD_CLASS_COLORS[rc]}`,
                            }
                          : {
                              height: rc === 'arterial' ? '3px' : '2px',
                              borderRadius: '2px',
                              backgroundColor: ROAD_CLASS_COLORS[rc],
                            }
                      }
                    />
                    <span className="truncate">{getRoadClassLabel(rc, language)}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* POI Categories */}
          {showPois && (
            <div
              className={`space-y-1 ${
                showWardPopulation || showRoads
                  ? 'pt-2 border-t border-zinc-200/80 dark:border-zinc-800'
                  : ''
              }`}
            >
              <div className="text-[10px] font-semibold text-zinc-700 dark:text-zinc-300">
                {t.layers.items.pois.label}
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px] text-zinc-600 dark:text-zinc-400">
                {ALL_POI_CATEGORIES.map((cat) => (
                  <span key={cat} className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white dark:border-zinc-800 shadow-sm shrink-0"
                      style={{ backgroundColor: POI_CATEGORY_COLORS[cat] }}
                    />
                    <span className="truncate">{getPoiCategoryLabel(cat, language)}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Company Industries */}
          {showCompanies && (
            <div
              className={`space-y-1 ${
                showWardPopulation || showRoads || showPois
                  ? 'pt-2 border-t border-zinc-200/80 dark:border-zinc-800'
                  : ''
              }`}
            >
              <div className="text-[10px] font-semibold text-zinc-700 dark:text-zinc-300">
                {t.layers.items.companies.label}
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px] text-zinc-600 dark:text-zinc-400">
                {ALL_COMPANY_INDUSTRIES.map((ind) => (
                  <span key={ind} className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full border-2 border-white dark:border-zinc-800 shadow-sm shrink-0"
                      style={{ backgroundColor: COMPANY_INDUSTRY_COLORS[ind] }}
                    />
                    <span className="truncate">{getCompanyIndustryLabel(ind, language)}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
