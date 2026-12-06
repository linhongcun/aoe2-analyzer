import { expect, test, type Page } from '@playwright/test';
import civs from '../../data/game/civs.json' with { type: 'json' };
import { guardPage, WIDTHS, wrappedNums } from './v0290-helpers';

/**
 * v0.29.0 验收（#329）B 组 #326 部分：取自 Kent Beck test/v0290-acceptance @ d21a0de tests/e2e/v0290-B.spec.ts。
 * #425：按维护者明确要求移除文明卡 DLC 图标，文明列表改验收图标无残留、盾徽保留及位置文字无旧缩进。
 * 数字不换行断言保持原样。#970 起科技模拟器改为结果行，费用守卫改测资源不被建筑名拆开。
 */
guardPage();

// ---------- #326 ----------
test.describe('#425 文明列表：卡片保留文明盾徽，不放资料片图标或位置评分', () => {
  for (const width of WIDTHS)
    test(`#/civs @${width}：卡片无 DLC 图标和旧缩进，文明盾徽及数字不折行保持可用`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/civs');
      const cards = page.locator('#grid .card[data-civ]');
      await expect(cards).toHaveCount(civs.length);
      await page.waitForLoadState('networkidle');
      await expect(cards.locator('img.ico[src*="/img/civs/"]')).toHaveCount(civs.length);
      await expect(cards.locator('.cdl, .dlcb, img[src*="/img/dlc/"]')).toHaveCount(0);
      await expect(cards.locator('.mini')).toHaveCount(0);
      await expect(page.getByRole('group', { name: 'DLC 快捷筛选', exact: true })).toHaveCount(0);
      expect(await wrappedNums(page, 'main')).toEqual([]);
      await page.screenshot({ path: info.outputPath(`civs-${width}.png`), fullPage: false });
    });
});

/** #1912 起 #/simulator 为直达计算工作台：科技行价格与累计研究卡资源图标不折行且不压文字。 */
async function splitCosts(page: Page) {
  return page.locator('#simwork label.simt').evaluateAll((rows) =>
    rows.flatMap((row) => {
      const price = row.querySelector('.simc');
      const link = row.querySelector('a.tlink');
      if (!price || !link) return [];
      const resources = [...price.querySelectorAll('.res')].map((el) => el.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
      const tops = resources.map((rect) => rect.top);
      const split = tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 6;
      const lr = link.getBoundingClientRect();
      const pr = price.getBoundingClientRect();
      const overlap = lr.width > 0 && pr.width > 0 && lr.left < pr.right - 1 && pr.left < lr.right - 1 && lr.top < pr.bottom - 1 && pr.top < lr.bottom - 1;
      return split || overlap ? [link.textContent?.trim() ?? 'row'] : [];
    }),
  );
}
test.describe('#1912 守卫：科技模拟器科技行价格与资源图标不折行不压文字', () => {
  for (const width of WIDTHS)
    test(`#/simulator @${width}：科技行价格资源图标同一行且不压住科技名`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/simulator');
      await expect(page.locator('#simwork .simtab')).toBeVisible();
      await expect(page.locator('#simhub .sim-row')).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      expect(await page.locator('#simwork label.simt').count(), '防空转：科技勾选行').toBeGreaterThan(5);
      expect(await splitCosts(page)).toEqual([]);
      expect(await wrappedNums(page, '#simwork')).toEqual([]);
    });
});
