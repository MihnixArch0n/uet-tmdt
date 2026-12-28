# Quickstart: Server-Side WeMap Token Proxy

**Feature**: `009-wemap-token-proxy`

## 1. Environment Setup

### Server-Enabled WeMap Mode
Add the **server-only** key to `.env.local` (never prefix with `NEXT_PUBLIC_`):

```bash
WEMAP_ACCESS_TOKEN=your_wemap_v2_api_key
# Optional: comma-separated extra allowed origins for preview/staging
# WEMAP_ALLOWED_ORIGINS=https://preview.example.com
```

### Tokenless Fallback Mode
Leave `WEMAP_ACCESS_TOKEN` unset or empty. Even if `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` happens to exist, the server proxy ignores it and `/api/wemap/status` returns `{ "enabled": false }`.

## 2. Run Automated Proxy Unit Tests

```bash
pnpm exec tsx --test tests/unit/wemap/proxy-security.test.ts tests/unit/wemap/proxy-route.test.ts
```

These tests cover:
- Server-only token loading (ignoring `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN`)
- Path allowlisting for all 6 styles, sprites, TileJSON, vector tiles, font stacks with spaces/commas, geocoding, and routing
- Traversal, null-byte, encoded-separator, and SSRF rejection
- Query parameter validation and stripping of client-supplied `key` and unknown params
- `Sec-Fetch-Site` + `Origin`/`Referer` + `WEMAP_ALLOWED_ORIGINS` Same-Origin enforcement
- `rewriteWeMapJsonPayload` preserving `{z}`, `{x}`, `{y}`, `{fontstack}`, `{range}` verbatim
- Raw/URL-encoded secret and `key=` redaction
- Split-tier rate limiting (tile vs API)
- Binary `.pbf` header stripping (`Content-Encoding`, `Content-Length`, `Set-Cookie`, `WWW-Authenticate`)
- Sanitized upstream error mapping (`401/403 -> 502`, `500 -> 502`, timeout `-> 504`, unconfigured `-> 503`)
- Source hygiene assertions on `src/lib/wemap/server/` and `src/app/api/wemap/`

## 3. Smoke-Test Against a Running Dev Server

```bash
pnpm run dev
```

Check runtime availability:
```bash
curl -i http://localhost:3000/api/wemap/status
# Expect HTTP 200, Cache-Control: no-store, {"enabled":true|false}
```

Verify cross-origin protection:
```bash
curl -i -H "Sec-Fetch-Site: cross-site" \
  http://localhost:3000/api/wemap/styles/osm-bright/style.json
# Expect HTTP 403, {"code":"FORBIDDEN_ORIGIN",...}
```

Verify same-origin style rewriting (with `WEMAP_ACCESS_TOKEN` set):
```bash
curl -s -H "Sec-Fetch-Site: same-origin" \
  http://localhost:3000/api/wemap/styles/osm-bright/style.json | head -c 500
# Expect absolute http://localhost:3000/api/wemap/... URLs, zero "apis.wemap.asia", zero key=
```

Verify path allowlist rejection:
```bash
curl -i -H "Sec-Fetch-Site: same-origin" \
  http://localhost:3000/api/wemap/geocode-1/search?text=Hue
# Expect HTTP 404, {"code":"DISALLOWED_PATH",...}
```

## 4. Full Repository Verification

```bash
pnpm exec tsc --noEmit && pnpm run lint && pnpm run test && pnpm run build
pnpm run test:pw
```
