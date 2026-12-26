/**
 * Siege journey: unified simulate() team bonus (Saracens 3 dmg / generic floor 1),
 * Bombard/Houfnice 38 buildings, UnitPicker search/chips/unverified reselect,
 * bad count persistence across REPLACE blocking 2D duel entry,
 * cross-page Building/Unit entries & Bohemian cannon -> #/duel mixed fight.
 */
import { applyTheme, expect, expectNoHorizontalOverflow, hashParams, openRoute, test } from './helpers/journey';

test('Saracens archer 3 dmg breakdown, generic floor 1, Bombard/Houfnice 38 buildings & native select preserved', async ({ page }) => {
  await openRoute(page, '/siege?unit=4&n=1&bldg=72&civ=Saracens&aage=2&bage=2', '[data-testid="siege-result"]', {
    viewport: { width: 1440, height: 900 },
  });
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('3');
  await expect(page.getByTestId('siege-hits')).toHaveText('84');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('166');
  await expect(page.getByTestId('siege-team-bonus-notes')).toContainText('萨拉森本方常驻团队加成 · 对标准建筑 +3');
  await expect(page.getByTestId('siege-duel-entry')).toHaveCount(0);

  await page.getByTestId('siege-calc-details').locator('summary').click();
  await expect(page.getByTestId('siege-damage-breakdown')).toContainText('标准建筑');
  await expect(page.getByTestId('siege-damage-breakdown')).not.toContainText('团队加成未计入');

  // 目标建筑仍为原生 <select>（留归 issue 2625）
  expect(await page.locator('#siege-building').evaluate((el) => el.tagName)).toBe('SELECT');

  // 通用步弓手触发保底 1 伤（0）与图皮 2582 打波斯堡垒城堡（0.75）
  await openRoute(page, '/siege?unit=4&n=1&bldg=72&aage=2&bage=2', '[data-testid="siege-shot-damage"]');
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('1');
  await page.getByTestId('siege-calc-details').locator('summary').click();
  await expect(page.getByTestId('siege-floor-note')).toContainText('合计 0 伤，触发最低 1 伤保底');

  await openRoute(page, '/siege?unit=2582&civ=Tupi&aage=4&n=1&bldg=82&dciv=Persians&bage=4&armor=7', '[data-testid="siege-shot-damage"]');
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('1');
  await page.getByTestId('siege-calc-details').locator('summary').click();
  await expect(page.getByTestId('siege-floor-note')).toContainText('合计 0.75 伤，触发最低 1 伤保底');

  // 手推炮拆兵营 12 与城楼 1665，榴弹炮拆城楼 1665
  await openRoute(page, '/siege?unit=36&n=4&bldg=12', '[data-testid="siege-shot-damage"]');
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('240');
  await expect(page.getByTestId('siege-hits')).toHaveText('2');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('6.5');

  await openRoute(page, '/siege?unit=1709&n=1&bldg=1665&civ=Bohemians&techs=377', '[data-testid="siege-shot-damage"]');
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('397');
  await expect(page.getByTestId('siege-hits')).toHaveText('6');
});

test('UnitPicker 8 chips/empty reset, unverified Dromon reselect, invalid URL notice & 360/390 dark/light layout', async ({ page }) => {
  await openRoute(page, '/siege?unit=1795&n=1&bldg=82', '[data-testid="siege-unverified"]', {
    viewport: { width: 390, height: 844 },
  });
  await expect(page.getByTestId('siege-unverified')).toHaveAttribute('data-state', 'scatter-dromon');
  await expect(page.getByTestId('siege-unverified-reason')).toContainText('德罗蒙战舰的弹丸会散射');

  // 停算「重选单位」自动展开条件并打开 UnitPicker 抽屉
  await page.getByTestId('siege-reselect-unit').click();
  const dialog = page.getByRole('dialog', { name: '攻城单位', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.up-chip')).toHaveCount(8);

  // 空态清除并恢复
  await dialog.getByRole('combobox').fill('zzzz-not-exist');
  await expect(dialog.getByRole('button', { name: '清除筛选并查看全部' })).toBeVisible();
  await dialog.getByRole('button', { name: '清除筛选并查看全部' }).click();
  await expect(dialog.getByRole('combobox')).toHaveValue('');
  await dialog.getByRole('combobox').fill('波斯象');
  await dialog.locator('[role="option"][data-unit="239"]').click();
  await expect(page.getByTestId('siege-result')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  // 未知 ID 显示 role="status" 不被 REPLACE 抹掉
  await openRoute(page, '/siege?unit=999999&n=4&bldg=82', '[data-testid="siege-url-notice"]');
  await expect(page.getByTestId('siege-url-notice')).toContainText('链接中的单位不存在，已重置为攻城锤。');

  // 360px 深色压测无横向溢出
  await page.setViewportSize({ width: 360, height: 800 });
  await applyTheme(page, 'dark');
  await openRoute(page, '/siege?unit=4&n=1&bldg=72&civ=Saracens&aage=2&bage=2', '[data-testid="siege-result"]');
  await expectNoHorizontalOverflow(page);
  await page.getByTestId('siege-calc-details').locator('summary').click();
  await expectNoHorizontalOverflow(page);
});

test('bad count (41 / %205%20 / empty) persists across REPLACE & blocks 2D entry until valid edit; 2D launch works', async ({ page }) => {
  for (const rawN of ['41', '%205%20', '']) {
    const query = `/siege?unit=36&n=${rawN}&bldg=82&civ=Bohemians&dciv=Persians&aage=4&bage=4&armor=7`;
    await openRoute(page, query, '[data-testid="siege-invalid"]', { viewport: { width: 1440, height: 900 } });
    // 等规范化 REPLACE 完成后修改无关项（取消守方科技 7），仍须保持暂停且无 2D 入口
    await expect(page.getByTestId('siege-duel-entry')).toHaveCount(0);
    await page.getByTestId('siege-defender-techs').getByRole('checkbox', { name: /堡垒/ }).uncheck();
    await expect(page.getByTestId('siege-invalid')).toBeVisible();
    await expect(page.getByTestId('siege-duel-entry')).toHaveCount(0);
  }

  // 改为合法值 40 后恢复主算与 2D 混编链接
  await page.locator('#siege-count').fill('40');
  await expect(page.getByTestId('siege-result')).toBeVisible();
  const duelHref = await page.getByTestId('siege-duel-entry').getAttribute('href');
  expect(duelHref).toBeTruthy();

  // 波希米亚 4 手推炮打波斯堡垒城堡直入 #/duel 混编 0 报错
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await openRoute(page, '/siege?unit=36&n=4&bldg=82&civ=Bohemians&dciv=Persians&aage=4&bage=4&armor=7', '[data-testid="siege-duel-entry"]');
  await page.getByTestId('siege-duel-entry').click();
  await expect.poll(() => hashParams(page).get('ma')).toBeTruthy();
  expect(pageErrors).toEqual([]);
});

test('Building/Unit detail & catalog preview propagate dciv/bage/armor/civ/aage consistently', async ({ page }) => {
  await openRoute(page, '/building/82?civ=Byzantines&age=4', '[data-testid="building-siege-entry"]', {
    viewport: { width: 1440, height: 900 },
  });
  await page.getByTestId('building-siege-entry').click();
  await expect(page.getByTestId('siege-target-hp')).toHaveText('6720 HP');
  await expect(page.getByTestId('siege-hits')).toHaveText('12');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('55');

  // 单位详情：萨拉森封建步弓手带入参数；西班牙不可训弩手仅带 unit
  await openRoute(page, '/unit/4?civ=Saracens&age=2', '[data-testid="unit-siege-entry"]');
  expect(await page.getByTestId('unit-siege-entry').getAttribute('href')).toBe('#/siege?unit=4&civ=Saracens&aage=2');
  await openRoute(page, '/unit/24?civ=Spanish', '[data-testid="unit-siege-entry"]');
  expect(await page.getByTestId('unit-siege-entry').getAttribute('href')).toBe('#/siege?unit=24');
});
