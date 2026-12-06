import { expect, expectNoHorizontalOverflow, test } from './fixtures';

test('独立科技模拟器工作台（#970/#1912）：默认法兰克骑士、勾选锻造联动、摘要卡与窄屏吸顶条', async ({ page, openHash }) => {
  await openHash('/simulator', { ready: '#simwork .simtab', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');
  await expect(page.locator('#simage')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#simwork .simtab tr', { hasText: '生命值' })).toContainText('120');

  // 勾选锻造：攻击 10 -> 11，摘要条同步 1 项 150 食
  const forgingRow = page.locator('#simwork label.simt', { hasText: '锻造' });
  await forgingRow.locator('input[type="checkbox"]').check();
  await expect(page.locator('#simwork .simtab tr', { hasText: '攻击力' })).toContainText('11');
  await expect(page.locator('#simwork .sim-summary')).toContainText('1 项');
  await expect(page.locator('#simwork .sim-summary')).toContainText('150');

  // 390px 窄屏吸顶摘要条同步攻击变化且零溢出
  await page.setViewportSize({ width: 390, height: 844 });
  const bar = page.locator('[data-t="simw-sticky-summary"]');
  await expect(bar).toBeVisible();
  await expect(bar.locator('[data-stat="atk"]')).toContainText('11');
  await expect(bar.locator('[data-t="simw-sum-research"]')).toContainText('1 项');
  await expectNoHorizontalOverflow(page);
});

test('弹道学适用范围限定（#1328）：撒克逊扈从仅蓄力适用且满科技不误选、步弓常规、火枪/喷火船移除', async ({ page, openHash }) => {
  // 撒克逊扈从部队（2705）：弹道学标注仅文本与蓄力限定，满科技不自动勾选
  await openHash('/unit/2705?tab=sim&civ=Saxons', { ready: '#sim', viewport: { width: 1280, height: 900 } });
  const row = page.locator('#sim label.simt', { hasText: '弹道学' });
  await expect(row).toHaveCount(1);
  await expect(row.locator('.tag')).toHaveText('仅文本');
  await expect(row.locator('[data-t="sim-scope-note"]')).toHaveText('仅蓄力远程攻击适用。普通攻击不受影响。');
  await page.locator('#sim .bar').getByRole('button', { name: '满科技', exact: true }).click();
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
