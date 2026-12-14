import { existsSync, readFileSync } from 'node:fs';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, test, watchPageErrors } from './fixtures';
import { ALL, HOME_QUICK_SECTIONS } from '../../src/shared/nav/sections';

const PINS = JSON.parse(
  readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'),
) as typeof import('../../data/sources/data_sources.json');
const DATA_VERSION = `DE ${PINS.patch.build}（${PINS.patch.date}）`;
const CHUNK_RELOAD_KEY = 'aoe2-chunk-reload';

test('桌面导航与双下拉菜单：百科 6 项 + 直达 3 项 + 工具 3 组 9 项去重、键盘导航与覆盖首页全量入口', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home [data-testid="home-catalog"]', viewport: { width: 1280, height: 900 } });
  const home = page.locator('#home');
  await expect(home.locator('.home-group-title')).toHaveText(['战斗模拟', '经济与建造', '资料与数据']);

  const wikiTrigger = page.getByRole('button', { name: '百科', exact: true });
  const wikiPanel = page.locator('#wiki-menu');
  await wikiTrigger.click();
  await expect(wikiPanel).toBeVisible();
  await expect(wikiPanel.getByRole('link')).toHaveCount(6);
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const clickWithNewTabModifier = async (locator: ReturnType<typeof page.locator>) => {
    const popupPromise = page
      .context()
      .waitForEvent('page', { timeout: 800 })
      .catch(() => null);
    const before = page.url();
    await locator.click({ modifiers: [modifier] });
    const popup = await popupPromise;
    if (popup) await popup.close();
    expect(page.url()).toBe(before);
  };
  await clickWithNewTabModifier(wikiPanel.locator('a[href="#/civs"]'));
  await expect(wikiPanel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(wikiPanel).toBeHidden();
  await expect(wikiTrigger).toBeFocused();

  const trigger = page.getByRole('button', { name: '工具', exact: true });
  const panel = page.locator('#tools-menu');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.tools-group-name')).toHaveText(['战斗模拟', '经济与建造', '资料与数据']);
  await expect(panel.locator('details')).toHaveCount(0);
  await expect(panel.getByRole('link')).toHaveCount(9);
  await expect(panel.locator('a[href="#/civs"]')).toHaveCount(0);
  await expect(panel.locator('a[href="#/sandbox"]')).toHaveCount(0);
  await expect(panel.locator('a[href="#/duel"]')).toHaveCount(0);
  await expect(panel.locator('a[href="#/bonuses"]')).toHaveCount(0);
  await expect(panel.locator('a[href="#/formations"]')).toHaveCount(0);

  // Ctrl/⌘ 点击保留浏览器新标签默认行为，导航拦截只接管普通主键点击
  await clickWithNewTabModifier(panel.locator('a[href="#/production"]'));
  await expect(panel).toBeVisible();
  await trigger.focus();

  // 顶栏（百科 6 + 直达 3 + 工具 9）并集完整覆盖首页全部活跃模块
  const homeHrefs = await home
    .locator('a[href^="#/"]')
    .evaluateAll((links) => [...new Set(links.map((l) => l.getAttribute('href')).filter((h) => h && h !== '#/about-data'))].sort());
  const navHrefs = await page
    .locator('nav.mainnav a:not(.drawer-data-link):not(.drawer-repo-link)')
    .evaluateAll((links) => [...new Set(links.map((l) => l.getAttribute('href')).filter((h) => h && h !== '#/'))].sort());
  expect(navHrefs).toEqual(homeHrefs);

  // 键盘导航、Esc 回焦与移出收起
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(panel.getByRole('link').last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(panel.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(panel.getByRole('link').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(panel.getByRole('link').last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel).toBeHidden();
});

test('移动抽屉（360px）：只展开当前组、两态外观切换、3×2 常用工具、唯一 aria-current 与 Esc 回焦', async ({ page, openHash }) => {
  await openHash('/siege', { ready: 'main h1', viewport: { width: 360, height: 900 } });
  const menuBtn = page.getByRole('button', { name: '菜单', exact: true });
  await menuBtn.click();
  const nav = page.getByRole('dialog', { name: '主导航', exact: true });
  await expect(nav).toBeVisible();
  expect(await nav.evaluate((el) => el.scrollHeight)).toBeLessThan(1500);
  await expect(nav.locator('.drawer-quick a')).toHaveCount(6);

  // /siege 仅展开第 1 组「战斗模拟」，且唯一 aria-current 落在组内
  const groups = page.locator('#tools-menu > details');
  await expect(groups).toHaveCount(2);
  await expect(groups.nth(0)).toHaveJSProperty('open', true);
  await expect(groups.nth(1)).toHaveJSProperty('open', false);
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(groups.nth(0).locator('a[href="#/siege"]')).toHaveAttribute('aria-current', 'page');

  // 外观切换立即可见并生效（两态直切）
  const appearance = page.getByRole('radiogroup', { name: '外观', exact: true });
  await expect(appearance).toBeInViewport();
  await expect(appearance.getByRole('radio')).toHaveCount(2);
  await appearance.getByRole('radio', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // 键盘展开第 2 组且不重复上方百科项
  const economy = groups.nth(1);
  await economy.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(economy).toHaveJSProperty('open', true);
  await expect(economy.getByRole('link', { name: '市场买卖', exact: true })).toBeVisible();
  for (const href of ['#/civs', '#/units', '#/buildings', '#/techs', '#/maps', '#/bonuses']) {
    await expect(page.locator(`#tools-menu a[href="${href}"]`)).toHaveCount(0);
  }
  await expectNoHorizontalOverflow(page);
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(menuBtn).toBeFocused();

  // /formations 已升格常用工具：唯一 aria-current 落在快捷区，更多工具战斗模拟余 2 项且不自动展开。
  await openHash('/formations', { ready: '[data-testid="formations-page"]', viewport: { width: 360, height: 900 } });
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  await expect(nav).toBeVisible();
  await expect(groups.nth(0)).toHaveJSProperty('open', false);
  await expect(groups.nth(1)).toHaveJSProperty('open', false);
  await expect(groups.nth(0).locator('summary')).toContainText('余 2 项');
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(nav.locator('.drawer-quick a[href="#/formations"]')).toHaveAttribute('aria-current', 'page');
  const drawerPopupPromise = page
    .context()
    .waitForEvent('page', { timeout: 800 })
    .catch(() => null);
  await nav.locator('.drawer-quick a[href="#/formations"]').click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
  const drawerPopup = await drawerPopupPromise;
  if (drawerPopup) await drawerPopup.close();
  await expect(nav).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();

  // /garrison-healing 仍在更多工具内，战斗模拟组展开且恰为 2 项。
  await openHash('/garrison-healing', { ready: 'main h1', viewport: { width: 360, height: 900 } });
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  await expect(groups.nth(0)).toHaveJSProperty('open', true);
  await expect(groups.nth(1)).toHaveJSProperty('open', false);
  await expect(groups.nth(0).getByRole('link')).toHaveCount(2);
  await expect(groups.nth(0).locator('a[href="#/garrison-healing"]')).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
});

test('Skip Link、壳层反馈兄弟结构与页脚/抽屉数据版本可读性', async ({ page, openHash }) => {
  await openHash('/market?tab=1', { ready: '.market-page', viewport: { width: 390, height: 800 } });
  const skip = page.getByRole('link', { name: '跳到主内容' });
  const before = await skip.evaluate((el) => el.getBoundingClientRect().bottom);
  expect(before).toBeLessThanOrEqual(0);

  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  expect(new URL(page.url()).hash).toBe('#/market?tab=1');
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('main')).not.toHaveAttribute('tabindex');

  // 窄屏版本入口收进抽屉并包含完整版本与来源
  const footerVersion = page.locator('[data-t="footer-version"]');
  const visible = (await footerVersion.textContent())!.trim();
  await expect(page.locator('header.topbar > .verbadge')).toHaveCount(0);
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  const drawerData = page.locator('nav.mainnav .drawer-data-link');
  await expect(drawerData).toBeVisible();
  await expect(drawerData).toHaveAccessibleName(new RegExp(visible.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await expect(drawerData).toHaveAccessibleName(/来源/);

  // 桌面端 crumbs-row 兄弟反馈链、零 fbbar 残留与打印隐藏
  await openHash('/bonuses', { ready: '#blist li', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('.fbbar')).toHaveCount(0);
  const row = page.locator('main .crumbs-row').first();
  await expect(row.locator('> nav.crumbs')).toBeVisible();
  await expect(row.locator('> a.fbbtn[data-t="feedback"]')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(row.locator('> a.fbbtn[href]')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
});

test('首页居中 Hero、搜索条、热门词、百科六格与免 Tab 全显目录', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home [data-testid="home-catalog"]', viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.home-mast-art')).toHaveCount(0);
  expect(existsSync('public/img/atmosphere/home-hero.webp')).toBe(false);
  await expect(page.locator('#site-title')).toHaveText('帝国时代 II 分析器');
  await expect(page.locator('.home-ver-pill')).toContainText(`DE ${PINS.patch.build}`);
  await expect(page.locator('.home-search-bar')).toBeVisible();
  await expect(page.locator('.home-hot-chip')).toHaveText(['蒙古', '游侠', '双刃斧', '箭塔']);
  await expect(page.locator('.home-wiki-card h2')).toHaveText('探索百科');
  await expect(page.locator('.home-wiki-tile')).toHaveCount(6);
  await expect(page.locator('.home-bento-card[data-k="sandbox"]')).toHaveAttribute('href', '#/sandbox');
  await expect(page.locator('.home-bento-card[data-k="duel"]')).toHaveAttribute('href', '#/duel');
  await expect(page.locator('.home-wiki-tile .home-wiki-name')).toHaveText(['文明', '单位', '建筑', '科技', '地图', '文明加成']);
  await expect(page.locator('.home-quick-card')).toHaveCount(HOME_QUICK_SECTIONS.length);

  const catalog = page.locator('[data-testid="home-catalog"]');
  await expect(catalog.locator('.home-group')).toHaveCount(3);
  await expect(catalog.locator('.home-card')).toHaveCount(ALL.filter((section) => section.status !== 'planned').length);
  await expect(page.locator('.home-tabs')).toHaveCount(0);
  for (const retired of ['/compare', '/matchup', '/team-bonuses', '/trade-income', '/team-fit', '/team-plan', '/ladder', '/match-review']) {
    await expect(catalog.locator(`a[href="${retired}"]`)).toHaveCount(0);
  }
  await expectNoWrappedNums(page, '#home');
});

test('关于数据固定来源表与静态 SEO / OG PNG / Favicon / Sitemap 产物校验', async ({ page, request, openHash }) => {
  await openHash('/about-data', { ready: 'main .src-table', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('main')).toContainText(DATA_VERSION);
  const rows = Object.entries(PINS.sources);
  await expect(page.locator('main .src-table tbody tr')).toHaveCount(rows.length);
  for (const [k, src] of rows) {
    const cells = page.locator(`main tr[data-t="src-${k}"] td`);
    await expect(cells.nth(1)).toContainText(`${src.repo}@${src.commit.slice(0, 7)}`);
    expect((await cells.nth(2).innerText()).trim()).toBe(src.date);
  }

  // 静态路径 HTML 元数据、OG PNG、sitemap 与 favicon
  for (const [path, title] of [
    ['unit/38/', '骑士'],
    ['tech/375/', '干船坞'],
    ['civ/Franks/', '法兰克'],
    ['civ/Franks/bonus/team/', '法兰克团队加成'],
  ] as const) {
    const res = await request.get(path, { headers: { 'User-Agent': 'Mozilla/5.0 MicroMessenger' } });
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain(`<title>${title} |`);
    expect(html).toContain('property="og:image"');
    expect(html).not.toContain('http-equiv="refresh"');
  }
  const png = await (await request.get('og/civ-Franks.png')).body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  const sitemap = await (await request.get('sitemap.xml')).text();
  expect(sitemap).toContain('/unit/38/</loc>');
  expect(sitemap).not.toContain('#/');
  expect(existsSync('dist/favicon.svg')).toBe(true);
  expect(readFileSync('dist/favicon.svg', 'utf8')).toBe(readFileSync('public/favicon.svg', 'utf8'));
});

test('PK 与沙盘分享图生成、下载 PNG、复制链接与静态直达路径还原', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/duel?a=38.Franks.3&b=329.Berbers.3&m=n&na=20&nb=10', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  const before = await page.locator('.duel-win').innerText();
  await page.getByRole('button', { name: '生成分享图', exact: true }).click();
  const img = page.locator('.share-preview img');
  await expect(img).toBeVisible();
  expect(await img.evaluate((e: HTMLImageElement) => [e.naturalWidth, e.naturalHeight])).toEqual([1200, 630]);
  const shareHref = await page.getByRole('link', { name: '打开此分享链接' }).getAttribute('href');
  expect(shareHref).toContain('/duel/?');
  const dlPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: '下载 PNG' }).click();
  expect((await dlPromise).suggestedFilename()).toBe('aoe2-share.png');
  await page.goto(shareHref!);
  await expect(page.locator('.duel-win')).toHaveText(before);

  // 自由推演结果区「复制链接」与剪贴板校验
  await openHash('/sandbox?v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2', { ready: '.cbo-result' });
  await page.getByRole('button', { name: '复制链接', exact: true }).first().click();
  await expect(page.locator('.cbo-share-status')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('#/sandbox?v=1&civ=Franks');
});

test('四类详情页统一单行粘性章节栏与滚动不遮挡', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const checks: readonly [string, string, string][] = [
    ['/civ/Franks', 'nav.civ-chapters', 'nav.civ-chapters a'],
    ['/unit/1699', 'nav.ud-jump', 'nav.ud-jump button'],
    ['/building/12', 'nav.bd-jump', 'nav.bd-jump button'],
    ['/tech/3', 'nav.td-jump', 'nav.td-jump button'],
  ];
  for (const [route, navSel, itemSel] of checks) {
    await openHash(route, { ready: navSel });
    await expect(page.locator(navSel)).toHaveClass(/\bdetail-chapters\b/);
    expect(await page.locator(itemSel).count()).toBeGreaterThanOrEqual(4);
    await page.evaluate(() => window.scrollTo(0, 600));
    const ok = await page.evaluate((sel) => {
      const topbar = document.querySelector<HTMLElement>('header.topbar')!;
      const bar = document.querySelector<HTMLElement>(sel)!;
      return bar.getBoundingClientRect().top >= topbar.getBoundingClientRect().bottom - 1;
    }, navSel);
    expect(ok, `sticky top on ${route}`).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
});

test('详情纯内容卡：零装饰图层、零旧图请求与首屏露出', async ({ page, openHash }) => {
  const retiredRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/img/atmosphere/')) retiredRequests.push(request.url());
  });

  for (const route of ['/unit/77', '/unit/77?tab=sim', '/unit/74'] as const) {
    await openHash(route, { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#unit .dh-hero-content')).toBeVisible();
    await expect(page.locator('#unit .dh-hero-bg')).toHaveCount(0);
    await expect(page.locator('#unit .dh-hero-art, #unit .dh-hero-pattern, #unit .dh-hero-scrim')).toHaveCount(0);
    const coreTop = await page.locator('#unit-core').evaluate((el) => el.getBoundingClientRect().top);
    expect(coreTop, route).toBeLessThan(900);
  }
  expect(retiredRequests).toEqual([]);
});

test('详情纯内容卡：三类页边界、移动操作、上下文与形态条', async ({ page, openHash }) => {
  const desktopRoutes = [
    ['/unit/77', '#unit h1', 'nav.ud-jump'],
    ['/unit/8', '#unit h1', 'nav.ud-jump'],
    ['/building/82', '#building h1', 'nav.bd-jump'],
    ['/tech/15', '#tech h1', 'nav.td-jump'],
  ] as const;
  for (const [route, ready, navSel] of desktopRoutes) {
    await openHash(route, { ready, viewport: { width: 1280, height: 900 } });
    const gap = await page.evaluate((nav) => {
      const card = document.querySelector('.dh-hero-body')!.getBoundingClientRect();
      const chapters = document.querySelector(nav)!.getBoundingClientRect();
      return chapters.top - card.bottom;
    }, navSel);
    expect([16, 20], route).toContain(Math.round(gap));
  }

  const mobileCopyRoutes = [['/tech/15', '#tech h1']] as const;
  for (const width of [390, 360] as const) {
    for (const [route, ready, statSel] of [
      ['/unit/77', '#unit h1', '#unit .ud-hero-stats'],
      ['/building/82', '#building h1', '#building .bd-hero-stats'],
    ] as const) {
      await openHash(route, { ready, viewport: { width, height: 844 } });
      await expectNoHorizontalOverflow(page);
      await expect(page.locator(statSel)).toBeVisible();
      if (route === '/building/82') {
        await expect(page.locator('#building .bd-hero-stats button')).toHaveCount(4);
        await expect(page.locator('#building .dh-actions .detail-copy-button')).toHaveCount(0);
      }
      const crumbHit = await page
        .locator('.dh-hero-content nav.crumbs a')
        .first()
        .evaluate((link) => {
          const rect = link.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return { height: rect.height, hit: hit === link || link.contains(hit) };
        });
      expect(crumbHit.height, route).toBeGreaterThanOrEqual(44);
      expect(crumbHit.hit, route).toBe(true);
    }

    const copyXs: number[] = [];
    for (const [route, ready] of mobileCopyRoutes) {
      await openHash(route, { ready, viewport: { width, height: 844 } });
      await expectNoHorizontalOverflow(page);
      const copy = page.locator('.dh-actions .detail-copy-button').first();
      await expect(copy).toBeVisible();
      const copyBox = await copy.boundingBox();
      expect(copyBox).not.toBeNull();
      copyXs.push(copyBox!.x);
      const crumbHit = await page
        .locator('.dh-hero-content nav.crumbs a')
        .first()
        .evaluate((link) => {
          const rect = link.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return { height: rect.height, hit: hit === link || link.contains(hit) };
        });
      expect(crumbHit.height, route).toBeGreaterThanOrEqual(44);
      expect(crumbHit.hit, route).toBe(true);
    }
    if (copyXs.length >= 2) {
      expect(Math.abs(copyXs[1]! - copyXs[0]!)).toBeLessThanOrEqual(1);
    }
  }

  await openHash('/tech/15?civ=Britons', { ready: '#tech h1', viewport: { width: 1280, height: 900 } });
  const topBody = await page.evaluate(() => {
    const top = document.querySelector('.dh-hero-top')!.getBoundingClientRect();
    const body = document.querySelector('.dh-hero-body')!.getBoundingClientRect();
    return { topBottom: top.bottom, bodyTop: body.top };
  });
  expect(topBody.topBottom).toBeLessThanOrEqual(topBody.bodyTop);

  await openHash('/unit/1759', { ready: '#unit-core [data-t="unit-form-archetype-switch"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.ud-form-bar')).toHaveCount(0);
  await expect(page.locator('#unit-core [data-t="unit-form-archetype-switch"]')).toBeVisible();
  await openHash('/unit/1699', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#unit h1')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('详情纯内容卡：文明加成原画零波及隔离', async ({ page, openHash }) => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ] as const) {
    await openHash('/civ/Britons/bonus/0', { ready: '#bonus h1', viewport });
    const hero = page.locator('.bon-hero').first();
    await expect(hero).toBeVisible();
    expect(await hero.evaluate((el) => el.classList.contains('dh-hero-content'))).toBe(false);
    await expect(hero.locator('img.dh-hero-art')).toBeVisible();
    const height = await hero.evaluate((el) => el.getBoundingClientRect().height);
    if (viewport.width === 1280) expect(height).toBeLessThan(260);
  }
});

test.describe('详情纯内容卡异常态', () => {
  test.use({ allowConsoleErrors: true });

  test('旧装饰路径不存在且不作为运行时依赖请求', async ({ page, openHash }) => {
    const runtimeErrors: string[] = [];
    const retiredRequests: string[] = [];
    page.on('pageerror', (error) => runtimeErrors.push(error.message));
    page.on('request', (request) => {
      if (request.url().includes('/img/atmosphere/')) retiredRequests.push(request.url());
    });
    await openHash('/unit/77', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#unit .dh-hero-bg')).toHaveCount(0);
    expect(retiredRequests).toEqual([]);
    expect(runtimeErrors).toEqual([]);
  });
});

test('复制链接回退浮层保持视口内且不被吸顶栏遮挡', async ({ page, openHash }) => {
  await page.addInitScript(() => {
    const denied = { writeText: () => Promise.reject(new Error('clipboard denied')) };
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, get: () => denied });
  });
  await openHash('/tech/15', { ready: '#tech h1', viewport: { width: 1280, height: 900 } });
  await page.locator('.dh-actions .detail-copy-button').first().click();
  const fallback = page.locator('.detail-copy-fallback').first();
  await expect(fallback).toBeVisible();

  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ] as const) {
    await page.setViewportSize(viewport);
    const probe = await fallback.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        hit: hit instanceof Node && (hit === el || el.contains(hit)),
      };
    });
    expect(probe.left).toBeGreaterThanOrEqual(0);
    expect(probe.right).toBeLessThanOrEqual(probe.innerWidth);
    expect(probe.top).toBeGreaterThanOrEqual(0);
    expect(probe.bottom).toBeLessThanOrEqual(probe.innerHeight);
    expect(probe.hit).toBe(true);
  }
});

test('冷加载 JS 预算：首页不加载搜索分包，施工页受控在预算内', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', (route) => route.continue());
  const page = await context.newPage();
  const assertClean = watchPageErrors(page);
  const paletteUrls: string[] = [];
  const jsBytes: number[] = [];
  const pending: Promise<void>[] = [];
  page.on('request', (req) => {
    if (/\/assets\/CommandPalette-[^/]+\.js$/.test(req.url())) paletteUrls.push(req.url());
  });
  page.on('response', (res) => {
    const url = new URL(res.url());
    if (url.origin === new URL(baseURL!).origin && url.pathname.endsWith('.js')) {
      pending.push(res.body().then((b) => void jsBytes.push(b.length)));
    }
  });
  try {
    await page.goto(new URL('./#/', baseURL).href);
    await expect(page.locator('#home h1')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(paletteUrls).toEqual([]);

    jsBytes.length = 0;
    await page.goto(new URL('./#/construction', baseURL).href);
    await expect(page.locator('[data-testid="construction-page"]')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await Promise.all(pending);
    const total = jsBytes.reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(1_802_000);
    assertClean();
  } finally {
    await context.close();
  }
});

test.describe('懒加载分包 404 自动恢复与顶层 ErrorBoundary（允许预期错误）', () => {
  test.use({ allowConsoleErrors: true });

  test('首次分包 404 自动单次重载恢复；持续 404 展示状态 A 恢复卡且可回首页', async ({ page }) => {
    let loadCount = 0;
    page.on('load', () => (loadCount += 1));
    await page.route(/\/assets\/Production-[^/]+\.js$/, async (route) => {
      if (loadCount <= 1) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await page.goto('./#/');
    await expect(page.locator('#home')).toBeVisible();
    await page.evaluate(() => {
      window.location.hash = '#/production?civ=Franks';
    });
    await expect(page.locator('[data-testid="production-page"]')).toBeVisible({ timeout: 15_000 });
    expect(loadCount).toBe(2);
    await page.evaluate(() => {
      window.location.hash = '#/';
    });
    await expect(page.locator('#home')).toBeVisible();
    await expect.poll(() => page.evaluate((k) => sessionStorage.getItem(k), CHUNK_RELOAD_KEY)).toBeNull();
  });

  test('持续 404 停止在状态 A；路由渲染异常展示状态 B 及排障详情；局部数据 404 保留重试', async ({ page }) => {
    let loadCount = 0;
    page.on('load', () => (loadCount += 1));
    await page.route(/\/assets\/Production-[^/]+\.js$/, (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }));
    await page.goto('./#/production?civ=Franks&age=3');
    const card = page.locator('[data-testid="error-recovery"]');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toHaveAttribute('data-error-kind', 'chunk');
    await expect(card).toContainText('系统已自动尝试重新加载 1 次，仍未恢复。');
    expect(loadCount).toBe(2);
    await card.getByRole('button', { name: '返回首页', exact: true }).click();
    await expect(page.locator('#home')).toBeVisible();
    expect(loadCount).toBe(2);

    // 渲染异常状态 B（兼容 Rollup 直接 default 导出或与共享模块合并后的命名空间导出）
    await page.route(/\/assets\/FormationsPage-[^/]+\.js$/, async (route) => {
      const response = await route.fetch();
      const raw = await response.text();
      const nsMatch = /Object\.defineProperty\(\{__proto__:null,default:(\w+)\}/.exec(raw);
      const body = nsMatch
        ? raw.replace(nsMatch[0], 'Object.defineProperty({__proto__:null,default:function BrokenFormations(){throw new TypeError("Simulated render crash");}}')
        : 'export default function BrokenFormations() { throw new TypeError("Simulated render crash"); }';
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript; charset=utf-8',
        body,
      });
    });
    await page.goto('./#/formations');
    await expect(card).toHaveAttribute('data-error-kind', 'runtime', { timeout: 15_000 });
    const details = card.locator('details.er-details');
    await details.locator('summary').click();
    await expect(details).toContainText('TypeError: Simulated render crash');
    await card.getByRole('button', { name: '返回首页', exact: true }).click();
    await expect(page.locator('#home')).toBeVisible();

    // 圣物数据局部降级与重试恢复
    let fail = true;
    await page.route(/relic(?:_income|Income)(?:[-.]|\.json)/, (route) =>
      fail ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }) : route.continue(),
    );
    await page.goto('./#/relic-income');
    await expect(page.getByRole('alert')).toContainText('固定圣物数据加载失败');
    fail = false;
    await page.getByRole('button', { name: '重试加载数据', exact: true }).click();
    await expect(page.getByTestId('relic-rate-Gold')).toBeVisible();
  });
});
