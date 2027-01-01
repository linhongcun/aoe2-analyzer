/**
 * Siege journey: unified simulate() team bonus (Saracens 3 dmg / generic floor 1),
 * Bombard/Houfnice 38 buildings, UnitPicker search/chips/unverified reselect,
 * age/tech preservation across unit switch, catalog preview age parity,
 * bad count persistence across REPLACE blocking 2D duel entry,
 * BDR exact equation, regen/unbreakable breakdown, Axe WCAG 2.0/2.1 A/AA & 2D launch.
 */
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, hashParams, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('Saracens archer 3 dmg breakdown, generic floor 1, Tupi 0.75 BDR equation, Bombard/Houfnice 38 buildings & Axe 1280', async ({ page }) => {
  await openRoute(page, '/siege?unit=4&n=1&bldg=72&civ=Saracens&aage=2&bage=2', '[data-testid="siege-result"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('3');
  await expect(page.getByTestId('siege-hits')).toHaveText('84');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('166');
  await expect(page.getByTestId('siege-team-bonus-notes')).toContainText('萨拉森本方常驻团队加成 · 对标准建筑 +3');
  await expect(page.getByTestId('siege-duel-entry')).toHaveCount(0);

  // issue 2613: UnitPicker accessible name includes visible zh + en (WCAG 2.1 A 2.5.3)
  await expect(page.locator('#siege-unit')).toHaveAccessibleName('攻城单位：步弓手 Archer');
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: 'siege 1280 light axe' });
  await applyTheme(page, 'dark');
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: 'siege 1280 dark axe' });
  await applyTheme(page, 'light');

  await page.getByTestId('siege-calc-details').locator('summary').click();
  await expect(page.getByTestId('siege-damage-breakdown')).toContainText('标准建筑');
  await expect(page.getByTestId('siege-damage-breakdown')).not.toContainText('团队加成未计入');

  // issue 2625: 目标建筑升级为带图标的 EntityOptionPicker 按钮
  const bldgBtn = page.locator('#siege-building');
  expect(await bldgBtn.evaluate((el) => el.tagName)).toBe('BUTTON');
  await expect(bldgBtn).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(bldgBtn.locator('.uico')).toBeVisible();

  // 通用步弓手触发保底 1 伤（0）与图皮 2582 打波斯堡垒城堡（0.75 且减免等式精确为 1 × 0.75 = 0.75）
  await openRoute(page, '/siege?unit=4&n=1&bldg=72&aage=2&bage=2', '[data-testid="siege-shot-damage"]');
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('1');
  await page.getByTestId('siege-calc-details').locator('summary').click();
  await expect(page.getByTestId('siege-floor-note')).toContainText('合计 0 伤，触发最低 1 伤保底');

  await openRoute(page, '/siege?unit=2582&civ=Tupi&aage=4&n=1&bldg=82&dciv=Persians&bage=4&armor=7', '[data-testid="siege-shot-damage"]');
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('1');
  await page.getByTestId('siege-calc-details').locator('summary').click();
  await expect(page.getByTestId('siege-floor-note')).toContainText('合计 0.75 伤，触发最低 1 伤保底');
  await expect(page.getByTestId('siege-bdr-note')).toContainText('1 × 0.75 = 0.75');

  // 手推炮拆兵营 12 与城楼 1665，榴弹炮拆城楼 1665
  await openRoute(page, '/siege?unit=36&n=4&bldg=12', '[data-testid="siege-shot-damage"]');
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('240');
  await expect(page.getByTestId('siege-hits')).toHaveText('2');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('6.5');

  await openRoute(page, '/siege?unit=1709&n=1&bldg=1665&civ=Bohemians&techs=377', '[data-testid="siege-shot-damage"]');
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('397');
  await expect(page.getByTestId('siege-hits')).toHaveText('6');
});

test('UnitPicker 8 chips/empty reset, unverified Dromon reselect, invalid URL notice & 360/390 dark/light layout + Axe', async ({ page }) => {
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
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: 'siege 390 light axe' });

  // 未知 ID 显示 role="status" 不被 REPLACE 抹掉
  await openRoute(page, '/siege?unit=999999&n=4&bldg=82', '[data-testid="siege-url-notice"]');
  await expect(page.getByTestId('siege-url-notice')).toContainText('链接中的单位不存在，已重置为攻城锤。');

  // 360px/390px 深色压测无横向溢出与 Axe 0 违规
  await applyTheme(page, 'dark');
  await openRoute(page, '/siege?unit=4&n=1&bldg=72&civ=Saracens&aage=2&bage=2', '[data-testid="siege-result"]');
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: 'siege 390 dark axe' });
  await page.setViewportSize({ width: 360, height: 800 });
  await expectNoHorizontalOverflow(page);
  await page.getByTestId('siege-calc-details').locator('summary').click();
  await expectNoHorizontalOverflow(page);
});

test('switching unit preserves defender bage/armor and legal attacker aage/techs across reload (issue 2613)', async ({ page }) => {
  // Path 1: 4 cannon vs Byzantine Imperial Castle w/ Hoardings -> switch to Ram keeps Imperial + Hoardings (8131 HP / 15 / 70s)
  await openRoute(page, '/siege?unit=36&n=4&bldg=82&dciv=Byzantines&bage=4&armor=379', '[data-testid="siege-result"]', {
    viewport: { width: 1280, height: 900 },
  });
  await page.locator('#siege-unit').click();
  let dialog = page.getByRole('dialog', { name: '攻城单位', exact: true });
  await dialog.getByRole('combobox').fill('攻城锤');
  await dialog.locator('[role="option"][data-unit="1258"]').click();
  await expect(page.getByTestId('siege-target-hp')).toHaveText('8131 HP');
  await expect(page.getByTestId('siege-hits')).toHaveText('15');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('70');
  const savedUrl1 = page.url();
  await page.reload();
  await expect(page.getByTestId('siege-target-hp')).toHaveText('8131 HP');
  await expect(page.getByTestId('siege-hits')).toHaveText('15');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('70');
  expect(savedUrl1).toContain('bage=4');
  expect(savedUrl1).toContain('armor=379');

  // Path 2: Saracens Castle Crossbowman w/ Fletching + Bodkin -> switch to Archer keeps Castle + both techs (4 dmg / 63 / 124s)
  await openRoute(page, '/siege?unit=24&civ=Saracens&aage=3&n=1&bldg=72&bage=3&techs=199,200', '[data-testid="siege-result"]');
  await page.locator('#siege-unit').click();
  dialog = page.getByRole('dialog', { name: '攻城单位', exact: true });
  await dialog.getByRole('combobox').fill('步弓手');
  await dialog.locator('[role="option"][data-unit="4"]').click();
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('4');
  await expect(page.getByTestId('siege-hits')).toHaveText('63');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('124');
  expect(hashParams(page).get('aage')).toBe('3');
  expect(hashParams(page).get('bage')).toBe('3');
  expect(hashParams(page).get('techs')).toBe('199,200');
  await page.reload();
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('4');
  await expect(page.getByTestId('siege-hits')).toHaveText('63');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('124');
});

test('Jurchens regen breakdown shows net damage/extra hits and unbreakable shows single-hit breakdown', async ({ page }) => {
  await openRoute(page, '/siege?unit=36&n=4&bldg=82&dciv=Jurchens&bage=4&armor=996', '[data-testid="siege-result"]', {
    viewport: { width: 1280, height: 900 },
  });
  await page.getByTestId('siege-calc-details').locator('summary').click();
  await expect(page.getByTestId('siege-regen-formula')).toContainText('每轮净损');
  await expect(page.getByTestId('siege-regen-formula')).toContainText('追加');

  await openRoute(page, '/siege?unit=4&n=1&bldg=82&dciv=Jurchens&bage=4&armor=996', '[data-testid="siege-unbreakable"]');
  await expect(page.getByTestId('siege-unbreakable')).toContainText('每轮净损');
  await expect(page.getByTestId('siege-damage-breakdown')).toContainText('穿刺');
  await expect(page.getByTestId('siege-floor-note')).toContainText('合计 0 伤，触发最低 1 伤保底');
  await expect(page.getByTestId('siege-game-seconds')).toHaveCount(0);
});

test('bad count (41 / %205%20 / empty) persists across REPLACE & blocks 2D entry until valid edit; 2D launch works', async ({ page }) => {
  for (const rawN of ['41', '%205%20', '']) {
    const query = `/siege?unit=36&n=${rawN}&bldg=82&civ=Bohemians&dciv=Persians&aage=4&bage=4&armor=7`;
    await openRoute(page, query, '[data-testid="siege-invalid"]', { viewport: { width: 1440, height: 900 } });
    await expect(page.getByTestId('siege-duel-entry')).toHaveCount(0);
    await page.getByTestId('siege-defender-techs').getByRole('checkbox', { name: /堡垒/ }).uncheck();
    await expect(page.getByTestId('siege-invalid')).toBeVisible();
    await expect(page.getByTestId('siege-duel-entry')).toHaveCount(0);
  }

  await page.locator('#siege-count').fill('40');
  await expect(page.getByTestId('siege-result')).toBeVisible();
  expect(await page.getByTestId('siege-duel-entry').getAttribute('href')).toBeTruthy();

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

  // issue 2613: 石墙目录速览无文明默认封建，点击后须落到 bage=2（1080 HP / 3 轮 / 10 秒）
  await openRoute(page, '/buildings?q=石墙', '[data-testid="building-tool-siege"]');
  await expect(page.getByTestId('building-tool-siege')).toContainText('封建时代');
  await page.getByTestId('building-tool-siege').getByRole('link', { name: '攻城拆建筑' }).click();
  await expect(page.getByTestId('siege-target-hp')).toHaveText('1080 HP');
  await expect(page.getByTestId('siege-hits')).toHaveText('3');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('10');
  expect(hashParams(page).get('bage')).toBe('2');

  // 单位详情：萨拉森封建步弓手带入参数；西班牙不可训弩手仅带 unit
  await openRoute(page, '/unit/4?civ=Saracens&age=2', '[data-testid="unit-siege-entry"]');
  expect(await page.getByTestId('unit-siege-entry').getAttribute('href')).toBe('#/siege?unit=4&civ=Saracens&aage=2');
  await openRoute(page, '/unit/24?civ=Spanish', '[data-testid="unit-siege-entry"]');
  expect(await page.getByTestId('unit-siege-entry').getAttribute('href')).toBe('#/siege?unit=24');
});

test('default left panel hides redundant notes while preserving S5/S9 disclosure and edge warnings (issue 2780)', async ({ page }) => {
  await openRoute(page, '/siege', '[data-testid="siege-result"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.siege-unit-hint')).toHaveCount(0);
  await expect(page.locator('.siege-civ-note')).toHaveCount(0);
  await expect(page.getByTestId('siege-attacker-age-note')).toHaveCount(0);
  await expect(page.getByTestId('siege-defender-civ-note')).toHaveCount(0);
  await expect(page.getByTestId('siege-target-age-note')).toHaveCount(0);
  await expect(page.getByTestId('siege-hoardings-note')).toHaveCount(0);
  await expect(page.getByTestId('siege-gar-meta')).toHaveCount(0);
  await expect(page.locator('#siege-gar')).not.toHaveAttribute('aria-describedby');
  await expect(page.locator('.siege-techs-empty')).toHaveText('当前时代无适用攻方科技。');

  // S9: single-line summary expands via keyboard Enter/Space without losing body explanation
  const why = page.getByTestId('siege-garrison-why');
  const summary = why.locator('summary');
  await expect(summary).toHaveText('守方建筑按未驻军计算 · 说明');
  await expect(why).not.toHaveAttribute('open');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(why).toHaveAttribute('open', '');
  await expect(why).toContainText('不模拟守方驻军额外火力');
  await page.keyboard.press('Space');
  await expect(why).not.toHaveAttribute('open');

  // Stone wall keeps age growth & empty hoardings warning; Chinese 1942 keeps untrainable civ note
  await openRoute(page, '/siege?unit=1942&civ=Chinese&bldg=117', '[data-testid="siege-target-age-note"]');
  await expect(page.getByTestId('siege-target-age-note')).toContainText('1080 HP');
  await expect(page.locator('.siege-civ-note')).toContainText('中国无法训练牵引抛石机');
  await expect(page.getByTestId('siege-defender-techs')).toContainText('石墙不适用石工术');
});
