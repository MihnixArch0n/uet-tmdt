# Implementation Plan: Automated Integration, UI & E2E Test Suite (Playwright)

**Branch**: `feat/005-playwright-test-suite` | **Date**: 2026-12-12 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/005-playwright-test-suite/spec.md`

## Summary

Implement a deterministic, 3-project Playwright test suite (`integration`, `ui`, `e2e`) for AtlasIQ alongside existing `tsx --test` unit tests (`tests/unit/**/*.test.ts`). The Playwright harness starts the production-built Next.js 16 server (`next start`) in `AI_MODE=mock`, stubs external CartoDB vector tile styles and glyph fonts at the network boundary, enables SwiftShader WebGL rendering in headless Chromium, enforces zero uncaught `pageerror` exceptions across all browser tests, and organizes UI/E2E assertions behind reusable Page Object Models (`DashboardPage`, `FilterComparePage`, `SiteAiPage`).

## Technical Context

**Language/Version**: TypeScript 5 (strict mode), Node.js 20+, Next.js 16.4.6, React 19.3.0  
**Primary Dependencies**: `@playwright/test`, Chromium (SwiftShader WebGL), `zod`, `@turf/turf`, `zustand`, `maplibre-gl`, `recharts`, `ai` (`AI_MODE=mock`)  
**Storage**: Static JSON/GeoJSON datasets under `public/data/` (zero database backend)  
**Testing**: `@playwright/test` (`integration`, `ui`, `e2e` projects) + `tsx --test` (`tests/unit/**/*.test.ts`)  
**Target Platform**: Linux CI/local headless Chromium + Vercel Next.js serverless target  
**Project Type**: Client-centric Next.js App Router GIS web application with serverless `/api/analyze` route  
**Performance Goals**: Deterministic offline-capable execution (`< 3 min` full suite), 60fps map canvas with SwiftShader WebGL, zero uncaught page errors  
**Constraints**: Zero changes to `src/` application code unless strictly required for testability; zero external network dependencies during test runs; `git` hygiene preserving untracked `tmp/`  
**Scale/Scope**: 3 Playwright projects (`integration`, `ui`, `e2e`), 1 shared fixture module, 3 Page Object Models, 113 demographic/e-commerce codes, 63 provinces / 29 districts / 20 wards / 2,029 POIs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

1. **Static-First & Zero-Backend GIS Architecture**: PASS — Integration tests verify `public/data/*` directly over HTTP and never introduce any backend database.
2. **SSR Safety & WebGL Isolation**: PASS — Tests run against `next build` + `next start`, verifying zero SSR hydration errors and clean WebGL canvas initialization with SwiftShader.
3. **Strict Schema Contracts & Single Source of Truth**: PASS — Integration tests assert `public/data/*` parity against `src/types/market.ts` contracts (including `null` preservation for missing values and 113-code cross-layer parity).
4. **Atomic State Management & 60fps Performance**: PASS — UI/E2E tests validate responsive `100vh` rendering, 2D/3D mode transitions, and zero runtime errors without mutating store architecture.
5. **Grounded AI Decision Advisory**: PASS — Integration and E2E suites test `/api/analyze` and `AiConsultantDialog` deterministically under `AI_MODE=mock` across `success`, `model_failover`, `service_error`, `rate_limited`, `unconfigured`, and `timeout` outcomes.
6. **3-Tier Administrative Model, Sovereignty & Data Transparency**: PASS — Tests verify `Country -> Province -> Ward` drill-down, legacy 63-to-34 search aliases, provenance badges, and 3-Concentric-Ring (`< 5,000` exclusion) scoring.

## Project Structure

### Documentation (this feature)

```text
specs/005-playwright-test-suite/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── test-contracts.md
├── checklists/
│   └── requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
playwright.config.ts
package.json                        # test:pw, test:integration, test:ui, test:e2e, test:all
eslint.config.mjs                   # ignore report dirs + relax rules-of-hooks in tests/playwright/**
.gitignore                          # ignore playwright-report/, test-results/, blob-report/, playwright/.cache/
tests/
├── unit/                           # existing tsx unit tests (unchanged)
└── playwright/
    ├── fixtures/
    │   └── app.fixture.ts          # CartoDB style/glyph stubs, pageerror gate, gotoApp helper
    ├── pages/
    │   ├── DashboardPage.ts        # Shell, theme/lang, layers, legend, search, breadcrumb, drawer
    │   ├── FilterComparePage.ts    # MarketFilterPanel + ComparePanel POM
    │   └── SiteAiPage.ts           # SiteSelectionTool + AiConsultantDialog + MockControlsPanel POM
    ├── integration/                # US1 specs (/api/analyze + /data/* integrity & parity)
    ├── ui/                         # US2 specs (shell, i18n/theme, mobile, layers/legend, search, filter, compare)
    └── e2e/                        # US3 specs (drill-down+drawer, filter->compare, site 3-ring, AI consultant)
```

**Structure Decision**: Keep Playwright tests isolated under `tests/playwright/` with separate `integration`, `ui`, and `e2e` project roots so `pnpm test` (`tsx --test`) and Playwright projects remain cleanly decoupled.

## Complexity Tracking

No constitution violations.
