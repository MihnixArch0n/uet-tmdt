# Quickstart & Verification Guide: Layer 4 POIs & 3-Concentric-Ring Site Selection

**Feature**: `004-poi-site-selection`

## 1. Extract & Normalize Local OSM POIs

```bash
python3 scripts/extract-pois.py
```

Expected output:
- Reads `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` locally in `< 15s` (no Overpass API calls).
- Writes `public/data/pois.geojson` (`< 1.5 MB`, `>= 1,000` deduplicated POIs across HN, HCM, Da Nang, and major cities).

## 2. Automated Verification Gate

```bash
pnpm test
pnpm run lint
pnpm run build
```

Verify in `tests/unit/site-selection/spatial.test.ts` and `tests/unit/site-selection/poisData.test.ts`:
- `pois.geojson` conforms 100% to `PoiProperties` (`id`, `name`, `category`, `address`, `regionCode`) and valid `[lng, lat]` coordinates.
- Exclusion rule: `< 5,000` reachable population within 3km returns `suitabilityScore === 0` and `isExclusionTriggered === true`.
- Ring exclusivity: POIs at `0.5km`, `1.0km`, `1.5km`, `2.0km`, `2.5km`, `3.0km`, `3.1km` map into exact rings `1, 1, 2, 2, 3, 3, null` with zero double-counting.
- Distance decay & Min-Max `[0, 100]` math matches hand-calculated expected scores across default, O2O, and Logistics presets.

## 3. Manual E2E Walkthrough

1. Run `pnpm run dev` and open `http://localhost:3000`.
2. Toggle Layer 4 (**Kho bãi & Điểm bán lẻ**) -> observe clustered counts at national zoom; zoom into Hanoi / HCMC -> verify clusters expand into distinct Logistics vs. Retail icons; click a POI -> inspect rich popup.
3. Click **Đánh Giá Vị Trí Vùng Đệm** -> click an urban point in Cầu Giấy (Hanoi) or Quận 1 (HCMC) -> observe 3 concentric rings (`0–1km`, `1–2km`, `2–3km`) drawn on map and score breakdown in panel.
4. Switch presets (*O2O Showroom*, *Last-Mile Logistics*) and drag weight sliders -> verify score updates live.
5. Click a sparse rural/offshore location -> verify `Score = 0/100` exclusion badge.
6. Click **Phân tích với Cố Vấn AI** -> verify `AiConsultantDialog` attaches the exact updated site score and population!
