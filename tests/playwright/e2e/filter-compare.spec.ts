import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { FilterComparePage } from '../pages/FilterComparePage';

test.describe('Market Filter to Two-Region Compare Workflow (E2E)', () => {
  test('filters 34 provinces, opens DetailDrawer with ecommerce layer enabled, compares 01 vs 79 with real retail sales & EBI sub-indices, and swaps', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    const filterCompare = new FilterComparePage(page);
    await gotoApp('/');

    // Initially ecommerce layer is off
    await expect(dashboard.layerCheckbox('ecommerce')).not.toBeChecked();

    // 1. Open MarketFilterPanel, set minEbi = 50 and category Tech
    await filterCompare.openFilters();
    await expect(filterCompare.filterPanel).toBeVisible();

    await filterCompare.setEbiRange(50);
    await filterCompare.toggleCategory('Tech');

    // Ecommerce layer auto-enables when filter criteria are set
    await expect(dashboard.layerCheckbox('ecommerce')).toBeChecked();

    // Wait for matched regions quick list to populate and click Hà Nội (01)
    await expect(filterCompare.matchedRegionButtons.first()).toBeVisible();
    const matchedCount = await filterCompare.matchedRegionButtons.count();
    expect(matchedCount).toBe(2);

    await filterCompare.selectMatchedRegion(/Hà Nội/i);

    // DetailDrawer opens for 01 and ecommerce layer remains enabled
    await expect(dashboard.detailDrawer).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('01', { exact: true })).toBeVisible();
    await expect(dashboard.layerCheckbox('ecommerce')).toBeChecked();

    // Close filter popover before opening Compare Mode
    await filterCompare.closeFilters();

    // 2. Enter Compare Mode -> DetailDrawer hides so it never overlaps ComparePanel
    await filterCompare.openCompare();
    await expect(filterCompare.comparePanel).toBeVisible();
    await expect(dashboard.detailDrawer).toBeHidden();

    // 3. Select 01 (Slot A) and 79 (Slot B)
    await expect(
      filterCompare.slotASelect.locator('option[value="01"]')
    ).toBeAttached();
    await filterCompare.selectCompareSlot(0, '01');
    await filterCompare.selectCompareSlot(1, '79');

    // Verify 3 metric rows + 1 EBI 2026 sub-indices card + 1 top categories card = 5 cards
    const metricCards = filterCompare.comparePanel.locator('div.flex-1 > div');
    await expect(metricCards).toHaveCount(5);

    const ebiRow = metricCards.nth(0);
    await expect(ebiRow).toContainText(/87\.5\s*\/\s*100/);
    await expect(ebiRow).toContainText(/91\.1\s*\/\s*100/);
    await expect(ebiRow).toContainText('#2/34');
    await expect(ebiRow).toContainText('#1/34');
    await expect(ebiRow).toContainText(/B (Dẫn đầu|Leads)/);
    await expect(ebiRow).toContainText(/\(\+3\.6\s*\/\s*\+4\.1%\)/);

    const incomeRow = metricCards.nth(1);
    await expect(incomeRow).toContainText(/8\.37/);
    await expect(incomeRow).toContainText(/8\.06/);
    await expect(incomeRow).toContainText(/A (Dẫn đầu|Leads)/);

    const retailSalesRow = metricCards.nth(2);
    await expect(retailSalesRow).toContainText(
      /Tổng mức bán lẻ HH & DV|Total Retail Sales/
    );
    await expect(retailSalesRow).toContainText(/780\.6 nghìn tỷ đ|780\.6T VND/);
    await expect(retailSalesRow).toContainText(/1585\.7 nghìn tỷ đ|1585\.7T VND/);
    await expect(retailSalesRow).toContainText(/B (Dẫn đầu|Leads)/);

    const subIndicesCard = metricCards.nth(3);
    await expect(subIndicesCard).toContainText(
      /Chỉ số thành phần EBI 2026|EBI 2026 Sub-Indices/
    );
    await expect(subIndicesCard).toContainText(/92\.4/);
    await expect(subIndicesCard).toContainText(/93\.4/);

    const categoriesRow = metricCards.nth(4);
    await expect(categoriesRow).toContainText(/Ngành hàng tiềm năng|Top Online Categories/);
    await expect(categoriesRow).toContainText(/FMCG & Mỹ phẩm \(31%\)/);
    await expect(categoriesRow).toContainText(/FMCG & Mỹ phẩm \(33%\)/);

    // 4. Click Swap and verify slots & metric values/leaders flip
    await filterCompare.swapCompareSlots();
    await expect(filterCompare.slotASelect).toHaveValue('79');
    await expect(filterCompare.slotBSelect).toHaveValue('01');
    await expect(ebiRow).toContainText(/A (Dẫn đầu|Leads)/);
    await expect(incomeRow).toContainText(/B (Dẫn đầu|Leads)/);
    await expect(retailSalesRow).toContainText(/A (Dẫn đầu|Leads)/);

    // 5. Exit Compare Mode
    await filterCompare.closeCompare();
    await expect(filterCompare.comparePanel).toBeHidden();
  });
});
