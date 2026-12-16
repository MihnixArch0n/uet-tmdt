import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { FilterComparePage } from '../pages/FilterComparePage';
import { SiteAiPage } from '../pages/SiteAiPage';

test.describe('Shell Layout, i18n & Theme Persistence', () => {
  test('renders 100vh full-bleed desktop shell without scroll overflow', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);

    await expect(dashboard.header).toBeVisible();
    await expect(dashboard.breadcrumbNav).toBeVisible();
    await expect(dashboard.layerControlPanel).toBeVisible();
    await expect(dashboard.mapLegend).toBeVisible();

    const canvasBox = await dashboard.mapCanvas.boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(canvasBox!.width).toBeGreaterThan(800);
    expect(canvasBox!.height).toBeGreaterThan(500);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));

    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    expect(overflow.scrollHeight).toBeLessThanOrEqual(overflow.innerHeight);
  });

  test('switches language VI <-> EN across shell components and persists across reload', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);
    const filterCompare = new FilterComparePage(page);
    const siteAi = new SiteAiPage(page);

    // Default hydrated language is Vietnamese (boundary + pois active -> POI legend visible)
    await expect(dashboard.heading).toContainText('Bản Đồ Số TMĐT');
    await expect(dashboard.layerControlPanel).toContainText('Lớp Dữ Liệu Bản Đồ');
    await expect(dashboard.layerControlPanel).toContainText('Lớp bản đồ (chọn 1)');
    await expect(dashboard.layerControlPanel).toContainText('Lớp phủ điểm');
    await expect(dashboard.mapLegend).toContainText('Kho / Bưu cục');
    await expect(dashboard.mapLegend).toContainText('TTTM / Siêu thị');

    // Switch to English
    await dashboard.switchLanguage('en');

    await expect(dashboard.heading).toContainText('VN E-Commerce GIS');
    await expect(dashboard.header).toContainText(
      'Spatial e-commerce market & consumer analytics powered by digital maps'
    );
    await expect(filterCompare.filterToggleButton).toContainText('Filters');
    await expect(filterCompare.compareToggleButton).toContainText('Compare');
    await expect(siteAi.siteToggleButton).toContainText('Site Select');
    await expect(dashboard.aiConsultantNavButton).toContainText('AI Consultant');

    await expect(dashboard.layerControlPanel).toContainText('Map Data Layers');
    await expect(dashboard.layerControlPanel).toContainText('Map Layer (single)');
    await expect(dashboard.layerControlPanel).toContainText('Point Overlay');
    await expect(dashboard.layerControlPanel).toContainText('Administrative Boundaries');
    await expect(dashboard.layerControlPanel).toContainText('Demographics & Population');
    await expect(dashboard.layerControlPanel).toContainText('Purchasing Power & EBI Score');
    await expect(dashboard.layerControlPanel).toContainText('Warehouses & Retail POIs');

    await expect(dashboard.mapLegend).toContainText('Hub / Post Office');
    await expect(dashboard.mapLegend).toContainText('Mall / Supermarket');

    await expect(dashboard.searchInput).toHaveAttribute(
      'placeholder',
      'Search province, ward, special zone (e.g. ba dinh, HCM, Hue)...'
    );

    const savedEn = await page.evaluate(() => localStorage.getItem('app_lang'));
    expect(savedEn).toBe('en');

    // Reload and verify EN persists
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(dashboard.header).toBeVisible({ timeout: 15_000 });
    await expect(dashboard.mapCanvas).toBeVisible({ timeout: 20_000 });
    await expect(dashboard.heading).toContainText('VN E-Commerce GIS');
    await expect(dashboard.layerControlPanel).toContainText('Map Data Layers');
    await expect(dashboard.mapLegend).toContainText('Hub / Post Office');
    await expect(dashboard.searchInput).toHaveAttribute(
      'placeholder',
      'Search province, ward, special zone (e.g. ba dinh, HCM, Hue)...'
    );

    // Switch back to Vietnamese
    await dashboard.switchLanguage('vi');

    await expect(dashboard.heading).toContainText('Bản Đồ Số TMĐT');
    await expect(dashboard.header).toContainText(
      'Phân tích thị trường thương mại điện tử & hành vi khách hàng trên nền bản đồ số'
    );
    await expect(filterCompare.filterToggleButton).toContainText('Bộ lọc');
    await expect(filterCompare.compareToggleButton).toContainText('So sánh');
    await expect(siteAi.siteToggleButton).toContainText('Chọn vị trí');
    await expect(dashboard.aiConsultantNavButton).toContainText('Cố vấn AI');

    await expect(dashboard.layerControlPanel).toContainText('Lớp Dữ Liệu Bản Đồ');
    await expect(dashboard.mapLegend).toContainText('Kho / Bưu cục');
    await expect(dashboard.mapLegend).toContainText('TTTM / Siêu thị');
    await expect(dashboard.searchInput).toHaveAttribute(
      'placeholder',
      'Tìm tỉnh/thành, phường/xã, đặc khu (VD: ba dinh, HCM, Huế)...'
    );

    const savedVi = await page.evaluate(() => localStorage.getItem('app_lang'));
    expect(savedVi).toBe('vi');

    // Reload and verify VI persists
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(dashboard.header).toBeVisible({ timeout: 15_000 });
    await expect(dashboard.mapCanvas).toBeVisible({ timeout: 20_000 });
    await expect(dashboard.heading).toContainText('Bản Đồ Số TMĐT');
  });

  test('toggles Dark <-> Light theme on <html> and persists across reload', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);
    const html = page.locator('html');

    const initiallyDark = await html.evaluate((el) => el.classList.contains('dark'));
    const firstExpectedTheme = initiallyDark ? 'light' : 'dark';
    const secondExpectedTheme = initiallyDark ? 'dark' : 'light';

    // First toggle
    await dashboard.toggleTheme();
    if (firstExpectedTheme === 'dark') {
      await expect(html).toHaveClass(/\bdark\b/);
    } else {
      await expect(html).not.toHaveClass(/\bdark\b/);
    }
    expect(await page.evaluate(() => localStorage.getItem('app_theme'))).toBe(firstExpectedTheme);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(dashboard.header).toBeVisible({ timeout: 15_000 });
    await expect(dashboard.mapCanvas).toBeVisible({ timeout: 20_000 });
    if (firstExpectedTheme === 'dark') {
      await expect(html).toHaveClass(/\bdark\b/);
    } else {
      await expect(html).not.toHaveClass(/\bdark\b/);
    }
    expect(await page.evaluate(() => localStorage.getItem('app_theme'))).toBe(firstExpectedTheme);

    // Second toggle back
    await dashboard.toggleTheme();
    if (secondExpectedTheme === 'dark') {
      await expect(html).toHaveClass(/\bdark\b/);
    } else {
      await expect(html).not.toHaveClass(/\bdark\b/);
    }
    expect(await page.evaluate(() => localStorage.getItem('app_theme'))).toBe(secondExpectedTheme);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(dashboard.header).toBeVisible({ timeout: 15_000 });
    await expect(dashboard.mapCanvas).toBeVisible({ timeout: 20_000 });
    if (secondExpectedTheme === 'dark') {
      await expect(html).toHaveClass(/\bdark\b/);
    } else {
      await expect(html).not.toHaveClass(/\bdark\b/);
    }
  });

  test('renders cleanly on mobile viewport (390x844) with accessible navbar actions', async ({
    page,
    gotoApp,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp('/');

    const dashboard = new DashboardPage(page);
    const filterCompare = new FilterComparePage(page);
    const siteAi = new SiteAiPage(page);

    await expect(dashboard.header).toBeVisible();
    await expect(dashboard.breadcrumbNav).toBeVisible();
    await expect(dashboard.mapLegend).toBeVisible();

    const canvasBox = await dashboard.mapCanvas.boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(canvasBox!.width).toBeGreaterThan(300);
    expect(canvasBox!.height).toBeGreaterThan(500);

    // On mobile (< 640px), text spans with `hidden sm:inline` are hidden, so locate icon buttons directly
    const siteButton = dashboard.header.locator('button:has(svg.lucide-target)').first();
    const filterButton = dashboard.header.locator('button:has(svg.lucide-filter)').first();
    const compareButton = dashboard.header.locator('button:has(svg.lucide-git-compare)').first();
    const aiButton = dashboard.aiConsultantNavButton;

    for (const btn of [
      siteButton,
      filterButton,
      compareButton,
      aiButton,
      dashboard.viLangButton,
      dashboard.enLangButton,
      dashboard.themeToggleButton,
    ]) {
      await expect(btn).toBeVisible();
      await expect(btn).toBeEnabled();
    }

    // Verify all Navbar action buttons can be clicked cleanly on mobile
    await siteButton.click();
    await expect(siteAi.siteActiveBanner).toBeVisible();
    await siteAi.siteActiveBanner.getByRole('button', { name: /Đóng|Close/i }).click();
    await expect(siteAi.siteActiveBanner).toBeHidden();

    await filterButton.click();
    await expect(filterCompare.filterPanel).toBeVisible();
    await filterButton.click();
    await expect(filterCompare.filterPanel).toBeHidden();

    await compareButton.click();
    await expect(filterCompare.comparePanel).toBeVisible();
    await filterCompare.closeCompare();
    await expect(filterCompare.comparePanel).toBeHidden();

    await aiButton.click();
    await expect(siteAi.aiDialog).toBeVisible();
    await siteAi.closeAiDialog();
    await expect(siteAi.aiDialog).toBeHidden();

    await dashboard.switchLanguage('en');
    await expect(dashboard.heading).toContainText('VN E-Commerce GIS');

    const html = page.locator('html');
    const initiallyDark = await html.evaluate((el) => el.classList.contains('dark'));
    await dashboard.toggleTheme();
    if (initiallyDark) {
      await expect(html).not.toHaveClass(/\bdark\b/);
    } else {
      await expect(html).toHaveClass(/\bdark\b/);
    }
  });

  test('keeps navbar controls on a single line without vertical overflow across desktop viewports', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);
    await expect(dashboard.header).toBeVisible();

    const viewports = [
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
    ];

    for (const lang of ['vi', 'en'] as const) {
      await dashboard.switchLanguage(lang);

      for (const viewport of viewports) {
        await page.setViewportSize(viewport);

        const headerBox = await dashboard.header.boundingBox();
        expect(headerBox).not.toBeNull();
        expect(headerBox!.height).toBeLessThanOrEqual(65);

        const headingBox = await dashboard.heading.boundingBox();
        expect(headingBox).not.toBeNull();
        expect(headingBox!.y).toBeGreaterThanOrEqual(headerBox!.y - 1);
        expect(headingBox!.y + headingBox!.height).toBeLessThanOrEqual(
          headerBox!.y + headerBox!.height + 1
        );
        expect(headingBox!.height).toBeLessThanOrEqual(42);

        const buttons = dashboard.header.locator('button:visible');
        const count = await buttons.count();
        expect(count).toBeGreaterThanOrEqual(6);

        for (let i = 0; i < count; i += 1) {
          const box = await buttons.nth(i).boundingBox();
          expect(box).not.toBeNull();
          expect(box!.y).toBeGreaterThanOrEqual(headerBox!.y - 1);
          expect(box!.y + box!.height).toBeLessThanOrEqual(
            headerBox!.y + headerBox!.height + 1
          );
          expect(box!.height).toBeLessThanOrEqual(42);
        }
      }
    }
  });

  test('localizes 3-tier administrative names and unit badges across SearchBar, AdminBreadcrumb, and DetailDrawer in EN mode', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);

    await dashboard.switchLanguage('en');

    // Quick-access dropdown & search results display English names and "Province / City" badge
    await dashboard.searchInput.click();
    await expect(dashboard.searchListbox).toContainText('Hanoi City');
    await expect(dashboard.searchListbox).toContainText('Ho Chi Minh City');
    await expect(dashboard.searchListbox).toContainText('Province / City');
    await expect(dashboard.searchListbox).not.toContainText('Thành phố Hà Nội');

    // Select newly promoted 2026 city (Quang Ninh - 22)
    await dashboard.searchAndSelect('Quang Ninh', /Quang Ninh City/);
    await expect(dashboard.detailDrawer).toContainText('Quang Ninh City');
    await expect(dashboard.detailDrawer).toContainText('Province / City');
    await expect(dashboard.detailDrawer).not.toContainText('Tỉnh Quảng Ninh');
    await expect(dashboard.breadcrumbNav).toContainText('Vietnam');
    await expect(dashboard.breadcrumbNav).toContainText('Quang Ninh City');

    // Select Ward (00004 - Ba Dinh Ward)
    await dashboard.searchAndSelect('Ba Dinh Ward', /Ba Dinh Ward/);
    await expect(dashboard.detailDrawer).toContainText('Ba Dinh Ward');
    await expect(dashboard.detailDrawer).toContainText('Hanoi City');
    await expect(dashboard.detailDrawer.getByText('Ward', { exact: true })).toBeVisible();
    await expect(dashboard.detailDrawer).not.toContainText('Phường Ba Đình');

    // Select Special Zone (20333 - Hoang Sa Special Zone)
    await dashboard.searchAndSelect('Hoang Sa Special Zone', /Hoang Sa Special Zone/);
    await expect(dashboard.detailDrawer).toContainText('Hoang Sa Special Zone');
    await expect(dashboard.detailDrawer).toContainText('Da Nang City');
    await expect(dashboard.detailDrawer.getByText('Special Zone', { exact: true })).toBeVisible();
    await expect(dashboard.detailDrawer).not.toContainText('Đặc khu');

    // Switch back to Vietnamese and verify restoration
    await dashboard.switchLanguage('vi');
    await expect(dashboard.detailDrawer).toContainText('Đặc khu Hoàng Sa');
    await expect(dashboard.detailDrawer).toContainText('Thành phố Đà Nẵng');
    await expect(dashboard.breadcrumbNav).toContainText('Việt Nam');
  });
});
