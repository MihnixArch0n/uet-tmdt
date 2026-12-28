import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';

test.describe('E2E DetailDrawer inspection across 6-layer entities', () => {
  test('opens Province overview with Recharts, jumps to Ward profile, and inspects entity details', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    // 1. Open Province Overview from Navbar
    await dashboard.provinceOverviewButton.click();
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.detailDrawer).toContainText(/Huế/i);
    await expect(dashboard.detailDrawer).toContainText(/1[.,]432[.,]986|1\.43M/i);

    // 2. Verify Recharts charts render
    await expect(dashboard.detailDrawerCharts().first()).toBeVisible({ timeout: 10_000 });

    // 3. Search & open a Ward profile
    await dashboard.searchAndSelect('Phường Phú Xuân', /^Phường Phú Xuân/i);
    await expect(dashboard.detailDrawer).toContainText(/Phường/i);
    await expect(dashboard.detailDrawer).toContainText(/Phú Xuân|Phu Xuan/i);

    // 4. Close DetailDrawer cleanly
    await dashboard.closeDetailDrawer();
    await expect(dashboard.detailDrawer).toBeHidden();

    // 5. Inspect a road or company via search and jump back to its parent ward
    await dashboard.searchEntity('Quốc lộ 1');
    await expect(dashboard.searchListbox).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.searchListbox.getByRole('option').first()).toContainText(/Quốc lộ 1/i, {
      timeout: 10_000,
    });
    await dashboard.selectSearchOption(/Quốc lộ 1/i);
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.detailDrawer).toContainText(/Quốc lộ 1/i);
    await expect(dashboard.detailDrawer.getByTestId('evaluate-3km-btn')).toBeVisible();
  });

  test('keeps camera zoom when clicking a ward polygon and only zooms on explicit ward zoom action', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    // 1. Zoom in deeply via search to a POI inside the large Phú Bài ward
    await dashboard.searchEntity('Sân bay Phú Bài');
    await expect(dashboard.searchListbox).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.searchListbox.getByRole('option').first()).toContainText(
      /Sân bay quốc tế Phú Bài/i,
      { timeout: 10_000 },
    );
    await dashboard.selectSearchOption(/Sân bay quốc tế Phú Bài/i);
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });

    // Wait for SearchBar flyTo(coords, 15) animation to settle
    await page.waitForTimeout(1300);
    await dashboard.closeDetailDrawer();
    await expect(dashboard.detailDrawer).toBeHidden();

    const scaleControl = page.locator('.mapboxgl-ctrl-scale').first();
    await expect(scaleControl).toBeVisible({ timeout: 10_000 });
    const scaleBeforeClick = (await scaleControl.textContent())?.trim() ?? '';
    expect(scaleBeforeClick.length).toBeGreaterThan(0);

    // 2. Hide point/road layers so the map click deterministically hits ward-boundaries-fill
    await dashboard.setLayerVisible('pois', false);
    await dashboard.setLayerVisible('companies', false);
    await dashboard.setLayerVisible('roads', false);

    // 3. Click open ward polygon area on the canvas -> opens DetailDrawer without resetting zoom
    const mapBox = await dashboard.mapCanvas.boundingBox();
    expect(mapBox).not.toBeNull();
    await page.mouse.click(mapBox!.x + mapBox!.width * 0.45, mapBox!.y + mapBox!.height * 0.5);

    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.detailDrawer).toContainText(/Phường|Xã|Ward|Commune/i);
    const zoomToWardBtn = dashboard.detailDrawer.getByTestId('ward-zoom-btn');
    await expect(zoomToWardBtn).toBeVisible();

    // Wait longer than the previous 750ms fitBounds duration and verify zoom did not change
    await page.waitForTimeout(1000);
    const scaleAfterWardClick = (await scaleControl.textContent())?.trim() ?? '';
    expect(scaleAfterWardClick).toBe(scaleBeforeClick);

    // 4. Explicit "Zoom to ward" button still fits the camera to the ward boundary
    await zoomToWardBtn.click();
    await page.waitForTimeout(1200);
    const scaleAfterExplicitZoom = (await scaleControl.textContent())?.trim() ?? '';
    expect(scaleAfterExplicitZoom.length).toBeGreaterThan(0);
    expect(scaleAfterExplicitZoom).not.toBe(scaleBeforeClick);
  });
});
