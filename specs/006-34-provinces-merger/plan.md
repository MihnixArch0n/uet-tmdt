# Implementation Plan: Vietnam Post-01/07/2025 34-Province & 3,321-Ward 3-Tier Migration

**Branch**: `feat/006-34-provinces-merger` | **Date**: 2026-12-13 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/006-34-provinces-merger/spec.md`

## Summary

Migrate AtlasIQ from the legacy 63-province 4-tier hierarchy (`country -> province -> district -> ward`, `VN-*` codes, 113 partial statistical rows) to Vietnam's official post-01/07/2025 **3-tier administrative hierarchy** (`country -> 34 provinces -> 3,321 wards/communes/special zones`) using official GSO / Decree `388/NQ-UBTVQH16` codes (`"VN"`, `"01"`–`"96"`, 5-digit ward codes). Replace monolithic boundary files with simplified `country.geojson`, `provinces.geojson`, 34 lazy-loaded per-province ward files (`wards/{provinceCode}.geojson`, each `< 2 MB`), geometry-free `search_index.json` (`3,356` units), and `mapping_63_to_34.json` (`63` legacy entries). Rebuild Layer 2 (`demographics.json`) and Layer 3 (`ecommerce.json`) to strictly 35 records (`VN` + 34 provinces) grounded in official GSO 2025 spreadsheets and VECOM EBI 2026 PDF rankings/sub-indices (retaining `estimatedFields` as internal dataset metadata), re-extract Layer 4 (`pois.geojson`) with 2-digit GSO `regionCode`s, enforce the **Strict No-Fabrication Ward UI Policy** in `DetailDrawer`, and update all store slices, map layers, site selection, AI consultant grounding, and unit + Playwright suites.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Next.js 16.4.6 (App Router, Turbopack), React 19.3.0, Node.js, Python 3 (`pyosmium` for OSM PBF extraction)  
**Primary Dependencies**: `@turf/turf` (`^7.4.0`), `fuse.js` (`^7.5.0`), `maplibre-gl` (`^6.19.0`), `react-map-gl` (`^8.1.3`), `zustand` (`^5.1.0`), `recharts` (`^3.11.0`), `lucide-react` (`^1.77.0`), `zod` (`^4.6.7`), `ai` (`^7.0.184`)  
**Data Build Tooling**:
- `scripts/build-boundaries.mjs` (Node + `@turf/turf` reading read-only `/home/hplab/nocow/proj_clones/web/data/layer1/vietnamese-provinces-database` `v5.2.0`)
- `scripts/build-market-data.py` (Python stdlib reading read-only `/home/hplab/nocow/proj_clones/web/data/gso/{1..4}/*.xlsx` + `Báo cáo EBI 2026 v2.8 Final.pdf` pp. 55–59 + `git show dev:public/data/{demographics,ecommerce}.json` baseline for weighted `estimatedFields`)
- `scripts/extract-pois.py` (`pyosmium` reading read-only `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` + new `public/data/boundaries/provinces.geojson`)  
**Storage**: Static JSON/GeoJSON assets in `public/data/` (`< 2 MB/file`); module-level memory caches in `src/lib/boundaries.ts`, `src/lib/ecommerceData.ts`, `src/lib/siteDataCache.ts`, and `src/lib/ai/context.ts`  
**Testing**: `pnpm test` (`tsx --test "tests/unit/**/*.test.ts" tests/ecommerce.test.mjs`), `pnpm run lint`, `pnpm run build`, and `pnpm test:pw` (Playwright `integration`, `ui`, `e2e`)  
**Target Platform**: Web application (Vercel Serverless, client-side GIS)  
**Performance Goals**: `< 2 MB` per static GeoJSON/JSON file; zero ward GeoJSON downloads on boot; `< 100ms` fuzzy search over `3,356` units; `60fps` WebGL map interaction  
**Constraints**:
- Read-only external data under `/home/hplab/nocow/proj_clones/web/data/` (never modified or committed)
- Untracked `tmp/` directory on branch left completely untouched
- Zero fabricated ward records in `demographics.json` / `ecommerce.json`; `DetailDrawer` strictly omits unavailable ward KPIs/charts
- Never store GeoJSON collections in Zustand; use atomic selectors exclusively

## Constitution Check (`v2.2.0`)

| Principle | Gate Requirement | Status | Design Verification |
| :--- | :--- | :--- | :--- |
| **I. Static-First GIS** | Pre-computed static assets under `public/data/`; client-side Turf scoring | PASS | All layers served from `public/data/`; `spatial.ts` runs 3-ring scoring client-side using lazy ward load + province metrics. |
| **II. SSR Safety & `[lng, lat]`** | `'use client'` + `dynamic(..., { ssr: false })`, `[lng, lat]` | PASS | All map/layer components remain `'use client'` behind `dynamic(..., { ssr: false })`; all centroids & coordinates `[lng, lat]`. |
| **III. Strict Schema Contracts** | Official GSO codes, `@turf/turf` `< 2 MB` lazy ward files, internal `estimatedFields` metadata, `null` preservation | PASS | `src/types/market.ts` & `src/types/boundaries.ts` enforce `"VN"`, `"01"`..`"96"`, 5-digit ward codes, `estimatedFields`, `mapping_63_to_34.json`, and `< 2 MB/file`. |
| **IV. Atomic State & 60fps** | Atomic Zustand selectors; no GeoJSON in store | PASS | `useMapStore.ts` stores only `activeAdminLevel`, `drillParentCode`, `breadcrumbTrail`, `selectedRegion`; GeoJSONs cached in `src/lib/boundaries.ts`. |
| **V. Grounded AI Advisory** | Grounded in 4 layers + 3-ring score, graceful fallback | PASS | `src/lib/ai/*` drops `district`, aggregates `/^\d{2}$/` provinces, enforces null-safety & ward parent-province rules without `63->34` provenance disclaimers. |
| **VI. 3-Tier, Sovereignty & Integrity** | `Country -> 34 Provinces -> 3,321 Wards`, Hoàng Sa/Trường Sa, Strict No-Fabrication Ward UI | PASS | `Đặc khu Hoàng Sa` (`20333`) & `Đặc khu Trường Sa` (`22736`) preserved; `demographics.json` & `ecommerce.json` strictly 35 records; `DetailDrawer` omits ward KPIs/charts and keeps UI clean of provenance clutter. |

## Project Structure

### Documentation (`specs/006-34-provinces-merger/`)

```text
specs/006-34-provinces-merger/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── boundaries-contract.md
│   └── datasets-contract.md
└── tasks.md
```

### Source & Data Artifacts (repository root)

```text
scripts/
├── build-boundaries.mjs                      # VPD v5.2.0 -> country, 34 provinces, 34 lazy ward files, search_index, mapping_63_to_34
├── build-market-data.py                      # GSO 2025 + VECOM EBI 2026 + 63->34 weighted aggregation -> demographics.json & ecommerce.json (35 records)
└── extract-pois.py                           # OSM PBF -> pois.geojson with 2-digit GSO regionCode ("01".."96")
public/data/
├── boundaries/
│   ├── country.geojson                       # 1 feature ("VN")
│   ├── provinces.geojson                     # 34 features ("01".."96", normalized names)
│   ├── wards/{provinceCode}.geojson          # 34 files ("01".."96"), 3,321 wards total (< 2 MB/file)
│   ├── search_index.json                     # 3,356 geometry-free search entries
│   └── mapping_63_to_34.json                 # 63 legacy VN-* -> new34Code ("01".."96")
├── demographics.json                         # 35 records (VN + 34 provinces, GSO 2025 + estimatedFields: ['ageGroups'])
├── ecommerce.json                            # 35 records (VN + 34 provinces, EBI 2026 + GSO 2025 + estimatedFields)
└── pois.geojson                              # Re-extracted POIs with 2-digit GSO regionCode
src/
├── types/{market,boundaries,ai-consultant}.ts
├── store/useMapStore.ts                      # 3-tier drill-down & breadcrumb state (no district)
├── lib/
│   ├── boundaries.ts                         # Lazy ward loader, search_index loader, 3-tier drill state
│   ├── ecommerceData.ts                      # inferAdminLevelFromCode, ebiRank/subIndices helpers
│   ├── siteDataCache.ts                      # Province-first hierarchy + lazy ward fetch
│   ├── spatial.ts                            # Province -> lazy ward -> parent fallback scoring
│   ├── i18n/{boundaryTranslations,translations,siteTranslations}.ts
│   └── ai/{context,prompts,fallback,schema,siteAttachment}.ts
└── components/
    ├── analytics/{DetailDrawer,demographicHelpers}.tsx  # Ward No-Fabrication UI + EBI rank/subIndices
    ├── layers/{BoundaryLayer,PopulationLayer,PopulationHoverPopup,populationConstants,EcommerceLayer}.tsx
    ├── layout/AdminBreadcrumb.tsx            # 3-tier breadcrumb (Country -> 34 Provinces -> Wards)
    ├── search/SearchBar.tsx                  # 3,356-unit Fuse.js + 63->34 alias badges + lazy ward selection
    ├── dashboard/ComparePanel.tsx            # 34-province comparison
    ├── filters/MarketFilterPanel.tsx         # 34-province market filtering
    ├── decision/ContextSummaryCard.tsx       # 3-tier AI summary + ward parent-province note
    └── map/BaseMap.tsx                       # Lazy ward resolution during site-selection clicks
tests/
├── ecommerce.test.mjs
├── unit/{boundaries,demographics,ecommerce,site-selection,ai-consultant}/*.test.ts
└── playwright/{integration,ui,e2e,pages}/*.ts
```

## Complexity Tracking

No Constitution violations. All principles in Constitution v2.2.0 are satisfied without exceptions.
