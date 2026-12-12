---

description: "Task list for Layer 1 Administrative Boundaries, 4-Level Drill-Down & Fuzzy Search"
---

# Tasks: Administrative Boundaries, Multi-Level Drill-Down & Fuzzy Location Search

**Input**: Design documents from `/specs/003-admin-boundaries-search/`  
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/layer1-contracts.md](./contracts/layer1-contracts.md), [quickstart.md](./quickstart.md)

**Tests**: Automated verification tests are explicitly required by FR-004 and SC-001/SC-002 to validate 100% 113-code parity, `< 2 MB/file` GeoJSON budgets, Hoàng Sa/Trường Sa sovereignty coverage, and Vietnamese fuzzy search normalization.

**File Ownership Boundary (CRITICAL for Parallel Stage 2 Execution with `004-poi-site-selection`)**:
- **OWNED BY `003` (Safe to create/edit)**:
  - `scripts/build-boundaries.mjs`
  - `public/data/boundaries/{country,provinces,districts,wards}.geojson`, `public/data/boundaries/mapping_63_to_34.json`
  - `src/types/boundaries.ts`, `src/lib/boundaries.ts`, `src/lib/i18n/boundaryTranslations.ts`
  - `src/store/useMapStore.ts` (add drill-down & breadcrumb slice only; preserve existing fields untouched)
  - `src/components/layers/BoundaryLayer.tsx`, `src/components/layers/PopulationLayer.tsx`, `src/components/layers/EcommerceLayer.tsx`
  - `src/components/layout/AdminBreadcrumb.tsx`, `src/app/page.tsx`
  - `src/components/search/SearchBar.tsx`, `src/components/search/MarketFilterPanel.tsx`, `src/components/dashboard/ComparePanel.tsx`, `src/lib/ai/siteAttachment.ts`
  - `tests/unit/boundaries/boundariesData.test.ts`, `tests/unit/demographics/demographicsData.test.ts`
- **DO NOT TOUCH (Owned by `004` or Read-Only)**:
  - `src/types/market.ts` (read-only), `src/lib/i18n/translations.ts` (read-only), `src/components/map/BaseMap.tsx`, `src/components/layers/PoiLayer.tsx`, `src/lib/spatial.ts`, `src/components/decision/SiteSelectionTool.tsx`, `public/data/demographics.json`, `public/data/ecommerce.json`, `public/data/pois.geojson`, `tmp/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`)

---

## Phase 1: Setup (Types, Localization & Store Slice)

**Purpose**: Establish Layer 1 TypeScript interfaces, isolated bilingual strings, and atomic Zustand drill-down state before building data and UI components.

- [ ] T001 [P] Define `BreadcrumbItem`, `Province63To34Entry`, and `RegionSearchEntry` contracts (citing `data-model.md` `BreadcrumbItem.level`, `Province63To34Entry.code`, `Province63To34Entry.aliases`, `RegionSearchEntry.normalizedName`) in `src/types/boundaries.ts`
- [ ] T002 [P] Create bilingual VI/EN localization dictionary for breadcrumb labels, administrative tier badges (`country`/`province`/`district`/`ward`), search hints, and alias tags in `src/lib/i18n/boundaryTranslations.ts`
- [ ] T003 [P] Add drill-down & breadcrumb state slice (`activeAdminLevel`, `drillParentCode`, `breadcrumbTrail`, `drillDownTo`, `navigateToBreadcrumb`, `resetDrillDown`) without altering existing `001`/`002`/`004` fields in `src/store/useMapStore.ts`

---

## Phase 2: Foundational (Boundary Extraction Pipeline & Cached Loader)

**Purpose**: Build the local-only GeoJSON extraction/simplification script and unified client-side boundary loader. **CRITICAL**: Blocks all user stories.

- [ ] T004 Implement reproducible extraction & simplification script reading `/home/hplab/nocow/proj_clones/web/data/layer1` (`Free-GIS-Data/.../Provinces_included_Paracel_SpratlyIslands.geojson`, `gadm41_VNM_2.json.zip`, `ThuDucCity_boundary.json`, `gadm41_VNM_3.json.zip`, `vietnamese-provinces-database` `v2.0.0` CSV, and Post-2025 `Provinces.geojson` `SapNhap` metadata) via `@turf/turf` (`simplify`, `centerOfMass`, `bbox`) and 5-decimal coordinate rounding to output `public/data/boundaries/{country,provinces,districts,wards}.geojson` and `public/data/boundaries/mapping_63_to_34.json` conforming to `data-model.md` `RegionProperties.code`, `RegionProperties.name`, `RegionProperties.level`, `RegionProperties.parentCode`, `RegionProperties.center`, `Province63To34Entry.code`, and `Province63To34Entry.aliases` in `scripts/build-boundaries.mjs`
- [ ] T005 Execute `node scripts/build-boundaries.mjs` and verify output artifacts exist in `public/data/boundaries/` (`country.geojson`, `provinces.geojson`, `districts.geojson`, `wards.geojson`, `mapping_63_to_34.json`) with all 113 codes (`1 + 63 + 29 + 20`), Hoàng Sa & Trường Sa geometries included, and every file `< 2,097,152` bytes
- [ ] T006 Implement module-cached static boundary loader (`loadBoundaryCollection`, `loadFilteredBoundaries`, `loadAllRegionProperties`, `loadProvince63To34Mapping`, `buildSearchIndex`, `normalizeVietnameseText`, `hasSubordinateBoundaries`, `getRecommendedZoom`) per `contracts/layer1-contracts.md` in `src/lib/boundaries.ts`

**Checkpoint**: Static 113-code boundary assets are generated (`< 2 MB/file`) and cached client loader is ready.

---

## Phase 3: User Story 1 - Full National, Provincial, District, and Ward Map Coverage (Priority: P1) 🎯 MVP

**Goal**: Ensure 100% 113-code parity across Layers 1, 2, and 3, Hoàng Sa & Trường Sa sovereignty rendering, `< 2 MB/file` compliance, and replacement of all legacy `provinces_sample.geojson` references.

**Independent Test**: Run `pnpm test` (`boundariesData.test.ts` & `demographicsData.test.ts`) to prove 113/113 code match, `< 2 MB/file`, and Hoàng Sa/Trường Sa coordinates; open the app and confirm all 63 provinces shade properly in Population and E-commerce layers.

### Tests for User Story 1

- [ ] T007 [P] [US1] Create boundary verification test suite checking 100% 113-code parity against `public/data/demographics.json` and `public/data/ecommerce.json`, `< 2 MB` size limit per file, `RegionProperties` (`code`, `name`, `level`, `parentCode`, `center`) validity, and Hoàng Sa/Trường Sa coordinate presence in `tests/unit/boundaries/boundariesData.test.ts`
- [ ] T008 [P] [US1] Update boundary path validation from `provinces_sample.geojson` to `provinces.geojson` + full 113-code coverage check in `tests/unit/demographics/demographicsData.test.ts`

### Implementation for User Story 1

- [ ] T009 [P] [US1] Wire `PopulationLayer` to `loadFilteredBoundaries(activeAdminLevel, drillParentCode)` using atomic `useMapStore` selectors so all 63 provinces and drilled-down districts/wards render 2D/3D population metrics in `src/components/layers/PopulationLayer.tsx`
- [ ] T010 [P] [US1] Wire `EcommerceLayer` to `loadFilteredBoundaries(activeAdminLevel, drillParentCode)` using atomic `useMapStore` selectors so all 63 provinces and drilled-down districts/wards render EBI/Income/Retail choropleths in `src/components/layers/EcommerceLayer.tsx`
- [ ] T011 [P] [US1] Update `MarketFilterPanel`, `ComparePanel`, and `siteAttachment` boundary lookups from `provinces_sample.geojson` to `loadAllRegionProperties()` / `loadBoundaryCollection()` in `src/components/search/MarketFilterPanel.tsx`, `src/components/dashboard/ComparePanel.tsx`, and `src/lib/ai/siteAttachment.ts`

**Checkpoint**: User Story 1 (MVP) delivers complete 63-province + Hoàng Sa/Trường Sa + 29-district + 20-ward coverage across all thematic layers and panels.

---

## Phase 4: User Story 2 - Interactive 4-Level Administrative Drill-Down & Breadcrumb Navigation (Priority: P1)

**Goal**: Enable clicking regions on the map to drill down (`Country -> Province -> District -> Ward`) with smooth camera transitions and a floating `AdminBreadcrumb` to ascend back to any parent tier.

**Independent Test**: Click Hà Nội -> see 12 districts + breadcrumb `Việt Nam > Thành phố Hà Nội`; click Quận Cầu Giấy -> see 8 wards + breadcrumb `... > Quận Cầu Giấy`; click `Việt Nam` in breadcrumb -> return to national 63-province view. Verify clicks during Compare Mode / Site Selection Mode do not hijack drill-down.

### Implementation for User Story 2

- [ ] T012 [US2] Upgrade `BoundaryLayer` with MapLibre hover feature-state/highlights, active selection outline, subordinate-aware 4-level drill-down (`country` -> `province` -> `district` -> `ward`), `flyToRegion` transitions, and mode guards (`!isCompareMode && !isSiteSelectionActive`) using atomic `useMapStore` selectors in `src/components/layers/BoundaryLayer.tsx`
- [ ] T013 [P] [US2] Build floating responsive `AdminBreadcrumb` component displaying `breadcrumbTrail` (`BreadcrumbItem.level`, `BreadcrumbItem.name`) with one-click ascent via `navigateToBreadcrumb()` and bilingual labels from `boundaryTranslations.ts` in `src/components/layout/AdminBreadcrumb.tsx`
- [ ] T014 [US2] Mount `<AdminBreadcrumb />` cleanly on the map canvas overlay without overlapping `DetailDrawer` or `LayerControl` in `src/app/page.tsx`

**Checkpoint**: User Stories 1 and 2 work seamlessly together across all 4 administrative tiers.

---

## Phase 5: User Story 3 - Vietnamese Fuzzy Location Search with 63 <-> 34 Alias Support (Priority: P2)

**Goal**: Provide fast, accent-insensitive `Fuse.js` location search across all 113 administrative units and `63 <-> 34` province aliases with keyboard navigation, `flyTo`, and drill-down sync.

**Independent Test**: Search accented (`Đà Nẵng`), unaccented (`cau giay`, `ben nghe`), abbreviated (`HCM`), and post-2025 merged (`Thành phố Huế`, `An Giang`) queries; select a result via Enter or click and verify camera `flyTo`, drill-down tier sync, and `DetailDrawer` metrics.

### Tests for User Story 3

- [ ] T015 [P] [US3] Add unit tests for `normalizeVietnameseText()` and `Fuse.js` / `RegionSearchEntry` matching covering accented, unaccented, abbreviation, and `63 <-> 34` province alias queries in `tests/unit/boundaries/boundariesData.test.ts`

### Implementation for User Story 3

- [ ] T016 [US3] Upgrade `SearchBar` using `Fuse.js` over `buildSearchIndex()` (`RegionSearchEntry.normalizedName`, `RegionSearchEntry.normalizedAliases`), tier & alias badges, keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), and synchronized `setSelectedRegion` + `drillDownTo` + `flyToRegion` in `src/components/search/SearchBar.tsx`

**Checkpoint**: All 3 user stories are complete and independently testable.

---

## Phase 6: Polish & Verification

- [ ] T017 Run `pnpm test`, `pnpm run lint`, and `pnpm run build` to confirm zero TypeScript, ESLint, or test failures
- [ ] T018 Execute `specs/003-admin-boundaries-search/quickstart.md` E2E verification scenarios on desktop and mobile viewports and confirm `git status` shows no modifications to `004`-owned files (`BaseMap.tsx`, `PoiLayer.tsx`, `spatial.ts`, `SiteSelectionTool.tsx`, `market.ts`, `translations.ts`) or `tmp/`

---

## Dependencies & Execution Order

- **Phase 1 (Setup)**: `T001`, `T002`, `T003` run in parallel immediately.
- **Phase 2 (Foundational)**: `T004` -> `T005` -> `T006` (depends on `T001`). Blocks Phases 3–5.
- **Phase 3 (US1 - P1 MVP)**: `T007`, `T008`, `T009`, `T010`, `T011` can all run in parallel once Phase 2 completes.
- **Phase 4 (US2 - P1)**: `T012` and `T013` run in parallel after `T003` + `T006`; `T014` mounts `T013`.
- **Phase 5 (US3 - P2)**: `T015` and `T016` run after `T003` + `T006`.
- **Phase 6 (Polish)**: `T017` -> `T018` after all implementation tasks finish.
