'use client';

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
import type { DemographicMetric, EcommerceMetric } from '@/types/market';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { useMapStore } from '@/store/useMapStore';
import {
  AgeChartDatum,
  asDemographicRecord,
  buildAgeChartData,
  buildGenderChartData,
  buildUrbanRuralData,
  computeSexRatioPer100Female,
  formatCount,
  getMissingDataLabel,
  isFiniteNumber,
} from './demographicHelpers';

const AGE_COLORS = ['#94a3b8', '#6366f1', '#10b981', '#f59e0b'];
const GENDER_COLORS = ['#3b82f6', '#ec4899'];
const URBAN_COLORS = ['#0ea5e9', '#34d399'];

interface Props {
  demographics?: DemographicMetric | null;
  ecommerce?: EcommerceMetric | null;
}

interface CategoryDatum {
  name: string;
  share: number;
  growthRate: number | null;
}

function EmptyChartNotice({ message }: { message: string }) {
  return (
    <div className="h-32 w-full flex flex-col items-center justify-center gap-1 text-center px-4">
      <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{message}</span>
    </div>
  );
}

/**
 * =============================================================================
 * DEMOGRAPHIC & MARKET CHARTS (Recharts v3)
 * OWNED BY: MEMBER 3 (Đàm Hồng Quân)
 * Visualizations:
 * 1. 4 Age Groups Distribution (Under 18, Gen Z 18–25, Working 26–45, Above 45)
 * 2. Gender Ratio Donut Chart (Male vs Female + Sex Ratio per 100 females)
 * 3. Urbanization vs Rural Distribution (Recharts Bar + Breakdown Cards)
 * 4. Top E-Commerce Categories Breakdown
 * All charts safely display "Chưa có dữ liệu" / "No data" when values are null.
 * =============================================================================
 */
export function DemographicCharts({ demographics, ecommerce }: Props) {
  const { t, language } = useTranslation();
  const theme = useMapStore((state) => state.theme);

  const record = asDemographicRecord(demographics);
  const missingLabel = getMissingDataLabel(language);

  const { data: ageData, hasPartialMissing: hasPartialAgeMissing } = buildAgeChartData(
    record,
    language
  );
  const genderData = buildGenderChartData(record, language);
  const sexRatioPer100Female = computeSexRatioPer100Female(record);
  const urbanRuralData = buildUrbanRuralData(record, language);

  const categoryData: CategoryDatum[] = Array.isArray(ecommerce?.topCategories)
    ? ecommerce.topCategories
        .filter((cat) => cat && typeof cat.category === 'string' && isFiniteNumber(cat.marketShare))
        .map((cat) => ({
          name: cat.category,
          share: cat.marketShare,
          growthRate: isFiniteNumber(cat.growthRate) ? cat.growthRate : null,
        }))
    : [];

  const tooltipContentStyle = {
    backgroundColor: 'var(--popover)',
    borderColor: 'var(--border)',
    borderRadius: '8px',
    color: 'var(--popover-foreground)',
    fontSize: '12px',
  };

  const axisTickColor = theme === 'dark' ? '#a1a1aa' : '#52525b';
  const gridStrokeColor = theme === 'dark' ? '#27272a' : '#e4e4e7';
  const isAgeEstimated = Boolean(record?.estimatedFields?.includes('ageGroups'));
  const isCategoriesEstimated = Boolean(ecommerce?.estimatedFields?.includes('topCategories'));

  return (
    <div className="space-y-5 mt-2 pb-1">
      {/* 1. 4 Age Groups Distribution */}
      <section>
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate">
              {t.charts.ageTitle} (%)
            </h4>
            {isAgeEstimated && ageData.length > 0 && (
              <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 shrink-0">
                {t.drawer.estimatedWeightedBadge}
              </span>
            )}
          </div>
          {ageData.length > 0 && (
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 shrink-0">
              {language === 'vi' ? 'Mục tiêu TMĐT: 18–45' : 'Core E-Com: 18–45'}
            </span>
          )}
        </div>

        <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-zinc-100 dark:border-zinc-800/80">
          {ageData.length > 0 ? (
            <>
              <div className="h-[175px] w-full">
                <ResponsiveContainer width="100%" height={175} minWidth={0}>
                  <BarChart
                    data={ageData}
                    layout="vertical"
                    margin={{ top: 4, right: 18, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      horizontal={false}
                      stroke={gridStrokeColor}
                    />
                    <XAxis
                      type="number"
                      domain={[0, (dataMax: number) => Math.max(60, Math.ceil(dataMax / 10) * 10)]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 10, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      dataKey="label"
                      type="category"
                      width={106}
                      tick={{ fontSize: 10, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={tooltipContentStyle}
                      formatter={(value, _name, item) => {
                        const datum = item.payload as AgeChartDatum | undefined;
                        const countText =
                          datum?.count !== null && datum?.count !== undefined
                            ? ` (~${formatCount(datum.count, language)})`
                            : '';
                        return [
                          `${value ?? 0}%${countText}`,
                          language === 'vi' ? 'Tỷ trọng' : 'Share',
                        ];
                      }}
                    />
                    <Bar dataKey="pct" radius={[0, 6, 6, 0]} barSize={20}>
                      {ageData.map((entry, index) => (
                        <Cell
                          key={entry.key}
                          fill={AGE_COLORS[index % AGE_COLORS.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Age Group Summary Pills */}
              <div className="grid grid-cols-2 gap-1.5 mt-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                {ageData.map((item, idx) => (
                  <div
                    key={item.key}
                    className={`flex items-center justify-between px-2 py-1 rounded-lg text-[11px] ${
                      item.isTarget
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/30 text-zinc-800 dark:text-zinc-100'
                        : 'bg-white/70 dark:bg-zinc-900/50 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: AGE_COLORS[idx % AGE_COLORS.length] }}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="font-semibold ml-1">{item.pct}%</span>
                  </div>
                ))}
              </div>

              {hasPartialAgeMissing && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1.5">
                  {language === 'vi'
                    ? '* Một số nhóm tuổi chưa có dữ liệu chính thức.'
                    : '* Some age brackets do not have published data.'}
                </p>
              )}
            </>
          ) : (
            <EmptyChartNotice
              message={
                language === 'vi'
                  ? `${missingLabel} (cơ cấu 4 nhóm tuổi)`
                  : `${missingLabel} (age group distribution)`
              }
            />
          )}
        </div>
      </section>

      {/* 2. Gender Ratio Donut Chart */}
      <section>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            {language === 'vi' ? 'Tỷ lệ giới tính (Nam / Nữ)' : 'Gender Ratio (Male / Female)'}
          </h4>
          {sexRatioPer100Female && (
            <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
              {sexRatioPer100Female}{' '}
              {language === 'vi' ? 'nam / 100 nữ' : 'males / 100 females'}
            </span>
          )}
        </div>

        <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-zinc-100 dark:border-zinc-800/80">
          {genderData.length > 0 ? (
            <div className="grid grid-cols-5 items-center gap-2">
              <div className="col-span-2 h-[126px]">
                <ResponsiveContainer width="100%" height={126} minWidth={0}>
                  <PieChart>
                    <Pie
                      data={genderData}
                      cx="50%"
                      cy="50%"
                      innerRadius={32}
                      outerRadius={50}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {genderData.map((entry, index) => (
                        <Cell
                          key={entry.key}
                          fill={GENDER_COLORS[index % GENDER_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={tooltipContentStyle}
                      formatter={(value) => [`${value ?? 0}%`, language === 'vi' ? 'Tỷ lệ' : 'Ratio']}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="col-span-3 space-y-2">
                {genderData.map((entry, index) => (
                  <div
                    key={entry.key}
                    className="flex items-center justify-between p-2 rounded-lg bg-white/80 dark:bg-zinc-900/60 border border-zinc-100 dark:border-zinc-800"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: GENDER_COLORS[index % GENDER_COLORS.length] }}
                      />
                      <div>
                        <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                          {entry.name}
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {entry.count !== null
                            ? `~${formatCount(entry.count, language)}`
                            : missingLabel}
                        </div>
                      </div>
                    </div>
                    <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      {entry.value}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <EmptyChartNotice
              message={
                language === 'vi'
                  ? `${missingLabel} (tỷ lệ giới tính)`
                  : `${missingLabel} (gender ratio)`
              }
            />
          )}
        </div>
      </section>

      {/* 3. Urbanization Rate (Urban vs Rural Chart) */}
      <section>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            {language === 'vi'
              ? 'Cơ cấu đô thị hóa (Thành thị / Nông thôn)'
              : 'Urbanization Split (Urban / Rural)'}
          </h4>
        </div>

        <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-zinc-100 dark:border-zinc-800/80">
          {urbanRuralData.length > 0 ? (
            <>
              <div className="h-[96px] w-full">
                <ResponsiveContainer width="100%" height={96} minWidth={0}>
                  <BarChart
                    data={urbanRuralData}
                    layout="vertical"
                    margin={{ top: 2, right: 18, left: 4, bottom: 2 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      horizontal={false}
                      stroke={gridStrokeColor}
                    />
                    <XAxis
                      type="number"
                      domain={[0, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 10, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      dataKey="name"
                      type="category"
                      width={76}
                      tick={{ fontSize: 10, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={tooltipContentStyle}
                      formatter={(value) => [`${value ?? 0}%`, language === 'vi' ? 'Tỷ lệ' : 'Share']}
                    />
                    <Bar dataKey="pct" radius={[0, 6, 6, 0]} barSize={18}>
                      {urbanRuralData.map((entry, idx) => (
                        <Cell key={entry.key} fill={URBAN_COLORS[idx % URBAN_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                {urbanRuralData.map((entry, idx) => (
                  <div
                    key={entry.key}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-zinc-900/60 border border-zinc-100 dark:border-zinc-800"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: URBAN_COLORS[idx % URBAN_COLORS.length] }}
                        />
                        <span className="truncate">{entry.name}</span>
                      </div>
                      <div className="text-[10px] text-zinc-400">
                        {entry.count !== null
                          ? `~${formatCount(entry.count, language)}`
                          : missingLabel}
                      </div>
                    </div>
                    <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      {entry.pct}%
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <EmptyChartNotice
              message={
                language === 'vi'
                  ? `${missingLabel} (tỷ lệ đô thị hóa)`
                  : `${missingLabel} (urbanization rate)`
              }
            />
          )}
        </div>
      </section>

      {/* 4. Top Hot E-Commerce Product Categories */}
      <section>
        <div className="flex items-center justify-between gap-2 mb-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate">
            {language === 'vi' ? 'Ngành hàng TMĐT nổi bật (%)' : 'Top E-Commerce Categories (%)'}
          </h4>
          {isCategoriesEstimated && categoryData.length > 0 && (
            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 shrink-0">
              {t.drawer.estimatedWeightedBadge}
            </span>
          )}
        </div>
        <div className="min-h-[140px] w-full bg-zinc-50 dark:bg-zinc-800/50 rounded-xl p-2.5 border border-zinc-100 dark:border-zinc-800/80">
          {categoryData.length > 0 ? (
            <div className="h-[165px] w-full">
              <ResponsiveContainer width="100%" height={165} minWidth={0}>
                <BarChart
                  data={categoryData}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 6, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                    stroke={gridStrokeColor}
                  />
                  <XAxis
                    type="number"
                    domain={[0, (dataMax: number) => Math.max(50, Math.ceil(dataMax / 10) * 10)]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fontSize: 10, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    dataKey="name"
                    type="category"
                    width={108}
                    tick={{ fontSize: 10, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipContentStyle}
                    formatter={(value, _name, item) => {
                      const datum = item.payload as CategoryDatum | undefined;
                      const growth =
                        datum?.growthRate !== null && datum?.growthRate !== undefined
                          ? ` (${datum.growthRate >= 0 ? '+' : ''}${datum.growthRate}% YoY)`
                          : '';
                      return [
                        `${value ?? 0}%${growth}`,
                        language === 'vi' ? 'Thị phần' : 'Market Share',
                      ];
                    }}
                  />
                  <Bar dataKey="share" fill="#6366f1" radius={[0, 5, 5, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChartNotice
              message={
                language === 'vi'
                  ? `${missingLabel} (ngành hàng TMĐT)`
                  : `${missingLabel} (e-commerce categories)`
              }
            />
          )}
        </div>
      </section>
    </div>
  );
}
