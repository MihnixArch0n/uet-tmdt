import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';

test.describe('Local SearchBar & MarketResearchFilterPanel', () => {
  test('searches across ward/POI/company/road entries and updates DetailDrawer', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    // Search for Ha Long ward
    await dashboard.searchEntity('Phường Hạ Long');
    await expect(dashboard.searchListbox).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.searchListbox.getByRole('option').first()).toBeVisible();
    await dashboard.selectSearchOption(/^Phường Hạ Long/i);
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.detailDrawer).toContainText(/Hạ Long|Ha Long/i);
  });

  test('opens MarketResearchFilterPanel, filters layer counts, and resets cleanly', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    // Wait for initial layer counts to populate
    await expect(dashboard.layerControlPanel).toContainText('300', { timeout: 10_000 });
    await expect(dashboard.layerControlPanel).toContainText('220', { timeout: 10_000 });

    await dashboard.filterToggleButton.click();
    await expect(dashboard.filterPanel).toBeVisible();

    // Filter POIs to official OSM only
    await dashboard.filterPanel.getByRole('button', { name: /Chính thức|Official/i }).click();
    await page.waitForTimeout(300);

    // Filtered official POIs (40) should now show instead of 220
    await expect(dashboard.layerControlPanel).toContainText('40', { timeout: 5_000 });

    // Reset filters
    await dashboard.filterPanel.getByRole('button', { name: /Đặt lại|Reset/i }).click();
    await expect(dashboard.layerControlPanel).toContainText('220', { timeout: 5_000 });
  });
});
