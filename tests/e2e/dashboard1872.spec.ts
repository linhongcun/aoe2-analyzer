import { expect, test, type Page } from '@playwright/test';

const FORBIDDEN_TRAP_MINUTES = `${95}.${6}`;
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

async function openTab(page: Page, route: string, viewport = { width: 1280, height: 900 }, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize(viewport);
  await page.goto(`./#${route}`, { waitUntil: 'networkidle' });
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.getByRole('heading', { level: 1, name: '1v1 数据看板' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function nowrapViolations(page: Page, selector = '#dashboard'): Promise<string[]> {
  return page.locator(selector).evaluate((root) => {
    const bad: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('.nw')) {
      const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (!rects.length) continue;
      const tops = new Set(rects.map((r) => Math.round(r.top)));
      if (tops.size > 1) bad.push(`${el.tagName}.${el.className}:${el.textContent?.trim().slice(0, 32) ?? ''}:tops=${tops.size}`);
    }
    return bad.slice(0, 10);
  });
}

test('issue 1872 economy: 05 passive gold & 3-relic map, #/production jump, 06 200-pop & hybrid map', async ({ page }) => {
  await openTab(page, '/dashboard?tab=economy');
  const relic = page.locator('#dash-econ-relic');
  await expect(relic).toContainText('非金矿产金与圣物杠杆');
  await expect(relic).toContainText('54 个文明');
  await expect(relic).toContainText('3.00 金/人口/分');
  await expect(relic).toContainText('2.46 金/船/分');
  await expect(relic).toContainText('约 2.21 金/人口/分');
  await expect(relic).toContainText('1 座兵营');
  await expect(relic).toContainText('6 名伐木工');

  const popHybrid = page.locator('#dash-econ-pop-hybrid');
  await expect(popHybrid).toContainText('200 人口空间效率与混合图食物木耗');
  await expect(popHybrid).toContainText('孟加拉');
  await expect(popHybrid).toContainText('34.29');
  await popHybrid.getByRole('button', { name: '农田', exact: true }).click();
  await expect(popHybrid).toContainText('高棉');
  await expect(popHybrid).toContainText('30.21');
  await popHybrid.getByRole('button', { name: /展开全部 56 国/ }).click();
  await expect(popHybrid.getByRole('button', { name: '收起并列组' })).toBeVisible();
  await expect(popHybrid).toContainText('31.30 木/千食');
  await expect(popHybrid).toContainText('1/5.11');
  await expect(popHybrid).toContainText('1/3.49');
  await expect(popHybrid).toContainText('86.6 分钟');
  await expect(popHybrid).toContainText('91.1 分钟');
  expect(await popHybrid.innerText()).not.toContain(FORBIDDEN_TRAP_MINUTES);

  // 点击瓦兰吉联合供给复算直链，落地 #/production 无报错且实显 41 渔船与 +0.16 金余量
  const jointBtn = relic.locator('[data-three-relic-id="varangians-hersir-joint"] a');
  await jointBtn.click();
  await expect(page).toHaveURL(/#\/production\?.*civ=Varangians.*relics=3.*ships=41/);
  await expect(page.locator('.prod-errors')).toHaveCount(0);
  await expect(page.locator('main')).toContainText('41');
  await expect(page.locator('main')).toContainText('0.16');
});

test('issue 1872 windows & nogold: eco cliff span switch, dual compare links & nogold age boundary', async ({ page }) => {
  await openTab(page, '/dashboard');
  const cliff = page.locator('#dash-windows-eco-cliff');
  await expect(cliff).toBeVisible();
  await expect(cliff).toContainText('亚美尼亚');
  await expect(cliff).toContainText('−2.5');
  await expect(cliff).toContainText('阿兹特克');
  await expect(cliff).toContainText('蒙古');
  await expect(cliff.locator('[data-eco-cliff-civ="Armenians"] a').first()).toHaveAttribute('href', /compare\?a=Armenians&age=3#compare-eval/);
  await expect(cliff.locator('[data-eco-cliff-civ="Armenians"] a').nth(1)).toHaveAttribute('href', /compare\?a=Armenians#compare-eval/);

  await cliff.getByRole('button', { name: '封建至帝王', exact: true }).click();
  await expect(cliff).toContainText('凯尔特');
  await expect(cliff.locator('[data-eco-cliff-civ="Celts"] a').first()).toHaveAttribute('href', /compare\?a=Celts&age=2#compare-eval/);

  await cliff.getByRole('button', { name: /展开全部 56 国/ }).click();
  await expect(cliff.getByRole('button', { name: /收起至 Top 5/ })).toBeVisible();

  await openTab(page, '/dashboard?tab=nogold');
  const ngEco = page.locator('#dash-nogold-eco');
  await expect(ngEco).toBeVisible();
  await expect(ngEco.getByTestId('nogold-eco-gains')).toContainText('越南');
  await expect(ngEco.getByTestId('nogold-eco-gains')).toContainText('+2.7');
  await expect(ngEco.getByTestId('nogold-eco-drops')).toContainText('波希米亚');
  await expect(ngEco.getByTestId('nogold-eco-drops')).toContainText('−4.8');

  // 切顶部城堡，验证左栏仅 2 国正增幅 + 诚实边界说明
  await page.locator('#dash-scissors [aria-label="时代"] button', { hasText: '城堡' }).click();
  const castleGains = ngEco.getByTestId('nogold-eco-gains');
  await expect(castleGains).toContainText('仅 2 国正增幅');
  await expect(castleGains.locator('li')).toHaveCount(2);
  await expect(castleGains).toContainText('萨拉森');
  await expect(castleGains).toContainText('勃艮第');
  await expect(castleGains).toContainText('不把负值强塞进逆转榜');

  await ngEco.getByRole('button', { name: /展开全部 56 国\s*经济轴变化/ }).click();
  await expect(ngEco.getByTestId('nogold-eco-all-table')).toBeVisible();
  await expect(ngEco.getByRole('button', { name: /收起至 Top 5/ })).toBeVisible();
});

test('issue 1872 combat: 14 cards, Persian Parthian before/after PK hits 17 vs 28 & 2C class 39 / traction treb', async ({ page }) => {
  await openTab(page, '/dashboard?tab=combat');
  const bp = page.locator('#dash-combat-breakpoints');
  await expect(bp).toContainText('显示 14 / 14 张对比卡');
  const persian = bp.locator('[data-breakpoint-id="persians-castle-parthian-ca"]');
  await expect(persian).toContainText('14 箭');
  await expect(persian).toContainText('24 箭');
  await expect(persian).toContainText('17 次');
  await expect(persian).toContainText('28 次');
  await expect(persian.locator('.combat-acc-align')).toContainText('攻击方命中率 85%');

  const mech = page.locator('#dash-combat-special');
  await expect(mech.locator('[data-mechanism-id="royal-heirs-class39"]')).toContainText('12 个单位');
  await expect(mech.locator('[data-mechanism-id="traction-treb-ram-armor"]')).toContainText('6.52×');
  await expect(mech.locator('[data-mechanism-id="traction-treb-ram-armor"]')).toContainText('5 伤 / 23 击');
  await expect(mech.locator('[data-mechanism-id="traction-treb-ram-armor"]')).toContainText('1 伤 / 150 击');

  const beforeHref = await persian.getByRole('link', { name: '变化前 PK 1v1' }).getAttribute('href');
  const afterHref = await persian.getByRole('link', { name: '变化后 PK 1v1' }).getAttribute('href');
  expect(beforeHref).toBeTruthy();
  expect(afterHref).toBeTruthy();

  await page.goto(`./#${beforeHref!.replace(/^#/, '')}`, { waitUntil: 'networkidle' });
  await expect(page.locator('#duel')).toContainText('击杀所需次数');
  const beforeRow = page.locator('#duel tr', { hasText: '击杀所需次数' }).first();
  await expect(beforeRow.locator('td').nth(1)).toHaveText('17');

  await page.goto(`./#${afterHref!.replace(/^#/, '')}`, { waitUntil: 'networkidle' });
  const afterRow = page.locator('#duel tr', { hasText: '击杀所需次数' }).first();
  await expect(afterRow.locator('td').nth(1)).toHaveText('28');
});

test('issue 1872 responsive 360/390/1280 & light/dark: zero overflow and single-line .nw tokens', async ({ page }) => {
  test.setTimeout(180000);
  const routes = ['/dashboard', '/dashboard?tab=nogold', '/dashboard?tab=economy', '/dashboard?tab=combat'] as const;
  const viewports = [
    { width: 360, height: 760 },
    { width: 390, height: 844 },
    { width: 1280, height: 900 },
  ] as const;

  for (const viewport of viewports) {
    for (const route of routes) {
      for (const theme of ['light', 'dark'] as const) {
        await openTab(page, route, viewport, theme);
        await page.waitForTimeout(350);
        const label = `${theme} ${viewport.width} ${route}`;
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label).toBe(true);
        expect(await nowrapViolations(page), label).toEqual([]);
      }
    }
  }
});
