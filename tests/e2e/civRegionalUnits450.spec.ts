import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();
const regionalBlock = (page: Page) => page.getByTestId('civ-regional-units');
test.beforeEach(({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', (e) => messages.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error') messages.push(e.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#450 @${width} ${theme} 区域单位与文明上下文`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/civ/Franks');
      const region = regionalBlock(page);
      await expect(page.getByTestId('civ-unique-units')).toBeVisible();
      await expect(region).toBeVisible();
      await expect(region.locator('.civ-group-title b')).toHaveText('区域单位');
      const base = region.locator('a[href="#/unit/2700?civ=Franks"]');
      await expect(base).toHaveCount(1);
      await expect(base).toContainText('骑马弩兵');
      await expect(base).toContainText('含重装骑马弩兵');
      const box = await base.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect((await new AxeBuilder({ page }).include('[data-testid="civ-regional-units"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      await region.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`regional-${width}-${theme}.png`), fullPage: true });
      await base.focus();
      await expect(base).toBeFocused();
      await base.click();
      await expect(page).toHaveURL(/#\/unit\/2700\?civ=Franks$/);
      await page
        .locator('#unit-sim')
        .getByRole('button', { name: /打开科技模拟器/ })
        .click();
      await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Franks');
      await page.reload();
      await expect(page).toHaveURL(/Franks/);
      await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Franks');
      await page.goto('./#/civ/Dravidians');
      const elephants = regionalBlock(page);
      await expect(elephants.locator('a[href="#/unit/1132?civ=Dravidians"]')).toContainText('象兵');
      await expect(elephants.locator('a[href="#/unit/1132?civ=Dravidians"]')).not.toContainText('含精锐');
      await expect(elephants).not.toContainText('骑马弩兵');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const civ of ['Chinese', 'Muisca']) {
        await page.goto(`./#/civ/${civ}`);
        const units = regionalBlock(page);
        await expect(units).toBeVisible();
        if (civ === 'Chinese') {
          await expect(units.locator('a[href="#/unit/1901?civ=Chinese"]')).toContainText('火矛兵');
          await expect(units.locator('a[href="#/unit/1901?civ=Chinese"]')).toContainText('含精锐');
          await expect(units.locator('a[href="#/unit/1904?civ=Chinese"]')).toContainText('火箭推车');
          await expect(units.locator('a[href="#/unit/1904?civ=Chinese"]')).toContainText('含重型火箭推车');
          await expect(units.locator('a[href="#/unit/73?civ=Chinese"]')).toHaveCount(0);
        } else {
          await expect(units.locator('a[href="#/unit/2550?civ=Muisca"]')).toContainText('蔷琵斥候');
          await expect(units.locator('a[href="#/unit/2550?civ=Muisca"]')).toContainText('含精锐蔷琵战士');
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await units.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(`${civ}-${width}-${theme}.png`), fullPage: true });
      }
      for (const civ of ['Japanese', 'Bohemians']) {
        await page.goto(`./#/civ/${civ}`);
        await expect(page.getByTestId('civ-unique-units').getByRole('link').first()).toBeVisible();
        await expect(regionalBlock(page)).toHaveCount(0);
      }
    });

test('#503 仅展示与文明加成或独特科技有关的区域单位，并保留详情文明上下文', async ({ page }) => {
  await page.goto('./#/civ/Britons');
  await expect(page.getByTestId('civ-unique-units').getByRole('link').first()).toBeVisible();
  await expect(regionalBlock(page)).toHaveCount(0);
  await page.goto('./#/civ/Franks');
  const link = regionalBlock(page).locator('a[href="#/unit/2700?civ=Franks"]');
  await expect(link).toContainText('骑马弩兵');
  await expect(link).toContainText('含重装骑马弩兵');
  await link.click();
  await expect(page).toHaveURL(/#\/unit\/2700\?civ=Franks$/);
  await page
    .locator('#unit-sim')
    .getByRole('button', { name: /打开科技模拟器/ })
    .click();
  await expect(page.locator('#simciv')).toHaveAttribute('data-value', 'Franks');
});

test('#450 核心数据加载期间不显示无区域单位', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/(?:assets\/core-[^/]+\.js|src\/data\/core\.ts)(?:\?.*)?$/i, async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await page.goto('./#/civ/Franks', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#kit [role="status"]').first()).toHaveText('正在加载兵种与科技…');
    await expect(page.locator('#kit')).not.toContainText('本文明没有区域单位。');
    release();
    await expect(regionalBlock(page)).toContainText('骑马弩兵');
  } finally {
    release();
  }
});
