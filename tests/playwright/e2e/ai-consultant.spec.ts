import fs from 'node:fs';
import path from 'node:path';
import { AI_DIALOG_COPY } from '@/lib/ai/copy';
import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { SiteAiPage } from '../pages/SiteAiPage';

const companiesCount = String(
  JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'public', 'data', 'companies.geojson'), 'utf8'),
  ).features.length,
);

const poisCountRaw = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'public', 'data', 'pois.geojson'), 'utf8'),
).features.length as number;
const poisCountPattern = new RegExp(
  `${poisCountRaw}|${poisCountRaw.toLocaleString('en-US')}|${poisCountRaw.toLocaleString('vi-VN')}`.replace(
    /\./g,
    '\\.',
  ),
);

test.describe('E2E AI Strategic Consultant (6-layer mock mode)', () => {
  test('opens AI Consultant dialog, verifies 6-layer summary, generates VI report & EN follow-up', async ({
    page,
    gotoApp,
  }) => {
    const dashboard = new DashboardPage(page);
    const siteAi = new SiteAiPage(page);
    await gotoApp('/');

    // Open Province Overview first so context loads cleanly
    await dashboard.provinceOverviewButton.click();
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });

    // Open AI Consultant dialog from Navbar
    await siteAi.openAiFromNavbar();
    await expect(siteAi.aiDialog).toBeVisible({ timeout: 10_000 });
    await expect(siteAi.aiDialog).toContainText(/Huế/i);
    await expect(siteAi.aiDialog).toContainText(companiesCount);
    await expect(siteAi.aiDialog).toContainText(poisCountPattern);

    // Generate Vietnamese report in mock mode
    await siteAi.generateReport();
    await expect(siteAi.aiDialog).toContainText(/Tóm tắt điều hành/i, { timeout: 20_000 });
    await expect(siteAi.aiDialog).toContainText(/Khuyến nghị hành động/i, { timeout: 20_000 });

    // Submit off-topic coding follow-up and verify Scope Guard blocks it
    await siteAi.submitFollowUp('viết code python đếm từ 1 đến 10');
    await expect(siteAi.aiDialog).toContainText(/Bảo vệ phạm vi/i, {
      timeout: 20_000,
    });
    await expect(siteAi.aiDialog).toContainText(
      /chỉ hỗ trợ phân tích nghiên cứu thị trường/i,
      { timeout: 20_000 },
    );
    for (const question of AI_DIALOG_COPY.vi.suggestedQuestions.o2o_showroom) {
      await expect(siteAi.aiDialog).toContainText(question);
    }
    const dialogTextAfterGuardrail = await siteAi.aiDialog.innerText();
    expect(dialogTextAfterGuardrail).not.toContain('range(1, 11)');
    expect(dialogTextAfterGuardrail).not.toContain('print(i)');

    // Submit valid follow-up right after and verify it succeeds normally
    const followUpResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/analyze') && res.request().method() === 'POST',
    );
    await siteAi.submitFollowUp('Đánh giá hạ tầng logistics?');
    const followUpResponse = await followUpResponsePromise;
    expect(followUpResponse.status()).toBe(200);
    expect(followUpResponse.headers()['x-atlasiq-guardrail']).toBeUndefined();
    expect(followUpResponse.headers()['x-atlasiq-model']).toBe('mock-ai');
    await expect(siteAi.aiDialog).toContainText(/Đánh giá hạ tầng logistics/i, {
      timeout: 20_000,
    });

    // Switch dialog language to EN via closing, toggling lang, reopening & generating
    await siteAi.closeAiDialog();
    await expect(siteAi.aiDialog).toBeHidden();

    await dashboard.switchLanguage('en');
    await siteAi.openAiFromNavbar();
    await expect(siteAi.aiDialog).toBeVisible({ timeout: 10_000 });
    await siteAi.generateReport();
    await expect(siteAi.aiDialog).toContainText(/Executive Summary/i, { timeout: 20_000 });
    await expect(siteAi.aiDialog).toContainText(/Actionable Recommendations/i, {
      timeout: 20_000,
    });

    await siteAi.closeAiDialog();
    await expect(siteAi.aiDialog).toBeHidden();
  });
});
