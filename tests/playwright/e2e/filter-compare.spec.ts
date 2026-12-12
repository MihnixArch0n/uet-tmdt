import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { FilterComparePage } from '../pages/FilterComparePage';

test.describe('Market Filter to Two-Region Compare Workflow (E2E)', () => {
  test('filters markets, opens DetailDrawer with ecommerce layer enabled, then compares VN-HN vs VN-SG and swaps', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    const filterCompare = new FilterComparePage(page);
    await gotoApp('/');

    // Initially ecommerce layer is off
    await expect(dashboard.layerCheckbox('ecommerce')).not.toBeChecked();

    // 1. Open MarketFilterPanel, set minEbi = 50 and category Tech (and verify F&B filtering too)
    await filterCompare.openFilters();
    await expect(filterCompare.filterPanel).toBeVisible();

    await filterCompare.setEbiRange(50);
    await filterCompare.toggleCategory('Tech');

    // Ecommerce layer auto-enables when filter criteria are set
    await expect(dashboard.layerCheckbox('ecommerce')).toBeChecked();

    // Wait for matched regions quick list to populate and click a matched region
    await expect(filterCompare.matchedRegionButtons.first()).toBeVisible();
    const matchedCount = await filterCompare.matchedRegionButtons.count();
    expect(matchedCount).toBeGreaterThan(0);

    await filterCompare.selectMatchedRegion(/Hà Nội|VN-HN/i);

    // DetailDrawer opens for the selected region and ecommerce layer remains enabled
    await expect(dashboard.detailDrawer).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('VN-HN', { exact: true })).toBeVisible();
    await expect(dashboard.layerCheckbox('ecommerce')).toBeChecked();

    // Close filter popover before opening Compare Mode
    await filterCompare.closeFilters();

    // 2. Enter Compare Mode -> DetailDrawer hides so it never overlaps ComparePanel
    await filterCompare.openCompare();
    await expect(filterCompare.comparePanel).toBeVisible();
    await expect(dashboard.detailDrawer).toBeHidden();

    // 3. Select VN-HN (Slot A) and VN-SG (Slot B)
    await expect(
      filterCompare.slotASelect.locator('option[value="VN-HN"]')
    ).toBeAttached();
    await filterCompare.selectCompareSlot(0, 'VN-HN');
    await filterCompare.selectCompareSlot(1, 'VN-SG');

    // Verify all 3 comparison metric rows render values + leader badges with delta where applicable
    const metricCards = filterCompare.comparePanel.locator('div.flex-1 > div');
    // 3 metric rows + 1 top categories card = 4 cards
    await expect(metricCards).toHaveCount(4);

    const ebiRow = metricCards.nth(0);
    await expect(ebiRow).toContainText(/87\.5\s*\/\s*100/);
    await expect(ebiRow).toContainText(/91\.1\s*\/\s*100/);
    await expect(ebiRow).toContainText(/B (Dẫn đầu|Leads)/);
    await expect(ebiRow).toContainText(/\(\+3\.6\s*\/\s*\+4\.1%\)/);

    const incomeRow = metricCards.nth(1);
    await expect(incomeRow).toContainText(/8\.37/);
    await expect(incomeRow).toContainText(/7\.90/);
    await expect(incomeRow).toContainText(/A (Dẫn đầu|Leads)/);

    const retailSalesRow = metricCards.nth(2);
    await expect(retailSalesRow).toContainText(
      /Tổng mức bán lẻ HH & DV|Total Retail Sales/
    );
    await expect(retailSalesRow).toContainText(/Chưa có dữ liệu|No data/);

    // Verify top categories appear side-by-side
    const categoriesRow = metricCards.nth(3);
    await expect(categoriesRow).toContainText(/Ngành hàng tiềm năng|Top Online Categories/);
    await expect(categoriesRow).toContainText(/FMCG & Mỹ phẩm \(31%\)/);
    await expect(categoriesRow).toContainText(/FMCG & Mỹ phẩm \(33%\)/);

    // 4. Click Swap and verify slots & metric values/leaders flip
    await filterCompare.swapCompareSlots();
    await expect(filterCompare.slotASelect).toHaveValue('VN-SG');
    await expect(filterCompare.slotBSelect).toHaveValue('VN-HN');
    await expect(ebiRow).toContainText(/A (Dẫn đầu|Leads)/);
    await expect(incomeRow).toContainText(/B (Dẫn đầu|Leads)/);

    // 5. Exit Compare Mode
    await filterCompare.closeCompare();
    await expect(filterCompare.comparePanel).toBeHidden();
  });
});
