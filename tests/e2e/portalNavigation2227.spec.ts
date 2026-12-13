import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, hashParams, openHash, test, watchPageErrors } from './fixtures';
import type { Page } from '@playwright/test';

const WIKI_TILES = [
  { key: 'civs', h1: '文明' },
  { key: 'units', h1: '单位' },
  { key: 'buildings', h1: '建筑' },
  { key: 'techs', h1: '科技' },
  { key: 'maps', h1: '标准随机地图' },
  { key: 'bonuses', h1: '文明加成' },
] as const;

async function scrollToTarget(page: Page, target: number) {
  return page.evaluate((y) => {
    window.scrollTo(0, y);
    return window.scrollY;
  }, target);
}

async function searchPaladin(page: Page, open: () => Promise<void>) {
  await open();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const input = dialog.locator('input');
  await expect(input).toBeVisible();
  await input.fill('游侠');
  await expect(dialog.locator('[role="option"]').first()).toContainText('游侠');
  await input.press('Enter');
  await expect(page).toHaveURL(/#\/unit\/569(?:[?#]|$)/);
  await expect(dialog).toHaveCount(0);
  const heading = page.locator('main h1').filter({ hasText: '游侠' }).first();
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused({ timeout: 5_000 });
}

async function expectSearchReturn(page: Page, url: RegExp, triggerSelector: string, scrollY?: number) {
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect(page.locator(triggerSelector).first()).toBeFocused({ timeout: 4_000 });
  await expect(page.getByRole('dialog', { name: '全局搜索', exact: true })).toHaveCount(0);
  if (scrollY !== undefined) await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 3_000 }).toBe(scrollY);
}

async function sourceSearchRoundTrip(
  page: Page,
  source: { hash: string; ready: string; scroll?: number; viewport: { width: number; height: number }; url: RegExp; trigger: string },
) {
  await openHash(page, source.hash, { ready: source.ready, viewport: source.viewport });
  const actualY = await scrollToTarget(page, source.scroll ?? 0);
  await searchPaladin(page, async () => page.locator('header.topbar .searchbtn').click());
  await expectSearchReturn(page, source.url, source.trigger, source.scroll === undefined ? undefined : actualY);
}

test('新版首页三主项、热词与百科六格在三种宽度双主题下零溢出且首屏完整', async ({ page }) => {
  test.setTimeout(120_000);
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
      { width: 360, height: 844 },
    ]) {
      await openHash(page, '/', { ready: '#home [data-testid="home-catalog"]', viewport, theme, waitFonts: true });
      if (viewport.width > 900) await expect(page.locator('a.home-bento-card')).toHaveCount(2);
      else await expect(page.locator('.home-mobile-task')).toHaveCount(3);
      const report = await page.locator('#home').evaluate((root, width) => {
        const rect = (selector: string) => [...root.querySelectorAll(selector)].map((el) => el.getBoundingClientRect());
        return {
          tasks: rect('.home-mobile-task').map((r) => ({ bottom: r.bottom, height: r.height, width: r.width })),
          desktopTasks: rect('a.home-bento-card').length,
          chips: rect('.home-hot-chip').map((r) => r.height),
          searchHeight: root.querySelector('.home-search-bar')?.getBoundingClientRect().height ?? 0,
          width,
        };
      }, viewport.width);
      const label = `${theme}-${viewport.width}`;
      expect(report.searchHeight, label).toBeGreaterThanOrEqual(44);
      expect(report.chips, label).toHaveLength(4);
      expect(Math.min(...report.chips), label).toBeGreaterThanOrEqual(44);
      if (viewport.width <= 900) {
        expect(report.tasks, label).toHaveLength(3);
        expect(Math.min(...report.tasks.map((task) => task.height)), label).toBeGreaterThanOrEqual(44);
        expect(Math.max(...report.tasks.map((task) => task.bottom)), label).toBeLessThanOrEqual(viewport.height);
      } else expect(report.desktopTasks, label).toBe(2);
      await expectNoHorizontalOverflow(page, label);
    }
  }
});

test('首页百科六格逐一直达对应目录，外卡标题说明与留白不跳转', async ({ page }) => {
  await openHash(page, '/', { ready: '.home-wiki-tile', viewport: { width: 1280, height: 900 } });
  const homeHash = new URL(page.url()).hash;
  await page.locator('.home-wiki-head h2').click();
  expect(new URL(page.url()).hash).toBe(homeHash);
  await page.locator('.home-wiki-head p').click();
  expect(new URL(page.url()).hash).toBe(homeHash);
  for (const tile of WIKI_TILES) {
    await page.goto('./#/');
    const link = page.locator(`.home-wiki-tile[data-k="${tile.key}"]`);
    await expect(link.locator('.num')).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`#/${tile.key}(?:[?#]|$)`));
    await expect(page.locator('main h1').first()).toHaveText(tile.h1);
  }
});

test('桌面临界宽顶栏不挤压三主项且版本入口保持可见', async ({ page, openHash: openRoute }) => {
  await openRoute('/production', { ready: 'main h1', viewport: { width: 1280, height: 900 } });
  for (const width of [901, 1020, 1021, 1160, 1161, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('header.topbar nav.mainnav')).toBeVisible();
    const report = await page.evaluate(() => {
      const bar = document.querySelector('header.topbar')!;
      const direct = [
        ...document.querySelectorAll<HTMLElement>('nav.mainnav a[data-t="sandbox"], nav.mainnav a[data-t="duel"], nav.mainnav a[data-t="formations"]'),
      ];
      const controls = document.querySelector('.topbar-controls')!.getBoundingClientRect();
      return {
        barOverflow: bar.scrollWidth - bar.clientWidth,
        labels: direct.map((el) => ({ text: el.textContent?.trim(), right: el.getBoundingClientRect().right, width: el.getBoundingClientRect().width })),
        controlsRight: controls.right,
        versionVisible: Boolean(document.querySelector('header.topbar .topbar-ver')?.getClientRects().length),
      };
    });
    expect(report.barOverflow, String(width)).toBeLessThanOrEqual(1);
    expect(report.labels.map((item) => item.text)).toEqual(['沙盘', '单位 PK', '阵容推荐']);
    expect(
      report.labels.every((item) => item.width > 40 && item.right <= width + 1),
      String(width),
    ).toBe(true);
    expect(report.controlsRight, String(width)).toBeLessThanOrEqual(width + 1);
    expect(report.versionVisible, String(width)).toBe(true);
    await expectNoHorizontalOverflow(page, String(width));
  }
});

test('移动抽屉顺序、锁滚、键盘循环、搜索互斥与跨断点迁焦', async ({ page, openHash: openRoute }) => {
  await openRoute('/formations', { ready: '[data-testid="formations-page"]', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  const nav = page.getByRole('dialog', { name: '主导航', exact: true });
  await expect(nav).toBeVisible();
  await expect(nav.locator('.drawer-close')).toBeFocused();
  await expect(nav.locator('.drawer-quick-item')).toHaveText(['沙盘', '单位 PK', '阵容推荐', '生产与费用', '科技模拟器', '1v1 数据看板']);
  const order = await nav
    .locator('.ngroup')
    .evaluate((group) =>
      [...group.children].map((el) => (el.classList.contains('nav-group-label') ? `label:${el.textContent?.trim()}` : el.textContent?.trim())).filter(Boolean),
    );
  expect(order.indexOf('首页')).toBeLessThan(order.indexOf('label:百科目录'));
  expect(order.indexOf('label:常用工具')).toBeLessThan(order.indexOf('首页'));
  expect(order.indexOf('label:百科目录')).toBeLessThan(order.indexOf('label:更多工具'));
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');

  const focusables = nav.locator('a[href], summary, button:not([disabled])');
  const last = focusables.last();
  await last.focus();
  await page.keyboard.press('Tab');
  await expect(nav.locator('.drawer-close')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(last).toBeFocused();

  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
  await expect(nav).toHaveCount(0);
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  await expect(dialog).toBeVisible();
  expect(await page.locator('.nav-backdrop').count()).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: '菜单', exact: true }).click();
  await expect(nav).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(nav).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('visible');
  await expect(page.locator('header.topbar nav.mainnav a[data-t="formations"]')).toBeFocused();
});

test('aria-current 在首页、详情、直达、工具与关于数据唯一准确，未知页零误标', async ({ page, openHash: openRoute }) => {
  const cases = [
    { hash: '/', ready: '#home', selector: 'header.topbar nav.mainnav a[data-t="home"]' },
    { hash: '/civ/Franks', ready: 'main h1', selector: '#wiki-menu a[href="#/civs"]' },
    { hash: '/formations', ready: '[data-testid="formations-page"]', selector: 'header.topbar nav.mainnav a[data-t="formations"]' },
    { hash: '/production', ready: 'main h1', selector: '#tools-menu a[href="#/production"]' },
  ] as const;
  for (const item of cases) {
    await openRoute(item.hash, { ready: item.ready, viewport: { width: 1280, height: 900 } });
    await expect(page.locator(item.selector)).toHaveAttribute('aria-current', 'page');
    expect(await page.locator('header.topbar [aria-current="page"]').count()).toBe(1);
  }
  await openRoute('/about-data', { ready: '#about-data .src-table', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('header.topbar .topbar-ver')).toHaveAttribute('aria-current', 'page');
  await openRoute('/about-data', { ready: '#about-data .src-table', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  await expect(page.locator('nav.mainnav .drawer-data-link')).toHaveAttribute('aria-current', 'page');
  expect(await page.locator('nav.mainnav [aria-current="page"]').count()).toBe(1);
  await page.keyboard.press('Escape');

  await openRoute('/civ/%ZZ/extra/unknown', { ready: '.not-found-page', viewport: { width: 1280, height: 900 } });
  expect(await page.locator('header.topbar [aria-current="page"]').count()).toBe(0);
});

test('首页中央、热词与快捷键搜索进详情落主标题，后退精准回原入口', async ({ page }) => {
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const scenarios = [
      { name: 'central', open: async () => page.locator('[data-search-trigger="home-search"]').click(), trigger: '[data-search-trigger="home-search"]' },
      { name: 'hot', open: async () => page.locator('[data-search-hot="游侠"]').click(), trigger: '[data-search-hot="游侠"]' },
      { name: 'hotkey', open: async () => page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K'), trigger: 'header.topbar .searchbtn' },
    ] as const;
    for (const scenario of scenarios) {
      await openHash(page, '/', { ready: '#home', viewport });
      await searchPaladin(page, scenario.open);
      await expectSearchReturn(page, /#\/$/, scenario.trigger, 0);
    }
  }
});

test('单位 PK、阵容多路线与已生成沙盘后退恢复地址、内容、滚位和顶栏入口焦点', async ({ page }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await sourceSearchRoundTrip(page, {
      hash: '/duel?a=569.Franks.4.c&b=359.Bulgarians.4.c&m=n&na=17&nb=27',
      ready: '#duel-res',
      scroll: 498,
      viewport,
      url: /#\/duel\?/,
      trigger: 'header.topbar .searchbtn',
    });
    await sourceSearchRoundTrip(page, {
      hash: '/formations?civ=Franks&route=franks-heavy-mounted-crossbow-light-cav',
      ready: '[data-testid="formation-route-panel"]',
      scroll: viewport.width === 1280 ? 208 : 498,
      viewport,
      url: /#\/formations\?civ=Franks&route=franks-heavy-mounted-crossbow-light-cav/,
      trigger: 'header.topbar .searchbtn',
    });
    await expect(page.locator('#formation-tab-franks-heavy-mounted-crossbow-light-cav')).toHaveAttribute('aria-selected', 'true');
    await sourceSearchRoundTrip(page, {
      hash: '/sandbox?v=1&civ=Franks&bld=101%3A1%2C104%3A1&tech=14%2C202&prod=83%3A109%3A1%2C38%3A101%3A1%2C125%3A104%3A1&hz=25',
      ready: '.cbo-result',
      scroll: 498,
      viewport,
      url: /#\/sandbox\?/,
      trigger: 'header.topbar .searchbtn',
    });
    await expect(page.locator('.cbo-result')).toBeVisible();
    expect(hashParams(page).get('civ')).toBe('Franks');
    expect(hashParams(page).get('hz')).toBe('25');
  }
});

test('阵容单路线、无路线与无效路线 POP 恢复早停且不拖强制超时', async ({ page }) => {
  test.setTimeout(150_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await sourceSearchRoundTrip(page, {
      hash: '/formations?civ=Goths&route=goths-huskarl-halberdier',
      ready: '[data-testid="formation-route-panel"]',
      scroll: 240,
      viewport,
      url: /#\/formations\?civ=Goths&route=goths-huskarl-halberdier/,
      trigger: 'header.topbar .searchbtn',
    });
    expect(await page.locator('[role="tablist"]').count()).toBe(0);
  }
  for (const item of [
    { hash: '/formations?civ=Franks', ready: '[data-testid="formation-route-panel"]', url: /#\/formations\?civ=Franks/ },
    { hash: '/formations?civ=Franks&route=nonexistent', ready: '[data-testid="formations-invalid-route"]', url: /#\/formations\?civ=Franks&route=nonexistent/ },
  ]) {
    await openHash(page, item.hash, { ready: item.ready, viewport: { width: 1280, height: 900 } });
    await searchPaladin(page, async () => page.locator('header.topbar .searchbtn').click());
    const started = Date.now();
    await page.goBack();
    await expect(page).toHaveURL(item.url);
    await expect(page.locator('header.topbar .searchbtn')).toBeFocused({ timeout: 3_000 });
    expect(Date.now() - started).toBeLessThan(3_000);
    if (item.ready.includes('invalid')) await expect(page.locator('[data-testid="formations-invalid-route"]')).toBeVisible();
    else await expect(page.locator('[data-testid="formation-route-panel"]')).toBeVisible();
  }
});

test.describe('全局搜索懒加载异常验收', () => {
  test.use({ allowConsoleErrors: true });

  test('搜索冷加载分包边界、L1/L2 失败重试、输入节点零重建与 Axe 合规', async ({ page }) => {
    test.setTimeout(120_000);
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.goto('./#/');
    await expect(page.locator('#home')).toBeVisible();
    expect(requested.filter((url) => /CommandPalette-[^/]+\.js/.test(url))).toHaveLength(0);
    expect(requested.filter((url) => /core-[^/]+\.js/.test(url))).toHaveLength(0);
    await page.locator('[data-search-trigger="home-search"]').click();
    await expect(page.getByRole('dialog', { name: '全局搜索', exact: true }).getByRole('option')).toHaveCount(6);
    expect(requested.filter((url) => /core-[^/]+\.js/.test(url))).toHaveLength(0);
    await page.keyboard.press('Escape');

    let blockPalette = true;
    await page.unrouteAll();
    await page.route('**/assets/CommandPalette-*.js', async (route) => {
      if (blockPalette) await route.abort();
      else await route.continue();
    });
    await page.reload();
    await expect(page.locator('#home')).toBeVisible();
    await page.locator('[data-search-trigger="home-search"]').click();
    const input = page.locator('.cmdk input');
    await input.evaluate((el) => {
      (el as HTMLInputElement & { __probe?: string }).__probe = 'persist';
    });
    await input.fill('paladin');
    await expect(page.locator('.cmdk-error[role="alert"]')).toContainText('搜索面板加载失败');
    expect(await input.getAttribute('role')).toBeNull();
    expect(await input.inputValue()).toBe('paladin');
    expect((await new AxeBuilder({ page }).include('.cmdk').analyze()).violations).toEqual([]);
    blockPalette = false;
    await page.locator('.cmdk-retry').click();
    await expect(page.locator('.cmdk [role="option"]').first()).toBeVisible({ timeout: 10_000 });
    expect(await input.evaluate((el) => (el as HTMLInputElement & { __probe?: string }).__probe)).toBe('persist');
    await page.keyboard.press('Escape');
    await page.unrouteAll();

    let blockCore = true;
    await page.route('**/assets/core-*.js', async (route) => {
      if (blockCore) await route.abort();
      else await route.continue();
    });
    await page.reload();
    await expect(page.locator('#home')).toBeVisible();
    await page.locator('[data-search-trigger="home-search"]').click();
    await input.fill('游侠');
    await expect(page.locator('.cmdk-error[role="alert"]')).toContainText('搜索资料加载失败');
    blockCore = false;
    await page.locator('.cmdk-retry').click();
    await expect(page.locator('.cmdk [role="option"]').first()).toContainText('游侠');
  });
});

test('IME 合成 Enter 不误跳、短视口壳层可用、存储受限主题可切换且畸形路径安全渲染', async ({ page }) => {
  await openHash(page, '/', { ready: '#home', viewport: { width: 390, height: 354 } });
  await page.locator('[data-search-trigger="home-search"]').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const input = dialog.locator('input');
  await expect(input).toBeVisible();
  await expect(dialog.locator('.cmdk-close')).toBeVisible();
  await expect(dialog.locator('[role="option"]').first()).toBeVisible();
  const shellBox = await dialog.boundingBox();
  const firstOptionBox = await dialog.locator('[role="option"]').first().boundingBox();
  expect(shellBox?.width).toBe(374);
  expect(firstOptionBox?.height).toBeGreaterThanOrEqual(58);
  await input.fill('游侠');
  await expect(dialog.locator('[role="option"]').first()).toContainText('游侠');
  const before = page.url();
  await input.evaluate((el) => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }));
  });
  expect(page.url()).toBe(before);
  await input.evaluate((el) => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/unit\/569/);

  await page.addInitScript(() => {
    const throwing = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    Object.defineProperty(window.localStorage, 'setItem', { value: throwing });
  });
  await page.goto('./#/');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  await page.getByRole('radio', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const assertNoErrors = watchPageErrors(page);
  await page.goto('./#/civ/%ZZ/extra/unknown');
  await expect(page.locator('.not-found-page')).toBeVisible();
  await expect(page.locator('.not-found-path')).toContainText('%ZZ');
  await expect(page.locator('footer a[data-t="feedback"]')).toHaveAttribute('href', /issues\/new/);
  assertNoErrors();
});
