<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# AtlasIQ — Single-Province 6-Layer Market Research GIS Platform

This document serves as the master instruction set for all AI agents and developers operating in this repository.

## 1. Project Overview & Vision
This application is a **Digital Map GIS Platform** built on **WeMap GL JS (`wemap-gl-js`)** for deep single-province market research — currently configured for **Thành phố Huế (code `"46"`, 40 wards/communes: 21 Wards, 19 Communes)**.

### Key Capabilities:
1. **Interactive Digital Mapping (WeMap GL JS):** Single-province 6-layer WebGL canvas with `WeGeocoder`, `WeStyleSelector`, `NavigationControl`, `FullscreenControl`, and `ScaleControl`. All 6 layers toggle independently and automatically re-hydrate across basemap style switches (`style.load`).
2. **Server-Side Token Proxy & Fallback Safety:** The WeMap credential lives strictly in the server-only env var `WEMAP_ACCESS_TOKEN` (never exposed to client bundles) and is injected server-side by the hardened same-origin proxy (`/api/wemap/[...path]`), with runtime availability reported by `/api/wemap/status`. When `WEMAP_ACCESS_TOKEN` is unset, the app automatically switches to CartoDB GL styles (`Positron Light` / `Dark Matter`), `wemapgl.nominatim`, and inline SVG thumbnails — guaranteeing **zero HTTP 401/503 errors** and displaying a dismissible fallback notice.
3. **Multi-layer Data Visualization & Filtering:** Independent visibility toggles, live feature counts, 2D Choropleth / 3D Extrusion for ward population & density, clustered POI and company markers, and multi-criteria filtering across all 6 layers.
4. **3-Concentric-Ring Spatial Decision Support:** Client-side Turf.js buffer analysis (0–1 km, 1–2 km, 2–3 km) calculating area-overlap population, company density, road length & segments, logistics access, and retail competition with `< 5,000` population exclusion (`Score = 0`).
5. **AI Strategic Consultant:** Grounded strategic reports and follow-up Q&A over all 6 layers via `/api/analyze` (supports `AI_MODE=mock` for zero-token local testing and `AI_MODE=live` with Gemini + OpenRouter free-model failover).

---

## 2. System Architecture & Philosophy
- **Client-Centric & Static-First:** Zero database backend. All 7 static assets live under `public/data/` and are fetched/cached client-side via `src/lib/marketData.ts`.
- **Single-Province Config:** `src/config/province.ts` (`ACTIVE_PROVINCE`) is the single source of truth for the active province (`code`, `name`, `center`, `bbox`, `areaKm2`, `wardCount`, `defaultZoom`).
- **Framework & Runtime:** Next.js 16 (App Router, Turbopack) + React 19 + TypeScript + `wemap-gl-js@0.0.4`.
- **Package Manager:** `pnpm` (v12+).
- **Deployment Target:** Vercel Serverless.

---

## 3. Six Core Data Layers (`public/data/`)
All data structures conform to `src/types/market.ts` and `src/types/boundaries.ts`:

| File | Layer / Purpose | Provenance |
| :--- | :--- | :--- |
| `public/data/province.geojson` | Layer 1: Outer province boundary (`code: "46"`) | `official` |
| `public/data/wards.geojson` | Layer 2: 40 wards/communes (21 Wards, 19 Communes, simplified) | `official` |
| `public/data/roads.geojson` | Layer 3: 9,600 OSM road segments (`arterial`: 1,226, `street`: 2,407, `alley`: 5,967; 6,309.28 km across 40/40 wards) | `official` |
| `public/data/pois.geojson` | Layer 4: 2,139 POIs across 6 categories (`fnb`: 760, `tourism_service`: 421, `education`: 275, `logistics`: 271, `retail`: 247, `healthcare`: 165; 40/40 wards; OSM + web/WeMap-enriched) | `official` |
| `public/data/ward_demographics.json` | Layer 5: 1 province aggregate + 40 ward records (NQ 1675/NQ-UBTVQH15 2025, pop `1,432,986`, area `4,947.14 km²` + GSO 2025 province gender/urbanization/income) | `official` |
| `public/data/companies.geojson` | Layer 6: 500 official real Huế companies across 7 industries (unique `taxCode`, nullable `employeeBand`/`revenueBand`/`foundedYear`, enriched registry metadata) | `official` |
| `public/data/search_index.json` | Local Fuse.js index covering `province`, `ward`, `company`, `poi`, `road` (deduplicated named roads, excluding generic unnamed segments) | Derived |

### Official Real-Data ETL Scripts & Mock Generator Fallback
- **Thành phố Huế (`code: "46"`) runs 6/6 official real data layers** (0 mock records):
  - `scripts/build-layer3-roads.py` — Extracts, chains, simplifies, and classifies OSM road segments from Vietnam PBF into `roads.geojson` (archived at `web/data/layer3/roads_hue_official.geojson`).
  - `scripts/build-layer4-pois.py` — Extracts OSM POIs (nodes + way/area centroids), merges verified web-enriched logistics/retail/pharmacy records with cached 5-tier geocoding, deduplicates spatially, and validates strict PiP into `pois.geojson` (archived at `web/data/layer4/pois_hue_official.geojson`).
  - `scripts/collect-sparse-ward-pois.py` — Collects and filters real official POIs from WeMap Geocoder APIs for sparse wards/communes into the Layer 4 enrichment archive (reads `WEMAP_ACCESS_TOKEN` or `--offline`).
  - `scripts/build-layer5-demographics.mjs` — Reconciles official NQ 1675/NQ-UBTVQH15 (2025) ward population/area with GSO 2025 province gender, urbanization, and income tables into `ward_demographics.json` (unpublished sub-metrics kept `null`; archived at `web/data/layer5/ward_demographics_hue_official.json`).
  - `scripts/build-layer6-companies.mjs` — Builds, geocodes, deduplicates, and validates the official Huế companies registry dataset into `companies.geojson` and rebuilds `search_index.json` (reads `WEMAP_ACCESS_TOKEN` or `--offline`).
- Generate or switch active province datasets / rebuild `search_index.json` deterministically (100% idempotent, validates Point-in-Polygon containment):
  ```bash
  # Re-run for Thành phố Huế (46) — preserves official layers 3, 4, 5, 6 and rebuilds search_index.json
  node scripts/generate-province-mock.mjs --province=46

  # Switch to another province and update src/config/province.ts
  node scripts/generate-province-mock.mjs --province=<code> --write-config
  ```
- **Real-data drop-in:** Replace any of the 7 files in `public/data/` with real data conforming to `src/types/market.ts` (preserving matching `code` / `wardCode` foreign keys) and mark records with `dataSource: "official"` — no code changes required.
- **Official Layer 3–6 preservation:** When `/home/hplab/nocow/proj_clones/web/data/layer{3,4,5,6}/*_<code>_official.*` (or `*_hue_official.*` for `"46"`) exists, `scripts/generate-province-mock.mjs` loads, validates, and byte-preserves those official archives instead of overwriting them with mock data.

---

## 4. Specialized Technical Rulebooks
Detailed technical specifications live under `.agents/rules/`:

| Rulebook | Scope & Key Constraints |
| :--- | :--- |
| [gis-maplibre.md](file:///.agents/rules/gis-maplibre.md) | WeMap GL JS (`wemap-gl-js`), SSR avoidance (`dynamic({ ssr: false })`), coordinate standards `[lng, lat]`, `style.load` re-hydration, `CANONICAL_LAYER_ORDER`, Turf.js spatial ops. |
| [data-contracts.md](file:///.agents/rules/data-contracts.md) | Strict TypeScript schemas from `src/types/market.ts`, foreign key integrity (`code`/`wardCode`), GeoJSON hygiene, static fetch caching. |
| [state-zustand.md](file:///.agents/rules/state-zustand.md) | Centralized state in `src/store/useMapStore.ts` and `src/store/useSiteScoringStore.ts`, atomic selectors only, no GeoJSON stored in Zustand. |
| [ui-ux.md](file:///.agents/rules/ui-ux.md) | Tailwind CSS v4 (`@theme inline`), shadcn/ui primitives, Recharts responsive integration, dark/light theme, fixed `100vh` canvas layout. |

---

## 5. Development Conventions & Guidelines

### Next.js 16 & React 19 Safety
1. **SSR Isolation for Browser APIs:** Always isolate `BaseMap` using `dynamic(() => import('@/components/map/BaseMap'), { ssr: false })`.
2. **Async Route Handlers & Params:** Await `params` and `searchParams` where applicable.
3. **Client Component Declarations:** Mark interactive components with `'use client';` at the top line.
4. **WeMap Camera & Style Rules:**
   - Omit `pitch` / `bearing` keys when `undefined` in `fitBounds` / `flyTo` (passing `undefined` causes `NaN` matrix inversion errors in `wemap-gl-js`).
   - Keep `['zoom']` expressions (`interpolate`/`step`) at the top level of paint properties.
   - Pass `{ diff: false }` when calling `map.setStyle(...)` so `style.load` reliably re-hydrates all custom layers.
   - Use `useWeMapStyleEffect` from `src/components/map/WeMapContext.tsx` so layers re-mount cleanly on every style switch.

### State & Performance Rules
1. **Never destructure the entire Zustand store.** Always use atomic selectors:
   ```tsx
   const selectedEntity = useMapStore((s) => s.selectedEntity);
   ```
2. **Never store large GeoJSON payloads inside Zustand.** Cache datasets in `src/lib/marketData.ts`.

---

## 6. Directory Layout
```text
uet-tmdt/
├── .agents/rules/                  # Modular technical rulebooks
├── public/data/                    # 7 static single-province 6-layer datasets
│   ├── province.geojson
│   ├── wards.geojson
│   ├── roads.geojson
│   ├── pois.geojson
│   ├── ward_demographics.json
│   ├── companies.geojson
│   └── search_index.json
├── scripts/
│   ├── build-layer3-roads.py       # Official Layer 3 OSM road network ETL
│   ├── build-layer4-pois.py        # Official Layer 4 OSM + web-enriched POI ETL
│   ├── collect-sparse-ward-pois.py # WeMap Geocoder POI enrichment for sparse wards
│   ├── build-layer5-demographics.mjs # Official Layer 5 NQ 1675 + GSO 2025 ETL
│   ├── build-layer6-companies.mjs  # Official Layer 6 companies registry ETL
│   └── generate-province-mock.mjs  # Reusable generator (preserves official L3–L6) & search_index builder
├── specs/007-wemap-market-research/ # SDD spec, plan, data-model, contracts, tasks
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── analyze/route.ts    # AI Strategic Consultant endpoint (mock / live)
│   │   │   └── wemap/
│   │   │       ├── status/route.ts # Runtime WeMap proxy availability endpoint
│   │   │       └── [...path]/route.ts # Hardened same-origin WeMap token proxy
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   │   ├── analytics/              # DetailDrawer, DemographicCharts, EntityDetailCards
│   │   ├── decision/               # SiteSelectionTool, AiConsultantDialog & subcomponents
│   │   ├── filters/                # MarketResearchFilterPanel
│   │   ├── layers/                 # 6 layer controllers + SiteBufferLayer
│   │   ├── layout/                 # Navbar
│   │   ├── map/                    # BaseMap, WeMapContext, LayerControl, MapLegend
│   │   ├── search/                 # Fuse.js local SearchBar
│   │   └── ui/                     # shadcn/ui primitives
│   ├── config/
│   │   └── province.ts             # ACTIVE_PROVINCE single source of truth
│   ├── lib/
│   │   ├── ai/                     # Schema, context, prompts, fallback, mock, rateLimit
│   │   ├── i18n/                   # VI/EN translations & category metadata
│   │   ├── wemap/
│   │   │   ├── config.ts           # Runtime status detection, styles, geocoder provider
│   │   │   └── server/             # Server-only token config & proxy security helpers
│   │   ├── boundaries.ts           # Fuse.js search & ward lookup helpers
│   │   ├── camera.ts               # Drawer-aware WeMap camera helpers
│   │   ├── marketData.ts           # Cached loaders, filters & summary aggregators
│   │   ├── siteDataCache.ts        # Site scoring dataset loader wrapper
│   │   ├── siteEvaluation.ts       # Coordinate evaluation orchestrator
│   │   └── spatial.ts              # Turf.js 3-concentric-ring scoring engine
│   ├── store/
│   │   ├── useMapStore.ts          # Central map/UI/filter/entity Zustand store
│   │   └── useSiteScoringStore.ts  # Detailed site scoring & weight presets store
│   └── types/
│       ├── ai-consultant.ts
│       ├── boundaries.ts
│       ├── market.ts               # Authoritative 6-layer RFC 7946 schemas
│       └── site-selection.ts
└── tests/
    ├── unit/                       # Node/tsx unit test suite
    └── playwright/                 # Integration, UI, and E2E Playwright specs
```

---

## 7. Verification & Workflow Commands
```bash
# Start local development server (Turbopack)
pnpm run dev

# Regenerate single-province 6-layer mock datasets (idempotent)
node scripts/generate-province-mock.mjs --province=46

# Run TypeScript check, ESLint, unit tests, and production build
pnpm exec tsc --noEmit
pnpm run lint
pnpm run test
pnpm run build

# Run Playwright integration, UI, and E2E suites (mock AI mode)
pnpm run test:pw
```
