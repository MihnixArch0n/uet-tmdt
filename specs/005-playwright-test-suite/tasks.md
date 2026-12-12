# Tasks: Automated Integration, UI & E2E Test Suite (Playwright)

**Input**: Design documents from `/specs/005-playwright-test-suite/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/test-contracts.md`

**Organization**: Tasks are grouped by user story (`US1`, `US2`, `US3`) to enable independent implementation and verification across Integration, UI, and E2E suites.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (`US1`, `US2`, `US3`)
- All task lines include exact target file paths.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Install Playwright, configure scripts/linting/gitignore, and set up the 3-project test runner.

- [ ] T001 Install `@playwright/test` and Chromium browser binary in `package.json` and `pnpm-lock.yaml`
- [ ] T002 Add `test:pw`, `test:integration`, `test:ui`, `test:e2e`, and `test:all` scripts while preserving `test` in `package.json`
- [ ] T003 [P] Append `/playwright-report/`, `/test-results/`, `/blob-report/`, and `/playwright/.cache/` to `.gitignore`
- [ ] T004 [P] Ignore Playwright output directories and disable `react-hooks/rules-of-hooks` for `tests/playwright/**/*.ts` in `eslint.config.mjs`
- [ ] T005 Create 3-project Playwright configuration (`integration`, `ui`, `e2e`) with SwiftShader WebGL flags and `AI_MODE=mock` webServer in `playwright.config.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Deterministic offline basemap/glyph stubs, `pageerror` gate, and reusable Page Object Models required before writing UI and E2E specs.

**⚠️ CRITICAL**: No US2 or US3 browser test implementation should start until the shared fixture and Page Objects are ready.

- [ ] T006 Create shared Playwright fixture with CartoDB style/font stubs, zero `pageerror` assertion, and `gotoApp` helper in `tests/playwright/fixtures/app.fixture.ts`
- [ ] T007 [P] Create `DashboardPage` Page Object Model covering Navbar, language/theme toggles, LayerControl, PopulationControlCard, MapLegend, SearchBar, AdminBreadcrumb, and DetailDrawer in `tests/playwright/pages/DashboardPage.ts`
- [ ] T008 [P] Create `FilterComparePage` Page Object Model covering MarketFilterPanel and ComparePanel interactions in `tests/playwright/pages/FilterComparePage.ts`
- [ ] T009 [P] Create `SiteAiPage` Page Object Model covering SiteSelectionTool, AiConsultantDialog, MockControlsPanel, ScenarioSelector, and FollowUpPanel in `tests/playwright/pages/SiteAiPage.ts`

**Checkpoint**: Foundation ready — Integration, UI, and E2E test authoring can proceed in parallel.

---

## Phase 3: User Story 1 - Automated Integration Verification for AI API & Static GIS Assets (Priority: P1) 🎯 MVP

**Goal**: Verify `/api/analyze` validation, mock outcomes, and fallback reports alongside `/data/*` static GIS asset integrity and 113-code cross-layer parity.

**Independent Test**: `pnpm run test:integration` executes cleanly against the running Next.js server without browser UI interaction.

- [ ] T010 [P] [US1] Implement `/api/analyze` GET mode, malformed/invalid payload 400 validation, and all mockOutcome (`success`, `model_failover`, `service_error`, `rate_limited`, `unconfigured`, `timeout`) integration tests in `tests/playwright/integration/api-analyze.spec.ts`
- [ ] T011 [P] [US1] Implement `/data/*` static GIS asset schema checks (`demographics.json`, `ecommerce.json`, `boundaries/*.geojson`, `mapping_63_to_34.json`, `pois.geojson`) and 113-code cross-layer parity tests in `tests/playwright/integration/data-integrity.spec.ts`

**Checkpoint**: User Story 1 integration suite passes independently via `pnpm run test:integration`.

---

## Phase 4: User Story 2 - Automated UI Layout, Controls & Responsive State Verification (Priority: P1)

**Goal**: Verify `100vh` shell layout on desktop and mobile viewports, VI/EN localization and theme persistence, layer/legend synchronization, SearchBar fuzzy/alias matching, and Filter/Compare UI controls.

**Independent Test**: `pnpm run test:ui` passes with zero uncaught `pageerror` exceptions across desktop (`1440x900`) and mobile (`390x844`) viewports.

- [ ] T012 [P] [US2] Implement `100vh` desktop (`1440x900`) and mobile (`390x844`) shell layout, WebGL canvas, VI/EN i18n, and dark/light theme persistence tests in `tests/playwright/ui/shell-i18n-theme.spec.ts`
- [ ] T013 [P] [US2] Implement `LayerControl`, `PopulationControlCard` (2D/3D & density/population), and `MapLegend` synchronization tests in `tests/playwright/ui/layers-legend.spec.ts`
- [ ] T014 [P] [US2] Implement `SearchBar` accented/unaccented/63-to-34 alias, `MarketFilterPanel`, and `ComparePanel` UI state tests in `tests/playwright/ui/search-filter-compare.spec.ts`

**Checkpoint**: User Story 2 UI suite passes independently via `pnpm run test:ui`.

---

## Phase 5: User Story 3 - Automated End-to-End Business Journeys (Priority: P1)

**Goal**: Verify complete user journeys across 3-tier admin drill-down + `DetailDrawer` Recharts, Market Filter -> Compare Mode, 3-Concentric-Ring site selection scoring (`<5,000` exclusion + presets/sliders), and AI Strategic Consultant streaming, follow-up Q&A, and fallback error recovery.

**Independent Test**: `pnpm run test:e2e` executes full multi-step browser journeys against the built server in `AI_MODE=mock` with zero uncaught `pageerror` exceptions.

- [ ] T015 [P] [US3] Implement administrative drill-down, breadcrumb reset, and `DetailDrawer` KPI/Recharts inspection E2E tests in `tests/playwright/e2e/drilldown-drawer.spec.ts`
- [ ] T016 [P] [US3] Implement multi-criteria `MarketFilterPanel` to two-region `ComparePanel` delta/leader E2E workflow tests in `tests/playwright/e2e/filter-compare.spec.ts`
- [ ] T017 [P] [US3] Implement 3-Concentric-Ring Site Selection scoring (dense urban scoring, live preset/weight slider recalculation, and `<5,000` exclusion returning `0/100`) E2E tests in `tests/playwright/e2e/site-selection.spec.ts`
- [ ] T018 [P] [US3] Implement AI Strategic Consultant streaming report, follow-up Q&A, site attachment handoff, and simulated fallback (`service_error`, `rate_limited`, `unconfigured`, `timeout`) E2E tests in `tests/playwright/e2e/ai-consultant.spec.ts`

**Checkpoint**: User Story 3 E2E suite passes independently via `pnpm run test:e2e`.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Final full-suite validation across lint, strict TypeScript build, unit tests, and Playwright suites.

- [ ] T019 Run `pnpm run build`, `pnpm run lint`, and `pnpm run test:all` across unit, integration, UI, and E2E suites and verify zero errors or leftover tracked artifacts in `package.json`

---

## Dependencies & Execution Order

- **Setup (Phase 1)**: T001–T005 run first to provision Playwright, scripts, ignores, and config.
- **Foundational (Phase 2)**: T006–T009 depend on Phase 1 and block US2/US3 browser tests. T007, T008, and T009 can run in parallel.
- **User Stories (Phase 3–5)**:
  - **US1 (T010–T011)**: Depends on T001, T005; independent of browser POMs.
  - **US2 (T012–T014)**: Depends on T006–T008.
  - **US3 (T015–T018)**: Depends on T006–T009.
- **Polish (Phase 6)**: T019 runs after all suites are complete.
