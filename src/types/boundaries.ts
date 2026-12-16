import type { AdminLevel, WardUnitType } from '@/types/market';

export interface BreadcrumbItem {
  code: string;
  name: string;
  nameEn?: string;
  level: AdminLevel;
  center: [number, number];
  zoom: number;
  bbox?: [number, number, number, number];
}

export interface Province63To34Entry {
  code: string;         // Legacy ISO code: e.g. "VN-26"
  nameVi: string;       // Pre-07/2025 name: e.g. "Tỉnh Thừa Thiên Huế"
  nameEn?: string;      // Legacy English name: e.g. "Thua Thien Hue Province"
  gsoCode: string;      // Legacy 2-digit GSO code: e.g. "46"
  new34Code: string;    // Official post-01/07/2025 2-digit GSO code: e.g. "46", "79"
  new34NameVi: string;  // Post-01/07/2025 normalized name: e.g. "Thành phố Huế"
  new34NameEn?: string; // Post-01/07/2025 English name: e.g. "Hue City"
  aliases: string[];    // Unaccented/accented historical & regional search aliases
}

export interface RegionSearchEntry {
  code: string;                 // "VN" | 2-digit GSO | 5-digit GSO
  name: string;
  nameEn?: string;
  normalizedName: string;       // Accent-folded ASCII lowercase
  level: AdminLevel;
  parentCode?: string;
  parentName?: string;
  parentNameEn?: string;
  unitType?: WardUnitType;
  areaKm2?: number | null;
  mergedFrom?: string[];
  mergedFromEn?: string[];
  aliases: string[];
  normalizedAliases: string[];
  center: [number, number];
  zoom: number;
}
