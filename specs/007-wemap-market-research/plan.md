# Implementation Plan: WeMap GL JS Single-Province 6-Layer Market Research Platform

**Branch**: `007-wemap-market-research` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)  
**Constitution**: v3.0.1

## Summary

Replace `maplibre-gl` + `react-map-gl` and the 34-province 4-layer EBI national dashboard with WeMap GL JS SDK (`wemap-gl-js`) powering a reusable single-province 6-layer Market Research platform centered on **Thành phố Huế** (`code: "46"`, 40 wards/communes: 21 Wards, 19 Communes). All layers work with both authenticated WeMap styles/geocoding and a zero-401 tokenless CartoDB + local Fuse.js fallback.

## Technical Context

- **Framework**: Next.js 16 (App Router, Turbopack), React 19, TypeScript (strict)
- **Map SDK**: `wemap-gl-js` (replacing `maplibre-gl` and `react-map-gl`)
- **State**: Zustand v5 (`src/store/useMapStore.ts`) with atomic selectors
- **Spatial**: `@turf/turf` v7
- **Search**: `fuse.js` over `public/data/search_index.json` (plus `WeGeocoder` when token is available)
- **Charts / UI**: Tailwind CSS v4, shadcn/ui, Lucide React, Recharts v3
- **AI**: Vercel AI SDK + Google Gemini API (`/api/analyze`)
- **Tests**: `tsx --test "tests/unit/**/*.test.ts"` + Playwright E2E/visual verification

## Constitution Check

| Principle | Status | How Enforced |
| --- | --- | --- |
| I. Static-First Zero-Backend | PASS | 7 static files under `public/data/`; client-side Turf.js scoring |
| II. SSR Safety & Tokenless Fallback | PASS | `dynamic(..., { ssr: false })`, `style.load` re-hydration, CartoDB fallback with zero 401s |
| III. Strict Schema & `dataSource` Tag | PASS | `src/types/market.ts`, `src/config/province.ts`, `dataSource: 'official' \| 'mock'` on all records |
| IV. Atomic State & 60fps | PASS | Granular Zustand selectors, zero GeoJSON payloads in store |
| V. Grounded AI Advisory | PASS | `/api/analyze` grounded in all 6 layers + graceful fallback |
| VI. Single-Province Sovereignty & Integrity | PASS | Real 2025 GSO boundaries (`"46"`, 40 wards), official GSO 2025 province demographics, 100% Point-in-Polygon containment |

## Project Structure & Ownership (Multi-Stage Swarm)

### Stage 1 — `sdd-foundation` (this branch, commits 1–5)
- `.specify/memory/constitution.md` (v3.0.0) & `.agents/rules/*`
- `specs/007-wemap-market-research/*`
- `package.json`, `pnpm-lock.yaml`, `next.config.ts`, `.env.example`
- `src/config/province.ts`, `scripts/generate-province-mock.mjs`, `public/data/*` (7 files; legacy deleted)
- `src/types/market.ts`, `src/types/boundaries.ts`, `src/lib/marketData.ts`, `src/store/useMapStore.ts`, `src/lib/camera.ts`, `src/lib/boundaries.ts`, `src/lib/i18n/*`

### Stage 2 — Parallel Feature Workers
- **`wemap-layers`**: WeMap map shell (`BaseMap.tsx`, `src/lib/wemap.ts`, `MapLegend.tsx`, `LayerControl.tsx`, WeMap fallback notice) + 6 layer modules (`ProvinceBoundaryLayer`, `WardBoundaryLayer`, `RoadNetworkLayer`, `PoiLayer`, `WardPopulationLayer`, `CompanyLayer`) with `style.load` re-hydration.
- **`ui-analytics`**: `Navbar.tsx`, `SearchBar.tsx`, `FilterPanel.tsx`, `DetailDrawer.tsx` (5 entity types + Recharts + `dataSource` badges), `app/page.tsx`, `app/layout.tsx`, `globals.css`. Remove legacy EBI/Compare UI components.
- **`spatial-ai`**: Updated 3-Concentric-Ring `src/lib/spatial.ts` (`businessDensity`, `roadLengthKm`), `SiteSelectionTool.tsx`, `SiteSelectionLayer.tsx`, `src/app/api/analyze/route.ts`, `AiConsultantDialog.tsx`, and unit tests under `tests/unit/**/*.test.ts`.

### Stage 3 — `verifier`
- Run `pnpm run lint`, `pnpm run test`, `pnpm run build`.
- Audit zero legacy references (`maplibre-gl`, `react-map-gl`, `ebiScore`, `compareRegion`).
- Runtime verification in tokenless mode (zero HTTP 401 errors), layer toggles, search, filtering, DetailDrawer, site selection, and AI modal.

## Risks & Mitigations

1. **`wemap-gl-js` ESM/Turbopack mismatch**: Add `transpilePackages: ['wemap-gl-js']` in `next.config.ts` and inspect actual `.d.ts` exports before Stage 2 starts.
2. **`WeStyleSelector` custom style wipe**: Re-register all custom sources/layers and handlers on `style.load` via a central `styleVersion` counter.
3. **Tokenless 401 errors**: Gate `wemap://` URLs and `weGeoCoderProvider` strictly behind non-empty `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN`.
4. **Island ward polygon containment**: Use `turf.booleanPointInPolygon` with retry + centroid/in-polygon fallback inside `generate-province-mock.mjs`.
