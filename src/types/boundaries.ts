import type { CompanyIndustry, PoiCategory, RoadClass } from './market';

export type SearchEntityType = 'province' | 'ward' | 'company' | 'poi' | 'road';

export interface MarketSearchEntry {
  entityType: SearchEntityType;
  code: string;
  name: string;
  nameEn?: string;
  normalizedName: string;
  subtitle: string;
  wardCode?: string;
  center: [number, number];
  bbox?: [number, number, number, number];
  zoom: number;
  category?: PoiCategory;
  industry?: CompanyIndustry;
  roadClass?: RoadClass;
}
