# Contract: 6-Layer Market Research Assets, Store & Spatial API

**Feature**: `007-wemap-market-research`

## 1. Static HTTP Asset Endpoints (`public/data/`)

All loaded client-side via cached `fetch` helpers in `src/lib/marketData.ts`:
- `GET /data/province.geojson` -> `ProvinceBoundaryCollection`
- `GET /data/wards.geojson` -> `WardBoundaryCollection`
- `GET /data/roads.geojson` -> `RoadCollection`
- `GET /data/pois.geojson` -> `PoiCollection`
- `GET /data/ward_demographics.json` -> `WardDemographicMetric[]`
- `GET /data/companies.geojson` -> `CompanyCollection`
- `GET /data/search_index.json` -> `MarketSearchEntry[]`

## 2. Core TypeScript Contract (`src/types/market.ts` & `src/types/boundaries.ts`)

### Required Shared Types
- `DataSourceKind`, `LayerKey`, `LayerVisibilityState`, `PopulationRenderMode`, `PopulationMetricMode`
- `ProvinceBoundaryProperties`, `WardBoundaryProperties`, `ProvinceBoundaryCollection`, `WardBoundaryCollection`
- `RoadClass`, `RoadProperties`, `RoadCollection`
- `PoiCategory`, `PoiProperties`, `PoiCollection`
- `CompanyIndustry`, `CompanyEmployeeBand`, `CompanyProperties`, `CompanyCollection`
- `WardDemographicMetric`, `AgeGroups`, `GenderRatio`
- `MarketResearchFilters`, `LayerCounts`
- `SelectedEntity`
- `ProvinceSummaryMetrics`, `WardSummaryMetrics`
- `MarketSearchEntry`, `SearchEntityType`

## 3. Store Contract (`src/store/useMapStore.ts`)

```ts
layers: {
  provinceBoundary: true,
  wardBoundaries: true,
  roads: true,
  pois: true,
  wardPopulation: false,
  companies: true,
}
populationRenderMode: '2d' | '3d'          // default '2d'
populationMetricMode: 'density' | 'population' // default 'density'
selectedEntity: SelectedEntity | null
filters: MarketResearchFilters
layerCounts: Partial<LayerCounts>
cameraCommand: CameraCommand | null
theme: 'light' | 'dark'
language: 'vi' | 'en'
isSiteSelectionActive: boolean
siteRadiusKm: number                       // default 3
siteAnalysisResult: SiteAnalysisResult | null
isAiModalOpen: boolean
```

Actions: `toggleLayer`, `setLayer`, `setPopulationRenderMode`, `setPopulationMetricMode`, `setSelectedEntity`, `clearSelectedEntity`, `setFilters`, `resetFilters`, `setLayerCount`, `flyTo`, `fitBounds`, `resetProvinceView`, `clearCameraCommand`, `setTheme`, `toggleTheme`, `setLanguage`, `hydratePreferences`, `setSiteSelectionActive`, `setSiteRadiusKm`, `setSiteAnalysisResult`, `setAiModalOpen`.

## 4. AI Consultant Endpoint (`POST /api/analyze`)

Request payload grounded in all 6 active layers:
- `activeProvince`: `{ code, name }`
- `entity`: optional `SelectedEntity`
- `provinceSummary`: `ProvinceSummaryMetrics`
- `wardSummary`: optional `WardSummaryMetrics`
- `siteAnalysis`: optional 3-Concentric-Ring breakdown (population, `businessDensity`, POIs, `roadLengthKm`, competition, `totalScore`)
- `language`: `'vi' | 'en'`

Response:
- Streams or returns structured JSON/markdown strategic analysis grounded in supplied metrics.
- Graceful deterministic fallback when `GOOGLE_GENERATIVE_AI_API_KEY` is missing or upstream fails.

## 5. Swapping Mock Data for Real Data

Replace any file in `public/data/` with a production file conforming to the schema above and set `dataSource: 'official'`. Zero UI or store code changes are required.
