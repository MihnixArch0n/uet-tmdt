# Implementation Plan: Logistics & Retail POIs and 3-Concentric-Ring Site Selection

**Branch**: `004-poi-site-selection` (committed on `dev`) | **Date**: 2026-12-12 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-poi-site-selection/spec.md`

## Summary

Replace the 4-point placeholder `public/data/pois.geojson` with a reproducible `pyosmium` extraction pipeline (`scripts/extract-pois.py`) reading `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` locally (zero Overpass API calls) to output deduplicated, `PoiProperties`-compliant logistics & retail POIs prioritizing Hanoi, Ho Chi Minh City, Da Nang, and major urban centers. Upgrade `PoiLayer.tsx` with MapLibre native clustering, distinct logistics vs. retail icons, and rich popups. Implement the full 3-Concentric-Ring (`0–1km`, `1–2km`, `2–3km`) site scoring algorithm (`< 5,000` population exclusion gate, distance decay, fixed national Min-Max `[0, 100]` normalization) in `src/lib/spatial.ts`, render concentric ring overlays (`SiteBufferLayer.tsx` in `BaseMap.tsx`), upgrade `SiteSelectionTool.tsx` with live weight sliders and presets synced to AI Consultant's `siteAttachment`, and add comprehensive unit tests in `tests/unit/site-selection/`.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Next.js 16.4.6 (App Router, Turbopack), React 19.3.0, Python 3.14.10 (`pyosmium`)  
**Primary Dependencies**: `@turf/turf` (`^7.4.0`), `maplibre-gl` (`^6.19.0`), `react-map-gl` (`^8.1.3`), `zustand` (`^5.1.0`), `lucide-react` (`^1.77.0`)  
**Data Extraction Tooling**: Python `osmium` (`pyosmium`, verified installed; scans 320MB PBF in ~5.5s with `flex_mem` locations)  
**Storage**: Static GeoJSON `public/data/pois.geojson` (`< 1.5 MB`); module-level JSON cache for scoring datasets (`src/lib/siteDataCache.ts`)  
**Testing**: `tsx --test tests/unit/**/*.test.ts` + `pnpm run lint` + `pnpm run build`  
**Target Platform**: Web application (Vercel Serverless, static client-side GIS)  
**Performance Goals**: `< 100ms` 3-ring scoring evaluation; `< 50ms` live slider recalculation; `60fps` clustered POI rendering  
**Constraints**:
- Read `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` locally; NEVER call Overpass API; NEVER copy `.osm.pbf` into git
- Strict `PoiProperties` conformance (`src/types/market.ts`)
- Strict file boundary separation from `003-admin-boundaries-search` (do NOT edit `useMapStore.ts`, `BoundaryLayer.tsx`, `PopulationLayer.tsx`, `EcommerceLayer.tsx`, `SearchBar.tsx`, `page.tsx`, `market.ts`, or `translations.ts`)

## Constitution Check

| Principle | Gate Requirement | Status | Design Verification |
| :--- | :--- | :--- | :--- |
| **I. Static-First & Client-Side Turf** | Static `pois.geojson`; 3-ring buffer, `turf.distance`, and scoring in client `@turf/turf` | PASS | Offline `scripts/extract-pois.py` builds `public/data/pois.geojson`; `src/lib/spatial.ts` runs all 3-ring calculations client-side via `@turf/turf`. |
| **II. SSR Safety & `[lng, lat]`** | `'use client'` + `[lng, lat]` coordinates | PASS | `PoiLayer`, `SiteBufferLayer`, `BaseMap`, and `SiteSelectionTool` use `'use client'`; all GeoJSON Points strictly `[lng, lat]`. |
| **III. Strict Schema Contracts** | `PoiProperties` & `SiteAnalysisResult` in `src/types/market.ts` | PASS | `pois.geojson` conforms strictly to `PoiProperties`; `ConcentricSiteAnalysisResult` extends `SiteAnalysisResult` in `src/types/site-selection.ts` without breaking `market.ts`. |
| **IV. Atomic State & 60fps** | Atomic Zustand selectors; no GeoJSON in store | PASS | GeoJSON cached in `src/lib/siteDataCache.ts`; `useSiteScoringStore` & `useMapStore` accessed via atomic selectors. |
| **V. AI Grounding Sync** | `lastSiteAnalysis` feeds AI Consultant `siteAttachment` | PASS | `BaseMap` & `SiteSelectionTool` keep `useMapStore.lastSiteAnalysis` synced on click and slider updates. |

## File Ownership Boundary (Parallel Safety with `003-admin-boundaries-search`)

- **Owned by `004`**:
  - `scripts/extract-pois.py`
  - `public/data/pois.geojson`
  - `src/types/site-selection.ts`
  - `src/lib/spatial.ts`
  - `src/lib/siteDataCache.ts`
  - `src/lib/i18n/siteTranslations.ts`
  - `src/store/useSiteScoringStore.ts`
  - `src/components/layers/PoiLayer.tsx`
  - `src/components/layers/SiteBufferLayer.tsx`
  - `src/components/map/BaseMap.tsx` (refactor to atomic selectors + wire 3-ring `analyzeSiteBuffer` + render `<SiteBufferLayer />`)
  - `src/components/decision/SiteSelectionTool.tsx`
  - `tests/unit/site-selection/spatial.test.ts`
  - `tests/unit/site-selection/poisData.test.ts`
- **Read-Only / Untouched by `004`**: `src/types/market.ts`, `src/store/useMapStore.ts`, `src/lib/i18n/translations.ts`, `src/app/page.tsx`, `src/lib/ai/*`, `src/components/layers/BoundaryLayer.tsx`, `src/components/layers/PopulationLayer.tsx`, `src/components/layers/EcommerceLayer.tsx`, `src/components/search/*`, `public/data/boundaries/*`, `public/data/demographics.json`, `public/data/ecommerce.json`.

## Project Structure

### Documentation (this feature)

```text
specs/004-poi-site-selection/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── checklists/
│   └── requirements.md
├── contracts/
│   └── layer4-contracts.md
└── tasks.md
```

### Source Code (repository root)

```text
scripts/
└── extract-pois.py                         # Offline pyosmium extractor from geofabrik_vietnam-261211.osm.pbf
public/data/
└── pois.geojson                            # Deduplicated, PoiProperties-compliant Layer 4 dataset
src/
├── types/site-selection.ts                 # RingBreakdown, SiteWeights, SitePresetId, ConcentricSiteAnalysisResult
├── store/useSiteScoringStore.ts            # Weights, preset, detailed 3-ring state (syncs to useMapStore)
├── lib/
│   ├── spatial.ts                          # 3-Concentric-Ring scoring engine, <5000 exclusion, Min-Max [0,100]
│   ├── siteDataCache.ts                    # Cached loader for pois/demographics/ecommerce/boundaries
│   └── i18n/siteTranslations.ts            # Bilingual VI/EN labels for rings, weights, presets, popups
└── components/
    ├── layers/PoiLayer.tsx                 # Clustered POIs, distinct logistics vs retail icons, rich popup
    ├── layers/SiteBufferLayer.tsx          # 3 concentric rings (0-1km, 1-2km, 2-3km) MapLibre overlay
    ├── map/BaseMap.tsx                     # Wired 3-ring click scoring & <SiteBufferLayer />
    └── decision/SiteSelectionTool.tsx      # Ring breakdown, weight sliders, presets & AI Consultant CTA
tests/unit/site-selection/
├── spatial.test.ts                         # Unit tests: exclusion <5000, ring exclusivity, decay, Min-Max, weights
└── poisData.test.ts                        # Schema & coordinate verification of public/data/pois.geojson
```

## Complexity Tracking

No Constitution violations. All principles satisfied cleanly.
