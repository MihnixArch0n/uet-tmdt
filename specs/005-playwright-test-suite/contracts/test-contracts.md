# Test Contracts: Integration, UI & E2E Verification Boundaries

## 1. `/api/analyze` API Contract (`tests/playwright/integration/`)

### `GET /api/analyze`
- **Expected Status**: `200 OK`
- **Response JSON**: `{ mode: 'mock' | 'live' }` (under Playwright `webServer`, `mode === 'mock'`)
- **Headers**: `Cache-Control: no-store`

### `POST /api/analyze` — Validation Errors
- **Malformed JSON body**: `400 Bad Request`, `{ code: 'VALIDATION_ERROR', message: string }`
- **Schema violations** (missing `regionContext`, invalid `language`, invalid `scenario`, empty `messages`, follow-up `> 500` chars, `> 10` follow-up turns): `400 Bad Request`, `{ code: 'VALIDATION_ERROR' | 'MAX_TURNS_EXCEEDED' | ..., message: string }`

### `POST /api/analyze` — Deterministic Mock Outcomes (`AI_MODE=mock`)
- `mockOutcome: 'success'` -> `200 OK` UIMessage stream (`text/event-stream`), primary/follow-up text chunks + metadata.
- `mockOutcome: 'model_failover'` -> `200 OK` UIMessage stream with fallback model metadata (`isFallback: true`).
- `mockOutcome: 'service_error'` -> `503 Service Unavailable`, `{ code: 'AI_UNAVAILABLE', message, fallbackReport? }` (`fallbackReport` included when `mode === 'report'`), header `X-AtlasIQ-Mode: mock`.
- `mockOutcome: 'rate_limited'` -> `429 Too Many Requests`, `{ code: 'RATE_LIMITED', message, retryAfterSeconds: 45, fallbackReport? }`, headers `Retry-After: 45`, `X-AtlasIQ-Mode: mock`.
- `mockOutcome: 'unconfigured'` -> `503 Service Unavailable`, `{ code: 'AI_UNAVAILABLE', message, fallbackReport? }`, header `X-AtlasIQ-Mode: mock`.
- `mockOutcome: 'timeout'` -> `200 OK` stalled stream (`createStalledMockStream`) until aborted.

## 2. Static GIS Data Contract (`/data/*`)

- All files under `/data/` MUST return `200 OK` and valid JSON:
  - `/data/demographics.json`: exactly `113` entries with valid `code`, `population`, `density`, `genderRatio`, `ageGroups`, `urbanizationRate`.
  - `/data/ecommerce.json`: exactly `113` entries with valid `code`, `ebiScore` (`0..100`), `avgMonthlyIncome`, `totalRetailSales` (`number | null`), `monthlyOnlineOrders`, `avgOrderValue`, `topCategories`.
  - **113-Code Cross-Layer Parity**: `Set(demographics.codes)` === `Set(ecommerce.codes)`.
  - `/data/boundaries/country.geojson`, `provinces.geojson` (63 features), `districts.geojson` (29 features), `wards.geojson` (20 features): valid GeoJSON `FeatureCollection` with non-empty features, `properties.code`, `properties.name`, `properties.level`, `properties.center`.
  - `/data/boundaries/mapping_63_to_34.json`: valid 63-to-34 conversion table.
  - `/data/pois.geojson`: valid GeoJSON `FeatureCollection` of `Point` features (`[lng, lat]` within Vietnam bounds) with `id`, `name`, valid `category` (`warehouse | post_office | logistics_hub | mall | supermarket`), `address`, and `regionCode`.

## 3. Browser Test Contracts (`tests/playwright/ui/` & `tests/playwright/e2e/`)

- **Zero Page Errors**: Every test using `app.fixture.ts` asserts `pageErrors.length === 0` after completion.
- **Basemap Stubs**: All `https://basemaps.cartocdn.com/gl/*/style.json` and `https://basemaps.cartocdn.com/fonts/**` requests are fulfilled locally with `200`.
- **Site Selection 3-Concentric-Ring Invariants**:
  - Dense urban site (`3km` population `>= 5,000`) -> non-zero score `[0, 100]`, 3 concentric rings (`0-1km`, `1-2km`, `2-3km`) rendered, presets/sliders recalculate score live.
  - Sparse/offshore site (`3km` population `< 5,000`) -> `suitabilityScore === 0` with exclusion warning badge.
