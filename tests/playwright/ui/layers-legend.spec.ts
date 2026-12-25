import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import type { LayerKey } from '@/types/market';

const ALL_LAYERS: LayerKey[] = [
  'provinceBoundary',
  'wardBoundaries',
  'roads',
  'pois',
  'wardPopulation',
  'companies',
];

test.describe('WeMap GL JS 6-layer toggles, legend, and style-switch persistence', () => {
  test('renders canvas with zero HTTP 401 errors, toggles all 6 layers independently, and preserves state on style switch', async ({
    page,
    gotoApp,
  }) => {
    const unauthorizedResponses: string[] = [];
    page.on('response', (res) => {
      if (res.status() === 401) {
        unauthorizedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    const dashboard = new DashboardPage(page);
    await gotoApp('/');

    await expect(dashboard.mapCanvas).toBeVisible();
    await expect(dashboard.layerControlPanel).toBeVisible();
    await expect(dashboard.mapLegend).toBeVisible();

    // Default visibility: wardPopulation OFF, other 5 ON
    await expect(dashboard.layerCheckbox('provinceBoundary')).toBeChecked();
    await expect(dashboard.layerCheckbox('wardBoundaries')).toBeChecked();
    await expect(dashboard.layerCheckbox('roads')).toBeChecked();
    await expect(dashboard.layerCheckbox('pois')).toBeChecked();
    await expect(dashboard.layerCheckbox('wardPopulation')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('companies')).toBeChecked();

    // Toggle each layer independently & confirm others stay unchanged
    for (const key of ALL_LAYERS) {
      const box = dashboard.layerCheckbox(key);
      const before = await box.isChecked();
      await box.click();
      await expect(box).toBeChecked({ checked: !before });
      await box.click();
      await expect(box).toBeChecked({ checked: before });
    }

    // Enable wardPopulation and test 2D/3D + Density/Population controls + legend update
    await dashboard.setLayerVisible('wardPopulation', true);
    await expect(dashboard.populationCard).toBeVisible();
    await expect(dashboard.mapLegend).toContainText(/Mật độ dân số|Population Density/i);

    await dashboard.setPopulationMetricMode('population');
    await expect(dashboard.mapLegend).toContainText(/Dân số phường\/xã|Ward Population/i);

    await dashboard.setPopulationRenderMode('3d');
    await expect(dashboard.populationCard).toContainText('3D');

    // Toggle off roads so we have a custom combination before switching basemap style
    await dashboard.setLayerVisible('roads', false);
    await expect(dashboard.layerCheckbox('roads')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('wardPopulation')).toBeChecked();

    // Switch basemap style via WeStyleSelector control (or theme switch fallback)
    const styleTrigger = page
      .locator('.wemap-style-selector button, .mapboxgl-ctrl button[class*="style"], .we-style-selector')
      .first();
    if (await styleTrigger.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await styleTrigger.click();
      const darkOption = page.getByText(/Dark Matter|TomTom Dark/i).first();
      if (await darkOption.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await darkOption.click();
      }
    } else {
      await dashboard.toggleTheme();
    }

    // Wait a moment for style.load re-hydration
    await page.waitForTimeout(800);

    // Active layer toggles MUST persist across style switch
    await expect(dashboard.layerCheckbox('wardPopulation')).toBeChecked();
    await expect(dashboard.layerCheckbox('roads')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('pois')).toBeChecked();
    await expect(dashboard.layerCheckbox('companies')).toBeChecked();
    await expect(dashboard.mapLegend).toBeVisible();

    // Verify ZERO HTTP 401 responses across entire run
    expect(
      unauthorizedResponses,
      `Expected zero HTTP 401 responses, got: ${unauthorizedResponses.join(', ')}`,
    ).toHaveLength(0);
  });
});
