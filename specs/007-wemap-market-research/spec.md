# Feature Specification: WeMap GL JS Single-Province 6-Layer Market Research GIS Platform

**Feature Branch**: `007-wemap-market-research`  
**Created**: 2026-12-20  
**Status**: Approved  
**Target Province**: Thành phố Huế (`code: "46"`, 40 wards/communes: 21 Wards, 19 Communes)  
**Input**: Migrate GIS platform from MapLibre GL (`maplibre-gl` + `react-map-gl`) and the 34-province 4-layer EBI model to WeMap GL JS SDK (`wemap-gl-js`) for a reusable single-province 6-layer Market Research platform.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — WeMap GL JS Interactive Canvas & Tokenless Fallback (Priority: P1)

As a market researcher, I want the GIS platform to render on WeMap GL JS SDK with style switching (`WeStyleSelector`), navigation controls, fullscreen, scale bar, and graceful fallback when `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` is missing, so I can inspect the province reliably in both production and tokenless dev/CI environments.

**Why this priority**: The map canvas is the foundational shell upon which all 6 layers, search, filters, site selection, and inspection depend.

**Independent Test**: Load `/` with `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` unset; verify map renders CartoDB Positron/Dark Matter vector fallback style, zero HTTP 401 console/network errors occur, fallback notice is shown, and toggling theme re-hydrates all custom layers via `style.load`.

**Acceptance Scenarios**:
1. **Given** `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` is configured, **When** `/` loads, **Then** WeMap renders `wemap://osm-bright/style.json` centered on Thành phố Huế (`[107.61251, 16.37004]`, zoom `9.4`), mounts `WeStyleSelector`, `NavigationControl`, `FullscreenControl`, `ScaleControl`, and `WeGeocoder` with `weGeoCoderProvider({ version: 2 })`.
2. **Given** `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` is empty or unset, **When** `/` loads, **Then** the map uses CartoDB Positron (light) or Dark Matter (dark) GL vector style, displays a subtle fallback notice, disables WeMap authenticated API requests, and emits zero HTTP 401 errors.
3. **Given** the user switches map style or light/dark theme, **When** `style.load` fires, **Then** all 6 data layers and active site-selection rings re-hydrate automatically with active filters preserved.
4. **Given** Next.js SSR executes on `/`, **When** initial HTML is rendered, **Then** `wemap-gl-js` is never evaluated server-side (`dynamic(..., { ssr: false })`).

---

### User Story 2 — 6-Layer Market Research Visualization & Toggles (Priority: P1)

As a market analyst, I want to independently toggle and style 6 data layers inside Thành phố Huế—province boundary, 40 ward/commune boundaries, road network, POIs, ward population (2D choropleth / 3D extrusion), and companies—so I can understand spatial demand, accessibility, and commercial ecosystems.

**Why this priority**: The 6 layers are the core business value replacing the legacy national 4-layer EBI view.

**Independent Test**: Toggle each of the 6 layers on/off in `LayerControl`; verify visual presence/absence, default visibility (`wardPopulation: false`, other 5 `true`), 2D/3D population toggle, and accurate badge counts from `layerCounts`.

**Acceptance Scenarios**:
1. **Given** initial load, **When** the map finishes loading, **Then** `provinceBoundary`, `wardBoundaries`, `roads`, `pois`, and `companies` are visible, and `wardPopulation` is hidden by default until enabled.
2. **Given** `wardPopulation` is enabled, **When** the user switches between `2d`/`3d` and `density`/`population`, **Then** the map smoothly updates between 2D choropleth fill and 3D `fill-extrusion` scaled by the selected metric.
3. **Given** `roads` is visible, **When** zooming in and out, **Then** road segments style distinctly by `roadClass` (`arterial`, `street`, `alley`).
4. **Given** `pois` and `companies` are visible, **When** hovering or clicking features, **Then** POIs cluster smoothly by zoom and color by `category`, while companies style by `industry` and scale by `employeeBand`.

---

### User Story 3 — Unified Entity Search, Multi-Criteria Filtering & DetailDrawer (Priority: P1)

As an analyst, I want to search across province, wards, roads, POIs, and companies using Vietnamese accented or unaccented queries, filter entities by ward/category/industry/employee band/road class/population/data source, and inspect any clicked entity in `DetailDrawer`.

**Why this priority**: Enables rapid drill-down and structured exploration without legacy national EBI or Compare Mode clutter.

**Independent Test**: Search `"Phu Xuan"` or `"Phường Phú Xuân"` in `SearchBar`, select a ward/POI/company/road result, verify map flies to it and `DetailDrawer` renders the correct entity view with `dataSource` badge. Apply filters and confirm map layers and counts update in sync.

**Acceptance Scenarios**:
1. **Given** `search_index.json` is loaded, **When** the user types an accented or unaccented query, **Then** Fuse.js returns categorized matches across `province | ward | company | poi | road` and clicking a result flies the camera and opens `DetailDrawer`.
2. **Given** the user activates filters (e.g., `wardCode`, `poiCategories`, `companyIndustries`, `employeeBands`, `roadClasses`, `minPopulation`, `minDensity`, `dataSourceFilter`), **When** filters update, **Then** map features, `layerCounts`, and matching ward highlights update reactively.
3. **Given** the user clicks any map feature, **When** `selectedEntity` is set, **Then** `DetailDrawer` renders tailored metrics and Recharts visualizations for `province`, `ward`, `company`, `poi`, or `road` including its `official`/`mock` data source indicator.

---

### User Story 4 — Reusable Single-Province Configuration & Mock-to-Real Data Swap (Priority: P2)

As an engineer, I want the active province defined solely in `src/config/province.ts` and generated by `scripts/generate-province-mock.mjs --province=<code>`, with explicit `dataSource: 'official' | 'mock'` tags on every feature/record, so real datasets or another Vietnamese province can be swapped in with minimal effort.

**Why this priority**: Protects long-term maintainability and ensures mock datasets are never mistaken for official data.

**Independent Test**: Run `node scripts/generate-province-mock.mjs --province=46`; verify deterministic output, 40/40 ward parity between `wards.geojson` and `ward_demographics.json` (province aggregate `official` from GSO 2025), 100% Point-in-Polygon containment for POIs and companies, and presence of `dataSource` on every record/feature.

---

### User Story 5 — 3-Concentric-Ring Site Selection & Grounded AI Consultant (Priority: P2)

As a retail expansion planner, I want to drop a pin anywhere in Thành phố Huế to evaluate `0–1km`, `1–2km`, and `2–3km` concentric rings across population, business ecosystem (`businessDensity`), logistics/POI infrastructure, road accessibility (`roadLengthKm`), and direct competition, and then request AI strategic recommendations grounded in all 6 layers.

**Why this priority**: Converts raw geospatial layers into actionable expansion decisions.

**Independent Test**: Activate Site Selection, click inside central Huế (e.g., near `ÆON MALL Huế`) and verify score > 0 with ring breakdown for population, companies, POIs, and road length; click a sparse mountainous area (`pop3km < 5000`) and verify `Score = 0`. Open AI Consultant and confirm request payload includes 6-layer context and handles missing API keys gracefully.

## Edge Cases

- **No WeMap token**: App must render CartoDB fallback style without firing authenticated `apis.wemap.asia` or `wemap://` requests (zero HTTP 401).
- **WeMap `setStyle()` wipe**: Switching style in `WeStyleSelector` or toggling dark/light theme destroys custom runtime layers; every layer hook must re-hydrate on `style.load`.
- **Mountainous / lagoon ward polygons (e.g., A Lưới, Chân Mây - Lăng Cô)**: Generated POIs and companies must fall strictly inside valid simplified polygon land rings (`turf.booleanPointInPolygon`).
- **Null demographics or missing optional fields**: Render `"Chưa có dữ liệu"` / `"No data"` instead of `0`.
- **Sparse candidate site (`population < 5,000` within 3km)**: Must return `totalScore = 0` with clear exclusion reason.
- **Upstream Gemini API unavailable**: `/api/analyze` returns structured, deterministic fallback insights grounded in the submitted 6-layer metrics.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST use `wemap-gl-js` (removing `maplibre-gl` and `react-map-gl` runtime dependencies) with SSR isolation via `dynamic(..., { ssr: false })`.
- **FR-002**: System MUST detect `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN`; when absent, fall back to tokenless CartoDB GL vector styles and local Fuse.js search with zero HTTP 401 errors.
- **FR-003**: System MUST re-hydrate all 6 custom data layers and site-selection overlays cleanly whenever `style.load` fires.
- **FR-004**: System MUST centralize active province configuration in `src/config/province.ts` (`ACTIVE_PROVINCE` = Thành phố Huế `"46"`).
- **FR-005**: System MUST serve 7 static files from `public/data/`: `province.geojson`, `wards.geojson`, `roads.geojson`, `pois.geojson`, `ward_demographics.json`, `companies.geojson`, `search_index.json`.
- **FR-006**: Every GeoJSON feature and demographic record MUST include `dataSource: 'official' | 'mock'`.
- **FR-007**: `scripts/generate-province-mock.mjs` MUST accept `--province=<code>` (and `--write-config`), reuse official boundaries and official OSM POIs, and deterministically generate mock roads, POIs, ward demographics, companies, and search index strictly inside real ward polygons.
- **FR-008**: Zustand store (`src/store/useMapStore.ts`) MUST expose atomic selectors for 6-layer visibility, `populationRenderMode`, `populationMetricMode`, `selectedEntity`, `filters`, `layerCounts`, `cameraCommand`, `theme`, `language`, `isSiteSelectionActive`, `siteRadiusKm`, `siteAnalysisResult`, and `isAiModalOpen`, with zero EBI/Compare/Country drill-down state.
- **FR-009**: Bilingual i18n (`vi` / `en`) MUST cover all 6 layers, POI categories, company industries, employee bands, road classes, filters, DetailDrawer, site selection, WeMap fallback notice, and AI consultant.
- **FR-010**: 3-Concentric-Ring scoring MUST incorporate ward population, company `businessDensity`, POI/logistics count, road accessibility `roadLengthKm`, and competition penalty, returning `0` when 3km reachable population `< 5,000`.
- **FR-011**: `/api/analyze` MUST accept and ground Gemini prompts in all 6 active layers and fail gracefully when no API key is configured.

## Success Criteria *(mandatory)*

- **SC-001**: `pnpm run lint`, `pnpm run test` (`tsx --test "tests/unit/**/*.test.ts"`), and `pnpm run build` all pass cleanly.
- **SC-002**: Zero HTTP 401 errors and zero SSR hydration errors when running without `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN`.
- **SC-003**: 100% 1:1 parity between `wards.geojson` (40 features) and `ward_demographics.json` (40 ward records + 1 official GSO 2025 province aggregate).
- **SC-004**: 100% of generated POIs and companies lie strictly inside their assigned ward polygon.
- **SC-005**: Legacy `public/data/boundaries/`, `public/data/demographics.json`, `public/data/ecommerce.json`, and legacy `src/lib/ecommerce*.ts` files are cleanly removed.
