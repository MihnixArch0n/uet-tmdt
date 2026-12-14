# Research & Data Provenance: Vietnam Post-01/07/2025 34-Province & 3,321-Ward Migration

**Feature**: `006-34-provinces-merger` | **Date**: 2026-12-13 | **Data Root**: `/home/hplab/nocow/proj_clones/web/data/` (read-only)

---

## 1. Layer 1 Administrative Boundary Source Selection

### Decision
Use `/home/hplab/nocow/proj_clones/web/data/layer1/vietnamese-provinces-database` (**tag `v5.2.0`**, `LatestDecree: "388/NQ-UBTVQH16"`, generated `2026-09-20T13:13:17Z`) as the single authoritative source for post-01/07/2025 34-province and 3,321-ward geometries and official GSO codes.

### Inspection Findings & Alternatives Rejected
1. **`Free-GIS-Data/Vietnam Administrative Divisions (Post-2025) - Đơn vị hành chính Việt Nam (Từ 2025)/Provinces.geojson`** (REJECTED):
   - File size: `15.19 MB` unsimplified.
   - **Critical data integrity defect**: Although `features.length === 34`, inspection of `properties.TinhThanh` reveals only **33 unique province names** because **`Lạng Sơn` appears twice** while **`Hồ Chí Minh` and `Đồng Tháp` are completely missing** (`Counter` check confirmed `{'Lạng Sơn': 2}` and missing `{'Hồ Chí Minh', 'Đồng Tháp'}`).
   - Contains no ward polygons (`commune_headquarters_southwest.geojson` only contains point locations for southwest communes).
2. **`vietnamese-provinces-database` (`v5.2.0`)** (CHOSEN):
   - `json/full_json_generated_data_vn_units.json` (`1.51 MB`) contains **exactly 34 provinces** and **3,321 wards** (`709 Phường`, `2,599 Xã`, `13 Đặc khu` / `Đặc khu tại hải đảo`).
   - `json/geojson/` contains 34 province directories (`01_ha_noi` .. `96_ca_mau`), each with `{province}.geojson` and a `wards/` subdirectory containing individual `{wardCode}_{slug}.geojson` files.
   - **Sovereignty & Special Zones verified**:
     - `48_da_nang/wards/20333_hoang_sa.geojson` -> `Đặc khu Hoàng Sa` (`code: "20333"`, `MultiPolygon`, `areaKm2: 350`). `48_da_nang.geojson` spans bbox `[107.208588, 14.953287, 112.736122, 17.120279]` (`53` polygons, including Hoàng Sa).
     - `56_khanh_hoa/wards/22736_truong_sa.geojson` -> `Đặc khu Trường Sa` (`code: "22736"`, `MultiPolygon`, `areaKm2: 496.3`). `56_khanh_hoa.geojson` spans bbox `[108.549378, 7.183812, 117.827998, 12.869092]` (`164` polygons, including Trường Sa).
     - All 13 Special Zones (`Đặc khu`) are present: Vân Đồn (`06994`), Cô Tô (`07192`), Cát Hải (`11914`), Bạch Long Vĩ (`11948`), Cồn Cỏ (`19742`), Hoàng Sa (`20333`), Lý Sơn (`21548`), Trường Sa (`22736`), Phú Quý (`23272`), Côn Đảo (`26732`), Phú Quốc (`31078`), Thổ Châu (`31105`), Kiên Hải (`31108`).

### Required Normalization Rules for VPD `v5.2.0`
1. **Fix 3 mislabeled `Thành phố` -> `Tỉnh` entries**:
   Inspection of `full_json_generated_data_vn_units.json` confirmed three provinces are mislabeled as `Thành phố` (`Thành phố trực thuộc trung ương`) in VPD `v5.2.0`:
   - `"22"`: `"Thành phố Quảng Ninh"` -> normalize to **`"Tỉnh Quảng Ninh"`**
   - `"24"`: `"Thành phố Bắc Ninh"` -> normalize to **`"Tỉnh Bắc Ninh"`**
   - `"75"`: `"Thành phố Đồng Nai"` -> normalize to **`"Tỉnh Đồng Nai"`**
   Only 6 municipalities are `Thành phố`: Hà Nội (`"01"`), Hải Phòng (`"31"`), Huế (`"46"`), Đà Nẵng (`"48"`), Hồ Chí Minh (`"79"`), Cần Thơ (`"92"`). The remaining 28 are `Tỉnh`.
2. **Vietnamese tone normalization**:
   VPD uses old-style tone placement on `"38"` (`Tỉnh Thanh Hoá`) and `"56"` (`Tỉnh Khánh Hoà`), whereas GSO 2025 spreadsheets use `Thanh Hóa` and `Khánh Hòa`. Our build script and `normalizeVietnameseText()` MUST match across diacritic/tone variants and expose canonical display names consistently.

---

## 2. Adaptive Ward Simplification & Lazy Partitioning Strategy

### Raw Size Constraint
Summing all 3,321 raw ward GeoJSON files under `vpd/json/geojson/*/wards/*.geojson` yields **592.25 MB** raw. Even single provinces exceed 30–44 MB raw (e.g., `68_lam_dong`: `43.70 MB` across 124 wards; `52_gia_lai`: `34.36 MB` across 135 wards; `66_dak_lak`: `33.72 MB` across 102 wards; `08_tuyen_quang`: `30.99 MB`; `75_dong_nai`: `30.81 MB`). Delivering a monolithic `wards.geojson` is impossible under the `< 2 MB/file` rule.

### Solution
1. **Per-province ward partitioning**: Output 34 GeoJSON files at `public/data/boundaries/wards/{provinceCode}.geojson` (e.g., `01.geojson` .. `96.geojson`).
2. **Adaptive `@turf/turf` simplification loop**:
   - Round coordinates to 5 decimal places (`~1.1 m` precision).
   - Start from a fine tolerance (e.g., `0.0005` degrees for wards, `0.0045` for mainland provinces, `0.001` for island polygons).
   - For each province ward collection `wards/{provinceCode}.geojson`, check `Buffer.byteLength(JSON.stringify(collection), 'utf8')`. If `>= 2,097,152` bytes (`2 MB`), step up tolerance iteratively (e.g., `0.0008`, `0.0012`, `0.0018`, `0.0025`, `0.0035`) until serialized size `< 2 MB` (target comfortable headroom `< 1.8 MB`).
   - **Tiny-island / small-ward safeguard**: If `turf.simplify()` reduces any polygon ring to `< 4` points or drops a polygon, retain the original unsimplified (5-decimal rounded) ring so small island wards (`Đặc khu Hoàng Sa`, `Đặc khu Trường Sa`, `Bạch Long Vĩ`, `Cồn Cỏ`, `Lý Sơn`, `Côn Đảo`) never vanish.
3. **Largest-polygon mainland centroid**:
   - For provinces with distant islands (`"48"` Đà Nẵng, `"56"` Khánh Hòa, `"79"` TP. HCM, `"91"` An Giang, `"31"` Hải Phòng, `"22"` Quảng Ninh), compute `center` from the largest-area mainland polygon (`turf.centerOfMass` with `turf.pointOnFeature` fallback) and `bbox` from the mainland polygon (or full geometry for non-archipelago provinces) so `flyTo` centers on the mainland while preserving island geometry.
4. **Geometry-free `search_index.json`**:
   - Pre-generate `public/data/boundaries/search_index.json` containing all `3,356` units (`1` country + `34` provinces + `3,321` wards) with `code`, `name`, `normalizedName`, `level`, `parentCode`, `parentName`, `unitType`, `areaKm2`, `aliases`, `normalizedAliases`, `center`, `zoom` — zero polygon coordinates — keeping boot search latency `< 100ms` without fetching any ward GeoJSON.
5. **Remove legacy boundary files**: Delete `public/data/boundaries/districts.geojson`, `public/data/boundaries/wards.geojson`, and `public/data/boundaries/provinces_sample.geojson`.

---

## 3. Layer 2 (`demographics.json`) Provenance — Official GSO 2025

### Official Sources Inspected (`/home/hplab/nocow/proj_clones/web/data/gso/`)
1. **`gso/1/PL.V02.01.xlsx`** — *"Diện tích, dân số và mật độ dân số phân theo địa phương (2025)"*:
   - 35 matching rows: `CẢ NƯỚC` (`332,144.37 km²`, `102,345.32 nghìn người` = `102,345,320`, density `308.14` người/km²) + all 34 post-merger provinces (e.g., `Hà Nội`: `3,359.84 km²`, `8,857.53 nghìn người`, `2,636.29 người/km²`; `TP. Hồ Chí Minh`: `6,796.91 km²`, `13,803.80 nghìn người`, `2,030.89 người/km²`).
2. **`gso/2/PL.V02.02-04.xlsx`** — *"Dân số trung bình phân theo địa phương, giới tính và thành thị nông thôn (Sơ bộ 2025)"*:
   - 35 matching rows: Total, Male (`Nam`), Female (`Nữ`), Urban (`Thành thị`), Rural (`Nông thôn`) in thousand persons.
   - Used to compute exact 2025 `genderRatio: { male, female }` (%, rounded to 1 decimal summing to 100.0) and `urbanizationRate` (`(urban / total) * 100`, rounded to 1 decimal).

### Population-Weighted `63 -> 34` Aggregation for `ageGroups`
- Neither GSO 2025 table publishes provincial 4-bracket age splits (`under18`, `genZ`, `workingAge`, `above45`).
- Using the legacy 63-province `demographics.json` + `mapping_63_to_34.json` (`VN-*` -> `new34Code` `"01"`..`"96"`), compute population-weighted averages across each new province's constituent legacy provinces (`sum(legacy.pop * legacy.ageGroup[k]) / sum(legacy.pop)`), normalized to sum to `100.0%`.
- **Internal Dataset Tagging**: Explicitly set `dataSource: 'official'` (and `estimatedFields: ['ageGroups']`) with `referenceYear: 2025` and `sourceLabel: 'Cục Thống kê / GSO (Niên giám 2025); cơ cấu nhóm tuổi quy đổi 63→34 theo tỷ trọng dân số'`. Every record in `demographics.json` retains `estimatedFields: ['ageGroups']` as internal dataset metadata in `public/data/` (not rendered as UI provenance badges).

### Population Scale Calibration
- Post-merger TP. Hồ Chí Minh population is `13,803,800` (vs. `~9.5M` pre-merger).
- `POPULATION_TOTAL_STOPS` in `src/components/layers/populationConstants.ts` MUST extend its upper stop from `9,500,000` (`9.5M+`) to `14,000,000` (`14M+`) so TP. HCM (`13.8M`) and Hà Nội (`8.86M`) remain visually differentiated on 2D Choropleth and 3D Extrusion maps.

---

## 4. Layer 3 (`ecommerce.json`) Provenance — VECOM EBI 2026 & GSO 2025

### Official Sources Inspected
1. **`Báo cáo EBI 2026 v2.8 Final.pdf` (VECOM, pp. 55–59)**:
   - **Page 58–59 (`Bảng xếp hạng & Hình 49`)**: Official `ebiScore` (`0–100`) and `ebiRank` (`1..34`) for all 34 post-merger provinces! Top 3: `Tp. Hồ Chí Minh` (`91.1`, #1), `Hà Nội` (`87.5`, #2), `Đà Nẵng` (`22.3`, #3); #4 `Bắc Ninh` (`17.9`), #5 `Hải Phòng` (`17.9`), ..., #34 `Điện Biên` (`4.2`). National average noted on p. 58: `15.8` points (`"VN"` has `ebiScore: 15.8`, `ebiRank: null`, `ebiSubIndices: null`).
   - **Page 55 (`Hình 46`)**: `humanResourcesInfra` (*Chỉ số Hạ tầng và Nguồn nhân lực*) for all 34 provinces (`Hà Nội` `92.4`, `Tp. Hồ Chí Minh` `75.9`, ..., `Sơn La` `5.7`).
   - **Page 56 (`Hình 47`)**: `b2c` (*Chỉ số về giao dịch B2C*) for all 34 provinces (`Tp. Hồ Chí Minh` `93.4`, `Hà Nội` `92.6`, ..., `Vĩnh Long` `2.7`).
   - **Page 57 (`Hình 48`)**: `b2b` (*Chỉ số về giao dịch B2B*) for all 34 provinces (`Tp. Hồ Chí Minh` `92.2`, `Hà Nội` `79.9`, ..., `Sơn La` `2.6`).
   - *Methodology note (p. 54)*: Composite weights are `B2C 60% + B2B 30% + Infrastructure 10%`.
2. **`gso/3/PL.V14.11.xlsx`** — *"Thu nhập bình quân đầu người một tháng (Sơ bộ 2025)"*:
   - 35 matching rows in thousand VND/month (e.g., `CẢ NƯỚC`: `6,005.14` -> `6,005,140` VND; `Hà Nội`: `8,374.25` -> `8,374,250` VND; `TP. Hồ Chí Minh`: `8,063.51` -> `8,063,510` VND). **100% non-null across all 35 records**.
3. **`gso/4/PL.V08.01.xlsx`** — *"Tổng mức bán lẻ hàng hóa và doanh thu dịch vụ tiêu dùng (Sơ bộ 2025)"*:
   - 35 matching rows in Billion VND (`Tỷ đồng`) (e.g., `CẢ NƯỚC`: `7,102,984.5`; `TP. Hồ Chí Minh`: `1,585,693.1`; `Hà Nội`: `780,610.2`). **100% non-null across all 35 records** (resolving legacy gaps where `totalRetailSales` was `null` in many provinces).

### Population-Weighted `63 -> 34` Aggregation for Behavioral Estimates
- `monthlyOnlineOrders`, `avgOrderValue`, and `topCategories` are aggregated from the legacy 63-province baseline via population-weighted averaging per `new34Code` (merging category shares proportionally and re-normalizing top 4 categories to 100%).
- Explicitly tagged in `estimatedFields: ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories']` with `dataSource: 'official'` (denoting official core EBI 2026 & GSO 2025 metrics with tagged weighted estimates), `referenceYear: 2026`, and `sourceLabel: 'VECOM EBI 2026 & Cục Thống kê (GSO 2025); đơn hàng/AOV/ngành hàng quy đổi 63→34'`.

---

## 5. Layer 4 (`pois.geojson`) Re-Extraction

- `scripts/extract-pois.py` already reads `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` via `pyosmium` and uses `ProvinceLookup.from_sources()` reading `public/data/boundaries/provinces.geojson`.
- Currently `ProvinceLookup.from_sources()` line 254 checks `str(props["code"]).startswith("VN-")`. Updating that filter to accept 2-digit GSO codes (`/^\d{2}$/`) and removing the legacy `FREE_GIS_PROVINCE_MAP` fallback (or updating fallback to 34 provinces) re-tags all ~2,029 OSM POIs directly with official 2-digit GSO `regionCode` (`"01"`–`"96"`), eliminating all legacy `VN-*` codes.

---

## 6. Strict No-Fabrication Ward UX & Site Scoring Resolution

1. **Zero ward statistical records**: `demographics.json` and `ecommerce.json` contain strictly 35 records (`VN` + 34 provinces). No ward statistics are invented, dis-aggregated, or backfilled into JSON.
2. **Ward `DetailDrawer` behavior**: When `selectedRegion.level === 'ward'`, `DetailDrawer` OMITS all statistical KPI cards (`population`, `density`, `ebiScore`, `coreShoppers`, `urbanizationRate`, `avgMonthlyIncome`, `totalRetailSales`) and all 4 Recharts charts (`DemographicCharts`), displaying instead:
   - Ward badge (`Phường` / `Xã` / `Đặc khu`), official 5-digit GSO `code`, `name`, `areaKm2`, and parent province label.
   - Real local POIs matched within the ward polygon (`turf.booleanPointInPolygon` against the already-loaded ward geometry) or province fallback count with clear scope label.
   - Explicit analytical notice explaining that Vietnam's GSO/VECOM statistical indicators are published at the Provincial & National level (`34` provinces + `VN`) rather than fabricated at the ward level.
   - **1-click jump button** to parent province (`parentCode`), which immediately loads the parent province's `DetailDrawer` (and zooms/highlights cleanly).
3. **3-Concentric-Ring Site Selection at Ward Granularity**:
   - `siteDataCache.ts` loads `provinces.geojson` (`34` features) upfront when Site Selection Mode activates.
   - On map click `[lng, lat]`, `spatial.ts` first finds the enclosing province (`"01"`..`"96"`), lazy-loads `/data/boundaries/wards/{provinceCode}.geojson`, resolves the exact enclosing ward (`resolvedRegionCode`, `resolvedRegionName`), and walks `parentCode` up to the province to retrieve official `density` and `ebiScore` from the 35-record datasets.
