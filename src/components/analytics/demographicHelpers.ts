import type {
  CompanyEmployeeBand,
  CompanyIndustry,
  PoiCategory,
  WardDemographicMetric,
} from '@/types/market';
import type { Language } from '@/lib/i18n/translations';
import {
  COMPANY_INDUSTRY_COLORS,
  getCompanyIndustryLabel,
  getEmployeeBandLabel,
  getPoiCategoryLabel,
  POI_CATEGORY_COLORS,
} from '@/lib/i18n/categoryTranslations';
import { translations } from '@/lib/i18n/translations';

export interface AgeChartDatum {
  key: 'under18' | 'genZ' | 'workingAge' | 'above45';
  label: string;
  pct: number;
  count: number | null;
  color: string;
}

export interface GenderChartDatum {
  key: 'male' | 'female';
  name: string;
  value: number;
  count: number | null;
  color: string;
}

export interface TopWardChartDatum {
  code: string;
  name: string;
  shortName: string;
  population: number;
  density: number;
  value: number;
}

export interface CategoryBreakdownDatum {
  key: string;
  label: string;
  count: number;
  pct: number;
  color: string;
}

export const AGE_COLORS: Record<AgeChartDatum['key'], string> = {
  under18: '#94a3b8',
  genZ: '#6366f1',
  workingAge: '#10b981',
  above45: '#f59e0b',
};

export const GENDER_COLORS: Record<GenderChartDatum['key'], string> = {
  male: '#3b82f6',
  female: '#ec4899',
};

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function getMissingDataLabel(language: Language): string {
  return language === 'vi' ? 'Chưa có dữ liệu' : 'No data';
}

export function formatCount(value: number | null | undefined, language: Language): string {
  if (!isFiniteNumber(value)) return getMissingDataLabel(language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  return new Intl.NumberFormat(locale).format(Math.round(value));
}

export function formatCompactNumber(value: number | null | undefined, language: Language): string {
  if (!isFiniteNumber(value)) return getMissingDataLabel(language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  if (Math.abs(value) >= 1_000_000) {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value / 1_000_000)}M`;
  }
  if (Math.abs(value) >= 1_000) {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value / 1_000)}k`;
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

export function formatDensity(value: number | null | undefined, language: Language): string {
  if (!isFiniteNumber(value)) return getMissingDataLabel(language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)} ${
    language === 'vi' ? 'người/km²' : 'ppl/km²'
  }`;
}

export function formatAreaKm2(value: number | null | undefined, language: Language): string {
  if (!isFiniteNumber(value)) return getMissingDataLabel(language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: value < 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value)} km²`;
}

export function formatRoadLengthKm(value: number | null | undefined, language: Language): string {
  if (!isFiniteNumber(value)) return getMissingDataLabel(language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: value < 10 ? 2 : 1,
    maximumFractionDigits: 2,
  }).format(value)} km`;
}

export function formatPercent(
  value: number | null | undefined,
  language: Language,
  decimals = 1
): string {
  if (!isFiniteNumber(value)) return getMissingDataLabel(language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  return `${new Intl.NumberFormat(locale, {
    maximumFractionDigits: decimals,
  }).format(value)}%`;
}

export function formatCurrencyVnd(
  amount: number | null | undefined,
  language: Language
): string {
  if (!isFiniteNumber(amount)) return getMissingDataLabel(language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  if (amount >= 1_000_000) {
    const unit = language === 'vi' ? 'tr VNĐ' : 'M VND';
    return `${new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    }).format(amount / 1_000_000)} ${unit}`;
  }
  return `${new Intl.NumberFormat(locale).format(Math.round(amount))} ${
    language === 'vi' ? 'VNĐ' : 'VND'
  }`;
}

export function formatCoordinates(coords: [number, number]): string {
  const [lng, lat] = coords;
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function buildAgeChartData(
  demo: WardDemographicMetric | null | undefined,
  language: Language
): AgeChartDatum[] {
  if (!demo?.ageGroups) return [];
  const t = translations[language] ?? translations.vi;
  const pop = isFiniteNumber(demo.population) ? demo.population : null;
  const keys: AgeChartDatum['key'][] = ['under18', 'genZ', 'workingAge', 'above45'];

  return keys
    .map((key) => {
      const pct = demo.ageGroups?.[key];
      if (!isFiniteNumber(pct)) return null;
      return {
        key,
        label: t.drawer.charts[key],
        pct: Number(pct.toFixed(1)),
        count: pop !== null ? Math.round((pop * pct) / 100) : null,
        color: AGE_COLORS[key],
      };
    })
    .filter((d): d is AgeChartDatum => d !== null);
}

export function buildGenderChartData(
  demo: WardDemographicMetric | null | undefined,
  language: Language
): GenderChartDatum[] {
  if (!demo?.genderRatio) return [];
  const t = translations[language] ?? translations.vi;
  const pop = isFiniteNumber(demo.population) ? demo.population : null;
  const male = demo.genderRatio.male;
  const female = demo.genderRatio.female;

  const items: GenderChartDatum[] = [];
  if (isFiniteNumber(male)) {
    items.push({
      key: 'male',
      name: t.drawer.charts.male,
      value: Number(male.toFixed(1)),
      count: pop !== null ? Math.round((pop * male) / 100) : null,
      color: GENDER_COLORS.male,
    });
  }
  if (isFiniteNumber(female)) {
    items.push({
      key: 'female',
      name: t.drawer.charts.female,
      value: Number(female.toFixed(1)),
      count: pop !== null ? Math.round((pop * female) / 100) : null,
      color: GENDER_COLORS.female,
    });
  }
  return items;
}

export function computeSexRatioPer100Female(
  demo: WardDemographicMetric | null | undefined
): number | null {
  const male = demo?.genderRatio?.male;
  const female = demo?.genderRatio?.female;
  if (!isFiniteNumber(male) || !isFiniteNumber(female) || female <= 0) return null;
  return Number(((male / female) * 100).toFixed(1));
}

function shortenWardName(name: string): string {
  return name
    .replace(/^Phường\s+/i, '')
    .replace(/^Xã\s+/i, '')
    .replace(/^Đặc khu\s+/i, '');
}

export function buildTopWardsChartData(
  topWards: Array<{ code: string; name: string; population: number; density: number }>,
  metric: 'population' | 'density'
): TopWardChartDatum[] {
  return [...topWards]
    .sort((a, b) => b[metric] - a[metric])
    .slice(0, 8)
    .map((w) => ({
      code: w.code,
      name: w.name,
      shortName: shortenWardName(w.name),
      population: w.population,
      density: w.density,
      value: w[metric],
    }));
}

export function buildPoiCategoryChartData(
  counts: Record<PoiCategory, number>,
  language: Language
): CategoryBreakdownDatum[] {
  const entries = Object.entries(counts) as Array<[PoiCategory, number]>;
  const total = entries.reduce((sum, [, n]) => sum + (isFiniteNumber(n) ? n : 0), 0);

  return entries
    .map(([category, count]) => ({
      key: category,
      label: getPoiCategoryLabel(category, language),
      count: isFiniteNumber(count) ? count : 0,
      pct: total > 0 ? Number((((count || 0) / total) * 100).toFixed(1)) : 0,
      color: POI_CATEGORY_COLORS[category] ?? '#64748b',
    }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
}

export function buildCompanyIndustryChartData(
  counts: Record<CompanyIndustry, number>,
  language: Language
): CategoryBreakdownDatum[] {
  const entries = Object.entries(counts) as Array<[CompanyIndustry, number]>;
  const total = entries.reduce((sum, [, n]) => sum + (isFiniteNumber(n) ? n : 0), 0);

  return entries
    .map(([industry, count]) => ({
      key: industry,
      label: getCompanyIndustryLabel(industry, language),
      count: isFiniteNumber(count) ? count : 0,
      pct: total > 0 ? Number((((count || 0) / total) * 100).toFixed(1)) : 0,
      color: COMPANY_INDUSTRY_COLORS[industry] ?? '#6366f1',
    }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
}

export function buildCompanyBandChartData(
  counts: Record<CompanyEmployeeBand, number>,
  language: Language
): CategoryBreakdownDatum[] {
  const bandColors: Record<CompanyEmployeeBand, string> = {
    micro: '#94a3b8',
    small: '#38bdf8',
    medium: '#6366f1',
    large: '#7c3aed',
  };
  const entries = Object.entries(counts) as Array<[CompanyEmployeeBand, number]>;
  const total = entries.reduce((sum, [, n]) => sum + (isFiniteNumber(n) ? n : 0), 0);

  return entries.map(([band, count]) => ({
    key: band,
    label: getEmployeeBandLabel(band, language),
    count: isFiniteNumber(count) ? count : 0,
    pct: total > 0 ? Number((((count || 0) / total) * 100).toFixed(1)) : 0,
    color: bandColors[band],
  }));
}
