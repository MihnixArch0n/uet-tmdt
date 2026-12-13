# Data Model: Vietnam Post-01/07/2025 34-Province & 3,321-Ward 3-Tier Migration

**Feature**: `006-34-provinces-merger` | **Date**: 2026-12-13 | **Authoritative Contracts**: `src/types/market.ts`, `src/types/boundaries.ts`, `src/types/ai-consultant.ts`

---

## 1. Administrative Hierarchy & Boundary Types

### 1.1 `AdminLevel` & `WardUnitType` (`src/types/market.ts`)

```ts
// 1. Official 01/07/2025 3-Tier Administrative Hierarchy (district tier removed)
export type AdminLevel = 'country' | 'province' | 'ward';

export type WardUnitType = 'Phường' | 'Xã' | 'Đặc khu';

export interface RegionProperties {
  code: string;              // "VN" | 2-digit GSO ("01".."96") | 5-digit GSO ("00004".."32248")
  name: string;              // e.g. "Việt Nam", "Thành phố Hà Nội", "Phường Ba Đình", "Đặc khu Hoàng Sa"
  level: AdminLevel;
  parentCode?: string;       // "VN" for provinces; 2-digit province GSO code for wards
  center: [number, number];  // [longitude, latitude] (mainland largest-polygon centroid for archipelago provinces)
  unitType?: WardUnitType;   // Present on wards: "Phường" | "Xã" | "Đặc khu"
  areaKm2?: number | null;   // Official area (km²) from VPD / GSO
  hasChildren?: boolean;     // true for "VN" and all 34 provinces; false for all 3,321 wards
  bbox?: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
}
```

### 1.2 GeoJSON Feature Schemas (`public/data/boundaries/*.geojson`)

- **`country.geojson`**: `FeatureCollection` with `1` feature:
  - `properties.code`: `"VN"`
  - `properties.name`: `"Việt Nam"`
  - `properties.level`: `"country"`
  - `properties.center`: `[106.0, 16.0]`
  - `properties.hasChildren`: `true`
  - `geometry`: `MultiPolygon` covering mainland + all coastal islands + Hoàng Sa + Trường Sa (`< 2 MB`).
- **`provinces.geojson`**: `FeatureCollection` with `34` features:
  - `properties.code`: 2-digit GSO string (`"01"`, `"04"`, `"08"`, ..., `"96"`)
  - `properties.name`: Normalized official Vietnamese name (fixing `"22"` `Tỉnh Quảng Ninh`, `"24"` `Tỉnh Bắc Ninh`, `"75"` `Tỉnh Đồng Nai`)
  - `properties.level`: `"province"`
  - `properties.parentCode`: `"VN"`
  - `properties.hasChildren`: `true`
  - `properties.areaKm2`: Official GSO 2025 area (`km²`)
  - `geometry`: `Polygon | MultiPolygon` (`< 2 MB` total file size), preserving Hoàng Sa inside `"48"` Đà Nẵng and Trường Sa inside `"56"` Khánh Hòa.
- **`wards/{provinceCode}.geojson`** (34 files, `"01"`..`"96"`):
  - `FeatureCollection` with `N` features matching all wards in that province (summing to `3,321` across all 34 files; each file `< 2 MB`).
  - `properties.code`: 5-digit zero-padded GSO string (e.g., `"00004"`, `"20333"`, `"22736"`).
  - `properties.name`: Official full ward/commune/special-zone name (e.g., `"Phường Ba Đình"`, `"Đặc khu Hoàng Sa"`, `"Đặc khu Trường Sa"`).
  - `properties.level`: `"ward"`
  - `properties.parentCode`: 2-digit parent province GSO code (e.g., `"01"`, `"48"`, `"56"`).
  - `properties.unitType`: `'Phường' | 'Xã' | 'Đặc khu'`
  - `properties.areaKm2`: `number | null`
  - `properties.hasChildren`: `false`

---

## 2. Search Index & Legacy `63 -> 34` Conversion Types (`src/types/boundaries.ts`)

```ts
import type { AdminLevel, WardUnitType } from '@/types/market';

export interface BreadcrumbItem {
  code: string;
  name: string;
  level: AdminLevel;
  center: [number, number];
  zoom: number;
}

export interface Province63To34Entry {
  code: string;         // Legacy ISO code: "VN-01".."VN-SG" (63 entries)
  nameVi: string;       // Pre-merger name: e.g. "Tỉnh Bình Dương", "Tỉnh Thừa Thiên Huế"
  gsoCode: string;      // Legacy 2-digit GSO code: e.g. "74", "46"
  new34Code: string;    // Official post-01/07/2025 2-digit GSO code: e.g. "79", "46"
  new34NameVi: string;  // Post-01/07/2025 normalized name: e.g. "Thành phố Hồ Chí Minh", "Thành phố Huế"
  aliases: string[];    // Unaccented/accented historical & regional search aliases
}

export interface RegionSearchEntry {
  code: string;                 // "VN" | 2-digit | 5-digit
  name: string;
  normalizedName: string;       // Accent-folded lowercase ASCII
  level: AdminLevel;            // 'country' | 'province' | 'ward'
  parentCode?: string;
  parentName?: string;
  unitType?: WardUnitType;      // Present for wards
  areaKm2?: number | null;
  aliases: string[];
  normalizedAliases: string[];
  center: [number, number];     // [lng, lat]
  zoom: number;                 // country: 5.5, province: 10.0, ward: 14.2
}
```

- **`public/data/boundaries/search_index.json`**: Geometry-free `RegionSearchEntry[]` with `3,356` items (`1` country + `34` provinces + `3,321` wards).
- **`public/data/boundaries/mapping_63_to_34.json`**: `Province63To34Entry[]` with `63` items mapping every legacy `VN-*` province to its official 2-digit `new34Code` (`"01"`..`"96"`).

---

## 3. Layer 2: Demographics (`public/data/demographics.json`)

Strictly **35 records** (`"VN"` + 34 provinces `"01"`..`"96"`). **Zero ward records.**

```ts
export type DataSourceKind = 'official' | 'estimated';

export type DemographicEstimatedField =
  | 'population'
  | 'density'
  | 'genderRatio'
  | 'ageGroups'
  | 'urbanizationRate'
  | 'areaKm2';

export interface DemographicMetric {
  code: string;                  // "VN" or 2-digit GSO code ("01".."96")
  areaKm2?: number | null;       // Official GSO 2025 (km²) from PL.V02.01.xlsx
  population: number;            // Official GSO 2025 average population (persons)
  density: number;               // Official GSO 2025 population density (people/km²)
  genderRatio: {
    male: number;                // Official GSO 2025 male % (1 decimal)
    female: number;              // Official GSO 2025 female % (1 decimal, male + female = 100.0)
  };
  ageGroups: {
    under18: number;             // Population-weighted 63->34 estimate (%)
    genZ: number;                // Population-weighted 63->34 estimate (%)
    workingAge: number;          // Population-weighted 63->34 estimate (%)
    above45: number;             // Population-weighted 63->34 estimate (%)
  };
  urbanizationRate: number;      // Official GSO 2025 urban share (%) from PL.V02.02-04.xlsx
  dataSource: DataSourceKind;    // 'official' (GSO 2025 primary metrics)
  sourceLabel: string;           // Citation string for UI transparency
  referenceYear: number;         // 2025
  estimatedFields?: DemographicEstimatedField[]; // ['ageGroups'] across all 35 records
}
```

---

## 4. Layer 3: E-Commerce & Purchasing Power (`public/data/ecommerce.json`)

Strictly **35 records** (`"VN"` + 34 provinces `"01"`..`"96"`). **Zero ward records.**

```ts
export type EcommerceMetricKey = 'ebiScore' | 'avgMonthlyIncome' | 'totalRetailSales';
export type ProductCategoryKey = 'F&B' | 'Fashion' | 'Tech' | 'FMCG';

export type EcommerceEstimatedField =
  | 'ebiScore'
  | 'avgMonthlyIncome'
  | 'totalRetailSales'
  | 'monthlyOnlineOrders'
  | 'avgOrderValue'
  | 'topCategories';

export interface EbiSubIndices {
  humanResourcesInfra: number;   // VECOM EBI 2026 Hình 46 (0–100)
  b2c: number;                   // VECOM EBI 2026 Hình 47 (0–100)
  b2b: number;                   // VECOM EBI 2026 Hình 48 (0–100)
}

export interface HotCategory {
  category: string;
  marketShare: number;           // (%)
  growthRate: number;            // YoY (%)
}

export interface EcommerceMetric {
  code: string;                  // "VN" or 2-digit GSO code ("01".."96")
  ebiScore: number;              // Official VECOM EBI 2026 composite score (0–100; 15.8 for "VN")
  ebiRank?: number | null;       // Official VECOM EBI 2026 rank (1..34 for provinces; null for "VN")
  ebiSubIndices?: EbiSubIndices | null; // Official VECOM EBI 2026 sub-indices (null for "VN")
  avgMonthlyIncome: number;      // Official GSO 2025 PL.V14.11 (VND/month, 100% non-null)
  totalRetailSales: number | null; // Official GSO 2025 PL.V08.01 (Billion VND, 100% non-null across all 35 records)
  monthlyOnlineOrders: number;   // Population-weighted 63->34 estimate
  avgOrderValue: number;         // Population-weighted 63->34 estimate (VND)
  topCategories: HotCategory[];  // Population-weighted 63->34 estimate (top 4 categories)
  dataSource?: DataSourceKind;   // 'official'
  sourceLabel?: string;          // Citation string ("VECOM EBI 2026 & GSO 2025")
  referenceYear?: number;        // 2026
  estimatedFields?: EcommerceEstimatedField[]; // ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories']
}
```

---

## 5. Layer 4: Logistics & Retail POIs (`public/data/pois.geojson`)

```ts
export type PoiCategory = 'warehouse' | 'post_office' | 'mall' | 'supermarket' | 'logistics_hub';

export interface PoiProperties {
  id: string;            // Deterministic OSM id: "poi-osm-n..." | "poi-osm-w..."
  name: string;
  category: PoiCategory;
  brand?: string;        // Canonical brand (Viettel Post, VNPost, GHTK, GHN, WinMart, Aeon, ...)
  address: string;
  regionCode: string;    // Official 2-digit GSO province code ("01".."96")
}

export interface PoiFeature {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  properties: PoiProperties;
}
```

---

## 6. AI Consultation Context (`src/types/ai-consultant.ts`)

- `ConsultationRegionContext.level`: uses `AdminLevel` (`'country' | 'province' | 'ward'`).
- `ConsultationDemographics` & `ConsultationEcommerce`: add optional `estimatedFields?: string[]` so `ContextSummaryCard`, `prompts.ts`, and `fallback.ts` surface field-level provenance accurately.
- At Ward level (`level === 'ward'`): `demographics` and `ecommerce` carry `provenance: 'missing'` with `null` statistical values (zero fabrication), while `poiSummary` reports real local POIs and optional ward metadata (`unitType`, `areaKm2`, `parentCode`, `parentName`) informs advisory framing without fabricating ward stats.
