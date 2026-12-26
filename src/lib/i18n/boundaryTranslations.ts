import type { Language } from './translations';
import type { SearchEntityType } from '@/types/boundaries';
import type { WardUnitType } from '@/types/market';

export const BOUNDARY_ENTITY_LABELS: Record<Language, Record<SearchEntityType, string>> = {
  vi: {
    province: 'Tỉnh/TP',
    ward: 'Phường/Xã/Đặc khu',
    company: 'Doanh nghiệp',
    poi: 'Điểm POI',
    road: 'Tuyến đường',
  },
  en: {
    province: 'Province/City',
    ward: 'Ward/Commune/Special Zone',
    company: 'Company',
    poi: 'POI',
    road: 'Road',
  },
};

export function getSearchEntityLabel(entityType: SearchEntityType, lang: Language): string {
  return BOUNDARY_ENTITY_LABELS[lang]?.[entityType] ?? entityType;
}

const UNIT_TYPE_EN: Record<WardUnitType, string> = {
  Phường: 'Ward',
  Xã: 'Commune',
  'Đặc khu': 'Special Zone',
};

export function localizeUnitType(
  unitType: WardUnitType | string | undefined,
  lang: Language,
): string {
  if (!unitType) return '';
  if (lang === 'en') {
    return UNIT_TYPE_EN[unitType as WardUnitType] ?? unitType;
  }
  return unitType;
}
