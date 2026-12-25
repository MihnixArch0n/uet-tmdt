import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';

const companiesCount = String(
  JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'public', 'data', 'companies.geojson'), 'utf8'),
  ).features.length,
);

test.describe('Local SearchBar & MarketResearchFilterPanel', () => {
  test('searches across ward/POI/company/road entries and updates DetailDrawer', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    // Search for Phu Xuan ward in Hue
    await dashboard.searchEntity('Phường Phú Xuân');
    await expect(dashboard.searchListbox).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.searchListbox.getByRole('option').first()).toBeVisible();
    await dashboard.selectSearchOption(/^Phường Phú Xuân/i);
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.detailDrawer).toContainText(/Phú Xuân|Phu Xuan/i);
  });

  test('opens MarketResearchFilterPanel, filters layer counts, and resets cleanly', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    // Wait for initial layer counts to populate
    await expect(dashboard.layerControlPanel).toContainText(companiesCount, { timeout: 10_000 });
    await expect(dashboard.layerControlPanel).toContainText('227', { timeout: 10_000 });

    await dashboard.filterToggleButton.click();
    await expect(dashboard.filterPanel).toBeVisible();

    // Filter POIs to official OSM only
    await dashboard.filterPanel.getByRole('button', { name: /Chính thức|Official/i }).click();
    await page.waitForTimeout(300);

    // Filtered official POIs (47) should now show instead of 227
    await expect(dashboard.layerControlPanel).toContainText('47', { timeout: 5_000 });

    // Reset filters
    await dashboard.filterPanel.getByRole('button', { name: /Đặt lại|Reset/i }).click();
    await expect(dashboard.layerControlPanel).toContainText('227', { timeout: 5_000 });
  });
});
