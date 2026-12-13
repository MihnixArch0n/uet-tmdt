import { test as base, expect, type Page } from '@playwright/test';

const EMPTY_MAPLIBRE_STYLE = {
  version: 8,
  sources: {},
  glyphs: 'https://basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf',
  layers: [
    {
      id: 'bg',
      type: 'background',
      paint: {
        'background-color': '#f4f4f5',
      },
    },
  ],
};

const EMPTY_PROTOBUF_BUFFER = Buffer.alloc(0);

export type GotoAppFn = (urlPath?: string) => Promise<void>;

export interface AppFixture {
  pageErrors: Error[];
  gotoApp: GotoAppFn;
}

/**
 * Installs deterministic stubs for external CartoDB vector styles and glyph fonts
 * so headless Chromium renders MapLibre GL cleanly offline without network errors.
 */
async function installMapBasemapStubs(page: Page): Promise<void> {
  await page.route('https://basemaps.cartocdn.com/gl/*/style.json', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(EMPTY_MAPLIBRE_STYLE),
    });
  });

  await page.route('https://basemaps.cartocdn.com/fonts/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/x-protobuf',
      body: EMPTY_PROTOBUF_BUFFER,
    });
  });
}

export const test = base.extend<AppFixture>({
  pageErrors: async ({ page }, use) => {
    const errors: Error[] = [];
    const listener = (err: Error) => {
      errors.push(err);
    };
    page.on('pageerror', listener);
    await use(errors);
    page.off('pageerror', listener);
    expect(
      errors,
      `Expected zero uncaught pageerror exceptions, got: ${errors.map((e) => e.message).join('; ')}`
    ).toHaveLength(0);
  },

  gotoApp: async ({ page, pageErrors }, use) => {
    // Reference pageErrors so the zero-pageerror gate always runs when gotoApp is used.
    void pageErrors;
    await installMapBasemapStubs(page);

    const gotoApp: GotoAppFn = async (urlPath = '/') => {
      await page.goto(urlPath, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('header')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('main canvas').first()).toBeVisible({ timeout: 20_000 });
    };

    await use(gotoApp);
  },
});

export { expect };
