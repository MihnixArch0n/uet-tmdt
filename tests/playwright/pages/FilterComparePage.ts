import type { Locator, Page } from '@playwright/test';
import type { ProductCategoryKey } from '@/types/market';

export class FilterComparePage {
  readonly page: Page;
  readonly header: Locator;

  readonly filterToggleButton: Locator;
  readonly filterPanel: Locator;
  readonly filterResetButton: Locator;
  readonly minEbiInput: Locator;
  readonly maxEbiInput: Locator;
  readonly minIncomeInput: Locator;
  readonly maxIncomeInput: Locator;
  readonly matchedRegionButtons: Locator;

  readonly compareToggleButton: Locator;
  readonly comparePanel: Locator;
  readonly slotASelect: Locator;
  readonly slotBSelect: Locator;
  readonly swapButton: Locator;
  readonly exitCompareButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.header = page.locator('header');

    this.filterToggleButton = this.header.getByRole('button', {
      name: /^(Bộ lọc|Tiêu Chí Lọc Thị Trường|Filters|Market Filter Criteria)/i,
    });
    this.filterPanel = page
      .locator('div.w-80')
      .filter({ hasText: /Tiêu Chí Lọc Thị Trường|Market Filter Criteria/i });
    this.filterResetButton = this.filterPanel.getByRole('button', {
      name: /Đặt lại bộ lọc|Reset Filters/i,
    });
    this.minEbiInput = this.filterPanel.getByPlaceholder(/EBI tối thiểu|Min EBI Score/i);
    this.maxEbiInput = this.filterPanel.getByPlaceholder(/EBI tối đa|Max EBI Score/i);
    this.minIncomeInput = this.filterPanel.getByPlaceholder(
      /Thu nhập tối thiểu|Min Monthly Income/i
    );
    this.maxIncomeInput = this.filterPanel.getByPlaceholder(
      /Thu nhập tối đa|Max Monthly Income/i
    );
    this.matchedRegionButtons = this.filterPanel.locator('div.max-h-40 button');

    this.compareToggleButton = this.header.getByRole('button', {
      name: /So Sánh|Compare/i,
    });
    this.comparePanel = page
      .locator('aside')
      .filter({ hasText: /So Sánh Hai Khu Vực|Two-Region Comparison/i });
    this.slotASelect = this.comparePanel.locator('select').nth(0);
    this.slotBSelect = this.comparePanel.locator('select').nth(1);
    this.swapButton = this.comparePanel.getByRole('button', {
      name: /Đổi A ↔ B|Swap A ↔ B/i,
    });
    this.exitCompareButton = this.comparePanel.getByTitle(
      /Thoát so sánh|Exit Compare/i
    );
  }

  async openFilters(): Promise<void> {
    if (!(await this.filterPanel.isVisible())) {
      await this.filterToggleButton.click();
    }
  }

  async closeFilters(): Promise<void> {
    if (await this.filterPanel.isVisible()) {
      await this.filterToggleButton.click();
    }
  }

  async setEbiRange(min?: number, max?: number): Promise<void> {
    if (min !== undefined) {
      await this.minEbiInput.fill(String(min));
    }
    if (max !== undefined) {
      await this.maxEbiInput.fill(String(max));
    }
  }

  async setIncomeRange(minMillions?: number, maxMillions?: number): Promise<void> {
    if (minMillions !== undefined) {
      await this.minIncomeInput.fill(String(minMillions));
    }
    if (maxMillions !== undefined) {
      await this.maxIncomeInput.fill(String(maxMillions));
    }
  }

  categoryButton(category: ProductCategoryKey): Locator {
    return this.filterPanel.getByRole('button', { name: category, exact: true });
  }

  async toggleCategory(category: ProductCategoryKey): Promise<void> {
    await this.categoryButton(category).click();
  }

  async resetFilters(): Promise<void> {
    await this.filterResetButton.click();
  }

  async selectMatchedRegion(pattern?: RegExp | string): Promise<void> {
    if (pattern) {
      await this.matchedRegionButtons.filter({ hasText: pattern }).first().click();
      return;
    }
    await this.matchedRegionButtons.first().click();
  }

  async openCompare(): Promise<void> {
    if (!(await this.comparePanel.isVisible())) {
      await this.compareToggleButton.click();
    }
  }

  async closeCompare(): Promise<void> {
    if (await this.comparePanel.isVisible()) {
      await this.exitCompareButton.click();
    }
  }

  async selectCompareSlot(slot: 0 | 1, regionCode: string): Promise<void> {
    const select = slot === 0 ? this.slotASelect : this.slotBSelect;
    await select.selectOption(regionCode);
  }

  async swapCompareSlots(): Promise<void> {
    await this.swapButton.click();
  }

  async clearCompareSlot(slot: 0 | 1): Promise<void> {
    const slotCard = this.comparePanel
      .locator('div.grid.grid-cols-2 > div')
      .nth(slot);
    await slotCard.getByTitle(/Xóa|Clear/i).click();
  }
}
