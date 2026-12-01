import { expect, test, type Page } from '@playwright/test';

const messages = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  messages.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(messages.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});


test('#244 对局助手的城堡入口与原四类防守分区独立', async ({ page }) => {
  await page.goto('./#/matchup?rush=towers');
  const early = page.getByRole('region', { name: '可按当前文明核对的练习', exact: true });
  const rushGroup = early.getByRole('radiogroup', { name: '对手打法', exact: true });
  await expect(rushGroup).toHaveCount(1);
  await expect(rushGroup.getByRole('radio', { name: '塔爆', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(early).toContainText('不模拟打塔');
  await page.getByRole('link', { name: '城堡前置：按当前局面查看应对' }).click();
  await expect(page.getByTestId('castle-defense-page')).toBeVisible();
  await page.goBack();
  await expect(rushGroup.getByRole('radio', { name: '塔爆', exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('#244 无效施工与回血配置给出告警且不计算', async ({ page }) => {
  await page.goto('./#/construction?broken=1');
  await expect(page.getByTestId('construction-page').getByRole('alert').first()).toBeVisible();
  await page.goto('./#/garrison-healing?broken=1');
  await expect(page.getByTestId('garrison-healing-page')).toBeVisible();
  await expect(page.getByTestId('garrison-healing-page').getByRole('alert').first()).toBeVisible();
});
