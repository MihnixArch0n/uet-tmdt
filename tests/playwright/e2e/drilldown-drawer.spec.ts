import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';

test.describe('3-Tier Administrative Drill-Down & No-Fabrication Ward DetailDrawer (E2E)', () => {
  test('drills down Country -> Province (01) -> Ward (00004), enforces Ward No-Fabrication UI, jumps to parent province, and resets', async ({
    page,
    gotoApp,
  }) => {
    const wardRequests: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/data/boundaries/wards/') && res.status() === 200) {
        wardRequests.push(res.url());
      }
    });

    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    await expect(dashboard.breadcrumbNav).toBeVisible();
    await expect(dashboard.breadcrumbRootButton).toBeVisible();
    await expect(dashboard.adminLevelToggleButton).toHaveText(/34 Tỉnh\/Thành|34 Provinces/);

    // 1. Search "Ha Noi" and select Thành phố Hà Nội (01)
    await dashboard.searchAndSelect('Ha Noi', /Thành phố Hà Nội/);

    // Lazy-loads wards/01.geojson on province drill-down
    await expect
      .poll(() => wardRequests.some((u) => u.endsWith('/data/boundaries/wards/01.geojson')))
      .toBe(true);

    // AdminBreadcrumb updates to show Việt Nam -> Thành phố Hà Nội (+ Reset button = 3 buttons)
    await expect(
      dashboard.breadcrumbNav.getByRole('button', { name: /Thành phố Hà Nội/ })
    ).toBeVisible();
    await expect(dashboard.breadcrumbNav.getByRole('button')).toHaveCount(3);
    await expect(
      dashboard.breadcrumbNav.getByText(/Phường\/Xã|Ward/, { exact: true })
    ).toBeVisible();

    // DetailDrawer opens with official GSO 2025, EBI 2026 rank/sub-indices, and NO transparency blocks/badges
    await expect(dashboard.detailDrawer).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('01', { exact: true })).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('#2/34').first()).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Minh bạch nguồn số liệu|Data Transparency/)
    ).toHaveCount(0);
    await expect(
      dashboard.detailDrawer.getByText(/Ước lượng \(63→34\)|Estimated \(63→34\)/)
    ).toHaveCount(0);
    await expect(
      dashboard.detailDrawer.getByText(/Lớp 2 \(Dân số\)|Layer 2 \(Demographics\)/)
    ).toHaveCount(0);
    await expect(
      dashboard.detailDrawer.getByText(/Lớp 3 \(Sức mua \/ EBI\)|Layer 3 \(EBI \/ Demand\)/)
    ).toHaveCount(0);
    await expect(dashboard.detailDrawer.getByText(/•\s*2025/)).toHaveCount(0);

    // KPI Grid + EBI 2026 Sub-Indices checks
    await expect(dashboard.detailDrawer.getByText(/87\.5\s*\/\s*100/)).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Chỉ số thành phần EBI 2026|EBI 2026 Sub-Indices/)
    ).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Hạ tầng & Nhân lực|Infra & HR/)
    ).toBeVisible();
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
    await expect(dashboard.detailDrawer.getByText(/780\.6 nghìn tỷ đ|780\.6T VND/)).toBeVisible();

    // Recharts <svg> containers render inside Province DetailDrawer
    const charts = dashboard.detailDrawerCharts();
    await expect(charts.first()).toBeVisible();
    expect(await charts.count()).toBeGreaterThanOrEqual(3);
    await expect(charts.first().locator('svg').first()).toBeVisible();

    // 2. Search & select Phường Ba Đình (00004) -> Strict No-Fabrication Ward DetailDrawer
    await dashboard.searchAndSelect('Phường Ba Đình', /Phường Ba Đình/);

    // 3-tier breadcrumb stays [Việt Nam, Thành phố Hà Nội] + Reset (zero District tier!)
    await expect(
      dashboard.breadcrumbNav.getByRole('button', { name: /Thành phố Hà Nội/ })
    ).toBeVisible();
    await expect(dashboard.breadcrumbNav.getByRole('button')).toHaveCount(3);
    await expect(
      dashboard.breadcrumbNav.getByText(/Phường\/Xã|Ward/, { exact: true })
    ).toBeVisible();

    await expect(dashboard.detailDrawer).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('Phường Ba Đình')).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('00004', { exact: true })).toBeVisible();
    await expect(dashboard.detailDrawer.getByText(/Trực thuộc|Parent Province/)).toBeVisible();
    await expect(dashboard.detailDrawer.getByText(/2[.,]97 km²/)).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Hạ tầng Logistics & Bán lẻ thực tế tại địa bàn|Local Logistics & Retail POIs/)
    ).toBeVisible();
    await expect(
      dashboard.detailDrawer.getByText(/Minh bạch dữ liệu cấp Phường \/ Xã \/ Đặc khu|Ward \/ Commune Data Transparency/)
    ).toHaveCount(0);

    // Strict No-Fabrication Ward UI Policy: NO Layer 2/3 KPIs and ZERO Recharts charts!
    await expect(
      dashboard.detailDrawer.getByText(/Điểm số EBI|EBI Score/)
    ).toHaveCount(0);
    await expect(
      dashboard.detailDrawer.getByText(/Tổng mức bán lẻ HH & DV|Total Retail Sales/)
    ).toHaveCount(0);
    await expect(dashboard.detailDrawerCharts()).toHaveCount(0);

    // 3. 1-click "Inspect Parent Province" button jumps cleanly back to Thành phố Hà Nội (01)
    const inspectParentBtn = dashboard.detailDrawer.getByRole('button', {
      name: /Xem thống kê cấp Tỉnh\/Thành chủ quản|Inspect Parent Province Analytics/i,
    });
    await expect(inspectParentBtn).toBeVisible();
    await inspectParentBtn.click();

    await expect(dashboard.detailDrawer.getByText('01', { exact: true })).toBeVisible();
    await expect(dashboard.detailDrawer.getByText(/87\.5\s*\/\s*100/)).toBeVisible();
    await expect(dashboard.detailDrawerCharts().first()).toBeVisible();

    // 4. Reset to 34-province national overview via breadcrumb Reset button
    await dashboard.breadcrumbResetButton.click();
    await expect(dashboard.breadcrumbResetButton).toBeHidden();
    await expect(dashboard.adminLevelToggleButton).toBeVisible();
    await expect(dashboard.adminLevelToggleButton).toHaveText(/34 Tỉnh\/Thành|34 Provinces/);

    // 5. Toggle Country <-> 34 Provinces view in AdminBreadcrumb
    await dashboard.adminLevelToggleButton.click();
    await expect(dashboard.adminLevelToggleButton).toHaveText(/Toàn quốc|Country/);

    await dashboard.adminLevelToggleButton.click();
    await expect(dashboard.adminLevelToggleButton).toHaveText(/34 Tỉnh\/Thành|34 Provinces/);
  });

  test('navigates cleanly back from ward selection via root breadcrumb button', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    await dashboard.searchAndSelect('Hoang Sa', /Đặc khu Hoàng Sa/);

    await expect(
      dashboard.breadcrumbNav.getByRole('button', { name: /Thành phố Đà Nẵng/ })
    ).toBeVisible();
    await expect(dashboard.detailDrawer).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('Đặc khu Hoàng Sa')).toBeVisible();
    await expect(dashboard.detailDrawer.getByText('20333', { exact: true })).toBeVisible();
    await expect(dashboard.detailDrawerCharts()).toHaveCount(0);

    await dashboard.breadcrumbRootButton.click();
    await expect(dashboard.adminLevelToggleButton).toBeVisible();
    await expect(dashboard.adminLevelToggleButton).toHaveText(/34 Tỉnh\/Thành|34 Provinces/);
  });
});
