import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const TASKS = [
  { key: 'sandbox', title: '沙盘', href: '#/sandbox', desc: '选择文明和地图，推演开局步骤与经济曲线。' },
  { key: 'duel', title: '单位 PK', href: '#/duel', desc: '配置对战双方，比较伤害并查看战斗回放。' },
] as const;

const QUICK = [
  { key: 'formations', title: '阵容推荐', href: '#/formations', desc: '选择我方文明，查看配兵建议。' },
  { key: 'production', title: '生产与费用', href: '#/production', desc: '估算持续生产开销和训练总价。' },
] as const;

const WIKI_KEYS = ['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses'] as const;

async function openHome(page: Page, width = 1280, theme: 'light' | 'dark' = 'light', height = 800) {
  await page.setViewportSize({ width, height });
  await page.goto('./#/');
  await page.evaluate((value) => localStorage.setItem('aoe2-theme', value), theme);
  await page.reload();
  await expect(page.locator('#home')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function readSearchOptions(dialog: Locator) {
  return dialog.locator('[role="option"]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      title: node.querySelector('.cmdk-t b')?.textContent?.trim() ?? '',
      note: node.querySelector('.cmdk-t .note')?.textContent?.trim() ?? '',
    })),
  );
}

test('新版首页百科六格、核心任务文案与双宽落点', async ({ page }) => {
  test.setTimeout(120_000);
  await openHome(page);

  await expect(page.locator('.home-wiki-card')).toHaveCount(1);
  await expect(page.locator('.home-wiki-card h2')).toHaveText('探索百科');
  await expect(page.locator('.home-wiki-card')).not.toHaveAttribute('href', /./);
  await expect(page.locator('.home-wiki-tile')).toHaveCount(6);
  for (const key of WIKI_KEYS) await expect(page.locator(`.home-wiki-tile[data-k="${key}"]`)).toHaveCount(1);

  for (const item of TASKS) {
    const card = page.locator(`.home-bento-card[data-k="${item.key}"]`);
    await expect(card).toHaveAttribute('href', item.href);
    await expect(card.locator('h2')).toHaveText(item.title);
    await expect(card.locator('.home-task-copy p')).toHaveText(item.desc);
  }
  for (const item of QUICK) {
    const card = page.locator(`.home-quick-card[data-k="${item.key}"]`);
    await expect(card).toHaveAttribute('href', item.href);
    await expect(card.locator('.home-task-title')).toHaveText(item.title);
    await expect(card.locator('.home-task-desc')).toHaveText(item.desc);
  }

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await openHome(page, viewport.width, 'light', viewport.height);
    const keys = ['sandbox', 'duel', 'formations', 'production', ...WIKI_KEYS] as const;
    for (const key of keys) {
      await page.goto('./#/');
      await page.locator(`[data-k="${key}"]`).first().click();
      await expect(page).toHaveURL(new RegExp(`#/${key}`));
    }
  }
});

test('新版首页多宽双主题几何、热区、首屏任务与 WCAG AA', async ({ page }) => {
  test.setTimeout(180_000);
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
      { width: 360, height: 844 },
    ]) {
      await openHome(page, viewport.width, theme, viewport.height);
      const report = await page.locator('#home').evaluate((root) => {
        const visible = (el: Element) => el.getClientRects().length > 0;
        const cards = [...root.querySelectorAll<HTMLElement>('.home-mobile-task, .home-wiki-tile, .home-quick-card, a.home-bento-card')]
          .filter(visible)
          .map((card) => {
            const r = card.getBoundingClientRect();
            return { width: r.width, height: r.height, bottom: r.bottom, overflowX: card.scrollWidth > card.clientWidth + 1 };
          });
        const search = root.querySelector('.home-search-bar')?.getBoundingClientRect();
        const chips = [...root.querySelectorAll('.home-hot-chip')].map((chip) => chip.getBoundingClientRect().height);
        const tasks = [...root.querySelectorAll('.home-mobile-task')].map((task) => task.getBoundingClientRect().bottom);
        const titleStyle = getComputedStyle(root.querySelector('.home-hero h1')!);
        return {
          cards,
          chips,
          searchHeight: search?.height ?? 0,
          searchWidth: search?.width ?? 0,
          tasks,
          titleFontSize: Number.parseFloat(titleStyle.fontSize),
          titleFontWeight: Number.parseInt(titleStyle.fontWeight, 10),
          noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth,
        };
      });
      const label = `${theme} ${viewport.width}x${viewport.height}`;
      expect(report.noHorizontalOverflow, label).toBe(true);
      expect(report.cards.length, label).toBeGreaterThan(0);
      expect(
        report.cards.every((c) => c.width >= 44 && c.height >= 44 && !c.overflowX),
        label,
      ).toBe(true);
      expect(report.searchHeight, label).toBeGreaterThanOrEqual(viewport.width > 900 ? 54 : 50);
      expect(report.searchWidth, label).toBeLessThanOrEqual(viewport.width > 900 ? 560 : viewport.width);
      expect(report.titleFontSize, label).toBe(viewport.width > 900 ? 56 : viewport.width > 600 ? 42 : 38);
      expect(report.titleFontWeight, label).toBe(900);
      expect(Math.min(...report.chips), label).toBeGreaterThanOrEqual(44);
      if (viewport.width <= 900) {
        expect(report.tasks, label).toHaveLength(3);
        expect(Math.max(...report.tasks), label).toBeLessThanOrEqual(viewport.height);
      }

      const axe = await new AxeBuilder({ page }).include('#home').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(axe.violations, label).toEqual([]);
    }
  }
});

test('首页搜索条触发全局搜索空态 6 项直达零回归', async ({ page }) => {
  await openHome(page);
  await page.locator('.home-search-bar').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const input = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  await expect(input).toBeVisible();
  const shellBox = await dialog.boundingBox();
  const firstOptionBox = await dialog.locator('[role="option"]').first().boundingBox();
  expect(shellBox?.width).toBe(660);
  expect(firstOptionBox?.height).toBeGreaterThanOrEqual(58);
  const quickOptions = await readSearchOptions(dialog);
  expect(quickOptions.map((item) => item.title)).toEqual(['沙盘', '单位 PK', '阵容推荐', '生产与费用', '科技模拟器', '文明']);
  expect(quickOptions.find((item) => item.title === '生产与费用')?.note).toBe('查看生产供给、训练费用和跨文明训练对照。');
  expect(quickOptions.find((item) => item.title === '阵容推荐')?.note).toBe('按文明查看配兵建议、核心短板和测算入口');
});
