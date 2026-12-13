import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { SiteAiPage } from '../pages/SiteAiPage';

test.describe('3-Concentric-Ring Site Selection Scoring (E2E)', () => {
  test('evaluates urban Hanoi site, switches presets and sliders, then verifies <5,000 exclusion rule offshore', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    const siteAi = new SiteAiPage(page);
    await gotoApp('/');

    // 1. Search & select Thành phố Hà Nội (VN-HN) to fly camera to central Hanoi
    await dashboard.searchAndSelect('Ha Noi', /Thành phố Hà Nội/);
    await expect(dashboard.detailDrawer).toBeVisible();

    // Important UI detail: close DetailDrawer (left-4) so the canvas center is unobstructed
    await dashboard.closeDetailDrawer();
    await expect(dashboard.detailDrawer).toBeHidden();

    // 2. Activate Site Selection Mode and verify active banner appears
    await siteAi.toggleSiteSelectionMode();
    await expect(siteAi.siteActiveBanner).toBeVisible();

    // Flush two animation frames for MapLibre viewState render, then click center
    await siteAi.waitForMapPaint();
    await siteAi.clickMapAtRatio(0.5, 0.5);

    // 3. Wait for Site Selection Result Panel & verify urban scoring (> 0/100)
    await expect(siteAi.sitePanel).toBeVisible({ timeout: 15_000 });
    await expect(siteAi.siteScoreBadge).toBeVisible();

    const initialScoreText = (await siteAi.siteScoreBadge.textContent())?.trim() ?? '';
    const initialScore = parseInt(initialScoreText.split('/')[0], 10);
    expect(initialScore).toBeGreaterThan(0);
    expect(initialScore).toBeLessThanOrEqual(100);

    // Verify 3-concentric-ring breakdown rows
    await expect(siteAi.sitePanel.getByText(/0–1 km/)).toBeVisible();
    await expect(siteAi.sitePanel.getByText(/1–2 km/)).toBeVisible();
    await expect(siteAi.sitePanel.getByText(/2–3 km/)).toBeVisible();

    // Verify normalized factor bars
    await expect(
      siteAi.sitePanel.getByText(/Sức cầu dân số \(D\)|Population Demand \(D\)/)
    ).toBeVisible();
    await expect(
      siteAi.sitePanel.getByText(/Sẵn sàng TMĐT \(E\)|E-Commerce EBI \(E\)/)
    ).toBeVisible();
    await expect(
      siteAi.sitePanel.getByText(/Tiếp cận Logistics \(L\)|Logistics Access \(L\)/)
    ).toBeVisible();
    await expect(
      siteAi.sitePanel.getByText(/Áp lực cạnh tranh \(C\)|Competition Penalty \(C\)/)
    ).toBeVisible();

    // Verify recommendations / quantitative findings render
    const findingsHeading = siteAi.sitePanel.getByText(
      /Nhận định định lượng|Quantitative Findings/
    );
    await expect(findingsHeading).toBeVisible();
    await expect(findingsHeading.locator('..').locator('span').nth(1)).toBeVisible();

    // 4. Switch presets (o2o_showroom, last_mile_logistics), adjust weight slider, and reset
    await siteAi.selectPreset('o2o_showroom');
    await expect(siteAi.siteWeightSliders.nth(1)).toHaveValue('0.4');
    await expect(siteAi.siteWeightSliders.nth(3)).toHaveValue('0.25');

    await siteAi.selectPreset('last_mile_logistics');
    await expect(siteAi.siteWeightSliders.nth(2)).toHaveValue('0.4');
    await expect(siteAi.siteWeightSliders.nth(3)).toHaveValue('0.05');

    const logisticsScoreText = (await siteAi.siteScoreBadge.textContent())?.trim() ?? '';
    const logisticsScore = parseInt(logisticsScoreText.split('/')[0], 10);
    expect(logisticsScore).toBeGreaterThan(0);

    // Adjust first weight slider (population) to 0.90 and verify score recomputes
    await siteAi.setWeightSlider(0, 0.9);
    await expect(siteAi.siteWeightSliders.nth(0)).toHaveValue('0.9');

    // Click Reset weights button inside presets header row
    const resetWeightsBtn = siteAi.sitePanel
      .getByText(/Kịch bản trọng số|Scoring Scenario Presets/)
      .locator('..')
      .getByRole('button', { name: /Mặc định|Reset/i });
    await resetWeightsBtn.click();

    await expect(siteAi.siteWeightSliders.nth(0)).toHaveValue('0.35');
    await expect(siteAi.siteWeightSliders.nth(1)).toHaveValue('0.35');
    await expect(siteAi.siteWeightSliders.nth(2)).toHaveValue('0.3');
    await expect(siteAi.siteWeightSliders.nth(3)).toHaveValue('0.2');
    await expect(siteAi.siteScoreBadge).toHaveText(initialScoreText);

    // 5. Verify < 5,000 exclusion rule offshore / outside Vietnam boundaries
    await siteAi.siteClearButton.click();
    await expect(siteAi.sitePanel).toBeHidden();

    // Reset drill-down to national overview (center [106, 16], zoom 5.5)
    await dashboard.breadcrumbResetButton.click();
    await siteAi.waitForMapPaint();

    // Click far bottom-right offshore East Sea area on canvas (0.85, 0.75)
    await siteAi.clickMapAtRatio(0.85, 0.75);
    await expect(siteAi.sitePanel).toBeVisible({ timeout: 15_000 });
    await expect(siteAi.siteExclusionBadge).toBeVisible();
    await expect(siteAi.siteScoreBadge).toHaveText('0/100');
    await expect(
      siteAi.sitePanel.getByText(
        /dưới ngưỡng tối thiểu 5\.000 người|below the 5,000 minimum threshold/i
      )
    ).toBeVisible();

    // 6. Clear site pin and close Site Selection Mode
    await siteAi.siteClearButton.click();
    await expect(siteAi.sitePanel).toBeHidden();

    await siteAi.toggleSiteSelectionMode();
    await expect(siteAi.siteActiveBanner).toBeHidden();
  });
});
