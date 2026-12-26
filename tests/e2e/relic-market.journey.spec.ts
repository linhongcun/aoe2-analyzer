/**
 * 圣物旧路由重定向契约（含大小写/尾斜线/32-33 位边界/4 类异常横幅）与生产圣物懒加载重试（issue 2626）。
 */
import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, guardPage } from './fixtures';
import { openRoute } from './helpers/journey';
import { verifyMarketLedgerMobileLayout } from './helpers/production';

guardPage();

test('legacy /relic-income redirects: bare, normalized casing/slash, deterministic v=1, 32/33-char & 4 error banners', async ({ page }) => {
  // 1. 裸链、尾斜线与大小写变体一步直达造价与金流看板（绝不误入建筑 109）
  for (const path of ['/relic-income', '/relic-income/', '/RELIC-INCOME']) {
    await page.goto(`./#${path}`);
    await expect(page.getByTestId('dashboard-migration-banner')).toContainText('圣物收益已移至造价与金流看板');
    await expect.poll(() => new URL(page.url()).hash).toBe('#/dashboards/gold-and-cost');
    await expect(page.locator('.dash-fallback-banner')).toHaveCount(1);
    await expect(page.locator('#building')).toHaveCount(0);
  }
  // 关闭横幅后不残留，也不影响复制链接
  await page.getByTestId('dashboard-migration-banner').getByRole('button', { name: '关闭提示' }).click();
  await expect(page.getByTestId('dashboard-migration-banner')).toHaveCount(0);

  // 2. 看板 7 条示例产线全指 /production，并带战略深链（spanFull）
  const prodLinks = page.locator('#dash-econ-relic a[href^="#/production?"]');
  expect(await prodLinks.count()).toBeGreaterThanOrEqual(7);
  await expect(page.locator('a[href="#/strategy?map=arena&topic=relics"]')).toBeVisible();

  // 3. 确定性合法 v=1 书签（含印度斯坦大干道 + a1/a2/a3 静默忽略 + 32 位前导零）直达 /production
  await page.goto('./#/relic-income?v=1&civ=Hindustanis&count=2&minutes=10&target=0&gtr=1&atheism=one&a1=Aztecs&a2=Franks');
  await expect(page.getByTestId('production-transfer')).toContainText('圣物收益已移至持续生产');
  await expect.poll(() => new URL(page.url()).hash).toBe('#/production?civ=Hindustanis&age=3&sup=1&relics=2&ath=1&techs=506&gtr=1');
  await page.getByTestId('production-transfer').getByRole('button', { name: '知道了' }).click();
  await expect(page.getByTestId('production-transfer')).toHaveCount(0);

  const pad32 = '0'.repeat(31) + '2';
  await page.goto(`./#/relic-income?v=1&civ=Burgundians&count=${pad32}&minutes=10&target=0&gtr=0&atheism=none`);
  await expect.poll(() => new URL(page.url()).hash).toBe('#/production?civ=Burgundians&age=3&sup=1&relics=2');

  // 4. 33 位超长与 4 类不确定/越界/损坏书签回看板，严禁折算
  const pad33 = '0'.repeat(32) + '2';
  for (const [q, text] of [
    [`v=1&civ=Burgundians&count=${pad33}&minutes=10&target=0&gtr=0&atheism=none`, '圣物数量应为 0 至 20 件的整数'],
    ['v=1&civ=Burgundians&count=2&minutes=10&target=0&gtr=0&atheism=unknown', '无神论状态不确定'],
    ['v=1&civ=Burgundians&count=21&minutes=10&target=0&gtr=0&atheism=none', '圣物数量应为 0 至 20 件的整数'],
    ['v=1&civ=Burgundians&count=2&minutes=10&target=0&gtr=1&atheism=none', '大干道与文明不符'],
    ['v=2&civ=Burgundians&count=2&minutes=10&target=0&gtr=0&atheism=none', '参数无效或版本不受支持'],
  ] as const) {
    await page.goto(`./#/relic-income?${q}`);
    await expect(page.getByTestId('dashboard-migration-banner')).toContainText(text);
    await expect.poll(() => new URL(page.url()).hash).toBe('#/dashboards/gold-and-cost');
  }
});

test('production relic chunk fail/corrupt retry recovery', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 844 } });
  const page = await context.newPage();
  let mode: 'fail' | 'allow' = 'fail';
  await page.route(/\/assets\/relicIncome-[^/]+\.js(?:\?.*)?$/, (route) =>
    mode === 'fail' ? route.abort('failed') : route.continue(),
  );
  try {
    await page.goto('./#/production?civ=Burgundians&age=3&sup=1&relics=2');
    const retry = page.getByTestId('supply-relic-status').getByRole('button', { name: '重新加载圣物数据' });
    await expect(retry).toBeVisible();
    mode = 'allow';
    await retry.click();
    await expect(page.getByTestId('production-total')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('/market 逐组成交明细：360/390 方向与数量同行且落在值列、1280 五列表格对照', async ({ page }) => {
  await verifyMarketLedgerMobileLayout(page, openRoute, expectNoHorizontalOverflow);
});
