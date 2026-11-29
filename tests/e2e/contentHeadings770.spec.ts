import { expect, test, type Page } from '@playwright/test';

// #770：11 个内容页补 h1；标签由 h2 升级为 h1，但视觉保持原样（字体大小/位置不变）。
// 基线度量（修复前 h2，1280×900 / 360×900，pageTop = top + scrollY）：
// 列表页 .lhead 标题 28px/37.8px、margin-top 0、top=151；
// 直排标题页 22.5px/30.375px、margin-top 18.675px；关于数据 top=138（1280）/136（360）；
// #771 在地图/版本补丁标题上方加了面包屑（标题下移一行），两页 top 变为 170（1280）/170（360），字号/行高/边距不变。
// 开局时间线 .tl-title 40px/46px、margin-top 8px（360 由既有移动端设计隐藏）。
const LIST_HEADINGS = [
  ['/civs', '文明', { 1280: 127, 360: 111 }],
  ['/units', '单位', { 1280: 127, 360: 111 }],
  ['/techs', '科技', { 1280: 127, 360: 111 }],
  ['/buildings', '建筑', { 1280: 131, 360: 119 }],
  ['/bonuses', '文明加成', { 1280: 127, 360: 111 }],
  ['/dlc', 'DLC / 资料片', { 1280: 127, 360: 111 }],
] as const;

const LIST_STYLE = { fontSize: '28px', lineHeight: '37.8px', marginTop: '0px', marginBottom: '0px' };
const PLAIN_STYLE = { fontSize: '22.5px', lineHeight: '30.375px', marginTop: '18.675px', marginBottom: '18.675px' };
const MAPS_STYLE = { fontSize: '22.5px', lineHeight: '30.375px', marginTop: '3.375px', marginBottom: '6.75px' };
const PLAIN_HEADINGS = [
  ['/maps', '地图与开局', { 1280: 131, 360: 114 }, MAPS_STYLE],
  ['/patches', '更新历史', { 1280: 169, 360: 130 }, PLAIN_STYLE],
  ['/about-data', '关于数据', { 1280: 115, 360: 96 }, PLAIN_STYLE],
] as const;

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

async function singleTitle(page: Page, route: string, expected: string, style: Record<string, string>, top: number) {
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
  expect(box, `${route} h1 视觉应与修复前 h2 一致`).toEqual({ ...style, top, visible: true });
}

for (const [route, expected, tops] of LIST_HEADINGS)
  test(`#770 @1280 列表页 ${route} 有唯一 h1 且视觉不变`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await singleTitle(page, route, expected, LIST_STYLE, tops[1280]);
  });

for (const [route, expected, tops, style] of PLAIN_HEADINGS)
  test(`#770 @1280 ${route} 有唯一 h1 且视觉不变`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await singleTitle(page, route, expected, style, tops[1280]);
  });

for (const [route, expected, tops] of LIST_HEADINGS)
  test(`#770 @360 ${route} 有唯一 h1`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 900 });
    await singleTitle(page, route, expected, LIST_STYLE, tops[360]);
  });

for (const [route, expected, tops, style] of PLAIN_HEADINGS)
  test(`#770 @360 ${route} 有唯一 h1`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 900 });
    await singleTitle(page, route, expected, style, tops[360]);
  });

test('#770 @1280 开局时间线与跟练两个视图各有且仅有一个 h1', async ({ page }) => {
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
      marginTop: computed.marginTop,
      top: Math.round(rect.top + window.scrollY),
      visible: rect.width > 0 && rect.height > 0,
    };
  });
  expect(box).toEqual({ fontSize: '40px', lineHeight: '46px', marginTop: '8px', top: 255, visible: true });

  await page.goto('./#/builds?bo=feudal-drush-18&view=practice');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toContainText('18 人口封建民兵速攻');
});

for (const width of [360, 375, 390, 1280])
  test(`#770 ${width} 宽 10 路由都有唯一 h1、无横向滚动`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const routes = [...LIST_HEADINGS, ...PLAIN_HEADINGS, ['/builds?bo=feudal-drush-18', '18 人口封建民兵速攻']] as const;
    for (const [route, expected] of routes) {
      await page.goto('./#' + route);
      const h1 = page.locator('h1');
      await expect(h1, `${width} 宽 ${route} 应有且仅有一个 h1`).toHaveCount(1);
      await expect(h1).toContainText(expected);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} 宽 ${route} 不应横向滚动`).toBe(true);
    }
  });

for (const [route, expected] of [
  ['/glossary', '术语与缩写'],
  ['/game-guide', '一局与观赛入门'],
  ['/no-such-page', '找不到该页'],
] as const)
  test(`#770 既有 h1 页面不回退 ${route}`, async ({ page }) => {
    await page.goto('./#' + route);
    const h1 = page.locator('h1');
    await expect(h1).toHaveCount(1);
    await expect(h1).toContainText(expected);
  });
