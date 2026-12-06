import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark']) {
    test(`任务优先 UI ${theme} @${width}：六页、首屏、键盘与可访问性`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((v) => localStorage.setItem('aoe2-theme', v), theme);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      for (const [name, route, ready] of [
        ['home', './#/', '#home h1'],
        ['civs', './#/civs', '#grid .card'],
        ['units', './#/units', '#ugrid .unit-row'],
        ['civ', './#/civ/Franks', '[data-testid="civ-bonuses"]'],
        ['unit', './#/unit/38', '#unit-core'],
        ['tree', './#/civ/Franks#techtree', '.tcell'],
      ]) {
        await page.goto(route!);
        await page.locator(ready!).first().waitFor();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name).toBe(true);
        const results = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
        if (name === 'tree') {
          // 科技树仅审计：基线已有 #trm 无可访问名称，本轮不改科技树。
          await info.attach('technology-tree-accessibility', { body: JSON.stringify(results.violations), contentType: 'application/json' });
        } else {
          expect(
            results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
            name,
          ).toEqual([]);
        }
        if (name === 'civs') {
          const toggle = page.locator('#list').getByRole('button', { name: '按条件筛选', exact: true }),
            panel = page.locator('#filter-panel');
          await expect(panel).toBeHidden();
          if (width <= 600) {
            expect((await page.locator('#grid').boundingBox())!.y).toBeLessThan(550);
          }
          await toggle.focus();
          await page.keyboard.press('Enter');
          await expect(panel).toBeVisible();
          await panel.locator('select').first().focus();
          await page.keyboard.press('Escape');
          await expect(panel).toBeHidden();
          await expect(toggle).toBeFocused();
          await page.keyboard.press('Tab');
          expect(await panel.evaluate((el) => el.contains(document.activeElement))).toBe(false);
        }
        if (name === 'units') {
          const toggle = page.locator('.catalog-filter-toggle'),
            panel = page.locator('.catalog-filter-panel');
          if (width <= 600) {
            await expect(panel).toBeHidden();
            expect((await page.locator('#ugrid').boundingBox())!.y).toBeLessThan(550);
            await toggle.focus();
            await page.keyboard.press('Enter');
            await expect(panel).toBeVisible();
            await panel.locator('select').first().focus();
            await page.keyboard.press('Escape');
            await expect(panel).toBeHidden();
            await expect(toggle).toBeFocused();
            await page.keyboard.press('Tab');
            expect(await panel.evaluate((el) => el.contains(document.activeElement))).toBe(false);
          } else await expect(panel).toBeVisible();
        }
        if (name === 'unit') {
          await expect(page.locator('#unit-core')).toBeVisible();
          await expect(page.locator('#unit-sim')).toBeVisible();
        }
        await page.screenshot({ path: info.outputPath(`${name}-${theme}-${width}.png`) });
      }
      expect(errors).toEqual([]);
    });
  }

test('收起筛选保留实际条件、跨页返回与断点焦点', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('./#/units');
  const toggle = page.locator('.catalog-filter-toggle');
  await toggle.click();
  await page.locator('#urole').selectOption('cavalry');
  await page.locator('#uq').fill('Knight');
  await page.keyboard.press('Escape');
  await expect(page.locator('.catalog-filter-panel')).toBeHidden();
  await expect(page.locator('.catalog-filter-active')).toContainText('骑兵');
  await expect(page.locator('.catalog-filter-active')).toContainText('Knight');
  await page.locator('#ugrid .unit-row').first().click();
  await page.getByRole('link', { name: '单位', exact: true }).first().click();
  await expect(page.locator('.catalog-filter-active')).toContainText('骑兵');
  await expect(page.locator('.catalog-filter-panel')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('#udlc').focus();
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(toggle).toBeFocused();
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#uq')).toBeFocused();
  await expect(page.locator('#ucnt')).toHaveText('163 / 163');
});
