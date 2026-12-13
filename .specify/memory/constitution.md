<!--
Sync Impact Report
- Version: 2.0.1 -> 2.1.0
- Modified principles:
  - III. Strict Schema Contracts & Single Source of Truth (formalized official 2-digit GSO province codes "01".."96" and 5-digit ward codes alongside mapping_63_to_34.json; replaced mapshaper with Node/@turf/turf geo-simplification and per-province lazy ward GeoJSON partitioning < 2 MB/file; added field-level estimatedFields transparency)
  - VI. 3-Tier Administrative Model, Sovereignty & Data Transparency (formalized post-01/07/2025 34-province + 3,321-ward GSO codes including Đặc khu Hoàng Sa "20333" and Đặc khu Trường Sa "22736"; codified Strict No-Fabrication Ward UI Policy omitting unavailable ward KPIs/charts; codified field-level estimatedFields provenance for population-weighted 63->34 fields)
- Added sections: None
- Updated sections:
  - Technology Stack & Architectural Constraints (added geometry-free search_index.json and lazy per-province ward loading)
  - Development Workflow & Quality Gates (updated to 35-record statistical parity + 3,356-unit boundary/search parity and 3-tier Country -> 34 Provinces -> 3,321 Wards drill-down)
- Removed sections: None
- Follow-up TODOs: None
-->

# AtlasIQ Constitution

## Core Principles

### I. Static-First & Zero-Backend GIS Architecture
All geospatial boundaries, demographics, economic indicators, and retail/logistics POIs MUST be distributed as pre-computed, optimized static assets under `public/data/`. The system MUST NOT rely on a dedicated VPS, external database server (e.g., PostgreSQL/PostGIS), or persistent stateful backends. All spatial computations—including 3-Concentric-Ring buffer generation (`0–1km`, `1–2km`, `2–3km`), `turf.distance` ring assignment (preventing double-counting), and weighted site scoring—MUST execute client-side via `@turf/turf`.

*Rationale: Eliminates infrastructure operational complexity, network latency, CORS hurdles, and runtime hosting costs while enabling rapid Vercel serverless deployments and deterministic client-side scoring.*

### II. SSR Safety & WebGL Isolation
MapLibre GL and any browser-only APIs (such as `window`, `document`, and WebGL canvas contexts) MUST NEVER execute during Server-Side Rendering (SSR). Map container components MUST be wrapped with Next.js dynamic imports disabling SSR (`dynamic(() => import(...), { ssr: false })`). Coordinates across all layers, utilities, and states MUST strictly adhere to the GIS standard `[longitude, latitude]`.

*Rationale: Next.js 16 App Router renders components on the server by default. Attempting to evaluate MapLibre GL on Node.js runtimes causes fatal hydration and runtime crashes.*

### III. Strict Schema Contracts & Single Source of Truth
All administrative boundaries, demographics, e-commerce indices, and POI records MUST strictly adhere to TypeScript interfaces declared in `src/types/market.ts`. Relational linking between geometry files, tabular metrics, and POIs MUST occur solely through the official **01/07/2025 GSO / Decree 388/NQ-UBTVQH16 administrative code (`code`)** (`"VN"` for country, 2-digit GSO `"01"`..`"96"` for the 34 provinces, 5-digit GSO `"00004"`..`"32248"` for the 3,321 wards/communes/special zones), supported by `mapping_63_to_34.json` (`VN-*` -> new 2-digit `"01"`..`"96"`) for historical 63-province datasets and search aliases. GeoJSON polygons MUST be pre-simplified via Node.js + `@turf/turf` and partitioned into lightweight static assets—including lazy-loaded per-province ward files (`public/data/boundaries/wards/{provinceCode}.geojson`, each `< 2 MB`)—to keep initial bundle sizes fast. Missing statistical fields MUST be typed and stored as `null` rather than coerced to `0`, and any field derived via population-weighted `63 -> 34` aggregation MUST be explicitly tagged in `estimatedFields`.

*Rationale: Decoupling geometric boundaries from statistical attributes via official GSO codes ensures modular parallel development across the 4 core data layers, prevents massive monolithic ward GeoJSON downloads, preserves historical continuity across the 01/07/2025 administrative reform, and prevents misleading zero-imputation or hidden interpolations.*

### IV. Atomic State Management & 60fps Performance
Application state MUST be centralized in Zustand (`src/store/useMapStore.ts`) and accessed strictly through atomic, granular selectors (e.g., `useMapStore(state => state.selectedRegion)`). Components MUST NOT destructure the entire store. Large GeoJSON feature collections MUST NEVER be stored in the Zustand store state; only identifiers, filter criteria, scoring weights, and lightweight metrics belong in store memory.

*Rationale: Unnecessary component re-renders degrade WebGL rendering frames below the target 60fps, degrading user experience during interactive zoom, pan, and 3D extrusion operations.*

### V. Grounded AI Decision Advisory
AI decision support and market consulting MUST be executed via Next.js Route Handlers (`src/app/api/analyze/route.ts`) utilizing the Vercel AI SDK and Google Gemini 4 Hydrogen API. Prompts MUST be deterministically grounded in quantitative data from the active region's 4 data layers (demographics, EBI, POI density) and the 3-Concentric-Ring site score, framed around the *Needs–Wants–Demand–Behavior* model for AtlasIQ's 3 target user groups (O2O Brands/Sellers, SME Retail Chains, Last-Mile Logistics Operators). The AI MUST fail gracefully with structured fallback messages if the upstream API is unavailable.

*Rationale: Ensures strategic recommendations remain credible, verifiable, and directly anchored in geospatial evidence rather than speculative hallucinations.*

### VI. 3-Tier Administrative Model, Sovereignty & Data Transparency
All geographic hierarchies MUST conform to Vietnam's **01/07/2025 3-tier administrative structure**: `Country ("VN") -> 34 Provinces/Cities (2-digit GSO "01".."96") -> 3,321 Wards/Communes/Special Zones (5-digit GSO)` (`AdminLevel = 'country' | 'province' | 'ward'`, omitting the District tier completely and enabling direct Province-to-Ward drill-down). Country, province, and ward GeoJSON boundaries MUST accurately depict full Vietnamese territorial sovereignty, explicitly including Đặc khu Hoàng Sa (`"20333"` under Đà Nẵng `"48"`), Đặc khu Trường Sa (`"22736"` under Khánh Hòa `"56"`), and all coastal/offshore islands. Statistical datasets (`demographics.json`, `ecommerce.json`) MUST contain strictly the 35 national/provincial records (`VN` + 34 provinces) with zero fabricated ward statistics; under the **Strict No-Fabrication Ward UI Policy**, inspecting a ward in `DetailDrawer` MUST omit unavailable KPI cards and demographic/e-commerce charts, presenting only authentic ward metadata (`name`, `code`, `unitType`, `areaKm2`, real local POIs) and a 1-click jump to its parent province. Provincial indicators MUST clearly distinguish official published figures (GSO 2025, VECOM EBI 2026) from `63 -> 34` population-weighted estimates via `estimatedFields`, preserve `null` ("Chưa có dữ liệu") for any missing fields, and treat Layer 2 and Layer 3 metrics as demand proxies rather than equating raw population with online purchasing demand.

*Rationale: Aligns the platform 100% with Vietnam's post-01/07/2025 3-tier administrative reality, enforces national cartographic accuracy, eliminates clutter and misleading fabricated/interpolated ward metrics, and upholds analytical rigor across official vs. estimated provincial indicators.*

## Technology Stack & Architectural Constraints

1. **Framework & Language:** Next.js 16 (App Router, Turbopack), React 19, TypeScript with strict type-checking enabled. Route handlers and dynamic params MUST handle asynchronous resolution.
2. **Interactive Mapping:** MapLibre GL v6 with `react-map-gl`, utilizing free vector basemap styles (CartoDB Positron Vector Style).
3. **Styling & Design System:** Tailwind CSS v4 (`@theme inline`), shadcn/ui accessible component primitives, Lucide React icons, and Recharts for statistical visualizers (4 age groups, gender ratio, urbanization, top categories).
4. **Spatial & Decision Tooling:** `@turf/turf` for Node.js boundary simplification (`< 2 MB/file`) and client-side 3-Concentric-Ring (`0–1km`, `1–2km`, `2–3km`) spatial scoring, `fuse.js` over geometry-free `search_index.json` (3,356 units) for Vietnamese fuzzy search (supporting accented/unaccented queries and old/new 63-to-34 province names) paired with lazy per-province ward GeoJSON loading (`wards/{provinceCode}.geojson`), and Vercel AI SDK for Gemini 4 Hydrogen integration.
5. **3-Concentric-Ring Scoring Standard:**
   - **Exclusion Threshold:** Total reachable population within `3km < 5,000` MUST return `Score = 0`.
   - **Distance Decay Weights:** Ring 1 (`0–1km`): Population `1.0`, Logistics `1.0`, Competition `1.0`; Ring 2 (`1–2km`): Population `0.7`, Logistics `0.6`, Competition `0.5`; Ring 3 (`2–3km`): Population `0.4`, Logistics `0.3`, Competition `0.2`.
   - **Normalization & Composite Score:** Each indicator MUST use Min-Max normalization clamped to `[0, 100]` against fixed national bounds `(X_min, X_max)`. Final `Score = clamp(0, 100, w1*D_norm + w2*E_norm + w3*L_norm - w4*C_norm)` with default weights `w1=0.35, w2=0.35, w3=0.30, w4=0.20` and interactive UI sliders/presets.
6. **Layout Standard:** Fixed `100vh` full-bleed viewport layout with floating controls, responsive drawers, Compare Mode, and accessible color ramps (Choropleth 2D, 3D Extrusion, and POI Clustering).

## Development Workflow & Quality Gates

1. **Vertical Slice Development:** Team members maintain modular ownership across the four data layers (`boundaries/`, `demographics.json`, `ecommerce.json`, `pois.geojson`) and their corresponding UI components to minimize merge conflicts.
2. **Quality Gates (Pre-Merge & CI):**
   - `pnpm run lint`: Zero ESLint errors or unescaped entities.
   - `pnpm run build`: Strict TypeScript type-check and successful Next.js production build without warnings.
   - Data Contract & Null-Safety Validation: All JSON and GeoJSON fixtures MUST validate against `src/types/market.ts`, enforce 35-record (`VN` + 34 provinces) statistical parity, 3,356-unit (`1 + 34 + 3,321`) boundary/search-index parity, `63 -> 34` mapping integrity, `< 2 MB/file` GeoJSON size bounds, field-level `estimatedFields` tagging, and `null` preservation before committing.
3. **Interactive Scenario Testing:** All user flows—including 3-tier administrative drill-down (`Country -> 34 Provinces -> 3,321 Wards/Communes/Special Zones`), old/new province & ward search (`fuse.js`), Strict No-Fabrication Ward `DetailDrawer` inspection, 3-Concentric-Ring (`0–3km`) scoring with `< 5,000` exclusion and weight sliders, Compare Mode, and AI analysis triggers—MUST be manually verified on desktop and mobile viewports before release.

## Governance

1. **Authority:** This Constitution forms the highest engineering and architectural law of AtlasIQ. It supersedes informal agreements, spontaneous implementations, and unvetted conventions.
2. **Amendment Procedure:** Amendments require explicit review and approval by the Tech Lead. Proposed modifications MUST specify the problem, architectural impact, and migration plan.
3. **Versioning Policy:** The Constitution follows Semantic Versioning (SemVer):
   - **MAJOR:** Incompatible governance alterations, elimination of core architectural constraints (e.g., adding an external database backend, changing administrative tier structure).
   - **MINOR:** Addition of new principles, structural sections, or significant governance expansions.
   - **PATCH:** Formatting, clarifications, typo fixes, or non-semantic wording enhancements.
4. **Compliance Review:** All pull requests and code modifications MUST be audited against the core principles outlined herein. Violations of SSR safety, atomic state selectors, null-safety, territorial sovereignty, or data contracts MUST block merge approval.

**Version**: 2.1.0 | **Ratified**: 2026-11-24 | **Last Amended**: 2026-12-13
