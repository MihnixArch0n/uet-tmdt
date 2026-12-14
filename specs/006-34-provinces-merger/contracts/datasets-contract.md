# Layers 2, 3, 4 & AI Contracts: Datasets, No-Fabrication Ward Policy & Data Integrity

**Feature**: `006-34-provinces-merger` | **Date**: 2026-12-13

---

## 1. Layer 2: Demographics Dataset (`public/data/demographics.json`)

- **Record Count**: Strictly **35 records** (`"VN"` + 34 official 2-digit GSO provinces `"01"`..`"96"`). **Zero ward records.**
- **Authoritative Sources**:
  - `areaKm2`, `population` (`persons = value_in_thousands * 1000`), `density` (`people/km²`), `referenceYear: 2025`: Official **GSO 2025 (`gso/1/PL.V02.01.xlsx`)**.
  - `genderRatio: { male, female }`, `urbanizationRate`: Official **GSO 2025 (`gso/2/PL.V02.02-04.xlsx`)**.
  - `ageGroups: { under18, genZ, workingAge, above45 }`: Population-weighted aggregation of the 63-province baseline via `mapping_63_to_34.json`, normalized to sum to `100.0%`.
- **Invariants**:
  - Every record has `dataSource: 'official'`, `referenceYear: 2025`, non-empty `sourceLabel`, and `estimatedFields: ['ageGroups']`.
  - All core numeric fields (`population`, `density`, `genderRatio.male`, `genderRatio.female`, `urbanizationRate`, `areaKm2`, and all 4 `ageGroups` brackets) are finite positive numbers (`100%` non-null across all 35 records).

---

## 2. Layer 3: E-Commerce & Purchasing Power Dataset (`public/data/ecommerce.json`)

- **Record Count**: Strictly **35 records** (`"VN"` + 34 official 2-digit GSO provinces `"01"`..`"96"`). **Zero ward records.**
- **Authoritative Sources**:
  - `ebiScore` (`0..100`), `ebiRank` (`1..34` for provinces, `null` for `"VN"`), `ebiSubIndices: { humanResourcesInfra, b2c, b2b }` (`null` for `"VN"`): Official **VECOM EBI 2026 (`Báo cáo EBI 2026 v2.8 Final.pdf` pp. 55–59)**.
  - `avgMonthlyIncome` (`VND/month = value_in_thousand_vnd * 1000`): Official **GSO 2025 (`gso/3/PL.V14.11.xlsx`)**.
  - `totalRetailSales` (`Billion VND`): Official **GSO 2025 (`gso/4/PL.V08.01.xlsx`)**.
  - `monthlyOnlineOrders`, `avgOrderValue`, `topCategories`: Population-weighted aggregation of the 63-province baseline via `mapping_63_to_34.json` (top 4 categories normalized to sum to `100%`).
- **Invariants**:
  - `ebiScore`, `avgMonthlyIncome`, and `totalRetailSales` are **100% non-null finite numbers** across all 35 records (including `"VN"`).
  - For all 34 provinces (`code !== 'VN'`), `ebiRank` is a unique integer `1..34` and `ebiSubIndices` contains finite `humanResourcesInfra`, `b2c`, `b2b` scores in `[0, 100]`.
  - Every record carries `dataSource: 'official'`, `referenceYear: 2026`, `sourceLabel`, and `estimatedFields: ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories']`.

---

## 3. Layer 4: Retail & Logistics POIs (`public/data/pois.geojson`)

- **Source**: Re-extracted offline from `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` via `scripts/extract-pois.py` against the new 34-province `public/data/boundaries/provinces.geojson`.
- **Invariants**:
  - Every feature is a valid GeoJSON `Point` (`[lng, lat]` within Vietnam bounds `[101..118, 6..24]`).
  - `properties.category` is strictly one of `'warehouse' | 'post_office' | 'mall' | 'supermarket' | 'logistics_hub'`.
  - `properties.regionCode` is strictly a valid 2-digit GSO province code (`"01"`..`"96"`). Zero legacy `VN-*` codes.

---

## 4. Strict No-Fabrication Ward UI Policy (`DetailDrawer.tsx`)

When `selectedRegion.level === 'ward'` (5-digit GSO code, where `demographics.json` and `ecommerce.json` have NO record):
1. **MUST OMIT** all statistical Layer 2 & Layer 3 KPI tiles (`Population`, `Density`, `EBI Score`, `Core Age 18–45`, `Urbanization`, `Avg Monthly Income`, `Total Retail Sales`) and **MUST NOT** render `DemographicCharts` (no empty `"No data"` chart boxes).
2. **MUST DISPLAY ONLY**:
   - Official ward header: `unitType` badge (`Phường` | `Xã` | `Đặc khu`), 5-digit GSO `code`, `name`, and `areaKm2` (when finite, formatted with `km²`).
   - Real local POIs matched within the ward polygon (from `pois.geojson` + ward geometry `turf.booleanPointInPolygon` when ward polygon is loaded, showing count by category and top nearby POIs—or explicit `"0 POIs mapped in OSM within this ward"`).
   - **1-click "View Parent Province" button** (`parentCode` -> loads parent province `RegionProperties` + `demoByCode[parentCode]` + `ecomByCode[parentCode]` into `setSelectedRegion`, optionally adjusting breadcrumb/focus cleanly) and AI Consultant trigger button.
   - *(Note: No separate yellow "Ward-Level Data Transparency" warning box is rendered in `DetailDrawer`.)*
3. At **Country (`VN`)** and **Province (`"01"`..`"96"`)** levels:
   - Render all Layer 2 & Layer 3 KPIs, `ebiRank` badge (e.g., `#1 / 34`) & `ebiSubIndices` breakdown (`Infra/HR`, `B2C`, `B2B`), and all 4 `DemographicCharts` cleanly without rendering a "Data Transparency" provenance card, header `• 2025` reference-year tag, field-level `estimatedFields` pills, or bottom proxy footnote.

---

## 5. Layer 2, Layer 3 & AI Component Contracts

- **Choropleth & 3D Extrusion (`PopulationLayer.tsx`, `EcommerceLayer.tsx`)**:
  - `POPULATION_TOTAL_STOPS` upper stop extended from `9.5M` to `14M` (`14,000,000`) to capture merged TP. Hồ Chí Minh (`13.80M`) without saturation.
  - When `activeAdminLevel === 'ward'`, polygons render clean boundary strokes and neutral non-fabricated shading (no fake ward choropleth fills).
- **Filter & Compare (`MarketFilterPanel.tsx`, `ComparePanel.tsx`)**:
  - Filter & A/B comparison options strictly enumerate the 34 provinces (`"01"`..`"96"`), using `loadAllRegionProperties()` / `provinces.geojson` so names and codes match 100%.
- **AI Consultant (`src/lib/ai/context.ts`, `prompts.ts`, `fallback.ts`, `schema.ts`, `ContextSummaryCard.tsx`)**:
  - `adminLevelSchema`: `z.enum(['country', 'province', 'ward'])` (no `'district'`).
  - `selectNationalSourceRows`: filters province rows via `/^\d{2}$/.test(item.code)` (instead of `item.code.startsWith('VN-')`).
  - `aggregatePoiSummary`: matches `regionCode === provinceCode` directly for provinces, and for wards filters POIs inside the ward polygon (when geometry available) or reports ward-level POI scope clearly.
  - `prompts.ts` & `fallback.ts`: enforce strict null-safety (never equating missing ward/regional statistics with `0`) and ward parent-province reference rules without injecting `63 -> 34` or provenance disclaimers into AI output; `ContextSummaryCard.tsx` omits provenance pills on metric tiles while retaining the concise ward parent-province reference note.
