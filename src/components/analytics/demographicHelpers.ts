import type { AdminLevel, DemographicMetric, EcommerceMetric } from '@/types/market';
import type { Language } from '@/lib/i18n/translations';

export type DataProvenance = 'official' | 'estimated' | 'missing';

/**
 * Runtime-safe representation of a Layer 2 demographic record.
 * Compatible with DemographicMetric in src/types/market.ts while gracefully
 * handling null values (missing fields) and transparent source metadata.
 */
export interface DemographicRecord {
  code: string;
  areaKm2?: number | null;
  population: number | null;
  density: number | null;
  genderRatio: {
    male: number | null;
    female: number | null;
  } | null;
  ageGroups: {
    under18: number | null;
    genZ: number | null;
    workingAge: number | null;
    above45: number | null;
  } | null;
  urbanizationRate: number | null;
  dataSource?: 'official' | 'estimated';
  sourceLabel?: string;
  referenceYear?: number;
  estimatedFields?: string[];
}

export interface AgeChartDatum {
  key: 'under18' | 'genZ' | 'workingAge' | 'above45';
  label: string;
  pct: number;
  count: number | null;
  isTarget: boolean;
}

export interface GenderChartDatum {
  key: 'male' | 'female';
  name: string;
  value: number;
  count: number | null;
}

export interface UrbanRuralDatum {
  key: 'urban' | 'rural';
  name: string;
  pct: number;
  count: number | null;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function asDemographicRecord(
  metric?: DemographicMetric | DemographicRecord | null
): DemographicRecord | null {
  if (!metric) return null;
  return metric as unknown as DemographicRecord;
}

export function getMissingDataLabel(language: Language): string {
  return language === 'vi' ? 'Chưa có dữ liệu' : 'No data';
}

export function formatCount(value: number | null | undefined, language: Language): string {
  if (!isFiniteNumber(value)) return getMissingDataLabel(language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  return new Intl.NumberFormat(locale).format(Math.round(value));
}

export function formatAreaKm2(value: number | null | undefined, language: Language): string {
  if (!isFiniteNumber(value)) return getMissingDataLabel(language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: value < 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value)} km²`;
}

export function formatPercent(
  value: number | null | undefined,
  language: Language,
  decimals = 1
): string {
  if (!isFiniteNumber(value)) return getMissingDataLabel(language);
  return `${Number(value.toFixed(decimals))}%`;
}

export function formatCurrencyVnd(
  amount: number | null | undefined,
  language: Language
): string {
  if (!isFiniteNumber(amount)) return getMissingDataLabel(language);
  if (amount >= 1_000_000) {
    const unit = language === 'vi' ? 'tr VNĐ' : 'M VND';
    return `${(amount / 1_000_000).toFixed(1)} ${unit}`;
  }
  const unit = language === 'vi' ? 'k VNĐ' : 'k VND';
  return `${Math.round(amount / 1_000)} ${unit}`;
}

export function resolveDemographicProvenance(
  record: DemographicRecord | null,
  level?: AdminLevel
): DataProvenance {
  if (!record) return 'missing';
  if (record.dataSource === 'official' || record.dataSource === 'estimated') {
    return record.dataSource;
  }
  if (level === 'country' || level === 'province') {
    return 'official';
  }
  return 'estimated';
}

export function resolveEcommerceProvenance(
  ecommerce: EcommerceMetric | null | undefined,
  level?: AdminLevel
): DataProvenance {
  if (!ecommerce) return 'missing';
  const raw = ecommerce as EcommerceMetric & { dataSource?: 'official' | 'estimated' };
  if (raw.dataSource === 'official' || raw.dataSource === 'estimated') {
    return raw.dataSource;
  }
  if (level === 'country' || level === 'province') {
    return 'official';
  }
  return 'estimated';
}

export function getProvenanceLabel(provenance: DataProvenance, language: Language): string {
  if (provenance === 'official') {
    return language === 'vi' ? 'Số liệu chính thức' : 'Official data';
  }
  if (provenance === 'estimated') {
    return language === 'vi' ? 'Số liệu ước tính' : 'Estimated data';
  }
  return getMissingDataLabel(language);
}

export function computeCoreShoppers(record: DemographicRecord | null): {
  pct: number | null;
  count: number | null;
} {
  if (!record?.ageGroups) return { pct: null, count: null };
  const { genZ, workingAge } = record.ageGroups;
  if (!isFiniteNumber(genZ) || !isFiniteNumber(workingAge)) {
    return { pct: null, count: null };
  }
  const pct = Number((genZ + workingAge).toFixed(1));
  const count = isFiniteNumber(record.population)
    ? Math.round((record.population * pct) / 100)
    : null;
  return { pct, count };
}

export function computeSexRatioPer100Female(record: DemographicRecord | null): string | null {
  if (!record?.genderRatio) return null;
  const { male, female } = record.genderRatio;
  if (!isFiniteNumber(male) || !isFiniteNumber(female) || female <= 0) {
    return null;
  }
  return ((male / female) * 100).toFixed(1);
}

export function buildAgeChartData(
  record: DemographicRecord | null,
  language: Language
): { data: AgeChartDatum[]; hasPartialMissing: boolean } {
  if (!record?.ageGroups) {
    return { data: [], hasPartialMissing: false };
  }

  const totalPop = isFiniteNumber(record.population) ? record.population : null;
  const entries: Array<{
    key: AgeChartDatum['key'];
    label: string;
    value: number | null | undefined;
    isTarget: boolean;
  }> = [
    {
      key: 'under18',
      label: language === 'vi' ? 'Dưới 18' : 'Under 18',
      value: record.ageGroups.under18,
      isTarget: false,
    },
    {
      key: 'genZ',
      label: 'Gen Z (18–25)',
      value: record.ageGroups.genZ,
      isTarget: true,
    },
    {
      key: 'workingAge',
      label: language === 'vi' ? 'Lao động (26–45)' : 'Working (26–45)',
      value: record.ageGroups.workingAge,
      isTarget: true,
    },
    {
      key: 'above45',
      label: language === 'vi' ? 'Trên 45' : 'Above 45',
      value: record.ageGroups.above45,
      isTarget: false,
    },
  ];

  const valid = entries
    .filter((item): item is typeof item & { value: number } => isFiniteNumber(item.value))
    .map((item) => ({
      key: item.key,
      label: item.label,
      pct: item.value,
      count: totalPop !== null ? Math.round((totalPop * item.value) / 100) : null,
      isTarget: item.isTarget,
    }));

  return {
    data: valid,
    hasPartialMissing: valid.length > 0 && valid.length < entries.length,
  };
}

export function buildGenderChartData(
  record: DemographicRecord | null,
  language: Language
): GenderChartDatum[] {
  if (!record?.genderRatio) return [];
  const { male, female } = record.genderRatio;
  if (!isFiniteNumber(male) || !isFiniteNumber(female)) return [];

  const totalPop = isFiniteNumber(record.population) ? record.population : null;
  return [
    {
      key: 'male',
      name: language === 'vi' ? 'Nam' : 'Male',
      value: male,
      count: totalPop !== null ? Math.round((totalPop * male) / 100) : null,
    },
    {
      key: 'female',
      name: language === 'vi' ? 'Nữ' : 'Female',
      value: female,
      count: totalPop !== null ? Math.round((totalPop * female) / 100) : null,
    },
  ];
}

export function buildUrbanRuralData(
  record: DemographicRecord | null,
  language: Language
): UrbanRuralDatum[] {
  if (!record || !isFiniteNumber(record.urbanizationRate)) return [];

  const urbanPct = Number(Math.min(100, Math.max(0, record.urbanizationRate)).toFixed(1));
  const ruralPct = Number(Math.max(0, 100 - urbanPct).toFixed(1));
  const totalPop = isFiniteNumber(record.population) ? record.population : null;

  return [
    {
      key: 'urban',
      name: language === 'vi' ? 'Đô thị' : 'Urban',
      pct: urbanPct,
      count: totalPop !== null ? Math.round((totalPop * urbanPct) / 100) : null,
    },
    {
      key: 'rural',
      name: language === 'vi' ? 'Nông thôn' : 'Rural',
      pct: ruralPct,
      count: totalPop !== null ? Math.round((totalPop * ruralPct) / 100) : null,
    },
  ];
}
