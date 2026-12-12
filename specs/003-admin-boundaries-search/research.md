# Research & Technical Decisions: Administrative Boundaries, Drill-Down & Fuzzy Search

**Feature**: `003-admin-boundaries-search`  
**Date**: 2026-12-12

## 1. Local Tooling & Environment Audit

Verified available tools on the target build environment:
- **Node.js**: `v26.15.0` with `pnpm` `12.22.0` and `tsx` `4.23.15` (existing devDependency).
- **Installed JS Geo Libraries**: `@turf/turf@^7.4.0` (`turf.simplify`, `turf.centerOfMass`, `turf.bbox`, `turf.booleanPointInPolygon`), `fuse.js@^7.5.0`, `maplibre-gl@^6.19.0`, `react-map-gl@^8.1.3`.
- **Python**: `Python 3.14.10` with standard library (`json`, `zipfile`, `csv`, `unicodedata`, `subprocess`) and `osmium` (`pyosmium`).
- **Missing Global CLIs**: `mapshaper`, `ogr2ogr`, `osmium` CLI, `tippecanoe`, `shapely`, `geopandas` are **not** globally installed.
- **Decision**: Implement the Layer 1 boundary build pipeline as a reproducible Node.js/TypeScript or hybrid Python + Node (`@turf/simplify`) script (`scripts/build-boundaries.mjs` using `@turf/turf` + Node `zlib`/Python `zipfile` or `scripts/build-boundaries.py` using pure-Python Ramer-Douglas-Peucker + coordinate rounding, or Node `tsx` script invoking `unzip` + `@turf/simplify`). Using Node (`scripts/build-boundaries.mjs`) with `@turf/turf` (`turf.simplify`, `turf.centerOfMass`, `turf.bbox`) + `child_process.execFileSync('unzip', ...)` / `git -C ... show v2.0.0:...` guarantees **zero external global installs** and uses packages already locked in `package.json`.

## 2. Raw Data Source Selection (`/home/hplab/nocow/proj_clones/web/data/layer1`)

Evaluated all available datasets in `/home/hplab/nocow/proj_clones/web/data/layer1`:

1. **`Free-GIS-Data/Vietnam Administrative Divisions (Pre-2025) - Đơn vị hành chính Việt Nam (Trước 2025)/Provinces_included_Paracel_SpratlyIslands.geojson`** (`4.0 MB`, 65 features):
   - **Decision**: **SELECTED** for `country.geojson` and `provinces.geojson`.
   - **Rationale**: Contains all **63 pre-2025 provinces** (matching the 63 `VN-*` codes in `demographics.json` & `ecommerce.json` 1:1) AND explicitly includes two dedicated island MultiPolygon features: `Hoang Sa (Da Nang city)` and `Truong Sa (Khanh Hoa)`.
   - **Alternatives Rejected**:
     - `data.opendevelopmentmekong.net_vn_iso_province.geojson` (538 split island/mainland features; only 29/63 codes match our `VN-*` ISO codes because it mixes GSO numeric prefixes like `VN-1` and `VN-79` instead of `VN-HN`/`VN-SG`; no explicit Hoàng Sa/Trường Sa features).
     - `gadm/gadm41_VNM_1.json.zip` (63 provinces, but `ISO_1` is `'NA'` for 59/63 provinces and omits Hoàng Sa & Trường Sa).
     - `Free-GIS-Data/... (Post-2025)/Provinces.geojson` (16 MB, 34 merged provinces—does not match the 63 `VN-*` codes in `demographics.json`/`ecommerce.json`, though its `SapNhap` metadata is used for `63 <-> 34` search aliases!).
     - `simplemaps.com_vn.json` (63 provinces, uses non-standard `VN28` IDs and omits Hoàng Sa/Trường Sa).
     - `thienminhcreator.com_vietnam-geojson.zip` (Natural Earth Admin-0 country polygon only; omits Hoàng Sa & Trường Sa).

2. **Country Sovereignty Composition (`public/data/boundaries/country.geojson`)**:
   - **Decision**: Construct `country.geojson` with `code: "VN"`, `name: "Việt Nam"`, `level: "country"`, `center: [106.5, 16.0]` by combining all polygon rings from the 65 features in `Provinces_included_Paracel_SpratlyIslands.geojson` (or dissolving mainland provinces + preserving the Hoàng Sa and Trường Sa MultiPolygons inside one `MultiPolygon` feature `VN`). Merging all outer rings (or simplified provincial exteriors/dissolved mainland + island polygons) into a clean `VN` `MultiPolygon` ensures Hoàng Sa and Trường Sa are always rendered in `country.geojson` while staying well under `1 MB`.
   - Note: In `provinces.geojson` (`63` features), merge `Hoang Sa (Da Nang city)` polygons into `VN-DN` (`Thành phố Đà Nẵng`) and `Truong Sa (Khanh Hoa)` polygons into `VN-34` (`Tỉnh Khánh Hòa`) so `provinces.geojson` has **exactly 63 features** (matching the 63 `VN-*` codes 1:1) while visibly rendering Hoàng Sa and Trường Sa on the provincial map!

3. **District Boundaries (`public/data/boundaries/districts.geojson`, 29 features)**:
   - **Decision**: **SELECTED** `gadm/gadm41_VNM_2.json.zip` (`gadm41_VNM_2.json`, 710 districts) for the 28 standard districts + `Free-GIS-Data/Thu Duc City Data - Thành phố Thủ Đức/ThuDucCity_boundary.json` (or merging GADM2 `Quận 2` + `Quận 9` + `Thủ Đức` if needed; `ThuDucCity_boundary.json` is an exact single polygon for `769` `Thành phố Thủ Đức`!).
   - **Crosswalk**: Use `vietnamese-provinces-database` git tag `v2.0.0` (`dataset-generation-scripts/resources/vn_provinces_ds__15_04_2023.csv`) which maps **29 / 29** 3-digit GSO district codes (`001`..`778`) to official Vietnamese names (`Quận Ba Đình`, `Thành phố Thủ Đức`, etc.) and parent provinces (`VN-HN`, `VN-DN`, `VN-SG`).
   - **Note on GADM2 `ThuDuc` vs `ThuDucCity_boundary.json`**: In GADM 4.1, `VNM.25.24_1` (`ThủĐức`) is the old Quận Thủ Đức before the 2021 merger with Quận 2 and Quận 9; `ThuDucCity_boundary.json` already provides the unified post-2021 `Thành phố Thủ Đức` boundary polygon (`8.6 KB`)! Verify in script that `769` uses `ThuDucCity_boundary.json`.

4. **Ward Boundaries (`public/data/boundaries/wards.geojson`, 20 features)**:
   - **Decision**: **SELECTED** `gadm/gadm41_VNM_3.json.zip` (`gadm41_VNM_3.json`, 11,163 wards), filtered and joined against `vietnamese-provinces-database` tag `v2.0.0` (`vn_provinces_ds__15_04_2023.csv`) which matches **20 / 20** 5-digit ward codes (`00157`..`27478`) across `005` Cầu Giấy (8 wards), `006` Đống Đa (5 wards), `760` Quận 1 (4 wards), and `778` Quận 7 (3 wards).
   - **Special Note on Ward `00211` & `00226`**: In `v2.4.1`, `00211` (`Phường Trung Phụng`) was already merged into `Khâm Thiên` and `00226` was renamed `Phương Liên - Trung Tự`. Using tag `v2.0.0` restores **20 / 20** exact GSO ward matches (`00211` = `Phường Trung Phụng`, `00226` = `Phường Trung Tự`), and both exist verbatim in `gadm41_VNM_3.json` (`TrungPhụng`, `TrungTự`).

## 3. Simplification & File Size Budget (< 2 MB / file)

- Unsimplified `Provinces_included_Paracel_SpratlyIslands.geojson` is `4.1 MB`.
- Simplifying with `@turf/simplify` (`tolerance: 0.004` to `0.006` degrees for provinces/country, `0.0003` for districts, `0.0001` for wards, `highQuality: true`) + rounding all coordinates to `5` decimal places (per `data-contracts.md`, ~1.1m precision) reduces:
  - `country.geojson`: target `< 400 KB`
  - `provinces.geojson` (63 features + Hoàng Sa & Trường Sa): target `< 800 KB`
  - `districts.geojson` (29 features): target `< 400 KB`
  - `wards.geojson` (20 features): target `< 250 KB`
  - `mapping_63_to_34.json`: target `< 25 KB`
- Important safeguard: During simplification, if a small island polygon collapses below 4 vertices, retain its unsimplified/minimal ring (`>= 4` coords) so Hoàng Sa, Trường Sa, Phú Quốc, and Côn Đảo never disappear!

## 4. 4-Level Drill-Down & Layer Synchronization Architecture

- **Current flaw**: `BoundaryLayer.tsx`, `PopulationLayer.tsx`, `EcommerceLayer.tsx`, `MarketFilterPanel.tsx`, `ComparePanel.tsx`, `src/lib/ai/siteAttachment.ts`, and `tests/unit/demographics/demographicsData.test.ts` all hardcode `fetch('/data/boundaries/provinces_sample.geojson')` (only 3 provinces).
- **Decision**:
  1. Introduce a lightweight module-cached boundary loader `src/lib/boundaries.ts` (`loadBoundariesByLevel(level, parentCode?)`, `loadRegionSearchIndex()`, `loadProvince63To34Mapping()`, `loadAllBoundariesMap()`). Never store GeoJSON feature collections in Zustand (Constitution Principle IV).
  2. Add drill-down state to `useMapStore.ts` (owned exclusively by `003`):
     - `activeAdminLevel: AdminLevel` (default `'province'` on initial national overview so all 63 provinces are interactive immediately, with `'country'` accessible via Breadcrumb or zoom-out!). Wait: let's support `'country' | 'province' | 'district' | 'ward'`:
       - Initial load renders `'province'` level (`63` provinces over `country` outline) so users immediately see all 63 provinces colored by Demographics/EBI AND can click `Việt Nam` in the Breadcrumb to switch to the unified `'country'` (`VN`) view!
       - Clicking a province with districts (`VN-HN`, `VN-DN`, `VN-SG`) drills down to `activeAdminLevel = 'district'`, `drillParentCode = province.code`, appends to `breadcrumbTrail`, and flies to the province bounding box/center (`zoom ~ 10.5`).
       - Clicking any of the other 60 provinces (no districts in demo scope) selects that province in `selectedRegion` (opening `DetailDrawer`) without switching to an empty district view!
       - Clicking a district with wards (`005` Cầu Giấy, `006` Đống Đa, `760` Quận 1, `778` Quận 7) drills down to `activeAdminLevel = 'ward'`, `drillParentCode = district.code`, appends to `breadcrumbTrail`, and flies to the district (`zoom ~ 13`).
       - Clicking any of the other 25 districts selects it in `selectedRegion` cleanly.
       - Clicking a ward selects that ward in `selectedRegion` and flies to it (`zoom ~ 14.5`).
  3. **Synchronizing Layers 1, 2, and 3**: `BoundaryLayer.tsx`, `PopulationLayer.tsx`, and `EcommerceLayer.tsx` all subscribe atomically to `(activeAdminLevel, drillParentCode)` from `useMapStore` and call `loadBoundariesByLevel(activeAdminLevel, drillParentCode)`. Thus, drilling into Hanoi causes Layer 1 (Boundary), Layer 2 (Population 2D/3D), and Layer 3 (EBI Choropleth) to simultaneously display Hanoi's 12 districts!
  4. **Conflict Avoidance**: Mount `<AdminBreadcrumb />` in `src/app/page.tsx` (owned by `003`), keep `BaseMap.tsx` untouched by `003` (owned by `004`), and place `003` i18n keys in `src/lib/i18n/boundaryTranslations.ts`. Keep `provinces_sample.geojson` untouched or redirect all 7 references in `src/` and `tests/` to the new boundary files/loader. (Updating all 7 references and removing or keeping `provinces_sample.geojson` only if backwards-compat needed; better to update `demographicsData.test.ts` to assert on `provinces.geojson` + all 113 codes across `country.geojson`, `provinces.geojson`, `districts.geojson`, `wards.geojson`!).
