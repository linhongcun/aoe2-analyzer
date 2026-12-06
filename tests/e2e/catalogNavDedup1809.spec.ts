import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import civRows from '../../data/game/civs.json' with { type: 'json' };

const expectedCivs = civRows.length;
const expectedBonuses = (civRows as { bon?: unknown[]; tb?: unknown }[]).reduce((total, civ) => total + (civ.bon?.length ?? 0) + (civ.tb ? 1 : 0), 0);

const routes = [
  { path: '/civs', title: '文明', ready: '#grid .card[data-civ]', context: true },
  { path: '/units', title: '单位', ready: '#ugrid [data-unit-id]', context: false },
  { path: '/buildings', title: '建筑', ready: '#bgrid [data-building-id]', context: false },
  { path: '/techs', title: '科技', ready: '#tgrid [data-tech-id]', context: false },
  { path: '/maps', title: '标准随机地图', ready: '#map-list button', context: false },
  { path: '/bonuses', title: '文明加成', ready: '#blist li', context: true },
] as const;
const viewports = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
  { width: 360, height: 760 },
] as const;

const errorsByPage = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  errorsByPage.set(page, errors);
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
});
test.afterEach(({ page }) => {
  expect(errorsByPage.get(page)).toEqual([]);
});

async function settle(page: Page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function openCatalog(page: Page, route: (typeof routes)[number]) {
  await page.goto(`./#${route.path}`);
  await expect(page.locator('.cat-banner h1')).toHaveText(route.title);
  await expect(page.locator(route.ready).first()).toBeAttached();
}

async function openDirectory(page: Page, route: (typeof routes)[number], width: number) {
  await openCatalog(page, route);
  if (route.path === '/maps' && width <= 899) {
    await expect(page.getByRole('button', { name: '返回目录', exact: true })).toBeHidden();
    await expect(page.locator('#map-list')).toBeVisible();
  }
}

async function expectContextLinkUsable(page: Page, label: string, count: string) {
  const link = page.locator('.cat-context-link');
  await expect(link).toHaveCount(1);
  await expect(link).toContainText(label);
  await expect(link.locator('.cat-context-count')).toHaveText(count);
  await expect(link.locator('.cat-context-count')).toHaveClass(/num/);
  await expect(link.locator('.cat-context-count')).toHaveClass(/nw/);
  const box = await link.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  const hit = await link.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return target === el || el.contains(target);
  });
  expect(hit).toBe(true);
  const lines = await link.locator('.cat-context-count').evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  expect(lines).toBe(1);
  return link;
}

for (const viewport of viewports) {
  test(`issue 1809 AC01 六个百科目录无重复切换条与死文案 @${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const route of routes) {
      await openDirectory(page, route, viewport.width);
      await expect(page.locator('nav.cat-tabs'), route.path).toHaveCount(0);
      await expect(page.locator('.cat-tab-count'), route.path).toHaveCount(0);
      await expect(page.locator('[aria-label="百科目录"]'), route.path).toHaveCount(0);
      await expect(page.locator('main'), route.path).not.toContainText('目录数据快照');
      await expect(page.locator('.cat-banner-metric strong'), route.path).toBeVisible();
      await expect(page.locator('.cat-context-link'), route.path).toHaveCount(route.context ? 1 : 0);
    }
  });
}

for (const viewport of viewports) {
  test(`issue 1809 AC03 文明与加成双向动态计数互链可点且单行 @${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openCatalog(page, routes[0]);
    const toBonuses = await expectContextLinkUsable(page, '按文明加成反查', `${expectedBonuses} 条`);
    await expect(toBonuses).toHaveAttribute('href', '#/bonuses');
    await expect(toBonuses.locator('.cat-context-icon')).toBeVisible();
    await expect(toBonuses.locator('.cat-context-arrow')).toBeVisible();
    await toBonuses.click();
    await expect(page).toHaveURL(/#\/bonuses$/);

    await expect(page.locator('#bonuses h1')).toHaveText('文明加成');
    const toCivs = await expectContextLinkUsable(page, '浏览全部文明', `${expectedCivs} 个`);
    await expect(toCivs).toHaveAttribute('href', '#/civs');
    await expect(toCivs.locator('.cat-context-icon')).toBeVisible();
    await expect(toCivs.locator('.cat-context-arrow')).toBeVisible();
    await toCivs.click();
    await expect(page).toHaveURL(/#\/civs$/);
    await expect(page.locator('#list h1')).toHaveText('文明');

    if (viewport.width === 1280) {
      const link = page.locator('.cat-context-link');
      await page.locator('a.fbbtn').first().focus();
      await page.keyboard.press('Tab');
      await expect(link).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#\/bonuses$/);
    }
  });
}

test('issue 1809 AC02 工具菜单与全局搜索保留文明加成入口', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openCatalog(page, routes[5]);
  await page.getByRole('button', { name: '工具', exact: true }).click();
  const menuLink = page.locator('#tools-menu a[href="#/bonuses"]');
  await expect(menuLink).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const input = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  await expect(input).toBeFocused();
  await input.fill('文明加成');
  await expect(dialog.getByRole('option').first()).toContainText('文明加成');
  await input.press('Enter');
  await expect(page).toHaveURL(/#\/bonuses$/);
  await expect(dialog).toHaveCount(0);
});

test('issue 1809 AC04 精简文案、窄屏并排、吸顶对齐与地图详情态', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openCatalog(page, routes[5]);
  const note = page.locator('.cat-banner .lhead .note');
  await expect(note).toHaveText('按文明分组浏览全部文明与团队加成；1v1 下团队加成对本方常驻生效。');
  await expect(note).not.toContainText('56 个文明的');

  for (const viewport of [viewports[1], viewports[2]]) {
    await page.setViewportSize(viewport);
    await openCatalog(page, routes[5]);
    const geometry = await page.evaluate(() => {
      const read = (selector: string) => {
        const rect = document.querySelector(selector)!.getBoundingClientRect();
        return { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left };
      };
      return { icon: read('.cat-icon'), copy: read('.cat-title-copy'), metric: read('.cat-banner-metric'), link: read('.cat-context-link') };
    });
    expect(Math.abs(geometry.copy.top - geometry.icon.top), `${viewport.width} 顶对齐`).toBeLessThanOrEqual(4);
    expect(geometry.copy.left + 1, `${viewport.width} 并排`).toBeGreaterThanOrEqual(geometry.icon.right);
    expect(geometry.metric.bottom, `${viewport.width} 指标在互链上方`).toBeLessThanOrEqual(geometry.link.top + 1);
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await openCatalog(page, routes[5]);
  await page.evaluate(() => window.scrollTo(0, 3000));
  await settle(page);
  const wideSticky = await page.evaluate(() => {
    const header = document.querySelector('header.topbar')!.getBoundingClientRect();
    const filter = document.querySelector('.bon-filter')!.getBoundingClientRect();
    const link = document.querySelector('.cat-context-link')!.getBoundingClientRect();
    return { diff: Math.abs(filter.top - header.bottom), linkBottom: link.bottom, headerBottom: header.bottom };
  });
  expect(wideSticky.diff).toBeLessThanOrEqual(1);
  expect(wideSticky.linkBottom).toBeLessThanOrEqual(wideSticky.headerBottom + 1);

  await page.setViewportSize({ width: 390, height: 844 });
  await openCatalog(page, routes[5]);
  await page.evaluate(() => window.scrollTo(0, 3000));
  await settle(page);
  const narrowSticky = await page.evaluate(() => {
    const header = document.querySelector('header.topbar')!.getBoundingClientRect();
    const filter = document.querySelector('.bon-filter-main')!.getBoundingClientRect();
    const link = document.querySelector('.cat-context-link')!.getBoundingClientRect();
    return { diff: Math.abs(filter.top - header.bottom), linkBottom: link.bottom, headerBottom: header.bottom };
  });
  expect(narrowSticky.diff).toBeLessThanOrEqual(1);
  expect(narrowSticky.linkBottom).toBeLessThanOrEqual(narrowSticky.headerBottom + 1);

  await page.goto('./#/maps?map=arabia');
  await expect(page.locator('#map-details')).toBeVisible();
  await expect(page.locator('.cat-banner .crumbs')).toBeVisible();
  await expect(page.locator('.cat-banner-main')).toBeHidden();
  await expect(page.locator('.cat-banner-side')).toBeHidden();
  await expect(page.locator('.cat-banner-art')).toBeHidden();
  await expect(page.locator('.cat-toolbar-slot')).toBeHidden();
  await page.getByRole('button', { name: '返回目录', exact: true }).click();
  await expect(page.locator('.cat-banner-main')).toBeVisible();
  await expect(page.locator('.cat-banner-metric')).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`issue 1809 AC05 六页三宽 ${theme} 零溢出零报错且关键页 Axe 合规`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      for (const route of routes) {
        await openDirectory(page, route, viewport.width);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${theme} ${viewport.width} ${route.path}`).toBe(true);
        if (viewport.width !== 360 && (route.path === '/civs' || route.path === '/bonuses' || route.path === '/maps')) {
          const axe = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
          expect(axe.violations, `${theme} ${viewport.width} ${route.path}`).toEqual([]);
        }
      }
    }
  });
}
