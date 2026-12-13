import type { Locator, Page } from '@playwright/test';
import type { EcommerceMetricKey, LayerVisibilityState } from '@/types/market';

export class DashboardPage {
  readonly page: Page;
  readonly header: Locator;
  readonly heading: Locator;
  readonly mapCanvas: Locator;
  readonly viLangButton: Locator;
  readonly enLangButton: Locator;
  readonly themeToggleButton: Locator;
  readonly aiConsultantNavButton: Locator;

  readonly breadcrumbNav: Locator;
  readonly breadcrumbRootButton: Locator;
  readonly adminLevelToggleButton: Locator;
  readonly breadcrumbResetButton: Locator;

  readonly layerControlPanel: Locator;
  readonly populationCard: Locator;
  readonly mapLegend: Locator;

  readonly searchInput: Locator;
  readonly searchListbox: Locator;
  readonly searchClearButton: Locator;

  readonly detailDrawer: Locator;
  readonly detailDrawerCloseButton: Locator;
  readonly detailDrawerAskAiButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.header = page.locator('header');
    this.heading = this.header.locator('h1');
    this.mapCanvas = page.locator('main canvas').first();

    this.viLangButton = this.header.getByRole('button', { name: 'VI', exact: true });
    this.enLangButton = this.header.getByRole('button', { name: 'EN', exact: true });
    this.themeToggleButton = this.header.getByRole('button', {
      name: /Chuyển chế độ giao diện|Toggle theme mode/i,
    });
    this.aiConsultantNavButton = this.header.getByRole('button', {
      name: /Cố Vấn AI|AI Consultant/i,
    });

    this.breadcrumbNav = page.getByRole('navigation', {
      name: /Điều hướng cấp hành chính|Administrative level breadcrumb/i,
    });
    this.breadcrumbRootButton = this.breadcrumbNav.getByRole('button', {
      name: /Việt Nam|Vietnam/i,
    });
    this.adminLevelToggleButton = this.breadcrumbNav.getByRole('button', {
      name: /Toàn quốc|34 Tỉnh\/Thành|Country|34 Provinces/i,
    });
    this.breadcrumbResetButton = this.breadcrumbNav.getByRole('button', {
      name: /Về toàn quốc|Reset to 34 provinces/i,
    });

    this.layerControlPanel = page
      .locator('div.w-64')
      .filter({ hasText: /Lớp Dữ Liệu Bản Đồ|Map Data Layers/i });
    this.populationCard = page
      .locator('div.w-60')
      .filter({ hasText: /Trực Quan Dân Số \(Lớp 2\)|Population View \(Layer 2\)/i });
    this.mapLegend = page.locator('main .absolute.bottom-6.left-4 > div');

    this.searchInput = this.header.getByRole('combobox');
    this.searchListbox = page.locator('#region-search-listbox');
    this.searchClearButton = this.header.getByRole('button', {
      name: /Xóa tìm kiếm|Clear search/i,
    });

    this.detailDrawer = page.locator('aside').filter({
      has: page.getByRole('button', {
        name: /Hỏi AI Cố Vấn về khu vực này|Ask AI Consultant about this region/i,
      }),
    });
    this.detailDrawerCloseButton = this.detailDrawer.getByTitle(
      /Đóng chi tiết|Close details/i
    );
    this.detailDrawerAskAiButton = this.detailDrawer.getByRole('button', {
      name: /Hỏi AI Cố Vấn về khu vực này|Ask AI Consultant about this region/i,
    });
  }

  async switchLanguage(language: 'vi' | 'en'): Promise<void> {
    const target = language === 'vi' ? this.viLangButton : this.enLangButton;
    await target.click();
  }

  async toggleTheme(): Promise<void> {
    await this.themeToggleButton.click();
  }

  layerCheckbox(layer: keyof LayerVisibilityState): Locator {
    const labelMap: Record<keyof LayerVisibilityState, RegExp> = {
      boundary: /Ranh giới hành chính|Administrative Boundaries/i,
      demographics: /Dân số & Nhân khẩu học|Demographics & Population/i,
      ecommerce: /Sức mua & Chỉ số EBI|Purchasing Power & EBI Score/i,
      pois: /Kho bãi & Điểm bán lẻ|Warehouses & Retail POIs/i,
    };
    return this.layerControlPanel
      .locator('label', { hasText: labelMap[layer] })
      .locator('input[type="checkbox"]');
  }

  async setLayerVisible(layer: keyof LayerVisibilityState, visible: boolean): Promise<void> {
    const checkbox = this.layerCheckbox(layer);
    const checked = await checkbox.isChecked();
    if (checked !== visible) {
      await checkbox.click();
    }
  }

  ecommerceMetricButton(metric: EcommerceMetricKey): Locator {
    const labelMap: Record<EcommerceMetricKey, RegExp> = {
      ebiScore: /Chỉ số TMĐT \(EBI\)|E-Commerce Index \(EBI\)/i,
      avgMonthlyIncome: /Thu nhập TB\/người\/tháng|Avg\. Monthly Income/i,
      totalRetailSales: /Tổng mức bán lẻ HH & DV|Total Retail Sales/i,
    };
    return this.layerControlPanel.getByRole('button', { name: labelMap[metric] });
  }

  async setPopulationRenderMode(mode: '2d' | '3d'): Promise<void> {
    const pattern = mode === '2d' ? /2D Phẳng|2D Flat/i : /3D Khối|3D Extrude/i;
    await this.populationCard.getByRole('button', { name: pattern }).click();
  }

  async setPopulationMetricMode(mode: 'density' | 'population'): Promise<void> {
    const pattern =
      mode === 'density' ? /Mật độ|Density/i : /Quy mô dân số|Population/i;
    await this.populationCard.getByRole('button', { name: pattern }).click();
  }

  async searchRegion(query: string): Promise<void> {
    await this.searchInput.click();
    await this.searchInput.fill(query);
  }

  async selectSearchOption(optionPattern?: RegExp | string): Promise<void> {
    const options = this.searchListbox.getByRole('option');
    if (optionPattern) {
      await options.filter({ hasText: optionPattern }).first().click();
      return;
    }
    await options.first().click();
  }

  async searchAndSelect(query: string, optionPattern?: RegExp | string): Promise<void> {
    await this.searchRegion(query);
    await this.selectSearchOption(optionPattern);
  }

  async closeDetailDrawer(): Promise<void> {
    await this.detailDrawerCloseButton.click();
  }

  detailDrawerCharts(): Locator {
    return this.detailDrawer.locator('.recharts-responsive-container');
  }
}
