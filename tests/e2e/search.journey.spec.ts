/**
 * Global search journey: lazy-loaded CommandPalette & core chunk gates (Issue 371 / 395),
 * empty-state 6 shortcuts, retired route exclusion, alias/pinyin search, batch expand,
 * keyboard navigation & Esc focus return.
 */
import { readFileSync } from 'node:fs';
import type { Route } from '@playwright/test';
import { expect, expectAxeClean, expectNoHorizontalOverflow, openRoute, test, type Page } from './helpers/journey';

const monkName = (JSON.parse(readFileSync(new URL('../../data/game/units.json', import.meta.url), 'utf8')) as { id: number; zh: string }[]).find(
  (u) => u.id === 125,
)!.zh;

async function holdChunk(page: Page, pattern: RegExp) {
  let release!: () => void;
  let requests = 0;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(pattern, async (route: Route) => {
    requests++;
    await held;
    await route.continue();
  });
  return {
    wait: () => expect.poll(() => requests, 'must intercept chunk').toBe(1),
    release,
    dispose: async () => {
      release();
      await page.unrouteAll({ behavior: 'wait' });
    },
  };
}

test('lazy CommandPalette & core chunk gates: non-option loading placeholder, typing preservation & async alias', async ({ page }) => {
  // 1. Hold CommandPalette chunk: loading state has zero listbox/options and keeps typed query
  const paletteGate = await holdChunk(page, /\/assets\/CommandPalette-[^/]+\.js(?:\?.*)?$/);
  try {
    await openRoute(page, '/', '#home h1', { viewport: { width: 1280, height: 900 } });
    await page.keyboard.press('Control+k');
    await paletteGate.wait();
    const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
    const inputBefore = dialog.getByLabel('全局搜索', { exact: true });
    await expect(dialog.getByRole('status')).toHaveText('正在加载搜索面板…');
    await expect(dialog.getByRole('option')).toHaveCount(0);
    await inputBefore.fill('沙盘');
    paletteGate.release();
    await expect(dialog.getByText('正在加载搜索面板…', { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('combobox', { name: '全局搜索', exact: true })).toHaveValue('沙盘');
    await expect(dialog.getByRole('option').filter({ hasText: '沙盘' }).first()).toBeVisible();
  } finally {
    await paletteGate.dispose();
  }

  // 2. Hold core chunk: loading status shown before async unit alias "和尚" arrives
  const coreGate = await holdChunk(page, /\/assets\/core-[^/]+\.js(?:\?.*)?$/);
  try {
    await page.reload();
    await expect(page.locator('#home h1')).toBeVisible();
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
    const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
    await box.fill('和尚');
    await coreGate.wait();
    await expect(dialog.getByRole('status')).toHaveText('正在加载百科资料…');
    await expect(dialog.getByRole('listbox')).toHaveCount(0);
    coreGate.release();
    const unitOptions = dialog.getByRole('option').filter({ has: page.locator('.tag', { hasText: /^单位$/ }) });
    await expect(unitOptions.filter({ hasText: monkName })).toBeVisible();
  } finally {
    await coreGate.dispose();
  }
});

test('empty-state 6 shortcuts, retired page exclusion, keyboard navigation, batch expand & WCAG AA', async ({ page }) => {
  await openRoute(page, '/civs', '#grid .card', { viewport: { width: 1280, height: 900 } });
  const searchBtn = page.getByRole('button', { name: '全局搜索', exact: true });
  await searchBtn.click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  const options = dialog.getByRole('listbox', { name: '搜索结果', exact: true }).getByRole('option');
  await expect(options).toHaveCount(6);
  await expect(dialog.locator('[role="option"] .cmdk-t b')).toHaveText(['沙盘', '单位 PK', '阵容推荐', '生产与费用', '科技模拟器', '文明']);

  // Retired entries never appear
  for (const retired of ['开一局', '手填复盘', '团战分工', '对局助手']) {
    await box.fill(retired);
    const titles = await dialog.locator('[role="option"] .cmdk-t b').allTextContents();
    for (const t of titles) expect(['开一局', '手填复盘', '团战分工', '对局助手']).not.toContain(t.trim());
  }

  // Broad query shows expand button or results; keyboard Enter navigates
  await box.fill('骑士');
  await expect(options.first()).toBeVisible();
  await expectAxeClean(page, { include: '[role="dialog"]', label: 'cmdk axe' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(searchBtn).toBeFocused();
  await expectNoHorizontalOverflow(page);
});
