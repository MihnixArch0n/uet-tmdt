# Data Contracts & 6-Layer GIS Schemas

All data ingested, generated, or modified in this project must strictly comply with the contracts defined in `src/types/market.ts` and `src/types/boundaries.ts` (Constitution v3.0.0).

## Data Pipeline Philosophy
- **Static-First & Single-Province Reusable:** All datasets reside under `public/data/` as static assets for `ACTIVE_PROVINCE` (defined in `src/config/province.ts`) and are fetched client-side via `src/lib/marketData.ts`.
- **Swap-Ready `dataSource` Tagging:** Every GeoJSON feature and tabular demographic record MUST carry `dataSource: 'official' | 'mock'` so mock datasets can be replaced 1:1 with authoritative production datasets later.
- **Relational Integrity via Official GSO Codes:** Wards in `wards.geojson` and records in `ward_demographics.json` join 1:1 via 5-digit GSO `code`; `roads.geojson`, `pois.geojson`, and `companies.geojson` reference `wardCode`.

---

## 1. The 6 Data Layers + Local Search Index

```
public/data/
├── province.geojson          # Layer 1: Active province boundary (1 official Polygon/MultiPolygon)
├── wards.geojson             # Layer 2: Active province wards/communes (40 official simplified for Thành phố Huế)
├── roads.geojson             # Layer 3: Official OSM LineString road segments (9,600 segments; arterial | street | alley)
├── pois.geojson              # Layer 4: Official Point POIs (1,715 OSM + web-enriched across 6 categories)
├── ward_demographics.json    # Layer 5: Official province aggregate + 1:1 ward records (NQ 1675/NQ-UBTVQH15 2025 + GSO 2025)
├── companies.geojson         # Layer 6: Official real Point business/company records (500 records, 7 industries, enriched registry metadata)
└── search_index.json         # Local Fuse.js index across province, wards, deduplicated named roads, POIs, companies
```

---

## 2. Core TypeScript Interfaces (Summary)

### Common Metadata
```ts
export type DataSourceKind = 'official' | 'mock';
export type LayerKey =
  | 'provinceBoundary'
  | 'wardBoundaries'
  | 'roads'
  | 'pois'
  | 'wardPopulation'
  | 'companies';
```

### Layer 1 & 2: Boundaries (`province.geojson`, `wards.geojson`)
- `province.geojson`: `code`, `name`, `nameEn?`, `center: [number, number]`, `bbox: [number, number, number, number]`, `areaKm2`, `wardCount`, `dataSource: 'official'`.
- `wards.geojson`: `code` (5-digit GSO), `name`, `nameEn?`, `unitType`, `provinceCode`, `provinceName`, `areaKm2`, `center: [number, number]`, `dataSource: 'official'`.

### Layer 3: Roads (`roads.geojson`)
```ts
export type RoadClass = 'arterial' | 'street' | 'alley';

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
```

### Layer 4: POIs (`pois.geojson`)
```ts
export type PoiCategory =
  | 'retail'
  | 'logistics'
  | 'fnb'
  | 'education'
  | 'healthcare'
  | 'tourism_service';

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
```

### Layer 5: Ward Demographics (`ward_demographics.json`)
- Contains 1 province aggregate record (`code === ACTIVE_PROVINCE.code`, `official` NQ 1675/NQ-UBTVQH15 2025 + GSO 2025 for Huế) + 40 `official` ward records matching `wards.geojson` 1:1.
- Fields: `code`, `name`, `level: 'province' | 'ward'`, `areaKm2`, `population`, `density`, `households: number | null`, `genderRatio: { male, female } | null`, `ageGroups: { under18, genZ, workingAge, above45 } | null`, `urbanizationRate: number | null`, `avgMonthlyIncome: number | null`, `dataSource: DataSourceKind`.
- Unpublished sub-metrics (province `households`/`ageGroups`, ward `households`/`genderRatio`/`ageGroups`/`urbanizationRate`/`avgMonthlyIncome`) remain `null` and are never fabricated.

### Active Huế ETL Pipeline (`scripts/`)
- `build-layer3-roads.py` → `roads.geojson` (`official`, 9,600 segments, 40/40 wards)
- `build-layer4-pois.py` → `pois.geojson` (`official`, 1,715 POIs across 6 categories, 0 mock)
- `build-layer5-demographics.mjs` → `ward_demographics.json` (`official`, 41 records, exact sum parity `1,432,986`)
- `generate-province-mock.mjs` → byte-preserves official Layers 3–6 archives from `/home/hplab/nocow/proj_clones/web/data/layer{3,4,5,6}/` when present and rebuilds `search_index.json`.

### Layer 6: Companies (`companies.geojson`)
```ts
export type CompanyIndustry =
  | 'manufacturing'
  | 'trade_retail'
  | 'logistics_port'
  | 'tourism_hospitality'
  | 'tech_services'
  | 'construction_real_estate'
  | 'agriculture_fishery';

export type CompanyEmployeeBand = 'micro' | 'small' | 'medium' | 'large';
export type GeocodePrecision = 'exact' | 'street' | 'industrial_zone' | 'ward';
```
- Required fields: `id`, `name`, `taxCode`, `industry`, `address`, `wardCode`, `wardName`, `provinceCode`, `status: 'active'`, `dataSource: DataSourceKind`.
- Optional / nullable fields: `employeeBand?: CompanyEmployeeBand | null`, `revenueBand?: string | null`, `foundedYear?: number | null` (must remain `null`/omitted when not publicly disclosed — never fabricated or estimated).
- Optional official registry metadata: `legalType?: string`, `mainIndustryCode?: string`, `mainIndustryName?: string`, `geocodePrecision?: GeocodePrecision`, `sourceUrl?: string`.
- Active Huế (`code: "46"`) dataset provenance: **`official`** (real registry records with unique `taxCode`, 100% Point-in-Polygon containment inside assigned ward, all 7 industries covered).

### Local Search Index (`search_index.json`)
- Array of `MarketSearchEntry` objects covering `'province' | 'ward' | 'company' | 'poi' | 'road'`, with accented and `normalizedName` unaccented strings for fast client-side Fuse.js matching.

---

## 3. Data Quality & Hygiene Rules
1. **Coordinate Precision:** Round coordinates to 5–6 decimal places (`[lng, lat]`).
2. **Spatial Containment:** 100% of Point features (`pois.geojson`, `companies.geojson`) MUST fall inside their assigned ward polygon.
3. **1:1 Ward Parity:** Every ward in `wards.geojson` MUST have a matching record in `ward_demographics.json`, and vice versa.
4. **Deterministic Generation:** `scripts/generate-province-mock.mjs` uses a deterministic PRNG seed so re-running produces reproducible outputs.
5. **Null Safety:** Missing numeric values remain `null`, never coerced to `0`.
6. **File Size Hygiene:** Keep individual static assets compact and lazy-cached in memory via `src/lib/marketData.ts`.
