import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

type OptionalModule = '区域单位' | '独特建筑' | '区域建筑';
const optional: readonly OptionalModule[] = ['区域单位', '独特建筑', '区域建筑'];

function moduleLocator(page: Page, title: OptionalModule) {
  if (title === '区域单位') return page.getByTestId('civ-regional-units');
  return page.locator('#kit .sideblk').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
}

const errors = new WeakMap<Page, string[]>();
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

async function checkModules(page: Page, wanted: readonly OptionalModule[]) {
  // Unique units is rendered only after the shared core is ready: negative checks cannot pass on a loading shell.
  await expect(page.getByTestId('civ-unique-units').getByRole('link').first()).toBeVisible();
  for (const title of optional) {
    const loc = moduleLocator(page, title);
    await expect(loc).toHaveCount(wanted.includes(title) ? 1 : 0);
    if (wanted.includes(title)) expect(await loc.getByRole('link').count()).toBeGreaterThan(0);
  }
  await expect(page.locator('#kit')).not.toContainText(/本文明没有(?:区域单位|独特建筑|区域建筑)/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#465 @${width} ${theme} 无内容模块不占位`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      for (const [civ, wanted] of [
        ['Japanese', [] as const],
        ['Bulgarians', ['独特建筑'] as const],
        ['Armenians', ['区域单位', '区域建筑'] as const],
        ['Poles', ['区域单位', '独特建筑'] as const],
      ] as const) {
        await page.goto(`./#/civ/${civ}`);
        await checkModules(page, wanted);
        if (civ === 'Bulgarians') await expect(moduleLocator(page, '独特建筑').getByRole('link', { name: '营垒', exact: true })).toBeVisible();
        if (civ === 'Poles') await expect(moduleLocator(page, '区域单位').locator('a[href="#/unit/1707?civ=Poles"]')).toContainText('波兰翼骑兵');
        if (civ === 'Japanese' || civ === 'Poles') {
          await page.locator('#kit').scrollIntoViewIfNeeded();
          await page.screenshot({ path: info.outputPath(`${civ}-${width}-${theme}.png`), fullPage: true });
          expect((await new AxeBuilder({ page }).include('#kit').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
        }
      }
      await page.reload();
      await checkModules(page, ['区域单位', '独特建筑']);
      await page.evaluate(() => {
        location.hash = '/civ/Japanese';
      });
      await checkModules(page, []);
      await page.evaluate(() => {
        location.hash = '/civ/Armenians';
      });
      await checkModules(page, ['区域单位', '区域建筑']);
    });

test('#465 未就绪时保留加载提示，就绪后空模块整块移除', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/(?:assets\/core-[^/]+\.js|src\/data\/core\.ts)(?:\?.*)?$/i, async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await page.goto('./#/civ/Japanese', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#kit [role="status"]').first()).toHaveText('正在加载兵种与科技…');
    await expect(moduleLocator(page, '独特建筑').getByRole('status')).toHaveText('正在加载独特建筑…');
    await expect(moduleLocator(page, '区域建筑').getByRole('status')).toHaveText('正在加载区域建筑…');
    release();
    await checkModules(page, []);
  } finally {
    release();
  }
});
