import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const panel = (page: Page) => page.locator('[data-accuracy=panel]');
const ballistics = (page: Page) => page.getByRole('region', { name: '准确度与弹道学', exact: true });

async function numbersStay(scope: Locator) {
  const tokens = await scope.evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: { text: string; lines: number }[] = [];
    let node: Node | null;
    while ((node = walker.nextNode())) {
      for (const match of (node.textContent ?? '').matchAll(/\d+(?:\.\d+)?/g)) {
        const range = document.createRange();
        range.setStart(node, match.index ?? 0);
        range.setEnd(node, (match.index ?? 0) + match[0].length);
        found.push({ text: match[0], lines: range.getClientRects().length });
      }
    }
    return found;
  });
  expect(tokens.length).toBeGreaterThan(0);
  for (const token of tokens) expect(token.lines, token.text).toBe(1);
}

test('#746/#1816 远程准确度紧凑行、弹道学二分与隐藏边界', async ({ page }) => {
  await page.goto('./#/unit/4');
  await expect(page.locator('#unit h1')).toContainText('步弓手');
  const note = panel(page);
  await expect(note.locator('[data-accuracy=percent]')).toHaveText('80%');
  await expect(note).toContainText('受弹道学影响');
  await expect(note.locator('[data-accuracy=ballistics]')).toHaveAttribute('data-ballistics-applicable', 'true');
  await expect(note.locator('[data-accuracy=ballistics]')).toHaveAttribute('href', '#/tech/93');
  await expect(note).not.toContainText('落点散布');
  await expect(note).not.toContainText('查看单位 PK 模型边界');

  for (const id of [38, 879, 2705, 2706]) {
    await page.goto('./#/unit/' + id);
    await expect(page.locator('[data-trait=accuracy]')).toHaveCount(0);
  }

  await page.goto('./#/unit/331');
  await expect(page.locator('#unit h1')).toContainText('巨型投石机');
  await expect(panel(page).locator('[data-accuracy=percent]')).toHaveText('92%');
  await expect(panel(page)).toContainText('（打包记录）');
  await expect(panel(page).locator('[data-accuracy=ballistics]')).toHaveAttribute('data-ballistics-applicable', 'false');
  await expect(panel(page)).toContainText('不受大学弹道学影响');
  await expect(panel(page).locator('a[data-accuracy=ballistics]')).toHaveCount(0);

  await page.goto('./#/unit/1001');
  await expect(panel(page).locator('[data-accuracy=percent]')).toHaveText('0%');
  await expect(panel(page)).toContainText('目录 0% 不表示打不中，主弹照常命中主目标。');
  await expect(panel(page).locator('[data-accuracy=ballistics]')).toHaveAttribute('data-ballistics-applicable', 'false');

  await page.goto('./#/unit/1911');
  await expect(panel(page).locator('[data-accuracy=percent]')).toHaveText('0%');
  await expect(panel(page)).toContainText('目录 0% 不表示打不中，主弹照常命中主目标。');
  await expect(panel(page).locator('[data-accuracy=ballistics]')).toHaveAttribute('data-ballistics-applicable', 'true');
  await panel(page).locator('[data-accuracy=ballistics]').click();
  await expect(page).toHaveURL(/#\/tech\/93$/);

  await page.goto('./#/unit/1980');
  await expect(panel(page).locator('[data-accuracy=percent]')).toHaveText('0%');
  await expect(panel(page).locator('[data-accuracy=ballistics]')).toHaveAttribute('data-ballistics-applicable', 'true');

  for (const route of ['./#/unit/125', './#/unit/775?civ=Spanish', './#/unit/13']) {
    await page.goto(route);
    await expect(page.locator('[data-trait=accuracy]')).toHaveCount(0);
    await expect(page.locator('#unit-notes a[href="#/tech/93"]')).toHaveCount(0);
  }
});

test('#746 弹道学页独立边界说明保持不变', async ({ page }) => {
  await page.goto('./#/tech/93');
  await expect(page.locator('#tech h1')).toContainText('弹道学');
  await expect(page.locator('#tech')).toContainText('对移动目标的射击准确度更高');
  const section = ballistics(page);
  await expect(section).toContainText('弹道学跟踪移动目标，站内未量化');
  await expect(section).toContainText('目录准确度是单位页上的百分比，进入单位 PK 的期望命中');
  await expect(section).toContainText('单位 PK 未模拟弹道和走位');
  await expect(section).toContainText('量化预判待确认');
  await expect(section.locator('[data-ballistics=track]')).toHaveAttribute('data-ballistics-rules', '0');
  await expect(section.locator('[data-ballistics=track]')).toHaveAttribute('data-ballistics-eco', '0');
  const model = section.getByRole('link', { name: '查看单位 PK 模型边界', exact: true });
  await expect(model).toHaveAttribute('href', '#/duel#duel-model');
  await model.click();
  await expect(page).toHaveURL(/#\/duel\?.*#duel-model$/);
  await expect(page.locator('#duel-model')).toBeInViewport();
  await page.goto('./#/tech/101');
  await expect(ballistics(page)).toHaveCount(0);
});

for (const width of [360, 390, 1280])
  for (const theme of ['light', 'dark'] as const)
    test(`#746/#1816 紧凑准确度行 ${width}-${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto('./#/unit/4');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const note = panel(page);
      await expect(note.locator('[data-accuracy=percent]')).toHaveText('80%');
      await numbersStay(note);
      const linkBox = await note.locator('[data-accuracy=ballistics]').boundingBox();
      expect(linkBox!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 1280 && theme === 'light')
        expect((await new AxeBuilder({ page }).include('[data-accuracy=panel]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      expect(errors, errors.join('\n')).toEqual([]);
    });
