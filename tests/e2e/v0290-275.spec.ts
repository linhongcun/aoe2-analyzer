import { expect, test } from '@playwright/test';
import civsRaw from '../../data/game/civs.json' with { type: 'json' };
import { guardPage, setTheme, THEMES, WIDTHS, wrappedNums } from './v0290-helpers';

/**
 * v0.29.0 验收（#329）B 组 #275 部分：取自 Kent Beck test/v0290-acceptance @ fd1c718 tests/e2e/v0290-B.spec.ts，断言原样未改。
 */
guardPage();

// ---------- #275 ----------
test.describe('#275 开局步骤：数字与单位不断行', () => {
  for (const theme of THEMES)
    for (const width of WIDTHS)
      test(`#/builds 目录数字不断行 ${theme} @${width}`, async ({ page }) => {
        await setTheme(page, theme);
        await page.setViewportSize({ width, height: 900 });
        await page.goto('./#/builds');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('[data-t="build-order"]').first()).toBeVisible();
        await expect(page.locator('.bo-steps')).toHaveCount(0);
        expect(await wrappedNums(page, '.bo-catalog-list')).toEqual([]);
      });

  for (const width of WIDTHS)
    test(`#/market 不再向玩家显示 .dat 的 SHA256 @${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/market');
      await expect(page.locator('main h1')).toContainText('市场');
      expect(await page.locator('main').innerText()).not.toMatch(/[0-9a-f]{64}/i);
      await expect(page.locator('main')).not.toContainText('SHA256');
      expect(await wrappedNums(page, 'main')).toEqual([]);
    });
});

/**
 * #965：详情页 h1 改为加成原文。泛称「文明名 · 文明加成 N」留在页头标签里，并且不把序号拆到下一行。
 */
test.describe('#275 文明加成详情页标题（#965 起 h1 为加成原文，泛称在标签）', () => {
  for (const width of WIDTHS)
    test(`全部加成详情页 @${width}：h1 是加成原文，泛称标签不把序号拆行`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width, height: 900 });
      const bad: string[] = [];
      let checked = 0;
      for (const c of civsRaw as { en: string; zh: string; bon: string[] }[])
        for (let i = 0; i < c.bon.length; i++) {
          await page.goto(`./#/civ/${c.en}/bonus/${i}`);
          const heading = page.locator('#bonus h1');
          const kind = page.locator('#bonus .bon-kind');
          await expect(heading).toContainText(c.bon[i]!);
          await expect(kind).toHaveText(`${c.zh} · 文明加成 ${i + 1}`);
          const lines = await kind.evaluate((el) => el.getClientRects().length);
          checked++;
          if (lines !== 1) bad.push(`#/civ/${c.en}/bonus/${i} 泛称标签占了 ${lines} 行`);
        }
      expect(checked, '防空转：225 个标题都量到').toBe(225);
      expect(bad).toEqual([]);
    });
});
