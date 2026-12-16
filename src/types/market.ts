// ==============================================================================
// CONTRACT TYPE DEFINITIONS FOR E-COMMERCE DIGITAL MAP PROJECT
// Shared schema across all 5 members to prevent integration discrepancies
// ==============================================================================

// 1. Official post-01/07/2025 3-tier administrative hierarchy
export type AdminLevel = 'country' | 'province' | 'ward';

export type WardUnitType = 'Phường' | 'Xã' | 'Đặc khu';

export type DataSourceKind = 'official' | 'estimated';

// Standard properties for an administrative or geographical unit
export interface RegionProperties {
  code: string;            // "VN" | 2-digit GSO ("01".."96") | 5-digit GSO ("00004".."32248")
  name: string;            // Region name (e.g. "Việt Nam", "Thành phố Hà Nội", "Phường Ba Đình")
  nameEn?: string;         // English region name (e.g. "Vietnam", "Hanoi City", "Ba Dinh Ward")
  level: AdminLevel;
  parentCode?: string;     // Parent administrative code ("VN" for provinces, 2-digit GSO for wards)
  center: [number, number]; // [lng, lat]
  areaKm2?: number | null;
  unitType?: WardUnitType;
  wardCount?: number;
  hasChildren?: boolean;
  bbox?: [number, number, number, number];
}

// 2. LAYER 2: Population & Demographics (Owned by Member 3)
export interface DemographicMetric {
  code: string;                  // Foreign key referencing RegionProperties.code
  areaKm2?: number | null;       // Official area (km2)
  population: number;            // Total population count
  density: number;               // Population density (people/km2)
  genderRatio: {
    male: number;                // Male %
    female: number;              // Female %
  };
  ageGroups: {
    under18: number;             // Under 18 %
    genZ: number;                // Gen Z (18 - 25) %
    workingAge: number;          // Working age (26 - 45) %
    above45: number;             // Above 45 %
  };
  urbanizationRate: number;      // Urbanization percentage (%)
  dataSource?: DataSourceKind;
  sourceLabel?: string;
  referenceYear?: number;
  estimatedFields?: string[];
}

// 3. LAYER 3: Purchasing Power & E-Commerce Readiness (Owned by Member 4)
export type EcommerceMetricKey = 'ebiScore' | 'avgMonthlyIncome' | 'totalRetailSales';

export type ProductCategoryKey = 'F&B' | 'Fashion' | 'Tech' | 'FMCG';

export interface EbiSubIndices {
  humanResourcesInfra: number | null;
  b2c: number | null;
  b2b: number | null;
}

export interface HotCategory {
  category: string;              // Category name (Fashion, FMCG, Tech, Mom & Baby, etc.)
  marketShare: number;           // Market share percentage (%)
  growthRate: number;            // Growth rate percentage (%)
}

export interface EcommerceMetric {
  code: string;                  // Foreign key referencing RegionProperties.code
  ebiScore: number;              // Vietnam E-business Index score (scale 0-100)
  ebiRank?: number | null;       // Official VECOM EBI 2026 rank (1..34 for provinces; null for "VN")
  ebiSubIndices?: EbiSubIndices | null; // Official VECOM EBI 2026 sub-indices (null for "VN")
  avgMonthlyIncome: number;      // Average monthly income per capita (VND/month)
  totalRetailSales?: number | null; // Total retail sales of goods and services (Billion VND), null if unavailable
  monthlyOnlineOrders: number;   // Average monthly orders per consumer
  avgOrderValue: number;         // Average Order Value (AOV in VND)
  topCategories: HotCategory[];  // Top selling categories
  dataSource?: DataSourceKind;
  sourceLabel?: string;
  referenceYear?: number;
  estimatedFields?: string[];
}

export type CompareSelection = [string | null, string | null];

export interface RegionComparisonDelta {
  metric: EcommerceMetricKey;
  valueA: number | null;
  valueB: number | null;
  absDiff: number | null;
  pctDiff: number | null;
  leader: 'A' | 'B' | 'tie' | 'na';
}

// 4. LAYER 4: Logistics Infrastructure & Retail POIs (Owned by Member 5)
export type PoiCategory = 'warehouse' | 'post_office' | 'mall' | 'supermarket' | 'logistics_hub';

export interface PoiProperties {
  id: string;
  name: string;
  category: PoiCategory;
  brand?: string;                // Shopee, Tiki, GHTK, ViettelPost, WinMart, Aeon...
  address: string;
  regionCode: string;            // Official 2-digit GSO province code ("01".."96")
}

export interface PoiFeature {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  properties: PoiProperties;
}

// 5. Site Selection & Buffer Radius Analysis (Owned by Member 5)
export interface SiteAnalysisResult {
  center: [number, number];      // Center coordinates [lng, lat]
  radiusKm: number;              // Buffer radius in km
  estimatedPopulation: number;   // Estimated reachable population within buffer
  competitorCount: number;       // Retail competitor / mall count in area
  logisticsHubCount: number;     // Number of post offices / logistics hubs nearby
  suitabilityScore: number;      // Calculated score (0 - 100)
  recommendations: string[];     // Actionable strategy suggestions
}

// 6. Global Multi-criteria Filter State (Owned by Member 4)
export interface FilterCriteria {
  minPopulation?: number;
  minIncome?: number;
  maxIncome?: number;
  minEbi?: number;
  maxEbi?: number;
  selectedCategory?: string;
  selectedCategories?: string[];
}

export type MarketFilterCriteria = FilterCriteria;

// 7. Layer Visibility State (Managed by Member 1 / Tech Lead)
export interface LayerVisibilityState {
  boundary: boolean;    // Layer 1: Admin boundaries
  demographics: boolean;// Layer 2: Population density (Choropleth/3D)
  ecommerce: boolean;   // Layer 3: Purchasing power & EBI
  pois: boolean;        // Layer 4: Warehouses & Logistics POIs
}
