import AxeBuilder from '@axe-core/playwright';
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

async function openThemed(page: Page, route: string, viewport: { width: number; height: number }, theme: 'light' | 'dark') {
  await page.setViewportSize(viewport);
  await page.goto(`./#${route}`);
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

function assetRequests(page: Page): string[] {
  return (page as unknown as { __assetRequests?: string[] }).__assetRequests ?? [];
}

async function gotoExtractedHref(page: Page, href: string) {
  const path = href.startsWith('#') ? href.slice(1) : href;
  await page.goto(`./#${path}`);
}

test.beforeEach(({ page }) => {
  const requests: string[] = [];
  (page as unknown as { __assetRequests?: string[] }).__assetRequests = requests;
  page.on('request', (request) => {
    if (/assets\/.*(?:EconomyView|CombatView|relicIncome|construction)-[^/]*\.js/.test(request.url())) requests.push(request.url());
  });
});

test('issue 1796 dashboard economy tab cold isolation, WAI-ARIA tabs, param cleanup and copy link', async ({ page }) => {
  await openThemed(page, '/dashboard', { width: 1280, height: 800 }, 'light');
  await expect(page.locator('#dash-scissors')).toContainText('孟加拉');
  expect(assetRequests(page).filter((url) => /EconomyView|CombatView|relicIncome|construction/.test(url))).toEqual([]);
  await expect(page.locator('[role="tablist"]')).toHaveCount(1);
  await expect(page.locator('[role="tab"]')).toHaveCount(3);

  await page.goto('./#/dashboard?theater=naval');
  await expect(page).toHaveURL(/#\/dashboard\?theater=naval$/);
  await page.getByRole('tab', { name: '资源与经济杠杆', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard\?tab=economy$/);
  await expect(page.locator('[data-dashboard-view="economy"]')).toBeVisible();
  await expect(page.locator('#dash-econ-resources')).toContainText('战车');
  await expect.poll(() => assetRequests(page).some((url) => url.includes('EconomyView'))).toBe(true);
  await expect.poll(() => assetRequests(page).some((url) => /relicIncome-[^/]*\.js/.test(url))).toBe(true);
  await expect.poll(() => assetRequests(page).some((url) => /construction-[^/]*\.js/.test(url))).toBe(true);

  await page.reload();
  await expect(page).toHaveURL(/#\/dashboard\?tab=economy$/);
  await expect(page.locator('[role="tabpanel"]')).toHaveAttribute('aria-labelledby', 'dash-tab-economy');
  await page.getByRole('tab', { name: '时代窗口与无金剪刀差', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard$/);

  await page.goto('./#/dashboard?tab=economy&theater=naval&foo=bar');
  await expect(page).toHaveURL(/#\/dashboard\?tab=economy$/);
  await expect(page.locator('.dash-fallback-banner')).toHaveCount(0);
});

test('issue 1796 economy deep links reproduce production, payoff, construction and relic tool values', async ({ page }) => {
  await openThemed(page, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  await expect(page.locator('#dash-econ-resources')).toContainText('胡斯革新');
  const resources = page.locator('#dash-econ-resources');
  for (const text of ['孟加拉', '撒克逊', '中国', '女真', '契丹', '高丽', '越南', '主动切换近战形态', '帝王时代峰值']) await expect(resources).toContainText(text);
  await expect(resources).not.toContainText('1738');
  await expect(resources).not.toContainText('1740');
  await expect(page.getByRole('button', { name: /展开全部 19 组/ })).toBeVisible();
  await expect(page.locator('#dash-econ-payoff')).toContainText('单程 3 格');
  await expect(page.locator('#dash-econ-payoff')).not.toContainText('往返 3 格');
  await expect(page.locator('#dash-econ-construction')).toContainText('tc=1');
  await expect(page.locator('#dash-econ-construction')).toContainText('西西里初始石料 +100 石');
  await expect(page.locator('#dash-econ-relic')).toContainText('无神论未生效');
  await expect(page.locator('#dash-econ-relic')).not.toContainText('无神论敌对修正');

  const persianCard = page.locator('.econ-a2-card').first();
  await expect(persianCard).toContainText('50 木材');
  await expect(persianCard).toContainText('0 黄金');
  await expect(persianCard).toContainText('13 村民');
  const productionHref = await persianCard.getByRole('link', { name: '生产验算', exact: true }).getAttribute('href');
  expect(productionHref).toBeTruthy();
  expect([...new URLSearchParams(productionHref!.split('?')[1]).keys()]).toHaveLength(6);
  await gotoExtractedHref(page, productionHref!);
  await expect(page.locator('main')).toContainText('50');
  await expect(page.locator('main')).toContainText('13');

  await openThemed(page, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  const vietnamRow = page.locator('#dash-econ-payoff .econ-payoff-row').first();
  await expect(vietnamRow).toContainText('越南');
  await expect(vietnamRow).toContainText('2:19');
  const payoffHref = await vietnamRow.getByRole('link', { name: '回本验算', exact: true }).getAttribute('href');
  expect([...new URLSearchParams(payoffHref!.split('?')[1]).keys()]).toHaveLength(10);
  await gotoExtractedHref(page, payoffHref!);
  await expect(page.locator('main')).toContainText('2:19');

  await openThemed(page, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  const gtrLink = page.getByRole('link', { name: '单独测算大干道', exact: true });
  const gtrHref = await gtrLink.getAttribute('href');
  expect(gtrHref).toBeTruthy();
  const gtrParams = new URLSearchParams(gtrHref!.split('?')[1]);
  expect([...gtrParams.keys()]).toHaveLength(10);
  expect(gtrParams.get('civ')).toBe('Hindustanis');
  expect(gtrParams.get('target')).toBe('506');
  expect(gtrParams.get('wood')).toBe('0');
  expect(gtrParams.get('gold')).toBe('10');
  expect(gtrParams.get('distance')).toBe('3');
  await gtrLink.click();
  await expect(page).toHaveURL(/#\/eco-payoff\?/);
  await expect(page.locator('main')).toContainText('25:30');
  await expect(page.locator('main')).not.toContainText('暂无有限的等采集平衡时间');

  await openThemed(page, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  const spainConstruction = page.locator('#dash-econ-construction .econ-card').first().locator('.econ-construction-row', { hasText: '西班牙' }).first();
  await expect(spainConstruction).toContainText('76.92 秒');
  const constructionHref = await spainConstruction.getByRole('link', { name: '施工验算', exact: true }).getAttribute('href');
  expect([...new URLSearchParams(constructionHref!.split('?')[1]).keys()]).toHaveLength(11);
  await gotoExtractedHref(page, constructionHref!);
  await expect(page.locator('main')).toContainText('76.92');

  await openThemed(page, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  const sicilyCastleRow = page.locator('#dash-econ-construction .econ-card').first().locator('.econ-construction-row', { hasText: '西西里' }).first();
  await expect(sicilyCastleRow).toContainText('66.67 秒');
  const tc0Link = sicilyCastleRow.getByRole('link', { name: 'tc=0 对照', exact: true });
  const tc0Href = await tc0Link.getAttribute('href');
  expect(tc0Href).toBeTruthy();
  const tc0Params = new URLSearchParams(tc0Href!.split('?')[1]);
  expect([...tc0Params.keys()]).toHaveLength(11);
  expect(tc0Params.get('tc')).toBe('0');
  await tc0Link.click();
  await expect(page).toHaveURL(/#\/construction\?/);
  await expect(page.getByTestId('construction-seconds')).toHaveText('100 秒');

  await openThemed(page, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  const persiansTc = page.locator('#dash-econ-construction .econ-mini-row', { hasText: '波斯 · 城镇中心' }).first();
  const simHref = await persiansTc.getAttribute('href');
  expect(simHref).toContain('/building/109?');
  expect(simHref).not.toContain('team=');
  expect([...new URLSearchParams(simHref!.split('?')[1]).keys()]).toEqual(['tab', 'civ', 'age', 'techs']);
  await gotoExtractedHref(page, simHref!);
  await expect(page.locator('main')).toContainText('4800');

  await openThemed(page, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  const aztecsRelic = page.locator('#dash-econ-relic .econ-relic-row', { hasText: '阿兹特克' }).first();
  const relicHref = await aztecsRelic.getAttribute('href');
  expect([...new URLSearchParams(relicHref!.split('?')[1]).keys()]).toHaveLength(7);
  expect(relicHref).not.toContain('trade');
  expect(relicHref).not.toContain('atheism=multiple');
  await gotoExtractedHref(page, relicHref!);
  await expect(page.locator('main')).toContainText('79.8');
  await expect(page.locator('main')).toContainText('798');
});

test('issue 1796 collapse expansion keeps focus and construction/relic channel failures stay isolated', async ({ page, browser, baseURL }) => {
  await openThemed(page, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  await page.getByRole('button', { name: '回本最慢', exact: true }).click();
  await expect(page.locator('#dash-econ-payoff')).toContainText('33 文明');
  const payoffExpand = page.locator('#dash-econ-payoff .econ-expand').first();
  await payoffExpand.click();
  await expect(payoffExpand).toHaveAttribute('aria-expanded', 'true');
  await expect(payoffExpand).toBeFocused();
  await expect(page.locator('#dash-econ-production .econ-card').first()).toContainText('40 文明');
  const productionExpand = page.locator('#dash-econ-production .econ-card').first().locator('.econ-expand');
  await productionExpand.click();
  await expect(productionExpand).toHaveAttribute('aria-expanded', 'true');
  await expect(productionExpand).toBeFocused();

  const abortConstruction = (route: import('@playwright/test').Route) => route.abort();
  const isolatedContext = await browser.newContext({ baseURL });
  await isolatedContext.route(/assets\/dashboardEconomyConstruction-[^/]*\.js$/, abortConstruction);
  const isolated = await isolatedContext.newPage();
  const isolatedErrors: string[] = [];
  errors.set(isolated, isolatedErrors);
  isolated.on('pageerror', (error) => isolatedErrors.push(error.message));
  isolated.on('console', (message) => {
    if (message.type() === 'error') isolatedErrors.push(message.text());
  });
  await openThemed(isolated, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  await expect(isolated.locator('#dash-econ-construction .dash-error')).toContainText('切片数据加载失败');
  await expect(isolated.locator('#dash-econ-construction')).toContainText('石料减免');
  await expect(isolated.locator('#dash-econ-resources')).toContainText('胡斯革新');
  await expect(isolated.locator('#dash-econ-relic')).toContainText('阿兹特克');
  await isolatedContext.unroute(/assets\/dashboardEconomyConstruction-[^/]*\.js$/, abortConstruction);
  isolatedErrors.splice(0);
  await isolated.locator('#dash-econ-construction').getByRole('button', { name: '重新加载当前切片', exact: true }).click();
  await expect(isolated.locator('#dash-econ-construction')).toContainText('西西里');
  expect(isolatedErrors).toEqual([]);
  await isolated.close();
  await isolatedContext.close();

  let relicAssetCount = 0;
  const abortRelicData = (route: import('@playwright/test').Route) => {
    relicAssetCount += 1;
    if (relicAssetCount === 1) void route.continue();
    else void route.abort();
  };
  const relicContext = await browser.newContext({ baseURL });
  await relicContext.route(/assets\/relicIncome-[^/]*\.js$/, abortRelicData);
  const relicPage = await relicContext.newPage();
  const relicErrors: string[] = [];
  relicPage.on('pageerror', (error) => relicErrors.push(error.message));
  relicPage.on('console', (message) => {
    if (message.type() === 'error') relicErrors.push(message.text());
  });
  await openThemed(relicPage, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  await expect(relicPage.locator('.dash-error').last()).toContainText('切片数据加载失败');
  await expect(relicPage.locator('#dash-econ-construction')).toContainText('西西里');
  await expect(relicPage.locator('#dash-econ-payoff')).toContainText('越南');
  await relicContext.unroute(/assets\/relicIncome-[^/]*\.js$/, abortRelicData);
  relicErrors.splice(0);
  await relicPage.getByRole('button', { name: '重新加载当前切片', exact: true }).click();
  await expect(relicPage.locator('#dash-econ-relic')).toContainText('阿兹特克');
  expect(relicErrors).toEqual([]);
  await relicPage.close();
  await relicContext.close();
});

test('issue 1796 economy four widths both themes nowrap font image and axe contrast audit', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, permissions: ['clipboard-read', 'clipboard-write'], serviceWorkers: 'block' });
  const page = await context.newPage();
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (error) => list.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') list.push(message.text());
  });
  await openThemed(page, '/dashboard?tab=economy', { width: 1280, height: 800 }, 'light');
  await expect(page.locator('#dash-econ-resources')).toContainText('胡斯革新');
  await page.getByRole('button', { name: '复制当前视图链接', exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('/dashboard/?tab=economy');

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 960, height: 800 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openThemed(page, '/dashboard?tab=economy', viewport, theme);
      await expect(page.locator('#dash-econ-resources')).toContainText('胡斯革新');
      const audit = await page.evaluate(() => {
        const visible = [...document.querySelectorAll('body *')].filter((el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
        });
        const fontSizes = visible.flatMap((el) => ((el.textContent ?? '').trim() ? [Number.parseFloat(getComputedStyle(el).fontSize)] : []));
        const nowrapBad = [...document.querySelectorAll('.nw')].filter((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1;
        }).length;
        return {
          overflow: document.documentElement.scrollWidth > innerWidth,
          minFont: Math.min(...fontSizes),
          nowrapBad,
          brokenImages: [...document.images].filter((img) => img.complete && img.naturalWidth === 0).length,
          currentNav: document.querySelectorAll('nav.mainnav [aria-current="page"]').length,
          tradeLinks: [...document.querySelectorAll('a')].filter((a) => a.getAttribute('href')?.includes('trade')).length,
        };
      });
      expect(audit, `${viewport.width} ${theme}`).toMatchObject({ overflow: false, nowrapBad: 0, brokenImages: 0, currentNav: 1, tradeLinks: 0 });
      expect(audit.minFont).toBeGreaterThanOrEqual(12);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations.filter((violation) => violation.id === 'color-contrast'), `${viewport.width} ${theme}`).toEqual([]);
    }
  }
  await context.close();
});
