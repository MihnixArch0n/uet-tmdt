# Data Model: Playwright Test Harness & Verification Entities

## 1. Test Fixture Context (`tests/playwright/fixtures/app.fixture.ts`)

| Entity | Type | Purpose |
| :--- | :--- | :--- |
| `pageErrors` | `Error[]` | Per-test array populated via `page.on('pageerror')`; asserted empty in fixture teardown so uncaught client exceptions fail immediately. |
| `gotoApp(urlPath?)` | `(urlPath?: string) => Promise<void>` | Navigates to `/` (or e.g. `/?aiDebug=1`), waits for MapLibre `<canvas>` visibility and primary navbar controls readiness. |
| `CartoStubStyle` | `MapLibre v8 Style JSON` | Minimal valid style JSON (`version: 8`, empty `sources`, `glyphs` template, single `background` layer) fulfilling `basemaps.cartocdn.com/gl/*/style.json`. |
| `CartoStubGlyph` | `Buffer (empty protobuf)` | `200` `application/x-protobuf` response for `basemaps.cartocdn.com/fonts/**`. |

## 2. Page Object Models (`tests/playwright/pages/`)

### `DashboardPage`
- **Scope**: Top `Navbar`, `AdminBreadcrumb`, `SearchBar`, `LayerControl`, `PopulationControlCard`, `MapLegend`, `DetailDrawer`, and MapLibre `<canvas>`.
- **Key Actions**: `switchLanguage(lang)`, `toggleTheme()`, `toggleLayer(key)`, `setEcommerceMetric(key)`, `setPopulationRenderMode(mode)`, `setPopulationMetricMode(mode)`, `searchAndSelect(query, optionMatch?)`, `resetBreadcrumb()`, `closeDetailDrawer()`, `openAiFromDrawer()`.

### `FilterComparePage`
- **Scope**: `MarketFilterPanel` (toggle button, EBI min/max inputs, Income min/max inputs, category chips `F&B`/`Fashion`/`Tech`/`FMCG`, matched region list, reset button) and `ComparePanel` (toggle button, Slot A/B `<select>` dropdowns, swap button, clear slot buttons, exit button, delta cards).
- **Key Actions**: `openFilters()`, `setEbiRange(min?, max?)`, `setIncomeRange(min?, max?)`, `toggleCategory(cat)`, `resetFilters()`, `selectMatchedRegion(nameOrCode)`, `openCompare()`, `selectCompareSlot(slot, code)`, `swapSlots()`, `clearSlot(slot)`, `closeCompare()`.

### `SiteAiPage`
- **Scope**: `SiteSelectionTool` (mode toggle button, active banner, 3-ring score card, exclusion banner, presets `default`/`o2o_showroom`/`last_mile_logistics`, 4 weight sliders `w1`–`w4`, reset weights, clear pin, AI trigger) + `AiConsultantDialog` (`MockControlsPanel`, `ScenarioSelector`, `ContextSummaryCard`, `ConsultationOutput`, `FollowUpPanel`).
- **Key Actions**: `toggleSiteSelectionMode()`, `clickMapAtRatio(xRatio, yRatio)`, `selectPreset(presetId)`, `setWeightSlider(index, value)`, `clearSitePin()`, `openAiFromSitePanel()`, `openAiFromNavbar()`, `selectMockOutcome(outcome)`, `selectScenario(scenarioId)`, `generateReport()`, `stopGeneration()`, `submitFollowUp(question)`, `clickSuggestedQuestion(index)`, `closeAiDialog()`.

## 3. Integration Verification Payloads

- **AI Request Payload**: Conforms to `analyzeRequestSchema` in `src/lib/ai/schema.ts` (`mode`, `mockOutcome`, `language`, `scenario`, `regionContext`, optional `siteEvaluation`, `messages`).
- **Static GIS Datasets**:
  - `demographics.json`: `DemographicMetric[]` (113 entries)
  - `ecommerce.json`: `EcommerceMetric[]` (113 entries)
  - `boundaries/*.geojson`: `FeatureCollection` (`country`, `provinces`, `districts`, `wards`)
  - `boundaries/mapping_63_to_34.json`: `Province63To34Entry[]`
  - `pois.geojson`: `FeatureCollection<Point, PoiProperties>`
