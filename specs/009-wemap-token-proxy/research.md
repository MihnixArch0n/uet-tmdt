# Research & Technical Findings: Server-Side WeMap Token Proxy

**Feature**: `009-wemap-token-proxy` | **Date**: 2026-12-28 | **SDK Audited**: `wemap-gl-js@0.0.4`

## 1. `wemap-gl-js@0.0.4` Upstream URL & Provider Audit

Direct inspection of `node_modules/wemap-gl-js/dist/wemap-gl.js` (`v0.0.4`) confirmed every authenticated endpoint used by the SDK:

| Surface | Upstream URL Pattern | SDK Call Site / Behavior |
| :--- | :--- | :--- |
| Styles base | `https://apis.wemap.asia/v2/styles` | `DEFAULT_STYLE` uses `wemap://osm-bright/style.json`; built-in selector lists `https://apis.wemap.asia/v2/styles/{styleId}/style.json` |
| Vector data / TileJSON | `https://apis.wemap.asia/v2/data/{tileset}.json` & `/{z}/{x}/{y}.pbf` | Referenced inside each `style.json` and TileJSON manifest |
| Font glyphs | `https://apis.wemap.asia/v2/fonts/{fontstack}/{range}.pbf` | Referenced by `glyphs` field inside `style.json`; font stacks contain spaces and commas |
| Sprites | `https://apis.wemap.asia/v2/styles/{styleId}/sprite(@2x)?.(json|png)` | Referenced by `sprite` field inside `style.json` |
| Geocoding (v2) | `https://apis.wemap.asia/v2/geocode-2/search` & `/reverse` | Nominatim `jsonv2` schema (live-verified): `/search` uses `q`, `format=jsonv2`, `limit`, `countrycodes`, `accept-language`, `addressdetails`, `bounded`, `viewbox`, `key` (returns JSON array); `/reverse` uses `lat`, `lon`, `format=jsonv2`, `zoom`, `addressdetails`, `accept-language`, `key` (returns JSON object; defaults to XML unless `format=jsonv2` is passed) |
| Routing (v2) | `https://apis.wemap.asia/v2/route-api/route` | `weRoutingProvider({ version: 2, apiUrl, apiKey })` appends repeated `point=lat,lng`, `profile` (`car|motorcycle|bike|foot`), `locale`, `elevation`, `instructions`, `algorithm=alternative_route`, `alternative_route.max_paths`, `key` |

Legacy v1/alpha URLs found in the SDK (`geocode-1/`, `/route-api/route` v1, `alpha-api.wemap.asia`) are **intentionally excluded** from the proxy allowlist to minimize attack surface.

## 2. Six Configured Styles Asset Inventory

From `src/lib/wemap/config.ts`, the application exposes exactly six WeMap styles:

| Style ID | Display Name | Theme | Proxied Style Path | Proxied Sprite Assets |
| :--- | :--- | :--- | :--- | :--- |
| `osm-bright` | OSM Bright | Light | `/api/wemap/styles/osm-bright/style.json` | `sprite.{json,png}`, `sprite@2x.{json,png}` |
| `carto` | Carto | Light | `/api/wemap/styles/carto/style.json` | `sprite.{json,png}`, `sprite@2x.{json,png}` |
| `mapbox-bright` | MBox Street | Light | `/api/wemap/styles/mapbox-bright/style.json` | `sprite.{json,png}`, `sprite@2x.{json,png}` |
| `tomtom` | TomTom | Light | `/api/wemap/styles/tomtom/style.json` | `sprite.{json,png}`, `sprite@2x.{json,png}` |
| `tomtom-night` | TomTom Dark | Dark | `/api/wemap/styles/tomtom-night/style.json` | `sprite.{json,png}`, `sprite@2x.{json,png}` |
| `osm-liberty` | Liberty | Light | `/api/wemap/styles/osm-liberty/style.json` | `sprite.{json,png}`, `sprite@2x.{json,png}` |

All style selector thumbnails in AtlasIQ already use inline SVG data URIs, so the raster thumbnail endpoints (`alpha-api.wemap.asia/raster/...` and `/styles/{id}/12/3252/1802.png`) do **not** need to be allowlisted.

Allowed tilesets are restricted to `vietnam` and `natural-earth`.

## 3. `blob:` WebWorker Absolute-Origin Requirement

`wemap-gl-js@0.0.4` spawns tile-parsing WebWorkers from `blob:` URLs (`("blob:"===location.protocol?parent:self).location.href`). Relative URLs such as `/api/wemap/data/vietnam/{z}/{x}/{y}.pbf` cannot be reliably resolved by `fetch()` inside a `blob:` worker across all browsers and bundler setups.

**Decision**: Rewrite every `https://apis.wemap.asia/v2/...` URL inside `style.json` and TileJSON responses to an **absolute same-origin URL**:

```text
${publicOrigin}/api/wemap${pathPart}${queryWithoutKey}${hashPart}
```

- `publicOrigin` is derived from strictly validated `x-forwarded-proto` (`http` | `https`) and `x-forwarded-host` (`/^[a-z0-9.-]+(:\d{1,5})?$/i`), falling back to `new URL(req.url).origin`.
- Do **not** pass `pathPart` through `new URL()`, because `URL.pathname` percent-encodes `{`, `}`, turning `{z}/{x}/{y}` into `%7Bz%7D/%7Bx%7D/%7By%7D` and breaking MapLibre/WeMap template expansion.
- Emit `Vary: Origin` on rewritten style/TileJSON responses so intermediate caches do not serve one origin's rewritten URLs to another origin.

## 4. `cacheComponents: true` Runtime Status Strategy

`next.config.ts` enables `cacheComponents: true` (Next.js 16). Under this flag:

- `export const dynamic = 'force-dynamic'` is incompatible and must not be used.
- `GET /api/wemap/status` calls `await connection()` from `next/server` before evaluating `isServerWeMapEnabled()` and returning `NextResponse.json({ enabled }, { headers: { 'Cache-Control': 'no-store' } })`, ensuring Next.js marks the route dynamic (`ƒ`) rather than prerendering it at build time (`○`). Pure status logic is exported as `handleWeMapStatusGet()` for direct unit testing outside a Next.js request context.
- Client code fetches `/api/wemap/status` at runtime rather than baking a build-time token boolean into static HTML or JS bundles.

## 5. Standard Hardening Trade-Offs

| Control | Choice Made | Rationale / Trade-Off |
| :--- | :--- | :--- |
| Credential source | `process.env.WEMAP_ACCESS_TOKEN` only | Eliminates accidental leakage if `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` remains set in a developer's `.env` file |
| Same-Origin check | `Sec-Fetch-Site` primary + `Origin`/`Referer` fallback + `WEMAP_ALLOWED_ORIGINS` | Blocks casual cross-site hotlinking and browser CSRF piggybacking without forcing login/session cookies; trade-off: determined non-browser clients can spoof headers, mitigated by rate limiting and allowlisting |
| Rate limiting | Split-tier in-memory sliding window (`360/min` tiles, `40/min` API) reusing `createRateLimiter` | Zero external Redis dependency (matches static-first serverless architecture); prevents map zoom/pan tile bursts from starving geocoding/routing and vice versa; trade-off: per-instance state resets on cold start |
| Path allowlist | Strict segment match + forbidden token guard (`..`, `\0`, `/`, `\`, `%2f`, `%5c`, `%2e`) | Eliminates SSRF and path traversal completely; trade-off: adding a new style ID or tileset requires a 1-line allowlist update in `proxyConfig.ts` |
| Binary header stripping | Explicit `Content-Type`, `Cache-Control`, `X-Content-Type-Options: nosniff` only | Avoids double-decompression bugs from relaying upstream `Content-Encoding` over buffered responses and blocks cookie/auth header leakage |
| Redaction & error mapping | Never echo raw upstream body/URL; double-check `!serialized.includes(token)` | Guarantees zero secret exposure even if upstream error payloads reflect the query string |
| Route caching | `no-store` for routes, `private, max-age=60` for geocode, `public` long TTL for static tiles/fonts/sprites | Balances performance/quota efficiency with freshness and privacy |
