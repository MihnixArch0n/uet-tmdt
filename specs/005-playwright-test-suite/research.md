# Research: Playwright Integration, UI & E2E Architecture for AtlasIQ

## 1. Headless WebGL & Offline MapLibre Determinism

- **Decision**: Launch Chromium with `--use-gl=angle`, `--use-angle=swiftshader`, `--enable-webgl`, and `--ignore-gpu-blocklist`, and intercept CartoDB style (`https://basemaps.cartocdn.com/gl/*/style.json`) and font glyph (`https://basemaps.cartocdn.com/fonts/**`) requests inside `tests/playwright/fixtures/app.fixture.ts`.
- **Rationale**: `BaseMap.tsx` loads `positron-gl-style` or `dark-matter-gl-style` from `basemaps.cartocdn.com`. Returning a minimal valid MapLibre GL v8 JSON style (`{ version: 8, sources: {}, glyphs: "...", layers: [{ id: "bg", type: "background", ... }] }`) and an empty `200` `application/x-protobuf` buffer for glyph ranges ensures MapLibre initializes its WebGL `<canvas>`, `PoiLayer`, `BoundaryLayer`, `PopulationLayer`, `EcommerceLayer`, and `SiteBufferLayer` cleanly in offline/CI sandboxes without console errors or external network flakiness.
- **Alternatives Considered**: Allowing live external requests to CartoDB (rejected: fails in offline CI and introduces external latency/flakiness).

## 2. Production Server Lifecycle & Mock AI Mode

- **Decision**: Configure Playwright `webServer` to run `sh -c "[ -f .next/BUILD_ID ] || pnpm run build; exec pnpm exec next start --hostname 127.0.0.1 --port ${PORT}"` with `AI_MODE: 'mock'` on `PLAYWRIGHT_PORT` (default `3100`).
- **Rationale**: Running `next start` against a production `.next` build catches SSR/hydration issues and runs much faster than `next dev` under parallel Playwright workers. Setting `AI_MODE=mock` ensures `/api/analyze` streams deterministic mock reports and supports all `mockOutcome` states (`success`, `model_failover`, `service_error`, `rate_limited`, `unconfigured`, `timeout`) without requiring a live Gemini API key.
- **Alternatives Considered**: Running `next dev` (rejected: slower compilation under parallel test requests and Turbopack cold-start overhead).

## 3. Bilingual & Selector Strategy Without Modifying `src/`

- **Decision**: Inspect all components under `src/components/` and translation dictionaries (`translations.ts`, `boundaryTranslations.ts`, `siteTranslations.ts`) to build resilient role/label/placeholder/testid locators in Page Object Models (`DashboardPage`, `FilterComparePage`, `SiteAiPage`).
- **Rationale**: The application defaults to Vietnamese (`vi`) on first load (`useMapStore` initial language `'vi'`) and persists theme (`atlas_theme`) and language (`atlas_lang`) in `localStorage`. Page Objects should handle bilingual regexes or explicit language transitions cleanly without requiring invasive edits to `src/`.

## 4. ESLint Compatibility with Playwright Fixtures

- **Decision**: Ignore `playwright-report/**`, `test-results/**`, and `blob-report/**` in `eslint.config.mjs` and disable `react-hooks/rules-of-hooks` specifically for `tests/playwright/**/*.ts`.
- **Rationale**: Playwright's `test.extend({ ... async ({ page }, use) => { await use(value); } })` uses a parameter named `use`, which triggers `eslint-config-next`'s `react-hooks/rules-of-hooks` rule as a false positive.

## 5. Cross-Layer Data Parity Baseline

- **Observed Dataset Counts**:
  - `public/data/demographics.json`: `113` records
  - `public/data/ecommerce.json`: `113` records
  - `public/data/boundaries/provinces.geojson`: `63` features
  - `public/data/boundaries/districts.geojson`: `29` features
  - `public/data/boundaries/wards.geojson`: `20` features
  - `public/data/pois.geojson`: `2,029` features
- **Decision**: Integration tests verify exact `113`-code parity between `demographics.json` and `ecommerce.json`, strict schema compliance, and valid boundary/POI linkage.
