import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';

const companiesData = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'public', 'data', 'companies.geojson'), 'utf8'),
) as { features: Array<{ properties: { dataSource: string } }> };
const poisData = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'public', 'data', 'pois.geojson'), 'utf8'),
) as { features: Array<{ properties: { category: string; dataSource: string } }> };

const companiesCount = companiesData.features.length;
const poisCount = poisData.features.length;
const logisticsPoiCount = poisData.features.filter(
  (f) => f.properties.category === 'logistics',
).length;

function countPattern(n: number): RegExp {
  const variants = [
    String(n),
    n.toLocaleString('en-US'),
    n.toLocaleString('vi-VN'),
  ].map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?:${[...new Set(variants)].join('|')})`);
}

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

    // Wait for initial dynamic layer counts to populate
    await expect(dashboard.layerControlPanel).toContainText(countPattern(companiesCount), {
      timeout: 10_000,
    });
    await expect(dashboard.layerControlPanel).toContainText(countPattern(poisCount), {
      timeout: 10_000,
    });

    await dashboard.filterToggleButton.click();
    await expect(dashboard.filterPanel).toBeVisible();

    // Data source (mock) and employee band controls have been removed from the filter panel
    await expect(
      dashboard.filterPanel.getByRole('button', { name: /Mẫu|Mock/i }),
    ).toHaveCount(0);
    await expect(
      dashboard.filterPanel.getByText(/Nguồn dữ liệu|Data source|Quy mô nhân sự|Employee bands/i),
    ).toHaveCount(0);

    // Filter to Logistics POI category and verify exact dynamic count
    await dashboard.filterPanel
      .getByRole('button', { name: /Kho vận & Bưu cục|Logistics & Post/i })
      .click();
    await expect(
      dashboard.layerControlPanel.locator('label', { has: page.getByTestId('layer-toggle-pois') }),
    ).toContainText(countPattern(logisticsPoiCount), { timeout: 5_000 });

    // Reset filters cleanly
    await dashboard.filterPanel.getByRole('button', { name: /Đặt lại|Reset/i }).first().click();
    await expect(dashboard.layerControlPanel).toContainText(countPattern(poisCount), {
      timeout: 5_000,
    });
  });
});
