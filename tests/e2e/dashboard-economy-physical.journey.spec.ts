/**
 * 经济看板第 07 节「多圈农田与林线实效榜」端到端旅途（issue 2587 / issue 2622）。
 * 覆盖 7 子标签切换、旧无 sub 链接静默推断、8/5 行收紧切片、独立展开与 POP 恢复、
 * 非法参数提示、契丹置底、同节连换锚点、06 节 #/production 链接及三宽双主题横溢/折行/Axe。
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('economy section 07: sub-tab switch, legacy URLs, 8/5 slice, Khitans excluded, anchor focus & sandbox POP', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, '/dashboard?tab=economy', '#dash-econ-resources', { viewport: { width: 1280, height: 900 }, theme: 'light' });

  // 7 sub-tabs replace legacy anchor nav; switch to 07
  const subTabs = page.getByTestId('dash-sub-tabs').locator('[role="tab"]');
  await expect(subTabs).toHaveCount(7);
  await subTabs.nth(6).click();
  await expect(page).toHaveURL(/tab=economy&sub=physical$/);
  await expect(page.locator('#dash-econ-physical')).toBeVisible();

  // Tightened desktop 8-row default slice; Khmer #1, Khitans excluded
  const farmBoard = page.getByTestId('econ-phys-farm-board');
  await expect(farmBoard.locator('.econ-phys-row')).toHaveCount(8);
  await expect(farmBoard.locator('.econ-phys-row').first()).toContainText('高棉');
  await expect(farmBoard).toContainText('16 / 20 / 0');

  // Switch to handcart enabled + 12 farms -> URL keeps sub=physical, sets farms=12&hc=1
  await farmBoard.getByRole('radio', { name: '12 块' }).click();
  await farmBoard.getByRole('radio', { name: '已升' }).click();
  await expect(page).toHaveURL(/sub=physical/);
  await expect(page).toHaveURL(/farms=12/);
  await expect(page).toHaveURL(/hc=1/);
  await expect(farmBoard.locator('.econ-phys-row').first()).toContainText('斯拉夫');

  // Keyboard expand shows all 55 + Khitans excluded row at bottom; collapse returns focus
  const expandBtn = page.getByTestId('econ-phys-farm-expand');
  await expandBtn.focus();
  await page.keyboard.press('Enter');
  await expect(farmBoard.locator('.econ-phys-row')).toHaveCount(55);
  await expect(page.getByTestId('econ-phys-khitans-row')).toContainText('牧场未建模，不参排');
  await expect(page.getByTestId('econ-phys-farm-row-Khmer')).toContainText('+0.0%');

  // Jump to sandbox from Khmer row and POP back restores expanded state + sub=physical + conditions
  const khmerLink = page.getByTestId('econ-phys-farm-row-Khmer').locator('a.econ-phys-link');
  expect(await khmerLink.getAttribute('href')).not.toMatch(/farms=|hc=|mode=ab|b_/);
  await khmerLink.click();
  await expect(page).toHaveURL(/#\/sandbox\?v=1&civ=Khmer/);
  await page.goBack();
  await expect(page).toHaveURL(/tab=economy&sub=physical&farms=12&hc=1$/);
  await expect(farmBoard.locator('.econ-phys-row')).toHaveCount(55);
  await expect(page.getByTestId('econ-phys-farm-row-Khmer').locator('a.econ-phys-link')).toBeFocused();

  await expandBtn.focus();
  await page.keyboard.press('Enter');
  await expect(expandBtn).toBeFocused();

  // Woodline board: Armenians & Georgians tied #1, Vikings weak verdict
  const woodBoard = page.getByTestId('econ-phys-wood-board');
  await expect(woodBoard.locator('.econ-phys-row')).toHaveCount(8);
  await expect(woodBoard.locator('.econ-phys-row').first()).toContainText('并列');
  await expect(woodBoard).toContainText('骡车前移');
  await page.getByTestId('econ-phys-wood-expand').click();
  await expect(woodBoard.locator('.econ-phys-row')).toHaveCount(56);
  await expect(page.getByTestId('econ-phys-wood-row-Vikings')).toContainText('收益微弱');

  // Consecutive anchor jumps inside 07 re-target heading focus
  await openRoute(page, '/dashboard?tab=economy&sub=physical#dash-econ-farm', '#dash-econ-farm');
  await expect(page.locator('#dash-econ-farm-title')).toBeFocused();
  await page.evaluate(() => { window.location.hash = '/dashboard?tab=economy&sub=physical#dash-econ-woodline'; });
  await expect(page.locator('#dash-econ-woodline-title')).toBeFocused();

  // 06 section #/production link remains intact on sub=pop-hybrid
  await subTabs.nth(5).click();
  await expect(page.locator('#dash-econ-pop-hybrid a[href*="production"]').first()).toBeVisible();

  // Legacy valid link without sub silently redirects to sub=physical without error banner
  await openRoute(page, '/dashboard?tab=economy&farms=24&hc=1', '#dash-econ-physical');
  await expect(page).toHaveURL(/tab=economy&sub=physical&farms=24&hc=1$/);
  await expect(page.locator('.dash-fallback-banner')).toHaveCount(0);

  // Invalid farms param shows targeted recovery notice and preserves hc=1
  await openRoute(page, '/dashboard?tab=economy&farms=99&hc=1', '#dash-econ-physical');
  await expect(page.locator('.dash-fallback-banner')).toContainText('链接中的农田规模或手推车条件无效，已恢复该项默认值。');
  await expect(page).toHaveURL(/sub=physical/);
  await expect(page).toHaveURL(/hc=1/);
  await expect(page).not.toHaveURL(/farms=99/);
});

test('economy section 07 responsive hygiene & Axe at 1280/390/360 light and dark', async ({ page }) => {
  test.setTimeout(90_000);
  const cases = [
    { width: 1280, height: 900, theme: 'light' as const },
    { width: 1280, height: 900, theme: 'dark' as const },
    { width: 390, height: 844, theme: 'light' as const },
    { width: 390, height: 844, theme: 'dark' as const },
    { width: 360, height: 740, theme: 'light' as const },
    { width: 360, height: 740, theme: 'dark' as const },
  ];
  for (const cfg of cases) {
    await openRoute(page, '/dashboard?tab=economy&sub=physical&hc=1', '#dash-econ-physical', { viewport: { width: cfg.width, height: cfg.height }, theme: cfg.theme });
    await page.locator('#dash-econ-physical').scrollIntoViewIfNeeded();
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNums(page, '#dash-econ-physical');
    await expectNoWrappedNums(page, '[data-testid="dash-sub-tabs"]');
    if (cfg.width <= 720) {
      await expect(page.getByTestId('econ-phys-farm-board').locator('.econ-phys-row')).toHaveCount(5);
      await expect(page.getByTestId('econ-phys-wood-board').locator('.econ-phys-row')).toHaveCount(5);
    }
    if (cfg.width <= 390) {
      for (const boardTestId of ['econ-phys-farm-board', 'econ-phys-wood-board']) {
        const firstRow = page.getByTestId(boardTestId).locator('.econ-phys-row').first();
        const layout = await firstRow.evaluate((row) => {
          const civ = row.querySelector('.econ-phys-civ')!.getBoundingClientRect();
          const main = row.querySelector('.econ-phys-main')!.getBoundingClientRect();
          const bar = row.querySelector('.econ-phys-bar')!.getBoundingClientRect();
          const unit = row.querySelector('.econ-phys-unit')!;
          const range = document.createRange();
          range.selectNodeContents(unit);
          const unitLines = range.getClientRects().length;
          return { mainRightOfCiv: main.left >= civ.right - 2, barBelowMain: bar.top >= main.bottom - 2, unitLines };
        });
        expect(layout.mainRightOfCiv, `${cfg.width}-${boardTestId} main right of civ`).toBe(true);
        expect(layout.barBelowMain, `${cfg.width}-${boardTestId} bar below main`).toBe(true);
        expect(layout.unitLines, `${cfg.width}-${boardTestId} unit single line`).toBe(1);
      }
    }
    if ((cfg.width === 1280 && cfg.theme === 'light') || (cfg.width === 390 && cfg.theme === 'dark')) {
      await expectAxeClean(page, { include: '#dashboard', tags: AXE_TAGS });
    }
  }
});
