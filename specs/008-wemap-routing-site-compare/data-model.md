# Data Model: WeMap Routing, Reverse Geocoding & Site A vs B Comparison

**Feature**: `008-wemap-routing-site-compare`
**Date**: 2026-12-26

No static files under `public/data/` are modified. All changes are backward-compatible runtime TypeScript contracts, Zustand store extensions, and derived comparison models.

---

## 1. Site Selection & Comparison Types (`src/types/site-selection.ts`)

### New Exported Types

```ts
export type SiteSlot = 'A' | 'B';

export type ReverseGeocodeStatus = 'idle' | 'loading' | 'resolved' | 'fallback';

export interface SiteAddressState {
  status: ReverseGeocodeStatus;
  text: string | null;
}

export interface NearestPoiMatch {
  id: string;
  name: string;
  category: PoiCategory;
  coordinates: [number, number]; // [lng, lat]
  distanceKm: number;
  address?: string;
}

export type SiteComparisonMetricKey =
  | 'suitabilityScore'
  | 'estimatedPopulation'
  | 'companyCount'
  | 'businessDensity'
  | 'roadLengthKm'
  | 'logisticsHubCount'
  | 'competitorCount';

export interface SiteComparisonMetricDelta {
  key: SiteComparisonMetricKey;
  valueA: number;
  valueB: number;
  delta: number; // valueA - valueB
  winner: 'A' | 'B' | 'tie';
  lowerIsBetter?: boolean; // true for competitorCount
}

export interface SiteComparisonSummary {
  metrics: SiteComparisonMetricDelta[];
  scoreDelta: number; // siteA.suitabilityScore - siteB.suitabilityScore
  overallWinner: 'A' | 'B' | 'tie';
  excludedA: boolean;
  excludedB: boolean;
}
```

### Extended Existing Interface

`ConcentricSiteAnalysisResult` adds two optional properties (100% backward compatible):
- `nearestLogistics?: NearestPoiMatch | null;`
- `nearestCompetitor?: NearestPoiMatch | null;`

---

## 2. AI Consultant Types (`src/types/ai-consultant.ts`)

### Extended Existing Interface

`SiteEvaluationPayload` adds two optional properties:
- `resolvedAddress?: string | null;`
- `resolvedRegionName?: string | null;`

### New Exported Interface

```ts
export interface SiteComparisonPayload {
  siteA: SiteEvaluationPayload;
  siteB: SiteEvaluationPayload;
}
```

---

## 3. Map & Routing Store (`src/store/useMapStore.ts`)

### New Exported Types

```ts
export interface RoutingEndpoint {
  coords: [number, number]; // [lng, lat]
  label?: string;
}

export type RoutingCommand =
  | { id: number; type: 'open' | 'close' | 'toggle' }
  | {
      id: number;
      type: 'route';
      origin?: RoutingEndpoint;
      destination?: RoutingEndpoint;
    };
```

### New State & Actions on `MapStoreState`

| Member | Type / Default | Purpose |
| :--- | :--- | :--- |
| `isRoutingOpen` | `boolean` (`false`) | Tracks whether `WeRouting` panel is open |
| `setRoutingOpen` | `(open: boolean) => void` | Updates panel visibility state |
| `routingCommand` | `RoutingCommand \| null` (`null`) | Monotonic sequence command queue (`routingSeq = 1`) |
| `dispatchRoutingCommand` | `(cmd) => void` | Dispatches `open`, `close`, `toggle`, or `route` command |
| `clearRoutingCommand` | `() => void` | Clears consumed command |

---

## 4. Site Scoring & Dual-Slot Store (`src/store/useSiteScoringStore.ts`)

### Extended State & Actions

| Member | Type / Default | Invariant |
| :--- | :--- | :--- |
| `siteA` | `ConcentricSiteAnalysisResult \| null` (`null`) | Primary site; ALWAYS mirrors `detailedResult` and `useMapStore.siteAnalysisResult` |
| `siteB` | `ConcentricSiteAnalysisResult \| null` (`null`) | Secondary comparison site |
| `addressA` | `SiteAddressState` (`{ status: 'idle', text: null }`) | Reverse geocode lifecycle for Site A |
| `addressB` | `SiteAddressState` (`{ status: 'idle', text: null }`) | Reverse geocode lifecycle for Site B |
| `isCompareMode` | `boolean` (`false`) | Controls dual concentric rings & `34rem` compare panel |
| `activeCompareSlot` | `SiteSlot` (`'A'`) | Determines which slot receives the next map click |
| `setSiteForSlot` | `(slot, result) => void` | Sets slot result; syncs `detailedResult` & `useMapStore` when `slot === 'A'`; resets slot address only if center changes or becomes `null` |
| `setSlotAddress` | `(slot, status, text) => void` | Updates reverse geocode status & resolved address for slot |
| `startCompareMode` | `() => void` | Sets `isCompareMode: true` and selects `'B'` if A exists else `'A'` |
| `exitCompareMode` | `() => void` | Sets `isCompareMode: false`, `activeCompareSlot: 'A'` (keeps Site A intact) |
| `setActiveCompareSlot` | `(slot) => void` | Switches active map-pick slot |
| `swapSites` | `() => void` | Atomically swaps `siteA <-> siteB` and `addressA <-> addressB`, re-syncing `detailedResult` & `useMapStore` to the new `siteA` |
| `recomputeAllSites` | `(weights, locale?) => void` | Recomputes both `siteA` and `siteB` synchronously via `recomputeConcentricSiteScore` |

### Compatibility Guarantees

- `setDetailedResult(result)` writes both `detailedResult` and `siteA`, syncs `useMapStore.siteAnalysisResult`, and resets `addressA` only when `result` is `null` or its `center` changes from the previous `siteA.center`.
- `clearSiteAnalysis()` clears `detailedResult`, `siteA`, `siteB`, `addressA`, `addressB`, sets `isCompareMode: false`, `activeCompareSlot: 'A'`, and calls `useMapStore.getState().setSiteAnalysisResult(null)`.

---

## 5. Reverse Geocode Cache Model (Runtime Only, Wave 1)

- Key format: `${lat.toFixed(5)},${lng.toFixed(5)}:${language}:${providerKind}`
- Value: `{ text: string; regionName?: string | null; cachedAt: number }`
- Eviction: session-scoped in-memory `Map` (bounded FIFO/LRU optional if > 200 entries).
- Preference order: `feature.address` -> structured `properties.address` -> `feature.place_name` -> `null` (triggers `fallback` status).
