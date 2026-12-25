import type { Locator, Page } from '@playwright/test';
import type { LayerKey } from '@/types/market';

export class DashboardPage {
  readonly page: Page;
  readonly header: Locator;
  readonly heading: Locator;
  readonly mapCanvas: Locator;
  readonly provinceOverviewButton: Locator;
  readonly viLangButton: Locator;
  readonly enLangButton: Locator;
  readonly themeToggleButton: Locator;
  readonly aiConsultantNavButton: Locator;

  readonly fallbackNotice: Locator;
  readonly layerControlPanel: Locator;
  readonly populationCard: Locator;
  readonly mapLegend: Locator;

  readonly searchInput: Locator;
  readonly searchListbox: Locator;
  readonly searchClearButton: Locator;

  readonly filterToggleButton: Locator;
  readonly filterPanel: Locator;

  readonly detailDrawer: Locator;
  readonly detailDrawerCloseButton: Locator;
  readonly detailDrawerAskAiButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.header = page.locator('header');
    this.heading = this.header.locator('h1');
    this.mapCanvas = page.locator('main canvas').first();

    this.provinceOverviewButton = page.getByTestId('province-overview-btn');
    this.viLangButton = this.header.getByRole('button', { name: 'VI', exact: true });
    this.enLangButton = this.header.getByRole('button', { name: 'EN', exact: true });
    this.themeToggleButton = this.header.getByRole('button', {
      name: /Chế độ sáng|Chế độ tối|Light Mode|Dark Mode/i,
    });
    this.aiConsultantNavButton = this.header.getByRole('button', {
      name: /Tư vấn AI|Cố vấn AI|AI Consultant/i,
    });

    this.fallbackNotice = page.getByTestId('wemap-fallback-notice');
    this.layerControlPanel = page.getByTestId('layer-control');
    this.populationCard = page.getByTestId('population-layer-controls');
    this.mapLegend = page.getByTestId('map-legend');

    this.searchInput = page.getByTestId('search-input');
    this.searchListbox = page.getByTestId('search-results');
    this.searchClearButton = this.header.getByRole('button', {
      name: /Xóa|Clear/i,
    });

    this.filterToggleButton = page.getByTestId('filter-panel-toggle');
    this.filterPanel = page.getByTestId('filter-panel');

    this.detailDrawer = page.getByTestId('detail-drawer');
    this.detailDrawerCloseButton = this.detailDrawer.getByRole('button', {
      name: /Đóng|Close/i,
    });
    this.detailDrawerAskAiButton = this.detailDrawer.getByRole('button', {
      name: /Hỏi Cố vấn AI|Ask AI Consultant|AI/i,
    });
  }

  async switchLanguage(language: 'vi' | 'en'): Promise<void> {
    const target = language === 'vi' ? this.viLangButton : this.enLangButton;
    await target.click();
  }

  async toggleTheme(): Promise<void> {
    await this.themeToggleButton.click();
  }

  layerCheckbox(layer: LayerKey): Locator {
    return pageOrPanel(this.layerControlPanel, layer);
  }

  async setLayerVisible(layer: LayerKey, visible: boolean): Promise<void> {
    const checkbox = this.layerCheckbox(layer);
    const checked = await checkbox.isChecked();
    if (checked !== visible) {
      await checkbox.click();
    }
  }

  async setPopulationRenderMode(mode: '2d' | '3d'): Promise<void> {
    const pattern = mode === '2d' ? /2D Phẳng|2D Flat/i : /3D Khối|3D Extrude/i;
    await this.populationCard.getByRole('button', { name: pattern }).click();
  }

  async setPopulationMetricMode(mode: 'density' | 'population'): Promise<void> {
    const pattern = mode === 'density' ? /Mật độ|Density/i : /Dân số|Population/i;
    await this.populationCard.getByRole('button', { name: pattern }).click();
  }

  async searchEntity(query: string): Promise<void> {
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
    await this.searchEntity(query);
    await this.selectSearchOption(optionPattern);
  }

  async closeDetailDrawer(): Promise<void> {
    await this.detailDrawerCloseButton.click();
  }

  detailDrawerCharts(): Locator {
    return this.detailDrawer.locator('.recharts-responsive-container');
  }
}

function pageOrPanel(panel: Locator, layer: LayerKey): Locator {
  return panel.getByTestId(`layer-toggle-${layer}`);
}
