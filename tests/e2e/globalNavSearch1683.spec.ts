import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const failures = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  failures.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
});
test.afterEach(({ page }) => expect(failures.get(page)).toEqual([]));

const WIKI = ['/civs', '/units', '/buildings', '/techs', '/maps', '/civ/Franks', '/unit/38', '/building/82', '/tech/101'];
const QUICK = [
  '/duel',
  '/duel?m=mix',
  '/matchup',
  '/matchup/mixed-army',
  '/matchup/castle-defense',
  '/matchup/scouting',
  '/simulator',
  '/production',
  '/production?mode=train-total',
  '/production?mode=army-cost',
  '/compare',
  '/compare?theater=naval',
];
const DETAIL = [
  '/bonuses',
  '/builds',
  '/siege',
  '/relic-income',
  '/trade-income',
  '/construction',
  '/team-fit',
  '/team-bonuses',
  '/garrison-healing',
  '/eco-payoff',
  '/market',
  '/ladder',
];
const MATRIX = [...WIKI, ...QUICK, ...DETAIL];
const REDIRECTS = [
  ['/events', '/'],
  ['/players', '/'],
  ['/players/abc', '/'],
  ['/tree', '/civs'],
  ['/tree/Franks', '/civ/Franks'],
  ['/scouting', '/matchup/scouting'],
  ['/mixed-army', '/matchup/mixed-army'],
  ['/castle-defense', '/matchup/castle-defense'],
  ['/list', '/civs'],
  ['/trade', '/trade-income'],
  ['/garrison', '/garrison-healing'],
  ['/garrison-general', '/garrison-healing'],
  ['/glossary', '/'],
  ['/game-guide', '/'],
  ['/campaigns', '/'],
  ['/game-clock', '/'],
  ['/hotkeys', '/'],
  ['/glossary/rate-and-time', '/'],
  ['/dlc', '/civs'],
  ['/content-guide', '/'],
  ['/match-review', '/'],
  ['/team-plan', '/'],
  ['/start', '/'],
] as const;

async function openMobileDrawer(page: Page, route: string, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`./#${route}`);
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.locator('main')).toBeVisible();
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  const nav = page.locator('nav.mainnav');
  await expect(nav).toBeVisible();
  return nav;
}

test('Issue 1683 AC01/AC03 33 路径移动抽屉 aria-current 唯一且归属正确', async ({ page }) => {
  expect(new Set(MATRIX).size).toBe(33);
  expect(MATRIX).toHaveLength(33);
  for (const route of [...MATRIX, '/', '/about-data', '/missing-1683']) {
    const nav = await openMobileDrawer(page, route);
    const all = nav.locator('[aria-current="page"]');
    const quick = nav.locator('.drawer-quick [aria-current="page"]');
    const grouped = nav.locator('#tools-menu [aria-current="page"]');
    const wiki = nav.locator('.ngroup > a[aria-current="page"]');
    const openGroups = nav.locator('#tools-menu > details[open]');
    if (route === '/') {
      await expect(all, route).toHaveCount(1);
      await expect(wiki, route).toHaveCount(1);
      await expect(openGroups, route).toHaveCount(0);
    } else if (route === '/about-data' || route === '/missing-1683') {
      await expect(all, route).toHaveCount(0);
      await expect(openGroups, route).toHaveCount(0);
    } else if (WIKI.includes(route)) {
      await expect(all, route).toHaveCount(1);
      await expect(wiki, route).toHaveCount(1);
      await expect(quick, route).toHaveCount(0);
      await expect(grouped, route).toHaveCount(0);
      await expect(openGroups, route).toHaveCount(0);
    } else if (QUICK.includes(route)) {
      await expect(all, route).toHaveCount(1);
      await expect(quick, route).toHaveCount(1);
      await expect(grouped, route).toHaveCount(0);
      await expect(openGroups, route).toHaveCount(0);
    } else {
      await expect(all, route).toHaveCount(1);
      await expect(quick, route).toHaveCount(0);
      await expect(grouped, route).toHaveCount(1);
      await expect(openGroups, route).toHaveCount(1);
      await expect(openGroups.first().locator('[aria-current="page"]'), route).toHaveCount(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route).toBe(true);
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
  }
});

test('Issue 1683 二十三条重定向落地后仍进入唯一 aria-current 状态', async ({ page }) => {
  for (const [from, to] of REDIRECTS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`./#${from}`);
    // 目标是首页时必须精确等于 `#/`：`#/` 前缀匹配对所有 hash 都为真，单独使用会把未跳转的假阳性吞掉（Issue 1751）。
    await expect.poll(() => (to === '/' ? new URL(page.url()).hash === '#/' : new URL(page.url()).hash.startsWith(`#${to}`))).toBe(true);
    await page.getByRole('button', { name: '菜单', exact: true }).click();
    await expect(page.locator('nav.mainnav [aria-current="page"]'), `${from} -> ${to}`).toHaveCount(1);
    await page.keyboard.press('Escape');
  }
});

test('Issue 1683 AC02 桌面四组 16 项、宽屏四列窄桌面两列、首页四组 17 项与双主题 Axe', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('./#/');
    await page.evaluate((value) => {
      localStorage.setItem('aoe2-theme', value);
      document.documentElement.dataset.theme = value;
    }, theme);
    await expect(page.locator('[data-testid="home-quick"]')).toBeVisible();
    await expect(page.locator('#home-quick-title')).toHaveText('常用工具');
    await expect(page.locator('.home-quick-item')).toHaveText(['单位 PK', '对局助手', '生产与费用', '科技模拟器', '文明对比']);
    await expect(page.locator('#home .home-group-title')).toHaveText(['开局与对局', '战斗与属性', '生产与经济', '资料']);
    await expect(page.locator('#home .home-group')).toHaveCount(4);
    expect(await page.locator('#home .home-group a').count()).toBe(17);
    await expect(page.locator('#home .home-group-desc')).toHaveCount(4);

    await page.getByRole('button', { name: '工具', exact: true }).click();
    if ((await page.getByRole('button', { name: '工具', exact: true }).getAttribute('aria-expanded')) !== 'true') {
      await page.getByRole('button', { name: '工具', exact: true }).press('Enter');
    }
    const panel = page.locator('#tools-menu');
    await expect(panel.locator('.tools-group-title')).toHaveText(['开局与对局', '战斗与属性', '生产与经济', '资料']);
    await expect(panel.locator('a[href]')).toHaveCount(16);
    await expect(panel.locator('.tools-footer')).toHaveCount(0);
    expect(await panel.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(4);
    await page.setViewportSize({ width: 1000, height: 800 });
    expect(await panel.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, theme).toEqual([]);
  }
});

async function openSearch(page: Page, query = '') {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/civs');
  await page.locator('header .searchbtn').click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole('combobox', { name: '全局搜索' });
  if (query) await input.fill(query);
  return { dialog, input };
}

test('Issue 1683 AC04-AC06 搜索空态、子页/子模式直达、分组徽标与无命中语义', async ({ page }) => {
  let { dialog, input } = await openSearch(page);
  await expect(dialog.getByRole('option')).toHaveCount(6);
  await expect(dialog.getByRole('option').first()).toContainText('单位 PK');
  await expect(dialog.getByRole('option').last()).toContainText('文明');

  for (const [query, text, sub, href, badge] of [
    ['混兵情境', '混兵情境', '对局助手 · 查看混兵情境卡与应对思路。', '/matchup/mixed-army', '子页'],
    ['城堡前置应对', '城堡前置应对', '对局助手 · 按局势判断如何应对前置城堡。', '/matchup/castle-defense', '子页'],
    ['侦察辨析', '侦察辨析', '对局助手 · 对照侦察信号，选择下一步补查。', '/matchup/scouting', '子页'],
    ['海战评估', '海战评估', '文明对比 · 定位两个文明的海战六维评估。', '/compare?theater=naval#compare-eval', '子模式'],
    ['混编对战', '混编对战', '单位 PK · 模拟两边混编部队的交战结果。', '/duel?m=mix', '子模式'],
  ] as const) {
    await input.fill(query);
    const first = dialog.getByRole('option').first();
    await expect(first).toContainText(text);
    await expect(first).toContainText(sub);
    await expect(first).toContainText(badge);
    await expect(dialog.locator('.cmdk-sec').first()).toHaveText('页面与工具');
    if (query === '海战评估') {
      // Observe the search navigation itself before Compare fills in the default pair.
      await Promise.all([page.waitForURL((url) => url.hash === `#${href}`), page.keyboard.press('Enter')]);
      await expect(page).toHaveURL((url) => url.hash === '#/compare?theater=naval&a=Franks&b=Britons#compare-eval');
      const heading = page.locator('#compare-eval-title');
      await expect(heading).toContainText('海战 6 维');
      await expect(heading).toBeFocused();
    } else {
      await page.keyboard.press('Enter');
      expect(new URL(page.url()).hash).toBe(`#${href}`);
    }
    ({ dialog, input } = await openSearch(page));
  }

  await input.fill('研究费用');
  await expect(dialog.getByRole('option')).toHaveCount(2);
  await input.fill('更新历史');
  await expect(dialog.getByRole('option').filter({ hasText: '版本更新' })).toHaveCount(0);
  await input.fill('188329');
  await expect(dialog.getByRole('option').filter({ hasText: 'DE Update 188329' })).toHaveCount(0);

  await input.fill('绝对没有的结果1683');
  await expect(dialog.getByRole('option')).toHaveCount(0);
  await expect(dialog.getByRole('status')).toHaveText('无匹配结果');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  const before = page.url();
  await page.keyboard.press('Enter');
  expect(page.url()).toBe(before);
});

test('Issue 1683 AC07 compare hash 一次性定位且页内切换不重复跳滚', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/compare?a=Vikings&b=Koreans&theater=naval#compare-eval');
  await expect(page.locator('#compare-eval')).toBeVisible();
  await expect.poll(async () => page.locator('#compare-eval').evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(160);
  await expect(page.locator('#compare-eval-title')).toBeFocused();
  expect(new URL(page.url()).hash).toContain('#compare-eval');
  await page.evaluate(() => window.scrollTo(0, 0));
  const awayTop = await page.locator('#compare-eval').evaluate((el) => el.getBoundingClientRect().top);
  expect(awayTop).toBeGreaterThan(500);
  await page.getByRole('button', { name: '陆战能力' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#compare-eval-title')).toContainText('陆战 7 维');
  expect(new URL(page.url()).hash).toContain('#compare-eval');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(await page.locator('#compare-eval').evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(500);
});

test('Issue 1686 compare 分区跳点、facts 深链、unknown fragment 保留不响应与 reduced-motion', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    const original = Element.prototype.scrollIntoView;
    (window as unknown as { __scrollBehaviors: string[] }).__scrollBehaviors = [];
    Element.prototype.scrollIntoView = function (options?: ScrollIntoViewOptions | boolean) {
      (window as unknown as { __scrollBehaviors: string[] }).__scrollBehaviors.push(
        typeof options === 'object' && options?.behavior ? options.behavior : 'auto',
      );
      return original.call(this, options);
    };
  });

  await page.goto('./#/compare?a=Franks&b=Britons');
  const nav = page.getByRole('navigation', { name: '本页分区', exact: true });
  await expect(nav.getByRole('button', { name: '资料', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: '能力评估', exact: true })).toBeVisible();
  for (const button of await nav.getByRole('button').all()) {
    const box = await button.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  const before = page.url();
  const historyBefore = await page.evaluate(() => history.length);
  await nav.getByRole('button', { name: '能力评估', exact: true }).click();
  await expect(page.locator('#compare-eval-title')).toBeFocused();
  expect(page.url()).toBe(before);
  expect(await page.evaluate(() => history.length)).toBe(historyBefore);
  expect(await page.evaluate(() => (window as unknown as { __scrollBehaviors: string[] }).__scrollBehaviors.at(-1))).toBe('smooth');
  await nav.getByRole('button', { name: '资料', exact: true }).click();
  await expect(page.locator('#compare-facts-title')).toBeFocused();
  expect(page.url()).toBe(before);

  await page.goto('./#/compare?theater=naval#compare-facts');
  await expect(page.locator('#compare-facts-title')).toBeFocused();
  await expect(page).toHaveURL(/a=Franks.*#compare-facts$/);
  expect(new URL(page.url()).hash).toContain('#compare-facts');
  const calls = () => page.evaluate(() => (window as unknown as { __scrollBehaviors: string[] }).__scrollBehaviors.length);
  const afterDeepLink = await calls();
  await page.getByRole('button', { name: '互换 A、B 两个对比文明' }).click();
  await expect(page).toHaveURL(/a=Britons.*#compare-facts$/);
  await page.getByRole('group', { name: '评估时代' }).getByRole('button', { name: '城堡', exact: true }).click();
  await expect(page).toHaveURL(/age=3.*#compare-facts$/);
  expect(await calls()).toBe(afterDeepLink);

  await page.goto('about:blank');
  await page.goto('./#/compare?theater=naval#unknown-fragment');
  await expect(page.locator('#compare-eval')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(new URL(page.url()).hash).toContain('#unknown-fragment');
  await page.getByRole('button', { name: '陆战能力' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#compare-eval-title')).toContainText('陆战 7 维');
  expect(new URL(page.url()).hash).toContain('#unknown-fragment');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __scrollBehaviors: string[] }).__scrollBehaviors)).toEqual([]);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/compare?a=Franks&b=Britons#compare-eval');
  await expect(page.locator('#compare-eval-title')).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { __scrollBehaviors: string[] }).__scrollBehaviors.at(-1))).toBe('auto');
  await nav.getByRole('button', { name: '资料', exact: true }).click();
  await expect(page.locator('#compare-facts-title')).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { __scrollBehaviors: string[] }).__scrollBehaviors.at(-1))).toBe('auto');
});

test('Issue 1683 390/360 双主题抽屉 Axe、零溢出与数字不换行', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [390, 360]) {
      const nav = await openMobileDrawer(page, '/market', theme === 'dark' ? 'dark' : 'light');
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const badNums = await nav.locator('.num.nw').evaluateAll((els) =>
        els.filter((el) => {
          const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
          return rects.length > 1 && Math.max(...rects.map((r) => r.top)) - Math.min(...rects.map((r) => r.top)) > 6;
        }),
      );
      expect(badNums).toEqual([]);
      const axe = await new AxeBuilder({ page }).include('nav.mainnav').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `${width} ${theme}`).toEqual([]);
      await page.keyboard.press('Escape');
    }
  }
});
