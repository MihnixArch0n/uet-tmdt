# Data Model: Single-Province 6-Layer Market Research

**Feature**: `007-wemap-market-research`  
**Config Source**: `src/config/province.ts` (`ACTIVE_PROVINCE`)  
**Contract Files**: `src/types/market.ts`, `src/types/boundaries.ts`

## 1. Static Assets Under `public/data/`

| File | Layer | Geometry | Expected Count (Thành phố Huế `"46"`) | `dataSource` |
| --- | --- | --- | --- | --- |
| `province.geojson` | `provinceBoundary` | `Polygon` / `MultiPolygon` | 1 | `'official'` |
| `wards.geojson` | `wardBoundaries` | `Polygon` / `MultiPolygon` | 40 (21 Phường, 19 Xã) | `'official'` |
| `roads.geojson` | `roads` | `LineString` | 260 | `'mock'` |
| `pois.geojson` | `pois` | `Point` | 227 (47 official OSM + 180 mock) | `'official' \| 'mock'` |
| `ward_demographics.json` | `wardPopulation` | Tabular JSON | 41 (1 province `official` GSO 2025 + 40 wards `mock`) | `'official' \| 'mock'` |
| `companies.geojson` | `companies` | `Point` | 300 | `'mock'` |
| `search_index.json` | Local Search | Tabular JSON | 828 entries | derived |

## 2. Entity Relationships

```text
ACTIVE_PROVINCE (code: "46")
  ├── province.geojson (code: "46")
  ├── wards.geojson (40 wards, provinceCode: "46", code: 5-digit GSO)
  │     ├── 1:1 ── ward_demographics.json (code === ward.code, + 1 official GSO 2025 province row code === "46")
  │     ├── 1:N ── roads.geojson (wardCode === ward.code)
  │     ├── 1:N ── pois.geojson (wardCode === ward.code, regionCode: "46")
  │     └── 1:N ── companies.geojson (wardCode === ward.code, provinceCode: "46")
  └── search_index.json (entityType: province | ward | road | poi | company)
```

## 3. Core Enumerations

- `DataSourceKind`: `'official' | 'mock'`
- `LayerKey`: `'provinceBoundary' | 'wardBoundaries' | 'roads' | 'pois' | 'wardPopulation' | 'companies'`
- `RoadClass`: `'arterial' | 'street' | 'alley'`
- `PoiCategory`: `'retail' | 'logistics' | 'fnb' | 'education' | 'healthcare' | 'tourism_service'`
- `CompanyIndustry`: `'manufacturing' | 'trade_retail' | 'logistics_port' | 'tourism_hospitality' | 'tech_services' | 'construction_real_estate' | 'agriculture_fishery'`
- `CompanyEmployeeBand`: `'micro' | 'small' | 'medium' | 'large'`
- `SearchEntityType`: `'province' | 'ward' | 'company' | 'poi' | 'road'`

## 4. State Selection Union (`SelectedEntity`)

- `{ type: 'province'; code: string; name: string }`
- `{ type: 'ward'; code: string; name: string; unitType?: string; areaKm2?: number | null }`
- `{ type: 'company'; id: string; name: string; properties: CompanyProperties; coordinates: [number, number] }`
- `{ type: 'poi'; id: string; name: string; properties: PoiProperties; coordinates: [number, number] }`
- `{ type: 'road'; id: string; name: string; properties: RoadProperties; center: [number, number] }`

## 5. Validation Invariants

1. Every `wards.geojson` feature has a matching `ward_demographics.json` record with `level === 'ward'` (40/40).
2. `ward_demographics.json` includes exactly 1 province aggregate with `code === ACTIVE_PROVINCE.code`, `level === 'province'`, and `dataSource === 'official'` (GSO 2025 preliminary).
3. Every POI and Company Point coordinate satisfies `turf.booleanPointInPolygon(point, assignedWardPolygon)` === `true` against simplified `wards.geojson`.
4. All GeoJSON coordinates are `[longitude, latitude]` rounded to 5 decimals.
5. Every feature and demographic record has `dataSource: 'official' | 'mock'`.
6. Total province population in Huế matches GSO 2025 preliminary **1,190,336** residents (`density: 240.6/km²`, `urbanizationRate: 68.3%`, `avgMonthlyIncome: 5,696,620 VND`).

## 6. Pending Real-Data Gaps (Next Migration Phase)

- **Layer 5 (ward-level)**: Local GSO 2025 files (`PL.V02.01`, `PL.V02.02-04`, `PL.V14.11`, `KSMS 2025`, `NG-TOAN-QUOC-2025-1.pdf`) only provide **province-level** totals for Thành phố Huế. Authoritative population breakdowns for all 40 post-2025 wards/communes are still required.
- **Layer 6 (`companies.geojson`)**: Real business registry records with geocoded `[lng, lat]` coordinates for Thành phố Huế are not yet available locally (can be geocoded via WeMap Geocoder API v2 once collected).
- **Layer 3 & 4 (`roads.geojson`, `pois.geojson`)**: Local `vietnam-261224.osm.pbf` + Python `osmium` are ready to extract real Hue roads and all 6 POI categories in the next data-migration phase.
