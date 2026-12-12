# Implementation Plan: Administrative Boundaries, Multi-Level Drill-Down & Fuzzy Location Search

**Branch**: `003-admin-boundaries-search` (committed on `dev`) | **Date**: 2026-12-12 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-admin-boundaries-search/spec.md`

## Summary

Replace the legacy 3-province sample boundary fixture (`provinces_sample.geojson`) with a complete, lightweight (`< 2 MB/file`), sovereignty-accurate 4-tier GeoJSON boundary suite (`country.geojson`, `provinces.geojson`, `districts.geojson`, `wards.geojson`, and `mapping_63_to_34.json`) covering **100% of the 113 administrative codes** in `demographics.json` and `ecommerce.json` (`VN` + 63 `VN-*` provinces including Hoàng Sa & Trường Sa + 29 districts + 20 wards). Implement interactive 4-level drill-down (`BoundaryLayer.tsx`), a floating `AdminBreadcrumb` (`src/app/page.tsx`), a bilingual accent-insensitive `Fuse.js` `SearchBar.tsx` supporting `63 <-> 34` province aliases, and wire `PopulationLayer.tsx`, `EcommerceLayer.tsx`, `MarketFilterPanel.tsx`, `ComparePanel.tsx`, and `siteAttachment.ts` to the unified boundary loader (`src/lib/boundaries.ts`).

## Technical Context

**Language/Version**: TypeScript 5 (strict), Next.js 16.4.6 (App Router, Turbopack), React 19.3.0, Node.js v26.15.0  
**Primary Dependencies**: `@turf/turf` (`^7.4.0`), `fuse.js` (`^7.5.0`), `maplibre-gl` (`^6.19.0`), `react-map-gl` (`^8.1.3`), `zustand` (`^5.1.0`), `lucide-react` (`^1.77.0`)  
**Data Build Tooling**: `node` (`scripts/build-boundaries.mjs`) reading read-only `/home/hplab/nocow/proj_clones/web/data/layer1` via Node `fs`, `unzip`, `git -C ... show v2.0.0:...`, and `@turf/turf` (`simplify`, `centerOfMass`, `bbox`)  
**Storage**: Static JSON/GeoJSON assets in `public/data/boundaries/` (`< 2 MB/file`); module-level memory cache in `src/lib/boundaries.ts`  
**Testing**: `tsx --test tests/unit/**/*.test.ts` + `pnpm run lint` + `pnpm run build`  
**Target Platform**: Web application (Vercel Serverless, static client-side GIS)  
**Performance Goals**: `< 2 MB` per boundary file; `< 100ms` fuzzy search response; `60fps` map pan/zoom & layer switching  
**Constraints**:
- Preserve exact **113 `code` IDs** in `demographics.json` and `ecommerce.json`
- NEVER copy raw archives into git or modify `/home/hplab/nocow/proj_clones/web/data/layer1`
- NEVER store GeoJSON payloads in Zustand; use atomic selectors only
- Strict file boundary separation from `004-poi-site-selection` (do NOT edit `BaseMap.tsx`, `PoiLayer.tsx`, `spatial.ts`, `SiteSelectionTool.tsx`, `market.ts`, or `translations.ts`)

## Constitution Check

| Principle | Gate Requirement | Status | Design Verification |
| :--- | :--- | :--- | :--- |
| **I. Static-First GIS** | Pre-computed static assets under `public/data/` | PASS | All 4 GeoJSON layers + mapping JSON served statically from `public/data/boundaries/`. |
| **II. SSR Safety & `[lng, lat]`** | `'use client'` + `dynamic(..., { ssr: false })`, `[lng, lat]` | PASS | `BoundaryLayer` & `AdminBreadcrumb` are `'use client'`; all centroids/coords strictly `[lng, lat]`. |
| **III. Strict Schema Contracts** | Adhere to `src/types/market.ts` (`RegionProperties`) | PASS | Every feature validates against `RegionProperties` (`code`, `name`, `level`, `parentCode`, `center`) and links 100% by `code`. |
| **IV. Atomic State & 60fps** | Atomic Zustand selectors; no GeoJSON in store | PASS | `useMapStore.ts` stores only lightweight `activeAdminLevel`, `drillParentCode`, and `breadcrumbTrail` items; GeoJSON cached in `src/lib/boundaries.ts`. |
| **VI. Sovereignty & Transparency** | Full territorial sovereignty (Hoàng Sa, Trường Sa); `63 -> 34` support | PASS | `country.geojson` & `provinces.geojson` explicitly include Hoàng Sa & Trường Sa; `mapping_63_to_34.json` powers old/new province search. |

## File Ownership Boundary (Parallel Safety with `004-poi-site-selection`)

- **Owned by `003`**:
  - `scripts/build-boundaries.mjs`
  - `public/data/boundaries/{country,provinces,districts,wards}.geojson`, `public/data/boundaries/mapping_63_to_34.json`
  - `src/types/boundaries.ts`
  - `src/lib/boundaries.ts`
  - `src/lib/i18n/boundaryTranslations.ts`
  - `src/store/useMapStore.ts` (drill-down & breadcrumb slice only)
  - `src/components/layers/BoundaryLayer.tsx`
  - `src/components/layers/PopulationLayer.tsx` (swap boundary fetch to `loadFilteredBoundaries`)
  - `src/components/layers/EcommerceLayer.tsx` (swap boundary fetch to `loadFilteredBoundaries`)
  - `src/components/search/SearchBar.tsx`
  - `src/components/search/MarketFilterPanel.tsx` (swap boundary fetch to `loadAllRegionProperties`)
  - `src/components/dashboard/ComparePanel.tsx` (swap boundary fetch to `loadAllRegionProperties`)
  - `src/components/layout/AdminBreadcrumb.tsx`
  - `src/app/page.tsx` (mount `<AdminBreadcrumb />`)
  - `src/lib/ai/siteAttachment.ts` (swap boundary fetch to `loadBoundaryCollection`)
  - `tests/unit/boundaries/*.test.ts`, `tests/unit/demographics/demographicsData.test.ts`
- **Read-Only / Untouched by `003`**: `src/types/market.ts`, `src/lib/i18n/translations.ts`, `src/components/map/BaseMap.tsx`, `src/components/layers/PoiLayer.tsx`, `src/lib/spatial.ts`, `src/components/decision/SiteSelectionTool.tsx`, `public/data/demographics.json`, `public/data/ecommerce.json`, `public/data/pois.geojson`.

## Project Structure

### Documentation (this feature)

```text
specs/003-admin-boundaries-search/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── checklists/
│   └── requirements.md
├── contracts/
│   └── layer1-contracts.md
└── tasks.md
```

### Source Code (repository root)

```text
scripts/
└── build-boundaries.mjs                    # Local-only extractor & @turf/simplify optimizer
public/data/boundaries/
├── country.geojson                         # VN + Hoàng Sa + Trường Sa
├── provinces.geojson                       # 63 VN-* provinces (incl. Hoàng Sa -> VN-DN, Trường Sa -> VN-34)
├── districts.geojson                       # 29 urban focus districts
├── wards.geojson                           # 20 urban focus wards
└── mapping_63_to_34.json                   # 63 -> 34 conversion & alias table
src/
├── types/boundaries.ts                     # BreadcrumbItem, Province63To34Entry, RegionSearchEntry
├── lib/boundaries.ts                       # Cached boundary loader, Vietnamese normalizer, search index
├── lib/i18n/boundaryTranslations.ts        # Bilingual breadcrumb & search labels
├── store/useMapStore.ts                    # Drill-down & breadcrumb state slices
├── components/
│   ├── layers/BoundaryLayer.tsx            # 4-level interactive boundary & drill-down handler
│   ├── layers/PopulationLayer.tsx          # Wired to loadFilteredBoundaries()
│   ├── layers/EcommerceLayer.tsx           # Wired to loadFilteredBoundaries()
│   ├── layout/AdminBreadcrumb.tsx          # Floating breadcrumb bar
│   ├── search/SearchBar.tsx                # Fuse.js search + aliases + flyTo + drill sync
│   ├── search/MarketFilterPanel.tsx        # Wired to loadAllRegionProperties()
│   └── dashboard/ComparePanel.tsx          # Wired to loadAllRegionProperties()
├── lib/ai/siteAttachment.ts                # Wired to unified boundary loader
└── app/page.tsx                            # Mounts <AdminBreadcrumb />
tests/unit/
├── boundaries/boundariesData.test.ts       # 113-code parity, <2MB, sovereignty, search & drill tests
└── demographics/demographicsData.test.ts   # Updated boundary assertion across all 113 codes
```

## Complexity Tracking

No Constitution violations. All principles satisfied cleanly.
