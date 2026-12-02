import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const CORE = [
  ['civs', '文明', '浏览文明', '#/civs'],
  ['units', '单位', '查阅单位', '#/units'],
  ['production', '生产与费用', '开始核算', '#/production'],
  ['compare', '文明对比', '开始对比', '#/compare'],
] as const;

async function openHome(page: Page, width = 1280, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
  await page.goto('./#/');
  await expect(page.locator('#home .home-core-card')).toHaveCount(4);
}

test('Issue 1638 核心 01-04 卡单源准确、逐一可达且 Hero 次 CTA 直达单位 PK', async ({ page }) => {
  await openHome(page);
  const cards = page.locator('#home .home-core-card');
  await expect(cards).toHaveCount(4);
  for (const [index, [key, label, action, href]] of CORE.entries()) {
    const card = cards.nth(index);
    await expect(card).toHaveAttribute('data-k', key);
    await expect(card).toHaveAttribute('href', href);
    await expect(card).toContainText(label);
    await expect(card).toContainText(action);
    await expect(card.locator('.home-core-no')).toHaveText(`0${index + 1}`);
  }
  await expect(page.locator('.home-core-count')).toHaveText([/\d+ 个文明/, /\d+ 组单位/]);
  for (const [index, [, , , href]] of CORE.entries()) {
    await page.goto('./#/');
    await cards.nth(index).click();
    await expect(page).toHaveURL(new RegExp(`${href.replace('/', '\\/')}(?:\\?.*)?$`));
  }
  await page.goto('./#/');
  await page.getByRole('link', { name: /单位 PK 模拟/ }).click();
  await expect(page).toHaveURL(/#\/duel$/);
});

test('Issue 1638 桌面、窄桌面与手机几何：响应式列数、热区、防折行与零重叠', async ({ page }) => {
  for (const [width, columns] of [
    [1280, 4],
    [960, 2],
    [360, 1],
  ] as const) {
    await openHome(page, width);
    const metrics = await page.locator('#home .home-core-card').evaluateAll((cards) =>
      cards.map((card) => {
        const rect = card.getBoundingClientRect();
        return { x: Math.round(rect.left), y: Math.round(rect.top), width: rect.width, height: rect.height, overflow: card.scrollWidth > card.clientWidth + 1 };
      }),
    );
    expect(new Set(metrics.map((item) => item.y)).size).toBeLessThanOrEqual(width === 360 ? 4 : 2);
    const firstRow = metrics.filter((item) => item.y === metrics[0]!.y);
    expect(firstRow).toHaveLength(columns);
    expect(metrics.every((item) => item.height >= 44 && !item.overflow)).toBe(true);
    expect(await page.locator('#home .home-core-card .num').evaluateAll((items) =>
      items.every((item) => {
        const range = document.createRange();
        range.selectNodeContents(item);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size <= 1;
      }),
    )).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`Issue 1638 ${theme} 主题核心卡 WCAG AA 与语义`, async ({ page }) => {
    await openHome(page, 1280, theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const axe = await new AxeBuilder({ page }).include('.home-core').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(axe.violations).toEqual([]);
  });
}

test('Issue 1638 键盘焦点环、hover 态与 prefers-reduced-motion', async ({ page }) => {
  await openHome(page);
  const first = page.locator('#home .home-core-card').first();
  await first.focus();
  await expect(first).toBeFocused();
  const focused = await first.evaluate((el) => ({ outline: getComputedStyle(el).outlineWidth, shadow: getComputedStyle(el).boxShadow }));
  expect(focused.outline !== '0px' || focused.shadow !== 'none').toBe(true);
  const before = await first.evaluate((el) => getComputedStyle(el).borderColor);
  await first.hover();
  const after = await first.evaluate((el) => getComputedStyle(el).borderColor);
  expect(after).not.toBe(before);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('#home .home-core-card')).toHaveCount(4);
  const duration = await first.evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(parseFloat(duration)).toBeLessThanOrEqual(0.01);
});
