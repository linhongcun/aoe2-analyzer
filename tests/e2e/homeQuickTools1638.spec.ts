import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const BENTO = [
  { key: 'civs', title: '探索文明百科', href: '#/civs' },
  { key: 'sandbox', title: '进入沙盘推演', href: '#/sandbox' },
  { key: 'duel', title: '单位 PK 模拟', href: '#/duel' },
] as const;

const QUICK = [
  { key: 'units', title: '单位百科', href: '#/units', desc: '查属性、克制和升级路线' },
  { key: 'formations', title: '阵容推荐', href: '#/formations', desc: '按文明查配兵建议和阵容短板' },
  { key: 'production', title: '生产与费用', href: '#/production', desc: '算持续生产开销和训练总价' },
] as const;

async function openHome(page: Page, width = 1280, theme: 'light' | 'dark' = 'light', height = 800) {
  await page.setViewportSize({ width, height });
  await page.goto('./#/');
  await page.evaluate((value) => localStorage.setItem('aoe2-theme', value), theme);
  await page.reload();
  await expect(page.locator('#home .home-bento-card')).toHaveCount(3);
  await expect(page.locator('#home .home-quick-card')).toHaveCount(3);
}

async function readSearchOptions(dialog: Locator) {
  return dialog.locator('[role="option"]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      title: node.querySelector('.cmdk-t b')?.textContent?.trim() ?? '',
      note: node.querySelector('.cmdk-t .note')?.textContent?.trim() ?? '',
    })),
  );
}

test('issue 2084 Bento 3+3 核心阵文案、动态数块与双宽落点', async ({ page }) => {
  test.setTimeout(120_000);
  await openHome(page);

  for (const item of BENTO) {
    const card = page.locator(`.home-bento-card[data-k="${item.key}"]`);
    await expect(card).toHaveAttribute('href', item.href);
    await expect(card.locator('h2')).toHaveText(item.title);
  }
  await expect(page.locator('.home-bento-dark .home-bento-stat')).toHaveCount(4);
  await expect(page.locator('.home-bento-dark .home-bento-stat dt')).toHaveText(['文明', '单位', '科技', '建筑']);

  for (const item of QUICK) {
    const card = page.locator(`.home-quick-card[data-k="${item.key}"]`);
    await expect(card).toHaveAttribute('href', item.href);
    await expect(card.locator('.home-quick-title')).toHaveText(item.title);
    await expect(card.locator('.home-quick-desc')).toHaveText(item.desc);
  }

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await openHome(page, viewport.width, 'light', viewport.height);
    for (const item of [...BENTO, ...QUICK]) {
      await page.goto('./#/');
      await page.locator(`[data-k="${item.key}"]`).click();
      await expect(page).toHaveURL(new RegExp(`#/${item.key}`));
    }
  }
});

test('issue 2084 Bento 区域多宽双主题几何、热区与 WCAG AA', async ({ page }) => {
  test.setTimeout(180_000);
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
      { width: 360, height: 844 },
    ]) {
      await openHome(page, viewport.width, theme, viewport.height);
      const report = await page.locator('.home-bento-wrap').evaluate((root) => {
        const cards = [...root.querySelectorAll<HTMLElement>('.home-bento-card, .home-quick-card')].map((card) => {
          const r = card.getBoundingClientRect();
          return { width: r.width, height: r.height, overflowX: card.scrollWidth > card.clientWidth + 1 };
        });
        return {
          cards,
          noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth,
        };
      });
      const label = `${theme} ${viewport.width}x${viewport.height}`;
      expect(report.noHorizontalOverflow, label).toBe(true);
      expect(report.cards, label).toHaveLength(6);
      expect(
        report.cards.every((c) => c.width >= 44 && c.height >= 44 && !c.overflowX),
        label,
      ).toBe(true);

      const axe = await new AxeBuilder({ page }).include('.home-bento-wrap').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(axe.violations, label).toEqual([]);
    }
  }
});

test('issue 2084 首页搜索条触发全局搜索空态 6 项直达零回归', async ({ page }) => {
  await openHome(page);
  await page.locator('.home-search-bar').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const input = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  await expect(input).toBeVisible();
  const quickOptions = await readSearchOptions(dialog);
  expect(quickOptions.map((item) => item.title)).toEqual(['沙盘', '单位 PK', '生产与费用', '科技模拟器', '阵容推荐', '文明']);
  expect(quickOptions.find((item) => item.title === '生产与费用')?.note).toBe('查看生产供给、训练费用和跨文明训练对照。');
  expect(quickOptions.find((item) => item.title === '阵容推荐')?.note).toBe('按文明查看配兵建议、核心短板和测算入口');
});
