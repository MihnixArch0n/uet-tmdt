import type { Locator, Page } from '@playwright/test';
import type { BusinessScenario, MockOutcome } from '@/types/ai-consultant';
import type { SitePresetId } from '@/types/site-selection';

export class SiteAiPage {
  readonly page: Page;
  readonly header: Locator;
  readonly mapCanvas: Locator;

  readonly siteToggleButton: Locator;
  readonly siteActiveBanner: Locator;
  readonly sitePanel: Locator;
  readonly siteScoreBadge: Locator;
  readonly siteExclusionBadge: Locator;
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
  readonly siteAttachmentToggle: Locator;
  readonly followUpInput: Locator;
  readonly followUpSendButton: Locator;
  readonly followUpRetryButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.header = page.locator('header');
    this.mapCanvas = page.locator('main canvas').first();

    this.siteToggleButton = this.header.getByRole('button', {
      name: /Chọn vị trí|Công Cụ Đánh Giá Vị Trí|Site Select|Site Selection & Buffer Tool/i,
    });
    this.siteActiveBanner = page
      .locator('main')
      .getByText(/Nhấp chuột vào một vị trí trên bản đồ|Click anywhere on the map/i)
      .locator('..');
    this.sitePanel = page
      .locator('header div.rounded-2xl')
      .filter({
        hasText: /Đánh Giá Vị Trí Vòng Đồng Tâm|3-Concentric-Ring Site Score/i,
      });
    this.siteScoreBadge = this.sitePanel.locator('span', { hasText: /\/100$/ }).first();
    this.siteExclusionBadge = this.sitePanel.getByText(
      /Bị loại \(< 5\.000 dân\)|Excluded \(< 5,000 pop\)/i
    );
    this.siteClearButton = this.sitePanel.getByRole('button', {
      name: /Xóa điểm chọn|Clear pin/i,
    });
    this.siteWeightSliders = this.sitePanel.locator('input[type="range"]');
    this.siteAnalyzeWithAiButton = this.sitePanel.getByRole('button', {
      name: /Phân tích với Cố Vấn AI|Analyze with AI Consultant/i,
    });

    this.aiDialog = page.getByRole('dialog');
    this.aiCloseButton = this.aiDialog
      .getByRole('button', { name: /Đóng|Close/i })
      .first();
    this.mockControlsPanel = this.aiDialog.getByTestId('mock-controls-panel');
    this.generateReportButton = this.aiDialog.getByRole('button', {
      name: /Tạo Báo Cáo Chiến Lược|Tạo lại báo cáo|Generate Strategic Report|Regenerate Report/i,
    });
    this.stopGenerationButton = this.aiDialog.getByRole('button', {
      name: /Dừng tạo|Stop/i,
    });
    this.retryLiveAiButton = this.aiDialog.getByRole('button', {
      name: /Thử lại AI trực tiếp|Retry live AI/i,
    });
    this.copyReportButton = this.aiDialog.getByRole('button', {
      name: /Sao chép báo cáo|Đã sao chép|Copy Report|Copied/i,
    });
    this.siteAttachmentToggle = this.aiDialog.getByRole('button', {
      name: /Đang đính kèm vào báo cáo AI|Đính kèm đánh giá vị trí|Attached to AI analysis|Attach site evaluation/i,
    });
    this.followUpInput = this.aiDialog.getByRole('textbox', {
      name: /Đặt câu hỏi tiếp theo|Ask a follow-up question/i,
    });
    this.followUpSendButton = this.aiDialog.getByRole('button', {
      name: /Gửi câu hỏi|Send/i,
    });
    this.followUpRetryButton = this.aiDialog.getByRole('button', {
      name: /Thử gửi lại|Retry question/i,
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
        })
    );
  }

  async clickMapAtRatio(xRatio: number, yRatio: number): Promise<void> {
    const box = await this.mapCanvas.boundingBox();
    if (!box) {
      throw new Error('Map canvas bounding box is unavailable');
    }
    await this.page.mouse.click(box.x + box.width * xRatio, box.y + box.height * yRatio);
  }

  presetButton(presetId: Exclude<SitePresetId, 'custom'>): Locator {
    const labelMap: Record<Exclude<SitePresetId, 'custom'>, RegExp> = {
      default: /Mặc định|Balanced/i,
      o2o_showroom: /Showroom O2O|O2O Showroom/i,
      last_mile_logistics: /Trạm Logistics|Last-Mile Hub/i,
    };
    return this.sitePanel
      .locator('div.grid.grid-cols-3')
      .getByRole('button', { name: labelMap[presetId] });
  }

  async selectPreset(presetId: Exclude<SitePresetId, 'custom'>): Promise<void> {
    await this.presetButton(presetId).click();
  }

  async setWeightSlider(index: 0 | 1 | 2 | 3, value: number): Promise<void> {
    const slider = this.siteWeightSliders.nth(index);
    await slider.fill(String(value));
  }

  async openAiFromNavbar(): Promise<void> {
    await this.header
      .getByRole('button', { name: /Cố Vấn AI|AI Consultant/i })
      .click();
  }

  async openAiFromSitePanel(): Promise<void> {
    await this.siteAnalyzeWithAiButton.click();
  }

  async openMockControlsShortcut(): Promise<void> {
    await this.page.keyboard.press('Control+Shift+M');
  }

  mockOutcomeButton(outcome: MockOutcome): Locator {
    const labelMap: Record<MockOutcome, RegExp> = {
      success: /Thành công \(Mock AI\)|Success \(Mock AI\)/i,
      model_failover: /Model Failover/i,
      service_error: /Lỗi 503|503 Service Error/i,
      rate_limited: /Quá tải 429|429 Rate Limit/i,
      unconfigured: /Thiếu Key|Unconfigured Key/i,
      timeout: /Timeout/i,
    };
    return this.mockControlsPanel.getByRole('button', { name: labelMap[outcome] });
  }

  async selectMockOutcome(outcome: MockOutcome): Promise<void> {
    await this.mockOutcomeButton(outcome).click();
  }

  scenarioButton(scenario: BusinessScenario): Locator {
    const labelMap: Record<BusinessScenario, RegExp> = {
      o2o_showroom: /Showroom O2O/i,
      sme_retail: /Chuỗi bán lẻ SME|SME Retail Chain/i,
      last_mile_logistics: /Vận hành Logistics chặng cuối|Last-Mile Logistics/i,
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
