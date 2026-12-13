import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PLAYWRIGHT_PORT || 3100);
const BASE_URL = `http://127.0.0.1:${PORT}`;

const CHROMIUM_WEBGL_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
];

export default defineConfig({
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    {
      name: 'integration',
      testDir: './tests/playwright/integration',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          args: CHROMIUM_WEBGL_ARGS,
        },
      },
    },
    {
      name: 'ui',
      testDir: './tests/playwright/ui',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          args: CHROMIUM_WEBGL_ARGS,
        },
      },
    },
    {
      name: 'e2e',
      testDir: './tests/playwright/e2e',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          args: CHROMIUM_WEBGL_ARGS,
        },
      },
    },
  ],
  webServer: {
    command: `sh -c "[ -f .next/BUILD_ID ] || pnpm run build; exec pnpm exec next start --hostname 127.0.0.1 --port ${PORT}"`,
    url: BASE_URL,
    env: {
      AI_MODE: 'mock',
    },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
