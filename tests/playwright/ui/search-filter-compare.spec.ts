import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { FilterComparePage } from '../pages/FilterComparePage';

test.describe('SearchBar, MarketFilterPanel & ComparePanel UI States', () => {
  test('SearchBar supports quick access, unaccented & 63->34 aliases, keyboard navigation, and clear', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);

    // Focus opens quick-access list (5 regions: VN-HN, VN-SG, VN-DN, 005, 760)
    await dashboard.searchInput.click();
    await expect(dashboard.searchListbox).toBeVisible();
    await expect(dashboard.searchListbox.getByRole('option')).toHaveCount(5, { timeout: 15_000 });

    // Unaccented query "Ha Noi" returns Thành phố Hà Nội
    await dashboard.searchInput.fill('Ha Noi');
    await expect(dashboard.searchListbox).toContainText('Thành phố Hà Nội');

    // 63->34 alias "Sai Gon" returns Thành phố Hồ Chí Minh
    await dashboard.searchInput.fill('Sai Gon');
    await expect(dashboard.searchListbox).toContainText('Thành phố Hồ Chí Minh');

    // Unmatched gibberish displays no-results message
    await dashboard.searchInput.fill('zzzzqxwvut99999');
    await expect(dashboard.searchListbox).toContainText(
      /Không tìm thấy đơn vị hành chính phù hợp|No matching administrative unit found/i
    );

    // Clear button resets input and restores quick-access options
    await dashboard.searchClearButton.click();
    await expect(dashboard.searchInput).toHaveValue('');
    await expect(dashboard.searchListbox.getByRole('option')).toHaveCount(5);

    // Escape closes listbox
    await dashboard.searchInput.press('Escape');
    await expect(dashboard.searchListbox).toBeHidden();

    // Re-focus + ArrowDown + Enter selects second quick-access region
    await dashboard.searchInput.blur();
    await dashboard.searchInput.click();
    await expect(dashboard.searchListbox.getByRole('option')).toHaveCount(5);
    const secondOption = dashboard.searchListbox.getByRole('option').nth(1);
    const secondOptionName = (await secondOption.locator('div.font-medium').textContent())?.trim() ?? '';
    expect(secondOptionName.length).toBeGreaterThan(0);

    await dashboard.searchInput.press('ArrowDown');
    await expect(secondOption).toHaveAttribute('aria-selected', 'true');
    await dashboard.searchInput.press('Enter');

    await expect(dashboard.searchListbox).toBeHidden();
    await expect(dashboard.searchInput).toHaveValue(secondOptionName);
    await expect(dashboard.detailDrawer).toBeVisible();
    await expect(dashboard.detailDrawer).toContainText(secondOptionName);
  });

  test('MarketFilterPanel filters by EBI & categories, shows empty state, and resets', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);
    const filterCompare = new FilterComparePage(page);

    // Open and close panel
    await filterCompare.openFilters();
    await expect(filterCompare.filterPanel).toBeVisible();
    await expect(filterCompare.filterPanel).toContainText('112 / 112');

    await filterCompare.closeFilters();
    await expect(filterCompare.filterPanel).toBeHidden();

    // Reopen and enter minEbi = 70 -> badge shows 45 and ecommerce layer auto-enables
    await filterCompare.openFilters();
    await filterCompare.setEbiRange(70);

    await expect(filterCompare.filterToggleButton).toContainText('45');
    await expect(filterCompare.filterPanel).toContainText('45 / 112');
    await expect(dashboard.layerCheckbox('ecommerce')).toBeChecked();

    // Toggle category chips (Tech, F&B) updates match list
    await filterCompare.toggleCategory('Tech');
    await expect(filterCompare.filterPanel).toContainText('40 / 112');
    await expect(filterCompare.filterToggleButton).toContainText('40');

    await filterCompare.toggleCategory('F&B');
    await expect(filterCompare.filterPanel).toContainText('40 / 112');

    // Unchecking Tech while F&B remains selected updates match list to 0 / 112
    await filterCompare.toggleCategory('Tech');
    await expect(filterCompare.filterPanel).toContainText('0 / 112');
    await filterCompare.toggleCategory('F&B');
    await expect(filterCompare.filterPanel).toContainText('45 / 112');

    // Impossible range minEbi = 99, maxEbi = 10 -> displays empty-state hint
    await filterCompare.setEbiRange(99, 10);
    await expect(filterCompare.filterToggleButton).toContainText('0');
    await expect(filterCompare.filterPanel).toContainText(
      /Không có khu vực nào phù hợp|No matching regions found/i
    );
    await expect(filterCompare.filterPanel).toContainText(
      /Hãy nới lỏng ngưỡng EBI|Try relaxing your EBI/i
    );

    // Reset restores full count (112 / 112) and clears badge
    await filterCompare.resetFilters();
    await expect(filterCompare.filterPanel).toContainText('112 / 112');
    await expect(filterCompare.minEbiInput).toHaveValue('');
    await expect(filterCompare.maxEbiInput).toHaveValue('');
    await expect(filterCompare.filterToggleButton.locator('span.rounded-full')).toBeHidden();
  });

  test('ComparePanel handles duplicate & admin-level warnings, swap, clear, and exit', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const filterCompare = new FilterComparePage(page);

    await filterCompare.openCompare();
    await expect(filterCompare.comparePanel).toBeVisible();

    // Wait for async ecommerce/boundary options to populate
    await expect(filterCompare.slotASelect.locator('option[value="VN-HN"]')).toBeAttached({
      timeout: 15_000,
    });

    // Duplicate warning: VN-HN in Slot A and VN-HN in Slot B
    await filterCompare.selectCompareSlot(0, 'VN-HN');
    await filterCompare.selectCompareSlot(1, 'VN-HN');

    const duplicateBanner = filterCompare.comparePanel.locator('div.bg-rose-50');
    await expect(duplicateBanner).toBeVisible();
    await expect(duplicateBanner).toContainText(
      /Vui lòng chọn hai khu vực khác nhau để so sánh\.|Please select two distinct regions to compare\./i
    );

    // Dismiss duplicate warning
    await duplicateBanner.getByRole('button').click();
    await expect(duplicateBanner).toBeHidden();

    // Admin-level mismatch warning: VN-HN (province) vs 005 (district)
    await filterCompare.selectCompareSlot(1, '005');
    const mismatchBanner = filterCompare.comparePanel.locator('div.bg-amber-50');
    await expect(mismatchBanner).toBeVisible();
    await expect(mismatchBanner).toContainText(
      /Hai khu vực khác cấp hành chính|Selected regions are at different administrative levels/i
    );

    // Swap slots A <-> B
    await filterCompare.swapCompareSlots();
    await expect(filterCompare.slotASelect).toHaveValue('005');
    await expect(filterCompare.slotBSelect).toHaveValue('VN-HN');

    // Clear Slot A
    await filterCompare.clearCompareSlot(0);
    await expect(filterCompare.slotASelect).toHaveValue('');
    await expect(filterCompare.slotBSelect).toHaveValue('VN-HN');
    await expect(mismatchBanner).toBeHidden();

    // Exit closes Compare Mode
    await filterCompare.closeCompare();
    await expect(filterCompare.comparePanel).toBeHidden();
  });
});
