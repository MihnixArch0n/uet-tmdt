# Feature Specification: WeMap Routing, Reverse Geocoding & Site A vs B Comparison

**Feature Branch**: `feat/008-wemap-routing-site-compare`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User request: "Integrate WeRouting + GeolocateControl with tokenless public OSRM fallback, reverse geocoding for Site Selection and AI Consultant (preferring `feature.address` over `place_name` with custom public Nominatim fallback), and dual-slot Site A vs B comparison with simultaneous concentric rings, compare panel inside SiteSelectionTool (27rem -> 34rem), nearest Logistics/competitor shortcuts, Route A->B, and AI Consultant comparison."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Turn-by-Turn Routing & User Geolocation (Priority: P1)

Market researchers and field analysts need to locate their current position on the map and calculate practical travel routes between points of interest, candidate retail sites, logistics hubs, and competitors directly inside the GIS canvas—both when a commercial WeMap API token is configured and in local/CI environments without a token.

**Why this priority**: Routing and live location transform the map from a passive visual layer into an actionable field-operations tool. Without graceful tokenless routing fallback, deployments or local previews without a key would produce authentication errors and break the feature.

**Independent Test**: Open the map in tokenless mode, toggle the routing panel via the toolbar button, calculate a route between two coordinates inside Thành phố Huế, trigger "Route here" from an entity detail card, switch basemap themes/styles while a route is drawn, and confirm the route stays visible with zero HTTP 401 errors.

**Acceptance Scenarios**:

1. **Given** the map canvas is loaded with or without a WeMap token, **When** the user clicks the routing toggle button or dispatches a route action from an entity card, **Then** the routing panel opens (default closed on initial load) and computes a metric-unit route supporting the six vehicle modes (`driving`, `motorcycle`, `cycling`, `bus`, `subway`, `walking`).
2. **Given** no WeMap access token is configured, **When** the user requests a route, **Then** the system uses the public OSRM fallback routing provider and displays an unobtrusive fallback notice without making requests to authenticated WeMap endpoints or returning HTTP 401 errors.
3. **Given** an active route is displayed on the map, **When** the user switches the basemap style or toggles dark/light mode, **Then** the route geometry (`wemap-routing` source with primary and alternate route lines) re-hydrates automatically on the new style without jumping or resetting the camera viewport.
4. **Given** the user clicks the geolocation control on the map, **When** browser location permission is granted, **Then** the map centers on the user's position and optionally provides the user location as a route origin; when denied or unavailable, the UI fails gracefully without blocking map interaction.
5. **Given** a user opens an entity detail card (company, POI, or road) and clicks "Route here", **When** no explicit origin is set yet, **Then** the destination is populated, the routing panel opens, and a clear hint prompts the user to select or locate an origin.

---

### User Story 2 - Reverse Geocoding for Site Selection & AI Consultant (Priority: P2)

When an analyst drops a site-evaluation pin on the map, raw `[longitude, latitude]` coordinates are difficult to communicate to stakeholders. The platform must automatically resolve a human-readable street/ward address for each dropped pin, display loading/fallback states cleanly, and pass that resolved address and ward name into the AI Strategic Consultant report for richer grounding.

**Why this priority**: Translating coordinates into named streets and wards makes both UI cards and AI-generated executive summaries immediately usable in business reviews, while remaining resilient to offline or rate-limited geocoders.

**Independent Test**: Activate Site Selection, click on a central street in Thành phố Huế, verify an immediate loading indicator resolves to a structured human-readable address (preferring `feature.address` over `place_name`), click a second nearby point quickly to verify stale requests abort cleanly, and open the AI Consultant to verify the resolved address is included in the payload and report context.

**Acceptance Scenarios**:

1. **Given** a candidate site pin is placed on the map, **When** reverse geocoding executes, **Then** the UI transitions `idle -> loading -> resolved` (or `fallback` on error/timeout) and prefers structured `feature.address` over generic `place_name`.
2. **Given** no WeMap access token is configured, **When** reverse geocoding runs, **Then** the system uses the custom public Nominatim provider (supporting `AbortSignal`, caching, and timeout) with zero requests to authenticated WeMap endpoints and zero HTTP 401 errors.
3. **Given** a user rapidly moves or re-picks a site pin before the previous lookup finishes, **When** the new lookup starts, **Then** the prior in-flight request is aborted and cannot overwrite the newer pin's address state.
4. **Given** a coordinate has already been reverse-geocoded in the current session, **When** the user re-selects or swaps back to the same rounded coordinate key, **Then** the cached address is returned instantaneously without redundant network calls.
5. **Given** the AI Strategic Consultant modal is opened with an attached site evaluation, **When** the analysis request is sent, **Then** optional `resolvedAddress` and `resolvedRegionName` fields are included in the payload and handled backward-compatibly by the API endpoint (both live and mock modes).

---

### User Story 3 - Dual-Slot Site A vs B Comparison (Priority: P3)

Retail expansion teams rarely evaluate a single candidate location in isolation. Analysts need to pick two candidate sites (A and B), view both sets of 3-concentric-ring buffers simultaneously on the map, compare scores and 7 core metrics side-by-side inside the site evaluation panel, jump directly to routing from A to B or to the nearest logistics hub/competitor, and ask the AI Consultant for a grounded comparative recommendation.

**Why this priority**: Side-by-side spatial comparison completes the end-to-end decision workflow built on top of the 6-layer data model, routing engine, and AI consultant.

**Independent Test**: Evaluate Site A, click "Compare with Site B", pick Site B on the map, verify both A and B concentric ring sets render distinctly at the same time, inspect Overview / Site A / Site B tabs inside the widened `34rem` panel, swap A and B, adjust weight sliders and verify both scores recompute immediately, click nearest logistics/competitor route shortcuts and "Route A → B", and trigger AI comparison consultation.

**Acceptance Scenarios**:

1. **Given** Site A is evaluated, **When** the user enters compare mode and clicks the map, **Then** the click populates Site B (without overwriting Site A), renders distinct simultaneous concentric buffers for A and B, and widens `SiteSelectionTool` from `27rem` to `34rem` with `Overview`, `Site A`, and `Site B` tabs.
2. **Given** both Site A and Site B are populated, **When** the user inspects the `Overview` tab, **Then** the panel displays deltas and per-metric winners across all 7 comparison metrics (`suitabilityScore`, `estimatedPopulation`, `companyCount`, `businessDensity`, `roadLengthKm`, `logisticsHubCount`, `competitorCount` where lower is better for competition), plus exclusion badges when either site has `< 5,000` reachable population.
3. **Given** both sites exist, **When** the user adjusts scoring weights or selects a preset, **Then** both Site A and Site B suitability scores, deltas, winners, and recommendations recompute synchronously in `O(1)`.
4. **Given** a site has a nearest logistics hub or competitor POI within the dataset, **When** the user clicks the nearest Logistics, nearest Competitor, or "Route A → B" shortcut, **Then** the routing panel opens pre-filled with the corresponding endpoints and computes the travel route.
5. **Given** compare mode is active with both Site A and Site B evaluated, **When** the user clicks swap, re-pick A/B, focus A/B, fit both bounds, or exit compare mode, **Then** the store, map overlays, and address states remain synchronized (with `detailedResult` and `useMapStore.siteAnalysisResult` always tracking Site A).
6. **Given** both Site A and Site B are evaluated, **When** the user clicks "Compare with AI", **Then** the AI Consultant modal opens with optional `comparisonSites: { siteA, siteB }` attached to `/api/analyze`, generating a comparative recommendation grounded in both sites' metrics and resolved addresses.

---

### Edge Cases

- **Geocoder click conflict**: Clicking on the map while Site Selection (or Compare Mode picking A/B) is active must NOT trigger `WeGeoCoder`'s built-in map-click reverse geocoding popup or hijack the click event.
- **No WeMap token**: All routing, reverse geocoding, basemap styles, and map thumbnails must operate with zero `apis.wemap.asia` requests and zero HTTP 401 console/network errors.
- **Reverse geocode timeout / rate limit / malformed response**: After timeout or network failure, the slot address transitions gracefully to `fallback` (never stays stuck in `loading`) and displays coordinates cleanly.
- **Rapid re-picks & swaps**: Swapping A and B must swap both `siteA`/`siteB` results AND `addressA`/`addressB` states together; clearing site analysis must reset both slots, exit compare mode, reset active slot to `'A'`, and clear `useMapStore.siteAnalysisResult`.
- **Single-site exclusion vs dual-site exclusion**: If Site A has `< 5,000` reachable population, its `suitabilityScore` is `0` and an exclusion badge renders; if both sites are excluded, the comparison winner resolves to `'tie'`.
- **Missing nearest POI**: When no logistics or competitor POI exists in the loaded layer, the nearest-POI shortcut stays disabled/hidden safely instead of throwing.
- **Style switching with active route & dual rings**: Switching basemap styles via `WeStyleSelector` or theme toggle must re-hydrate the route layers (`wemap-routing`, `wemap-route-line-alt`, `wemap-route-line`) and both A/B concentric ring overlays without moving the camera.
- **Backward compatibility for `/api/analyze`**: Requests omitting `resolvedAddress`, `resolvedRegionName`, or `comparisonSites` must continue to validate and behave identically to feature `007-wemap-market-research`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST integrate `WeRouting` and `GeolocateControl` into the map canvas, keeping the routing control collapsed/closed by default until toggled or commanded.
- **FR-002**: System MUST detect whether a WeMap access token is configured; when absent, routing MUST automatically use a public OSRM routing provider (`createOsrmRoutingProvider`) with zero HTTP 401 errors and surface an unobtrusive fallback notice.
- **FR-003**: System MUST configure `WeRouting` using metric units (`units: 'metric'`) and support all six vehicle modes exposed by the runtime control (`driving`, `motorcycle`, `cycling`, `bus`, `subway`, `walking`).
- **FR-004**: System MUST re-hydrate any active route (`wemap-routing` GeoJSON source, `wemap-route-line-alt`, and `wemap-route-line` layers) across basemap `style.load` events without invoking `fitBounds` or jumping the camera.
- **FR-005**: System MUST expose a command channel in `useMapStore` (`isRoutingOpen`, `routingCommand`, `setRoutingOpen`, `dispatchRoutingCommand`, `clearRoutingCommand`) so entity cards, site tools, and comparison shortcuts can open/close/toggle routing or pre-fill origin/destination endpoints cleanly.
- **FR-006**: Entity detail cards MUST offer a "Route here" action that dispatches a routing command setting the entity as destination (and showing an origin hint when no origin is set).
- **FR-007**: System MUST provide a reverse geocoding service that uses WeMap v2 reverse geocoding when a token is present and a custom public Nominatim provider (`createPublicNominatimProvider`) when tokenless, bypassing the built-in `wemapgl.nominatim()` bugs.
- **FR-008**: Reverse geocoding MUST prefer structured `feature.address` over generic `place_name`, support `AbortSignal` cancellation, enforce a request timeout, cache results in memory by rounded coordinate key, and transition cleanly through `idle | loading | resolved | fallback`.
- **FR-009**: System MUST guard `WeGeoCoder._onMapClick` so map clicks during active Site Selection do not conflict with site pin placement.
- **FR-010**: System MUST extend `ConcentricSiteAnalysisResult` with optional `nearestLogistics` and `nearestCompetitor` matches (`NearestPoiMatch`), computed from loaded Layer 4 POIs.
- **FR-011**: System MUST maintain dual-slot state (`siteA`, `siteB`, `addressA`, `addressB`, `isCompareMode`, `activeCompareSlot`) in `useSiteScoringStore`, keeping `detailedResult` and `useMapStore.siteAnalysisResult` strictly synchronized with `siteA`.
- **FR-012**: System MUST support store actions `setSiteForSlot`, `setSlotAddress`, `startCompareMode`, `exitCompareMode`, `setActiveCompareSlot`, `swapSites`, and `recomputeAllSites` so weight/preset changes recompute both A and B synchronously in `O(1)`.
- **FR-013**: System MUST render simultaneous concentric buffer overlays for both Site A and Site B with visually distinct styling when compare mode is active and both slots are populated.
- **FR-014**: `SiteSelectionTool` MUST expand from `27rem` to `34rem` in compare mode and present `Overview`, `Site A`, and `Site B` tabs showing 7-metric deltas, per-metric winners (lower is better for `competitorCount`), overall winner, and exclusion badges (`< 5,000` population).
- **FR-015**: Compare UI MUST provide controls to re-pick A/B, swap A↔B, focus A or B, fit camera to both sites, route A→B, route to nearest Logistics/Competitor POI, exit compare mode, and launch AI comparison.
- **FR-016**: `SiteEvaluationPayload` MUST accept optional `resolvedAddress` and `resolvedRegionName`, and `src/types/ai-consultant.ts` MUST export `SiteComparisonPayload = { siteA, siteB }`.
- **FR-017**: `/api/analyze` schema, prompts, context, and mock/fallback generators MUST accept optional `comparisonSites` backward-compatibly and produce grounded comparative analysis when both Site A and Site B are supplied.
- **FR-018**: All new UI labels, status notices, comparison headers, and routing actions MUST include complete Vietnamese (`vi`) and English (`en`) translations in `src/lib/i18n/translations.ts`.

### Key Entities

- **RoutingEndpoint / RoutingCommand**: Lightweight command descriptor in `useMapStore` carrying sequence `id`, command `type` (`open | close | toggle | route`), and optional `[lng, lat]` origin/destination endpoints with labels.
- **SiteSlot & SiteAddressState**: Slot identifier (`'A' | 'B'`) paired with reverse-geocoding lifecycle state (`idle | loading | resolved | fallback`) and resolved text.
- **NearestPoiMatch**: Closest POI match (`logistics` or `retail` competitor) attached to a site evaluation result, storing `id`, `name`, `category`, `coordinates`, geodesic `distanceKm`, and optional `address`.
- **SiteComparisonMetricDelta & SiteComparisonSummary**: Derived side-by-side comparison across the 7 core metrics, tracking `valueA`, `valueB`, `delta`, `winner` (`'A' | 'B' | 'tie'`), `lowerIsBetter`, `scoreDelta`, `overallWinner`, and exclusion flags.
- **SiteComparisonPayload**: Dual-site payload `{ siteA, siteB }` passed optionally to `/api/analyze` for grounded comparative consultation.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In tokenless mode, toggling routing, computing a route across Thành phố Huế, and reverse-geocoding candidate pins produce **0** HTTP 401 responses and **0** requests to `apis.wemap.asia`.
- **SC-002**: Switching basemap style or dark/light theme preserves 100% of active route geometry and both Site A/B concentric ring overlays with zero camera jumps.
- **SC-003**: Reverse geocoding hits in-memory cache on repeat lookups (0 duplicate network requests for the same rounded coordinate key) and settles rapid pin moves to the latest pin's address only.
- **SC-004**: Weight slider and preset changes recompute both Site A and Site B scores, metric deltas, and winners instantaneously without re-running polygon intersection scans.
- **SC-005**: 100% of existing `/api/analyze` requests without `resolvedAddress`, `resolvedRegionName`, or `comparisonSites` continue to pass validation and unit tests unchanged.
- **SC-006**: `pnpm exec tsc --noEmit`, `pnpm run lint`, `pnpm run test`, `pnpm run build`, and Playwright suites pass with zero regressions.

## Assumptions

- Public OSRM (`router.project-osrm.org`) and public Nominatim (`nominatim.openstreetmap.org`) are reachable in standard interactive dev sessions and may be mocked in automated unit/Playwright tests.
- No backend database is introduced; reverse geocode caching and dual-site comparison state remain ephemeral in browser memory for the active session.
- `ACTIVE_PROVINCE` remains Thành phố Huế (`code: "46"`) with all 6 official real data layers intact.
