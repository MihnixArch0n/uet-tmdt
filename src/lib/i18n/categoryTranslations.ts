import type {
  CompanyEmployeeBand,
  CompanyIndustry,
  GeocodePrecision,
  PoiCategory,
  RoadClass,
} from '@/types/market';
import { translations, type Language } from './translations';

export function getPoiCategoryLabel(category: PoiCategory, lang: Language): string {
  return translations[lang]?.poiCategories[category] ?? category;
}

export function getCompanyIndustryLabel(industry: CompanyIndustry, lang: Language): string {
  return translations[lang]?.companyIndustries[industry] ?? industry;
}

export function getEmployeeBandLabel(
  band: CompanyEmployeeBand | null | undefined,
  lang: Language,
): string {
  if (!band) return translations[lang]?.app.noData ?? '';
  return translations[lang]?.employeeBands[band] ?? band;
}

export function getGeocodePrecisionLabel(
  precision: GeocodePrecision | null | undefined,
  lang: Language,
): string {
  if (!precision) return translations[lang]?.app.noData ?? '';
  return translations[lang]?.geocodePrecisions[precision] ?? precision;
}

export function getRoadClassLabel(roadClass: RoadClass, lang: Language): string {
  return translations[lang]?.roadClasses[roadClass] ?? roadClass;
}

export const POI_CATEGORY_COLORS: Record<PoiCategory, string> = {
  retail: '#f97316',
  logistics: '#2563eb',
  fnb: '#e11d48',
  education: '#7c3aed',
  healthcare: '#10b981',
  tourism_service: '#06b6d4',
};

export const COMPANY_INDUSTRY_COLORS: Record<CompanyIndustry, string> = {
  manufacturing: '#64748b',
  trade_retail: '#ea580c',
  logistics_port: '#0284c7',
  tourism_hospitality: '#0d9488',
  tech_services: '#6366f1',
  construction_real_estate: '#ca8a04',
  agriculture_fishery: '#16a34a',
};

export const ROAD_CLASS_COLORS: Record<RoadClass, string> = {
  arterial: '#dc2626',
  street: '#f59e0b',
  alley: '#94a3b8',
};
