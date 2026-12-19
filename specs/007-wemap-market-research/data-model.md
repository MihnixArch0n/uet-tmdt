# Data Model: Single-Province 6-Layer Market Research

**Feature**: `007-wemap-market-research`  
**Config Source**: `src/config/province.ts` (`ACTIVE_PROVINCE`)  
**Contract Files**: `src/types/market.ts`, `src/types/boundaries.ts`

## 1. Static Assets Under `public/data/`

| File | Layer | Geometry | Expected Count (Quảng Ninh `"22"`) | `dataSource` |
| --- | --- | --- | --- | --- |
| `province.geojson` | `provinceBoundary` | `Polygon` / `MultiPolygon` | 1 | `'official'` |
| `wards.geojson` | `wardBoundaries` | `Polygon` / `MultiPolygon` | 54 | `'official'` |
| `roads.geojson` | `roads` | `LineString` | ~260 | `'mock'` |
| `pois.geojson` | `pois` | `Point` | ~220 (40 official + ~180 mock) | `'official' \| 'mock'` |
| `ward_demographics.json` | `wardPopulation` | Tabular JSON | 55 (1 province + 54 wards) | `'mock'` |
| `companies.geojson` | `companies` | `Point` | ~300 | `'mock'` |
| `search_index.json` | Local Search | Tabular JSON | ~635 entries | derived |

## 2. Entity Relationships

```text
ACTIVE_PROVINCE (code: "22")
  ├── province.geojson (code: "22")
  ├── wards.geojson (54 wards, provinceCode: "22", code: 5-digit GSO)
  │     ├── 1:1 ── ward_demographics.json (code === ward.code, + 1 province row code === "22")
  │     ├── 1:N ── roads.geojson (wardCode === ward.code)
  │     ├── 1:N ── pois.geojson (wardCode === ward.code, regionCode: "22")
  │     └── 1:N ── companies.geojson (wardCode === ward.code, provinceCode: "22")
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

1. Every `wards.geojson` feature has a matching `ward_demographics.json` record with `level === 'ward'` (54/54).
2. `ward_demographics.json` includes exactly 1 province aggregate with `code === ACTIVE_PROVINCE.code` and `level === 'province'`.
3. Every POI and Company Point coordinate satisfies `turf.booleanPointInPolygon(point, assignedWardPolygon)` === `true`.
4. All GeoJSON coordinates are `[longitude, latitude]` rounded to 5–6 decimals.
5. Every feature and demographic record has `dataSource: 'official' | 'mock'`.
6. Total province population in mock Quảng Ninh data sums realistically to ~1,430,000 residents.
