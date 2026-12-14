# Tasks: Vietnam Post-01/07/2025 34-Province & 3,321-Ward 3-Tier Migration

**Input**: Design documents from `/specs/006-34-provinces-merger/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/boundaries-contract.md](./contracts/boundaries-contract.md), [contracts/datasets-contract.md](./contracts/datasets-contract.md)

**Organization**: Tasks follow a strict dependency-ordered sequence across 6 phases so data contracts, static assets, client libraries, UI/AI components, and test suites stay 100% synchronized.

---

## Phase 1: Setup

**Purpose**: Establish branch, Spec Kit configuration, constitution alignment, and read-only baseline snapshot before regenerating datasets.

- [x] T001 Create & checkout branch `feat/006-34-provinces-merger` from `dev` (keeping untracked `tmp/` untouched)
- [x] T002 Update `.specify/feature.json` to `specs/006-34-provinces-merger` and amend `.specify/memory/constitution.md` to `v2.1.0`
- [x] T003 Author complete SDD artifacts (`spec.md`, `research.md`, `data-model.md`, `contracts/*.md`, `plan.md`, `quickstart.md`, `tasks.md`) under `specs/006-34-provinces-merger/`
- [x] T004 Read legacy 63-province `ageGroups`, `monthlyOnlineOrders`, `avgOrderValue`, and `topCategories` baselines idempotently inside `scripts/build-market-data.py` via `git show dev:public/data/{demographics,ecommerce}.json` so `63 -> 34` population-weighted aggregation remains repeatable even after overwriting `public/data/`

**Checkpoint**: Spec Kit documentation and baseline inputs ready; Phase 2 data pipeline can execute.

---

## Phase 2: Data Pipeline (Layers 1–4 Static Assets)

**Purpose**: Regenerate all 4 core GIS & market datasets under `public/data/` using official GSO / Decree 388/NQ-UBTVQH16 codes, VPD `v5.2.0`, GSO 2025 spreadsheets, VECOM EBI 2026 PDF, and OSM PBF.

**⚠️ CRITICAL**: External files under `/home/hplab/nocow/proj_clones/web/data/` MUST remain read-only. Every file under `public/data/boundaries/` MUST be `< 2 MB`.

- [x] T005 Update `scripts/build-boundaries.mjs` to ingest `vietnamese-provinces-database` `v5.2.0` (`full_json_generated_data_vn_units.json` + `json/geojson/`), normalize mislabeled `"22"` (`Tỉnh Quảng Ninh`), `"24"` (`Tỉnh Bắc Ninh`), `"75"` (`Tỉnh Đồng Nai`), simplify geometries adaptively with `@turf/turf` (preserving Hoàng Sa `"20333"`, Trường Sa `"22736"`, and all 13 `Đặc khu`), compute mainland largest-polygon centroids, and enforce `< 2 MB/file`
- [x] T006 Run `node scripts/build-boundaries.mjs` to output `public/data/boundaries/country.geojson` (`1` feature), `provinces.geojson` (`34` features `"01"`..`"96"`), `wards/{provinceCode}.geojson` (`34` files, `3,321` wards), `search_index.json` (`3,356` geometry-free entries), and `mapping_63_to_34.json` (`63` legacy `VN-*` -> `new34Code` `"01"`..`"96"`)
- [x] T007 Delete legacy boundary files `public/data/boundaries/districts.geojson`, `public/data/boundaries/wards.geojson`, and `public/data/boundaries/provinces_sample.geojson`
- [x] T008 Create `scripts/build-market-data.py` (pure Python stdlib) to parse `gso/1/PL.V02.01.xlsx`, `gso/2/PL.V02.02-04.xlsx`, `gso/3/PL.V14.11.xlsx`, `gso/4/PL.V08.01.xlsx`, official VECOM EBI 2026 (`ebiScore`, `ebiRank` `1..34`, `ebiSubIndices` from `Báo cáo EBI 2026 v2.8 Final.pdf` pp. 55–59), and population-weighted `63 -> 34` estimates (`ageGroups`, `monthlyOnlineOrders`, `avgOrderValue`, `topCategories`)
- [x] T009 Run `python3 scripts/build-market-data.py` to write strictly 35-record `public/data/demographics.json` (`estimatedFields: ['ageGroups']`, `referenceYear: 2025`) and 35-record `public/data/ecommerce.json` (100% non-null `ebiScore`, `avgMonthlyIncome`, `totalRetailSales`, `estimatedFields: ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories']`, `referenceYear: 2026`)
- [x] T010 Update `scripts/extract-pois.py` (`ProvinceLookup` to read 2-digit GSO `"01"`..`"96"` codes from `provinces.geojson` and remove legacy `VN-*` fallback) and run `python3 scripts/extract-pois.py` to regenerate `public/data/pois.geojson`

**Checkpoint**: All static assets in `public/data/` conform to 34-province + 3,321-ward contracts; Phase 3 can begin.

---

## Phase 3: Core Contracts, Store & Libraries

**Purpose**: Migrate TypeScript interfaces, Zustand state machine, cached boundary/dataset loaders, spatial utilities, i18n dictionaries, and chart/color helpers to 3-tier GSO codes.

- [x] T011 [P] Update `src/types/market.ts` (`AdminLevel = 'country' | 'province' | 'ward'`, `WardUnitType`, `RegionProperties` with `unitType`/`areaKm2`, `DemographicMetric` with `areaKm2`/`estimatedFields`, `EbiSubIndices`, `EcommerceMetric` with `ebiRank`/`ebiSubIndices`/`estimatedFields`)
- [x] T012 [P] Update `src/types/boundaries.ts` (`RegionSearchEntry` with `unitType`/`areaKm2`, `Province63To34Entry` comments/types) and `src/types/ai-consultant.ts` (`estimatedFields` support on `ConsultationDemographics`/`ConsultationEcommerce`)
- [x] T013 Update `src/store/useMapStore.ts` to remove all `district` logic from `drillDownTo`, `navigateToBreadcrumb`, and `setActiveAdminLevelView` (Province click -> `activeAdminLevel: 'ward'`, `drillParentCode: province.code`; Ward click -> keeps `drillParentCode` on parent province with `[VN, Province, Ward]` trail)
- [x] T014 Update `src/lib/boundaries.ts` to load `/data/boundaries/wards/{provinceCode}.geojson` lazily via `loadWardsForProvince(provinceCode)` (`loadProvinceWards` alias), fetch `/data/boundaries/search_index.json` via `loadSearchIndexMetadata()`, build `loadAllRegionProperties()` from `search_index.json`, update `inferAdminLevelFromCode`, `hasSubordinateBoundaries`, `getRecommendedZoom`, `buildSearchIndex`, and 3-tier `resolveDrillStateForRegion`
- [x] T015 [P] Update `src/lib/ecommerceData.ts` (`inferAdminLevelFromCode` for `"VN"`, `/^\d{2}$/`, `/^\d{5}$/`; `validateEcommerceRecords` supporting `ebiRank`, `ebiSubIndices`, `estimatedFields`, and non-null checks)
- [x] T016 [P] Update `src/lib/siteDataCache.ts` (`loadCachedBoundaryHierarchy` loads `provinces.geojson` without eager `wards.geojson`/`districts.geojson`; expose lazy province+ward lookup helper) and `src/lib/spatial.ts` (`resolveLocationMarketMetrics` 3-tier comment/logic with province->ward parent fallback)
- [x] T017 [P] Update `src/components/analytics/demographicHelpers.ts` (field-level `estimatedFields` provenance helpers, ward `areaKm2` formatters) and `src/components/layers/populationConstants.ts` (extend `POPULATION_TOTAL_STOPS` upper stop from `9.5M` to `14M` for merged TP. HCM)
- [x] T018 [P] Update `src/lib/i18n/boundaryTranslations.ts`, `src/lib/i18n/translations.ts`, and `src/lib/i18n/siteTranslations.ts` to replace all `"63 Provinces"` / `"63 Tỉnh/Thành"` / `"District"` / `"Quận/Huyện"` copy with `"34 Provinces"` / `"34 Tỉnh/Thành"` and add Ward No-Fabrication / `estimatedFields` / EBI rank & sub-index translations

**Checkpoint**: Core types, state, loaders, and spatial helpers compile and enforce 3-tier GSO semantics.

---

## Phase 4: UI, Layers & AI

**Purpose**: Wire map layers, navigation, search, `DetailDrawer` (Strict No-Fabrication Ward Policy), filter/compare panels, and AI consultant to the 3-tier 34-province architecture.

- [x] T019 [P] Update `src/components/layers/BoundaryLayer.tsx` for direct `province -> ward` drill-down (zero `district` branch) and ward selection preserving sibling ward boundaries
- [x] T020 [P] Update `src/components/layers/PopulationLayer.tsx`, `src/components/layers/PopulationHoverPopup.tsx`, and `src/components/layers/EcommerceLayer.tsx` to handle 3-tier boundaries cleanly and render neutral non-fabricated styling at `ward` level
- [x] T021 [P] Update `src/components/layout/AdminBreadcrumb.tsx` (`34 Provinces` / `34 Tỉnh/Thành` toggle, 3-tier breadcrumb navigation without `District`) and `src/components/search/SearchBar.tsx` (quick-access `['01', '79', '48', '31', '92']`, 3,356-unit `search_index.json` + 63->34 merge badges, lazy ward selection)
- [x] T022 Implement Strict No-Fabrication Ward UI Policy + EBI sub-indices & `estimatedFields` transparency in `src/components/analytics/DetailDrawer.tsx` (omit unavailable KPI cards & `DemographicCharts` at `ward` level; display ward `unitType`, `code`, `areaKm2`, real local POIs inside ward/province, and 1-click jump to parent province; render `ebiRank`, `ebiSubIndices`, and `estimatedFields` indicators at Province/Country levels)
- [x] T023 [P] Update `src/components/dashboard/ComparePanel.tsx` and `src/components/filters/MarketFilterPanel.tsx` to enumerate exclusively the 34 provinces (`"01"`..`"96"`) via `provinces.geojson` / `search_index.json` and remove `district` assumptions
- [x] T024 [P] Update `src/components/map/BaseMap.tsx` (`handleMapClick` resolves province first then lazy-loads `loadWardsForProvince(provinceCode)` before calling `analyzeSiteBuffer`) and `src/lib/ai/siteAttachment.ts` (lazy-load parent province's ward GeoJSON for ward-level spatial containment)
- [x] T025 Update `src/lib/ai/schema.ts` (`adminLevelSchema` = `['country', 'province', 'ward']`), `src/lib/ai/context.ts` (`selectNationalSourceRows` via `/^\d{2}$/`, ward POI & missing-stats handling, `estimatedFields`), `src/lib/ai/prompts.ts`, `src/lib/ai/fallback.ts`, `src/lib/ai/mock.ts`, and `src/components/decision/ContextSummaryCard.tsx`

**Checkpoint**: Full end-to-end application works across all 34 provinces and 3,321 wards with zero `district` or `VN-*` references.

---

## Phase 5: Unit & Playwright Tests

**Purpose**: Update and expand automated unit, integration, UI, and E2E tests to enforce all 34-province + 3,321-ward contracts and UX policies.

- [x] T026 [P] Update `tests/unit/boundaries/boundariesData.test.ts` to assert `1` country, `34` provinces (`"01"`..`"96"`), normalized `"22"`/`"24"`/`"75"`, `34` lazy ward files summing to `3,321` wards (incl. Hoàng Sa `"20333"` & Trường Sa `"22736"`), `< 2 MB/file`, `3,356`-entry `search_index.json`, `63`-entry `mapping_63_to_34.json`, deletion of legacy files, and 3-tier drill/search behavior
- [x] T027 [P] Update `tests/unit/demographics/demographicsData.test.ts` and `tests/unit/demographics/demographicHelpers.test.ts` for strictly 35 records (`VN` + 34 provinces), zero ward records, GSO 2025 fields, `estimatedFields: ['ageGroups']`, and removed `district` provenance assertions
- [x] T028 [P] Update `tests/unit/ecommerce/ecommerce.test.ts` and `tests/ecommerce.test.mjs` for strictly 35 records, 100% non-null `ebiScore` / `avgMonthlyIncome` / `totalRetailSales`, valid `ebiRank` (`1..34`) & `ebiSubIndices`, `estimatedFields`, and 2-digit GSO codes (`"01"`, `"79"`, `"48"`)
- [x] T029 [P] Update `tests/unit/site-selection/poisData.test.ts`, `tests/unit/site-selection/spatial.test.ts`, and `tests/unit/ai-consultant/*.test.ts` for 2-digit GSO POI `regionCode`s, 3-tier `AdminLevel`, lazy ward containment, and `estimatedFields` AI context/prompts
- [x] T030 Update Playwright page objects and specs (`tests/playwright/integration/data-integrity.spec.ts`, `api-analyze.spec.ts`, `tests/playwright/pages/*.ts`, `tests/playwright/ui/*.spec.ts`, `tests/playwright/e2e/*.spec.ts`) to use 2-digit GSO codes (`"01"`, `"79"`, `"48"`), test 3-tier drill-down (`Country -> Province -> Ward`), verify lazy ward loading, verify Strict No-Fabrication Ward `DetailDrawer` + 1-click parent jump, and verify 63->34 aliases

**Checkpoint**: All unit and Playwright test files aligned with `006-34-provinces-merger`.

---

## Phase 6: Verification

**Purpose**: Execute all build, lint, unit, Playwright, and quickstart validation gates before handoff.

- [x] T031 Run `pnpm run lint` and verify zero ESLint errors or warnings
- [x] T032 Run `pnpm test` and verify 100% pass across all unit suites and `tests/ecommerce.test.mjs`
- [x] T033 Run `pnpm run build` and verify strict TypeScript type-check and production Next.js build succeed cleanly
- [x] T034 Run `pnpm test:pw` (integration, UI, E2E) and verify 100% pass with zero console or contract errors
- [x] T035 Run final repository grep for stale `district` / `VN-HN` / `districts.geojson` / `provinces_sample.geojson` / `63 Provinces` assumptions in `src/`, `public/`, `scripts/`, and `tests/`, and validate [quickstart.md](./quickstart.md) end-to-end

---

## Dependencies & Execution Order

- **Phase 1 (Setup)** -> blocks Phase 2 (must snapshot 63-province weighted baselines before overwriting `public/data/`).
- **Phase 2 (Data Pipeline)** -> `T005 -> T006 -> T007` and `T008 -> T009` can run in parallel once `T004` completes; `T010` depends on `T006` (`provinces.geojson`).
- **Phase 3 (Core Contracts/Store/Libs)** -> depends on Phase 1/2 schemas; `T011`/`T012` run first, then `T013`–`T018` in parallel.
- **Phase 4 (UI/Layers/AI)** -> depends on Phase 3; `T019`–`T025` can run largely in parallel across independent components.
- **Phase 5 (Tests)** -> depends on Phase 2–4; `T026`–`T030` can run in parallel.
- **Phase 6 (Verification)** -> final sequential gate (`T031`–`T035`).
