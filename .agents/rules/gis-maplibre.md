# GIS & WeMap GL JS Technical Guidelines

This rulebook governs all geospatial, mapping, and spatial computation code in the project (Constitution v3.1.0).

## Core Libraries & Versions
- **Map Engine:** `wemap-gl-js` (WeMap GL JS SDK, Mapbox/MapLibre-compatible runtime API)
- **Spatial Calculations:** `@turf/turf` (v7+)
- **Basemap Styles:**
  - With server-only `WEMAP_ACCESS_TOKEN` (detected at runtime via `/api/wemap/status`): WeMap vector styles and geocoding served through the hardened same-origin proxy (`/api/wemap/*`), never via direct browser requests to `apis.wemap.asia` or client-side token URLs.
  - Without token (graceful fallback): CartoDB Positron / Dark Matter GL vector styles (`https://basemaps.cartocdn.com/gl/positron-gl-style/style.json` / `dark-matter-gl-style/style.json`) with **zero HTTP 401/503 errors**.

---

## 1. SSR & Hydration Safety Rules
WeMap GL JS requires the browser `window` and WebGL contexts. It **must never** execute on the server.
1. **Dynamic Import with SSR Disabled:**
   ```tsx
   import dynamic from 'next/dynamic';

   const BaseMap = dynamic(() => import('@/components/map/BaseMap'), {
     ssr: false,
     loading: () => <MapLoadingSkeleton />,
   });
   ```
2. **Client-Side Guard:**
   Always put `'use client';` at the top of any GIS component or map layer controller file.
3. **Map Instance Readiness & `style.load` Re-hydration:**
   - Never call `map.getSource(...)`, `map.addSource(...)`, `map.addLayer(...)`, or `map.getLayer(...)` before the style is loaded (`map.isStyleLoaded()` or inside a `load` / `style.load` callback).
   - Whenever `WeStyleSelector` or theme switching calls `map.setStyle(...)`, Mapbox/WeMap removes all runtime sources and layers. Every layer module MUST subscribe to `style.load` (or a central `styleVersion` counter bumped on `style.load`) and idempotently re-register its sources, layers, filters, paint expressions, and event handlers.
   - Always check `if (map.getLayer(id))` / `if (map.getSource(id))` before adding or removing during cleanup or re-hydration.
4. **Server-Side Token Proxy & Graceful Tokenless Fallback:**
   - Keep the WeMap token strictly server-side in `WEMAP_ACCESS_TOKEN`; never expose it to client bundles or prefix it with `NEXT_PUBLIC_`.
   - Detect availability at runtime via `/api/wemap/status` and route all authenticated WeMap style, tile, and geocoding requests through the hardened same-origin proxy (`/api/wemap/[...path]`).
   - Never issue direct browser requests to `apis.wemap.asia`, pass unproxied `wemap://` style URLs with client tokens, or invoke `weGeoCoderProvider(...)` when proxy mode is disabled.
   - In fallback mode, use CartoDB GL styles and disable authenticated WeMap geocoding calls (relying on local `search_index.json` via Fuse.js, optionally `nominatim`) so the app produces **zero HTTP 401/503 errors**.

---

## 2. Coordinate Conventions & Active Province Defaults
- **Standard Order:** All coordinates MUST follow RFC 7946 GeoJSON: `[longitude, latitude]` (`[lng, lat]`).
- **Active Province Config (`src/config/province.ts`):**
  - Default target: **Thành phố Huế** (`code: "46"`, `center: [107.61251, 16.37004]`, `bbox: [107.03286, 15.99615, 108.19216, 16.74393]`, `defaultZoom: 9.4`).
  - Always derive default map center, bbox, zoom, and reset targets from `ACTIVE_PROVINCE`, never hardcode coordinates inside components.
- **Camera Compatibility Interface:**
  `src/lib/camera.ts` targets a minimal duck-typed interface (`fitBounds`, `flyTo`, `easeTo`, `getPitch`, `getBearing`, `getZoom`) so it works identically with WeMap `Map` instances and test stubs.

---

## 3. The 6 Market Research Layers (Stable Layer Order)
Render custom layers in deterministic bottom-to-top z-order:
1. **`wardPopulation`** (`fill` 2D choropleth OR `fill-extrusion` 3D mode): Ward population or density ramp linked by `code`.
2. **`provinceBoundary`** (`fill` subtle tint + `line` outer border): Active province polygon (`public/data/province.geojson`).
3. **`wardBoundaries`** (`fill` hit-target/hover/selected + `line` borders): 40 official simplified wards/communes (`public/data/wards.geojson`).
4. **`roads`** (`line` styled by `roadClass`: `arterial`, `street`, `alley` with width/color hierarchy and zoom visibility).
5. **`companies`** (`circle` + optional cluster or scaled by `employeeBand`, colored by `industry`).
6. **`pois`** (clustered GeoJSON source + unclustered `circle` colored by `category`: `retail`, `logistics`, `fnb`, `education`, `healthcare`, `tourism_service`).

Site-selection overlays (3 concentric rings `0–1km`, `1–2km`, `2–3km` and candidate pin) render above data layers.

---

## 4. Spatial Analysis with `@turf/turf`
1. **3-Concentric-Ring Buffer Analysis:**
   Generate `0–1km`, `1–2km`, and `2–3km` rings via `turf.circle(center, radiusKm, { units: 'kilometers', steps: 64 })`. Assign each POI and company to exactly one ring via `turf.distance` (no double-counting).
2. **Road Accessibility (`roadLengthKm`):**
   Compute weighted road length inside each ring by clipping/intersecting `roads.geojson` segments and weighting `arterial > street > alley`.
3. **Business Ecosystem (`businessDensity`):**
   Weight company points inside rings by `employeeBand` (`micro | small | medium | large`).
4. **Point-in-Polygon Verification:**
   Use `turf.booleanPointInPolygon` during data generation (`scripts/generate-province-mock.mjs`) to guarantee 100% containment of POIs and companies inside their assigned ward polygon.

---

## 5. Performance & Cleanliness Guidelines
- Memoize filtered GeoJSON payloads with `useMemo` before calling `source.setData(...)`.
- Prefer `map.setFilter(...)` / `map.setPaintProperty(...)` / `map.setFeatureState(...)` over recreating sources.
- Always remove event listeners (`click`, `mousemove`, `mouseleave`, `style.load`) and call `map.remove()` on unmount.
- Guard every async `fetch` and `map` callback against unmounted components (`cancelled` flag / ref check).
