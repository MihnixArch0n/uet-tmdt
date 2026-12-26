import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1280', width: 1280, height: 800 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
] as const;

function trackConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Ignore MapLibre font parser error caused by app.fixture.ts offline empty PBF stub
    if (/glyphs is not iterable/i.test(text)) return;
    // Ignore expected external offline/aborted fetches in headless test env
    if (/Failed to load resource: net::ERR_/i.test(text)) return;
    errors.push(text);
  });
  return errors;
}

test.describe('Layout hygiene, no overlaps, and unified search', () => {
  for (const vp of VIEWPORTS) {
    test(`no .we-geocoder-container, no legend/scale overlap, no console errors at ${vp.name}`, async ({
      page,
      gotoApp,
    }) => {
      const consoleErrors = trackConsoleErrors(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoApp('/');

      const dashboard = new DashboardPage(page);
      await expect(dashboard.mapCanvas).toBeVisible({ timeout: 10_000 });

      // Lăng Bác WeGeocoder widget must be completely removed
      await expect(page.locator('.we-geocoder-container')).toHaveCount(0);

      // Mobile 390x844: header no horizontal overflow; LayerControl & MapLegend start collapsed
      if (vp.width <= 390) {
        const overflow = await page.evaluate(() => {
          const header = document.querySelector('header');
          if (!header) return null;
          return {
            scrollWidth: header.scrollWidth,
            clientWidth: header.clientWidth,
          };
        });
        expect(overflow).not.toBeNull();
        expect(overflow!.scrollWidth).toBeLessThanOrEqual(overflow!.clientWidth);

        // Collapsed LayerControl hides checkboxes; collapsed MapLegend hides expanded legend body
        await expect(dashboard.layerControlPanel).toBeVisible();
        await expect(dashboard.layerCheckbox('pois')).toHaveCount(0);
        await expect(dashboard.mapLegend).toBeVisible();
        await expect(dashboard.mapLegend.locator('button')).toHaveCount(1);
        await expect(dashboard.mapLegend).not.toContainText(/Đường chính|Arterial/i);
      }

      // MapLegend (when visible) must NOT vertically overlap .mapboxgl-ctrl-scale
      const scaleCtrl = page.locator('.mapboxgl-ctrl-scale').first();
      if (
        (await dashboard.mapLegend.isVisible().catch(() => false)) &&
        (await scaleCtrl.isVisible().catch(() => false))
      ) {
        const legendBox = await dashboard.mapLegend.boundingBox();
        const scaleBox = await scaleCtrl.boundingBox();
        expect(legendBox).not.toBeNull();
        expect(scaleBox).not.toBeNull();
        const verticalOverlap =
          legendBox!.y < scaleBox!.y + scaleBox!.height &&
          legendBox!.y + legendBox!.height > scaleBox!.y;
        const horizontalOverlap =
          legendBox!.x < scaleBox!.x + scaleBox!.width &&
          legendBox!.x + legendBox!.width > scaleBox!.x;
        expect(
          verticalOverlap && horizontalOverlap,
          `MapLegend ${JSON.stringify(legendBox)} overlaps ScaleControl ${JSON.stringify(scaleBox)}`,
        ).toBe(false);
        expect(
          legendBox!.y + legendBox!.height,
          `MapLegend bottom (${legendBox!.y + legendBox!.height}) should sit above ScaleControl top (${scaleBox!.y})`,
        ).toBeLessThanOrEqual(scaleBox!.y + 1);
      }

      // WeStyleSelector trigger width >= 48px
      const styleTrigger = page.locator('button.we-style-selector-trigger').first();
      if (await styleTrigger.isVisible({ timeout: 3_000 }).catch(() => false)) {
        const styleBox = await styleTrigger.boundingBox();
        expect(styleBox).not.toBeNull();
        expect(styleBox!.width).toBeGreaterThanOrEqual(48);
      }

      // Z-index hierarchy: .we-routing-wrapper < header (30) < AiConsultantDialog (60)
      const zIndexes = await page.evaluate(() => {
        const parseZ = (el: Element | null) => {
          if (!el) return null;
          const raw = window.getComputedStyle(el).zIndex;
          const num = Number.parseInt(raw, 10);
          return Number.isFinite(num) ? num : 0;
        };
        return {
          header: parseZ(document.querySelector('header')),
          routing: parseZ(document.querySelector('.we-routing-wrapper')),
        };
      });
      expect(zIndexes.header).toBe(30);
      if (zIndexes.routing !== null) {
        expect(zIndexes.routing).toBeLessThan(zIndexes.header!);
      }

      // Wait briefly for any late async console errors
      await page.waitForTimeout(200);
      expect(
        consoleErrors,
        `Unexpected console errors at ${vp.name}: ${consoleErrors.join(' | ')}`,
      ).toHaveLength(0);
    });
  }

  test('desktop RightWorkspaceDock mutual exclusion, AI dialog z-index, and unified SearchBar', async ({
    page,
    gotoApp,
  }) => {
    const consoleErrors = trackConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoApp('/');

    const dashboard = new DashboardPage(page);
    await expect(dashboard.mapCanvas).toBeVisible({ timeout: 10_000 });

    // Stub external Nominatim so unified SearchBar tests local ranking cleanly offline
    await page.route('https://nominatim.openstreetmap.org/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([]),
      });
    });

    // Unified SearchBar ranking checks
    await dashboard.searchEntity('Sân bay Phú Bài');
    await expect(dashboard.searchListbox).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.searchListbox.getByRole('option').first()).toContainText(
      /Sân bay quốc tế Phú Bài/i,
      { timeout: 10_000 },
    );

    await dashboard.searchEntity('Đại Nội');
    await expect(dashboard.searchListbox.getByRole('option').first()).toContainText(
      /Hoàng Thành/i,
      { timeout: 10_000 },
    );

    await dashboard.searchEntity('Thuận Hóa');
    await expect(dashboard.searchListbox.getByRole('option').first()).toContainText(
      /Phường Thuận Ho[áa]/i,
      { timeout: 10_000 },
    );

    // Select ward -> opens DetailDrawer inside RightWorkspaceDock
    await dashboard.selectSearchOption(/Phường Thuận Ho[áa]/i);
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.filterPanel).toHaveCount(0);

    // Open Filter -> replaces DetailDrawer (never both mounted simultaneously)
    await dashboard.filterToggleButton.click();
    await expect(dashboard.filterPanel).toBeVisible({ timeout: 5_000 });
    await expect(dashboard.detailDrawer).toHaveCount(0);

    // Activate Site Selection -> closes Filter and shows single-site banner
    const siteToggleBtn = dashboard.header.getByRole('button', {
      name: /Phân tích 3 vòng đồng tâm|Đánh giá vị trí|3-Concentric-Ring Analysis|Site Scoring/i,
    });
    await siteToggleBtn.click();
    await expect(dashboard.filterPanel).toHaveCount(0);
    await expect(dashboard.detailDrawer).toHaveCount(0);
    await expect(page.getByTestId('site-selection-banner')).toBeVisible({ timeout: 5_000 });

    // Click map center to drop Site A -> opens SiteSelectionPanel inside RightWorkspaceDock
    const mapBox = await dashboard.mapCanvas.boundingBox();
    expect(mapBox).not.toBeNull();
    await page.mouse.click(mapBox!.x + mapBox!.width * 0.45, mapBox!.y + mapBox!.height * 0.5);
    await expect(page.getByTestId('right-workspace-dock')).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.filterPanel).toHaveCount(0);
    await expect(dashboard.detailDrawer).toHaveCount(0);
    await expect(page.getByTestId('right-workspace-dock')).toContainText(/0–3 km/);

    // Check AiConsultantDialog z-index (60) > header (30) > routing (< 30)
    await dashboard.aiConsultantNavButton.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 5_000 });
    const stackOrder = await page.evaluate(() => {
      const parseZ = (el: Element | null) => {
        if (!el) return null;
        const raw = window.getComputedStyle(el).zIndex;
        const num = Number.parseInt(raw, 10);
        return Number.isFinite(num) ? num : 0;
      };
      const dialogEl = document.querySelector('[role="dialog"]');
      const overlayEl = dialogEl?.parentElement ?? null;
      return {
        header: parseZ(document.querySelector('header')),
        routing: parseZ(document.querySelector('.we-routing-wrapper')),
        dialog: parseZ(dialogEl) || parseZ(overlayEl),
        overlay: parseZ(overlayEl),
      };
    });
    expect(stackOrder.header).toBe(30);
    expect(Math.max(stackOrder.dialog ?? 0, stackOrder.overlay ?? 0)).toBe(60);
    if (stackOrder.routing !== null) {
      expect(stackOrder.routing).toBeLessThan(stackOrder.header!);
    }

    expect(
      consoleErrors,
      `Unexpected desktop console errors: ${consoleErrors.join(' | ')}`,
    ).toHaveLength(0);
  });
});
