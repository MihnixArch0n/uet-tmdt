# Data Model & Scoring Contracts: Layer 4 POIs & 3-Concentric-Ring Site Selection

**Feature**: `004-poi-site-selection`  
**Date**: 2026-12-12

## 1. Layer 4 GeoJSON Contract (`public/data/pois.geojson`)

Conforms strictly to `PoiFeature` & `PoiProperties` in `src/types/market.ts` (read-only):

| Field | Type | Constraints |
| :--- | :--- | :--- |
| `PoiFeature.type` | `'Feature'` | Required |
| `PoiFeature.geometry.type` | `'Point'` | Required (`coordinates: [longitude, latitude]` rounded to 5 decimals) |
| `PoiProperties.id` | `string` | Required, unique deterministic ID (e.g., `"poi-osm-n123456"` or `"poi-osm-w98765"`) |
| `PoiProperties.name` | `string` | Required, non-empty facility name |
| `PoiProperties.category` | `PoiCategory` | Required enum: `'warehouse' \| 'post_office' \| 'logistics_hub' \| 'mall' \| 'supermarket'` |
| `PoiProperties.brand` | `string \| undefined` | Optional normalized brand name (e.g., `"Viettel Post"`, `"VNPost"`, `"GHTK"`, `"GHN"`, `"SPX"`, `"WinMart"`, `"Co.opmart"`, `"Vincom"`, `"Aeon"`) |
| `PoiProperties.address` | `string` | Required, non-empty human-readable address (assembled from OSM `addr:*` tags or province/district fallback) |
| `PoiProperties.regionCode` | `string` | Required parent administrative `code` matching Layer 1–3 (`VN-*`, e.g., `"VN-HN"`, `"VN-SG"`, `"VN-DN"`) |

---

## 2. 3-Concentric-Ring Scoring Model (`src/types/site-selection.ts`)

```ts
export type SitePresetId = 'default' | 'o2o_showroom' | 'last_mile_logistics' | 'custom';

export interface SiteWeights {
  population: number;   // w1, range [0, 1], default 0.35
  ebi: number;          // w2, range [0, 1], default 0.35
  logistics: number;    // w3, range [0, 1], default 0.30
  competition: number;  // w4, range [0, 1], default 0.20 (penalty)
}

export interface RingBreakdown {
  ring: 1 | 2 | 3;
  minKm: number;                 // 0 | 1 | 2
  maxKm: number;                 // 1 | 2 | 3
  areaKm2: number;               // pi | 3*pi | 5*pi
  estimatedPopulation: number;   // raw population in ring
  logisticsCount: number;        // un-decayed logistics POIs in ring
  competitorCount: number;       // un-decayed retail POIs in ring
  decayPopulationWeight: number; // 1.0 | 0.7 | 0.4
  decayLogisticsWeight: number;  // 1.0 | 0.6 | 0.3
  decayCompetitionWeight: number;// 1.0 | 0.5 | 0.2
}

export interface NormalizedSiteFactors {
  rawAdjustedPopulation: number;
  rawEbiScore: number;
  rawAdjustedLogistics: number;
  rawAdjustedCompetition: number;
  dNorm: number; // [0, 100]
  eNorm: number; // [0, 100]
  lNorm: number; // [0, 100]
  cNorm: number; // [0, 100]
}

export interface ConcentricSiteAnalysisResult extends SiteAnalysisResult {
  isExclusionTriggered: boolean; // true when estimatedPopulation < 5000
  resolvedRegionCode: string | null;
  resolvedRegionName: string | null;
  resolvedDensity: number | null;
  resolvedEbiScore: number | null;
  rings: [RingBreakdown, RingBreakdown, RingBreakdown];
  normalized: NormalizedSiteFactors;
  weights: SiteWeights;
}
```

### Fixed Mathematical Constants & Bounds

- **Exclusion Threshold**: `MIN_POPULATION_THRESHOLD = 5_000` (if total 3km `estimatedPopulation < 5000` -> `suitabilityScore = 0`, `isExclusionTriggered = true`).
- **Ring Decay Multipliers**:
  - Ring 1 (`0 <= d <= 1km`): `pop = 1.0`, `logistics = 1.0`, `competition = 1.0`
  - Ring 2 (`1 < d <= 2km`): `pop = 0.7`, `logistics = 0.6`, `competition = 0.5`
  - Ring 3 (`2 < d <= 3km`): `pop = 0.4`, `logistics = 0.3`, `competition = 0.2`
- **Fixed National Min-Max Normalization Bounds**:
  - `POPULATION_BOUNDS = { min: 5_000, max: 500_000 }`
  - `EBI_BOUNDS = { min: 0, max: 100 }`
  - `LOGISTICS_BOUNDS = { min: 0, max: 25 }`
  - `COMPETITION_BOUNDS = { min: 0, max: 20 }`
- **Scenario Weight Presets**:
  - `default`: `{ population: 0.35, ebi: 0.35, logistics: 0.30, competition: 0.20 }`
  - `o2o_showroom`: `{ population: 0.35, ebi: 0.40, logistics: 0.25, competition: 0.25 }`
  - `last_mile_logistics`: `{ population: 0.35, ebi: 0.25, logistics: 0.40, competition: 0.05 }`
