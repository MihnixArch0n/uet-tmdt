# Quickstart & Verification Guide: Layer 1 Boundaries, Drill-Down & Search

**Feature**: `003-admin-boundaries-search`

## 1. Build Static Boundary Files (Local-Only Extraction)

```bash
node scripts/build-boundaries.mjs
```

Expected output:
- Generates `public/data/boundaries/{country,provinces,districts,wards}.geojson` and `mapping_63_to_34.json`.
- Logs feature counts (`1 + 63 + 29 + 20 = 113`) and byte sizes (all strictly `< 2,097,152` bytes).

## 2. Automated Verification Gate

```bash
pnpm test
pnpm run lint
pnpm run build
```

Verify in `tests/unit/boundaries/boundariesData.test.ts` and `tests/unit/demographics/demographicsData.test.ts`:
- `100%` match across all `113` `code` IDs (`country.geojson`, `provinces.geojson`, `districts.geojson`, `wards.geojson` vs `demographics.json` & `ecommerce.json`).
- Zero duplicate codes; every feature conforms to `RegionProperties` (`code`, `name`, `level`, `center: [lng, lat]`).
- Every file under `public/data/boundaries/` is `< 2 MB`.
- `country.geojson` and `provinces.geojson` explicitly contain Hoàng Sa (`> 111°E, ~16.5°N`) and Trường Sa (`> 111°E, ~8–11°N`) polygon coordinates.
- `normalizeVietnameseText()` and search matching resolve accented, unaccented, and `63 <-> 34` province aliases.

## 3. Manual E2E Walkthrough

1. Run `pnpm run dev` and open `http://localhost:3000`.
2. Confirm all 63 provinces + Hoàng Sa + Trường Sa render on the map with Demographic/EBI shading.
3. Click **Thành phố Hà Nội** -> map zooms to Hanoi, displays 12 districts, updates `AdminBreadcrumb` to `Việt Nam > Thành phố Hà Nội`, opens `DetailDrawer`.
4. Click **Quận Cầu Giấy** -> map zooms to Cầu Giấy, displays 8 wards, updates breadcrumb to `Việt Nam > Thành phố Hà Nội > Quận Cầu Giấy`.
5. Click `Việt Nam` in breadcrumb -> returns smoothly to national 63-province view.
6. Type `cau giay`, `Hoang Sa` / `Da Nang`, `quan 7`, `Hue`, and `Binh Duong` in `SearchBar` -> verify instant ranked suggestions, keyboard selection, `flyTo`, and synced `DetailDrawer`.
