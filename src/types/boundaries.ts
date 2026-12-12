import type { AdminLevel } from '@/types/market';

export interface BreadcrumbItem {
  code: string;
  name: string;
  level: AdminLevel;
  center: [number, number];
  zoom: number;
}

export interface Province63To34Entry {
  code: string; // e.g. "VN-26"
  nameVi: string; // e.g. "Tỉnh Thừa Thiên Huế"
  gsoCode: string; // e.g. "46"
  new34Code: string; // e.g. "20" or "46"
  new34NameVi: string; // e.g. "Thành phố Huế"
  aliases: string[]; // e.g. ["Huế", "Hue", "Thua Thien Hue", "TT Hue"]
}

export interface RegionSearchEntry {
  code: string;
  name: string;
  normalizedName: string; // Accent-folded ASCII lowercase
  level: AdminLevel;
  parentCode?: string;
  parentName?: string;
  aliases: string[];
  normalizedAliases: string[];
  center: [number, number];
  zoom: number;
}
