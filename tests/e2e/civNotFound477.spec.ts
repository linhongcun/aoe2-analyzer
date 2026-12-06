import { expect, test } from '@playwright/test';

test('#477 缺目录文明走历史身份回退，真实文明仍打开', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/civ/Tartars');
  await expect(page.getByRole('heading', { name: '找不到该页' })).toBeVisible();
  await expect(page.getByText('这个地址没有对应的页面，请检查链接，或通过全局搜索查找内容。')).toBeVisible();
  await expect(page.getByRole('heading', { name: '没找到这个文明' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '查看版本更新', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('./#/civ/Tatars');
  await expect(page.locator('main h1')).toContainText('鞑靼');
  await expect(page.getByRole('heading', { name: '找不到该页' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
