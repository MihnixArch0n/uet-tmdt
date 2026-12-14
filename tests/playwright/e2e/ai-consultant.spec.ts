import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { SiteAiPage } from '../pages/SiteAiPage';

test.describe('AI Strategic Consultant End-to-End Flow (E2E)', () => {
  test('streams report for province 01, handles follow-up Q&A, attaches site analysis, and recovers via MockControlsPanel fallbacks', async ({
    page,
    gotoApp,
  }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);

    const dashboard = new DashboardPage(page);
    const siteAi = new SiteAiPage(page);

    // 1. Open /?aiDebug=1 so MockControlsPanel is visible inside AiConsultantDialog
    await gotoApp('/?aiDebug=1');

    // 2. Select 01 via SearchBar and open AI Consultant from DetailDrawer
    await dashboard.searchAndSelect('Ha Noi', /Thành phố Hà Nội/);
    await expect(dashboard.detailDrawer).toBeVisible();

    await dashboard.detailDrawerAskAiButton.click();
    await expect(siteAi.aiDialog).toBeVisible();
    await expect(siteAi.mockControlsPanel).toBeVisible({ timeout: 10_000 });
    await expect(siteAi.aiDialog).toContainText('Thành phố Hà Nội');
    await expect(siteAi.aiDialog).toContainText(/87\.5\/100/);
    await expect(siteAi.aiDialog).toContainText('#2/34');

    // 3. Switch scenario to sme_retail, generate report (success), wait for stream completion, test Copy
    await siteAi.selectScenario('sme_retail');
    await siteAi.generateReport();

    // FollowUpPanel appears once primary report streaming finishes
    await expect(siteAi.followUpInput).toBeVisible({ timeout: 20_000 });
    await expect(siteAi.copyReportButton).toBeVisible();

    // Verify Markdown report rendered inside ConsultationOutput
    await expect(
      siteAi.aiDialog.locator('h2, h3, ul, p').filter({ hasText: /Hà Nội|SME|Gen Z/i }).first()
    ).toBeVisible();

    await siteAi.copyReportButton.click();
    await expect(siteAi.copyReportButton).toHaveText(/Đã sao chép|Copied/);

    // 4. Submit custom follow-up question and click suggested follow-up -> turns decrement 10 -> 9 -> 8
    await expect(siteAi.aiDialog.getByText(/10\/10/)).toBeVisible();

    const customQuestion = 'Phân khúc giá nào phù hợp nhất cho cửa hàng tại Hà Nội?';
    await siteAi.submitFollowUp(customQuestion);
    await expect(siteAi.aiDialog.getByText(customQuestion)).toBeVisible();
    await expect(siteAi.aiDialog.getByText(/9\/10/)).toBeVisible({ timeout: 20_000 });

    // Click first suggested follow-up button inside FollowUpPanel
    const suggestedBtn = siteAi.aiDialog
      .getByRole('region', {
        name: /Hỏi đáp nối tiếp theo ngữ cảnh|Contextual Follow-Up Q&A/i,
      })
      .locator('button[type="button"]')
      .first();
    await suggestedBtn.click();
    await expect(siteAi.aiDialog.getByText(/8\/10/)).toBeVisible({ timeout: 20_000 });

    // 5. Test Site Selection -> AI handoff
    await siteAi.closeAiDialog();
    await expect(siteAi.aiDialog).toBeHidden();

    // Close DetailDrawer so canvas center is unobstructed before clicking map
    await dashboard.closeDetailDrawer();
    await expect(dashboard.detailDrawer).toBeHidden();

    await siteAi.toggleSiteSelectionMode();
    await expect(siteAi.siteActiveBanner).toBeVisible();
    await siteAi.waitForMapPaint();
    await siteAi.clickMapAtRatio(0.5, 0.5);

    await expect(siteAi.sitePanel).toBeVisible({ timeout: 15_000 });
    await siteAi.openAiFromSitePanel();

    await expect(siteAi.aiDialog).toBeVisible();
    await expect(siteAi.siteAttachmentToggle).toBeVisible();
    await expect(
      siteAi.aiDialog.getByText(/Đánh Giá Vị Trí Vòng Đồng Tâm|3-Concentric-Ring Site Evaluation/)
    ).toBeVisible();

    // Toggle site attachment off and back on
    await siteAi.siteAttachmentToggle.click();
    await expect(siteAi.siteAttachmentToggle).toHaveAttribute('aria-pressed', 'false');
    await siteAi.siteAttachmentToggle.click();
    await expect(siteAi.siteAttachmentToggle).toHaveAttribute('aria-pressed', 'true');

    // 6. Test fallback error recovery via MockControlsPanel (503 service_error & 429 rate_limited)
    await expect(siteAi.mockControlsPanel).toBeVisible();
    await siteAi.selectMockOutcome('service_error');
    await siteAi.generateReport();

    await expect(
      siteAi.aiDialog.getByText(
        /Dịch vụ AI tạm thời gián đoạn|AI service temporarily unavailable/
      )
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      siteAi.aiDialog.getByText(
        /Hỏi đáp nối tiếp tạm khóa ở chế độ dự phòng|Follow-up Q&A is disabled in fallback mode/
      )
    ).toBeVisible();
    await expect(siteAi.retryLiveAiButton).toBeVisible();

    // Switch to 429 rate_limited and regenerate
    await siteAi.selectMockOutcome('rate_limited');
    await siteAi.generateReport();
    await expect(
      siteAi.aiDialog.getByText(
        /Đã đạt giới hạn 5 yêu cầu\/phút|Rate limit of 5 requests\/minute reached/
      )
    ).toBeVisible({ timeout: 15_000 });

    // Press Escape to close dialog cleanly
    await page.keyboard.press('Escape');
    await expect(siteAi.aiDialog).toBeHidden();
  });
});
