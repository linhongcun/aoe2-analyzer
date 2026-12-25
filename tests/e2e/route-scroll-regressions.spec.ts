/** 路由级滚位协调 R1 回归用例：覆盖冷进城堡无滚动后退再前进、已存 0/1px 温返回即时归位、科技折叠展开回程与 rankTech 异步取消。 */
import { installScrollApiCounters } from './helpers/routeScroll';
import { expect, nextFrames, openRoute, test } from './helpers/journey';

test('P1-1: cold enter castle without scrolling, back to paladin, then forward stays at top 0', async ({ page }) => {
  await openRoute(page, '/unit/569', '#unit h1', { viewport: { width: 390, height: 844 }, theme: 'light' });
  const castleLink = page.locator('#unit a[href="#/building/82"]').first();
  await castleLink.scrollIntoViewIfNeeded();
  await nextFrames(page, 3);
  const paladinY = await page.evaluate(() => window.scrollY);
  expect(paladinY).toBeGreaterThan(500);

  await castleLink.click();
  await expect(page.locator('#building h1')).toContainText('城堡');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  // 完全不滚动直接后退至游侠，再前进回城堡
  await page.goBack();
  await expect(page.locator('#unit h1')).toContainText('游侠');
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - paladinY)).toBeLessThanOrEqual(24);

  await page.goForward();
  await expect(page.locator('#building h1')).toContainText('城堡');
  await page.waitForTimeout(450);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('#building h1')).toBeInViewport();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('P1-2: warm POP restores saved 0px and 1px immediately without 3.5s delay or late writes', async ({ page }) => {
  test.setTimeout(60_000);
  for (const savedTarget of [0, 1] as const) {
    // 无介入对照组：须在 500ms 内归位，且 3.8s 后无迟到跳动
    await openRoute(page, '/building/82', '#building h1', { viewport: { width: 1280, height: 900 }, theme: 'light' });
    if (savedTarget > 0) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), savedTarget);
      await nextFrames(page, 3);
    }
    await page.locator('header.topbar a[href="#/"]').first().click();
    await expect(page.locator('#home')).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 650, behavior: 'instant' }));
    await nextFrames(page, 3);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(600);

    await page.goBack();
    await expect(page.locator('#building h1')).toContainText('城堡');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 500 }).toBeLessThanOrEqual(savedTarget + 2);
    const settledY = await page.evaluate(() => window.scrollY);
    expect(Math.abs(settledY - savedTarget)).toBeLessThanOrEqual(1);
    await page.evaluate(() => {
      const w = window as Window & { __p12LateWrites?: number; __p12OrigTo?: typeof window.scrollTo };
      if (!w.__p12OrigTo) w.__p12OrigTo = window.scrollTo.bind(window);
      w.__p12LateWrites = 0;
      window.scrollTo = ((...args: Parameters<typeof window.scrollTo>) => {
        w.__p12LateWrites = (w.__p12LateWrites ?? 0) + 1;
        return w.__p12OrigTo!(...args);
      }) as typeof window.scrollTo;
    });
    await page.waitForTimeout(3700);
    expect(await page.evaluate(() => (window as Window & { __p12LateWrites?: number }).__p12LateWrites ?? 0)).toBe(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(settledY);
  }

  // 滚轮介入对照：返回后立刻滚轮，不被 3.5s 定时器拉回顶部
  await openRoute(page, '/building/82', '#building h1', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('header.topbar a[href="#/"]').first().click();
  await expect(page.locator('#home')).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 650, behavior: 'instant' }));
  await nextFrames(page, 3);
  await page.goBack();
  await expect(page.locator('#building h1')).toContainText('城堡');
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 500 }).toBe(0);
  await page.mouse.wheel(0, 320);
  await nextFrames(page, 6);
  const userY = await page.evaluate(() => window.scrollY);
  expect(userY).toBeGreaterThan(100);
  await page.waitForTimeout(3700);
  expect(await page.evaluate(() => window.scrollY)).toBe(userY);
});

test('P1-3a: tech return preserves expanded-all (41 groups) and focuses archer row', async ({ page }) => {
  await openRoute(page, '/tech/199', '#affects', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const expandBtn = page.locator('#affects .td-expand-all-btn');
  await expandBtn.scrollIntoViewIfNeeded();
  await expandBtn.click();
  await expect(page.locator('#affects .td-aff-row-block')).toHaveCount(41);

  const archerLink = page.locator('#affects .td-obj-link', { hasText: '步弓手' }).first();
  await archerLink.scrollIntoViewIfNeeded();
  await nextFrames(page, 3);
  const archerY = await page.evaluate(() => window.scrollY);
  const archerRowKey = await archerLink.locator('xpath=ancestor::*[@data-row-key][1]').getAttribute('data-row-key');
  expect(archerRowKey).toBeTruthy();
  await archerLink.click();
  await expect(page.locator('#unit h1')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#tech h1')).toBeVisible();
  await expect(page.locator('#affects .td-aff-row-block')).toHaveCount(41);
  await expect(page.locator('[data-t="target-excluded-notice"]')).toHaveCount(0);
  await expect(page.locator(`[data-row-key="${archerRowKey}"] .td-obj-link`)).toBeFocused();
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - archerY)).toBeLessThanOrEqual(24);
});

test('P1-3b: tech return preserves expanded-line drawer and focuses skirmisher tier link', async ({ page }) => {
  await openRoute(page, '/tech/199', '#affects', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const expandBtn = page.locator('#affects .td-expand-all-btn');
  await expandBtn.scrollIntoViewIfNeeded();
  await expandBtn.click();
  await expect(page.locator('#affects .td-aff-row-block')).toHaveCount(41);

  const targetRow = page.locator('#affects .td-aff-row-block').filter({ has: page.locator('.td-obj-link', { hasText: '掷矛手' }) }).first();
  await targetRow.locator('.td-tier-toggle').scrollIntoViewIfNeeded();
  await targetRow.locator('.td-tier-toggle').click();
  const skirmLink = targetRow.locator('[data-t="tiers-drawer"] .td-tier-link', { hasText: '掷矛手' }).first();
  await expect(skirmLink).toBeVisible();
  await skirmLink.scrollIntoViewIfNeeded();
  await nextFrames(page, 3);
  const skirmY = await page.evaluate(() => window.scrollY);
  const skirmRowKey = await targetRow.getAttribute('data-row-key');
  const skirmHref = await skirmLink.getAttribute('href');
  const unitIdMatch = /\/unit\/(\d+)/.exec(skirmHref ?? '');
  expect(skirmRowKey).toBeTruthy();
  expect(unitIdMatch).not.toBeNull();

  await skirmLink.click();
  await expect(page.locator('#unit h1')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#tech h1')).toBeVisible();
  await expect(page.locator('#affects .td-aff-row-block')).toHaveCount(41);
  await expect(page.locator('[data-t="target-excluded-notice"]')).toHaveCount(0);
  await expect(page.locator(`[data-row-key="${skirmRowKey}"] [data-t="tiers-drawer"]`)).toBeVisible();
  await expect(page.locator(`[data-row-key="${skirmRowKey}"] .td-tier-link[href*="/unit/${unitIdMatch![1]}"]`)).toBeFocused();
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - skirmY)).toBeLessThanOrEqual(24);
});

test('P1-4: cold #/unit/569?rankTech=211 respects user wheel cancellation while trees chunk is delayed', async ({ context }) => {
  test.setTimeout(90_000);
  for (const intervene of [false, true] as const) {
    const p = await context.newPage();
    await p.setViewportSize({ width: 1280, height: 900 });
    try {
      let releaseTrees!: () => void;
      let markIntercepted!: () => void;
      const holdTrees = new Promise<void>((resolve) => (releaseTrees = resolve));
      const intercepted = new Promise<void>((resolve) => (markIntercepted = resolve));
      await p.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, async (route) => {
        markIntercepted();
        await holdTrees;
        await route.continue();
      });
      await installScrollApiCounters(p, '__rtCounts');
      await p.goto('#/unit/569?rankTech=211', { waitUntil: 'commit' });
      await expect(p.locator('#unit-civ-rank')).toBeVisible();
      await intercepted;
      await nextFrames(p, 5);
      const initialRankTop = await p.locator('#unit-civ-rank').evaluate((el) => el.getBoundingClientRect().top);
      expect(Math.abs(initialRankTop), `intervene=${intervene} 首次定位到位`).toBeLessThanOrEqual(160);

      let userY = 0;
      if (intervene) {
        const beforeWheel = await p.evaluate(() => window.scrollY);
        await p.mouse.move(640, 450);
        await p.mouse.wheel(0, -670);
        await expect.poll(() => p.evaluate(() => window.scrollY)).toBeLessThan(beforeWheel - 100);
        await p.waitForTimeout(200);
        userY = await p.evaluate(() => window.scrollY);
        expect(userY).toBeGreaterThan(500);
        expect(userY).toBeLessThan(beforeWheel - 100);
        await p.evaluate(() => {
          const c = (window as unknown as { __rtCounts: { scrollTo: number; scrollBy: number; scrollIntoView: number } }).__rtCounts;
          c.scrollTo = 0;
          c.scrollBy = 0;
          c.scrollIntoView = 0;
        });
      }

      releaseTrees();
      await expect(p.locator('#unit-civ-rank [data-t="rank-tech-chip"], #unit-civ-rank .ucr-row, #unit-civ-rank table').first()).toBeVisible({ timeout: 10_000 });
      await nextFrames(p, 8);

      if (intervene) {
        const afterY = await p.evaluate(() => window.scrollY);
        const counts = await p.evaluate(() => (window as unknown as { __rtCounts: { scrollTo: number; scrollBy: number; scrollIntoView: number } }).__rtCounts);
        expect(counts.scrollIntoView, '介入后放行 trees 不得触发二次 scrollIntoView').toBe(0);
        expect(Math.abs(afterY - userY), '介入后保持用户滚位').toBeLessThanOrEqual(4);
      } else {
        const finalTop = await p.locator('#unit-civ-rank').evaluate((el) => el.getBoundingClientRect().top);
        expect(Math.abs(finalTop), '无介入组放行后正常校正到 #unit-civ-rank').toBeLessThanOrEqual(160);
      }
    } finally {
      await p.close();
    }
  }
});
