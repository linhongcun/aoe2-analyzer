import { expect, expectNoHorizontalOverflow, hashParams, pickAge, pickCiv, test, watchPageErrors, type Page } from './fixtures';

async function pickSimUnit(page: Page, query: string, unitId: number) {
  await page.locator('#simunit').click();
  const dialog = page.getByRole('dialog', { name: '单位', exact: true });
  await dialog.getByRole('combobox').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

test('独立科技模拟器（#970/#1912）：单位/文明/时代切换、满科技与清空、多形态子形态、复制分享与重置', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/simulator', { ready: '#simwork .simtab', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');
  await expect(page.locator('#simage')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#simwork .simtab tr', { hasText: '生命值' })).toContainText('120');

  // 1. 勾锻造（10 -> 11 攻）-> 复制分享链接 -> 独立页面 HTTP 200 完整复现
  await page
    .locator('#simwork .simt', { has: page.getByRole('link', { name: '锻造', exact: true }) })
    .locator('input[type="checkbox"]')
    .check();
  await expect(page.locator('#simwork .simtab tr', { hasText: '攻击力' })).toContainText('11');
  await expect(page.locator('#simwork .sim-summary')).toContainText('1 项');
  await expect(page.locator('#simwork .sim-summary')).toContainText('150');

  await page.getByRole('button', { name: '复制链接', exact: true }).click();
  await expect(page.locator('.calc-dock-note')).toHaveText('链接已复制。');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('/simulator/?u=38&civ=Franks&age=4&techs=67');

  const fresh = await context.newPage();
  const checkFresh = watchPageErrors(fresh);
  const resp = await fresh.goto(copied);
  expect(resp?.status()).toBe(200);
  await expect(fresh.locator('#simwork .simtab tr', { hasText: '攻击力' })).toContainText('11');
  await expect(fresh.locator('#simwork .sim-summary-title')).toContainText('1 项');
  checkFresh();
  await fresh.close();

  // 2. 切换单位（骑士 -> 步弓手 4）：自动裁剪不适用科技锻造并同步 URL；换文明不列颠 + 换时代城堡 + 满科技 / 清空
  await pickSimUnit(page, '步弓手', 4);
  await expect.poll(() => hashParams(page).get('u')).toBe('4');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveText('已取消 1 项不适用的科技：锻造。');
  await page
    .locator('#simwork .simt', { has: page.getByRole('link', { name: '箭羽', exact: true }) })
    .locator('input[type="checkbox"]')
    .check();
  await expect(page.locator('#simwork .simtab tr', { hasText: '攻击力' })).toContainText('5');
  await expect(page.locator('#simwork .simtab tr', { hasText: '射程' })).toContainText('5');

  await pickCiv(page, '#simciv', 'Britons');
  await pickAge(page, '#simage', '3');
  await expect.poll(() => [hashParams(page).get('civ'), hashParams(page).get('age')]).toEqual(['Britons', '3']);
  // 不列颠城堡步弓手含箭羽（基础 4 + 城堡文明 +1 + 箭羽 +1 = 6），点满科技升满帝王射程 10，清空归 0 项
  await expect(page.locator('#simwork .simtab tr', { hasText: '射程' }).locator('b')).toHaveText('6');
  await page.locator('#simwork .simw-presets').getByRole('button', { name: '帝王满科技', exact: true }).click();
  await expect(page.locator('#simwork .simtab tr', { hasText: '射程' }).locator('b')).toHaveText('10');
  await page.locator('#simwork .simw-presets').getByRole('button', { name: '清空', exact: true }).click();
  await expect(page.locator('#simwork .sim-summary-title')).toContainText('0 项');

  // 3. 切保加利亚骑兵（1225）自动切换文明为保加利亚，键盘切下马步兵子形态
  await pickSimUnit(page, '保加利亚骑兵', 1225);
  await expect(page.locator('#simciv')).toContainText('保加利亚');
  const formGroup = page.getByRole('radiogroup', { name: '单位形态', exact: true });
  await formGroup.getByRole('radio', { name: '骑乘形态' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(formGroup.getByRole('radio', { name: '下马步兵' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-t="sim-form-cost-note"]')).toContainText('无独立训练造价');

  // 4. 点击「重置」恢复默认法兰克骑士与干净地址，并在 390px 验证吸顶摘要条与零溢出
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page).toHaveURL(/#\/simulator$/);
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveText('已重置为默认示例：骑士 · 法兰克 · 帝王时代。');

  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator('#simwork .simt', { has: page.getByRole('link', { name: '锻造', exact: true }) })
    .locator('input[type="checkbox"]')
    .check();
  const bar = page.locator('[data-t="simw-sticky-summary"]');
  await expect(bar).toBeVisible();
  await expect(bar.locator('[data-stat="atk"]')).toContainText('11');
  await expect(bar.locator('[data-t="simw-sum-research"]')).toContainText('1 项');
  await expectNoHorizontalOverflow(page);
});

test('独立科技模拟器错误恢复（#1912）：未知单位告警与不可训练文明一键恢复', async ({ page, openHash }) => {
  // 1. 未知单位 ?u=999999：告警、禁用复制，一键回到默认示例
  await openHash('/simulator?u=999999', { ready: '[role="alert"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('alert')).toContainText('找不到这个单位');
  await expect(page.locator('#simunit')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: '复制链接', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '回到默认示例（骑士 · 法兰克）', exact: true }).click();
  await expect(page).toHaveURL(/#\/simulator$/);
  await expect(page.locator('#simwork .simtab tr', { hasText: '生命值' })).toContainText('120');

  // 2. 不可训练组合 ?u=38&civ=Aztecs：禁止伪造结果、禁用复制与时代选择，一键切法兰克立即可算
  await openHash('/simulator?u=38&civ=Aztecs', { ready: '[data-t="simw-untrainable"]' });
  await expect(page.locator('#simwork .simtab')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制链接', exact: true })).toBeDisabled();
  await expect(page.locator('#simage')).toBeDisabled();
  await page.getByRole('button', { name: '切换至可训练文明（法兰克）', exact: true }).click();
  await expect(page.locator('#simwork .simtab tr', { hasText: '生命值' })).toContainText('120');
});

test('弹道学适用范围限定（#1328）：撒克逊扈从仅蓄力适用且满科技不误选、步弓常规、火枪/喷火船移除', async ({ page, openHash }) => {
  // 撒克逊扈从部队（2705）：弹道学标注仅文本与蓄力限定，满科技不自动勾选
  await openHash('/unit/2705?tab=sim&civ=Saxons', { ready: '#sim', viewport: { width: 1280, height: 900 } });
  const row = page.locator('#sim label.simt', { hasText: '弹道学' });
  await expect(row).toHaveCount(1);
  await expect(row.locator('.tag')).toHaveText('仅文本');
  await expect(row.locator('[data-t="sim-scope-note"]')).toHaveText('仅蓄力远程攻击适用。普通攻击不受影响。');
  await page.locator('#sim .bar').getByRole('group', { name: '一键预设' }).getByRole('button', { name: '帝王满科技', exact: true }).click();
  await expect(row).not.toHaveClass(/\bon\b/);

  // 步弓手（4）保持常规弹道学；意大利火枪手（5）与拜占庭喷火船（529）移除弹道学
  await openHash('/unit/4?tab=sim&civ=Britons', { ready: '#sim' });
  await expect(page.locator('#sim label.simt', { hasText: '弹道学' }).locator('[data-t="sim-scope-note"]')).toHaveCount(0);

  await openHash('/unit/5?tab=sim&civ=Italians', { ready: '#sim', viewport: { width: 360, height: 900 } });
  await expect(page.locator('#sim label.simt', { hasText: '弹道学' })).toHaveCount(0);
  await expect(page.locator('#sim .simg h4', { hasText: /^大学$/ })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  await openHash('/unit/529?tab=sim&civ=Byzantines', { ready: '#sim' });
  await expect(page.locator('#sim label.simt', { hasText: '弹道学' })).toHaveCount(0);

  // PK 科技详情同步显示扈从蓄力限定
  await openHash('/duel?m=1&a=2706.Saxons.4..&b=4.Britons.4..', { ready: '#duel-a' });
  await page.locator('#duel-a .duel-tech summary').click();
  await expect(page.locator('#duel-a-sim [data-t="sim-scope-note"]')).toHaveText('仅蓄力远程攻击适用。普通攻击不受影响。');
});
