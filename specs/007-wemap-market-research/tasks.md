# Tasks: WeMap GL JS Single-Province 6-Layer Market Research

**Input**: `specs/007-wemap-market-research/` (`spec.md`, `plan.md`, `data-model.md`, `contracts/market-layers-contract.md`)  
**Constitution**: v3.0.0

## Stage 1 — Foundation (`sdd-foundation`)

- [x] T001 Create Spec-Kit branch `007-wemap-market-research` from `dev`
- [x] T002 Amend `.specify/memory/constitution.md` to v3.0.0 and sync `.agents/rules/{gis-maplibre,data-contracts,state-zustand}.md`
- [x] T003 Author Spec-Kit artifacts (`spec.md`, `checklists/requirements.md`, `research.md`, `data-model.md`, `contracts/market-layers-contract.md`, `plan.md`, `quickstart.md`, `tasks.md`)
- [ ] T004 Replace `maplibre-gl` and `react-map-gl` with `wemap-gl-js`, inspect `.d.ts` exports, update `package.json` test script, `next.config.ts`, `.env.example`
- [ ] T005 Create `src/config/province.ts` and `scripts/generate-province-mock.mjs` supporting `--province=<code>` and `--write-config`
- [ ] T006 Generate 7 assets under `public/data/` for Thành phố Quảng Ninh (`22`), validate 54/54 parity and 100% Point-in-Polygon containment, delete legacy datasets
- [ ] T007 Rewrite `src/types/market.ts`, `src/types/boundaries.ts`, `src/lib/marketData.ts`, `src/store/useMapStore.ts`, `src/lib/camera.ts`, `src/lib/boundaries.ts`, and `src/lib/i18n/*`; delete legacy `src/lib/ecommerce*.ts` and `src/lib/mapInteractions.ts`

## Stage 2 — Parallel Implementation

### Track A: WeMap Canvas & 6 Layers (`wemap-layers`)
- [ ] T008 [P] [US1] Create `src/lib/wemap.ts` helper for token detection, style definitions (WeMap vs CartoDB fallback), and safe `wemap-gl-js` imports
- [ ] T009 [P] [US1] Rewrite `src/components/map/BaseMap.tsx` using `wemap-gl-js`, `WeStyleSelector`, `NavigationControl`, `FullscreenControl`, `ScaleControl`, optional `WeGeocoder`, `styleVersion` counter on `style.load`, and fallback notice banner
- [ ] T010 [P] [US2] Implement 6 layer controllers (`ProvinceBoundaryLayer`, `WardBoundaryLayer`, `RoadNetworkLayer`, `PoiLayer`, `WardPopulationLayer`, `CompanyLayer`) with idempotent `style.load` re-hydration and filter syncing
- [ ] T011 [P] [US2] Update `src/components/map/LayerControl.tsx` and `src/components/map/MapLegend.tsx` for 6 layers, `populationRenderMode` (`2d`/`3d`), `populationMetricMode` (`density`/`population`), and `layerCounts` badges

### Track B: Shell, Search, Filters & Analytics UI (`ui-analytics`)
- [ ] T012 [P] [US3] Update `src/components/layout/Navbar.tsx` (single-province badge, reset view, theme, language, site selection, AI button) removing Compare/national controls
- [ ] T013 [P] [US3] Rewrite `src/components/search/SearchBar.tsx` using Fuse.js over `search_index.json` across `province | ward | company | poi | road`
- [ ] T014 [P] [US3] Replace legacy filter panel with 6-layer `FilterPanel.tsx` (`wardCode`, `poiCategories`, `companyIndustries`, `employeeBands`, `roadClasses`, `minPopulation`, `minDensity`, `dataSourceFilter`)
- [ ] T015 [P] [US3] Rewrite `src/components/analytics/DetailDrawer.tsx` and Recharts charts for all 5 entity types (`province | ward | company | poi | road`) with `dataSource` badge and null safety
- [ ] T016 [P] [US1] Wire `src/app/page.tsx`, `src/app/layout.tsx`, and `src/app/globals.css` with SSR-safe dynamic `BaseMap` and clean removal of legacy EBI/Compare components

### Track C: Spatial Scoring, AI Consultant & Unit Tests (`spatial-ai`)
- [ ] T017 [P] [US5] Update `src/lib/spatial.ts` for 6-layer 3-Concentric-Ring scoring (`P_norm`, `businessDensity`, `L_norm`, `roadLengthKm`, `C_norm`, `< 5,000` exclusion)
- [ ] T018 [P] [US5] Update `src/components/decision/SiteSelectionLayer.tsx` and `SiteSelectionTool.tsx` for WeMap `style.load` re-hydration and 6-layer breakdown display
- [ ] T019 [P] [US5] Update `src/app/api/analyze/route.ts` and `src/components/decision/AiConsultantDialog.tsx` to ground Gemini prompts in all 6 layers with graceful fallback
- [ ] T020 [P] [US4] Write unit tests in `tests/unit/**/*.test.ts` covering data contracts, `marketData.ts` filters/aggregators, `camera.ts`, `spatial.ts` 3-ring scoring, and `useMapStore` invariants

## Stage 3 — Verification (`verifier`)

- [ ] T021 Run `pnpm run lint`, `pnpm run test`, and `pnpm run build`
- [ ] T022 Audit repository for zero remaining `maplibre-gl`, `react-map-gl`, `ebiScore`, `compareRegion`, and legacy file references
- [ ] T023 Verify runtime behavior in tokenless mode (zero HTTP 401), theme/style `style.load` re-hydration, all 6 layer toggles, search, filtering, DetailDrawer, site selection, and AI modal
- [ ] T024 Update `tasks.md` checkboxes and report final verification results to `@coordinator`
