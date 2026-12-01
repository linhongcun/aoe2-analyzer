import { expect, test, type Page } from '@playwright/test';
/**
 * v0.27.0 验收（#299）。Kent 写，先失败，#264 / #266 修完后应全部通过。
 * 标「守卫」的用例现在就应通过。中文速度名称的措辞留给开发，这里只验倍率数字和按钮存在。
 */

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

// ---------- #264 加固教堂圣物 ----------
const garrisonUrl = (building: number, civ: string, age: number, army: string) =>
  `./#/building/${building}?tab=garrison&gv=2&civ=${civ}&age=${age}&army=${army}&gtechs=`;
const garrisonPanel = (page: Page) => page.getByTestId('garrison-preview');

test.describe('#264 加固教堂存放圣物加箭', () => {
  for (const [army, arrows] of [
    ['285:1:d', '1'],
    ['285:4:d', '4'],
    ['83:2:e,285:2:d', '4'],
    ['83:3:e,285:4:d', '5'],
  ] as const)
    test(`亚美尼亚城堡时代 1806 ${army} 总箭数 ${arrows}`, async ({ page }) => {
      await page.goto(garrisonUrl(1806, 'Armenians', 3, army));
      await expect(page.getByTestId('garrison-result')).toBeVisible();
      await expect(page.getByTestId('garrison-total')).toHaveText(arrows);
      await expect(garrisonPanel(page)).not.toContainText('不增加弹丸');
    });

  test('守卫：普通修道院（104）存放圣物不显示箭数', async ({ page }) => {
    await page.goto(garrisonUrl(104, 'Franks', 3, '285:2:d'));
    await expect(page.getByTestId('garrison-used')).toHaveText('2');
    await expect(page.getByTestId('garrison-total')).toHaveCount(0);
  });
});
