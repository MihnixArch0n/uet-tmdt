import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';

test.describe('Map Layer Controls & MapLegend Synchronization', () => {
  test('defaults to boundary + pois, enforces single-active polygon layers, and allows turning all polygon layers off', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);

    // Default state: boundary + pois ON; demographics + ecommerce OFF
    await expect(dashboard.layerCheckbox('boundary')).toBeChecked();
    await expect(dashboard.layerCheckbox('pois')).toBeChecked();
    await expect(dashboard.layerCheckbox('demographics')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('ecommerce')).not.toBeChecked();
    await expect(dashboard.populationCard).toBeHidden();

    // MapLegend renders only POI legend on default boundary + pois state
    await expect(dashboard.mapLegend).toBeVisible();
    await expect(dashboard.mapLegend).toContainText('Kho / Bưu cục');
    await expect(dashboard.mapLegend).toContainText('TTTM / Siêu thị');
    await expect(dashboard.mapLegend).not.toContainText('Mật độ Dân cư (người/km²)');

    // Enabling demographics automatically disables boundary and reveals PopulationControlCard
    await dashboard.setLayerVisible('demographics', true);
    await expect(dashboard.layerCheckbox('demographics')).toBeChecked();
    await expect(dashboard.layerCheckbox('boundary')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('ecommerce')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('pois')).toBeChecked();
    await expect(dashboard.populationCard).toBeVisible();

    // Enabling ecommerce automatically disables demographics and hides PopulationControlCard
    await dashboard.setLayerVisible('ecommerce', true);
    await expect(dashboard.layerCheckbox('ecommerce')).toBeChecked();
    await expect(dashboard.layerCheckbox('demographics')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('boundary')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('pois')).toBeChecked();
    await expect(dashboard.populationCard).toBeHidden();

    // Clicking active ecommerce turns all 3 polygon layers off while preserving pois
    await dashboard.setLayerVisible('ecommerce', false);
    await expect(dashboard.layerCheckbox('boundary')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('demographics')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('ecommerce')).not.toBeChecked();
    await expect(dashboard.layerCheckbox('pois')).toBeChecked();
  });

  test('switches 2D <-> 3D and Density <-> Population in PopulationControlCard synced with MapLegend and resets 3D on layer exit', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);

    await dashboard.setLayerVisible('demographics', true);
    await expect(dashboard.populationCard).toBeVisible({ timeout: 15_000 });
    const modeBadge = dashboard.populationCard.locator('span', { hasText: /^(2D|3D)$/ });
    await expect(modeBadge).toHaveText('2D');

    // Toggle 2D -> 3D -> 2D
    await dashboard.setPopulationRenderMode('3d');
    await expect(modeBadge).toHaveText('3D');

    await dashboard.setPopulationRenderMode('2d');
    await expect(modeBadge).toHaveText('2D');

    // Verify default Density legend state (VI)
    await expect(dashboard.mapLegend).toContainText('Mật độ Dân cư (người/km²)');
    await expect(dashboard.mapLegend).toContainText('người/km²');
    for (const tick of ['0', '500', '2.5k', '10k+']) {
      await expect(dashboard.mapLegend).toContainText(tick);
    }

    // Switch to Population mode -> MapLegend updates synchronously
    await dashboard.setPopulationMetricMode('population');
    await expect(dashboard.mapLegend).toContainText('Quy mô Dân số');
    await expect(dashboard.mapLegend).toContainText('người');
    for (const tick of ['0', '1.5M', '6M', '14M+']) {
      await expect(dashboard.mapLegend).toContainText(tick);
    }

    // Switch to EN and verify Density vs Population legend updates cleanly
    await dashboard.switchLanguage('en');
    await expect(dashboard.mapLegend).toContainText('Total Population');
    await expect(dashboard.mapLegend).toContainText('ppl');

    await dashboard.setPopulationMetricMode('density');
    await expect(dashboard.mapLegend).toContainText('Population Density (people/km²)');
    await expect(dashboard.mapLegend).toContainText('people/km²');
    for (const tick of ['0', '500', '2.5k', '10k+']) {
      await expect(dashboard.mapLegend).toContainText(tick);
    }

    // Set 3D, switch away to boundary, then return to demographics -> render mode reset to 2D
    await dashboard.setPopulationRenderMode('3d');
    await expect(modeBadge).toHaveText('3D');
    await dashboard.setLayerVisible('boundary', true);
    await expect(dashboard.populationCard).toBeHidden();
    await dashboard.setLayerVisible('demographics', true);
    await expect(modeBadge).toHaveText('2D');
  });

  test('enables ecommerce layer and switches active metric synced with MapLegend', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);

    await expect(dashboard.layerCheckbox('ecommerce')).not.toBeChecked();
    await expect(dashboard.ecommerceMetricButton('ebiScore')).toBeHidden();

    // Enable ecommerce layer -> metric buttons appear & boundary turns off
    await dashboard.setLayerVisible('ecommerce', true);
    await expect(dashboard.layerCheckbox('ecommerce')).toBeChecked();
    await expect(dashboard.layerCheckbox('boundary')).not.toBeChecked();

    const ebiButton = dashboard.ecommerceMetricButton('ebiScore');
    const incomeButton = dashboard.ecommerceMetricButton('avgMonthlyIncome');
    const retailButton = dashboard.ecommerceMetricButton('totalRetailSales');

    await expect(ebiButton).toBeVisible();
    await expect(incomeButton).toBeVisible();
    await expect(retailButton).toBeVisible();

    // Default active metric: ebiScore
    await expect(dashboard.mapLegend).toContainText('Chỉ số TMĐT (EBI)');
    await expect(dashboard.mapLegend).toContainText('pts (0–100)');

    // Select avgMonthlyIncome
    await incomeButton.click();
    await expect(dashboard.mapLegend).toContainText('Thu nhập TB/người/tháng');
    await expect(dashboard.mapLegend).toContainText('M VND/mo');

    // Select totalRetailSales -> verify real formatted legend stops (B VND + T stops, not fallback Low/Med/High)
    await retailButton.click();
    await expect(dashboard.mapLegend).toContainText('Tổng mức bán lẻ HH & DV');
    await expect(dashboard.mapLegend).toContainText('B VND');
    await expect(dashboard.mapLegend).toContainText('1585.7T');
    await expect(dashboard.mapLegend).not.toContainText('Thấp');

    // Switch back to ebiScore
    await ebiButton.click();
    await expect(dashboard.mapLegend).toContainText('Chỉ số TMĐT (EBI)');
    await expect(dashboard.mapLegend).toContainText('pts (0–100)');
  });

  test('toggles pois checkbox to hide/show MapLegend when no thematic layer is active', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);

    await expect(dashboard.layerCheckbox('pois')).toBeChecked();
    await expect(dashboard.mapLegend).toBeVisible();
    await expect(dashboard.mapLegend).toContainText('Kho / Bưu cục');
    await expect(dashboard.mapLegend).toContainText('TTTM / Siêu thị');

    // With only boundary active, turning off pois hides MapLegend completely
    await dashboard.setLayerVisible('pois', false);
    await expect(dashboard.layerCheckbox('pois')).not.toBeChecked();
    await expect(dashboard.mapLegend).toBeHidden();

    await dashboard.setLayerVisible('pois', true);
    await expect(dashboard.layerCheckbox('pois')).toBeChecked();
    await expect(dashboard.mapLegend).toBeVisible();
    await expect(dashboard.mapLegend).toContainText('Kho / Bưu cục');
    await expect(dashboard.mapLegend).toContainText('TTTM / Siêu thị');
  });

  test('guards ward search and ward drill-down while thematic layers (demographics/ecommerce) are active', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);

    // On boundary layer, drill down into Hà Nội wards -> breadcrumb shows Phường/Xã
    await dashboard.searchAndSelect('Ha Noi', /Thành phố Hà Nội/);
    await expect(
      dashboard.breadcrumbNav.getByText(/Phường\/Xã|Ward/, { exact: true })
    ).toBeVisible();

    // Switching to ecommerce steps back up to 34 Provinces level
    await dashboard.setLayerVisible('ecommerce', true);
    await expect(dashboard.adminLevelToggleButton).toHaveText(/34 Tỉnh\/Thành|34 Provinces/);

    // Searching a ward name while on ecommerce hides ward results
    await dashboard.searchRegion('Phường Ba Đình');
    await expect(dashboard.searchListbox).toContainText(
      /Không tìm thấy đơn vị hành chính phù hợp|No matching administrative unit found/i
    );

    // Selecting a province while on ecommerce focuses it in DetailDrawer without drilling to ward level
    await dashboard.searchAndSelect('Da Nang', /Thành phố Đà Nẵng/);
    await expect(dashboard.detailDrawer).toBeVisible();
    await expect(dashboard.detailDrawer).toContainText('Thành phố Đà Nẵng');
    await expect(dashboard.adminLevelToggleButton).toHaveText(/34 Tỉnh\/Thành|34 Provinces/);
  });
});
