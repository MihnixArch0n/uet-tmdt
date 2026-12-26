// Minimal RFC 7946 GeoJSON structural types (avoids depending on hoisted @types/geojson)
export interface GeoJsonPoint {
  type: 'Point';
  coordinates: [number, number] | number[];
}

export interface GeoJsonLineString {
  type: 'LineString';
  coordinates: number[][];
}

export interface GeoJsonPolygon {
  type: 'Polygon';
  coordinates: number[][][];
}

export interface GeoJsonMultiPolygon {
  type: 'MultiPolygon';
  coordinates: number[][][][];
}

export interface GeoJsonFeature<G, P> {
  type: 'Feature';
  id?: string | number;
  geometry: G;
  properties: P;
}

export interface GeoJsonFeatureCollection<G, P> {
  type: 'FeatureCollection';
  features: GeoJsonFeature<G, P>[];
}

export type DataSourceKind = 'official' | 'mock';

export type LayerKey =
  | 'provinceBoundary'
  | 'wardBoundaries'
  | 'roads'
  | 'pois'
  | 'wardPopulation'
  | 'companies';

export type LayerVisibilityState = Record<LayerKey, boolean>;

export const DEFAULT_LAYER_VISIBILITY: LayerVisibilityState = {
  provinceBoundary: true,
  wardBoundaries: true,
  roads: true,
  pois: true,
  wardPopulation: false,
  companies: true,
};

export type PopulationRenderMode = '2d' | '3d';
export type PopulationMetricMode = 'density' | 'population';

export type WardUnitType = 'Phường' | 'Xã' | 'Đặc khu';

// ── Layer 1 & 2: Administrative Boundaries ──────────────────────────────────
export interface ProvinceBoundaryProperties {
  code: string;
  name: string;
  nameEn?: string;
  center: [number, number];
  bbox: [number, number, number, number];
  areaKm2: number;
  wardCount: number;
  dataSource: DataSourceKind;
}

export interface WardBoundaryProperties {
  code: string;
  name: string;
  nameEn?: string;
  unitType: WardUnitType;
  provinceCode: string;
  provinceName: string;
  areaKm2: number;
  center: [number, number];
  bbox: [number, number, number, number];
  dataSource: DataSourceKind;
}

export type ProvinceBoundaryFeature = GeoJsonFeature<GeoJsonPolygon | GeoJsonMultiPolygon, ProvinceBoundaryProperties>;
export type ProvinceBoundaryCollection = GeoJsonFeatureCollection<GeoJsonPolygon | GeoJsonMultiPolygon, ProvinceBoundaryProperties>;

export type WardBoundaryFeature = GeoJsonFeature<GeoJsonPolygon | GeoJsonMultiPolygon, WardBoundaryProperties>;
export type WardBoundaryCollection = GeoJsonFeatureCollection<GeoJsonPolygon | GeoJsonMultiPolygon, WardBoundaryProperties>;

// ── Layer 3: Road Network ───────────────────────────────────────────────────
export type RoadClass = 'arterial' | 'street' | 'alley';

export const ALL_ROAD_CLASSES: readonly RoadClass[] = ['arterial', 'street', 'alley'] as const;

export interface RoadProperties {
  id: string;
  name: string;
  roadClass: RoadClass;
  wardCode: string;
  wardName: string;
  lengthKm: number;
  lanes: number;
  surface: string;
  dataSource: DataSourceKind;
}

export type RoadFeature = GeoJsonFeature<GeoJsonLineString, RoadProperties>;
export type RoadCollection = GeoJsonFeatureCollection<GeoJsonLineString, RoadProperties>;

// ── Layer 4: POIs ───────────────────────────────────────────────────────────
export type PoiCategory =
  | 'retail'
  | 'logistics'
  | 'fnb'
  | 'education'
  | 'healthcare'
  | 'tourism_service';

export const ALL_POI_CATEGORIES: readonly PoiCategory[] = [
  'retail',
  'logistics',
  'fnb',
  'education',
  'healthcare',
  'tourism_service',
] as const;

export interface PoiProperties {
  id: string;
  name: string;
  category: PoiCategory;
  subCategory: string;
  brand?: string;
  address: string;
  wardCode: string;
  wardName: string;
  regionCode: string;
  dataSource: DataSourceKind;
}

export type PoiFeature = GeoJsonFeature<GeoJsonPoint, PoiProperties>;
export type PoiCollection = GeoJsonFeatureCollection<GeoJsonPoint, PoiProperties>;

// ── Layer 5: Ward Demographics & Population ─────────────────────────────────
export interface GenderRatio {
  male: number;
  female: number;
}

export interface AgeGroups {
  under18: number;
  genZ: number;
  workingAge: number;
  above45: number;
}

export interface WardDemographicMetric {
  code: string;
  name: string;
  level: 'province' | 'ward';
  areaKm2: number;
  population: number | null;
  density: number | null;
  households: number | null;
  genderRatio: GenderRatio | null;
  ageGroups: AgeGroups | null;
  urbanizationRate: number | null;
  avgMonthlyIncome: number | null;
  dataSource: DataSourceKind;
}

// ── Layer 6: Companies / Business Ecosystem ─────────────────────────────────
export type CompanyIndustry =
  | 'manufacturing'
  | 'trade_retail'
  | 'logistics_port'
  | 'tourism_hospitality'
  | 'tech_services'
  | 'construction_real_estate'
  | 'agriculture_fishery';

export const ALL_COMPANY_INDUSTRIES: readonly CompanyIndustry[] = [
  'manufacturing',
  'trade_retail',
  'logistics_port',
  'tourism_hospitality',
  'tech_services',
  'construction_real_estate',
  'agriculture_fishery',
] as const;

export type CompanyEmployeeBand = 'micro' | 'small' | 'medium' | 'large';

export const ALL_EMPLOYEE_BANDS: readonly CompanyEmployeeBand[] = [
  'micro',
  'small',
  'medium',
  'large',
] as const;

export type GeocodePrecision = 'exact' | 'street' | 'industrial_zone' | 'ward';

export interface CompanyProperties {
  id: string;
  name: string;
  taxCode: string;
  industry: CompanyIndustry;
  employeeBand?: CompanyEmployeeBand | null;
  revenueBand?: string | null;
  foundedYear?: number | null;
  address: string;
  wardCode: string;
  wardName: string;
  provinceCode: string;
  status: 'active';
  dataSource: DataSourceKind;
  legalType?: string;
  mainIndustryCode?: string;
  mainIndustryName?: string;
  geocodePrecision?: GeocodePrecision;
  sourceUrl?: string;
}

export type CompanyFeature = GeoJsonFeature<GeoJsonPoint, CompanyProperties>;
export type CompanyCollection = GeoJsonFeatureCollection<GeoJsonPoint, CompanyProperties>;

// ── Filters, Counts & Selected Entity ───────────────────────────────────────
export type DataSourceFilter = 'all' | DataSourceKind;

export interface MarketResearchFilters {
  searchQuery: string;
  wardCode: string | null;
  poiCategories: PoiCategory[];
  companyIndustries: CompanyIndustry[];
  employeeBands: CompanyEmployeeBand[];
  roadClasses: RoadClass[];
  minPopulation: number | null;
  minDensity: number | null;
  dataSourceFilter: DataSourceFilter;
}

export const DEFAULT_MARKET_FILTERS: MarketResearchFilters = {
  searchQuery: '',
  wardCode: null,
  poiCategories: [],
  companyIndustries: [],
  employeeBands: [],
  roadClasses: [],
  minPopulation: null,
  minDensity: null,
  dataSourceFilter: 'all',
};

export interface LayerCounts {
  provinceBoundary: number;
  wardBoundaries: number;
  roads: number;
  pois: number;
  wardPopulation: number;
  companies: number;
}

export type SelectedEntity =
  | {
      type: 'province';
      code: string;
      name: string;
    }
  | {
      type: 'ward';
      code: string;
      name: string;
      unitType?: WardUnitType;
      areaKm2?: number | null;
    }
  | {
      type: 'company';
      id: string;
      name: string;
      properties: CompanyProperties;
      coordinates: [number, number];
    }
  | {
      type: 'poi';
      id: string;
      name: string;
      properties: PoiProperties;
      coordinates: [number, number];
    }
  | {
      type: 'road';
      id: string;
      name: string;
      properties: RoadProperties;
      center: [number, number];
    }
  | {
      type: 'place';
      id: string;
      name: string;
      address: string;
      coordinates: [number, number];
      wardCode?: string | null;
      wardName?: string | null;
      placeType?: string;
      bbox?: [number, number, number, number];
    };

// ── Summary Aggregators (for DetailDrawer & AI Consultant) ──────────────────
export interface ProvinceSummaryMetrics {
  code: string;
  name: string;
  areaKm2: number;
  wardCount: number;
  demographics: WardDemographicMetric | null;
  totalRoads: number;
  totalRoadLengthKm: number;
  roadCountsByClass: Record<RoadClass, number>;
  totalPois: number;
  officialPoiCount: number;
  mockPoiCount: number;
  poiCountsByCategory: Record<PoiCategory, number>;
  totalCompanies: number;
  companyCountsByIndustry: Record<CompanyIndustry, number>;
  companyCountsByBand: Record<CompanyEmployeeBand, number>;
  topWardsByPopulation: Array<{ code: string; name: string; population: number; density: number }>;
  topWardsByDensity: Array<{ code: string; name: string; population: number; density: number }>;
}

export interface WardSummaryMetrics {
  code: string;
  name: string;
  unitType: WardUnitType;
  areaKm2: number;
  demographics: WardDemographicMetric | null;
  roadCount: number;
  roadLengthKm: number;
  roadCountsByClass: Record<RoadClass, number>;
  poiCount: number;
  poiCountsByCategory: Record<PoiCategory, number>;
  companyCount: number;
  companyCountsByIndustry: Record<CompanyIndustry, number>;
  companyCountsByBand: Record<CompanyEmployeeBand, number>;
}
