# Layer 1 Contracts: Boundaries, Lazy Ward Loading, 3-Tier Drill-Down & Search

**Feature**: `006-34-provinces-merger` | **Date**: 2026-12-13

---

## 1. Static Asset URLs (`public/data/boundaries/`)

| Asset Path | Schema / Payload | Count / Bounds | Size Constraint |
| :--- | :--- | :--- | :--- |
| `/data/boundaries/country.geojson` | `GeoJSON.FeatureCollection` (`RegionProperties`) | `1` feature (`"VN"`, mainland + Hoàng Sa + Trường Sa) | `< 2,097,152` bytes |
| `/data/boundaries/provinces.geojson` | `GeoJSON.FeatureCollection` (`RegionProperties`) | `34` features (2-digit GSO `"01"`..`"96"`, normalized names) | `< 2,097,152` bytes |
| `/data/boundaries/wards/{provinceCode}.geojson` | `GeoJSON.FeatureCollection` (`RegionProperties`) | `34` files (`"01"`..`"96"`), total `3,321` ward features (`parentCode === provinceCode`) | `< 2,097,152` bytes **per file** |
| `/data/boundaries/search_index.json` | `RegionSearchEntry[]` (geometry-free) | `3,356` entries (`1` country + `34` provinces + `3,321` wards) | `< 2,097,152` bytes |
| `/data/boundaries/mapping_63_to_34.json` | `Province63To34Entry[]` | `63` legacy `VN-*` -> `new34Code` (`"01"`..`"96"`) entries | `< 100 KB` |

**Deleted Legacy Files** (MUST NOT exist after migration):
- `public/data/boundaries/districts.geojson`
- `public/data/boundaries/wards.geojson`
- `public/data/boundaries/provinces_sample.geojson`

---

## 2. Client Module Contract (`src/lib/boundaries.ts`)

All loaders cache in module-level memory maps/promises (never inside Zustand).

```ts
export function normalizeVietnameseText(input: string): string;
export function inferAdminLevelFromCode(code: string): AdminLevel; // "VN" -> 'country'; /^\d{2}$/ -> 'province'; else 'ward'
export function hasSubordinateBoundaries(code: string, level: AdminLevel): boolean; // true for 'country' & 'province', false for 'ward'
export function getRecommendedZoom(level: AdminLevel, hasChildren?: boolean): number; // country: 5.5, province: 10.0 (drill) / 8.5, ward: 14.2

export async function loadBoundaryCollection(level: 'country' | 'province'): Promise<GeoJSON.FeatureCollection>;
export async function loadProvinceWards(provinceCode: string): Promise<GeoJSON.FeatureCollection>;
export async function loadFilteredBoundaries(level: AdminLevel, parentCode?: string | null): Promise<GeoJSON.FeatureCollection>;
export async function loadSearchIndex(): Promise<RegionSearchEntry[]>;
export async function loadAllRegionProperties(): Promise<Record<string, RegionProperties>>; // built from search_index.json (no 34-file GeoJSON boot storm)
export async function loadProvince63To34Mapping(): Promise<Province63To34Entry[]>;
export function resolveDrillStateForRegion(
  region: RegionProperties,
  allRegions: Record<string, RegionProperties>
): { nextLevel: AdminLevel; trail: BreadcrumbItem[]; zoom: number };
```

### Key Behavioral Invariants
1. **Zero Eager Ward GeoJSON Downloads**: Booting `SearchBar`, `ComparePanel`, `MarketFilterPanel`, or `AdminBreadcrumb` MUST read `search_index.json` (and `provinces.geojson` when polygons are needed) and MUST NOT fetch all 34 `/data/boundaries/wards/*.geojson` files.
2. **`loadFilteredBoundaries('ward', provinceCode)`**: Fetches ONLY `/data/boundaries/wards/${provinceCode}.geojson` (validating `/^\d{2}$/.test(provinceCode)`). If `parentCode` is null/invalid at `ward` level, falls back safely to `provinces.geojson` or empty `FeatureCollection` without throwing.
3. **`loadAllRegionProperties()`**: Constructs the `Record<string, RegionProperties>` map from `search_index.json` (which contains all 3,356 units with `code`, `name`, `level`, `parentCode`, `unitType`, `areaKm2`, `center`), avoiding loading `34` ward GeoJSONs.

---

## 3. 3-Tier Drill-Down & Breadcrumb State Machine (`src/store/useMapStore.ts`)

### Allowed `AdminLevel` Transitions
- **Default initial state**:
  - `activeAdminLevel: 'province'`
  - `drillParentCode: null`
  - `breadcrumbTrail: [ROOT_BREADCRUMB]` (`code: 'VN'`, `name: 'Việt Nam'`, `level: 'country'`, `center: [106.0, 16.0]`, `zoom: 5.5`)
- **Country <-> Province overview toggle** (`AdminBreadcrumb` at root):
  - `setActiveAdminLevelView('country')` -> shows `country.geojson` (`"VN"`).
  - Clicking `"VN"` polygon or toggling back sets `activeAdminLevel = 'province'`, `drillParentCode = null`, `breadcrumbTrail = [VN]`.
- **Province -> Ward drill-down**:
  - Clicking province `P` (`code: "01".."96"`) on map (when `!isCompareMode && !isSiteSelectionActive`):
    - Calls `setSelectedRegion(P, demoByCode[P.code] ?? null, ecomByCode[P.code] ?? null)`.
    - Calls `drillDownTo(P, 'ward', zoom)` -> sets `activeAdminLevel = 'ward'`, `drillParentCode = P.code`, `breadcrumbTrail = [VN, P]`, and flies to `P.center`.
- **Ward selection**:
  - Clicking ward `W` (`code: 5-digit`, `parentCode: P.code`) on map (when `!isCompareMode && !isSiteSelectionActive`):
    - Calls `setSelectedRegion(W, null, null)` (strictly zero fabricated stats!).
    - Keeps `activeAdminLevel = 'ward'` and `drillParentCode = P.code` so sibling wards remain rendered.
    - Updates `breadcrumbTrail` to `[VN, P, W]` (or updates via `flyToRegion(W.center, 14.2)`).
- **Breadcrumb Ascent (`navigateToBreadcrumb(index)`)**:
  - `index === 0` (`VN`): ascends to `'province'` overview (`drillParentCode = null`, `breadcrumbTrail = [VN]`), or toggles `'province' <-> 'country'` if already at root.
  - `index === 1` (`Province P`): keeps/sets `activeAdminLevel = 'ward'`, `drillParentCode = P.code`, `breadcrumbTrail = [VN, P]`, flies to `P.center` (`zoom = P.zoom`), and clears ward selection or selects `P`.
- **Compare Mode & Site Selection Guard**:
  - When `isCompareMode` or `isSiteSelectionActive` is `true`, clicking a boundary polygon MUST NOT trigger `drillDownTo`.

---

## 4. `SearchBar.tsx` Contract (`Fuse.js`)

- Indexes `search_index.json` (`3,356` `RegionSearchEntry` records) enriched with `mapping_63_to_34.json` aliases.
- Quick-access defaults when query is empty: `['01', '79', '48', '31', '92']` (Hà Nội, TP. Hồ Chí Minh, Đà Nẵng, Hải Phòng, Cần Thơ).
- Supports accented and unaccented Vietnamese (`normalizeVietnameseText`), 2-digit/5-digit GSO codes, and legacy 63-province aliases (`Bình Dương`, `Bắc Giang`, `Hải Dương`, `Thừa Thiên Huế`, `Bà Rịa - Vũng Tàu`, `Hà Giang`, etc.) displaying a `Đã sáp nhập` / `Post-07/2025` badge pointing to the merged `new34NameVi`.
- Tier badges strictly cover `country` (`Quốc gia` / `Country`), `province` (`Tỉnh / Thành` / `Province / City`), and `ward` (`Phường / Xã / Đặc khu` / `Ward / Commune / Special Zone`) — zero `District` badges.
- Selecting a ward entry sets `activeAdminLevel = 'ward'`, `drillParentCode = entry.parentCode`, updates `breadcrumbTrail = [VN, ParentProvince, Ward]`, triggers lazy load of `wards/{parentCode}.geojson`, flies to `entry.center`, and opens `DetailDrawer`.

---

## 5. Spatial Resolution for Site Selection (`siteDataCache.ts`, `spatial.ts`, `siteAttachment.ts`)

1. `loadCachedBoundaryHierarchy()` loads `[provinces.geojson]` upfront (lightweight, 34 polygons) instead of fetching monolithic `wards.geojson` + `districts.geojson`.
2. In `BaseMap.handleMapClick([lng, lat])`:
   - First resolve the enclosing province `P` using `provinces.geojson`.
   - If `P` is found, lazy-load `loadProvinceWards(P.code)` and pass `[wardsOfP, provinces]` (finest-first) to `analyzeSiteBuffer(...)`.
   - `resolveLocationMarketMetrics` identifies the exact ward `W` (`resolvedRegionCode = W.code`, `resolvedRegionName = W.name`) and automatically walks `parentCode` (`W.parentCode -> P.code`) to resolve official provincial `density` and `ebiScore` from the 35-record datasets.
3. In `isSitePointWithinRegion(siteCenter, selectedRegion, boundaryCollection)`:
   - When `selectedRegion.level === 'ward'` and `selectedRegion.parentCode` is known, lazy-load `loadProvinceWards(selectedRegion.parentCode)` if needed so `turf.booleanPointInPolygon` verifies containment against the actual ward polygon.
