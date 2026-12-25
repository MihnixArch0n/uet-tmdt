import type { Language } from './translations';
import type { SearchEntityType } from '@/types/boundaries';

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
