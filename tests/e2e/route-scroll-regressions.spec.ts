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
      await p.goto('./#/unit/569?rankTech=211', { waitUntil: 'commit' });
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

test('P1-5: slow BuildingDetail chunk (>1500ms) records landed 0 only after ready and prevents late reset on user wheel', async ({ context }) => {
  test.setTimeout(90_000);
  // 场景 A：延迟 1900ms 且不滚动 -> loading 期不写城堡，就绪后补记 0，后退再前进稳落 0 且 h1 可见
  const pageA = await context.newPage();
  await pageA.setViewportSize({ width: 390, height: 844 });
  try {
    await openRoute(pageA, '/unit/569', '#unit h1', { viewport: { width: 390, height: 844 }, theme: 'light' });
    const castleLink = pageA.locator('#unit a[href="#/building/82"]').first();
    await castleLink.scrollIntoViewIfNeeded();
    await nextFrames(pageA, 3);
    const paladinY = await pageA.evaluate(() => window.scrollY);
    expect(paladinY).toBeGreaterThan(500);

    let releaseBuilding!: () => void;
    let markIntercepted!: () => void;
    const holdBuilding = new Promise<void>((resolve) => (releaseBuilding = resolve));
    const intercepted = new Promise<void>((resolve) => (markIntercepted = resolve));
    await pageA.route(/\/assets\/BuildingDetail-[^/]+\.js(?:\?.*)?$/, async (route) => {
      markIntercepted();
      await holdBuilding;
      await route.continue();
    });

    await castleLink.click();
    await intercepted;
    await pageA.waitForTimeout(1900);
    // 超过 1500ms 回顶上限但分包尚未放行：不得写入城堡记录
    const recordsWhileLoading = await pageA.evaluate(() => {
      const raw = sessionStorage.getItem('aoe2.routeScroll.v1');
      return raw ? (JSON.parse(raw) as Array<{ pageKey: string; scrollY: number }>) : [];
    });
    expect(recordsWhileLoading.some((r) => r.pageKey === 'detail:building:82')).toBe(false);

    releaseBuilding();
    await expect(pageA.locator('#building h1')).toContainText('城堡');
    await pageA.waitForTimeout(400);
    expect(await pageA.evaluate(() => window.scrollY)).toBe(0);
    await expect.poll(async () => pageA.evaluate(() => {
      const raw = sessionStorage.getItem('aoe2.routeScroll.v1');
      const list = raw ? (JSON.parse(raw) as Array<{ pageKey: string; scrollY: number }>) : [];
      return list.find((r) => r.pageKey === 'detail:building:82')?.scrollY ?? null;
    })).toBe(0);

    await pageA.goBack();
    await expect(pageA.locator('#unit h1')).toContainText('游侠');
    await expect.poll(async () => Math.abs((await pageA.evaluate(() => window.scrollY)) - paladinY)).toBeLessThanOrEqual(24);

    await pageA.goForward();
    await expect(pageA.locator('#building h1')).toContainText('城堡');
    await pageA.waitForTimeout(450);
    expect(await pageA.evaluate(() => window.scrollY)).toBe(0);
    await expect(pageA.locator('#building h1')).toBeInViewport();
    await pageA.waitForTimeout(1000);
    expect(await pageA.evaluate(() => window.scrollY)).toBe(0);
  } finally {
    await pageA.close();
  }

  // 场景 B：早期滚轮介入（1900ms/500ms 停在 0、1900ms/500ms 滚至 325、650ms/250ms 停在 0）
  // 验证：零迟到回顶/抢滚，且正文就绪后补记实际落点，后退再前进精准恢复
  const earlyCases = [
    { delayMs: 1900, wheelAtMs: 500, afterReadyScrollY: 0 },
    { delayMs: 1900, wheelAtMs: 500, afterReadyScrollY: 325 },
    { delayMs: 650, wheelAtMs: 250, afterReadyScrollY: 0 },
  ] as const;

  for (const item of earlyCases) {
    const p = await context.newPage();
    await p.setViewportSize({ width: 390, height: 844 });
    try {
      await openRoute(p, '/unit/569', '#unit h1', { viewport: { width: 390, height: 844 }, theme: 'light' });
      const castleLink = p.locator('#unit a[href="#/building/82"]').first();
      await castleLink.scrollIntoViewIfNeeded();
      await nextFrames(p, 3);
      const paladinY = await p.evaluate(() => window.scrollY);
      expect(paladinY).toBeGreaterThan(500);

      let releaseBuilding!: () => void;
      let markIntercepted!: () => void;
      const holdBuilding = new Promise<void>((resolve) => (releaseBuilding = resolve));
      const intercepted = new Promise<void>((resolve) => (markIntercepted = resolve));
      await p.route(/\/assets\/BuildingDetail-[^/]+\.js(?:\?.*)?$/, async (route) => {
        markIntercepted();
        await holdBuilding;
        await route.continue();
      });
      await p.evaluate(() => {
        const counts = { scrollTo: 0, scrollBy: 0, scrollIntoView: 0 };
        (window as unknown as { __slowCounts?: typeof counts }).__slowCounts = counts;
        const origTo = window.scrollTo.bind(window);
        const origBy = window.scrollBy.bind(window);
        const origSiv = Element.prototype.scrollIntoView;
        window.scrollTo = ((...args: Parameters<typeof window.scrollTo>) => {
          counts.scrollTo += 1;
          return (origTo as (...a: unknown[]) => void)(...args);
        }) as typeof window.scrollTo;
        window.scrollBy = ((...args: Parameters<typeof window.scrollBy>) => {
          counts.scrollBy += 1;
          return (origBy as (...a: unknown[]) => void)(...args);
        }) as typeof window.scrollBy;
        Element.prototype.scrollIntoView = function (...args: Parameters<typeof origSiv>) {
          counts.scrollIntoView += 1;
          return origSiv.apply(this, args);
        };
      });

      await castleLink.click();
      await intercepted;
      await p.waitForTimeout(item.wheelAtMs);
      await p.mouse.move(195, 420);
      await p.mouse.wheel(0, 120);
      await p.waitForTimeout(Math.max(0, item.delayMs - item.wheelAtMs));
      await p.evaluate(() => {
        const c = (window as unknown as { __slowCounts: { scrollTo: number; scrollBy: number; scrollIntoView: number } }).__slowCounts;
        c.scrollTo = 0;
        c.scrollBy = 0;
        c.scrollIntoView = 0;
      });
      releaseBuilding();
      await expect(p.locator('#building h1')).toContainText('城堡');
      await p.waitForTimeout(600);
      const counts = await p.evaluate(() => (window as unknown as { __slowCounts: { scrollTo: number; scrollBy: number; scrollIntoView: number } }).__slowCounts);
      expect(counts, `delay=${item.delayMs}/wheel=${item.wheelAtMs} 放行后零迟到回顶或抢滚`).toEqual({ scrollTo: 0, scrollBy: 0, scrollIntoView: 0 });

      if (item.afterReadyScrollY > 0) {
        await p.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), item.afterReadyScrollY);
        await nextFrames(p, 4);
      }
      const expectedCastleY = await p.evaluate(() => window.scrollY);
      expect(Math.abs(expectedCastleY - item.afterReadyScrollY)).toBeLessThanOrEqual(4);
      if (item.afterReadyScrollY === 0) {
        await expect.poll(async () => p.evaluate(() => {
          const raw = sessionStorage.getItem('aoe2.routeScroll.v1');
          const list = raw ? (JSON.parse(raw) as Array<{ pageKey: string; scrollY: number }>) : [];
          return list.find((r) => r.pageKey === 'detail:building:82')?.scrollY ?? null;
        })).toBe(0);
      }

      await p.goBack();
      await expect(p.locator('#unit h1')).toContainText('游侠');
      await expect.poll(async () => Math.abs((await p.evaluate(() => window.scrollY)) - paladinY)).toBeLessThanOrEqual(24);
      await expect.poll(async () => p.evaluate(() => {
        const raw = sessionStorage.getItem('aoe2.routeScroll.v1');
        const list = raw ? (JSON.parse(raw) as Array<{ pageKey: string; scrollY: number }>) : [];
        return list.find((r) => r.pageKey === 'detail:building:82')?.scrollY ?? null;
      })).toBe(expectedCastleY);

      await p.goForward();
      await expect(p.locator('#building h1')).toContainText('城堡');
      await p.waitForTimeout(450);
      expect(Math.abs((await p.evaluate(() => window.scrollY)) - expectedCastleY), `delay=${item.delayMs}/target=${item.afterReadyScrollY} 前进精确恢复`).toBeLessThanOrEqual(4);
      if (item.afterReadyScrollY === 0) {
        await expect(p.locator('#building h1')).toBeInViewport();
      }
      await p.waitForTimeout(800);
      expect(Math.abs((await p.evaluate(() => window.scrollY)) - expectedCastleY)).toBeLessThanOrEqual(4);
    } finally {
      await p.close();
    }
  }
});
