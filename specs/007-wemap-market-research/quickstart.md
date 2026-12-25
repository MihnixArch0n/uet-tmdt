# Quickstart: Running & Verifying 007-wemap-market-research

## 1. Environment Setup

```bash
pnpm install
cp .env.example .env.local
```

- Leave `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN=""` to test **tokenless fallback mode** (CartoDB Positron / Dark Matter GL style + local Fuse.js search, zero HTTP 401 errors).
- Set `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN="<token>"` to enable native WeMap `wemap://osm-bright/style.json`, `WeStyleSelector` presets, and `weGeoCoderProvider({ version: 2 })`.
- Set `GOOGLE_GENERATIVE_AI_API_KEY="<key>"` for live Gemini responses in `/api/analyze` (otherwise structured fallback is returned).

## 2. Regenerate Single-Province Data

```bash
# Regenerate Thành phố Huế (default code "46")
node scripts/generate-province-mock.mjs --province=46 --write-config

# Optional: switch to another province and update src/config/province.ts
node scripts/generate-province-mock.mjs --province=01 --write-config
```

Generated files in `public/data/`:
- `province.geojson`
- `wards.geojson`
- `roads.geojson`
- `pois.geojson`
- `ward_demographics.json`
- `companies.geojson`
- `search_index.json`

## 3. Quality Gates

```bash
pnpm run lint
pnpm run test
pnpm run build
pnpm run dev
```

## 4. Verification Checklist

1. Open `http://localhost:3000` with no WeMap token -> map renders CartoDB style, fallback notice visible, **zero HTTP 401** in browser Network/Console.
2. Confirm default layer states: `provinceBoundary`, `wardBoundaries`, `roads`, `pois`, `companies` ON; `wardPopulation` OFF.
3. Toggle `wardPopulation` ON and switch `2d`/`3d` and `density`/`population`.
4. Switch light/dark theme -> verify `style.load` re-hydrates all 6 layers cleanly.
5. Search `"Phu Xuan"` / `"Phường Phú Xuân"` -> click results across ward, road (`"Quốc lộ 1A"`), POI (`"ÆON MALL Huế"`), and company -> verify `flyTo` and `DetailDrawer`.
6. Activate Site Selection -> drop pin in central Huế near `ÆON MALL Huế` (score > 0) and sparse mountainous area (`pop3km < 5000` -> score = 0).
7. Open AI Consultant modal -> confirm grounded analysis renders cleanly (live or fallback).
