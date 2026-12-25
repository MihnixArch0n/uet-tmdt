import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';

test.describe('Shell, i18n, theme, and WeMap fallback notice', () => {
  test('renders Navbar province badge, VI/EN toggle, Light/Dark toggle, and dismissible fallback notice', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    // Header brand & province overview trigger
    await expect(dashboard.heading).toBeVisible();
    await expect(dashboard.provinceOverviewButton).toBeVisible();
    await expect(dashboard.header).toContainText(/Quảng Ninh/i);

    // Fallback notice pill visible when NEXT_PUBLIC_WEMAP_ACCESS_TOKEN is absent
    await expect(dashboard.fallbackNotice).toBeVisible({ timeout: 10_000 });
    const dismissBtn = dashboard.fallbackNotice.getByRole('button');
    await dismissBtn.click();
    await expect(dashboard.fallbackNotice).toBeHidden();

    // Switch VI -> EN -> VI
    await dashboard.switchLanguage('en');
    await expect(dashboard.header).toContainText(/Quang Ninh|AI Consultant/i);
    await dashboard.switchLanguage('vi');
    await expect(dashboard.header).toContainText(/Quảng Ninh|Cố vấn AI/i);

    // Toggle Light -> Dark -> Light
    const html = page.locator('html');
    const initiallyDark = await html.evaluate((el) => el.classList.contains('dark'));
    await dashboard.toggleTheme();
    await expect(html).toHaveClass(initiallyDark ? /^(?!.*\bdark\b).*$/ : /\bdark\b/);
    await dashboard.toggleTheme();
    if (initiallyDark) {
      await expect(html).toHaveClass(/\bdark\b/);
    } else {
      await expect(html).not.toHaveClass(/\bdark\b/);
    }
  });
});
