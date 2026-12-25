/**
 * 经济看板第 07 节「多圈农田与林线实效榜」端到端旅途（issue 2587）。
 * 覆盖 7 锚点移焦、8 档与 URL 还原、非法参数提示、契丹置底、键盘展开焦点、
 * 去沙盘复算深链、06 节 #/production 零回归及 1280/390/360 浅深双主题横溢/折行/Axe。
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('economy section 07: anchor jump, 8 scales URL sync, invalid notice, Khitans excluded & sandbox handoff', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, '/dashboard?tab=economy', '#dash-econ-physical', { viewport: { width: 1280, height: 900 }, theme: 'light' });

  // 7 anchor nav and focus lands on heading
  const anchors = page.locator('.econ-anchor-nav button');
  await expect(anchors).toHaveCount(7);
  await anchors.nth(6).click();
  await expect(page.locator('#dash-econ-physical-title')).toBeFocused();

  // Default 36 farms without handcart: Khmer #1, Khitans not in ranked rows
  const farmBoard = page.getByTestId('econ-phys-farm-board');
  await expect(farmBoard.locator('.econ-phys-row').first()).toContainText('高棉');
  await expect(farmBoard).toContainText('16 / 20 / 0');

  // Switch to handcart enabled + 12 farms -> URL omits default hc=0, sets farms=12&hc=1
  await farmBoard.getByRole('radio', { name: '12 块' }).click();
  await farmBoard.getByRole('radio', { name: '已升' }).click();
  await expect(page).toHaveURL(/farms=12/);
  await expect(page).toHaveURL(/hc=1/);
  await expect(farmBoard.locator('.econ-phys-row').first()).toContainText('斯拉夫');

  // Keyboard expand shows all 55 + Khitans excluded row at bottom
  const expandBtn = page.getByTestId('econ-phys-farm-expand');
  await expandBtn.focus();
  await page.keyboard.press('Enter');
  await expect(farmBoard.locator('.econ-phys-row')).toHaveCount(55);
  await expect(page.getByTestId('econ-phys-khitans-row')).toContainText('牧场未建模，不参排');
  const khmerRow = page.getByTestId('econ-phys-farm-row-Khmer');
  await expect(khmerRow).toContainText('+0.0%');

  // Collapse via keyboard returns focus to toggle button
  await expandBtn.focus();
  await page.keyboard.press('Enter');
  await expect(expandBtn).toBeFocused();

  // Woodline board: Armenians & Georgians tied #1, Vikings weak verdict
  const woodBoard = page.getByTestId('econ-phys-wood-board');
  await expect(woodBoard.locator('.econ-phys-row').first()).toContainText('并列');
  await expect(woodBoard).toContainText('骡车前移');
  await page.getByTestId('econ-phys-wood-expand').click();
  await expect(woodBoard.locator('.econ-phys-row')).toHaveCount(56);
  await expect(page.getByTestId('econ-phys-wood-row-Vikings')).toContainText('收益微弱');

  // Sandbox deep link works and 06 section #/production link remains intact
  await expect(page.locator('#dash-econ-pop-hybrid a[href*="production"]').first()).toBeVisible();
  const sampleHref = await farmBoard.locator('.econ-phys-row a.econ-phys-link').first().getAttribute('href');
  expect(sampleHref).toMatch(/\/sandbox\?v=1&civ=/);
  expect(sampleHref).not.toMatch(/farms=|hc=|mode=ab|b_/);

  // Invalid farms/hc param shows targeted recovery notice
  await openRoute(page, '/dashboard?tab=economy&farms=99&hc=1', '#dash-econ-physical');
  await expect(page.locator('.dash-fallback-banner')).toContainText('链接中的农田规模或手推车条件无效，已恢复该项默认值。');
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
    await openRoute(page, '/dashboard?tab=economy&hc=1', '#dash-econ-physical', { viewport: { width: cfg.width, height: cfg.height }, theme: cfg.theme });
    await page.locator('#dash-econ-physical').scrollIntoViewIfNeeded();
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNums(page, '#dash-econ-physical');
    await expectNoWrappedNums(page, '.econ-anchor-nav');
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
      await expectAxeClean(page, { include: '#dash-econ-physical', tags: AXE_TAGS });
    }
  }
});
