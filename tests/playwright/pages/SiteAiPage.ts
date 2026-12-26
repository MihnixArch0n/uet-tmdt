import type { Locator, Page } from '@playwright/test';
import type { BusinessScenario, MockOutcome } from '@/types/ai-consultant';
import type { SitePresetId } from '@/types/site-selection';

export class SiteAiPage {
  readonly page: Page;
  readonly header: Locator;
  readonly mapCanvas: Locator;

  readonly siteToggleButton: Locator;
  readonly sitePanel: Locator;
  readonly siteScoreBadge: Locator;
  readonly siteClearButton: Locator;
  readonly siteWeightSliders: Locator;
  readonly siteAnalyzeWithAiButton: Locator;

  readonly aiDialog: Locator;
  readonly aiCloseButton: Locator;
  readonly mockControlsPanel: Locator;
  readonly generateReportButton: Locator;
  readonly stopGenerationButton: Locator;
  readonly retryLiveAiButton: Locator;
  readonly copyReportButton: Locator;
  readonly followUpInput: Locator;
  readonly followUpSendButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.header = page.locator('header');
    this.mapCanvas = page.locator('main canvas').first();

    this.siteToggleButton = this.header.getByRole('button', {
      name: /Phân tích 3 vòng đồng tâm|Đánh giá vị trí|3-Concentric-Ring Analysis|Site Scoring/i,
    });
    this.sitePanel = page.getByTestId('right-workspace-dock').filter({
      hasText: /0–3 km/,
    });
    this.siteScoreBadge = this.sitePanel.locator('span', { hasText: /\/100$/ }).first();
    this.siteClearButton = this.sitePanel.getByRole('button', {
      name: /Xóa|Clear/i,
    });
    this.siteWeightSliders = this.sitePanel.locator('input[type="range"]');
    this.siteAnalyzeWithAiButton = this.sitePanel.getByRole('button', {
      name: /Phân tích sâu bằng AI|Deep Analysis with AI|AI/i,
    });

    this.aiDialog = page.getByRole('dialog');
    this.aiCloseButton = this.aiDialog
      .getByRole('button', { name: /Đóng|Close/i })
      .first();
    this.mockControlsPanel = this.aiDialog.getByTestId('mock-controls-panel');
    this.generateReportButton = this.aiDialog.getByRole('button', {
      name: /Tạo báo cáo|Tạo lại báo cáo|Generate|Regenerate/i,
    });
    this.stopGenerationButton = this.aiDialog.getByRole('button', {
      name: /Dừng|Stop/i,
    });
    this.retryLiveAiButton = this.aiDialog.getByRole('button', {
      name: /Thử lại|Retry/i,
    });
    this.copyReportButton = this.aiDialog.getByRole('button', {
      name: /Sao chép|Đã sao chép|Copy|Copied/i,
    });
    this.followUpInput = this.aiDialog.getByRole('textbox');
    this.followUpSendButton = this.aiDialog.getByRole('button', {
      name: /Gửi|Send/i,
    });
  }

  async toggleSiteSelectionMode(): Promise<void> {
    await this.siteToggleButton.click();
  }

  async waitForMapPaint(): Promise<void> {
    await this.page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
  }

  async clickMapAtRatio(xRatio: number, yRatio: number): Promise<void> {
    const box = await this.mapCanvas.boundingBox();
    if (!box) throw new Error('Map canvas bounding box is unavailable');
    await this.page.mouse.click(box.x + box.width * xRatio, box.y + box.height * yRatio);
  }

  presetButton(presetId: Exclude<SitePresetId, 'custom'>): Locator {
    const labelMap: Record<Exclude<SitePresetId, 'custom'>, RegExp> = {
      default: /Cân bằng|Balanced/i,
      o2o_showroom: /Showroom O2O|O2O Showroom/i,
      last_mile_logistics: /^Logistics$/i,
    };
    return this.sitePanel.getByRole('button', { name: labelMap[presetId] });
  }

  async selectPreset(presetId: Exclude<SitePresetId, 'custom'>): Promise<void> {
    await this.presetButton(presetId).click();
  }

  async openAiFromNavbar(): Promise<void> {
    await this.header
      .getByRole('button', { name: /Tư vấn AI|Cố vấn AI|AI Consultant/i })
      .click();
  }

  async openMockControlsShortcut(): Promise<void> {
    await this.page.keyboard.press('Control+Shift+M');
  }

  async selectMockOutcome(outcome: MockOutcome): Promise<void> {
    const labelMap: Record<MockOutcome, RegExp> = {
      success: /Thành công|Success/i,
      model_failover: /Failover/i,
      service_error: /503/,
      rate_limited: /429/,
      unconfigured: /Key/i,
      timeout: /Timeout/i,
    };
    await this.mockControlsPanel.getByRole('button', { name: labelMap[outcome] }).click();
  }

  scenarioButton(scenario: BusinessScenario): Locator {
    const labelMap: Record<BusinessScenario, RegExp> = {
      o2o_showroom: /Showroom O2O/i,
      sme_retail: /Bán lẻ SME|SME Retail/i,
      last_mile_logistics: /Logistics chặng cuối|Last-Mile Logistics/i,
    };
    return this.aiDialog.getByRole('button', { name: labelMap[scenario] });
  }

  async selectScenario(scenario: BusinessScenario): Promise<void> {
    await this.scenarioButton(scenario).click();
  }

  async generateReport(): Promise<void> {
    await this.generateReportButton.click();
  }

  async submitFollowUp(question: string): Promise<void> {
    await this.followUpInput.fill(question);
    await this.followUpSendButton.click();
  }

  async closeAiDialog(): Promise<void> {
    await this.aiCloseButton.click();
  }
}
