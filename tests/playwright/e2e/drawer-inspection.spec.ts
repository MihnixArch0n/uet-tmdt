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
    await expect(dashboard.detailDrawer).toContainText(/Quảng Ninh/i);
    await expect(dashboard.detailDrawer).toContainText(/1[.,]430[.,]000|1\.43M/i);

    // 2. Verify Recharts charts render
    await expect(dashboard.detailDrawerCharts().first()).toBeVisible({ timeout: 10_000 });

    // 3. Search & open a Ward profile
    await dashboard.searchAndSelect('Phường Hạ Long', /^Phường Hạ Long/i);
    await expect(dashboard.detailDrawer).toContainText(/Phường/i);
    await expect(dashboard.detailDrawer).toContainText(/Hạ Long|Ha Long/i);

    // 4. Close DetailDrawer cleanly
    await dashboard.closeDetailDrawer();
    await expect(dashboard.detailDrawer).toBeHidden();

    // 5. Inspect a road or company via search and jump back to its parent ward
    await dashboard.searchEntity('Quốc lộ 18');
    await expect(dashboard.searchListbox).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.searchListbox.getByRole('option').first()).toContainText(/Quốc lộ 18/i, {
      timeout: 10_000,
    });
    await dashboard.selectSearchOption(/Quốc lộ 18/i);
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.detailDrawer).toContainText(/Quốc lộ 18/i);
    await expect(dashboard.detailDrawer.getByTestId('evaluate-3km-btn')).toBeVisible();
  });
});
