import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.setTimeout(120000);

const errors = new WeakMap<Page, string[]>();
const treesRe = /\/assets\/trees-[^/]+\.js(?:\?.*)?$/;
const coreRe = /\/assets\/core-[^/]+\.js(?:\?.*)?$/;
const ceilingsRe = /\/assets\/(?:CeilingsView|dashboardCeilings)[^/]*\.js(?:\?.*)?$/;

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
  expect(errors.get(page), (errors.get(page) ?? []).join('\n')).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function openCeilings(page: Page, theme: 'light' | 'dark' = 'light', viewport = { width: 1280, height: 800 }) {
  await page.setViewportSize(viewport);
  await page.goto('./#/dashboard?tab=ceilings');
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('.ceil-range-row').first()).toBeVisible({ timeout: 15000 });
}

function assetCounts(urls: readonly string[]) {
  return {
    trees: urls.filter((url) => treesRe.test(url)).length,
    core: urls.filter((url) => coreRe.test(url)).length,
    ceilings: urls.filter((url) => ceilingsRe.test(url)).length,
  };
}

test('issue 1795 ceilings cold chunk isolation, tab protocol, URL normalization and keyboard switching', async ({ page, baseURL }) => {
  const response = await page.request.get(`${baseURL}dashboard/`);
  expect(response.status()).toBe(200);
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await page.goto('./#/dashboard');
  await expect(page.locator('[role="tablist"]')).toHaveCount(1);
  await expect(page.locator('[role="tab"]')).toHaveCount(4);
  await expect(page.locator('#dash-scissors')).toBeVisible();
  expect(assetCounts(urls)).toEqual({ trees: 0, core: 0, ceilings: 0 });

  await page.locator('[role="tab"]').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/#\/dashboard\?tab=ceilings$/);
  await expect(page.locator('[role="tab"][aria-selected="true"]')).toContainText('破阈值天花板与早一时代解锁');
  await expect(page.locator('.ceil-range-row').first()).toBeVisible({ timeout: 15000 });
  const counts = assetCounts(urls);
  expect(counts.trees).toBeGreaterThanOrEqual(1);
  expect(counts.core).toBeGreaterThanOrEqual(1);
  expect(counts.ceilings).toBeGreaterThanOrEqual(2);
  await expect(page.locator('nav.mainnav [aria-current="page"]')).toHaveCount(1);
  await expect(page.locator('.dash-head-desc')).toContainText('固定数据 100% 确定性派生');
  await expect(page.locator('.dash-scope-banner')).toContainText('排除贸易船、贸易车、商队旅馆');

  await page.goto('./#/dashboard?tab=ceilings&theater=naval&bad=1');
  await expect(page).toHaveURL(/#\/dashboard\?tab=ceilings$/);
  await expect(page.locator('.ceil-range-row').first()).toBeVisible();
  await page.locator('[role="tab"]').first().click();
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.locator('#dash-scissors')).toBeVisible();
});

test('issue 1795 range breakers exact counts, empty state, folding, categories and action links', async ({ page }) => {
  await openCeilings(page);
  const section = page.locator('#thresholds-range');
  await expect(section.locator('.ceil-range-row')).toHaveCount(23);
  await expect(section).toContainText('土耳其');
  await expect(section).toContainText('招降射程');
  const monk = section.locator('.ceil-range-row').filter({ hasText: '僧侣' }).first();
  await expect(monk.getByRole('link', { name: /1v1 单挑 PK/ })).toHaveCount(0);
  const bbc = section.locator('.ceil-range-row').filter({ hasText: '手推炮' }).first();
  await expect(bbc).toContainText('相对众数 +1');
  await expect(bbc).toContainText('相对基础值 +2');
  await expect(bbc.getByRole('link', { name: /1v1 单挑 PK/ })).toHaveAttribute('href', '#/duel?a=36.Turks.4.f&b=36.Berbers.4.f&m=1');

  await section.getByRole('button', { name: '建筑 4', exact: true }).click();
  await expect(section.locator('.ceil-range-row')).toHaveCount(4);
  await section.getByRole('button', { name: /全部 23/ }).click();
  await section.getByLabel('显示各线低阶破线形态').check();
  await expect(section.locator('.ceil-range-row')).toHaveCount(38);
  await section.getByLabel('显示各线低阶破线形态').uncheck();

  await section.getByRole('button', { name: '封建', exact: true }).click();
  await expect(section.locator('.ceil-empty')).toContainText('封建时代暂无破线射程条目');
  await expect(section.getByRole('button', { name: /切回帝王时代（23 条）/ })).toBeVisible();
  await section.getByRole('button', { name: /查看城堡时代/ }).click();
  await expect(section.locator('.ceil-range-row')).toHaveCount(9);
  await expect(section.locator('.ceil-list-note')).toContainText('9 条');
});

test('issue 1795 dominance overview, metric reset, civilization filter, folding and progressive details', async ({ page }) => {
  await openCeilings(page);
  const section = page.locator('#thresholds-dominance');
  await expect(section.locator('.ceil-civ-card')).toHaveCount(8);
  await expect(section.locator('.ceil-civ-card').first()).toContainText('阿兹特克');
  await expect(section.locator('.ceil-civ-card').first()).toContainText('12');
  await expect(section.locator('.ceil-dom-row')).toHaveCount(20);
  await expect(section.locator('.ceil-subhead.detail')).toContainText('20 / 253 项');
  await expect(section.locator('.ceil-subhead.detail')).toContainText('全量未折叠 496 项');

  await section.getByLabel('显示同线低阶形态').check();
  await expect(section.locator('.ceil-subhead.detail')).toContainText('/ 496 项');
  await section.getByLabel('显示同线低阶形态').uncheck();
  await expect(section.locator('.ceil-select option')).toHaveCount(12);
  await section.locator('.ceil-select').selectOption('dps');
  await section.getByRole('button', { name: '建筑', exact: true }).click();
  await expect(section.locator('.ceil-select')).toHaveValue('all');
  await expect(section.locator('.ceil-subhead.detail')).toContainText('/ 110 项');
  await section.getByRole('button', { name: '全部', exact: true }).click();
  await expect(section.locator('.ceil-select option')).toHaveCount(16);
  await expect(section.locator('.ceil-select option[value="bt"]')).toHaveText('训练 / 工期');
  await expect(section.locator('.ceil-subhead.detail')).toContainText('/ 429 项');

  await section.getByRole('button', { name: '陆战单位', exact: true }).click();
  await section.locator('.ceil-civ-select').first().click();
  await expect(section.locator('.ceil-filter-status')).toContainText('正在筛选 阿兹特克');
  await expect(section.locator('.ceil-filter-status')).toContainText('命中 44 项');
  await expect(section.locator('.ceil-filter-status')).toContainText('当前显示 20 项');
  await expect(section.locator('.ceil-dom-row').first()).toContainText('阿兹特克');
  const sim = section
    .locator('.ceil-dom-row')
    .first()
    .getByRole('link', { name: /满科模拟/ })
    .first();
  await expect(sim).toHaveAttribute('href', /#\/unit\/\d+\/Aztecs\/4\//);
  await section.getByRole('button', { name: '清除文明筛选', exact: true }).click();
  await expect(section.locator('.ceil-filter-status')).toHaveCount(0);

  await section.getByRole('button', { name: /展开全部 54 国/ }).click();
  await expect(section.locator('.ceil-civ-card')).toHaveCount(54);
  const ninthCardButton = section.locator('.ceil-civ-card').nth(8).locator('.ceil-civ-select');
  await ninthCardButton.click();
  await expect(section.locator('.ceil-civ-card')).toHaveCount(54);
  await expect(ninthCardButton).toHaveAttribute('aria-pressed', 'true');
  await expect(ninthCardButton).toBeFocused();
  await section.getByRole('button', { name: '清除文明筛选', exact: true }).click();
  await section.getByRole('button', { name: /收起至 Top 8/ }).click();
  await expect(section.locator('.ceil-civ-card')).toHaveCount(8);
  const more = section.getByRole('button', { name: /显示更多/ });
  await more.click();
  await expect(section.locator('.ceil-dom-row')).toHaveCount(40);
});

test('issue 1795 early unlock cards, filters and zero-invalid-parameter verification links', async ({ page }) => {
  await openCeilings(page);
  const section = page.locator('#thresholds-early');
  await expect(section.locator('.ceil-early-card')).toHaveCount(31);
  await expect(section).toContainText('1 建筑 / 11 单位 / 19 科技');
  const workshop = section.locator('.ceil-early-card').filter({ hasText: '攻城武器厂' }).first();
  await expect(workshop.getByRole('link', { name: '提前时代满科模拟' })).toHaveAttribute('href', '#/building/49?tab=sim&civ=Cumans&age=2&techs=8');
  const chemistry = section.locator('.ceil-early-card').filter({ hasText: '化学' }).first();
  await expect(chemistry.getByRole('link', { name: '文明科技树验证' })).toHaveAttribute('href', '#/civ/Bohemians?tab=techtree');
  await expect(chemistry.getByRole('link', { name: '科技详情' })).toHaveAttribute('href', '#/tech/47?civ=Bohemians');
  expect(
    await section
      .locator('.ceil-early-card')
      .filter({ hasText: '单位' })
      .getByRole('link', { name: /1v1 单挑 PK/ })
      .count(),
  ).toBe(0);

  await section.getByRole('button', { name: /黑暗 7/ }).click();
  await expect(section.locator('.ceil-early-card')).toHaveCount(7);
  await section.getByRole('button', { name: /建筑 1/ }).click();
  await expect(section.locator('.ceil-empty')).toContainText('当前组合暂无早解锁条目');
  await section.getByRole('button', { name: '重置筛选', exact: true }).click();
  await expect(section.locator('.ceil-early-card')).toHaveCount(31);
  await section.getByRole('button', { name: /科技 19/ }).click();
  await expect(section.locator('.ceil-early-card')).toHaveCount(19);
});

test('issue 1795 interrupted trees chunk renders isolated retry state and recovers without losing shell', async ({ page }) => {
  let abortTrees = true;
  let treeAttempts = 0;
  await page.route(treesRe, async (route) => {
    treeAttempts += 1;
    if (abortTrees) await route.abort();
    else await route.continue();
  });
  await page.goto('./#/dashboard');
  await expect(page.locator('#dash-scissors')).toBeVisible();
  await page.locator('[role="tab"]').nth(1).click();
  await expect(page.locator('.ceil-error')).toContainText('核心目录或科技树数据加载失败', { timeout: 15000 });
  expect(treeAttempts).toBeGreaterThanOrEqual(1);
  await expect(page.locator('[role="tab"][aria-selected="true"]')).toContainText('破阈值天花板');

  abortTrees = false;
  await page.getByRole('button', { name: '重新加载', exact: true }).click();
  await expect(page.locator('.ceil-range-row').first()).toBeVisible({ timeout: 15000 });
  expect(treeAttempts).toBeGreaterThanOrEqual(2);
  errors.set(
    page,
    (errors.get(page) ?? []).filter((entry) => !entry.includes('ERR_FAILED')),
  );
});

test('issue 1795 four widths light and dark: no overflow, no sub-12px text, no numeric wrapping, AA contrast', async ({ page }) => {
  for (const [width, height] of [
    [1280, 800],
    [960, 800],
    [390, 844],
    [360, 800],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openCeilings(page, theme, { width, height });
      await expect(page.locator('.ceil-anchor-card')).toHaveCount(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} ${theme} document overflow`).toBe(true);
      const smallText = await page.locator('.ceil-view *').evaluateAll((nodes) =>
        nodes
          .filter((node) => {
            const rect = node.getBoundingClientRect();
            if (rect.width <= 1 || rect.height <= 1) return false;
            const size = Number.parseFloat(getComputedStyle(node).fontSize);
            return size < 12;
          })
          .map((node) => `${node.tagName}.${String((node as HTMLElement).className)}:${getComputedStyle(node).fontSize}`),
      );
      expect(smallText, `${width} ${theme} sub-12px text`).toEqual([]);
      const wrapped = await page.locator('.ceil-view .nw').evaluateAll((nodes) =>
        nodes
          .filter((node) => {
            const rects = [...node.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
            return new Set(rects.map((rect) => Math.round(rect.top))).size > 1;
          })
          .map((node) => node.textContent),
      );
      expect(wrapped, `${width} ${theme} .nw wrapped`).toEqual([]);
      const axe = await new AxeBuilder({ page }).include('.ceil-view').withRules(['color-contrast']).analyze();
      expect(axe.violations, `${width} ${theme} color contrast`).toEqual([]);
    }
  }
});
