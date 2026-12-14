# Feature Specification: Vietnam Post-01/07/2025 34-Province & 3,321-Ward 3-Tier Migration

**Feature Branch**: `feat/006-34-provinces-merger`

**Created**: 2026-12-13

**Status**: Draft

**Input**: User description: "Migrate AtlasIQ from legacy 63-province 4-tier hierarchy (country -> province -> district -> ward) to Vietnam's official post-01/07/2025 3-tier administrative structure (country -> 34 provinces -> 3,321 wards/communes/special zones) with official GSO / Decree 388/NQ-UBTVQH16 codes, lazy per-province ward GeoJSONs (< 2 MB/file), geometry-free search_index.json, Strict No-Fabrication Ward UI Policy, GSO 2025 & VECOM EBI 2026 provincial datasets with field-level estimatedFields transparency, and re-indexed Layer 4 OSM POIs."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Complete 34-Province & 3,321-Ward Official GSO Boundary Coverage with Sovereignty & Lazy Partitioning (Priority: P1)

When an analyst opens AtlasIQ, the map renders Vietnam's post-01/07/2025 national territory (`VN`) and all **34 merged provinces/municipalities** keyed by official 2-digit GSO codes (`"01"`–`"96"`), with normalized unit names (correcting `"22"` `Tỉnh Quảng Ninh`, `"24"` `Tỉnh Bắc Ninh`, and `"75"` `Tỉnh Đồng Nai`) and full territorial sovereignty including `Đặc khu Hoàng Sa` (`"20333"` under Thành phố Đà Nẵng `"48"`) and `Đặc khu Trường Sa` (`"22736"` under Tỉnh Khánh Hòa `"56"`). When the user drills into any of the 34 provinces, AtlasIQ lazy-loads that province's dedicated ward GeoJSON (`/data/boundaries/wards/{provinceCode}.geojson`), rendering all **3,321 wards, communes, and special zones** (`709 Phường`, `2,599 Xã`, `13 Đặc khu`) nationwide without bloated initial payloads.

**Why this priority**: Replacing the legacy 63-province / 29-district / 20-ward partial fixture with full 34-province + 3,321-ward GSO coverage is the foundational prerequisite for every map overlay, drill-down flow, search target, and spatial calculation.

**Independent Test**: Can be tested independently by executing the boundary build & integrity verification checks to confirm `country.geojson` (`1` feature `"VN"`), `provinces.geojson` (`34` features `"01"`..`"96"`), and all `34` files in `public/data/boundaries/wards/{provinceCode}.geojson` (summing to `3,321` unique 5-digit ward codes, explicitly including `"20333"` and `"22736"`), verifying every file is `< 2 MB`, verifying legacy `districts.geojson`, `wards.geojson`, and `provinces_sample.geojson` are removed, and confirming all 34 provinces render cleanly on initial load.

**Acceptance Scenarios**:

1. **Given** the user opens AtlasIQ at the national/provincial overview, **When** Layer 1 (`provinces.geojson`) finishes loading, **Then** exactly 34 provinces/municipalities render with official 2-digit GSO codes (`"01"`–`"96"`), normalized names (`Tỉnh Quảng Ninh`, `Tỉnh Bắc Ninh`, `Tỉnh Đồng Nai`), and full Hoang Sa / Truong Sa island coverage, without downloading any ward GeoJSON upfront.
2. **Given** any province `P` (`"01"`–`"96"`) is selected for drill-down, **When** `/data/boundaries/wards/${P.code}.geojson` is requested, **Then** the file returns HTTP 200, is strictly under `2 MB`, and renders every subordinate ward, commune, and special zone (`parentCode === P.code`) with valid `center`, `bbox`, `unitType`, and `areaKm2`.
3. **Given** Đà Nẵng (`"48"`) and Khánh Hòa (`"56"`) ward collections are inspected, **When** checking offshore Special Zones, **Then** `Đặc khu Hoàng Sa` (`"20333"`, `parentCode: "48"`) and `Đặc khu Trường Sa` (`"22736"`, `parentCode: "56"`) are present with preserved non-empty polygon geometries and valid `center` coordinates.

---

### User Story 2 - Direct 3-Tier Drill-Down (`Country -> Province -> Ward`) & Breadcrumb Navigation (Priority: P1)

To analyze sub-provincial markets without an obsolete district layer, an analyst clicks any of the 34 provinces on the map to zoom into that province and directly reveal all of its wards/communes/special zones, then clicks any ward to inspect its boundary and metadata. The floating `AdminBreadcrumb` reflects the 3-tier path (`Việt Nam > [Province]` and `Việt Nam > [Province] > [Ward]`) with zero `District` badges or toggles, and lets the user ascend back to the province's ward overview or the 34-province national view in one click.

**Why this priority**: Vietnam eliminated the district administrative tier on 01/07/2025; keeping a `district` state, breadcrumb segment, or click handler breaks user expectations and leaves 31+ provinces un-drillable.

**Independent Test**: Can be tested independently by clicking a province (e.g., `"01"` Hà Nội) to enter `ward` view (`drillParentCode = "01"`), clicking a ward (e.g., `"00004"` Phường Ba Đình), verifying `AdminBreadcrumb` shows `Việt Nam > Thành phố Hà Nội > Phường Ba Đình` (with zero `Quận/Huyện` / `District` labels), clicking the province breadcrumb to return to ward overview, and clicking `Việt Nam` to return to the 34-province overview.

**Acceptance Scenarios**:

1. **Given** the user is at the 34-province overview (`activeAdminLevel = 'province'`), **When** the user clicks any of the 34 provinces (e.g., `"01"` Hà Nội, `"79"` TP. Hồ Chí Minh, `"48"` Đà Nẵng, or `"04"` Cao Bằng), **Then** `BoundaryLayer` triggers direct drill-down to `activeAdminLevel = 'ward'`, sets `drillParentCode` to that province's 2-digit GSO code, lazy-loads `wards/{provinceCode}.geojson`, flies the camera to the province's mainland center, and updates `AdminBreadcrumb` to `Việt Nam > [Province Name]`.
2. **Given** the user is viewing wards inside a province, **When** the user clicks a ward polygon, **Then** the ward is selected in `DetailDrawer`, the camera gently focuses on the ward while keeping sibling wards visible on the map, and `AdminBreadcrumb` reflects the active ward without introducing any `district` tier.
3. **Given** the user is in Region Comparison Mode (`isCompareMode = true`) or Site Selection Mode (`isSiteSelectionActive = true`), **When** the user clicks a province or ward polygon, **Then** the click delegates to comparison slot assignment or site scoring rather than hijacking the viewport via drill-down.
4. **Given** the user clicks `Việt Nam` in `AdminBreadcrumb` or the reset button, **When** ascending from ward view or toggling between `Country` and `34 Provinces`, **Then** the viewport smoothly returns to `[106.0, 16.0]` (zoom `5.5`) and displays `34 Provinces` / `34 Tỉnh/Thành`.

---

### User Story 3 - Official GSO 2025 & VECOM EBI 2026 Provincial Analytics with Strict No-Fabrication Ward UI Policy (Priority: P1)

When an analyst enables Demographics (Layer 2) or E-Commerce Readiness (Layer 3), or opens `DetailDrawer`, `MarketFilterPanel`, or `ComparePanel`, all 34 provinces plus `VN` (`35` total records) display official 2025 GSO demographics (`areaKm2`, `population`, `density`, `genderRatio`, `urbanizationRate`, `referenceYear: 2025`), official 2026 VECOM EBI scores/ranks/sub-indices (`ebiScore`, `ebiRank` `1..34`, `ebiSubIndices`), and official 2025 GSO income & retail sales (`avgMonthlyIncome`, `totalRetailSales` — 100% non-null across all 35 records). Population-weighted `63 -> 34` interpolated fields (`ageGroups`, `monthlyOnlineOrders`, `avgOrderValue`, `topCategories`) are explicitly flagged in `estimatedFields` and surfaced with transparent provenance pills. When an analyst inspects a **Ward** in `DetailDrawer`, the UI strictly enforces the **No-Fabrication Ward Policy**: it omits unavailable KPI cards and Recharts charts completely, showing only authentic ward metadata (`name`, `code`, `unitType`, `areaKm2`, real local POIs) plus a 1-click jump to its parent province.

**Why this priority**: Showing zeroed, fabricated, or misleadingly extrapolated statistics at the ward level destroys analytical credibility, while hiding `63 -> 34` interpolations behind an "official" badge misleads business decisions.

**Independent Test**: Can be tested independently by validating `demographics.json` and `ecommerce.json` schemas (`35` records each, zero ward records, 100% non-null GSO/EBI fields, valid `estimatedFields`), clicking a province in `DetailDrawer` to verify full KPIs, 4 charts, EBI sub-indices/rank, and `estimatedFields` transparency notices, and clicking a ward to verify unavailable KPIs/charts are omitted while `unitType`, `areaKm2`, local POIs, and the 1-click parent-province jump button work as specified.

**Acceptance Scenarios**:

1. **Given** a province (`"01"`–`"96"`) or `"VN"` is selected, **When** `DetailDrawer` opens, **Then** it renders official GSO 2025 & VECOM EBI 2026 metrics (`population`, `density`, `genderRatio`, `urbanizationRate`, `ebiScore`, `ebiRank`, `ebiSubIndices`, `avgMonthlyIncome`, `totalRetailSales`) alongside `63 -> 34` population-weighted fields (`ageGroups`, `monthlyOnlineOrders`, `avgOrderValue`, `topCategories`), with explicit `estimatedFields` transparency cues distinguishing official vs. weighted-estimate indicators.
2. **Given** a ward (`5-digit` GSO code, e.g., `"00004"` Phường Ba Đình or `"20333"` Đặc khu Hoàng Sa) is selected, **When** `DetailDrawer` renders, **Then** it strictly OMITS empty/unavailable Layer 2/3 KPI tiles and Recharts charts (rendering neither `0` nor cluttered `"No data"` chart placeholders), and displays ONLY real ward metadata (`name`, `code`, `unitType`, `areaKm2`), real local POIs within that ward/province, and a 1-click button to jump to its parent province's full statistical profile.
3. **Given** the user activates Layer 2 (2D Choropleth or 3D Extrusion) or Layer 3 (EBI, Income, or Total Retail Sales Choropleth), **When** viewing the 34 provinces, **Then** every province shades accurately according to the 35-record datasets (`POPULATION_TOTAL_STOPS` scaled up to accommodate post-merger TP. Hồ Chí Minh ~13.8M), and when drilled into `ward` level, wards display neutral boundary outlines (or non-fabricated neutral fill) without fake ward choropleth numbers.
4. **Given** the user uses `MarketFilterPanel` or `ComparePanel`, **When** filtering or comparing regions, **Then** filtering and A/B comparison operate cleanly across the 34 official provinces (with zero legacy `VN-*` codes or district/ward comparison mismatches).

---

### User Story 4 - Instant 3,356-Unit Vietnamese Fuzzy Search with `63 -> 34` Historical Alias Resolution (Priority: P2)

An analyst searches for any location in Vietnam—whether a merged 34-province name (`Tỉnh Bắc Ninh`, `Thành phố Huế`), a legacy 63-province name (`Bình Dương`, `Bắc Giang`, `Thừa Thiên Huế`, `Hải Dương`), or any of the 3,321 wards/communes/special zones (`Dịch Vọng Hậu`, `Hoàng Sa`, `Trường Sa`, `Phú Quốc`)—using accented or unaccented Vietnamese (`cau giay`, `phu quoc`, `tphcm`). Because `search_index.json` is a lightweight geometry-free index of all `3,356` units (`1` country + `34` provinces + `3,321` wards), results appear instantaneously without loading 34 ward GeoJSONs upfront; selecting any ward lazy-loads only its parent province's ward file, drills directly into that province, flies to the ward, and opens its `DetailDrawer`.

**Why this priority**: With 3,321 wards nationwide, eagerly loading all ward polygons at startup would overwhelm browser memory and latency, whereas a geometry-free `search_index.json` + lazy ward fetch unlocks instant nationwide lookup at minimal startup cost.

**Independent Test**: Can be tested independently by querying `SearchBar` on initial load with `"Binh Duong"` (legacy 63-province alias resolving to `"79"` Thành phố Hồ Chí Minh), `"Hoang Sa"` (resolving to `"20333"` Đặc khu Hoàng Sa under `"48"` Đà Nẵng), and `"01"` / `"Ha Noi"`, confirming sub-100ms ranking, correct tier badges (no `District` badge), and accurate lazy ward loading + camera `flyTo` + breadcrumb sync upon selection.

**Acceptance Scenarios**:

1. **Given** AtlasIQ loads, **When** `SearchBar` initializes its `Fuse.js` index, **Then** it fetches only `search_index.json` (`3,356` entries) and `mapping_63_to_34.json` (`63` legacy entries) without downloading any `/data/boundaries/wards/*.geojson` files.
2. **Given** the user types a legacy 63-province name (e.g., `Bình Dương`, `Bà Rịa - Vũng Tàu`, `Bắc Giang`, `Hải Dương`, `Hà Giang`, `Quảng Bình`), **When** `SearchBar` ranks results, **Then** the corresponding post-01/07/2025 34-province unit (e.g., `Thành phố Hồ Chí Minh` `"79"`, `Tỉnh Bắc Ninh` `"24"`, `Thành phố Hải Phòng` `"31"`) appears with a clear historical merge indicator (e.g., `Đã sáp nhập từ Bình Dương` / `Merged from Bình Dương`).
3. **Given** the user selects a ward result (e.g., `Đặc khu Hoàng Sa` `"20333"` or `Phường Sài Gòn` / `Phường Ba Đình` `"00004"`), **When** selection runs, **Then** AtlasIQ sets `activeAdminLevel = 'ward'`, `drillParentCode` to its 2-digit parent province code, lazy-loads only `/data/boundaries/wards/{provinceCode}.geojson`, updates `AdminBreadcrumb`, flies to the ward's `center`, and opens `DetailDrawer` with real ward metadata.

---

### User Story 5 - Re-Indexed Layer 4 OSM POIs, 3-Concentric-Ring Site Selection & Grounded AI Consultant (Priority: P2)

When an analyst toggles Layer 4 POIs, runs 3-Concentric-Ring (`0–1km`, `1–2km`, `2–3km`) site scoring, or consults the AI Strategic Advisor (`/api/analyze`), all POIs extracted from `geofabrik_vietnam-261211.osm.pbf` carry updated 2-digit GSO `regionCode` (`"01"`–`"96"`). Clicking a candidate site on the map resolves both the enclosing 34-province polygon and (via lazy-load of that single province's ward GeoJSON) the enclosing ward name/code, falling back cleanly up `parentCode` to the province's official GSO density and VECOM EBI score for ring population estimation (`< 5,000` exclusion preserved). The AI Consultant (`ContextSummaryCard`, prompts, schema, fallback) operates on the 3-tier hierarchy without `district` references and transparently reports official vs. `estimatedFields` provenance (and ward metadata/POI-only context when a ward is inspected).

**Why this priority**: Legacy `VN-*` POI `regionCode`s would break province-level POI filtering, AI context aggregation (`aggregatePoiSummary`), and spatial containment/metric resolution after migrating Layers 1–3 to 2-digit GSO codes.

**Independent Test**: Can be tested independently by validating all `pois.geojson` features have 2-digit GSO `regionCode` in `["01".."96"]`, dropping a Site Selection pin in central Hanoi (`[105.85, 21.03]`) and confirming resolved region/ward + province density/EBI scoring + 3-ring breakdown, and opening AI Consultant on both a province (e.g., `"01"`) and a ward (e.g., `"00004"`) to verify schema validation, `estimatedFields` provenance note, and fallback behavior.

**Acceptance Scenarios**:

1. **Given** `public/data/pois.geojson` is regenerated from `geofabrik_vietnam-261211.osm.pbf`, **When** validating every POI feature, **Then** `properties.regionCode` strictly matches one of the 34 official 2-digit GSO province codes (`"01"`–`"96"`) with zero legacy `VN-*` codes.
2. **Given** Site Selection Mode is active and the user clicks a coordinate inside Vietnam, **When** `spatial.ts` evaluates the site, **Then** it resolves the enclosing province from `provinces.geojson`, lazy-loads `/data/boundaries/wards/{provinceCode}.geojson` to identify the specific ward (`resolvedRegionCode`, `resolvedRegionName`), and falls back up `parentCode` to compute `resolvedDensity` and `resolvedEbiScore` from the 35-record provincial datasets without fabricating ward stats.
3. **Given** the user opens AI Consultant on a province (`"01"`..`"96"`), national view (`"VN"`), or ward (`5-digit` code), **When** `buildConsultationRegionContext` and `/api/analyze` run, **Then** `adminLevelSchema` accepts only `'country' | 'province' | 'ward'`, `selectNationalSourceRows` aggregates 2-digit GSO province rows (`/^\d{2}$/`), and prompts/fallback reports distinguish official GSO 2025 / EBI 2026 metrics from `estimatedFields` (and omit unavailable ward KPIs).

---

### Edge Cases

- **Mislabeled VPD province unit types & defective external GeoJSON**: Upstream `vietnamese-provinces-database` (`v5.2.0`) mislabels `"22"`, `"24"`, and `"75"` as `Thành phố` (`Thành phố Quảng Ninh`, `Thành phố Bắc Ninh`, `Thành phố Đồng Nai`); build tooling MUST normalize them to `Tỉnh Quảng Ninh`, `Tỉnh Bắc Ninh`, and `Tỉnh Đồng Nai`. Upstream `Free-GIS-Data/Post-2025/Provinces.geojson` contains duplicate `Lạng Sơn` and drops `Hồ Chí Minh` and `Đồng Tháp`, so it MUST NOT be used as the authoritative geometry source.
- **High-vertex mountainous & multi-island provinces under the `< 2 MB` cap**: Raw ward GeoJSONs total `592.25 MB` (e.g., Lâm Đồng `43.70 MB`, Gia Lai `34.36 MB`, Đắk Lắk `33.72 MB`, TP. HCM `168` wards, Thanh Hóa `166` wards). Adaptive `@turf/turf` simplification MUST bring every individual `wards/{provinceCode}.geojson` file strictly below `2,097,152` bytes while guaranteeing every polygon ring retains `>= 4` coordinates (preventing tiny offshore islands like Hoàng Sa, Trường Sa, Cồn Cỏ, Lý Sơn, Phú Quý, Bạch Long Vĩ, Côn Đảo, Thổ Châu from collapsing to empty geometry).
- **Mainland focus centers for island-bearing provinces**: Provinces containing distant archipelagos or islands (`"48"` Đà Nẵng with Hoàng Sa, `"56"` Khánh Hòa with Trường Sa, `"79"` TP. HCM with Côn Đảo, `"91"` An Giang with Phú Quốc/Thổ Châu) MUST compute province `center` from the largest-area mainland polygon so `flyToRegion` focuses on the mainland urban center rather than open sea, while keeping island polygons intact in `geometry` and ward files.
- **Old vs. new Vietnamese tone placement**: GSO spreadsheets use `Thanh Hóa`, `Khánh Hòa`, `Đắk Lắk`, while VPD uses `Thanh Hoá`, `Khánh Hoà` and VECOM EBI 2026 uses `Đăk Lăk`, `Thanh Hoá`, `Khánh Hoà`, `Tp. Hồ Chí Minh`. Build scripts and search normalizers MUST match across tone variants (`Hoá`/`Hóa`, `Hoà`/`Hòa`, `Đăk`/`Đắk`) deterministically without missing joins.
- **Ward inspection & Compare Mode / Filter Panel boundaries**: Because `demographics.json` and `ecommerce.json` contain strictly 35 records (`VN` + 34 provinces), `MarketFilterPanel` and `ComparePanel` MUST restrict statistical filtering and A/B comparison to the 34 provinces (never offering unbacked wards in compare dropdowns or showing fake `"0"` filter failures).
- **Offshore / outside-Vietnam Site Selection clicks**: Clicking open sea outside all 34 province polygons and island polygons MUST cleanly return `resolvedRegionCode: null`, `resolvedDensity: 0`, `suitabilityScore: 0` (`isExclusionTriggered: true`) without throwing runtime errors.
- **TP. Hồ Chí Minh post-merger population scale**: Merged TP. Hồ Chí Minh reaches `13,803,800` residents (`13.8M`, GSO 2025). Layer 2 total-population color & 3D height ramps MUST scale above `13.8M` (e.g., max stop `14M`) instead of saturating at the legacy `9.5M` cap.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST adopt Vietnam's official **01/07/2025 3-tier administrative hierarchy** (`AdminLevel = 'country' | 'province' | 'ward'`) across all TypeScript contracts, Zod schemas, Zustand stores, map layers, i18n dictionaries, AI prompts, and test suites, completely removing the `district` tier and all legacy `VN-*` province codes.
- **FR-002**: Layer 1 boundaries (`public/data/boundaries/`) MUST use official GSO / Decree `388/NQ-UBTVQH16` codes: `"VN"` in `country.geojson` (`1` feature), 2-digit GSO codes (`"01"`–`"96"`) in `provinces.geojson` (`34` features), and 5-digit GSO codes in 34 per-province lazy-loaded ward files `public/data/boundaries/wards/{provinceCode}.geojson` (`3,321` total features across `709 Phường`, `2,599 Xã`, `13 Đặc khu`, explicitly including `Đặc khu Hoàng Sa` `"20333"` under `"48"` and `Đặc khu Trường Sa` `"22736"` under `"56"`).
- **FR-003**: Build tooling MUST normalize the 3 mislabeled entries in `vietnamese-provinces-database` (`"22"` -> `Tỉnh Quảng Ninh`, `"24"` -> `Tỉnh Bắc Ninh`, `"75"` -> `Tỉnh Đồng Nai`), use `@turf/turf` adaptive simplification so every static JSON/GeoJSON asset under `public/data/boundaries/` is strictly under `2 MB` (`< 2,097,152` bytes) with tiny-island ring preservation, and delete legacy `districts.geojson`, `wards.geojson`, and `provinces_sample.geojson`.
- **FR-004**: The system MUST generate a geometry-free `public/data/boundaries/search_index.json` containing all `3,356` administrative units (`1` country + `34` provinces + `3,321` wards) and an updated `public/data/boundaries/mapping_63_to_34.json` mapping all `63` legacy `VN-*` provinces to their new 2-digit GSO codes (`"01"`–`"96"`) and names/aliases.
- **FR-005**: `BoundaryLayer`, `AdminBreadcrumb`, `useMapStore`, and `SearchBar` MUST implement direct `Country -> Province -> Ward` drill-down (`Province` click sets `activeAdminLevel = 'ward'` and `drillParentCode = province.code`), lazy-loading only `/data/boundaries/wards/{provinceCode}.geojson` on province drill-down or ward search selection, while delegating clicks in Compare Mode or Site Selection Mode without triggering drill-down.
- **FR-006**: Layer 2 (`public/data/demographics.json`) MUST contain strictly **35 records** (`"VN"` + `34` provinces, ZERO ward records), sourced from official GSO 2025 tables (`gso/1/PL.V02.01.xlsx` and `gso/2/PL.V02.02-04.xlsx`) for `areaKm2`, `population`, `density`, `genderRatio`, `urbanizationRate` (`referenceYear: 2025`), with population-weighted `63 -> 34` aggregated `ageGroups` explicitly listed in `estimatedFields: ['ageGroups']`.
- **FR-007**: Layer 3 (`public/data/ecommerce.json`) MUST contain strictly **35 records** (`"VN"` + `34` provinces, ZERO ward records), sourced from official VECOM EBI 2026 (`Báo cáo EBI 2026 v2.8 Final.pdf` pp. 55–59) for `ebiScore`, `ebiRank` (`1..34`, `null` for `"VN"`), and `ebiSubIndices` (`humanResourcesInfra`, `b2c`, `b2b`; `null` for `"VN"`), plus official GSO 2025 (`gso/3/PL.V14.11.xlsx` and `gso/4/PL.V08.01.xlsx`) for `avgMonthlyIncome` and `totalRetailSales` (100% non-null across all 35 records), with population-weighted `63 -> 34` aggregated `monthlyOnlineOrders`, `avgOrderValue`, and `topCategories` explicitly tagged in `estimatedFields`.
- **FR-008**: The system MUST enforce the **Strict No-Fabrication Ward UI Policy**: `DetailDrawer` MUST detect `selectedRegion.level === 'ward'` (and absence of ward stats), OMIT unavailable KPI cards and demographic/e-commerce Recharts charts completely, and render ONLY real ward metadata (`name`, `code`, `unitType`, `areaKm2`), real local POIs matching that ward/province, and a 1-click button to jump to its parent province.
- **FR-009**: At Country and Province levels, `DetailDrawer` MUST surface field-level `estimatedFields` transparency (distinguishing official GSO 2025 / VECOM EBI 2026 fields from population-weighted `63 -> 34` estimated fields) alongside `ebiRank` and `ebiSubIndices` breakdown.
- **FR-010**: Layer 4 (`public/data/pois.geojson`) MUST be re-extracted from `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` via `scripts/extract-pois.py` using the new 34-province `provinces.geojson` so every POI carries a valid 2-digit GSO `regionCode` (`"01"`–`"96"`).
- **FR-011**: Client-side 3-Concentric-Ring site evaluation (`siteDataCache.ts`, `spatial.ts`, `BaseMap.tsx`, `siteAttachment.ts`) MUST resolve the enclosing province from `provinces.geojson`, lazy-load that province's `wards/{provinceCode}.geojson` to identify the exact ward (`resolvedRegionCode`, `resolvedRegionName`), and fall back via `parentCode` to the province's official GSO density and VECOM EBI score while preserving `< 5,000` exclusion and `[0, 100]` scoring.
- **FR-012**: AI Consultant (`src/lib/ai/*`, `ContextSummaryCard.tsx`, `/api/analyze`) MUST support 3-tier `AdminLevel`, aggregate national context from 2-digit GSO province rows (`/^\d{2}$/`), ground provincial recommendations on official vs. `estimatedFields` data, and handle ward selection cleanly without fabricating ward metrics.

### Key Entities *(include if feature involves data)*

- **Administrative Boundary Unit (`RegionProperties`)**: Geographic feature (`country` `"VN"`, `province` `"01"`..`"96"`, or `ward` 5-digit GSO code) carrying `code`, `name`, `level`, `parentCode`, `center` (`[lng, lat]`), `bbox`, `hasChildren`, plus ward-specific `unitType` (`'Phường' | 'Xã' | 'Đặc khu'`) and `areaKm2`.
- **Legacy Province Conversion Entry (`Province63To34Entry`)**: One of 63 historical entries linking legacy ISO `VN-*` code, pre-merger Vietnamese name, legacy GSO code, post-01/07/2025 2-digit GSO `new34Code` (`"01"`..`"96"`), `new34NameVi`, and search `aliases`.
- **Lightweight Search Index Entry (`RegionSearchEntry`)**: Geometry-free record in `search_index.json` (`3,356` entries) with `code`, `name`, `normalizedName`, `level`, `parentCode`, `parentName`, `unitType`, `areaKm2`, `aliases`, `normalizedAliases`, `center`, and `zoom`.
- **Provincial Demographic Metric (`DemographicMetric`)**: One of 35 records (`"VN"` + 34 provinces) storing official GSO 2025 `areaKm2`, `population`, `density`, `genderRatio`, `urbanizationRate`, population-weighted `ageGroups`, `dataSource`, `sourceLabel`, `referenceYear: 2025`, and `estimatedFields`.
- **Provincial E-Commerce Metric (`EcommerceMetric`)**: One of 35 records (`"VN"` + 34 provinces) storing official VECOM EBI 2026 `ebiScore`, `ebiRank`, `ebiSubIndices`, official GSO 2025 `avgMonthlyIncome` and `totalRetailSales` (all non-null), population-weighted `monthlyOnlineOrders`, `avgOrderValue`, `topCategories`, `dataSource`, `sourceLabel`, `referenceYear`, and `estimatedFields`.
- **Logistics & Retail POI (`PoiFeature`)**: Point feature extracted from OSM PBF tagged with `id`, `name`, `category`, optional `brand`, `address`, and 2-digit GSO `regionCode` (`"01"`..`"96"`).

### Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Automated integrity verification confirms **100% structural parity**: `1` country (`"VN"`), `34` provinces (`"01"`–`"96"`), `3,321` wards across `34` lazy files (including `"20333"` Hoàng Sa under `"48"` and `"22736"` Trường Sa under `"56"`), `3,356` entries in `search_index.json`, `63` entries in `mapping_63_to_34.json`, `35` records in `demographics.json` and `ecommerce.json` (`100%` non-null core GSO/EBI fields), and `100%` of `pois.geojson` features mapped to valid 2-digit GSO `regionCode`s.
- **SC-002**: Every static JSON/GeoJSON file under `public/data/boundaries/` is strictly under **2 MB** (`< 2,097,152` bytes), and initial application boot fetches zero ward GeoJSONs until a province drill-down or ward search selection occurs.
- **SC-003**: Users can complete full 3-tier drill-down (`Country -> Province -> Ward`) on any of the 34 provinces and ascend back via `AdminBreadcrumb` in 1 click per level with zero `district` UI artifacts or console errors.
- **SC-004**: `SearchBar` returns top results in **under 100ms** across all `3,356` units and `63 -> 34` legacy province aliases, and selecting any ward triggers lazy load of only its parent province's GeoJSON and focuses the map cleanly.
- **SC-005**: `DetailDrawer` strictly passes the **No-Fabrication Ward UI Policy** (0 empty KPI cards and 0 Recharts charts rendered at Ward level; real ward metadata + local POIs + 1-click parent-province jump rendered) and surfaces explicit `estimatedFields` transparency at Province/Country levels.
- **SC-006**: `pnpm run lint`, `pnpm test`, `pnpm run build`, and `pnpm test:pw` all pass with zero TypeScript, ESLint, data-contract, or E2E regressions.

## Assumptions

- External raw datasets under `/home/hplab/nocow/proj_clones/web/data/` (including `layer1/vietnamese-provinces-database` `v5.2.0`, `gso/1..4/*.xlsx`, `Báo cáo EBI 2026 v2.8 Final.pdf`, and `layer4/geofabrik_vietnam-261211.osm.pbf`) are strictly read-only inputs for local build scripts and are never committed to Git.
- Legacy 63-province `ageGroups`, `monthlyOnlineOrders`, `avgOrderValue`, and `topCategories` values currently in `public/data/demographics.json` and `public/data/ecommerce.json` (plus `mapping_63_to_34.json`) serve as the deterministic baseline for population-weighted `63 -> 34` aggregation prior to overwriting `public/data/demographics.json` and `public/data/ecommerce.json`, and build scripts should preserve or cleanly re-read that baseline snapshot before writing the 35-record output.
- No official ward-level (`3,321` units) demographic or e-commerce statistical tables exist in the source datasets; therefore, omitting unavailable KPIs/charts at Ward level is both permanent policy and the required UX contract.
