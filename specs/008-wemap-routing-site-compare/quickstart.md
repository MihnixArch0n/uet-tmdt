# Quickstart Verification: WeMap Routing, Reverse Geocoding & Site A vs B Comparison

**Feature**: `008-wemap-routing-site-compare`

## Prerequisites

- Node.js + `pnpm` installed
- Active branch: `feat/008-wemap-routing-site-compare`
- `AI_MODE=mock` for zero-token AI verification
- `NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` unset to verify tokenless fallback safety (and optionally set to test live WeMap mode)

## Verification Commands

```bash
# 1. Type-check
pnpm exec tsc --noEmit

# 2. Lint
pnpm run lint

# 3. Unit tests
pnpm run test

# 4. Production build
pnpm run build

# 5. Playwright E2E & integration suite (mock AI, tokenless)
pnpm run test:pw
```

## Manual Smoke Test Checklist

1. **Tokenless Routing & Geolocation (US1)**:
   - Open DevTools Network tab; load the app with no WeMap token.
   - Verify **0** HTTP 401 errors and **0** requests to `apis.wemap.asia`.
   - Click the routing toggle button -> confirm panel opens (was closed by default).
   - Pick two points inside Thành phố Huế -> confirm route renders in metric units.
   - Switch light/dark theme or basemap style -> confirm route stays drawn without jumping the camera.
   - Open an entity detail card and click **Route here** -> verify routing panel opens with destination set.
   - Click `GeolocateControl` -> verify graceful behavior on grant or denial.
2. **Reverse Geocoding (US2)**:
   - Activate Site Selection and drop a pin on a main street in Huế.
   - Confirm loading indicator transitions to a human-readable street/ward address (`feature.address` preferred over `place_name`).
   - Re-pick rapidly -> verify previous request aborts and only latest address renders.
   - Verify `WeGeoCoder` map-click popup does not interfere while picking sites.
   - Open AI Consultant -> confirm resolved address and ward name are attached.
3. **Site A vs B Comparison (US3)**:
   - Click **Compare with Site B**, drop Site B pin.
   - Verify `SiteSelectionTool` widens from `27rem` to `34rem` and shows `Overview`, `Site A`, `Site B` tabs.
   - Verify both Site A and Site B concentric ring sets render simultaneously with distinct colors.
   - Verify 7-metric deltas, winners (lower is better for competition), and exclusion badges (`< 5,000` pop).
   - Drag weight sliders -> verify both Site A and B scores update instantaneously.
   - Test **Swap A↔B**, **Focus A/B**, **Fit both**, **Route A → B**, nearest **Logistics/Competitor** shortcuts, and **Compare with AI**.
