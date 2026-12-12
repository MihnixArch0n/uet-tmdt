# Layer 4 Contracts: OSM Extraction, Spatial Scoring Engine & UI Integration

**Feature**: `004-poi-site-selection`

## 1. Local Extraction CLI Contract (`scripts/extract-pois.py`)

- Input PBF: `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` (CLI flag `--pbf`, default to local path; NEVER calls Overpass API).
- Boundary lookup: Reads `public/data/boundaries/provinces.geojson` (or fallback `/home/hplab/nocow/proj_clones/web/data/layer1/Free-GIS-Data/Vietnam Administrative Divisions (Pre-2025) - Đơn vị hành chính Việt Nam (Trước 2025)/Provinces_included_Paracel_SpratlyIslands.geojson`) to assign `PoiProperties.regionCode`.
- Output: `public/data/pois.geojson` (`FeatureCollection<Point, PoiProperties>`), sorted deterministically by `regionCode`, `category`, `id`.

## 2. Spatial Scoring Engine Contract (`src/lib/spatial.ts`)

```ts
export interface SiteScoringContextData {
  poisGeoJson?: GeoJSON.FeatureCollection | null;
  demographics?: DemographicMetric[] | null;
  ecommerce?: EcommerceMetric[] | null;
  boundaries?: GeoJSON.FeatureCollection[] | null; // ordered finest-first [wards, districts, provinces]
  weights?: Partial<SiteWeights>;
  locale?: 'vi' | 'en';
}

export function minMaxNormalize(value: number, min: number, max: number): number;
export function assignPoiRing(distanceKm: number): 1 | 2 | 3 | null;
export function resolveLocationMarketMetrics(
  centerLngLat: [number, number],
  demographics: DemographicMetric[],
  ecommerce: EcommerceMetric[],
  boundaries: GeoJSON.FeatureCollection[]
): { regionCode: string | null; regionName: string | null; density: number | null; ebiScore: number | null };

export function analyzeSiteBuffer(
  centerLngLat: [number, number],
  radiusKm?: number,
  poisGeoJson?: GeoJSON.FeatureCollection | null,
  context?: SiteScoringContextData
): ConcentricSiteAnalysisResult;

export function createConcentricRingsGeoJson(
  centerLngLat: [number, number]
): GeoJSON.FeatureCollection;
```

## 3. Store & AI Attachment Sync Contract (`src/store/useSiteScoringStore.ts`)

- Holds `{ weights, preset, detailedResult, setWeights, setPreset, setDetailedResult }`.
- Every evaluation or weight/preset update sets `detailedResult` in `useSiteScoringStore` AND calls `useMapStore.getState().setLastSiteAnalysis(result)` so `AiConsultantDialog` / `useAiConsultation.ts` receives the live `SiteAnalysisResult` (`center`, `radiusKm: 3`, `estimatedPopulation`, `competitorCount`, `logisticsHubCount`, `suitabilityScore`, `recommendations`) automatically.

## 4. `PoiLayer.tsx` Visual & Popup Contract

- Source `pois-source` with `cluster={true}`, `clusterMaxZoom={14}`, `clusterRadius={50}`.
- Layers:
  - `poi-clusters`: cluster circles (`#f59e0b`, `#ea580c`, `#dc2626` steps by `point_count`).
  - `poi-cluster-count`: count symbol text.
  - `poi-unclustered-logistics`: distinct warm marker (`warehouse`, `post_office`, `logistics_hub`) with MapLibre icon/badge.
  - `poi-unclustered-retail`: distinct cool marker (`mall`, `supermarket`) with MapLibre icon/badge.
- Interactions (disabled/ignored when `isSiteSelectionActive === true` so site clicks pass cleanly to `BaseMap.handleMapClick`):
  - Cluster click -> `getClusterExpansionZoom` -> `map.easeTo`.
  - Unclustered POI click -> opens rich `<Popup>` (`name`, category label, `brand`, `address`, `regionCode`, and `"Score 3km Site"` action button).
