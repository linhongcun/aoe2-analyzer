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

function evalRequests(page: Page): string[] {
  return (page as unknown as { __evalRequests?: string[] }).__evalRequests ?? [];
}

test.beforeEach(({ page }) => {
  const requests: string[] = [];
  (page as unknown as { __evalRequests?: string[] }).__evalRequests = requests;
  page.on('request', (request) => {
    if (/civ_evaluation[^/]*\.json/.test(request.url())) requests.push(request.url());
  });
});

test('issue 1794 dashboard: /dashboard/ static 200, cold land zero naval bytes, lazy age/naval slices and deterministic baselines', async ({
  page,
  baseURL,
}) => {
  const response = await page.request.get(`${baseURL}dashboard/`);
  expect(response.status()).toBe(200);

  await openThemed(page, '/dashboard', { width: 1280, height: 800 }, 'light');
  await expect(page.getByRole('heading', { level: 1, name: '1v1 数据看板' })).toBeVisible();
  await expect(page.locator('nav.mainnav [aria-current="page"]')).toHaveCount(1);
  await expect(page.locator('[role="tablist"]')).toHaveCount(1);
  await expect(page.locator('[role="tab"]')).toHaveCount(4);
  await expect(page.getByRole('tab', { name: '时代窗口与无金剪刀差', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: '破阈值天花板与早一时代解锁', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: '资源与经济杠杆', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: '战斗断点与团队红利', exact: true })).toBeVisible();
  await expect(page.locator('#dash-scissors')).toContainText('孟加拉');
  await expect(page.locator('#dash-scissors')).toContainText('−3.81');
  await expect(page.locator('#dash-age-windows')).toContainText('西西里');
  await expect(page.locator('#dash-polarization')).toContainText('葡萄牙');
  await expect.poll(() => evalRequests(page).filter((url) => url.includes('naval')).length).toBe(0);
  for (const pattern of [
    /civ_evaluation-[^/]*\.json/,
    /civ_evaluation_a4_none-[^/]*\.json/,
    /civ_evaluation_a3_full-[^/]*\.json/,
    /civ_evaluation_a2_full-[^/]*\.json/,
  ]) {
    expect(
      evalRequests(page).some((url) => pattern.test(url)),
      String(pattern),
    ).toBe(true);
  }
  expect(evalRequests(page).some((url) => url.includes('a3_none') || url.includes('a2_none'))).toBe(false);

  await page.locator('#dash-scissors .dash-segmented').first().getByRole('button', { name: '城堡', exact: true }).click();
  await expect(page.locator('#dash-scissors')).toContainText('−3.74');
  await expect.poll(() => evalRequests(page).some((url) => /civ_evaluation_a3_none-[^/]*\.json/.test(url))).toBe(true);
  await page.locator('#dash-scissors .dash-segmented').first().getByRole('button', { name: '封建', exact: true }).click();
  await page.locator('#dash-scissors .dash-segmented').nth(1).getByRole('button', { name: '缺金主战 4 轴峰值', exact: true }).click();
  await expect(page.locator('#dash-scissors')).toContainText('女真');
  await expect.poll(() => evalRequests(page).some((url) => /civ_evaluation_a2_none-[^/]*\.json/.test(url))).toBe(true);

  const navalBefore = evalRequests(page).filter((url) => url.includes('naval')).length;
  await page.getByRole('button', { name: '海战 6 维', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard\?theater=naval$/);
  await expect(page.locator('#dash-naval')).toContainText('柏柏尔');
  await expect(page.locator('#dash-naval')).toContainText('8.72');
  await expect.poll(() => evalRequests(page).filter((url) => /civ_evaluation_naval_a4-[^/]*\.json/.test(url)).length).toBe(1);
  expect(evalRequests(page).filter((url) => url.includes('naval')).length).toBe(navalBefore + 1);
});

test('issue 1794 dashboard URL normalization, one-time unknown tab notice, expansion ties and naval locked states', async ({ page }) => {
  await openThemed(page, '/dashboard?tab=windows', { width: 1280, height: 800 }, 'light');
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.locator('.dash-fallback-banner')).toHaveCount(0);

  await page.goto('./#/dashboard?tab=nope');
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.locator('.dash-fallback-banner')).toContainText('未找到「nope」看板视图');
  await page.getByRole('button', { name: '关闭提示', exact: true }).click();
  await expect(page.locator('.dash-fallback-banner')).toHaveCount(0);
  await page.goto('about:blank');
  await page.goto('./#/dashboard?tab=nope');
  await expect(page.locator('.dash-fallback-banner')).toContainText('未找到「nope」看板视图');
  await page.reload();
  await expect(page.locator('.dash-fallback-banner')).toHaveCount(0);

  await page.goto('./#/dashboard');
  const balanced = page.locator('#dash-polarization .dash-subcard').nth(1);
  await expect(balanced.locator('.dash-mini-ranking > li')).toHaveCount(9);
  const polarized = page.locator('#dash-polarization .dash-subcard').nth(2);
  await expect(polarized.locator('.dash-mini-ranking > li')).toHaveCount(8);
  await polarized.getByRole('button', { name: /含缺轴全 56 国/ }).click();
  await expect(polarized.locator('.dash-mini-ranking > li').first()).toContainText('阿兹特克');
  await expect(polarized.locator('.dash-mini-ranking > li').first()).toContainText('无骑兵线 (0.0)');
  await polarized.getByRole('button', { name: /展开全部 56 国/ }).click();
  await expect(polarized.locator('.dash-mini-ranking > li')).toHaveCount(56);

  await page.goto('./#/dashboard?theater=naval');
  await page.getByRole('button', { name: '封建', exact: true }).click();
  await expect(page.locator('#dash-naval')).toContainText('本时代未解锁');
  await expect(page.locator('#dash-naval')).toContainText('马来');
  await expect(page.locator('#dash-naval')).toContainText('波斯');
  await expect(page.locator('.dash-rep-link').first()).toHaveAttribute('href', '#/compare?a=Malay&b=Persians&theater=naval&age=2#compare-eval');
  await expect(page.locator('nav.mainnav [aria-current="page"]')).toHaveCount(1);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '菜单', exact: true }).click();
  const panel = page.locator('#tools-menu');
  const dashboardLink = panel.getByRole('link', { name: /1v1 数据看板/ });
  await expect(dashboardLink).toBeVisible();
  await expect(dashboardLink).toHaveAttribute('aria-current', 'page');
  expect(await dashboardLink.evaluate((el) => el.closest('details')?.open)).toBe(true);
});

test('issue 1794 dashboard isolated slice failure retries only the failed slice while loaded topics stay usable', async ({ page }) => {
  const abortA3None = (route: import('@playwright/test').Route) => route.abort();
  await page.route(/civ_evaluation_a3_none-[^/]*\.json$/, abortA3None);
  await openThemed(page, '/dashboard', { width: 1280, height: 800 }, 'light');
  await expect(page.locator('#dash-age-windows')).toContainText('西西里');
  await expect(page.locator('#dash-polarization')).toContainText('葡萄牙');
  await page.locator('#dash-scissors .dash-segmented').first().getByRole('button', { name: '城堡', exact: true }).click();
  const errorCard = page.locator('#dash-scissors .dash-error');
  await expect(errorCard).toContainText('切片数据加载失败');
  await expect(errorCard).toContainText('城堡陆战缺金');
  await expect(page.locator('#dash-age-windows')).toContainText('瞿折罗');
  await expect(page.locator('#dash-scissors .dash-table')).toHaveCount(0);

  await page.unroute(/civ_evaluation_a3_none-[^/]*\.json$/, abortA3None);
  await errorCard.getByRole('button', { name: '重新加载当前切片', exact: true }).click();
  await expect(page.locator('#dash-scissors')).toContainText('−3.74');
  await expect(page.locator('#dash-scissors .dash-error')).toHaveCount(0);
  await expect(page.locator('#dash-age-windows')).toContainText('西班牙');
  errors.get(page)?.splice(0);
});

test('issue 1794 dashboard copy link, four widths, both themes, contrast and numeric nowrap audit', async ({ browser, baseURL }, info) => {
  void info;
  const context = await browser.newContext({ baseURL, permissions: ['clipboard-read', 'clipboard-write'], serviceWorkers: 'block' });
  const page = await context.newPage();
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (error) => list.push(error.message));
  await openThemed(page, '/dashboard?theater=naval', { width: 1280, height: 800 }, 'light');
  await page.getByRole('button', { name: '复制当前视图链接', exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('/dashboard/?theater=naval');

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 960, height: 800 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openThemed(page, '/dashboard', viewport, theme);
      await expect(page.locator('#dash-scissors')).toContainText('孟加拉');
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
        };
      });
      expect(audit, `${viewport.width} ${theme}`).toMatchObject({ overflow: false, nowrapBad: 0, brokenImages: 0, currentNav: 1 });
      expect(audit.minFont).toBeGreaterThanOrEqual(12);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(
        axe.violations.filter((violation) => violation.id === 'color-contrast'),
        `${viewport.width} ${theme}`,
      ).toEqual([]);
    }
  }
  await context.close();
});
