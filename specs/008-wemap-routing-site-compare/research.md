# Research: WeMap Routing, Reverse Geocoding & Site A vs B Comparison

**Feature**: `008-wemap-routing-site-compare`
**Date**: 2026-12-26
**Package Audited**: `wemap-gl-js@0.0.4` & WeMap-Documents

This document records the four critical runtime findings uncovered when auditing `wemap-gl-js@0.0.4` and the corresponding mitigations adopted in this feature.

---

## Finding A: `wemapgl.nominatim()` Defaults to Authenticated WeMap URL and Ignores `AbortSignal`

- **Observed behavior**:
  - Calling `wemapgl.nominatim()` without an explicit `apiUrl` defaults to `" https://apis.wemap.asia/v2/geocode-2/"` (note even the leading whitespace) and appends `key=undefined` when no WeMap access token is set.
  - The built-in provider does **not** forward or honor an `AbortSignal` when firing `fetch()`, making stale-request cancellation impossible during rapid pin dragging/re-picking.
- **Impact**:
  - Violates Constitution Principle II (tokenless zero-401 fallback) by issuing unauthenticated requests to `apis.wemap.asia` resulting in HTTP 401 errors.
  - Causes race conditions where an earlier slow reverse-geocode response can overwrite a newer pin's address.
- **Decision / Mitigation**:
  - Implement a custom `createPublicNominatimProvider` helper targeting public OpenStreetMap Nominatim (`https://nominatim.openstreetmap.org/`) with proper `countrycodes=vn` and `accept-language` (`vi` / `en`) parameters.
  - Accept and pass `AbortSignal` directly to `fetch()`, combined with an explicit timeout (`AbortController`), in-memory cache keyed by rounded coordinates, and graceful `fallback` status on errors/timeouts.
  - Use `wemapgl.weGeoCoderProvider({ version: 2, apiKey: token })` **only** when `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` is present.

---

## Finding B: `place_name` vs `address` Field Mapping in WeMap v2 & Nominatim

- **Observed behavior**:
  - Both WeMap v2 reverse geocoding and the Nominatim adapter map GeoJSON result fields as:
    - `place_name = item.name || item.display_name`
    - `address = item.display_name`
  - When `item.name` is present (e.g., a generic building or POI name like `"Cửa hàng"` or `"Bưu điện"`), `place_name` drops the street, ward, and city context that `address` / `display_name` retains.
- **Impact**:
  - Displaying `place_name` first produces terse or ambiguous site labels without street/ward grounding for analysts and the AI Consultant.
- **Decision / Mitigation**:
  - Normalize reverse-geocode responses by preferring `feature.address` (or structured `properties.address` fields when available), falling back to `feature.place_name` only when `address` is empty.
  - Trim duplicate segments cleanly and keep `resolvedRegionName` separate from `resolvedAddress` so ward names from Layer 2 boundaries remain authoritative.

---

## Finding C: `WeRouting` Option Keys, Vehicle Buttons & Authenticated Providers

- **Observed behavior**:
  - Runtime `WeRouting` configuration expects **`units: 'metric'`** (plural, not `unit: 'metric'`).
  - The control renders **6 vehicle buttons**: `driving | motorcycle | cycling | bus | subway | walking`.
  - All **3 built-in routing providers** shipped in `wemap-gl-js@0.0.4` target `apis.wemap.asia` endpoints and fail with HTTP 401 when `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` is unset.
- **Impact**:
  - Using any built-in routing provider in tokenless environments violates the zero-401 guarantee and leaves routing completely unusable in local dev / CI previews.
- **Decision / Mitigation**:
  - Configure `WeRouting` with `units: 'metric'` explicitly and handle all 6 vehicle profiles gracefully in our provider adapter (mapping unsupported public OSRM modes safely to the closest OSRM profile—e.g., `car` / `bike` / `foot`—when running on fallback).
  - Implement a custom `createOsrmRoutingProvider` targeting public OSRM (`https://router.project-osrm.org/route/v1/...`) when no WeMap token is configured.
  - Surface a subtle fallback notice explaining that public OSRM is active when tokenless.

---

## Finding D: `WeGeoCoder._onMapClick` Conflict & `WeRouting._drawRoute()` Camera Jump on `style.load`

- **Observed behavior**:
  - `WeGeoCoder._onMapClick` attaches directly to map click events and competes with AtlasIQ's site-selection click handler, causing unintended geocoder lookups or popups while dropping Site A / Site B pins.
  - `WeRouting._drawRoute()` unconditionally invokes `map.fitBounds(...)`. If a basemap `style.load` re-hydration calls `_drawRoute()`, switching light/dark mode or basemap styles violently jumps the user's camera away from their current zoom/pan.
- **Impact**:
  - Breaks smooth Site Selection UX and causes jarring camera resets whenever the user switches styles with an active route.
- **Decision / Mitigation**:
  - Wrap / guard `WeGeoCoder._onMapClick` so it no-ops whenever `useMapStore.getState().isSiteSelectionActive` is `true` (or compare mode is actively picking a slot).
  - On `style.load`, re-hydrate the active route directly by re-adding the `wemap-routing` GeoJSON source and the `wemap-route-line-alt` and `wemap-route-line` line layers from the cached route FeatureCollection—**without** calling `_drawRoute()` or `fitBounds()`.

---

## Verification Matrix

| Scenario | Token Present | Tokenless Fallback |
| :--- | :--- | :--- |
| Basemap style | `wemap://` 6 styles | CartoDB Positron / Dark Matter |
| Geocoder / Reverse Geocode | `weGeoCoderProvider` v2 | Custom `createPublicNominatimProvider` (AbortSignal + cache + timeout) |
| Routing | WeMap built-in provider | Custom `createOsrmRoutingProvider` (public OSRM, 6 mode mapping) |
| Route `style.load` re-hydration | Direct `wemap-routing` source + 2 layers | Same (no `fitBounds` jump) |
| HTTP 401 errors | 0 | 0 |
