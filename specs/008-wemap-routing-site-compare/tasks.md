---

description: "Dependency-ordered tasks for 008-wemap-routing-site-compare"
---

# Tasks: WeMap Routing, Reverse Geocoding & Site A vs B Comparison

**Input**: Design documents from `/specs/008-wemap-routing-site-compare/`
**Prerequisites**: `spec.md`, `research.md`, `data-model.md`, `contracts/analyze-api.md`, `plan.md`

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (disjoint files, no blocking dependency)
- **[Story]**: `US1` (Routing & Geolocation), `US2` (Reverse Geocoding), `US3` (Site A vs B Comparison)

---

## Wave 0: Foundations & Shared Contracts (`sdd-architect`)

- [x] T001 Create branch `feat/008-wemap-routing-site-compare` from `dev` (leave untracked `tmp/` untouched)
- [x] T002 Create SDD docs under `specs/008-wemap-routing-site-compare/` (`spec.md`, `checklists/requirements.md`, `research.md`, `data-model.md`, `contracts/analyze-api.md`, `plan.md`, `quickstart.md`, `tasks.md`) and update `.specify/feature.json`
- [x] T003 [P] Extend `src/types/site-selection.ts` with `SiteSlot`, `ReverseGeocodeStatus`, `SiteAddressState`, `NearestPoiMatch`, `SiteComparisonMetricKey`, `SiteComparisonMetricDelta`, `SiteComparisonSummary`, and optional `nearestLogistics`/`nearestCompetitor` on `ConcentricSiteAnalysisResult`
- [x] T004 [P] Extend `src/types/ai-consultant.ts` with optional `resolvedAddress`/`resolvedRegionName` on `SiteEvaluationPayload` and export `SiteComparisonPayload`
- [x] T005 [P] Extend `src/store/useMapStore.ts` with `RoutingEndpoint`, `RoutingCommand`, `isRoutingOpen`, `setRoutingOpen`, `routingCommand`, `dispatchRoutingCommand`, and `clearRoutingCommand`
- [x] T006 [P] Extend `src/store/useSiteScoringStore.ts` with dual-slot state (`siteA`, `siteB`, `addressA`, `addressB`, `isCompareMode`, `activeCompareSlot`) and actions (`setSiteForSlot`, `setSlotAddress`, `startCompareMode`, `exitCompareMode`, `setActiveCompareSlot`, `swapSites`, `recomputeAllSites`) preserving 100% `detailedResult` <-> `siteA` sync
- [x] T007 [P] Add VI & EN translation keys for `routing`, `site.*` (reverse geocode, nearest POIs, compare UI), and `drawer.actions.routeHere` in `src/lib/i18n/translations.ts`

**Checkpoint Wave 0**: `pnpm exec tsc --noEmit` passes with 0 errors; split semantic commits land for docs and contracts.

---

## Wave 1: Parallel Feature Implementation

### Slice 1A — Routing Provider, GeolocateControl & Entity Route Action (`US1`)

- [x] T008 [P] [US1] Create `src/lib/wemap/routing.ts` with `createOsrmRoutingProvider` (public OSRM fallback, 6 vehicle mode mappings, metric units) and direct `style.load` route layer re-hydration (`wemap-routing`, `wemap-route-line-alt`, `wemap-route-line`, zero `fitBounds` camera jump)
- [x] T009 [P] [US1] Update `src/lib/wemap/config.ts` to replace default `wemapgl.nominatim()` with custom `createPublicNominatimProvider` (AbortSignal + timeout + vn/language params) and guard `WeGeoCoder._onMapClick` during active site selection
- [x] T010 [US1] Wire `WeRouting` (closed by default, `units: 'metric'`, tokenless OSRM provider), `GeolocateControl`, `routingCommand` consumer, and `style.load` route re-hydration in `src/components/map/BaseMap.tsx`
- [x] T011 [P] [US1] Add routing toggle button in `src/components/layout/Navbar.tsx` wired to `useMapStore` (`isRoutingOpen`, `dispatchRoutingCommand`)
- [x] T012 [P] [US1] Add "Route here" action button in `src/components/analytics/EntityDetailCards.tsx` dispatching `dispatchRoutingCommand({ type: 'route', destination })`

### Slice 1B — Reverse Geocoding & Spatial Comparison Helpers (`US2`, `US3`)

- [x] T013 [P] [US2] Create `src/lib/wemap/reverseGeocode.ts` with in-memory coordinate cache, request timeout, `AbortSignal` support, `feature.address` > `place_name` preference, and fallback error handling
- [x] T014 [P] [US3] Update `src/lib/spatial.ts` to compute and attach `nearestLogistics` and `nearestCompetitor` (`NearestPoiMatch`) inside `analyzeSiteBuffer` (preserving existing fields/formulas)
- [x] T015 [P] [US3] Add pure 7-metric delta & winner summary builder (`buildSiteComparisonSummary`, lower-is-better for `competitorCount`, exclusion tie handling) and `computeCombinedSitesBbox` in `src/lib/spatial.ts`

### Slice 1C — Dual Concentric Rings & Widened Compare Panel (`US3`)

- [x] T016 [P] [US3] Update `src/components/layers/SiteBufferLayer.tsx` to render simultaneous visually distinct concentric ring sets for Site A and Site B when compare mode is active, preserving `style.load` re-hydration
- [x] T017 [US3] Update `src/components/decision/SiteSelectionTool.tsx` (with new `src/components/decision/SiteCompareTable.tsx`) to display reverse-geocode address state, nearest Logistics/Competitor route shortcuts, widen `27rem -> 34rem` in compare mode, add `Overview / Site A / Site B` tabs, 7-metric comparison table, exclusion badges, Swap/Re-pick/Focus/Fit-Both/Route A→B/Exit actions, and wire `recomputeAllSites`

### Slice 1D — AI Consultant Reverse-Geocode & Comparison Grounding (`US2`, `US3`)

- [x] T018 [P] [US2] [US3] Update `src/lib/ai/schema.ts` to accept optional `resolvedAddress`, `resolvedRegionName`, and `comparisonSites` (`{ siteA, siteB }`) backward-compatibly
- [x] T019 [P] [US2] [US3] Update `src/lib/ai/context.ts`, `src/lib/ai/prompts.ts`, `src/lib/ai/mock.ts`, and `src/lib/ai/fallback.ts` (plus `src/lib/ai/copy.ts` and `src/app/api/analyze/route.ts`) to surface resolved addresses and generate grounded A vs B comparisons when `comparisonSites` is supplied
- [x] T020 [US2] [US3] Update `src/components/decision/useConsultationDatasets.ts`, `src/components/decision/useAiConsultation.ts`, `src/components/decision/ContextSummaryCard.tsx`, and `src/components/decision/AiConsultantDialog.tsx` to pass `resolvedAddress`, `resolvedRegionName`, and `comparisonSites` cleanly and differentiate session keys

---

## Wave 2: Verification & Automated Tests

- [x] T021 [P] [US1] Add unit tests for OSRM routing provider mapping & style re-hydration helpers in `tests/unit/wemap/routing.test.ts`
- [x] T022 [P] [US2] Add unit tests for reverse geocode preference (`address` > `place_name`), caching, timeout/abort, and fallback in `tests/unit/wemap/reverseGeocode.test.ts`
- [x] T023 [P] [US3] Add unit tests for dual-slot `useSiteScoringStore` invariants (`tests/unit/store/siteScoringStore.test.ts`), `nearestLogistics`/`nearestCompetitor`, and 7-metric `buildSiteComparisonSummary` (`tests/unit/site-selection/comparison.test.ts`)
- [x] T024 [P] [US2] [US3] Add unit tests verifying backward compatibility + `comparisonSites` schema/prompts/mock in `tests/unit/ai-consultant/`
- [x] T025 Run full quality gate: `pnpm exec tsc --noEmit && pnpm run lint && pnpm run test && pnpm run build`
- [x] T026 Verify Playwright E2E/integration suites (`pnpm run test:pw` with tokenless build) including `tests/playwright/e2e/routing-and-site-compare.spec.ts` (0-401 check, 0 `apis.wemap.asia` requests, style-switch route persistence, reverse geocoding, and Site A vs B compare workflow)

---

## Dependencies & Execution Order

1. **Wave 0 (`T001`–`T007`)** blocks all Wave 1 tasks by defining shared TypeScript types, store contracts, and i18n keys.
2. **Wave 1 slices (`1A`, `1B`, `1C`, `1D`)** own disjoint files and can execute in parallel after Wave 0 commits land.
3. **Wave 2 (`T021`–`T026`)** validates integration across all slices and ensures zero regressions.
