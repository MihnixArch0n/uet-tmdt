# Quickstart & Verification Guide: 34-Province & 3,321-Ward Migration

**Feature**: `006-34-provinces-merger` | **Branch**: `feat/006-34-provinces-merger`

## 1. Prerequisites

- Read-only external datasets present at `/home/hplab/nocow/proj_clones/web/data/` (`layer1/vietnamese-provinces-database`, `gso/1..4/*.xlsx`, `Báo cáo EBI 2026 v2.8 Final.pdf`, `layer4/geofabrik_vietnam-261211.osm.pbf`).
- Node.js + `pnpm` v12+ (`pnpm install` already completed).
- Python 3 with `osmium` (`pyosmium`) for Layer 4 POI re-extraction.

## 2. Rebuild Static GIS & Market Datasets

```bash
# 1. Build Layer 1 boundaries (country, 34 provinces, 34 lazy ward files, search_index, mapping_63_to_34)
node scripts/build-boundaries.mjs

# 2. Build Layer 2 (demographics.json) & Layer 3 (ecommerce.json) from GSO 2025 + VECOM EBI 2026 + 63->34 weighted baseline
python3 scripts/build-market-data.py

# 3. Re-extract Layer 4 POIs against the new 34-province boundaries (2-digit GSO regionCode)
python3 scripts/extract-pois.py
```

### Expected Asset Checks

- `public/data/boundaries/districts.geojson`, `wards.geojson`, `provinces_sample.geojson` do **not** exist.
- `public/data/boundaries/provinces.geojson` has `34` features (`"01"`–`"96"`), normalized `"22"` (`Tỉnh Quảng Ninh`), `"24"` (`Tỉnh Bắc Ninh`), `"75"` (`Tỉnh Đồng Nai`).
- `public/data/boundaries/wards/` has `34` files (`"01.geojson"`..`"96.geojson"`), summing to `3,321` wards (including `20333` Đặc khu Hoàng Sa under `"48"` and `22736` Đặc khu Trường Sa under `"56"`), every file `< 2 MB`.
- `public/data/boundaries/search_index.json` has `3,356` geometry-free entries; `mapping_63_to_34.json` has `63` entries.
- `public/data/demographics.json` and `public/data/ecommerce.json` each have strictly `35` records (`"VN"` + `34` provinces), zero ward records, and explicit `estimatedFields`.
- `public/data/pois.geojson` has `100%` of features tagged with valid 2-digit GSO `regionCode` (`"01"`–`"96"`).

## 3. Run Quality Gates & Test Suites

```bash
# Typecheck + production Next.js build
pnpm run build

# ESLint check
pnpm run lint

# Unit tests (boundaries, demographics, ecommerce, site-selection, ai-consultant)
pnpm test

# Full Playwright suite (integration, UI, E2E)
pnpm test:pw
```

## 4. Manual Interactive Verification Checklist

1. **National -> 34-Province Landing**: Open `http://localhost:3000`; verify Network tab fetches `provinces.geojson` & `search_index.json` (and **0** `wards/*.geojson` files on boot). Confirm Hoàng Sa & Trường Sa are visible.
2. **Direct Province -> Ward Drill-Down**: Click any province (e.g., Hà Nội `"01"`, Đà Nẵng `"48"`, Lâm Đồng `"68"`); verify `wards/{code}.geojson` lazy-loads, breadcrumb shows `Việt Nam > [Province]` (zero `District` badges), and all wards render.
3. **Strict No-Fabrication Ward `DetailDrawer`**: Click any ward; verify KPI cards & Recharts charts are **omitted**, and only ward `name`, `code`, `unitType`, `areaKm2`, real local POIs, and the **1-click parent province jump** appear. Click the parent-province button to jump to full GSO 2025 / EBI 2026 provincial metrics cleanly without provenance blocks or badges.
4. **Fuzzy Search (`63 -> 34` & Wards)**: Search `"Binh Duong"` -> jumps to `Thành phố Hồ Chí Minh` (`"79"`) with merge alias tag; search `"Hoang Sa"` -> lazy-loads `48.geojson`, drills to Đà Nẵng, and focuses `Đặc khu Hoàng Sa` (`"20333"`).
5. **Site Selection & AI Consultant**: Drop a 3km Site Selection pin in Hanoi (`[105.85, 21.03]`) -> verifies ward resolution + province density/EBI fallback scoring; open AI Consultant -> verifies grounded report & fallback behavior.
