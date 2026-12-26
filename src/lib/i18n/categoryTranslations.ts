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

const POI_SUB_CATEGORY_LABELS: Record<string, { vi: string; en: string }> = {
  fast_food: { vi: 'Thức ăn nhanh', en: 'Fast food' },
  cafe: { vi: 'Quán cà phê', en: 'Cafe' },
  restaurant: { vi: 'Nhà hàng', en: 'Restaurant' },
  coffee_shop: { vi: 'Cửa hàng cà phê', en: 'Coffee shop' },
  bakery: { vi: 'Tiệm bánh', en: 'Bakery' },
  bar: { vi: 'Quán bar', en: 'Bar' },
  pub: { vi: 'Quán pub', en: 'Pub' },
  hospital: { vi: 'Bệnh viện', en: 'Hospital' },
  clinic: { vi: 'Phòng khám', en: 'Clinic' },
  pharmacy: { vi: 'Nhà thuốc', en: 'Pharmacy' },
  doctors: { vi: 'Bác sĩ / Phòng mạch', en: 'Doctors' },
  dentist: { vi: 'Nha khoa', en: 'Dentist' },
  school: { vi: 'Trường học', en: 'School' },
  university: { vi: 'Đại học', en: 'University' },
  college: { vi: 'Cao đẳng', en: 'College' },
  kindergarten: { vi: 'Trường mầm non', en: 'Kindergarten' },
  supermarket: { vi: 'Siêu thị', en: 'Supermarket' },
  convenience: { vi: 'Cửa hàng tiện lợi', en: 'Convenience store' },
  mall: { vi: 'Trung tâm thương mại', en: 'Shopping mall' },
  marketplace: { vi: 'Chợ', en: 'Marketplace' },
  department_store: { vi: 'Cửa hàng bách hóa', en: 'Department store' },
  hotel: { vi: 'Khách sạn', en: 'Hotel' },
  guest_house: { vi: 'Nhà khách', en: 'Guest house' },
  hostel: { vi: 'Nhà nghỉ tập thể', en: 'Hostel' },
  motel: { vi: 'Nhà nghỉ', en: 'Motel' },
  resort: { vi: 'Khu nghỉ dưỡng', en: 'Resort' },
  attraction: { vi: 'Điểm tham quan', en: 'Attraction' },
  museum: { vi: 'Bảo tàng', en: 'Museum' },
  post_office: { vi: 'Bưu điện / Bưu cục', en: 'Post office' },
  logistics: { vi: 'Logistics / Kho vận', en: 'Logistics' },
  warehouse: { vi: 'Kho hàng', en: 'Warehouse' },
  courier: { vi: 'Chuyển phát nhanh', en: 'Courier' },
  fuel: { vi: 'Trạm xăng dầu', en: 'Fuel station' },
  bank: { vi: 'Ngân hàng', en: 'Bank' },
  atm: { vi: 'Máy ATM', en: 'ATM' },
};

export function getPoiSubCategoryLabel(
  subCategory: string | null | undefined,
  lang: Language,
): string {
  const trimmed = subCategory?.trim();
  if (!trimmed) return translations[lang]?.app.noData ?? '';
  const key = trimmed.toLowerCase();
  const mapped = POI_SUB_CATEGORY_LABELS[key];
  if (mapped) return mapped[lang];
  const humanized = trimmed.replace(/_/g, ' ');
  return humanized.charAt(0).toUpperCase() + humanized.slice(1);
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
