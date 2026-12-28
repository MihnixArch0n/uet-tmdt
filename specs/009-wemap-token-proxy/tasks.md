# Tasks: Server-Side WeMap Token Proxy

**Input**: Design documents from `/specs/009-wemap-token-proxy/`
**Prerequisites**: `spec.md`, `research.md`, `plan.md`, `data-model.md`, `contracts/wemap-proxy.yaml`

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Maps task to user story (`US1` Protected Rendering, `US2` Hardened Abuse Prevention, `US3` Tokenless Fallback)

---

## Phase 1: Setup & Specification

- [x] T001 Update `.specify/feature.json` to point to `specs/009-wemap-token-proxy`
- [x] T002 [P] Author `specs/009-wemap-token-proxy/spec.md` with user stories (P1–P2), `FR-001..FR-016`, edge cases, and `SC-001..SC-008`
- [x] T003 [P] Author `specs/009-wemap-token-proxy/checklists/requirements.md` verifying specification quality
- [x] T004 [P] Author `specs/009-wemap-token-proxy/research.md` documenting `wemap-gl-js@0.0.4` audit, 6-style inventory, `blob:` worker origin rule, `cacheComponents: true` strategy, and hardening trade-offs
- [x] T005 [P] Author `specs/009-wemap-token-proxy/plan.md`, `data-model.md`, `quickstart.md`, and `contracts/wemap-proxy.yaml` (OpenAPI 3.1)

---

## Phase 2: Foundational Server Proxy Core

**Purpose**: Shared validation, credential isolation, origin checks, rate limiting, URL rewriting, and redaction helpers.

- [x] T006 [US2] Implement `src/lib/wemap/server/proxyConfig.ts` with `WEMAP_UPSTREAM_BASE`, `ALLOWED_STYLE_IDS` (6 styles), `ALLOWED_TILESETS` (`vietnam`, `natural-earth`), server-only `getServerWeMapToken()` / `isServerWeMapEnabled()`, strict `classifyAndValidateProxyPath()`, and `buildUpstreamUrl()`
- [x] T007 [P] [US2] Implement `src/lib/wemap/server/proxySecurity.ts` with `resolvePublicOrigin()`, `verifySameOriginRequest()` (`Sec-Fetch-Site` + `Origin`/`Referer` + `WEMAP_ALLOWED_ORIGINS`), split-tier `wemapTileRateLimiter` (`360/min`) and `wemapApiRateLimiter` (`40/min`) reusing `@/lib/ai/rateLimit`, `redactSecrets()`, `redactJsonSecrets()`, `rewriteWeMapUrlString()`, and `rewriteWeMapJsonPayload()` preserving `{z}/{x}/{y}` & `{fontstack}/{range}`

---

## Phase 3: User Story 1, 2 & 3 — Route Handlers (Priority: P1/P2)

- [x] T008 [P] [US3] Implement `src/app/api/wemap/status/route.ts` returning `{ enabled: isServerWeMapEnabled() }` with `Cache-Control: no-store` and zero secret/env-name disclosure
- [x] T009 [US1] [US2] Implement `src/app/api/wemap/[...path]/route.ts` exporting `handleWeMapProxyGet()` (with injectable deps for unit testing) and `GET()` awaiting `context.params`, enforcing Same-Origin (403) -> Allowlist (400/404) -> Split-Tier Rate Limit (429 + `Retry-After`) -> Token Check (503 `WEMAP_UNCONFIGURED`) -> Upstream fetch with 10s timeout linked to `req.signal` -> Sanitized error mapping (`401/403 -> 502 WEMAP_UPSTREAM_AUTH`, `5xx -> 502`, timeout `-> 504`, client abort `-> 499`) -> Style/TileJSON rewrite (`Vary: Origin` + leak guard) -> Geocode/Route JSON redaction -> Binary `.pbf`/`.png`/`.json` passthrough stripping `Content-Encoding`, `Content-Length`, `Set-Cookie`, `WWW-Authenticate`

---

## Phase 4: Unit Tests & Source Hygiene

- [x] T010 [P] [US2] Create `tests/unit/wemap/proxy-security.test.ts` testing server-only token isolation, 6 styles & sprites, tilesets & tiles, Unicode font stack encoding, traversal/SSRF rejection, geocode/route param allowlists & key stripping, Same-Origin rules, template-preserving URL rewriting, raw/encoded secret redaction, split-tier rate limiters, and server directory source hygiene
- [x] T011 [P] [US1] [US3] Create `tests/unit/wemap/proxy-route.test.ts` testing `GET /api/wemap/status` and `handleWeMapProxyGet()` covering 403 cross-origin, 400/404 invalid/disallowed paths, 429 rate limit with `Retry-After`, 503 unconfigured, style/TileJSON rewrite with 0 token leaks, binary `.pbf` header stripping, geocode/route redaction, and sanitized 400/404/429/502/504 upstream failures

---

## Phase 5: Companion Client Integration (Owned by Client Worker Slice)

- [x] T012 [US1] [US3] Update `src/lib/wemap/config.ts` to query runtime availability from `/api/wemap/status` and switch styles/geocoder to `/api/wemap/*` (removing client token usage)
- [x] T013 [P] [US1] [US3] Update `src/lib/wemap/routing.ts` to route through `/api/wemap/route-api/route` when proxy mode is enabled and fall back to public OSRM when disabled
- [x] T014 [P] [US1] [US3] Update `src/components/map/BaseMap.tsx` and `src/lib/i18n/translations.ts` for runtime proxy status bootstrap and fallback notice messaging
- [x] T015 [P] [US1] Update `next.config.ts` / `playwright.config.ts` as needed for proxy verification without exposing client tokens

---

## Phase 6: Final Verification

- [x] T016 Run `pnpm exec tsx --test tests/unit/wemap/proxy-security.test.ts tests/unit/wemap/proxy-route.test.ts` and confirm 100% pass
- [x] T017 Run full repo gates (`pnpm exec tsc --noEmit`, `pnpm run lint`, `pnpm run test`, `pnpm run build`, `pnpm run test:pw`) after all slices integrate
- [x] T018 Audit final diff and bundle for zero occurrences of `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` or direct `apis.wemap.asia` calls from browser code

---

## Dependencies & Execution Order

- **Phase 1** (`T001–T005`): Documentation & spec setup, no code dependencies.
- **Phase 2** (`T006–T007`): Parallel independent server library modules.
- **Phase 3** (`T008–T009`): `T008` depends on `T006`; `T009` depends on `T006` and `T007`.
- **Phase 4** (`T010–T011`): Parallel unit tests depending on `T006–T009`.
- **Phase 5** (`T012–T015`): Companion client slice consuming the contract in `contracts/wemap-proxy.yaml`.
- **Phase 6** (`T016–T018`): Final verification after Phases 2–5 complete.
