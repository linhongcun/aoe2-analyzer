import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (error) => list.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') list.push(`console.error: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) list.push(`http ${response.status()}: ${response.url()}`);
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function openCeilings(page: Page, viewport = { width: 1280, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.goto('./#/dashboard?tab=ceilings', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: '1v1 数据看板' })).toBeVisible();
  await expect(page.locator('#thresholds-range')).toBeVisible();
}

test('issue 1795 ceilings: lazy full-tech sections render without early-unlock content', async ({ page }) => {
  await openCeilings(page);
  await expect(page.getByRole('tab', { name: '满科之最' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#thresholds-range')).toContainText('谁射程最远');
  await expect(page.locator('#thresholds-dominance')).toContainText('各兵种/建筑满科第一');
  await expect(page.locator('#thresholds-early')).toHaveCount(0);
  await expect(page.locator('.ceil-anchor-grid button')).toHaveCount(2);
  await expect(page.locator('.ceil-anchor-grid button').nth(0)).toContainText('谁射程最远');
  await expect(page.locator('.ceil-anchor-grid button').nth(1)).toContainText('各兵种满科第一');
});

test('issue 1795 ceilings: range filters, merged-line note, expansion and action links work', async ({ page }) => {
  await openCeilings(page);
  const range = page.locator('#thresholds-range');
  await expect(range).toContainText('巨型投石机');
  await expect(range).toContainText('按兵线合并');
  await range.getByRole('button', { name: '城堡', exact: true }).click();
  await expect(range).toContainText('当前按兵线合并');
  await range.getByRole('button', { name: /^海军/ }).click();
  await expect(range).toContainText('战船');
  await range.getByLabel('显示同兵线低阶形态').check();
  await expect(range).toContainText('当前展开');
  await expect(range.getByRole('link', { name: '满科模拟' }).first()).toHaveAttribute('href', /tab=sim/);
  await expect(range.getByRole('link', { name: /单挑 PK/ }).first()).toHaveAttribute('href', /duel/);
});

test('issue 1795 ceilings: dominance category and metric filters switch dense table content', async ({ page }) => {
  await openCeilings(page);
  const dominance = page.locator('#thresholds-dominance');
  await expect(dominance).toContainText('253 项');
  await expect(dominance).toContainText('劲弩手');
  await dominance.getByRole('button', { name: '海军单位', exact: true }).click();
  await expect(dominance).toContainText('渔船');
  await dominance.locator('select.ceil-select').selectOption({ label: '训练' });
  await expect(dominance).toContainText('训练最快');
  await dominance.getByRole('button', { name: '建筑', exact: true }).click();
  await expect(dominance).toContainText('城堡');
});

test('issue 1795 ceilings: 390px cards keep range and dominance content readable', async ({ page }) => {
  await openCeilings(page, { width: 390, height: 844 });
  await expect(page.locator('#thresholds-range')).toContainText('巨型投石机');
  await expect(page.locator('#thresholds-dominance')).toContainText('劲弩手');
  await expect(page.locator('#thresholds-range .ceil-range-list')).toBeVisible();
});
