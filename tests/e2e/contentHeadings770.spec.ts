import { expect, test, type Page } from '@playwright/test';

// #770：内容页唯一 h1。issue 1778 后六个百科目录页改用 CatalogShell 字阶，不再钉旧直排标题的像素位置。
// issue 1777 的关于数据页使用编辑风大标题，本表记录新导航壳下的实际位置。
const CATALOG_HEADINGS = [
  ['/civs', '文明'],
  ['/units', '单位'],
  ['/techs', '科技'],
  ['/buildings', '建筑'],
  ['/bonuses', '文明加成'],
  ['/maps', '标准随机地图'],
] as const;
const PLAIN_HEADINGS = [['/about-data', '关于数据', { 1280: 169, 360: 148 }]] as const;
const PLAIN_STYLE = { fontSize: '36px', lineHeight: '42.48px', marginTop: '0px', marginBottom: '18px' };

const failures = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  failures.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(failures.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function catalogTitle(page: Page, route: string, expected: string, width: number) {
  await page.goto('./#' + route);
  const h1 = page.locator('.cat-banner .lhead h1');
  await expect(h1, `${route} 应有且仅有一个目录 h1`).toHaveCount(1);
  await expect(h1).toHaveText(expected);
  const box = await h1.evaluate((element) => {
    const computed = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return { fontSize: computed.fontSize, marginTop: computed.marginTop, marginBottom: computed.marginBottom, visible: rect.width > 0 && rect.height > 0 };
  });
  expect(box).toEqual({ fontSize: width >= 900 ? '32px' : '24px', marginTop: '0px', marginBottom: '0px', visible: true });
  if (route === '/maps' && width < 900) {
    await page.goto('./#/maps?map=arabia');
    await expect(page.locator('h1'), `${route} 窄屏详情态应有唯一 h1`).toHaveCount(1);
    const backToList = page.getByRole('button', { name: '返回目录', exact: true });
    await expect(backToList).toBeVisible();
    await backToList.click();
    await expect(page).toHaveURL(/#\/maps$/);
    await expect(h1).toBeVisible();
  }
}

async function plainTitle(page: Page, route: string, expected: string, top: number) {
  await page.goto('./#' + route);
  const h1 = page.locator('h1');
  await expect(h1, `${route} 应有且仅有一个 h1`).toHaveCount(1);
  await expect(h1).toContainText(expected);
  const box = await h1.evaluate((element) => {
    const computed = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return {
      fontSize: computed.fontSize,
      lineHeight: computed.lineHeight,
      marginTop: computed.marginTop,
      marginBottom: computed.marginBottom,
      top: Math.round(rect.top + window.scrollY),
      visible: rect.width > 0 && rect.height > 0,
    };
  });
  expect(box, `${route} h1 视觉应与修复前 h2 一致`).toEqual({ ...PLAIN_STYLE, top, visible: true });
}

for (const [route, expected] of CATALOG_HEADINGS)
  test(`#770 @1280 目录页 ${route} 有唯一 shell h1`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await catalogTitle(page, route, expected, 1280);
  });

for (const [route, expected, tops] of PLAIN_HEADINGS)
  test(`#770 @1280 ${route} 有唯一 h1 且视觉不变`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await plainTitle(page, route, expected, tops[1280]);
  });

for (const [route, expected] of CATALOG_HEADINGS)
  test(`#770 @360 目录页 ${route} 有唯一 shell h1`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 900 });
    await catalogTitle(page, route, expected, 360);
  });

for (const [route, expected, tops] of PLAIN_HEADINGS)
  test(`#770 @360 ${route} 有唯一 h1`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 900 });
    await plainTitle(page, route, expected, tops[360]);
  });

test('#770 @1280 开局时间线视图有且仅有一个 h1', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/builds?bo=feudal-drush-18');
  const timeline = page.locator('h1');
  await expect(timeline).toHaveCount(1);
  await expect(timeline).toContainText('18 人口封建民兵速攻');
  const box = await timeline.evaluate((element) => {
    const computed = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return {
      fontSize: computed.fontSize,
      lineHeight: computed.lineHeight,
      visible: rect.width > 0 && rect.height > 0,
    };
  });
  expect(box).toEqual({ fontSize: '30px', lineHeight: '36px', visible: true });
});

for (const width of [360, 375, 390, 1280])
  test(`#770 ${width} 宽 8 路由都有唯一 h1、无横向滚动`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const routes = [
      ...CATALOG_HEADINGS,
      ...PLAIN_HEADINGS.map(([route, expected]) => [route, expected] as const),
      ['/builds?bo=feudal-drush-18', '18 人口封建民兵速攻'] as const,
    ] as const;
    for (const [route, expected] of routes) {
      await page.goto('./#' + route);
      const h1 = page.locator('h1');
      await expect(h1, `${width} 宽 ${route} 应有且仅有一个 h1`).toHaveCount(1);
      await expect(h1).toContainText(expected);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} 宽 ${route} 不应横向滚动`).toBe(true);
    }
  });

for (const [route, expected] of [['/no-such-page', '找不到该页']] as const)
  test(`#770 既有 h1 页面不回退 ${route}`, async ({ page }) => {
    await page.goto('./#' + route);
    const h1 = page.locator('h1');
    await expect(h1).toHaveCount(1);
    await expect(h1).toContainText(expected);
  });
