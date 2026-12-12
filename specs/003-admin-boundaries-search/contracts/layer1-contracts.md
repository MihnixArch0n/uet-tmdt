# Layer 1 Contracts: Boundaries Loader, Drill-Down Navigation & Search API

**Feature**: `003-admin-boundaries-search`

## 1. Static Asset URLs (`public/data/boundaries/`)

- `GET /data/boundaries/country.geojson` -> `GeoJSON.FeatureCollection` (1 feature: `VN`, `< 2 MB`)
- `GET /data/boundaries/provinces.geojson` -> `GeoJSON.FeatureCollection` (63 features: `VN-*`, `< 2 MB`)
- `GET /data/boundaries/districts.geojson` -> `GeoJSON.FeatureCollection` (29 features: `001`..`778`, `< 2 MB`)
- `GET /data/boundaries/wards.geojson` -> `GeoJSON.FeatureCollection` (20 features: `00157`..`27478`, `< 2 MB`)
- `GET /data/boundaries/mapping_63_to_34.json` -> `Province63To34Entry[]` (63 entries)

## 2. Client Module Contract (`src/lib/boundaries.ts`)

All map layers (`BoundaryLayer`, `PopulationLayer`, `EcommerceLayer`) and lookup panels (`MarketFilterPanel`, `ComparePanel`, `SearchBar`, `siteAttachment`) MUST consume this cached loader (in-memory promise/result cache; NEVER stored in Zustand):

```ts
export function normalizeVietnameseText(input: string): string;
export async function loadBoundaryCollection(level: AdminLevel): Promise<GeoJSON.FeatureCollection>;
export async function loadFilteredBoundaries(level: AdminLevel, parentCode?: string | null): Promise<GeoJSON.FeatureCollection>;
export async function loadAllRegionProperties(): Promise<Record<string, RegionProperties>>;
export async function loadProvince63To34Mapping(): Promise<Province63To34Entry[]>;
export async function buildSearchIndex(): Promise<RegionSearchEntry[]>;
export function getRecommendedZoom(level: AdminLevel): number; // country: 5.5, province: 8.5 (or 10.5 w/ children), district: 12.5, ward: 14.5
export function hasSubordinateBoundaries(code: string, level: AdminLevel): boolean;
```

## 3. Drill-Down Interaction Contract

1. **Country -> Province**:
   - Default landing level is `'province'` (displaying all 63 provinces, with Hoàng Sa & Trường Sa included).
   - Clicking `Việt Nam` in `AdminBreadcrumb` sets `activeAdminLevel = 'country'`, `drillParentCode = null`, `flyToRegion([106.0, 16.0], 5.5)`. Clicking `VN` polygon drills to `'province'`.
2. **Province -> District**:
   - Clicking a province `P`:
     - If `isCompareMode` or `isSiteSelectionActive`: do NOT drill down; let active layer handler assign compare slot or site evaluation.
     - Otherwise: select `P` via `setSelectedRegion(P, demo, ecom)`. If `P.code` is in `['VN-HN', 'VN-DN', 'VN-SG']`, set `activeAdminLevel = 'district'`, `drillParentCode = P.code`, push `P` onto `breadcrumbTrail`, and fly to `P.center` (zoom `10.5`).
3. **District -> Ward**:
   - Clicking a district `D`:
     - Select `D` via `setSelectedRegion(D, demo, ecom)`. If `D.code` is in `['005', '006', '760', '778']`, set `activeAdminLevel = 'ward'`, `drillParentCode = D.code`, push `D` onto `breadcrumbTrail`, and fly to `D.center` (zoom `13.2`).
4. **Ward**:
   - Clicking a ward `W` selects `W` via `setSelectedRegion(W, demo, ecom)` and flies gently to `W.center` (zoom `14.5`) if needed.

## 4. `SearchBar.tsx` Contract (`Fuse.js`)

- Uses `Fuse` over `RegionSearchEntry[]` (all 113 units + `63 <-> 34` aliases).
- Keys weighted: `name` (0.4), `normalizedName` (0.35), `aliases` (0.15), `normalizedAliases` (0.1), `code` (0.1).
- Threshold: `0.35`, `ignoreLocation: true`, `minMatchCharLength: 1`.
- On select:
  1. Loads `demographics.json` & `ecommerce.json` metrics for `entry.code` and calls `setSelectedRegion(...)`.
  2. Synchronizes `useMapStore` drill state so the selected unit is visible at its level (e.g., selecting Ward `00167` sets `activeAdminLevel = 'ward'`, `drillParentCode = '005'`, and populates `breadcrumbTrail`: `[VN, Hà Nội, Cầu Giấy, Dịch Vọng Hậu]`).
  3. Calls `flyToRegion(entry.center, entry.zoom)`.
