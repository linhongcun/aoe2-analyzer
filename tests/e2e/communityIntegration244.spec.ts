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


test('#244 无效施工与回血配置给出告警且不计算', async ({ page }) => {
  await page.goto('./#/construction?broken=1');
  await expect(page.getByTestId('construction-page').getByRole('alert').first()).toBeVisible();
  await page.goto('./#/garrison-healing?broken=1');
  await expect(page.getByTestId('garrison-healing-page')).toBeVisible();
  await expect(page.getByTestId('garrison-healing-page').getByRole('alert').first()).toBeVisible();
});
