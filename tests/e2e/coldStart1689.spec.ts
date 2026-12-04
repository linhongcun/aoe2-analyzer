import { expect, test, type Page } from '@playwright/test';

const TREES_CHUNK = /\/assets\/trees-[^/]+\.js(?:\?.*)?$/;
const GARRISON_CHUNK = /\/assets\/garrisonGeneral-[^/]+\.js(?:\?.*)?$/;

async function delayChunk(page: Page, pattern: RegExp, delayMs: number) {
  let hits = 0;
  await page.route(pattern, async (route) => {
    hits += 1;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    await route.continue();
  });
  return () => hits;
}

async function expectHistoryChapterActive(page: Page, navSelector: string) {
  await expect(page.locator(`${navSelector} [aria-current="location"]`)).toHaveText('更新日志');
}

async function expectAligned(page: Page, target: string) {
  await expect(page.locator(target)).toBeVisible();
  await expect.poll(async () => page.locator(target).evaluate((el) => el.getBoundingClientRect().top), { timeout: 8000 }).toBeLessThan(150);
  const top = await page.locator(target).evaluate((el) => el.getBoundingClientRect().top);
  expect(top).toBeGreaterThan(70);
}

test('1689 无可用文明排行单位在 trees 慢分片下仍落到更新日志', async ({ page }) => {
  const hits = await delayChunk(page, TREES_CHUNK, 800);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/unit/1699?tab=history');
  await expectAligned(page, '#unit-history');
  await expectHistoryChapterActive(page, '.ud-jump');
  expect(hits()).toBeGreaterThan(0);
  await expect(page.locator('#unit-reverse-counters')).toHaveAttribute('aria-busy', 'false');
  expect(await page.locator('#unit-history').evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(150);
});

test('1689 trees 晚到时用户上滚取消保持锁存，章节再次点击才重新补正', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let hits = 0;
  await page.route(TREES_CHUNK, async (route) => {
    hits += 1;
    await gate;
    await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/unit/1699?tab=history');
  await expectAligned(page, '#unit-history');
  const beforeWheel = await page.evaluate(() => window.scrollY);
  await page.mouse.move(640, 420);
  for (let i = 0; i < 3; i += 1) await page.mouse.wheel(0, -520);
  await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeLessThan(beforeWheel - 80);
  release();
  await expect(page.locator('#unit-reverse-counters')).toHaveAttribute('aria-busy', 'false');
  expect(await page.locator('#unit-history').evaluate((el) => el.getBoundingClientRect().top), 'late trees 不得抢回用户滚动').toBeGreaterThan(200);
  expect(hits).toBeGreaterThan(0);

  await page.locator('.ud-jump').getByRole('button', { name: '更新日志', exact: true }).click();
  await expectAligned(page, '#unit-history');
});

test('1689 焦点在普通按钮上按 PageUp 滚动后 late trees 不抢回锚点', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let hits = 0;
  await page.route(TREES_CHUNK, async (route) => {
    hits += 1;
    await gate;
    await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/unit/1699?tab=history');
  await expectAligned(page, '#unit-history');
  const focusedButton = page.locator('header .searchbtn');
  await focusedButton.focus();
  await expect(focusedButton).toBeFocused();
  const beforeKeyScroll = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('PageUp');
  await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeLessThan(beforeKeyScroll - 80);
  release();
  await expect(page.locator('#unit-reverse-counters')).toHaveAttribute('aria-busy', 'false');
  expect(await page.locator('#unit-history').evaluate((el) => el.getBoundingClientRect().top), '按钮焦点 PageUp 后 late trees 不得抢回').toBeGreaterThan(200);
  expect(hits).toBeGreaterThan(0);
});

test('1689 焦点在普通链接上按 PageDown 滚动后 late trees 不抢回锚点', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let hits = 0;
  await page.route(TREES_CHUNK, async (route) => {
    hits += 1;
    await gate;
    await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/unit/1699?tab=history');
  await expectAligned(page, '#unit-history');
  const focusedLink = page.locator('header nav a').first();
  await focusedLink.focus();
  await expect(focusedLink).toBeFocused();
  const beforeKeyScroll = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('PageDown');
  await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeGreaterThan(beforeKeyScroll + 40);
  release();
  await expect(page.locator('#unit-reverse-counters')).toHaveAttribute('aria-busy', 'false');
  expect(await page.evaluate(() => window.scrollY), '链接焦点 PageDown 后 late trees 不得抢回').toBeGreaterThan(beforeKeyScroll + 40);
  expect(hits).toBeGreaterThan(0);
});

test('1689 建筑 A 类在 trees 与 garrisonGeneral 慢分片下等待终态后落点稳定', async ({ page }) => {
  const treeHits = await delayChunk(page, TREES_CHUNK, 700);
  const garrisonHits = await delayChunk(page, GARRISON_CHUNK, 900);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/building/79?tab=history');
  await expectAligned(page, '#building-history');
  await expectHistoryChapterActive(page, '.bd-jump');
  expect(treeHits()).toBeGreaterThan(0);
  await expect.poll(garrisonHits, { timeout: 5000 }).toBeGreaterThan(0);
  await expect(page.locator('[data-t="bcr-garrison-loading"]')).toHaveCount(0);
  await expectAligned(page, '#building-history');
});

test('1689 garrisonGeneral 错误作为终态不悬挂落点补正', async ({ page }) => {
  let hits = 0;
  await page.route(GARRISON_CHUNK, async (route) => {
    hits += 1;
    await route.abort();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/building/79?tab=history');
  await expectAligned(page, '#building-history');
  await expect.poll(() => hits).toBeGreaterThan(0);
  await expect(page.locator('[data-t="bcr-garrison-error"]')).toBeVisible();
  await expectAligned(page, '#building-history');
  await expectHistoryChapterActive(page, '.bd-jump');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
