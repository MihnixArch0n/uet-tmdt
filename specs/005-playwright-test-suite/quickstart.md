# Quickstart: Running the AtlasIQ Playwright Test Suite

## Prerequisites

- Node.js 20+ and `pnpm` (v12+)
- Chromium installed via Playwright (`pnpm exec playwright install chromium`)

## Run Commands

```bash
# 1. Existing unit tests (tsx)
pnpm test

# 2. All Playwright projects (integration + ui + e2e)
pnpm run test:pw

# 3. Individual Playwright projects
pnpm run test:integration
pnpm run test:ui
pnpm run test:e2e

# 4. Full verification (unit + all Playwright suites)
pnpm run test:all

# 5. Typecheck / production build & ESLint
pnpm run build
pnpm run lint
```

## Configuration Notes

- **Port override**: Set `PLAYWRIGHT_PORT=3200 pnpm run test:pw` if port `3100` is occupied.
- **Mock AI Mode**: Playwright automatically starts `next start` with `AI_MODE=mock`, so no `GOOGLE_GENERATIVE_AI_API_KEY` is required.
- **Debug Controls**: Navigate to `/?aiDebug=1` or press `Ctrl+Shift+M` inside the AI Consultant dialog to test `success`, `model_failover`, `service_error`, `rate_limited`, `unconfigured`, and `timeout` outcomes interactively.
