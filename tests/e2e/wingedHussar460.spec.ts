import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (e) => list.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error') list.push(e.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#460 @${width} ${theme} 两文明翼骑兵归区域单位`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/civ/Poles');
      const unique = page.getByTestId('civ-unique-units');
      const regional = page.getByTestId('civ-regional-units');
      const link = regional.locator('a[href="#/unit/1707?civ=Poles"]');
      await expect(link).toHaveCount(1);
      await expect(link).toContainText('波兰翼骑兵');
      await expect(unique.locator('a[href^="#/unit/1707"]')).toHaveCount(0);
      await expect(unique.getByRole('link').first()).toBeVisible();
      await expect(regional).not.toContainText('本文明没有区域单位。');
      const box = await link.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect((await new AxeBuilder({ page }).include('[data-testid="civ-regional-units"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      await regional.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`Poles-${width}-${theme}.png`), fullPage: true });
      await link.focus();
      await expect(link).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      await page.goto('./#/civ/Lithuanians');
      await expect(unique.getByRole('link').first()).toBeVisible();
      await expect(unique.locator('a[href^="#/unit/1707"]')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

test('#460 单位筛选、详情与文明时代上下文', async ({ page }) => {
  await page.goto('./#/units');
  await page.locator('#uq').fill('波兰翼骑兵');
  await page.locator('#units').getByRole('group', { name: '单位类别', exact: true }).locator('button[data-v="RegionalUnit"]').click();
  await expect(page.locator('#ugrid [data-unit-id="1707"]')).toBeVisible();
  await page.locator('#units').getByRole('group', { name: '单位类别', exact: true }).locator('button[data-v="UniqueUnit"]').click();
  await expect(page.locator('#ugrid [data-unit-id="1707"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '没有符合条件的单位' })).toBeVisible();
  await page.goto('./#/civ/Poles');
  await page.getByTestId('civ-regional-units').locator('a[href="#/unit/1707?civ=Poles"]').click();
  await expect(page.locator('.ud-tags')).toContainText('区域单位');
  await expect(page.locator('.ud-tags')).not.toContainText('独特单位');
  await page
    .locator('#unit-sim')
    .getByRole('button', { name: /打开科技模拟器/ })
    .click();
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Poles');
  await expect(page.locator('#simage')).toHaveAttribute('data-value', '4');
  await page.reload();
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Poles');
  await expect(page.locator('#simage')).toHaveAttribute('data-value', '4');

  await page.goto('./#/unit/1707?civ=Lithuanians');
  await expect(page.locator('.ud-tags')).toContainText('区域单位');
  await expect(page.locator('.ud-tags')).not.toContainText('独特单位');
  await page
    .locator('#unit-sim')
    .getByRole('button', { name: /打开科技模拟器/ })
    .click();
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Lithuanians');
  await expect(page.locator('#simage')).toHaveAttribute('data-value', '4');
  await page.reload();
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Lithuanians');
  await expect(page.locator('#simage')).toHaveAttribute('data-value', '4');
});
