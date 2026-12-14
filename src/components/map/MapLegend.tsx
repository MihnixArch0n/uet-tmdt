'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { EcommerceMetric } from '@/types/market';
import {
  CHOROPLETH_COLORS,
  computeChoroplethScale,
  loadEcommerceIndex,
} from '@/lib/ecommerceData';
import {
  POPULATION_DENSITY_GRADIENT,
  POPULATION_DENSITY_LEGEND_TICKS,
  POPULATION_MISSING_DATA_COLOR,
  POPULATION_TOTAL_GRADIENT,
  POPULATION_TOTAL_LEGEND_TICKS,
} from '@/components/layers/populationConstants';

export function MapLegend() {
  const showDemographics = useMapStore((s) => s.layers.demographics);
  const showEcommerce = useMapStore((s) => s.layers.ecommerce);
  const showPois = useMapStore((s) => s.layers.pois);
  const activeEcommerceMetric = useMapStore((s) => s.activeEcommerceMetric);
  const populationMetricMode = useMapStore((s) => s.populationMetricMode);
  const activeAdminLevel = useMapStore((s) => s.activeAdminLevel);
  const { t, language } = useTranslation();

  const hasThematicLegend = showEcommerce || showDemographics;

  const [records, setRecords] = useState<EcommerceMetric[]>([]);

  useEffect(() => {
    if (!showEcommerce) return;
    let mounted = true;
    loadEcommerceIndex()
      .then((index) => {
        if (mounted) setRecords(Object.values(index));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [showEcommerce]);

  const scopedRecords = useMemo(
    () =>
      activeAdminLevel === 'country'
        ? records.filter((r) => r.code === 'VN')
        : records.filter((r) => r.code !== 'VN'),
    [records, activeAdminLevel]
  );

  const scale = useMemo(
    () => computeChoroplethScale(scopedRecords, activeEcommerceMetric),
    [scopedRecords, activeEcommerceMetric]
  );

  const isPopulationTotal = populationMetricMode === 'population';
  const metricTitle = showEcommerce
    ? t.ecommerceMetrics[activeEcommerceMetric]
    : isPopulationTotal
    ? language === 'vi'
      ? 'Quy mô Dân số'
      : 'Total Population'
    : t.legend.titleDemographics;

  const metricUnit = showEcommerce
    ? scale.unit
    : isPopulationTotal
    ? language === 'vi'
      ? 'người'
      : 'ppl'
    : t.drawer.densityUnit;

  const populationGradient = isPopulationTotal
    ? POPULATION_TOTAL_GRADIENT
    : POPULATION_DENSITY_GRADIENT;
  const populationTicks = isPopulationTotal
    ? POPULATION_TOTAL_LEGEND_TICKS
    : POPULATION_DENSITY_LEGEND_TICKS;

  if (!hasThematicLegend && !showPois) {
    return null;
  }

  return (
    <div
      data-testid="map-legend"
      className="bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-xl p-3 shadow-xl border border-zinc-200 dark:border-zinc-800 text-xs w-60 transition-colors"
    >
      {hasThematicLegend && (
        <>
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {metricTitle}
            </span>
            {metricUnit && (
              <span className="text-[10px] text-zinc-500 dark:text-zinc-400 shrink-0">
                {metricUnit}
              </span>
            )}
          </div>

          {showEcommerce ? (
            <div className="space-y-1.5">
              <div
                className="h-2.5 w-full rounded-full"
                style={{
                  background: `linear-gradient(to right, ${CHOROPLETH_COLORS.join(', ')})`,
                }}
              />
              {scale.hasData && scale.stops.length >= 3 ? (
                <div className="flex justify-between text-[10px] text-zinc-500 dark:text-zinc-400">
                  <span>{scale.stops[0].label}</span>
                  <span>{scale.stops[2].label}</span>
                  <span>{scale.stops[scale.stops.length - 1].label}</span>
                </div>
              ) : (
                <div className="flex justify-between text-[10px] text-zinc-500 dark:text-zinc-400">
                  <span>{t.legend.low}</span>
                  <span>{t.legend.medium}</span>
                  <span>{t.legend.high}</span>
                </div>
              )}
              <div className="flex items-center gap-1.5 pt-1 text-[10px] text-zinc-500 dark:text-zinc-400">
                <span className="w-3 h-2.5 rounded-sm bg-zinc-400 dark:bg-zinc-600 inline-block shrink-0" />
                <span>{t.ecommerceMetrics.noData}</span>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div
                className="h-2.5 w-full rounded-full border border-zinc-200/60 dark:border-zinc-700/60"
                style={{ background: populationGradient }}
              />
              <div className="flex justify-between text-[10px] text-zinc-500 dark:text-zinc-400">
                {populationTicks.map((tick) => (
                  <span key={tick}>{tick}</span>
                ))}
              </div>
              <div className="flex items-center gap-1.5 pt-1 text-[10px] text-zinc-500 dark:text-zinc-400">
                <span
                  className="w-3 h-2.5 rounded-sm border border-zinc-300 dark:border-zinc-600 inline-block shrink-0"
                  style={{ backgroundColor: POPULATION_MISSING_DATA_COLOR }}
                />
                <span>{t.aiDialog.noData}</span>
              </div>
            </div>
          )}
        </>
      )}

      {showPois && (
        <div
          className={`flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400 ${
            hasThematicLegend ? 'mt-3 pt-2 border-t border-zinc-200 dark:border-zinc-800' : ''
          }`}
        >
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
            {t.legend.warehouse}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" />
            {t.legend.mall}
          </span>
        </div>
      )}
    </div>
  );
}
