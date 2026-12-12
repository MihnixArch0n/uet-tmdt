# Feature Specification: Automated Integration, UI & E2E Test Suite (Playwright)

**Feature Branch**: `feat/005-playwright-test-suite`

**Created**: 2026-12-12

**Status**: Draft

**Input**: User description: "Comprehensive automated Integration, UI, and E2E test suite for AtlasIQ covering /api/analyze validation and mock/fallback outcomes, /data/* static GIS asset integrity with 113-code cross-layer parity, 100vh responsive desktop and mobile UI layout, bilingual VI/EN and theme persistence, map layers/search/filter/compare controls, 3-tier admin drill-down, 3-Concentric-Ring site selection scoring, and AI Consultant streaming and fallback workflows."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Automated Integration Verification for AI API & Static GIS Assets (Priority: P1)

A quality engineer or CI pipeline runs the automated integration suite to verify that the AI strategic consultant endpoint validates payloads strictly, returns deterministic mock outcomes (`success`, `service_error`, `rate_limited`, `unconfigured`, `timeout`) with structured fallback reports when applicable, and that every static geospatial and market dataset served under `/data/*` is schema-valid, non-empty, and preserves complete 113-code cross-layer parity between demographics, e-commerce metrics, and administrative boundary codes.

**Why this priority**: Data contract integrity and predictable API error handling are foundational; broken static JSON/GeoJSON assets or unhandled API error states break every downstream map visualization, scoring calculation, and AI consultation workflow.

**Independent Test**: Can be fully tested independently via automated HTTP requests against the running application server (`/api/analyze` GET/POST and `/data/*.json` / `/data/*.geojson`) without requiring interactive map clicks, delivering immediate verification of API contracts and 113-code dataset consistency.

**Acceptance Scenarios**:

1. **Given** the application server is running in mock AI mode, **When** a client sends invalid JSON or malformed payloads to the AI analysis endpoint, **Then** the endpoint responds with status `400` and a structured `VALIDATION_ERROR` payload.
2. **Given** valid region and optional site evaluation payloads, **When** a client requests each supported mock outcome (`success`, `service_error`, `rate_limited`, `unconfigured`, `timeout`), **Then** the endpoint returns the expected HTTP status (`200`, `503`, `429` with `Retry-After`, or streaming response) and includes deterministic fallback analysis for `report` mode errors.
3. **Given** all static datasets under `/data/` are fetched over HTTP, **When** records are parsed and cross-referenced, **Then** `demographics.json` and `ecommerce.json` each contain exact 113-code parity, boundary files (`country.geojson`, `provinces.geojson`, `districts.geojson`, `wards.geojson`) have valid geometries and identifiers, and `pois.geojson` contains valid Point coordinates and `PoiProperties` linking cleanly to administrative codes.

---

### User Story 2 - Automated UI Layout, Controls & Responsive State Verification (Priority: P1)

A product engineer runs the automated UI suite to confirm that the full-bleed `100vh` application shell renders cleanly without uncaught runtime errors across desktop (`1440x900`) and mobile (`390x844`) viewports, persists Vietnamese/English (`VI`/`EN`) localization and light/dark theme preferences across reloads, synchronizes the `LayerControl`, `PopulationControlCard` (2D/3D modes), and `MapLegend`, and accurately reflects interactive UI states in `SearchBar`, `MarketFilterPanel`, and `ComparePanel`.

**Why this priority**: Visual shell regressions, broken responsive layouts, stale legends, or failed i18n/theme state synchronization directly block users from navigating layers and interpreting market metrics on both desktop and mobile devices.

**Independent Test**: Can be fully tested independently by loading the application in headless Chromium with stubbed vector tile styles/fonts, exercising viewport resizing, language/theme toggles, layer switches, search autocomplete, filter inputs, and compare selection state transitions, and asserting zero uncaught page errors.

**Acceptance Scenarios**:

1. **Given** the dashboard loads on desktop (`1440x900`) and mobile (`390x844`) viewports, **When** the initial shell and map canvas finish rendering, **Then** the viewport maintains a zero-overflow `100vh` layout with accessible navigation, layer controls, and search controls.
2. **Given** a user toggles language between Vietnamese and English or switches between light and dark themes, **When** the page reloads, **Then** localized UI labels and theme classes persist cleanly and remain synchronized across all visible panels.
3. **Given** the user toggles layers in `LayerControl`, switches Population 2D Choropleth vs. 3D Extrusion in `PopulationControlCard`, or types queries in `SearchBar`, **Then** `MapLegend` updates immediately to match the active layer/mode and `SearchBar` displays matching accented, unaccented, and legacy/merged province suggestions.
4. **Given** the user opens `MarketFilterPanel` and `ComparePanel`, **When** filter bounds or comparison slots are updated, **Then** matching region counts, active filter chips, and two-slot comparison states render accurately.

---

### User Story 3 - Automated End-to-End Business Journeys (Priority: P1)

An analyst or release manager runs the automated E2E suite to validate complete multi-step user journeys from end to end: (a) drilling down across administrative tiers (`Country -> Province -> Ward`) and inspecting demographic/e-commerce charts inside `DetailDrawer`; (b) filtering candidate markets in `MarketFilterPanel` and launching a side-by-side comparison in `ComparePanel`; (c) running 3-Concentric-Ring (`0–1km`, `1–2km`, `2–3km`) site selection scoring—verifying both high-density urban scoring with interactive weight presets/sliders and the `< 5,000` reachable population exclusion gate (`Score = 0`); and (d) opening the AI Strategic Consultant to stream grounded market/site recommendations, ask follow-up questions, and verify graceful fallback behavior on simulated service errors or rate limits.

**Why this priority**: End-to-end journeys verify that cross-component state, spatial Turf.js math, Recharts visualizations, and AI Consultant streaming/fallbacks compose seamlessly in real browser workflows.

**Independent Test**: Can be fully tested independently by automating complete user flows inside a real browser session against the production-built Next.js server with `AI_MODE=mock` and deterministic external tile stubs, confirming every business invariant end to end.

**Acceptance Scenarios**:

1. **Given** the user drills down from national view into a province and ward via search or breadcrumbs, **When** a region is selected, **Then** `DetailDrawer` opens with accurate demographic and e-commerce metrics and renders Recharts statistical visualizations without layout breakage.
2. **Given** the user applies multi-criteria filters in `MarketFilterPanel`, **When** the user sends filtered regions to `ComparePanel`, **Then** side-by-side metric comparisons, percentage/absolute deltas, and category leaders render accurately.
3. **Given** the user enables Site Selection Mode and evaluates a dense urban coordinate versus a sparse/offshore coordinate (`3km` reachable population `< 5,000`), **When** scoring completes and the user switches business presets or adjusts weight sliders, **Then** the urban site displays 3 concentric rings and recalculates its `[0, 100]` score live on slider/preset changes, while the sparse location triggers the `< 5,000` exclusion gate with `Score = 0`.
4. **Given** an active region or evaluated site, **When** the user opens the AI Strategic Consultant, runs a report, sends a follow-up chat prompt, and triggers simulated error/rate-limit mock outcomes, **Then** streaming insights display cleanly, follow-up exchanges append properly, and simulated errors gracefully present structured fallback guidance.

---

### Edge Cases

- **WebGL & Offline Basemap Determinism**: Headless browser environments without GPU hardware or internet access to external CartoDB vector tiles MUST still initialize the MapLibre canvas cleanly via SwiftShader WebGL flags and deterministic local style/font route stubs, without logging uncaught `pageerror` exceptions.
- **Zero-Population / Offshore Site Click**: Evaluating a coordinate over sea or ultra-low-density territory (`3km` reachable population `< 5,000`) MUST return `Score = 0` with an explicit exclusion warning rather than `NaN` or division-by-zero errors.
- **Missing Statistical Values (`null`)**: Regions with `null` optional fields (such as `totalRetailSales`) MUST render explicit unavailable indicators instead of coercing values to `0`.
- **AI Error & Rate-Limit Recovery**: Simulated `503` (`service_error`, `unconfigured`), `429` (`rate_limited`), and stalled `timeout` outcomes MUST display clear user-facing recovery guidance and deterministic fallback reports without locking the dialog UI.
- **Mobile Viewport Drawers & Overlays**: On narrow `390x844` screens, opening drawers, filter panels, or dialogs MUST remain scrollable and dismissible without obscuring critical navigation controls.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The test harness MUST execute in three isolated, independently runnable project suites (`integration`, `ui`, `e2e`) against the built Next.js application running in deterministic mock AI mode (`AI_MODE=mock`).
- **FR-002**: Browser-based tests MUST deterministically stub external CartoDB style and glyph requests and fail any test that produces uncaught runtime `pageerror` exceptions.
- **FR-003**: Reusable Page Object Models MUST encapsulate selectors, language-aware labels, and user actions for Dashboard/Map/Drawer navigation, Market Filter & Compare workflows, and Site Selection & AI Consultant workflows.
- **FR-004**: Integration tests MUST validate `/api/analyze` `GET` mode reporting and `POST` request validation (`400` on invalid JSON or schema violations) plus all supported mock outcomes (`success`, `service_error`, `rate_limited`, `unconfigured`, `timeout`) including deterministic fallback reports in `report` mode.
- **FR-005**: Integration tests MUST validate every static asset under `/data/` (`boundaries/country.geojson`, `boundaries/provinces.geojson`, `boundaries/districts.geojson`, `boundaries/wards.geojson`, `boundaries/mapping_63_to_34.json`, `demographics.json`, `ecommerce.json`, `pois.geojson`) for HTTP `200`, valid JSON/GeoJSON structure, coordinate validity, and exact 113-code cross-layer parity between demographics and e-commerce datasets.
- **FR-006**: UI tests MUST verify the `100vh` desktop (`1440x900`) and mobile (`390x844`) shell layouts render a live WebGL `<canvas>` and primary controls without horizontal overflow or uncaught page errors.
- **FR-007**: UI tests MUST verify bilingual (`VI`/`EN`) switching and dark/light theme toggling update visible interface copy/styling and persist across page reloads.
- **FR-008**: UI tests MUST verify `LayerControl`, `PopulationControlCard` (2D Choropleth vs. 3D Extrusion), and `MapLegend` remain synchronized when layers or display modes change.
- **FR-009**: UI tests MUST verify `SearchBar` (accented, unaccented, and legacy-to-merged province matching), `MarketFilterPanel` (criteria sliders/category filters and result counts), and `ComparePanel` (slot selection and comparison state) UI behaviors.
- **FR-010**: E2E tests MUST verify administrative drill-down (`Country -> Province -> Ward` / breadcrumb navigation) and `DetailDrawer` demographic/e-commerce metric and Recharts chart rendering.
- **FR-011**: E2E tests MUST verify the multi-step Market Filter -> Compare workflow and the 3-Concentric-Ring Site Selection workflow (urban score calculation, weight preset/slider live recalculation, and `< 5,000` population exclusion returning `Score = 0`).
- **FR-012**: E2E tests MUST verify the AI Strategic Consultant end-to-end flow: opening with active region/site context, streaming an initial report, submitting a follow-up question, and handling simulated error/rate-limit fallback controls.

### Key Entities *(include if feature involves data)*

- **Test Project Suite**: Logical execution group (`integration`, `ui`, `e2e`) defining scope, test directory, and parallel execution rules.
- **Deterministic Network Stub**: Intercept rules supplying valid empty MapLibre style JSON and protobuf glyph buffers for external basemap hosts so headless tests never depend on external internet connectivity.
- **Page Object Model**: Structured abstraction encapsulating locators, assertions, and multi-step interactions for a cohesive UI domain (`DashboardPage`, `FilterComparePage`, `SiteAiPage`).
- **Cross-Layer Parity Matrix**: Verification mapping ensuring all 113 demographic and e-commerce administrative codes match expected contract fields and boundary references.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `100%` of integration, UI, and E2E test suites execute deterministically with zero external network calls required for basemap styles, fonts, or LLM inference (`AI_MODE=mock`).
- **SC-002**: Static asset integrity checks validate all `113` demographic records, all `113` e-commerce records, all boundary files, and `2,000+` POI records with zero schema mismatches or broken code parity.
- **SC-003**: Zero uncaught runtime `pageerror` exceptions occur across all UI and E2E browser test executions on both desktop (`1440x900`) and mobile (`390x844`) viewports.
- **SC-004**: Existing unit tests (`pnpm test`), strict TypeScript compilation and production build (`pnpm run build`), and ESLint checks (`pnpm run lint`) pass with zero errors alongside the new test suite.
- **SC-005**: Every functional requirement (`FR-001` through `FR-012`) maps to at least one automated test case across `tests/playwright/integration`, `tests/playwright/ui`, or `tests/playwright/e2e`.
- **SC-006**: Full automated Playwright execution (`integration` + `ui` + `e2e`) completes reliably in under 3 minutes in a standard local/CI environment.

## Assumptions

- The Next.js production server (`next start`) is built prior to or during test startup and run with `AI_MODE=mock` on a configurable local port (`PLAYWRIGHT_PORT`, default `3100`).
- Chromium with SwiftShader software WebGL rendering is available in the Linux execution environment.
- Existing unit tests in `tests/unit/**/*.test.ts` remain intact and continue running under `tsx --test`.
