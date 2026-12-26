# Implementation Plan: WeMap Routing, Reverse Geocoding & Site A vs B Comparison

**Branch**: `feat/008-wemap-routing-site-compare` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/008-wemap-routing-site-compare/spec.md`

## Summary

Extend AtlasIQ's single-province 6-layer WeMap GIS platform with three cohesive capabilities:
1. **`WeRouting` + `GeolocateControl`** with a tokenless public OSRM routing provider (`createOsrmRoutingProvider`), metric units, 6 vehicle modes, direct `style.load` re-hydration without camera jumps, and an atomic `routingCommand` channel in `useMapStore`.
2. **Reverse Geocoding** for Site Selection & AI Consultant with a custom public Nominatim provider (`createPublicNominatimProvider`) supporting `AbortSignal`, caching, timeout, preferring `feature.address` over `place_name`, and guarding `WeGeoCoder._onMapClick` during active site picking.
3. **Dual-Slot Site A vs B Comparison** with simultaneous concentric buffer rings, widened `SiteSelectionTool` (`27rem -> 34rem`) hosting `Overview / Site A / Site B` tabs, nearest Logistics & Competitor POI shortcuts, `Route A → B`, synchronous dual-site weight recomputation, and backward-compatible AI Consultant comparison via `comparisonSites`.

## Technical Context

**Language/Version**: TypeScript (strict), Next.js 16 (App Router, Turbopack), React 19

**Primary Dependencies**: `wemap-gl-js@0.0.4`, `@turf/turf`, `zustand`, `zod`, `lucide-react`, Vercel AI SDK (`ai`)

**Storage**: Static 6-layer assets under `public/data/` (unchanged) + ephemeral in-memory reverse geocode cache

**Testing**: `tsx --test "tests/unit/**/*.test.ts"` + Playwright E2E/integration suites (`pnpm run test:pw`)

**Target Platform**: Browser WebGL canvas (SSR isolated) + Vercel Serverless `/api/analyze`

**Performance Goals**: 60fps pan/zoom/ring overlays; `O(1)` synchronous dual-site weight recomputation; zero duplicate reverse-geocode calls for cached coordinates

**Constraints**: Zero HTTP 401 requests when `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` is unset; zero camera jumps on `style.load`; atomic Zustand selectors only; 100% backward compatibility with feature 007 API and store callers

**Scale/Scope**: Single province (`Thành phố Huế`, code `"46"`, 40 wards, 9,600 roads, 1,715 POIs, 500 companies)

## Constitution Check

*GATE: Passed before design and re-verified for Wave 0/1/2.*

- **I. Static-First & Zero-Backend GIS**: PASS — No backend DB or new static asset mutation; nearest POI & dual-ring analysis run client-side via `@turf/turf`.
- **II. SSR Safety, WebGL Isolation & Graceful Fallback**: PASS — All WeMap controls stay inside dynamically imported client components; custom OSRM + Nominatim providers guarantee zero HTTP 401 errors when tokenless; direct `wemap-routing` re-hydration preserves camera on `style.load`.
- **III. Strict Schema Contracts & `dataSource` Tagging**: PASS — All new types live in `src/types/site-selection.ts` and `src/types/ai-consultant.ts`; optional fields preserve 100% backward compatibility.
- **IV. Atomic State Management & 60fps Performance**: PASS — Only lightweight identifiers, coordinates, scores, address states, and command objects live in Zustand; no GeoJSON stored in Zustand; atomic selectors used throughout.
- **V. Grounded AI Decision Advisory**: PASS — `resolvedAddress`, `resolvedRegionName`, and `comparisonSites` ground `/api/analyze` responses in both sites' metrics with graceful fallback/mock parity.
- **VI. Single-Province Focus, Sovereignty & Data Integrity**: PASS — No boundary or official data modifications.

## Project Structure

### Documentation (this feature)

```text
specs/008-wemap-routing-site-compare/
├── spec.md
├── checklists/
│   └── requirements.md
├── research.md
├── data-model.md
├── contracts/
│   └── analyze-api.md
├── plan.md
├── quickstart.md
└── tasks.md
```

### Source Code Waves (Disjoint Ownership)

- **Wave 0 (Foundations — `sdd-architect`)**:
  - `specs/008-wemap-routing-site-compare/*`, `.specify/feature.json`
  - `src/types/site-selection.ts`
  - `src/types/ai-consultant.ts`
  - `src/store/useMapStore.ts`
  - `src/store/useSiteScoringStore.ts`
  - `src/lib/i18n/translations.ts`
- **Wave 1 (Parallel Domain Slices)**:
  - **Routing & Map Controls**: `src/lib/wemap/routing.ts` (OSRM fallback provider, layer re-hydration), `src/lib/wemap/config.ts` (custom Nominatim + WeGeoCoder click guard), `src/components/map/BaseMap.tsx` (`WeRouting`, `GeolocateControl`, command consumer, `style.load` route re-hydration), `src/components/layout/Navbar.tsx` (routing toggle button), `src/components/analytics/EntityDetailCards.tsx` ("Route here" action).
  - **Reverse Geocoding & Spatial Helpers**: `src/lib/wemap/reverseGeocode.ts` (cache, timeout, AbortSignal, prefer `feature.address`), `src/lib/spatial.ts` (compute `nearestLogistics`, `nearestCompetitor`), `src/lib/siteComparison.ts` (7-metric delta & winner calculator).
  - **Dual-Ring Overlay & Compare UI**: `src/components/layers/SiteBufferLayer.tsx` (simultaneous A/B concentric rings), `src/components/decision/SiteSelectionTool.tsx` (`27rem -> 34rem`, `Overview / Site A / Site B` tabs, swap/re-pick/focus/fit-both/route shortcuts).
  - **AI Consultant Comparison**: `src/lib/ai/schema.ts`, `src/lib/ai/context.ts`, `src/lib/ai/prompts.ts`, `src/lib/ai/mock.ts`, `src/lib/ai/fallback.ts`, `src/components/decision/useAiConsultation.ts`, `src/components/decision/ContextSummaryCard.tsx`, `src/components/decision/AiConsultantDialog.tsx`.
- **Wave 2 (Verification & Tests)**:
  - Unit tests for routing provider mapping, reverse geocode cache/abort/address preference, site comparison deltas, dual-slot store invariants, AI comparison schema/prompts/mock.
  - Playwright E2E/integration verification in tokenless mode (0 HTTP 401s, style-switch persistence, dual-ring comparison, route shortcuts).

## Complexity Tracking

No constitution violations. No new npm packages required.
