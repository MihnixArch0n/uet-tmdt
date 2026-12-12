import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';

test.describe('Administrative Drill-Down & DetailDrawer Inspection (E2E)', () => {
  test('drills down from national view to province and district, inspects DetailDrawer metrics and Recharts, and resets via breadcrumb', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    // Wait for search index & map controls to hydrate
    await expect(dashboard.breadcrumbNav).toBeVisible();
    await expect(dashboard.breadcrumbRootButton).toBeVisible();

    // 1. Search "Ha Noi" and select Thành phố Hà Nội (VN-HN)
    await dashboard.searchAndSelect('Ha Noi', /Thành phố Hà Nội/);

    // AdminBreadcrumb updates to show root -> Thành phố Hà Nội (plus Reset button = 3 buttons)
    await expect(
      dashboard.breadcrumbNav.getByRole('button', { name: /Thành phố Hà Nội/ })
    ).toBeVisible();
    await expect(dashboard.breadcrumbNav.getByRole('button')).toHaveCount(3);

    // DetailDrawer opens with VN-HN metadata, provenance pills, KPI grid, top categories, and Recharts
    await expect(dashboard.detailDrawer).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('VN-HN', { exact: true })).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Lớp 2 \(Dân số\)|Layer 2 \(Demographics\)/)
    ).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Lớp 3 \(Sức mua \/ EBI\)|Layer 3 \(EBI \/ Demand\)/)
    ).toBeVisible();

    // KPI Grid checks (Population, EBI Score, Core Age 18-45, Urbanization, Avg Income, Total Retail Sales)
    await expect(dashboard.detailDrawer.getByText(/87\.5\s*\/\s*100/)).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Nhóm 18–45 tuổi|Core Age 18–45/)
    ).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Tỷ lệ đô thị hóa|Urbanization/)
    ).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Thu nhập bình quân|Avg\. Income/)
    ).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Tổng mức bán lẻ HH & DV|Total Retail Sales/)
    ).toBeVisible();

    // Top online categories tags
    await expect(
      dashboard.detailDrawer.getByText(/Ngành hàng tiềm năng|Top Online Categories/)
    ).toBeVisible();
    await expect(dashboard.detailDrawer.getByText(/FMCG & Mỹ phẩm/)).toBeVisible();

    // Recharts <svg> containers render inside DetailDrawer
    const charts = dashboard.detailDrawerCharts();
    await expect(charts.first()).toBeVisible();
    expect(await charts.count()).toBeGreaterThanOrEqual(3);
    await expect(charts.first().locator('svg').first()).toBeVisible();

    // 2. Search and select district Quận Cầu Giấy (005) -> 3-tier breadcrumb
    await dashboard.searchAndSelect('Cau Giay', /Quận Cầu Giấy/);

    await expect(
      dashboard.breadcrumbNav.getByRole('button', { name: /Quận Cầu Giấy/ })
    ).toBeVisible();
    // 3 tiers: Việt Nam -> Thành phố Hà Nội -> Quận Cầu Giấy (plus Reset button = 4 buttons)
    await expect(dashboard.breadcrumbNav.getByRole('button')).toHaveCount(4);
    await expect(dashboard.detailDrawer.getByText('005', { exact: true })).toBeVisible();
    await expect(dashboard.detailDrawer.getByText(/94\.6\s*\/\s*100/)).toBeVisible();

    // 3. Reset to national overview via breadcrumb Reset button
    await dashboard.breadcrumbResetButton.click();
    await expect(dashboard.breadcrumbResetButton).toBeHidden();
    await expect(dashboard.adminLevelToggleButton).toBeVisible();
    await expect(dashboard.adminLevelToggleButton).toHaveText(/63 Tỉnh\/Thành|63 Provinces/);

    // 4. Toggle Country <-> 63 Provinces view in AdminBreadcrumb
    await dashboard.adminLevelToggleButton.click();
    await expect(dashboard.adminLevelToggleButton).toHaveText(/Toàn quốc|Country/);

    await dashboard.adminLevelToggleButton.click();
    await expect(dashboard.adminLevelToggleButton).toHaveText(/63 Tỉnh\/Thành|63 Provinces/);
  });

  test('can drill to ward level (4 tiers) and return via root breadcrumb button', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    // Search and select Phường Nghĩa Đô (ward under Quận Cầu Giấy -> Hà Nội)
    await dashboard.searchAndSelect('Nghia Do', /Phường Nghĩa Đô/);

    // For a ward selection, AdminBreadcrumb shows its 3 parent tiers (Việt Nam -> Hà Nội -> Cầu Giấy) + ward badge
    await expect(
      dashboard.breadcrumbNav.getByRole('button', { name: /Quận Cầu Giấy/ })
    ).toBeVisible();
    await expect(dashboard.breadcrumbNav.getByRole('button')).toHaveCount(4);
    await expect(
      dashboard.breadcrumbNav.getByText(/Phường\/Xã|Ward/, { exact: true })
    ).toBeVisible();
    await expect(dashboard.detailDrawer).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('Phường Nghĩa Đô')).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('00157', { exact: true })).toBeVisible();

    // Ascend back to national overview via root breadcrumb button
    await dashboard.breadcrumbRootButton.click();
    await expect(dashboard.adminLevelToggleButton).toBeVisible();
    await expect(dashboard.adminLevelToggleButton).toHaveText(/63 Tỉnh\/Thành|63 Provinces/);
  });
});
