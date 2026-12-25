<!--
Sync Impact Report
- Version: 3.0.0 -> 3.0.1 (PATCH)
- Target province update: switched active province from Thành phố Quảng Ninh (`"22"`, 54 wards) to Thành phố Huế (`"46"`, 40 wards/communes: 21 Wards, 19 Communes) with official GSO 2025 preliminary province demographic anchor (`dataSource: 'official'`).
- Previous Sync Impact (2.2.0 -> 3.0.0):
- Modified principles:
  - I. Static-First & Zero-Backend GIS Architecture (aligned with single-province 6-layer static assets under `public/data/` and enhanced 3-Concentric-Ring scoring using wards, companies, POIs, and roads)
  - II. SSR Safety & WebGL Isolation (migrated from MapLibre GL/`react-map-gl` to WeMap GL JS SDK `wemap-gl-js`, added `style.load` re-hydration and graceful tokenless fallback with zero HTTP 401 errors)
  - III. Strict Schema Contracts & Single Source of Truth (replaced 4-layer 35-record national model with single-province 6-layer Market Research model + `search_index.json`, configured via `src/config/province.ts`, with explicit `dataSource: 'official' | 'mock'` tagging on every feature/record)
  - IV. Atomic State Management & 60fps Performance (updated store contract references for 6-layer visibility, `SelectedEntity` discriminated union, and zero EBI/Compare/Country drill-down state)
  - V. Grounded AI Decision Advisory (AI consultant grounded in all 6 Market Research layers—province/ward boundaries, roads, POIs, ward population, companies—and the updated 3-Concentric-Ring site score)
  - VI. Single-Province 6-Layer Model, Sovereignty & Data Integrity (replaced 3-tier national drill-down model with reusable single-province architecture focused on wards/communes/special zones, preserving territorial sovereignty, explicit `dataSource: 'official' | 'mock'` tagging, and `null` safety)
- Updated sections:
  - Technology Stack & Architectural Constraints (WeMap GL JS SDK, `WeStyleSelector`, `WeGeocoder`, fallback basemap, updated 3-Concentric-Ring Scoring Standard including `businessDensity` and `roadLengthKm`)
  - Development Workflow & Quality Gates (`tsx --test "tests/unit/**/*.test.ts"`, 6-layer parity checks, polygon containment checks, tokenless fallback checks)
- Follow-up TODOs: None
-->

# AtlasIQ Constitution

## Core Principles

### I. Static-First & Zero-Backend GIS Architecture
All geospatial boundaries, road networks, POIs, ward demographics, company records, and search indices MUST be distributed as pre-computed static assets under `public/data/` for the active province defined in `src/config/province.ts`. The system MUST NOT rely on a dedicated VPS, external database server (e.g., PostgreSQL/PostGIS), or persistent stateful backends. All spatial computations—including 3-Concentric-Ring buffer generation (`0–1km`, `1–2km`, `2–3km`), `turf.distance` ring assignment (preventing double-counting), road accessibility length clipping (`roadLengthKm`), business density calculation (`businessDensity`), and weighted site scoring—MUST execute client-side via `@turf/turf`.

*Rationale: Eliminates infrastructure operational complexity, network latency, CORS hurdles, and runtime hosting costs while enabling rapid Vercel serverless deployments and deterministic client-side scoring.*

### II. SSR Safety, WebGL Isolation & WeMap Graceful Fallback
WeMap GL JS (`wemap-gl-js`) and any browser-only APIs (`window`, `document`, WebGL canvas contexts) MUST NEVER execute during Server-Side Rendering (SSR). Map container components MUST be wrapped with Next.js dynamic imports disabling SSR (`dynamic(() => import(...), { ssr: false })`) and marked with `'use client';`. Coordinates across all layers, utilities, and states MUST strictly adhere to the GIS standard `[longitude, latitude]`.

When `WeStyleSelector` or theme changes invoke `map.setStyle(...)`, all custom 6-layer sources, layers, event bindings, and interactive site-selection overlays MUST cleanly re-hydrate on the `style.load` event without duplicate layer errors or visual dropouts.

When `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` is absent or empty, the map engine MUST gracefully fall back to a public tokenless vector basemap style (e.g., CartoDB Positron / Dark Matter GL style), bypass `weGeoCoderProvider` HTTP calls to authenticated WeMap endpoints, and surface an unobtrusive fallback notice so the app runs cleanly with **zero HTTP 401 console/network errors**.

*Rationale: Next.js 16 App Router renders components on the server by default where WebGL fails; WeMap style switches wipe runtime sources/layers; and authenticated WeMap tiles/APIs return HTTP 401 without a token, breaking local dev and CI preview environments.*

### III. Strict Schema Contracts, Reusable Single-Province Config & `dataSource` Tagging
All 6 data layers and the local search index MUST strictly adhere to TypeScript interfaces declared in `src/types/market.ts` and `src/types/boundaries.ts`:
1. `province.geojson` — Active province outer boundary (1 official Polygon/MultiPolygon feature)
2. `wards.geojson` — Official ward/commune/special-zone boundaries within the active province
3. `roads.geojson` — LineString road segments classified as `arterial | street | alley`
4. `pois.geojson` — Point POIs across `retail | logistics | fnb | education | healthcare | tourism_service`
5. `ward_demographics.json` — Province aggregate + 1:1 ward demographic records keyed by official GSO `code`
6. `companies.geojson` — Point business/company records classified by industry and employee band
7. `search_index.json` — Geometry-free local Fuse.js index covering province, wards, roads, POIs, and companies

The active target province MUST be defined in a single configuration module (`src/config/province.ts` exporting `ACTIVE_PROVINCE`), currently set to **Thành phố Huế** (`code: "46"`, 40 wards/communes: 21 Wards, 19 Communes). Datasets MUST be regenerable for any Vietnamese province via `scripts/generate-province-mock.mjs --province=<code>`.

Every GeoJSON feature and tabular demographic record MUST carry an explicit `dataSource: 'official' | 'mock'` field so mock layers can be swapped 1:1 with authoritative production datasets without code changes. Missing statistical fields MUST remain `null` rather than being coerced to `0`.

*Rationale: Decouples the GIS engine from a single hardcoded region, guarantees 1:1 schema parity across real and mock layers, and keeps future real-data ingestion drop-in safe.*

### IV. Atomic State Management & 60fps Performance
Application state MUST be centralized in Zustand (`src/store/useMapStore.ts`) and accessed strictly through atomic, granular selectors (e.g., `useMapStore((state) => state.selectedEntity)`). Components MUST NOT destructure the entire store. Large GeoJSON feature collections MUST NEVER be stored in Zustand state; only identifiers, `SelectedEntity` discriminated unions, `LayerVisibilityState` flags, `MarketResearchFilters`, `LayerCounts`, camera commands, and lightweight summary metrics belong in store memory.

*Rationale: Unnecessary component re-renders degrade WebGL rendering frames below the target 60fps during pan, zoom, 3D extrusion, and interactive filtering.*

### V. Grounded AI Decision Advisory
AI decision support and market consulting MUST execute via Next.js Route Handlers (`src/app/api/analyze/route.ts`) utilizing the Vercel AI SDK and Google Gemini API. Prompts MUST be deterministically grounded in quantitative metrics drawn from all 6 active layers (province/ward boundary metadata, road accessibility `roadLengthKm`, categorized POI mix, ward population & income, company ecosystem & `businessDensity`) plus the 3-Concentric-Ring site score. The AI endpoint MUST fail gracefully with structured fallback responses if the upstream API key or network is unavailable.

*Rationale: Anchors strategic site-selection and market-entry recommendations in verifiable multi-layer geospatial evidence rather than generic hallucinations.*

### VI. Single-Province Focus, Sovereignty & Data Integrity
Boundary geometries MUST faithfully follow Vietnam's official **01/07/2025 administrative reform** naming and GSO codes (`"46"` for Thành phố Huế and its 40 5-digit ward/commune codes, omitting the abolished District tier) and preserve Vietnamese territorial sovereignty (including coastal, lagoon, and mountainous communes). All generated Point features (POIs, companies) MUST lie strictly within their assigned real ward polygon (`turf.booleanPointInPolygon`), with deterministic seeding for reproducibility. Where a dataset is mock-generated for prototyping, `dataSource: 'mock'` MUST be preserved in the data contract and surfaced clearly where relevant (e.g., dataset badge / info tooltip) without fabricating claims of official authority.

*Rationale: Keeps market research accurate to post-reform administrative geography, guarantees spatial containment integrity for scoring/filtering, and maintains honest separation between official and mock data.*

## Technology Stack & Architectural Constraints

1. **Framework & Language:** Next.js 16 (App Router, Turbopack), React 19, TypeScript with strict type-checking enabled. Route handlers and dynamic params MUST handle asynchronous resolution.
2. **Interactive Mapping:** WeMap GL JS SDK (`wemap-gl-js`) wrapped via a custom SSR-safe React controller (no `react-map-gl` or `maplibre-gl` runtime dependency), with built-in controls (`NavigationControl`, `FullscreenControl`, `ScaleControl`, `WeStyleSelector`, `WeGeocoder`).
   - With `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN`: WeMap vector styles (`wemap://osm-bright/style.json`, dark/satellite variants if available) and `weGeoCoderProvider({ version: 2, apiKey })`.
   - Without token: Public CartoDB Positron / Dark Matter GL vector fallback styles and local `search_index.json` (plus optional `nominatim` fallback), producing zero HTTP 401 errors.
3. **Styling & Design System:** Tailwind CSS v4 (`@theme inline`), shadcn/ui accessible component primitives, Lucide React icons, and Recharts for statistical visualizers (ward age distribution, gender ratio, POI category mix, company industry & employee band breakdowns).
4. **Spatial & Search Tooling:** `@turf/turf` for client-side 3-Concentric-Ring (`0–1km`, `1–2km`, `2–3km`) spatial scoring, road clipping, and containment checks; `fuse.js` over geometry-free `search_index.json` for Vietnamese accented/unaccented instant search across all 5 entity types (`province | ward | road | poi | company`); Vercel AI SDK for Gemini integration.
5. **3-Concentric-Ring Scoring Standard (6-Layer Market Research):**
   - **Exclusion Threshold:** Total reachable population within `3km < 5,000` (computed from ward population density/intersection) MUST return `Score = 0`.
   - **Distance Decay Weights:** Ring 1 (`0–1km`): Population `1.0`, Logistics/POI `1.0`, Business `1.0`, Competition `1.0`; Ring 2 (`1–2km`): Population `0.7`, Logistics/POI `0.6`, Business `0.7`, Competition `0.5`; Ring 3 (`2–3km`): Population `0.4`, Logistics/POI `0.3`, Business `0.4`, Competition `0.2`.
   - **Indicators (Min-Max normalized to `[0, 100]`):**
     - `P_norm`: Weighted reachable population from overlapping wards (`ward_demographics.json`)
     - `B_norm`: Business ecosystem density (`businessDensity`, weighted company count & size from `companies.geojson`)
     - `L_norm`: Logistics & complementary POI infrastructure (`pois.geojson`)
     - `R_norm`: Road accessibility (`roadLengthKm`, weighted by road class `arterial > street > alley` from `roads.geojson`)
     - `C_norm`: Direct competition density (competing POIs/companies in selected focus category)
   - **Composite Score:** `Score = clamp(0, 100, wPop*P_norm + wBiz*B_norm + wLog*L_norm + wRoad*R_norm - wComp*C_norm)` with interactive UI sliders/presets (default weights: `wPop=0.30, wBiz=0.25, wLog=0.20, wRoad=0.20, wComp=0.15`).
6. **Layout Standard:** Fixed `100vh` full-bleed viewport layout with floating controls (Navbar, SearchBar, LayerControl, FilterPanel, MapLegend, SiteSelectionTool), responsive right-side `DetailDrawer`, and accessible light/dark color ramps across 2D Choropleth, 3D Extrusion, road hierarchy styling, POI clustering, and company markers.

## Development Workflow & Quality Gates

1. **Reusable Single-Province Pipeline:** Data generation lives in `scripts/generate-province-mock.mjs --province=<code>` targeting `ACTIVE_PROVINCE` in `src/config/province.ts`. Swapping to another province requires only changing the config and re-running the generator (or replacing files with real `dataSource: 'official'` assets matching the contract).
2. **Quality Gates (Pre-Merge & CI):**
   - `pnpm run lint`: Zero ESLint errors or unescaped entities.
   - `pnpm run test`: `tsx --test "tests/unit/**/*.test.ts"` passes all unit tests for loaders, filters, scoring, camera helpers, and data contracts.
   - `pnpm run build`: Strict TypeScript type-check and successful Next.js production build.
   - **6-Layer Data Contract Validation:** `province.geojson` (1 feature), `wards.geojson` (40 features for Thành phố Huế), `ward_demographics.json` (1 official GSO 2025 province aggregate + 40 ward records matching 1:1), 100% of POIs & companies inside their assigned simplified ward polygon, valid GeoJSON geometries, explicit `dataSource: 'official' | 'mock'` on every record/feature, and local `search_index.json` parity.
3. **Runtime Verification:** Verify both tokenless fallback mode (zero HTTP 401 errors) and WeMap `style.load` re-hydration, all 6 layer toggles, `DetailDrawer` inspection for all 5 entity types (`province | ward | company | poi | road`), multi-criteria filters, 3-Concentric-Ring scoring, and AI Consultant modal.

## Governance

1. **Authority:** This Constitution forms the highest engineering and architectural law of AtlasIQ. It supersedes informal agreements, spontaneous implementations, and unvetted conventions.
2. **Amendment Procedure:** Amendments require explicit review and approval by the Tech Lead. Proposed modifications MUST specify the problem, architectural impact, and migration plan.
3. **Versioning Policy:** The Constitution follows Semantic Versioning (SemVer):
   - **MAJOR:** Incompatible governance alterations, elimination/replacement of core architectural constraints (e.g., map SDK replacement, administrative/layer model restructuring).
   - **MINOR:** Addition of new principles, structural sections, or significant governance expansions.
   - **PATCH:** Formatting, clarifications, typo fixes, or non-semantic wording enhancements.
4. **Compliance Review:** All pull requests and code modifications MUST be audited against the core principles outlined herein. Violations of SSR safety, `style.load` re-hydration, tokenless zero-401 fallback, atomic state selectors, `dataSource` tagging, or data contracts MUST block merge approval.

**Version**: 3.0.1 | **Ratified**: 2026-11-24 | **Last Amended**: 2026-12-26
