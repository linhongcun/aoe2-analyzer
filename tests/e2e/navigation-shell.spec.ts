import { existsSync, readFileSync, statSync } from 'node:fs';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, test, watchPageErrors } from './fixtures';

const PINS = JSON.parse(
  readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'),
) as typeof import('../../data/sources/data_sources.json');
const DATA_VERSION = `DE ${PINS.patch.build}（${PINS.patch.date}）`;
const CHUNK_RELOAD_KEY = 'aoe2-chunk-reload';

test('桌面导航与工具菜单：3 组 12 项去重、键盘导航、Esc/Tab 收起与覆盖首页全量入口', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home [data-testid="home-catalog"]', viewport: { width: 1280, height: 900 } });
  const home = page.locator('#home');
  await expect(home.locator('.home-group-title')).toHaveText(['战斗模拟', '经济与建造', '资料与对比']);

  const trigger = page.getByRole('button', { name: '工具', exact: true });
  const panel = page.locator('#tools-menu');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.tools-group-title')).toHaveText(['战斗模拟', '经济与建造', '资料与对比']);
  await expect(panel.locator('details')).toHaveCount(0);
  await expect(panel.getByRole('link')).toHaveCount(12);
  await expect(panel.locator('a[href="#/civs"]')).toHaveCount(0);
  await expect(panel.locator('a[href="#/sandbox"]')).toHaveCount(0);
  await expect(panel.locator('a[href="#/bonuses"]')).toHaveCount(1);

  // 顶栏 + 工具面板并集完整覆盖首页所有活跃模块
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

test('移动抽屉（360px）：只展开当前组、外观切换在首屏、真 2 列布局、唯一 aria-current 与 Esc 回焦', async ({ page, openHash }) => {
  await openHash('/bonuses', { ready: '#blist li', viewport: { width: 360, height: 900 } });
  const menuBtn = page.getByRole('button', { name: '菜单', exact: true });
  await menuBtn.click();
  const nav = page.getByRole('dialog', { name: '主导航', exact: true });
  await expect(nav).toBeVisible();
  expect(await nav.evaluate((el) => el.scrollHeight)).toBeLessThan(1500);
  await expect(nav.locator('.drawer-quick a')).toHaveCount(4);

  // /bonuses 仅展开第 3 组「资料与对比」，且唯一 aria-current 落在组内
  const groups = page.locator('#tools-menu > details');
  await expect(groups).toHaveCount(3);
  await expect(groups.nth(2)).toHaveJSProperty('open', true);
  await expect(groups.nth(0)).toHaveJSProperty('open', false);
  await expect(groups.nth(1)).toHaveJSProperty('open', false);
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(groups.nth(2).locator('a[href="#/bonuses"]')).toHaveAttribute('aria-current', 'page');

  // 外观切换立即可见并生效
  const appearance = page.getByRole('radiogroup', { name: '外观', exact: true });
  await expect(appearance).toBeInViewport();
  await appearance.getByRole('radio', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // 键盘展开其他组且不重复上方百科 4 项
  const combat = groups.nth(0);
  await combat.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(combat).toHaveJSProperty('open', true);
  await expect(combat.getByRole('link', { name: '攻城拆建筑', exact: true })).toBeVisible();
  for (const href of ['#/civs', '#/units', '#/buildings', '#/techs']) {
    await expect(page.locator(`#tools-menu a[href="${href}"]`)).toHaveCount(0);
  }
  await expectNoHorizontalOverflow(page);
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(menuBtn).toBeFocused();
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

test('首页 Hero 图像、三主 CTA、动态统计与四态目录筛选（18 项落点保真）', async ({ page, openHash }) => {
  await openHash('/', { ready: '#home [data-testid="home-catalog"]', viewport: { width: 1280, height: 900 }, waitFonts: true });
  const art = page.locator('.home-mast-art');
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute('alt', '');
  expect(statSync('public/img/atmosphere/home-hero.webp').size).toBeLessThanOrEqual(150 * 1024);
  await expect(page.locator('#site-title')).toHaveText('帝国时代 II 分析器');
  await expect(page.getByRole('link', { name: /探索文明百科/ })).toHaveAttribute('href', '#/civs');
  await expect(page.getByRole('link', { name: /进入沙盘推演/ })).toHaveAttribute('href', '#/sandbox');
  await expect(page.getByRole('link', { name: /单位 PK 模拟/ })).toHaveAttribute('href', '#/duel');
  await expect(page.locator('.home-stat dt')).toHaveText(['决定版文明', '作战单位家族', '可研科技项', '游戏建筑']);
  await expect(page.locator('.home-data-note')).toContainText(DATA_VERSION);

  // 四态筛选（全部 18 / 战斗 4 / 经济 6 / 资料 8）与经济双分组头
  const catalog = page.locator('[data-testid="home-catalog"]');
  await expect(catalog.locator('.home-card')).toHaveCount(18);
  await page.locator('#home-tab-combat').click();
  await expect(catalog.locator('.home-card')).toHaveCount(4);
  await page.locator('#home-tab-economy').click();
  await expect(catalog.locator('.home-card')).toHaveCount(6);
  await expect(catalog.locator('.home-subgroup-title')).toHaveText(['沙盘与产能 · 3 项', '建造与金流 · 3 项']);
  await page.locator('#home-tab-reference').click();
  await expect(catalog.locator('.home-card')).toHaveCount(8);
  await page.locator('#home-tab-all').click();
  await expect(catalog.locator('.home-card')).toHaveCount(18);
  for (const retired of ['/matchup', '/team-bonuses', '/trade-income', '/team-fit', '/team-plan', '/ladder', '/match-review']) {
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

  // 沙盘分享卡数字与页面摘要一致 + 剪贴板复制含 Lucide Check 图标
  await openHash('/sandbox?bo=fast-castle-boom&civ=Franks', { ready: '[data-t="timeline"]' });
  const arrive = (await page.locator('[data-t="sum-arrive"] b').textContent())!.trim();
  const shareBtn = page.locator('[data-t="share-card-btn"]').filter({ visible: true });
  await shareBtn.click();
  const dlg = page.getByRole('dialog', { name: '分享卡' });
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-t="card-cell-0"] b')).toHaveText(arrive);
  await expect(dlg.locator('[data-t="card-basis"]')).toContainText(`游戏版本 ${PINS.patch.build}`);
  const cardDl = page.waitForEvent('download');
  await dlg.locator('[data-t="card-download"]').click();
  expect((await cardDl).suggestedFilename()).toBe('aoe2-fast-castle-boom-Franks.png');
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);

  await page.getByRole('button', { name: '复制链接', exact: true }).filter({ visible: true }).click();
  const toast = page.locator('[data-t="toast-copied"]');
  await expect(toast).toHaveText('链接已复制');
  await expect(toast.locator('svg.lucide-check')).toHaveCount(1);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/sandbox/fast-castle-boom/?civ=Franks');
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

test('详情氛围头图：长剑士专属底图、步兵回退与首屏露出', async ({ page, openHash }) => {
  const assertAtmosphere = async (file: string, expectCore = false) => {
    const art = page.locator('img.dh-hero-art').first();
    await expect(art).toBeVisible();
    expect(await art.getAttribute('src')).toMatch(new RegExp(`${file.replace(/\./g, '\\.')}$`));
    await expect(art).toHaveJSProperty('naturalWidth', 1280);
    await expect(art).toHaveJSProperty('naturalHeight', 720);
    await expect(art).toHaveAttribute('alt', '');
    await expect(art).toHaveAttribute('aria-hidden', 'true');
    await expect(art).toHaveAttribute('decoding', 'async');
    const heroHeight = await page.locator('.dh-hero').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(heroHeight).toBeGreaterThanOrEqual(320);
    if (expectCore) {
      const coreTop = await page.locator('#unit-core').evaluate((el) => el.getBoundingClientRect().top);
      expect(coreTop).toBeLessThan(900);
    }
  };

  await openHash('/unit/77', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
  await assertAtmosphere('unit-77.webp', true);
  await openHash('/unit/77?tab=sim', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
  await assertAtmosphere('unit-77.webp', true);
  await openHash('/unit/74', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
  await assertAtmosphere('unit-infantry.webp');
});

test('详情氛围头图：三类页高度、移动左对齐、上下文与形态条', async ({ page, openHash }) => {
  const desktopRoutes = [['/unit/77', '#unit h1'], ['/unit/8', '#unit h1'], ['/building/82', '#building h1'], ['/tech/15', '#tech h1']] as const;
  for (const [route, ready] of desktopRoutes) {
    await openHash(route, { ready, viewport: { width: 1280, height: 900 } });
    const heroHeight = await page.locator('.dh-hero').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(heroHeight, route).toBeGreaterThanOrEqual(320);
  }

  const mobileRoutes = [
    ['/unit/77', '#unit h1'],
    ['/building/82', '#building h1'],
    ['/tech/15', '#tech h1'],
  ] as const;
  for (const width of [390, 360] as const) {
    const copyXs: number[] = [];
    for (const [route, ready] of mobileRoutes) {
      await openHash(route, { ready, viewport: { width, height: 844 } });
      await expectNoHorizontalOverflow(page);
      const copy = page.locator('.dh-actions .detail-copy-button').first();
      await expect(copy).toBeVisible();
      const copyBox = await copy.boundingBox();
      expect(copyBox).not.toBeNull();
      copyXs.push(copyBox!.x);
      const crumbHit = await page.locator('.dh-hero-stage nav.crumbs a').first().evaluate((link) => {
        const rect = link.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return { height: rect.height, hit: hit === link || link.contains(hit) };
      });
      expect(crumbHit.height, route).toBeGreaterThanOrEqual(44);
      expect(crumbHit.hit, route).toBe(true);
    }
    expect(Math.max(...copyXs) - Math.min(...copyXs)).toBeLessThanOrEqual(1);
  }

  await openHash('/tech/15?civ=Britons', { ready: '#tech h1', viewport: { width: 1280, height: 900 } });
  const topBody = await page.evaluate(() => {
    const top = document.querySelector('.dh-hero-top')!.getBoundingClientRect();
    const body = document.querySelector('.dh-hero-body')!.getBoundingClientRect();
    return { topBottom: top.bottom, bodyTop: body.top };
  });
  expect(topBody.topBottom).toBeLessThanOrEqual(topBody.bodyTop);

  await openHash('/unit/1759', { ready: '.ud-form-bar', viewport: { width: 1280, height: 900 } });
  const formPosition = await page.evaluate(() => {
    const hero = document.querySelector('.dh-hero')!.getBoundingClientRect();
    const form = document.querySelector('.ud-form-bar')!.getBoundingClientRect();
    const nav = document.querySelector('nav.ud-jump')!.getBoundingClientRect();
    return { heroBottom: hero.bottom, formTop: form.top, formBottom: form.bottom, navTop: nav.top };
  });
  expect(formPosition.formTop).toBeGreaterThanOrEqual(formPosition.heroBottom);
  expect(formPosition.formBottom).toBeLessThanOrEqual(formPosition.navTop);
  await openHash('/unit/1699', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#unit h1')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('详情氛围头图：文明加成页零波及隔离', async ({ page, openHash }) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }] as const) {
    await openHash('/civ/Britons/bonus/0', { ready: '#bonus h1', viewport });
    const hero = page.locator('.bon-hero').first();
    await expect(hero).toBeVisible();
    expect(await hero.evaluate((el) => el.classList.contains('dh-hero-stage'))).toBe(false);
    const height = await hero.evaluate((el) => el.getBoundingClientRect().height);
    if (viewport.width === 1280) expect(height).toBeLessThan(260);
  }
});

test.describe('详情氛围头图异常态', () => {
  test.use({ allowConsoleErrors: true });

  test('缺图卸载后保留等高渐变回退且无页面运行时错误', async ({ page, openHash }) => {
    const runtimeErrors: string[] = [];
    page.on('pageerror', (error) => runtimeErrors.push(error.message));
    await page.route('**/img/atmosphere/unit-77.webp', (route) => route.abort());
    await openHash('/unit/77', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('img.dh-hero-art')).toHaveCount(0);
    await expect(page.locator('.dh-hero-pattern')).toBeVisible();
    const heroHeight = await page.locator('.dh-hero').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(heroHeight).toBeGreaterThanOrEqual(320);
    expect(runtimeErrors).toEqual([]);
  });
});

test('复制链接回退浮层保持视口内且不被吸顶栏遮挡', async ({ page, openHash }) => {
  await page.addInitScript(() => {
    const denied = { writeText: () => Promise.reject(new Error('clipboard denied')) };
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, get: () => denied });
  });
  await openHash('/unit/8', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
  await page.locator('.dh-actions .detail-copy-button').first().click();
  const fallback = page.locator('.detail-copy-fallback').first();
  await expect(fallback).toBeVisible();

  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }] as const) {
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

    // 渲染异常状态 B
    await page.route(/\/assets\/Compare-[^/]+\.js$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript; charset=utf-8',
        body: 'export default function BrokenCompare() { throw new TypeError("Simulated render crash"); }',
      }),
    );
    await page.goto('./#/compare?a=Franks&b=Britons');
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
