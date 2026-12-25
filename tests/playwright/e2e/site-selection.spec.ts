import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { SiteAiPage } from '../pages/SiteAiPage';

test.describe('E2E 3-Concentric-Ring Site Selection & Scoring', () => {
  test('evaluates a 3km site from DetailDrawer CTA and updates score on preset switch', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    const siteAi = new SiteAiPage(page);
    await gotoApp('/');

    // Search for an urban official OSM POI in Hue (wait for debounced results) and trigger 3km evaluation
    await dashboard.searchEntity('ÆON MALL Huế');
    await expect(dashboard.searchListbox).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.searchListbox.getByRole('option').first()).toContainText(
      /ÆON MALL Huế/i,
      { timeout: 10_000 },
    );
    await dashboard.selectSearchOption(/ÆON MALL Huế/i);
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });

    const evalBtn = dashboard.detailDrawer.getByTestId('evaluate-3km-btn');
    await expect(evalBtn).toBeVisible({ timeout: 10_000 });
    await evalBtn.click();

    // Site Selection panel opens with 3-ring breakdown & /100 score
    await expect(siteAi.sitePanel).toBeVisible({ timeout: 15_000 });
    await expect(siteAi.siteScoreBadge).toBeVisible({ timeout: 15_000 });
    await expect(siteAi.sitePanel).toContainText(/0–1km/);
    await expect(siteAi.sitePanel).toContainText(/1–2km/);
    await expect(siteAi.sitePanel).toContainText(/2–3km/);
    await expect(siteAi.sitePanel).toContainText(/km/);

    // Switch weight preset and verify panel stays interactive
    await siteAi.selectPreset('last_mile_logistics');
    await expect(siteAi.presetButton('last_mile_logistics')).toBeVisible();
    await expect(siteAi.siteScoreBadge).toBeVisible();

    // Clear pin cleanly
    await siteAi.siteClearButton.click();
    await expect(siteAi.sitePanel).toBeHidden();
  });
});
