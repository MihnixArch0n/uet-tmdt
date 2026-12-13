import { test, expect } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { FilterComparePage } from '../pages/FilterComparePage';

test.describe('SearchBar, MarketFilterPanel & ComparePanel UI States', () => {
  test('SearchBar supports 34-province quick access, unaccented & 63->34 aliases, keyboard navigation, and clear', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);

    // Focus opens quick-access list (5 regions: 01, 79, 48, 31, 92)
    await dashboard.searchInput.click();
    await expect(dashboard.searchListbox).toBeVisible();
    await expect(dashboard.searchListbox.getByRole('option')).toHaveCount(5, { timeout: 15_000 });

    // Unaccented query "Ha Noi" returns Thành phố Hà Nội
    await dashboard.searchInput.fill('Ha Noi');
    await expect(dashboard.searchListbox).toContainText('Thành phố Hà Nội');

    // Legacy 63->34 alias "Bình Dương" returns Thành phố Hồ Chí Minh
    await dashboard.searchInput.fill('Bình Dương');
    await expect(dashboard.searchListbox).toContainText('Thành phố Hồ Chí Minh');

    // Legacy 63->34 alias "Quảng Nam" returns Thành phố Đà Nẵng
    await dashboard.searchInput.fill('Quảng Nam');
    await expect(dashboard.searchListbox).toContainText('Thành phố Đà Nẵng');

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

    // Re-focus + ArrowDown + Enter selects second quick-access region (Thành phố Hồ Chí Minh)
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

  test('MarketFilterPanel filters across 34 provinces by EBI & categories, shows empty state, and resets', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const dashboard = new DashboardPage(page);
    const filterCompare = new FilterComparePage(page);

    // Open and close panel (34 / 34 provinces)
    await filterCompare.openFilters();
    await expect(filterCompare.filterPanel).toBeVisible();
    await expect(filterCompare.filterPanel).toContainText('34 / 34');

    await filterCompare.closeFilters();
    await expect(filterCompare.filterPanel).toBeHidden();

    // Reopen and enter minEbi = 15 -> badge shows 8 and ecommerce layer auto-enables
    await filterCompare.openFilters();
    await filterCompare.setEbiRange(15);

    await expect(filterCompare.filterToggleButton).toContainText('8');
    await expect(filterCompare.filterPanel).toContainText('8 / 34');
    await expect(dashboard.layerCheckbox('ecommerce')).toBeChecked();

    // Toggle category chips (Tech, F&B) updates match list (3 / 34 -> 6 / 34 -> 3 / 34 -> 8 / 34)
    await filterCompare.toggleCategory('Tech');
    await expect(filterCompare.filterPanel).toContainText('3 / 34');
    await expect(filterCompare.filterToggleButton).toContainText('3');

    await filterCompare.toggleCategory('F&B');
    await expect(filterCompare.filterPanel).toContainText('6 / 34');
    await expect(filterCompare.filterToggleButton).toContainText('6');

    await filterCompare.toggleCategory('Tech');
    await expect(filterCompare.filterPanel).toContainText('3 / 34');
    await filterCompare.toggleCategory('F&B');
    await expect(filterCompare.filterPanel).toContainText('8 / 34');

    // Impossible range minEbi = 99, maxEbi = 10 -> displays empty-state hint
    await filterCompare.setEbiRange(99, 10);
    await expect(filterCompare.filterToggleButton).toContainText('0');
    await expect(filterCompare.filterPanel).toContainText(
      /Không có khu vực nào phù hợp|No matching regions found/i
    );
    await expect(filterCompare.filterPanel).toContainText(
      /Hãy nới lỏng ngưỡng EBI|Try relaxing your EBI/i
    );

    // Reset restores full count (34 / 34) and clears badge
    await filterCompare.resetFilters();
    await expect(filterCompare.filterPanel).toContainText('34 / 34');
    await expect(filterCompare.minEbiInput).toHaveValue('');
    await expect(filterCompare.maxEbiInput).toHaveValue('');
    await expect(filterCompare.filterToggleButton.locator('span.rounded-full')).toBeHidden();
  });

  test('ComparePanel enumerates 34 provinces, handles duplicate warnings, swap, clear, and exit', async ({
    page,
    gotoApp,
  }) => {
    await gotoApp('/');
    const filterCompare = new FilterComparePage(page);

    await filterCompare.openCompare();
    await expect(filterCompare.comparePanel).toBeVisible();

    // Wait for async 34-province options to populate (1 placeholder + 34 provinces = 35)
    await expect(filterCompare.slotASelect.locator('option[value="01"]')).toBeAttached({
      timeout: 15_000,
    });
    await expect(filterCompare.slotASelect.locator('option')).toHaveCount(35);

    // Duplicate warning: 01 in Slot A and 01 in Slot B
    await filterCompare.selectCompareSlot(0, '01');
    await filterCompare.selectCompareSlot(1, '01');

    const duplicateBanner = filterCompare.comparePanel
      .getByText(
        /Vui lòng chọn hai khu vực khác nhau để so sánh\.|Please select two distinct regions to compare\./i
      )
      .locator('..');
    await expect(duplicateBanner).toBeVisible();

    // Dismiss duplicate warning
    await duplicateBanner.getByRole('button').click();
    await expect(duplicateBanner).toBeHidden();

    // Select 79 (TP. Hồ Chí Minh) in Slot B
    await filterCompare.selectCompareSlot(1, '79');
    await expect(filterCompare.slotBSelect).toHaveValue('79');

    // Swap slots A <-> B
    await filterCompare.swapCompareSlots();
    await expect(filterCompare.slotASelect).toHaveValue('79');
    await expect(filterCompare.slotBSelect).toHaveValue('01');

    // Clear Slot A
    await filterCompare.clearCompareSlot(0);
    await expect(filterCompare.slotASelect).toHaveValue('');
    await expect(filterCompare.slotBSelect).toHaveValue('01');

    // Exit closes Compare Mode
    await filterCompare.closeCompare();
    await expect(filterCompare.comparePanel).toBeHidden();
  });
});
