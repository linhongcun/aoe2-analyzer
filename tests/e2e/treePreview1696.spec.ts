import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

async function ready(page: Page) {
  await expect(page.locator('.tree .tcell').first()).toBeVisible();
}

async function openHover(page: Page, target: Locator) {
  await target.hover();
  const card = page.locator('#tree-node-preview');
  await expect(card).toBeVisible({ timeout: 2500 });
  return card;
}

async function closeHover(page: Page) {
  await page.mouse.move(2, 2);
  await expect(page.locator('#tree-node-preview')).toHaveCount(0, { timeout: 2000 });
}

async function pickCiv(page: Page, id: string, en: string) {
  await page.locator(`#${id}`).click();
  await page.locator('.cp-panel .cp-q').fill(en);
  await page.locator(`.cp-panel [role="option"][data-civ="${en}"]`).click();
  await expect(page.locator(`#${id}`)).toHaveAttribute('data-value', en);
}

function intersects(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

for (const theme of ['light', 'dark'] as const) {
  test(`#1696 ${theme}：桌面悬停内容定位、相邻替换、键盘 Esc、层级与 axe`, async ({ page }) => {
    const errors = watch(page);
    await page.addInitScript((pref) => localStorage.setItem('aoe2-theme', pref), theme);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/civ/Malians#techtree');
    await ready(page);

    const tigui = page.locator('a.tcell[href*="/tech/576?"]');
    const card = await openHover(page, tigui);
    await expect(card).toHaveAttribute('role', 'tooltip');
    await expect(card).toContainText('蛮王');
    await expect(card).toContainText('Tigui · 独特科技');
    await expect(card).toContainText('城镇中心无驻扎单位亦能自动射箭。');
    await expect(card).toContainText('马里 · 树中可用');
    await expect(card).toContainText('目录基础值');
    await expect(card).toContainText('研究费');
    await expect(card).toContainText('200 食物');
    await expect(card).toContainText('300 木材');
    await expect(card).toContainText('研究时间');
    await expect(card).toContainText('40 秒');
    await expect(tigui).toHaveAttribute('aria-describedby', 'tree-node-preview');
    expect(await tigui.getAttribute('title')).toBeNull();

    const anchorBox = await tigui.boundingBox();
    const cardBox = await card.boundingBox();
    expect(anchorBox).toBeTruthy();
    expect(cardBox).toBeTruthy();
    expect(intersects(cardBox!, anchorBox!)).toBe(false);
    expect(cardBox!.x).toBeGreaterThanOrEqual(0);
    expect(cardBox!.y).toBeGreaterThanOrEqual(0);
    expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(1280);
    expect(cardBox!.y + cardBox!.height).toBeLessThanOrEqual(900);

    const deadly = page.locator('a.tcell[href*="/tech/577?"]');
    await deadly.hover();
    await expect(card).toContainText('骑兵攻击力 +5。');
    await expect(card).not.toContainText('城镇中心无驻扎单位');
    await closeHover(page);

    await tigui.focus();
    await expect(card).toBeVisible({ timeout: 1200 });
    expect(await page.evaluate(() => document.activeElement?.textContent)).not.toBeNull();
    expect(await page.evaluate(() => document.activeElement instanceof HTMLAnchorElement && document.activeElement.href.includes('/tech/576'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement instanceof HTMLAnchorElement && document.activeElement.href.includes('/tech/576'))).toBe(true);
    await page.waitForTimeout(550);
    await expect(card).toHaveCount(0);
    await page.keyboard.press('Tab');
    await tigui.focus();
    await expect(card).toBeVisible({ timeout: 1200 });

    const previewZ = await card.evaluate((el) => Number(getComputedStyle(el).zIndex));
    expect(previewZ).toBeLessThan(50);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.locator('.cmdk-mask')).toBeVisible();
    const hitPreview = await card.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + Math.min(20, rect.height / 2));
      return hit ? !!hit.closest('.cmdk-mask, .cmdk') : false;
    });
    expect(hitPreview).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.cmdk-mask')).toHaveCount(0);

    await tigui.hover();
    await expect(card).toBeVisible();
    const axe = await new AxeBuilder({ page }).include('#tree-node-preview').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('#1696 桌面：横滚跟随/滚出关闭、右缘翻转、resize 重夹取', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/civ/Malians#techtree');
  await ready(page);
  const tigui = page.locator('a.tcell[href*="/tech/576?"]');
  const card = page.locator('#tree-node-preview');
  await tigui.scrollIntoViewIfNeeded();
  const initialBox = await tigui.boundingBox();
  const centerDelta = initialBox!.x + initialBox!.width / 2 - 500;
  await page.locator('.tscroll').evaluate((el, delta) => {
    el.scrollLeft += delta;
  }, centerDelta);
  await tigui.focus();
  await expect(card).toBeVisible({ timeout: 1200 });
  const before = await tigui.boundingBox();
  await page.setViewportSize({ width: 1000, height: 760 });
  await expect(card).toBeVisible();
  const clampedBeforeScroll = await card.boundingBox();
  expect(clampedBeforeScroll!.x + clampedBeforeScroll!.width).toBeLessThanOrEqual(1001);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(card).toBeVisible();
  await page.locator('.tscroll').evaluate((el) => {
    el.scrollLeft += 140;
    el.dispatchEvent(new Event('scroll', { bubbles: true }));
  });
  await page.waitForTimeout(120);
  await expect(card).toBeVisible();
  const after = await tigui.boundingBox();
  expect(Math.abs(after!.x - before!.x)).toBeGreaterThan(80);
  expect(intersects((await card.boundingBox())!, after!)).toBe(false);

  await page.locator('.tscroll').evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
    el.dispatchEvent(new Event('scroll', { bubbles: true }));
  });
  await expect(card).toHaveCount(0, { timeout: 2000 });

  const lastHeader = page.locator('a.tbld').last();
  await openHover(page, lastHeader);
  const edgeAnchor = await lastHeader.boundingBox();
  const edgeCard = await card.boundingBox();
  expect(edgeCard!.x).toBeGreaterThanOrEqual(0);
  expect(edgeCard!.x + edgeCard!.width).toBeLessThanOrEqual(1280);
  expect(edgeCard!.x + edgeCard!.width).toBeLessThanOrEqual(edgeAnchor!.x + 2);

  await closeHover(page);
  await lastHeader.click();
  await expect(page).toHaveURL(/#\/building\/\d+\?civ=Malians/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Malians#techtree/);
  await ready(page);

  expect(errors).toEqual([]);
});

test('#1696 葡萄牙×法兰克：灰格双文明四态、详情主文明、城堡列头与列外大商站', async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/civ/Portuguese#techtree');
  await ready(page);
  await pickCiv(page, 'civ-tt-cmp', 'Franks');
  const card = page.locator('#tree-node-preview');

  const cases = [
    ['a.tcell[href*="/tech/602?"]', '葡萄牙 · 树中可用', '法兰克 · 树中可用'],
    ['a.tcell[href*="/unit/492?"]', '葡萄牙 · 树中可用', '法兰克 · 树中不可用'],
    ['a.tcell[href*="/tech/1452?"]', '葡萄牙 · 树中不可用', '法兰克 · 树中可用'],
    ['a.tcell[href*="/unit/39?"]', '葡萄牙 · 树中不可用', '法兰克 · 树中不可用'],
  ] as const;
  for (const [selector, main, cmp] of cases) {
    const target = page.locator(selector);
    await openHover(page, target);
    await expect(card.locator('.tnp-status-line').nth(0)).toHaveText(main);
    await expect(card.locator('.tnp-status-line').nth(1)).toHaveText(cmp);
  }
  await expect(page.locator('a.tcell[href*="/tech/1452?civ=Portuguese"]')).toHaveCount(1);

  const castle = page.locator('a.tbld[href*="/building/82?"]');
  await openHover(page, castle);
  await expect(card).toContainText('用于训练和升级你的独特单位，建造巨型投石机，以及研究科技。');
  await expect(card).toContainText('建筑列头');
  await expect(card).toContainText('650 石料');
  await expect(card).toContainText('200 秒');

  const feitoria = page.locator('.tother-link[href*="/building/1021?"]');
  await openHover(page, feitoria);
  await expect(card).toContainText('可被动产生木材、食物、黄金和石料资源。需要 20 人口。');
  await expect(card).toContainText('葡萄牙 · 列外建筑');
  await expect(card).toContainText('350 黄金');
  await expect(card).toContainText('300 石料');
  expect(errors).toEqual([]);
});

test.describe('#1696 390 触屏模拟', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('首次轻点底部预览、相邻替换、横拖防误触、详情与返回', async ({ page }) => {
    const errors = watch(page);
    await page.goto('./#/civ/Malians#techtree');
    await ready(page);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
    await expect(page.locator('.civ-tt-scroll-hint')).toHaveText('轻点图标预览，左右滑动浏览科技树。');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    const tigui = page.locator('a.tcell[href*="/tech/576?"]');
    await tigui.scrollIntoViewIfNeeded();
    await tigui.tap();
    const card = page.locator('#tree-node-preview');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('role', 'region');
    await expect(card).toContainText('城镇中心无驻扎单位亦能自动射箭。');
    await expect(card).toContainText('马里 · 树中可用');
    await expect(card.getByRole('button', { name: '关闭预览' })).toBeVisible();
    const detail = card.getByRole('link', { name: /查看详情/ });
    await expect(detail).toBeVisible();
    for (const target of [card.getByRole('button', { name: '关闭预览' }), detail]) {
      const box = await target.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    expect(page.url()).not.toContain('/tech/576');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    const scrollBeforeClose = await page.locator('.tscroll').evaluate((el) => el.scrollLeft);
    await card.getByRole('button', { name: '关闭预览' }).tap();
    await expect(card).toHaveCount(0);
    expect(await page.locator('.tscroll').evaluate((el) => el.scrollLeft)).toBe(scrollBeforeClose);
    expect(await page.evaluate(() => document.activeElement instanceof HTMLAnchorElement && document.activeElement.href.includes('/tech/576'))).toBe(true);

    await tigui.tap();
    await expect(card).toContainText('城镇中心无驻扎单位亦能自动射箭。');
    const deadly = page.locator('a.tcell[href*="/tech/577?"]');
    await deadly.tap();
    await expect(card).toContainText('骑兵攻击力 +5。');

    await card.getByRole('button', { name: '关闭预览' }).tap();
    await expect(card).toHaveCount(0);
    const beforeDrag = await page.locator('.tscroll').evaluate((el) => el.scrollLeft);
    const box = await tigui.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const y = box!.y + box!.height / 2;
    const x = box!.x + box!.width / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - i * 18, y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(250);
    const afterDrag = await page.locator('.tscroll').evaluate((el) => el.scrollLeft);
    expect(Math.abs(afterDrag - beforeDrag)).toBeGreaterThan(30);
    await expect(card).toHaveCount(0);
    expect(page.url()).not.toContain('/tech/576');

    await tigui.tap();
    await expect(card).toBeVisible();
    await card.getByRole('link', { name: /查看详情/ }).tap();
    await expect(page).toHaveURL(/#\/tech\/576\?civ=Malians/);
    await expect(page.locator('h1').first()).toContainText('蛮王');
    await page.goBack();
    await expect(page).toHaveURL(/#\/civ\/Malians#techtree/);
    await ready(page);

    await page.goto('./#/civ/Portuguese#techtree');
    await ready(page);
    await expect(page.locator('.tother-link[href*="/building/1021?"] .tother-go')).toHaveText('预览');
    await expect(page.locator('.tother-link[href*="/building/1021?"]')).toHaveAttribute('aria-label', /预览建筑/);
    expect(errors).toEqual([]);
  });
});
