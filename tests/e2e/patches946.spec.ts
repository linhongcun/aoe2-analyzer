import { expect, test } from '@playwright/test';

test('#946 实体历史继续可读，历史条目不再链接到版本页', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto('./#/unit/24');
  await expect(page.locator('#unit-history')).toBeVisible();
  await expect(page.locator('#unit-history [data-testid="entity-history"]')).toBeVisible();
  await expect(page.locator('#unit-history').getByRole('link', { name: /seicing\.com/ })).toHaveAttribute('href', /seicing\.com\/html\/aoe2\//);
  await expect(page.locator('#unit-history a[href^="#/patches/"]')).toHaveCount(0);

  await page.goto('./#/building/84?tab=history');
  await expect(page.locator('#building-history')).toBeVisible();
  await expect(page.locator('#building-history [data-testid="entity-history"]')).toBeVisible();
  await expect(page.locator('#building-history').getByRole('link', { name: /seicing\.com/ })).toHaveAttribute('href', /seicing\.com\/html\/aoe2\//);
  await expect(page.locator('#building-history a[href^="#/patches/"]')).toHaveCount(0);

  await page.goto('./#/civ/Franks?tab=history');
  await expect(page.getByTestId('civ-patches')).toBeVisible();
  await expect(page.getByTestId('civ-patches').getByTestId('entity-history')).toBeVisible();
  await expect(page.getByTestId('civ-patches').getByRole('link', { name: /seicing\.com/ })).toHaveAttribute('href', /seicing\.com\/html\/aoe2\//);
  await expect(page.getByTestId('civ-patches').locator('a[href^="#/patches/"]')).toHaveCount(0);

  await page.goto('./#/tech/22?tab=history');
  await expect(page.locator('#tech-history')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '更新历史', exact: true })).toHaveCount(0);
  await page.goto('./#/tech/716?tab=history');
  await expect(page.getByRole('heading', { name: /补给/ }).first()).toBeVisible();
  await expect(page.getByText('历史档案，当前数据目录未收录')).toBeVisible();
  expect(errors).toEqual([]);
});
