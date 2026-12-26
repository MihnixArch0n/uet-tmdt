# Research: WeMap GL JS Migration & 6-Layer Single-Province Architecture

**Feature**: `007-wemap-market-research`  
**Date**: 2026-12-20

## 1. WeMap GL JS SDK (`wemap-gl-js`) Findings from Offline Docs

Source: `/home/hplab/nocow/wemap_tmdt/web_docs/web-sdk/vi/`

- **Architecture**: Built on Mapbox GL JS lineage; supports standard `map.*` APIs (`addSource`, `addLayer`, `removeLayer`, `removeSource`, `setStyle`, `setFilter`, `setPaintProperty`, `setFeatureState`, `flyTo`, `fitBounds`, `easeTo`, `queryRenderedFeatures`, `on`, `off`, `remove`).
- **Entry Points**:
  - Default/CJS/UMD: `import wemapgl from 'wemap-gl-js'`
  - Tree-shakeable ESM: `import { Map, WeStyleSelector, WeGeocoder, weGeoCoderProvider, nominatim, NavigationControl, FullscreenControl, ScaleControl, Popup, Marker } from 'wemap-gl-js/esm'` (to be verified against installed `node_modules/wemap-gl-js/dist/wemap-gl.d.ts` in Stage 1 Step 4).
  - CSS: `import 'wemap-gl-js/dist/wemap-gl.css'`.
- **Token Behavior**:
  - Default style `wemap://osm-bright/style.json` fetches from `https://apis.wemap.asia/v2`.
  - **Missing/invalid token triggers HTTP 401** and prevents rendering.
  - Mitigation: Check `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN?.trim()`. Only construct `wemap://` style URLs and `weGeoCoderProvider({ version: 2, apiKey })` when non-empty; otherwise pass CartoDB GL vector styles directly and rely on local Fuse.js search (plus optional `nominatim`).
- **Built-in Controls**:
  - `WeStyleSelector({ selectedId, styleList, apiKey })`: renders thumbnail style switcher modal.
  - `WeGeocoder({ provider, placeholder, zoom, flyTo, language, countries, minLength, debounce, contextmenu })`: supports `weGeoCoderProvider`, `nominatim`, and `photon`.
  - Standard controls: `NavigationControl`, `FullscreenControl`, `ScaleControl`.
- **Style Switching (`setStyle`)**:
  - Calling `map.setStyle(...)` wipes all runtime GeoJSON sources and layers.
  - Mitigation: Track a `styleVersion` state counter bumped on every `map.on('style.load', ...)` event so React layer hooks re-hydrate idempotently.
- **Next.js 16 / Turbopack Compatibility**:
  - Isolate via `'use client';` + `dynamic(() => import('@/components/map/BaseMap'), { ssr: false })`.
  - Add `transpilePackages: ['wemap-gl-js']` in `next.config.ts` to prevent ESM bundling surprises.

## 2. Target Province Data Grounding (Thành phố Huế, `"46"`)

- Official GSO code (01/07/2025 reform): `"46"`
- Display names: `"Thành phố Huế"` / `"Hue City"`
- Center: `[107.61251, 16.37004]`
- Bounding box: `[107.03286, 15.99615, 108.19216, 16.74393]`
- Area: `4,947.11 km²`
- Wards / Communes: `40` official simplified polygons (`21 Phường`, `19 Xã`) loaded from local `vietnamese-provinces-database/json/geojson/46_hue/` (with fallback to `bc210ef`).
- Default zoom: `9.4`
- Official GSO 2025 preliminary province demographics (`dataSource: 'official'`, loaded from local `data/gso/1..3`): population `1,190,336`, density `240.6/km²`, gender `49.8% / 50.2%`, urbanization `68.3%`, avg monthly income `5,696,620 VND`.
- Real OSM POIs available in `bc210ef:public/data/pois.geojson` filtered by `regionCode === "46"` (`47` real POIs: 5 malls incl. `ÆON MALL Huế` & `Hué Plaza`, 31 supermarkets, 11 post offices, mapped to `retail` / `logistics`).

## 3. Decision: Local Mock Data Strategy with `dataSource` Tagging

- **Option A (Chosen)**: Keep real official boundaries (`province.geojson`, `wards.geojson`) and real OSM POIs (`dataSource: 'official'`), and generate deterministic seeded mock datasets (`dataSource: 'mock'`) for roads, additional POIs, ward demographics, and companies strictly inside real ward polygons using `@turf/turf`.
  - *Why*: Enables immediate 6-layer testing, realistic spatial scoring, zero external backend cost, deterministic CI verification, and clean 1:1 swap-in when authoritative province datasets arrive.
- **Option B (Rejected)**: Scrape/query live Overpass/Nominatim APIs at runtime — introduces rate limits, latency, offline failures, and violates Constitution Principle I (Static-First).
