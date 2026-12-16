import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** #6 浅色编辑风：首屏信息、深浅主题、移动触控与详情数据在改版后保持可用。 */
const WIDTHS = [360, 375, 390, 1280];
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
const STORAGE_KEY = 'aoe2-theme';
type UnitStats = { id: number; hp: number; atk: number; up: [Record<string, number>, number] | null };
const UNITS = JSON.parse(readFileSync('data/game/units.json', 'utf8')) as UnitStats[];
const BASE = UNITS.find((unit) => unit.id === 281)!;
const ELITE = UNITS.find((unit) => unit.id === 531)!;
const PAGES = [
  ['', '#home [data-testid="home-catalog"]'],
  ['unit/531', '#unit h1'],
  ['civ/Franks', '#detail h1'],
  ['tech/22', '#tech h1'],
  ['building/12', '#building h1'],
  ['units', '#ugrid .unit-row'],
  ['unit/569/Franks/4?tab=sim', '#sim .simtab'],
  ['duel', '#duel-res'],
  ['sandbox', '.cbo-layout'],
  ['sandbox?v=1&civ=Franks&age=3&bld=101:2&prod=83:109:1,38:101:2', '.cbo-result'],
  ['maps', '.map-guide'],
] as const;

async function chooseInitialTheme(page: Page, theme: Theme) {
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: STORAGE_KEY, value: theme });
}

async function ready(page: Page, route: string, selector: string) {
  await page.goto('./#/' + route);
  await expect(page.locator(selector).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function undersizedMobileControls(page: Page) {
  return page
    .locator(
      'button, select, summary, [role="tab"], ' +
        'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="hidden"]), ' +
        '.civchip, .fbbtn, .cp-trigger, .brow-h, .tag.tagl, .eseg a, ' +
        'label:has(> input[type="checkbox"]), label:has(> input[type="radio"])',
    )
    .evaluateAll((controls) =>
      controls.flatMap((control) => {
        if (control.closest('td, th, svg')) return [];
        const rect = control.getBoundingClientRect();
        if (!rect.width || !rect.height || getComputedStyle(control).visibility === 'hidden') return [];
        return rect.height >= 44 ? [] : [{ name: control.getAttribute('aria-label') ?? control.textContent?.trim(), height: rect.height }];
      }),
    );
}

for (const width of WIDTHS)
  for (const theme of THEMES)
    test(`#6 ${theme} @${width}：主要页面无横向溢出或运行错误`, async ({ page }, info) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height: 900 });
      await chooseInitialTheme(page, theme);
      const errors = collectErrors(page);
      for (const [route, selector] of PAGES) {
        await ready(page, route, selector);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route || '首页').toBe(true);
        if (width <= 600) expect(await undersizedMobileControls(page), route || '首页').toEqual([]);
      }
      await page.screenshot({ path: info.outputPath(`maps-${theme}-${width}.png`), fullPage: true });
      expect(errors).toEqual([]);
    });

for (const width of [390, 1280])
  for (const theme of THEMES)
    test(`#6 ${theme} @${width}：首页、单位、阵容推荐、列表和模拟器文字满足 AA`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height: 900 });
      await chooseInitialTheme(page, theme);
      for (const [route, selector] of [
        ['', '#home [data-testid="home-catalog"]'],
        ['unit/531', '#unit h1'],
        ['formations', '[data-testid="formations-page"]'],
        ['units', '#ugrid .unit-row'],
        ['unit/569/Franks/4?tab=sim', '#sim .simtab'],
      ]) {
        await ready(page, route!, selector!);
        const result = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
        expect(
          result.violations.map((violation) => ({
            id: violation.id,
            nodes: violation.nodes.map((node) => ({ target: node.target, reason: node.failureSummary })),
          })),
          route || '首页',
        ).toEqual([]);
      }
    });

test('#6 首次访问默认浅色，顶栏两态主题胶囊支持点击与键盘方向键直切', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await ready(page, '', '#home [data-testid="home-catalog"]');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const group = page.locator('header.topbar').getByRole('radiogroup', { name: '外观', exact: true });
  const lightBtn = group.getByRole('radio', { name: '浅色', exact: true });
  const darkBtn = group.getByRole('radio', { name: '深色', exact: true });
  await expect(lightBtn).toHaveAttribute('aria-checked', 'true');
  await lightBtn.focus();
  await page.keyboard.press('ArrowRight');
  await expect(darkBtn).toBeFocused();
  await expect(darkBtn).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('ArrowLeft');
  await expect(lightBtn).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('#6 切换主题后进入首页全局搜索，焦点留在新搜索框并可直接输入', async ({ page }) => {
  await ready(page, '', '#home [data-testid="home-catalog"]');
  await page.locator('header.topbar').getByRole('radio', { name: '深色', exact: true }).click();
  await page.locator('.home-search-bar').click();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const search = page.getByPlaceholder(/搜索文明、单位、科技/);
  await expect(search).toBeFocused();
  await page.keyboard.type('Paladin');
  await expect(search).toHaveValue('Paladin');
  await expect(page.locator('.cmdk-list [role="option"]').first()).toContainText('Paladin');
});

test('#6 已在生产与费用时再次选择同一工具入口也关闭菜单', async ({ page }) => {
  await ready(page, 'production', '#production-summary-title');
  const tools = page.getByRole('button', { name: '工具', exact: true });
  await tools.click();
  const panel = page.locator('#tools-menu');
  await expect(panel).toBeVisible();
  await panel.getByRole('link', { name: '生产与费用', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(tools).toHaveAttribute('aria-expanded', 'false');
  await expect(page).toHaveURL(/#\/production(?:\?|$)/);
});

test('#6 主题选择经刷新保留，历史 system 存储响应系统变化，分享 URL 不混入主题', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.emulateMedia({ colorScheme: 'light' });
  await ready(page, 'unit/281', '#unit h1');
  const url = page.url();
  const group = page.locator('header.topbar').getByRole('radiogroup', { name: '外观', exact: true });
  await group.getByRole('radio', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(page.url()).toBe(url);
  await page.locator('#unit [data-t="unit-identity"]').getByRole('button', { name: '复制链接', exact: true }).click();
  await expect(page.locator('#unit .detail-copy [role="status"]')).toHaveText('链接已复制');
  const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied.pathname).toMatch(/\/unit\/281\/$/);
  expect(copied.searchParams.has('theme')).toBe(false);
  expect(copied.hash).not.toContain('theme');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.evaluate((key) => localStorage.setItem(key, 'system'), STORAGE_KEY);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(page.url()).toBe(url);
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe('system');
});

for (const width of [360, 375, 390])
  test(`#6 @${width}：手机抽屉外观切换、导航和触控目标可用`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await ready(page, '', '#home [data-testid="home-catalog"]');
    const menu = page.getByRole('button', { name: '菜单', exact: true });
    await menu.click();
    const nav = page.getByRole('dialog', { name: '主导航', exact: true });
    const appearance = nav.getByRole('radiogroup', { name: '外观', exact: true });
    await appearance.getByRole('radio', { name: '深色', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(appearance.getByRole('radio', { name: '深色', exact: true })).toHaveAttribute('aria-checked', 'true');
    for (const button of await appearance.getByRole('radio').all()) {
      const box = await button.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(menu).toBeFocused();
    await menu.click();
    await nav.getByRole('link', { name: '单位', exact: true }).click();
    await expect(page.locator('#ugrid .unit-row').first()).toBeVisible();
    await expect(nav).toBeHidden();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

test('#6 手机点击导航遮罩关闭抽屉并恢复菜单按钮焦点', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await ready(page, '', '#home [data-testid="home-catalog"]');
  const trigger = page.getByRole('button', { name: '菜单', exact: true });
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: '主导航', exact: true });
  await expect(drawer).toBeVisible();
  await page.locator('.nav-backdrop').click({ position: { x: 10, y: 200 } });
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('#6 沙盘迷你回看条不会遮挡手机导航的外观按钮', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page, 'sandbox?v=1&civ=Franks&age=3&bld=101:2&prod=83:109:1,38:101:2', '[data-testid="sbx-time-player"]');
  await page.locator('.sbx-base-mid-grid').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('sbx-mini-player')).toBeVisible();
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  const nav = page.getByRole('dialog', { name: '主导航', exact: true });
  await expect(page.getByTestId('sbx-mini-player')).toHaveCount(0);
  await nav.getByRole('radio', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await nav.getByRole('radio', { name: '浅色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

for (const width of WIDTHS)
  test(`#6 @${width}：首页仍可搜索，已下线开一局不在目录中`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await ready(page, '', '#home [data-testid="home-catalog"]');
    const economyGroup = page.locator('section[aria-labelledby="home-economy"]');
    await expect(economyGroup.locator('a[href="#/start"]')).toHaveCount(0);
    await expect(economyGroup.locator('a[href="#/sandbox"]')).toHaveCount(1);
    await expect(page.locator('#home [data-testid="start-game"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '配置本局', exact: true })).toHaveCount(0);
    const search = width > 900 ? page.locator('.home-search-bar') : page.locator('header.topbar .searchbtn');
    await search.click();
    await expect(page.getByPlaceholder(/搜索文明、单位、科技/)).toBeFocused();
    await page.keyboard.press('Escape');
    await page.screenshot({ path: info.outputPath(`home-light-${width}.png`), fullPage: true });
  });

for (const [route, root, headSelector, chapter, target] of [
  ['unit/281', '#unit', '[data-t="unit-identity"]', '科技模拟器', '#unit-sim'],
  ['civ/Franks', '#detail', '.civ-identity', '科技树', '#techtree'],
  ['building/12', '#building', '[data-t="building-identity"]', '生产', '#building-prod'],
] as const)
  test(`#6 ${route}：唯一 H1、页头复制链接与章节导航经刷新保留`, async ({ page }) => {
    await ready(page, route, `${root} h1`);
    await expect(page.locator('main h1')).toHaveCount(1);
    const head = page.locator(root).locator(headSelector);
    await expect(head.getByRole('button', { name: '复制链接', exact: true })).toBeVisible();
    const chapterNav = page.locator(root).locator('nav.detail-chapters');
    await expect(chapterNav).toBeVisible();
    await chapterNav.getByRole(chapter === '科技树' ? 'link' : 'button', { name: chapter, exact: true }).click();
    await expect(page.locator(target)).toBeVisible();
    await page.reload();
    await expect(page.locator('main h1')).toHaveCount(1);
    await expect(page.locator(root).locator('nav.detail-chapters')).toBeVisible();
    await expect(page.locator(root).locator(headSelector).getByRole('button', { name: '复制链接', exact: true })).toBeVisible();
  });

test('#6 tech/22：唯一标题，复制当前地址，tab=affects 定位作用对象', async ({ page }) => {
  await ready(page, 'tech/22', '#tech h1');
  await expect(page.locator('main h1')).toHaveCount(1);
  await expect(page.locator('#tech').getByRole('button', { name: '复制链接', exact: true })).toBeVisible();
  await page.goto('./#/tech/22?tab=affects');
  await expect(page).toHaveURL(/tab=affects/);
  await page.reload();
  await expect(page).toHaveURL(/tab=affects/);
  const top = await page.locator('#affects').evaluate((el) => el.getBoundingClientRect().top);
  const nav = await page.locator('header.topbar').evaluate((el) => el.getBoundingClientRect().bottom);
  expect(top).toBeGreaterThanOrEqual(nav - 2);
});

for (const width of WIDTHS)
  test(`#6 @${width}：属性块呈现数据、精锐增量与升级费用，切回普通版同步还原`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await ready(page, 'unit/531', '#unit h1');
    const stats = page.locator('#unit-core');
    await expect(stats).toHaveAttribute('aria-label', '实时战力画像');
    for (const key of ['hp', 'atk'] as const) {
      const item = stats.locator(`[data-stat="${key}"]`);
      await expect(item.locator('.ud-stat-val')).toHaveText(String(ELITE[key]));
      await expect(item.locator('.ud-up')).toContainText('+' + String(ELITE[key] - BASE[key]));
    }
    const columns = await stats.locator('.ud-stat-grid > [data-stat]').evaluateAll((items) => {
      const firstTop = items[0]!.getBoundingClientRect().top;
      return items.filter((item) => Math.abs(item.getBoundingClientRect().top - firstTop) < 1).length;
    });
    expect(columns).toBe(width >= 1280 ? 4 : 2);
    await expect(page.locator('#unit .ud-cost-col')).toContainText('权威造价与训练');
    const upgrade = page.locator('#ediff');
    for (const cost of Object.values(ELITE.up![0])) await expect(upgrade).toContainText(String(cost));
    await expect(upgrade).toContainText(String(ELITE.up![1]));
    await expect(upgrade.locator('table.ediff')).toHaveCount(0);
    const eliteSwitch = page.getByRole('radiogroup', { name: '普通或精锐', exact: true });
    await eliteSwitch.getByRole('radio', { name: '普通', exact: true }).click();
    await expect(page).toHaveURL(/#\/unit\/281(?:\?|$)/);
    const normalStats = page.locator('#unit-core');
    for (const key of ['hp', 'atk'] as const) {
      await expect(normalStats.locator(`[data-stat="${key}"] .ud-stat-val`)).toHaveText(String(BASE[key]));
    }
    await expect(normalStats.locator('[data-stat="hp"] .ud-up')).toHaveCount(0);
    await expect(normalStats.locator('[data-stat="atk"] .ud-up')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

for (const width of WIDTHS)
  test(`#6 @${width}：射程说明锚定属性卡且不超出屏幕`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await ready(page, 'unit/281', '#unit h1');
    const card = page.locator('#unit [data-stat="rng"]');
    await card.getByRole('button', { name: '射程说明', exact: true }).click();
    const pop = page.getByRole('dialog', { name: '射程说明', exact: true });
    await expect(pop).toBeVisible();
    const anchor = (await card.boundingBox())!;
    const box = (await pop.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
    expect(box.y).toBeLessThanOrEqual(anchor.y + anchor.height + 16);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await expect(card.getByRole('button', { name: '射程说明', exact: true })).toBeFocused();
  });
