# Implementation Plan: Server-Side WeMap Token Proxy

**Branch**: `009-wemap-token-proxy` | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

## Summary

Eliminate browser exposure of commercial WeMap credentials by moving authentication to a hardened, same-origin Next.js 16 proxy under `/api/wemap/*` backed solely by `WEMAP_ACCESS_TOKEN`. Runtime capability discovery happens through `GET /api/wemap/status`, while all map styles, sprites, TileJSON manifests, vector tiles, font glyphs, geocoding, and routing requests pass through `GET /api/wemap/[...path]` with strict Same-Origin enforcement, path/query allowlisting, split-tier sliding-window rate limiting, absolute-origin URL rewriting for `blob:` workers, secret redaction, binary header sanitization, and sanitized upstream error mapping.

## Technical Context

- **Framework**: Next.js 16 (App Router, Turbopack, `cacheComponents: true`), React 19, TypeScript (strict)
- **Map SDK**: `wemap-gl-js@0.0.4`
- **Upstream Host**: `https://apis.wemap.asia/v2` (referenced exclusively in `src/lib/wemap/server/proxyConfig.ts`)
- **Existing Reused Helper**: `createRateLimiter`, `extractClientIp` from `src/lib/ai/rateLimit.ts`
- **Testing**: `tsx --test` (`node:test` + `node:assert/strict`) for unit/route tests; Playwright for E2E verification
- **Hosting Model**: Serverless Next.js Route Handlers, zero database backend

## Constitution Check

| Principle | Status | Notes |
| :--- | :--- | :--- |
| I. Static-First & Zero-Backend GIS | Pass | Uses stateless Route Handlers and in-memory rate limiting matching `src/app/api/analyze/route.ts`; zero DB introduced |
| II. SSR Safety & WeMap Graceful Fallback | Pass | Server modules live strictly under `src/lib/wemap/server/` & `src/app/api/wemap/`; tokenless mode activates cleanly via `GET /api/wemap/status` with zero HTTP 401 errors |
| III. Strict Schema Contracts | Pass | Zero changes to the 6 core data layers or `src/types/market.ts`; proxy contract formalized in `contracts/wemap-proxy.yaml` |
| IV. Atomic State Management | Pass | No GeoJSON or server secrets placed in Zustand |
| V. Grounded AI Decision Advisory | Pass | Reuses existing `rateLimit.ts` utilities without modifying `/api/analyze` |
| VI. Sovereignty & Data Integrity | Pass | Read-only transport proxy; preserves official Huế datasets untouched |

## Project Structure (Server Proxy Slice)

```text
specs/009-wemap-token-proxy/
├── spec.md
├── checklists/requirements.md
├── research.md
├── plan.md
├── data-model.md
├── quickstart.md
├── tasks.md
└── contracts/
    └── wemap-proxy.yaml

src/
├── lib/wemap/server/
│   ├── proxyConfig.ts         # Allowlist, validation, token reader, upstream URL builder
│   └── proxySecurity.ts       # Public origin, Same-Origin check, split-tier limiters, URL rewrite & redaction
└── app/api/wemap/
    ├── status/route.ts        # GET /api/wemap/status -> { enabled: boolean }
    └── [...path]/route.ts     # GET /api/wemap/[...path] + exported handleWeMapProxyGet

tests/unit/wemap/
├── proxy-security.test.ts     # Config, allowlist, Same-Origin, rewrite, redaction, hygiene tests
└── proxy-route.test.ts        # Status route & full proxy handler tests with injected mocks
```

## Request Pipeline (`GET /api/wemap/[...path]`)

1. **Resolve Public Origin**: Validate `x-forwarded-proto` (`http`|`https`) + `x-forwarded-host` (strict hostname/port regex), else `new URL(req.url).origin`.
2. **Same-Origin Verification**: Check `Sec-Fetch-Site` (`same-origin` passes with optional `Origin` verification) or fallback to `Origin`/`Referer` matching `[expectedOrigin, ...WEMAP_ALLOWED_ORIGINS]`. Reject with `403 FORBIDDEN_ORIGIN`, `Cache-Control: no-store`, `Vary: Origin`.
3. **Path & Query Allowlist**: Reject traversal/null/encoded-separator segments (`400 INVALID_PATH`), non-allowlisted paths (`404 DISALLOWED_PATH`), and invalid query params (`400 INVALID_PARAMS`). Strip client-supplied `key` and unknown query parameters.
4. **Split-Tier Rate Limiting**: Check `wemapTileRateLimiter` (`360/min`) for `tier === 'tile'` or `wemapApiRateLimiter` (`40/min`) for `tier === 'api'` keyed by `extractClientIp(req)`. Reject with `429 RATE_LIMITED` + `Retry-After`.
5. **Token Check**: Read server-only `WEMAP_ACCESS_TOKEN`. If empty, return `503 WEMAP_UNCONFIGURED` (`Cache-Control: no-store`).
6. **Upstream Fetch**: Build upstream URL with per-segment `encodeURIComponent` and inject `key=<token>`. Execute `fetch` with `10_000ms` timeout linked to `req.signal`. Return `504` on timeout, `499` on client abort, `502` on network failure.
7. **Error Mapping**: Map `404->404`, `400->400`, `429->429` (safe numeric `Retry-After`), `401/403->502 WEMAP_UPSTREAM_AUTH`, other non-2xx->`502 WEMAP_UPSTREAM_ERROR`. Never echo raw upstream body or URL.
8. **Response Sanitization**:
   - `style` / `tilejson`: rewrite JSON URLs to `${publicOrigin}/api/wemap/...` preserving `{z}/{x}/{y}` & `{fontstack}/{range}`, strip `key=`, verify `!serialized.includes(token)`, emit `Vary: Origin`.
   - `geocode` / `route`: parse JSON, recursively redact secrets, verify `!serialized.includes(token)`.
   - `tile` / `font` / `sprite`: read `arrayBuffer()`, emit explicit safe `Content-Type`, tier `Cache-Control`, and `X-Content-Type-Options: nosniff` (never copying `Content-Encoding`, `Content-Length`, `Set-Cookie`, or `WWW-Authenticate`).

## Companion Client Integration (Separate Slice)

Client modules (`src/lib/wemap/config.ts`, `src/lib/wemap/routing.ts`, `src/components/map/BaseMap.tsx`, `src/lib/i18n/translations.ts`, `next.config.ts`, `playwright.config.ts`) are updated independently in a parallel slice to query `/api/wemap/status`, point styles/geocoder/routing at `/api/wemap/*`, and remove all client references to `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN`.

## Verification Plan

- Unit tests: `pnpm exec tsx --test tests/unit/wemap/proxy-security.test.ts tests/unit/wemap/proxy-route.test.ts`
- Source hygiene assertion ensuring zero `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` references in `src/lib/wemap/server/` & `src/app/api/wemap/`, and `apis.wemap.asia` confined to `src/lib/wemap/server/`.
- Repository gates (after all slices land): `pnpm exec tsc --noEmit`, `pnpm run lint`, `pnpm run test`, `pnpm run build`, and `pnpm run test:pw`.
