# Research & Technical Decisions: Logistics & Retail POIs and 3-Concentric-Ring Site Selection

**Feature**: `004-poi-site-selection`  
**Date**: 2026-12-12

## 1. Local OSM PBF Tooling & Extraction Verification

- **Source File**: `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` (`320 MB`, read-only).
- **Verified Runtime Tools**:
  - `python3` (`3.14.10`) with **`osmium` (`pyosmium`)** installed and verified!
  - `osmium.FileProcessor` + `with_locations(osmium.index.create_map("flex_mem"))` + C++ `osmium.filter.EntityFilter(NODE | WAY)` + `osmium.filter.TagFilter(...)` scans the entire `320 MB` PBF in **5.51 seconds**, yielding `2,804+` nodes and `3,888+` ways (`3,943` matched objects with valid coordinates, `3,182` named).
  - **Overpass API is strictly forbidden**: All POI extraction MUST run offline against the local `.osm.pbf` file via `scripts/extract-pois.py`.
- **Rationale for `pyosmium` over Node PBF parsers**: `pyosmium` is already installed natively in system Python, resolves way node coordinates in C++ memory (`flex_mem`) in ~5.5s, and handles both Point `nodes` and polygon `ways` (computing geometric centroids `[avg_lon, avg_lat]` for malls/warehouses/supermarkets mapped as building footprints).

## 2. OSM Tag Classification, Urban Prioritization & Deduplication

- **Category Mapping (`PoiCategory`)**:
  1. `post_office`: `amenity=post_office`, `amenity=parcel_locker`, or `office=courier`/`amenity=courier` matching postal/express brands (`Viettel Post`, `Vietnam Post`/`VNPost`, `Bưu điện`, `Bưu cục`, `EMS`, `Giao Hàng Tiết Kiệm`/`GHTK`, `Giao Hàng Nhanh`/`GHN`, `J&T Express`, `Shopee Express`/`SPX`, `Best Express`, `Ninja Van`).
  2. `logistics_hub`: `office=logistics`, `amenity=courier` / `office=courier` / `building=warehouse` / `landuse=industrial` where name/brand indicates sorting hub, transfer hub, or fulfillment center (`hub`, `trung chuyển`, `phân loại`, `logistics`, `fulfillment`, `chành xe`, `DHL`, `FedEx`, `Kerry`, `Lazada`).
  3. `warehouse`: `building=warehouse` (or `man_made=storage_tank` excluded, named `kho`, `tổng kho`, `warehouse`, `depot`, `kho vận`).
  4. `mall`: `shop=mall` or `shop=department_store` (when named mall/TTTM/plaza/Vincom/Aeon/Lotte/Crescent/Takashimaya/Gigamall/Estella/SC VivoCity, filtering out small non-retail shops like motorbikes/fabric stores tagged `department_store`).
  5. `supermarket`: `shop=supermarket` (or `WinMart`, `Co.opmart`, `GO!`, `Big C`, `Mega Market`, `Emart`, `Tops Market`, `Bách Hóa Xanh`, `FujiMart`, `BRGMart`, `Lotte Mart`, excluding wet markets like `Chợ ...` unless clearly supermarket).
- **Urban Prioritization & File Size Budget**:
  - Verified raw urban hub yields: Hà Nội (`672`), TP.HCM (`654`), Đà Nẵng (`65`), Hải Phòng (`52`), Cần Thơ (`75`), plus major provinces (`Bình Dương`, `Đồng Nai`, `Khánh Hòa`, `Huế`, `Bắc Ninh`, `Quảng Ninh`).
  - Keep all valid named POIs in major urban hubs (HN, SG, DN, HP, CT, BD, ĐNai) + major branded POIs nationwide, cap/prune unnamed generic rural buildings (`building=warehouse` without `name`), and round coordinates to 5 decimal places. Target output: ~`1,200–2,500` clean POIs in `public/data/pois.geojson` (`< 800 KB` total).
- **Deduplication Strategy**:
  - OSM often maps both a `way` polygon and a `node` inside it for the same mall/post office. Sort ways/richly-tagged nodes first, then deduplicate any POI whose normalized name (or same `category` + `brand`) is within `80 meters` (haversine) of an already-accepted POI.
- **`regionCode` Assignment**:
  - Load `public/data/boundaries/` (`wards.geojson` -> `districts.geojson` -> `provinces.geojson`, or fallback to `Free-GIS-Data` Pre-2025 provinces if `003` hasn't merged yet) and perform pure-Python point-in-polygon (ray casting) + nearest-centroid fallback so every POI receives an exact `code` matching the 113-code contract (preferring `VN-HN`/`VN-SG`/`VN-DN` or district/ward code — note `src/lib/ai/context.ts` checks `feature.properties?.regionCode === regionCode`, so storing the **province `VN-*` code** when district/ward isn't matched, OR even better: wait — let's check `src/lib/ai/context.ts`!).
  - **Important Check on `src/lib/ai/context.ts` lines 80-82**:
    `const matching = poisGeoJson.features.filter((feature) => feature.properties?.regionCode === regionCode);`
    Look! `context.ts` does an **exact equality check** `feature.properties?.regionCode === regionCode`! And `src/types/market.ts` says `regionCode: string; // Parent province or district code`. If a user selects Province `VN-HN`, `regionCode === 'VN-HN'` matches all Hanoi POIs ONLY if `regionCode` is `'VN-HN'`! Wait: what if `regionCode` is `'005'` (district)? Then `context.ts` for `VN-HN` wouldn't count `'005'` unless `regionCode` is province code `'VN-HN'`! Therefore, setting `regionCode` to the **parent Province ISO code (`VN-HN`, `VN-SG`, `VN-DN`, etc.)** guarantees `aggregatePoiSummary('VN-HN', ...)` in `context.ts` counts ALL POIs in Hanoi accurately, while optionally storing `districtCode` / `wardCode` as extra non-breaking metadata or computing 3-ring spatial counts via Turf distance! That is a critical integration insight.

## 3. PoiLayer Visualization & Clustering (`src/components/layers/PoiLayer.tsx`)

- **Native MapLibre Clustering** (per `.agents/rules/gis-maplibre.md`):
  - `<Source id="pois-source" type="geojson" data={pois} cluster={true} clusterMaxZoom={14} clusterRadius={50}>`
  - Cluster circle layer (`clusters`), cluster count symbol layer (`cluster-count`), and click-to-zoom (`getClusterExpansionZoom` -> `map.easeTo`).
- **Distinct Logistics vs. Retail Styling**:
  - Register crisp programmatic SVG/canvas icons via `map.addImage(...)` (e.g., `poi-logistics-warehouse`, `poi-logistics-post`, `poi-logistics-hub`, `poi-retail-mall`, `poi-retail-supermarket`) OR dual-ring styled circle + symbol layers (using `addImage` guarded by `map.hasImage` & `styleimagemissing` so theme switching between Light/Dark basemaps never loses icons!).
  - **Color palette**:
    - Logistics (`warehouse`, `post_office`, `logistics_hub`): `#ea580c` / `#dc2626` / `#f97316` (warm orange/red)
    - Retail (`mall`, `supermarket`): `#2563eb` / `#7c3aed` (cool blue/violet)
- **Rich Popup**:
  - Clicking an unclustered point (when `!isSiteSelectionActive`) opens a `<Popup>` displaying `name`, category pill, `brand` (if present), `address`, `regionCode`, and a **"Evaluate 3km Site Here"** button that triggers `analyzeSiteBuffer` right at that POI's coordinates!

## 4. 3-Concentric-Ring Site Scoring Algorithm (`src/lib/spatial.ts`)

Authoritative algorithm from `tmp/thuat_toan_cham_diem.md` & Constitution Section 5:
1. **Inputs**:
   - `centerLngLat: [number, number]`
   - `poisGeoJson`: Layer 4 `FeatureCollection`
   - `demographicsList`: `DemographicMetric[]` (from `demographics.json`)
   - `ecommerceList`: `EcommerceMetric[]` (from `ecommerce.json`)
   - `boundaryGeoJson`: Layer 1 boundaries (`wards` -> `districts` -> `provinces`) to resolve the active region's real `density` ($\text{people/km}^2$) and `ebiScore` ($0\text{–}100$).
   - `weights`: `{ population: number; ebi: number; logistics: number; competition: number }` (defaults `w1=0.35, w2=0.35, w3=0.30, w4=0.20`).
2. **Step 1 — Reachable Population & Exclusion Threshold (`< 5,000`)**:
   - Ring geometric areas:
     - Ring 1 (`0–1km`): $A_1 = \pi (1^2) = \pi \approx 3.14159\text{ km}^2$
     - Ring 2 (`1–2km`): $A_2 = \pi (2^2 - 1^2) = 3\pi \approx 9.42478\text{ km}^2$
     - Ring 3 (`2–3km`): $A_3 = \pi (3^2 - 2^2) = 5\pi \approx 15.70796\text{ km}^2$
   - Resolve local `density` ($\text{people/km}^2$) and `ebiScore` from the finest containing polygon (`ward` -> `district` -> `province`, falling back up parent hierarchy if `density` is `null`; if the point is outside all Vietnam polygons, e.g., open sea, `density = 0`).
   - Compute per-ring reachable population: $D_k = A_k \times \text{density}$ for $k \in \{1, 2, 3\}$.
   - Total `3km` population: $D_{\text{total,3km}} = D_1 + D_2 + D_3 = 9\pi \times \text{density}$.
   - **Exclusion Rule**: If $D_{\text{total,3km}} < 5{,}000$, immediately return `suitabilityScore = 0` (`isExclusionTriggered = true`).
3. **Step 2 — Exclusive Ring Assignment & Distance Decay**:
   - For each POI in `poisGeoJson`, compute $d = \text{turf.distance}(\text{center}, \text{poi}, \{\text{units: 'kilometers'}\})$:
     - $0 \le d \le 1$: Ring 1 ONLY
     - $1 < d \le 2$: Ring 2 ONLY
     - $2 < d \le 3$: Ring 3 ONLY
     - $d > 3$: ignored
   - Logistics categories ($L$): `warehouse`, `post_office`, `logistics_hub`.
   - Competition categories ($C$): `mall`, `supermarket`.
   - Decayed values:
     - $D_{\text{adj}} = 1.0 \cdot D_1 + 0.7 \cdot D_2 + 0.4 \cdot D_3$
     - $L_{\text{adj}} = 1.0 \cdot L_1 + 0.6 \cdot L_2 + 0.3 \cdot L_3$
     - $C_{\text{adj}} = 1.0 \cdot C_1 + 0.5 \cdot C_2 + 0.2 \cdot C_3$
4. **Step 3 — Fixed National Min-Max Normalization `[0, 100]` & Weighted Score**:
   - Fixed national bounds $(X_{\min}, X_{\max})$:
     - $D_{\min} = 5{,}000$, $D_{\max} = 500{,}000$
     - $E_{\min} = 0$, $E_{\max} = 100$
     - $L_{\min} = 0$, $L_{\max} = 25$
     - $C_{\min} = 0$, $C_{\max} = 20$
   - $X_{\text{norm}} = \min(100, \max(0, \frac{X - X_{\min}}{X_{\max} - X_{\min}} \times 100))$
   - $\text{Score} = \text{Math.round}(\max(0, \min(100, w_1 D_{\text{norm}} + w_2 E_{\text{norm}} + w_3 L_{\text{norm}} - w_4 C_{\text{norm}})))$
   - Note: Keep `analyzeSiteBuffer(centerLngLat, radiusKm, poisGeoJson, options?)` backwards-compatible if called with 2–3 args in legacy tests, while `SiteSelectionTool` and `BaseMap` pass the full datasets + weights!

## 5. Parallel File Isolation with `003-admin-boundaries-search`

- `004` creates `src/types/site-selection.ts`, `src/store/useSiteScoringStore.ts`, `src/lib/i18n/siteTranslations.ts`, `src/components/layers/SiteBufferLayer.tsx`, `scripts/extract-pois.py`, and `tests/unit/site-selection/*.test.ts`.
- `004` owns `BaseMap.tsx`, `PoiLayer.tsx`, `src/lib/spatial.ts`, `src/components/decision/SiteSelectionTool.tsx`, and `public/data/pois.geojson`.
- `004` does **NOT** edit `src/types/market.ts`, `src/store/useMapStore.ts`, `src/lib/i18n/translations.ts`, `src/app/page.tsx`, `src/lib/ai/*`, `BoundaryLayer.tsx`, `PopulationLayer.tsx`, or `EcommerceLayer.tsx`.
- Live sync to AI Consultant works via `useMapStore.getState().setLastSiteAnalysis(result)` (since `SiteAnalysisResult` fields `center`, `radiusKm`, `estimatedPopulation`, `competitorCount`, `logisticsHubCount`, `suitabilityScore`, `recommendations` remain 100% compatible).
