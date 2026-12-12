---

description: "Task list for Layer 4 OSM PBF POI Extraction, Clustering & 3-Concentric-Ring Site Selection"
---

# Tasks: Logistics & Retail POIs and 3-Concentric-Ring Site Selection

**Input**: Design documents from `/specs/004-poi-site-selection/`  
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/layer4-contracts.md](./contracts/layer4-contracts.md), [quickstart.md](./quickstart.md)

**Tests**: Unit tests in `tests/unit/site-selection/` are explicitly required by FR-010 and SC-002 to validate `pois.geojson` schema compliance, `< 5,000` exclusion (`Score = 0`), exclusive ring assignment, distance decay, Min-Max `[0, 100]` normalization, and weight/preset recalculation.

**File Ownership Boundary (CRITICAL for Parallel Stage 2 Execution with `003-admin-boundaries-search`)**:
- **OWNED BY `004` (Safe to create/edit)**:
  - `scripts/extract-pois.py`
  - `public/data/pois.geojson`
  - `src/types/site-selection.ts`, `src/lib/spatial.ts`, `src/lib/siteDataCache.ts`, `src/lib/i18n/siteTranslations.ts`
  - `src/store/useSiteScoringStore.ts`
  - `src/components/layers/PoiLayer.tsx`, `src/components/layers/SiteBufferLayer.tsx`
  - `src/components/map/BaseMap.tsx` (refactor to atomic selectors, wire 3-ring `analyzeSiteBuffer`, render `<SiteBufferLayer />`)
  - `src/components/decision/SiteSelectionTool.tsx`
  - `tests/unit/site-selection/spatial.test.ts`, `tests/unit/site-selection/poisData.test.ts`
- **DO NOT TOUCH (Owned by `003` or Read-Only)**:
  - `src/types/market.ts` (read-only), `src/store/useMapStore.ts` (read-only — call `useMapStore.getState().setLastSiteAnalysis(...)` only), `src/lib/i18n/translations.ts` (read-only), `src/app/page.tsx`, `src/lib/ai/*`, `src/components/layers/{BoundaryLayer,PopulationLayer,EcommerceLayer}.tsx`, `src/components/search/*`, `public/data/boundaries/*`, `public/data/demographics.json`, `public/data/ecommerce.json`, `tmp/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`)

---

## Phase 1: Setup (Types, Localization & Scoring Store)

**Purpose**: Establish 3-Concentric-Ring TypeScript contracts, isolated bilingual labels, cached dataset loader, and dedicated scoring Zustand store.

- [ ] T001 [P] Define `SitePresetId`, `SiteWeights` (`population`, `ebi`, `logistics`, `competition`), `RingBreakdown` (`ring`, `areaKm2`, `estimatedPopulation`, `logisticsCount`, `competitorCount`, decay weights), `NormalizedSiteFactors` (`dNorm`, `eNorm`, `lNorm`, `cNorm`), and `ConcentricSiteAnalysisResult` (`isExclusionTriggered`, `rings`, `normalized`, `weights`) (citing `data-model.md`) in `src/types/site-selection.ts`
- [ ] T002 [P] Create bilingual VI/EN localization strings for 3 concentric rings (`0–1km`, `1–2km`, `2–3km`), weight sliders, scenario presets, exclusion warning, and POI popup labels in `src/lib/i18n/siteTranslations.ts`
- [ ] T003 [P] Implement module-cached JSON/GeoJSON loader for `pois.geojson`, `demographics.json`, `ecommerce.json`, and available boundary GeoJSONs (`provinces.geojson` -> `districts.geojson` -> `wards.geojson` with fallback to `provinces_sample.geojson`) in `src/lib/siteDataCache.ts`
- [ ] T004 Create `useSiteScoringStore` managing `weights` (`SiteWeights`), `preset` (`SitePresetId`), and `detailedResult` (`ConcentricSiteAnalysisResult | null`) and syncing updates cleanly into `useMapStore.getState().setLastSiteAnalysis(...)` in `src/store/useSiteScoringStore.ts` (depends on T001)

---

## Phase 2: User Story 1 - Offline OSM PBF Extraction & Clustered POI Visualization (Priority: P1) 🎯 MVP

**Goal**: Extract, normalize, and deduplicate real logistics and retail POIs from the local `.osm.pbf` file into `public/data/pois.geojson` and upgrade `PoiLayer.tsx` with clustering, distinct logistics vs. retail icons, and rich popups.

**Independent Test**: Run `python3 scripts/extract-pois.py` and `pnpm test` (`poisData.test.ts`) to confirm `>= 1,000` schema-valid POIs (`< 1.5 MB`); open the map to verify clustering, distinct logistics vs. retail icons, and rich POI popups.

### Tests for User Story 1

- [ ] T005 [P] [US1] Add schema & coverage unit tests validating `public/data/pois.geojson` against `PoiProperties.id`, `PoiProperties.name`, `PoiProperties.category`, `PoiProperties.brand`, `PoiProperties.address`, `PoiProperties.regionCode`, valid `[lng, lat]` coordinates, `< 1.5 MB` size, and urban center coverage (HN, HCM, Da Nang) in `tests/unit/site-selection/poisData.test.ts`

### Implementation for User Story 1

- [ ] T006 [US1] Implement offline `pyosmium` extractor (`osmium.FileProcessor` + `TagFilter` + `flex_mem` locations — NEVER Overpass API) reading `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf`, classifying `PoiProperties.category`, normalizing `PoiProperties.brand` & `PoiProperties.address`, deduplicating nearby POIs (`<= 80m`), and assigning parent province `PoiProperties.regionCode` via Layer 1 boundaries in `scripts/extract-pois.py`
- [ ] T007 [US1] Run `python3 scripts/extract-pois.py` to generate `public/data/pois.geojson` and verify `>= 1,000` features and `< 1.5 MB` output size
- [ ] T008 [US1] Upgrade `PoiLayer` with MapLibre native clustering (`cluster={true}`, `clusterMaxZoom={14}`, `clusterRadius={50}`), cluster click expansion, distinct `map.addImage` / color-coded symbols separating Logistics (`warehouse`, `post_office`, `logistics_hub`) from Retail (`mall`, `supermarket`), and rich click `<Popup>` (showing `name`, `category`, `brand`, `address`, `regionCode`, and quick-score button) guarded when `isSiteSelectionActive` is true in `src/components/layers/PoiLayer.tsx`

**Checkpoint**: User Story 1 (MVP) delivers real OSM-backed clustered POIs with distinct icons and rich popups.

---

## Phase 3: User Story 2 - 3-Concentric-Ring Spatial Scoring Engine & Map Rings (Priority: P1)

**Goal**: Implement the exact 3-Concentric-Ring (`0–1km`, `1–2km`, `2–3km`) spatial scoring engine (`< 5,000` exclusion gate, distance decay, fixed national Min-Max `[0, 100]` normalization) and render the 3 concentric buffer rings on the map.

**Independent Test**: Run `pnpm test` (`spatial.test.ts`) to verify `< 5,000` exclusion (`Score = 0`), exclusive ring assignment at boundary distances, distance decay math, and Min-Max clamping; click urban and sparse map points to see 3 concentric rings and accurate scores.

### Tests for User Story 2

- [ ] T009 [P] [US2] Write comprehensive unit tests in `tests/unit/site-selection/spatial.test.ts` covering:
  - Exclusion threshold (`estimatedPopulation < 5000` returns `suitabilityScore === 0` and `isExclusionTriggered === true`)
  - Exclusive `assignPoiRing(d)` boundaries (`0.0`, `1.0`, `1.01`, `2.0`, `2.01`, `3.0`, `3.01` km) preventing double-counting
  - Exact distance decay (`1.0/0.7/0.4` pop, `1.0/0.6/0.3` logistics, `1.0/0.5/0.2` competition)
  - Fixed national `minMaxNormalize()` clamping to `[0, 100]`
  - Weighted composite formula & preset/slider sensitivity (`default`, `o2o_showroom`, `last_mile_logistics`)

### Implementation for User Story 2

- [ ] T010 [US2] Implement `minMaxNormalize`, `assignPoiRing`, `resolveLocationMarketMetrics`, `createConcentricRingsGeoJson`, and upgraded `analyzeSiteBuffer` (per `data-model.md` `RingBreakdown`, `NormalizedSiteFactors`, `ConcentricSiteAnalysisResult.isExclusionTriggered`, `< 5,000` exclusion, distance decay, and Min-Max `[0, 100]` bounds) using `@turf/turf` in `src/lib/spatial.ts`
- [ ] T011 [P] [US2] Build `SiteBufferLayer` rendering the 3 concentric rings (`0–1km`, `1–2km`, `2–3km`) with subtle fill + dashed ring strokes and center pin using atomic `useSiteScoringStore` / `useMapStore` selectors in `src/components/layers/SiteBufferLayer.tsx`
- [ ] T012 [US2] Refactor `BaseMap` to atomic Zustand selectors, wire `handleMapClick` to load cached datasets (`siteDataCache.ts`), run 3-ring `analyzeSiteBuffer` with `useSiteScoringStore` weights, update both `useSiteScoringStore` & `useMapStore.setLastSiteAnalysis`, and mount `<SiteBufferLayer />` inside `<Map>` in `src/components/map/BaseMap.tsx`

**Checkpoint**: User Stories 1 and 2 work end-to-end with verified 3-ring scoring math and WebGL ring visualization.

---

## Phase 4: User Story 3 - Interactive Weight Sliders, Business Presets & AI Consultant Sync (Priority: P2)

**Goal**: Upgrade `SiteSelectionTool.tsx` with per-ring breakdown, weight sliders (`w1`–`w4`), scenario presets (*Default*, *O2O Showroom*, *Last-Mile Logistics*), live score recalculation, and seamless AI Consultant `siteAttachment` sync.

**Independent Test**: Score a candidate point, switch presets and drag sliders to observe live score updates (`< 50ms`), test an excluded `< 5,000` location (`Score = 0` badge), and click "Analyze with AI Consultant" to confirm `AiConsultantDialog` displays the updated score and metrics.

### Implementation for User Story 3

- [ ] T013 [US3] Upgrade `SiteSelectionTool` to display `ConcentricSiteAnalysisResult` (`suitabilityScore`, exclusion badge when `isExclusionTriggered`, 3-ring breakdown table for `0–1km` / `1–2km` / `2–3km`, normalized factor bars `dNorm`/`eNorm`/`lNorm`/`cNorm`), interactive weight sliders (`SiteWeights.population`, `SiteWeights.ebi`, `SiteWeights.logistics`, `SiteWeights.competition`), and preset buttons (`default`, `o2o_showroom`, `last_mile_logistics`) that immediately recalculate and sync `useMapStore.setLastSiteAnalysis` for AI Consultant's `siteAttachment` in `src/components/decision/SiteSelectionTool.tsx`

**Checkpoint**: All 3 user stories are complete, synchronized with AI Consultant, and independently testable.

---

## Phase 5: Polish & Verification

- [ ] T014 Run `pnpm test`, `pnpm run lint`, and `pnpm run build` to confirm all unit tests, TypeScript checks, and ESLint pass cleanly
- [ ] T015 Execute `specs/004-poi-site-selection/quickstart.md` E2E walkthrough and confirm `git status` shows zero edits to `003`-owned or read-only files (`useMapStore.ts`, `market.ts`, `translations.ts`, `page.tsx`, `BoundaryLayer.tsx`, `PopulationLayer.tsx`, `EcommerceLayer.tsx`, `SearchBar.tsx`, `tmp/`)

---

## Dependencies & Execution Order

- **Phase 1 (Setup)**: `T001`, `T002`, `T003` run in parallel; `T004` follows `T001`.
- **Phase 2 (US1 - P1 MVP)**: `T005`, `T006` start immediately; `T007` runs `T006`; `T008` runs after `T002` + `T007`.
- **Phase 3 (US2 - P1)**: `T009`, `T010`, `T011` run after `T001`–`T004`; `T012` integrates `T010` + `T011` into `BaseMap.tsx`.
- **Phase 4 (US3 - P2)**: `T013` runs after `T004` + `T010`.
- **Phase 5 (Polish)**: `T014` -> `T015`.
