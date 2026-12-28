'use client';

import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CompanyIndustry,
  PoiCategory,
  WardDemographicMetric,
} from '@/types/market';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  buildAgeChartData,
  buildCompanyIndustryChartData,
  buildGenderChartData,
  buildPoiCategoryChartData,
  buildTopWardsChartData,
  computeSexRatioPer100Female,
  formatCompactNumber,
  formatCount,
  getMissingDataLabel,
} from './demographicHelpers';

function useChartTheme() {
  const theme = useMapStore((s) => s.theme);
  const isDark = theme === 'dark';
  return {
    isDark,
    gridColor: isDark ? '#27272a' : '#e4e4e7',
    axisColor: isDark ? '#a1a1aa' : '#52525b',
    tooltipStyle: {
      backgroundColor: isDark ? '#18181b' : '#ffffff',
      borderColor: isDark ? '#3f3f46' : '#e4e4e7',
      borderRadius: '10px',
      fontSize: '12px',
      color: isDark ? '#f4f4f5' : '#18181b',
      boxShadow: '0 10px 25px -5px rgb(0 0 0 / 0.15)',
    },
    tooltipItemStyle: {
      color: isDark ? '#f4f4f5' : '#18181b',
    },
    tooltipLabelStyle: {
      color: isDark ? '#e4e4e7' : '#18181b',
      fontWeight: 600,
    },
    barCursor: {
      fill: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)',
    },
  };
}

function ChartCard({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 truncate">
          {title}
        </h3>
        {badge}
      </div>
      {children}
    </div>
  );
}

function EmptyChartNotice({ message }: { message: string }) {
  return (
    <div className="h-28 w-full flex items-center justify-center text-xs text-zinc-400 dark:text-zinc-500 text-center px-3">
      {message}
    </div>
  );
}

// ── 1. Top 8 Wards (Population / Density toggle) ────────────────────────────
export function TopWardsChart({
  topWards,
  topWardsByDensity,
  onSelectWard,
}: {
  topWards: Array<{ code: string; name: string; population: number; density: number }>;
  topWardsByDensity?: Array<{ code: string; name: string; population: number; density: number }>;
  onSelectWard?: (code: string) => void;
}) {
  const [metric, setMetric] = useState<'population' | 'density'>('population');
  const { t, language } = useTranslation();
  const {
    gridColor,
    axisColor,
    tooltipStyle,
    tooltipItemStyle,
    tooltipLabelStyle,
    barCursor,
  } = useChartTheme();

  const sourceWards =
    metric === 'density' ? (topWardsByDensity ?? topWards) : topWards;
  const data = buildTopWardsChartData(sourceWards, metric);

  return (
    <ChartCard
      title={t.drawer.charts.topWards}
      badge={
        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-zinc-200/80 dark:bg-zinc-800 text-[10px] font-semibold">
          <button
            type="button"
            onClick={() => setMetric('population')}
            className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
              metric === 'population'
                ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {language === 'vi' ? 'Dân số' : 'Pop'}
          </button>
          <button
            type="button"
            onClick={() => setMetric('density')}
            className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
              metric === 'density'
                ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {language === 'vi' ? 'Mật độ' : 'Dens'}
          </button>
        </div>
      }
    >
      {data.length === 0 ? (
        <EmptyChartNotice message={getMissingDataLabel(language)} />
      ) : (
        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 2, right: 12, left: 4, bottom: 2 }}
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={gridColor} />
              <XAxis
                type="number"
                tick={{ fontSize: 10, fill: axisColor }}
                tickFormatter={(v) => formatCompactNumber(Number(v), language)}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="shortName"
                width={96}
                tick={{ fontSize: 10, fill: axisColor }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                itemStyle={tooltipItemStyle}
                labelStyle={tooltipLabelStyle}
                cursor={barCursor}
                formatter={(value) => [
                  metric === 'population'
                    ? formatCount(Number(value), language)
                    : `${formatCount(Number(value), language)} ${language === 'vi' ? 'người/km²' : 'ppl/km²'}`,
                  metric === 'population' ? t.drawer.metrics.population : t.drawer.metrics.density,
                ]}
                labelFormatter={(_, payload) =>
                  payload?.[0]?.payload?.name ?? ''
                }
              />
              <Bar
                dataKey="value"
                radius={[0, 6, 6, 0]}
                isAnimationActive={false}
                className={onSelectWard ? 'cursor-pointer' : undefined}
                onClick={(entry) => {
                  const code = entry?.payload?.code;
                  if (typeof code === 'string' && onSelectWard) {
                    onSelectWard(code);
                  }
                }}
              >
                {data.map((entry, idx) => (
                  <Cell
                    key={entry.code}
                    fill={idx < 3 ? '#4f46e5' : '#818cf8'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}

// ── 2. Company Industry Breakdown ───────────────────────────────────────────
export function CompanyIndustryChart({
  counts,
}: {
  counts: Record<CompanyIndustry, number>;
}) {
  const { t, language } = useTranslation();
  const {
    gridColor,
    axisColor,
    tooltipStyle,
    tooltipItemStyle,
    tooltipLabelStyle,
    barCursor,
  } = useChartTheme();
  const data = buildCompanyIndustryChartData(counts, language);

  return (
    <ChartCard title={t.drawer.charts.companyIndustries}>
      {data.length === 0 ? (
        <EmptyChartNotice message={getMissingDataLabel(language)} />
      ) : (
        <div className="space-y-2.5">
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={data}
                layout="vertical"
                margin={{ top: 2, right: 12, left: 4, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={gridColor} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 10, fill: axisColor }}
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={126}
                  tick={{ fontSize: 10, fill: axisColor }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={tooltipItemStyle}
                  labelStyle={tooltipLabelStyle}
                  cursor={barCursor}
                  formatter={(value, _, item) => [
                    `${formatCount(Number(value), language)} (${item?.payload?.pct ?? 0}%)`,
                    t.drawer.metrics.companies,
                  ]}
                />
                <Bar dataKey="count" radius={[0, 5, 5, 0]} isAnimationActive={false}>
                  {data.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </ChartCard>
  );
}

// ── 3. POI Category Breakdown ───────────────────────────────────────────────
export function PoiCategoryChart({
  counts,
}: {
  counts: Record<PoiCategory, number>;
}) {
  const { t, language } = useTranslation();
  const { tooltipStyle, tooltipItemStyle, tooltipLabelStyle } = useChartTheme();
  const data = buildPoiCategoryChartData(counts, language);

  return (
    <ChartCard title={t.drawer.charts.poiBreakdown}>
      {data.length === 0 ? (
        <EmptyChartNotice message={getMissingDataLabel(language)} />
      ) : (
        <div className="flex items-center gap-3">
          <div className="w-28 h-28 shrink-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie
                  data={data}
                  dataKey="count"
                  nameKey="label"
                  innerRadius={26}
                  outerRadius={46}
                  paddingAngle={2}
                  strokeWidth={0}
                  isAnimationActive={false}
                >
                  {data.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={tooltipItemStyle}
                  labelStyle={tooltipLabelStyle}
                  formatter={(value, name, item) => [
                    `${formatCount(Number(value), language)} (${item?.payload?.pct ?? 0}%)`,
                    String(name),
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex-1 min-w-0 space-y-1.5">
            {data.map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-zinc-700 dark:text-zinc-300 truncate">{item.label}</span>
                </div>
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums shrink-0">
                  {item.count}
                  <span className="text-[10px] font-normal text-zinc-400 ml-1">
                    {item.pct}%
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </ChartCard>
  );
}

// ── 4. Age Group & Gender Ratio Charts (Province & Ward) ────────────────────
export function AgeGenderCharts({
  demographics,
}: {
  demographics: WardDemographicMetric | null | undefined;
}) {
  const { t, language } = useTranslation();
  const {
    gridColor,
    axisColor,
    tooltipStyle,
    tooltipItemStyle,
    tooltipLabelStyle,
    barCursor,
  } = useChartTheme();

  const ageData = buildAgeChartData(demographics, language);
  const genderData = buildGenderChartData(demographics, language);
  const sexRatio = computeSexRatioPer100Female(demographics);

  if (ageData.length === 0 && genderData.length === 0) {
    return (
      <ChartCard title={t.drawer.charts.ageDistribution}>
        <EmptyChartNotice message={getMissingDataLabel(language)} />
      </ChartCard>
    );
  }

  return (
    <div className="space-y-3">
      {/* Age Groups */}
      <ChartCard title={t.drawer.charts.ageDistribution}>
        {ageData.length === 0 ? (
          <EmptyChartNotice message={getMissingDataLabel(language)} />
        ) : (
          <div className="h-36 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={ageData}
                margin={{ top: 4, right: 6, left: -18, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: axisColor }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: axisColor }}
                  unit="%"
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={tooltipItemStyle}
                  labelStyle={tooltipLabelStyle}
                  cursor={barCursor}
                  formatter={(value, _, item) => {
                    const count = item?.payload?.count;
                    const countStr =
                      typeof count === 'number'
                        ? ` (${formatCount(count, language)})`
                        : '';
                    return [`${value}%${countStr}`, t.drawer.charts.ageDistribution];
                  }}
                />
                <Bar dataKey="pct" radius={[5, 5, 0, 0]} isAnimationActive={false}>
                  {ageData.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>

      {/* Gender Ratio */}
      <ChartCard
        title={t.drawer.charts.genderRatio}
        badge={
          sexRatio !== null ? (
            <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
              {sexRatio} ♂ / 100 ♀
            </span>
          ) : undefined
        }
      >
        {genderData.length === 0 ? (
          <EmptyChartNotice message={getMissingDataLabel(language)} />
        ) : (
          <div className="flex items-center gap-4">
            <div className="w-24 h-24 shrink-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart>
                  <Pie
                    data={genderData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={24}
                    outerRadius={40}
                    paddingAngle={2}
                    strokeWidth={0}
                    isAnimationActive={false}
                  >
                    {genderData.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    itemStyle={tooltipItemStyle}
                    labelStyle={tooltipLabelStyle}
                    formatter={(value, name, item) => {
                      const count = item?.payload?.count;
                      const countStr =
                        typeof count === 'number'
                          ? ` (${formatCount(count, language)})`
                          : '';
                      return [`${value}%${countStr}`, String(name)];
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex-1 space-y-2">
              {genderData.map((item) => (
                <div key={item.key} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-zinc-700 dark:text-zinc-300 font-medium">
                      {item.name}
                    </span>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-bold text-zinc-900 dark:text-zinc-100">
                      {item.value}%
                    </div>
                    {item.count !== null && (
                      <div className="text-[10px] text-zinc-400">
                        {formatCount(item.count, language)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </ChartCard>
    </div>
  );
}
