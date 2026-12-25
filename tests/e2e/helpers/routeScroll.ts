/** 跨页路由滚动、历史恢复、显式锚点与慢加载取消对照的共享 E2E 校验函数。 */
import { expect, nextFrames, openRoute, pickCiv, withIsolatedPage, type Browser, type BrowserContext, type Page } from './journey';

export async function installScrollApiCounters(page: Page, globalKey: string): Promise<void> {
  await page.addInitScript((key) => {
    const counts = { scrollTo: 0, scrollBy: 0, scrollIntoView: 0 };
    (window as unknown as Record<string, typeof counts>)[key] = counts;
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
  }, globalKey);
}

export async function installRuntimeScrollApiCounters(page: Page, globalKey: string): Promise<void> {
  await page.evaluate((key) => {
    const counts = { scrollTo: 0, scrollBy: 0, scrollIntoView: 0 };
    (window as unknown as Record<string, typeof counts>)[key] = counts;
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
  }, globalKey);
}

export async function checkBuildingsRouteScroll(page: Page, browser: Browser): Promise<void> {
  await openRoute(page, '/unit/569', '#unit h1', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.evaluate(() => {
    window.sessionStorage.setItem('bd-return:default', JSON.stringify({ scrollY: 2005 }));
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    window.location.hash = '#/building/82';
  });
  await expect(page.locator('#building h1')).toContainText('城堡');
  await nextFrames(page, 6);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  const viewports = [
    { width: 1280, height: 900, theme: 'light' as const },
    { width: 390, height: 844, theme: 'light' as const },
    { width: 360, height: 800, theme: 'dark' as const },
  ];
  for (const vp of viewports) {
    await withIsolatedPage(browser, async (iso) => {
      await openRoute(iso, '/unit/569', '#unit h1', { viewport: { width: vp.width, height: vp.height }, theme: vp.theme });
      const castleLink = iso.locator('#unit a[href="#/building/82"]').first();
      await castleLink.scrollIntoViewIfNeeded();
      await nextFrames(iso, 3);
      const paladinY = await iso.evaluate(() => window.scrollY);
      expect(paladinY).toBeGreaterThan(200);

      await castleLink.click();
      await expect(iso.locator('#building h1')).toContainText('城堡');
      await nextFrames(iso, 4);
      expect(await iso.evaluate(() => window.scrollY), `${vp.width}/${vp.theme} 冷进城堡回顶`).toBe(0);
      await expect(iso.locator('#building h1')).toBeInViewport();

      await iso.goBack();
      await expect(iso.locator('#unit h1')).toContainText('游侠');
      await expect.poll(async () => Math.abs((await iso.evaluate(() => window.scrollY)) - paladinY), { timeout: 5000 }).toBeLessThanOrEqual(24);
      await iso.waitForTimeout(300);
      expect(Math.abs((await iso.evaluate(() => window.scrollY)) - paladinY)).toBeLessThanOrEqual(24);

      const smithLink = iso.locator('#unit a[href="#/building/103"]').first();
      if ((await smithLink.count()) > 0) {
        await smithLink.scrollIntoViewIfNeeded();
        await nextFrames(iso, 2);
        await smithLink.click();
        await expect(iso.locator('#building h1')).toContainText('铁匠铺');
        await nextFrames(iso, 4);
        expect(await iso.evaluate(() => window.scrollY), `${vp.width}/${vp.theme} 游侠进铁匠铺回顶`).toBe(0);
        await iso.goBack();
        await expect(iso.locator('#unit h1')).toContainText('游侠');
      }

      await castleLink.scrollIntoViewIfNeeded();
      await nextFrames(iso, 2);
      const paladinY2 = await iso.evaluate(() => window.scrollY);
      await castleLink.click();
      await expect(iso.locator('#building h1')).toContainText('城堡');
      await nextFrames(iso, 4);
      expect(await iso.evaluate(() => window.scrollY), `${vp.width}/${vp.theme} 温进城堡回顶`).toBe(0);

      const conscriptionLink = iso.locator('#building a[href="#/tech/315"]').first();
      await conscriptionLink.scrollIntoViewIfNeeded();
      await nextFrames(iso, 3);
      const castleResearchY = await iso.evaluate(() => window.scrollY);
      expect(castleResearchY).toBeGreaterThan(200);
      await conscriptionLink.click();
      await expect(iso.locator('#tech h1')).toContainText('征招');
      await nextFrames(iso, 4);
      expect(await iso.evaluate(() => window.scrollY), `${vp.width}/${vp.theme} 城堡进征招回顶`).toBe(0);

      await iso.goBack();
      await expect(iso.locator('#building h1')).toContainText('城堡');
      await expect.poll(async () => Math.abs((await iso.evaluate(() => window.scrollY)) - castleResearchY), { timeout: 5000 }).toBeLessThanOrEqual(24);
      await iso.waitForTimeout(300);
      expect(Math.abs((await iso.evaluate(() => window.scrollY)) - castleResearchY)).toBeLessThanOrEqual(24);
      await expect(conscriptionLink).toBeInViewport();

      const mutatedCastleY = Math.max(0, Math.round(castleResearchY * 0.5));
      await iso.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), mutatedCastleY);
      await nextFrames(iso, 3);
      await iso.goBack();
      await expect(iso.locator('#unit h1')).toContainText('游侠');
      await expect.poll(async () => Math.abs((await iso.evaluate(() => window.scrollY)) - paladinY2), { timeout: 5000 }).toBeLessThanOrEqual(24);
      await iso.goForward();
      await expect(iso.locator('#building h1')).toContainText('城堡');
      await expect.poll(async () => Math.abs((await iso.evaluate(() => window.scrollY)) - mutatedCastleY), { timeout: 5000 }).toBeLessThanOrEqual(24);

      const trebLink = iso.locator('#building a[href="#/unit/331"]').first();
      if ((await trebLink.count()) > 0) {
        await trebLink.scrollIntoViewIfNeeded();
        await nextFrames(iso, 2);
        await trebLink.click();
        await expect(iso.locator('#unit h1')).toContainText('巨型投石机');
        await nextFrames(iso, 4);
        expect(await iso.evaluate(() => window.scrollY), `${vp.width}/${vp.theme} 城堡进巨投回顶`).toBe(0);
      }

      await openRoute(iso, '/tech/315', '#tech h1', { viewport: { width: vp.width, height: vp.height }, theme: vp.theme });
      const techCastleLink = iso.locator('#tech a[href="#/building/82"]').first();
      if ((await techCastleLink.count()) > 0) {
        await techCastleLink.scrollIntoViewIfNeeded();
        await nextFrames(iso, 2);
        await techCastleLink.click();
        await expect(iso.locator('#building h1')).toContainText('城堡');
        await nextFrames(iso, 4);
        expect(await iso.evaluate(() => window.scrollY), `${vp.width}/${vp.theme} 征招进城堡回顶`).toBe(0);
      }
    }, { width: vp.width, height: vp.height });
  }

  for (const [tab, sectionSel] of [
    ['tech', '#building-tech'],
    ['history', '#building-history'],
  ] as const) {
    await openRoute(page, `/building/82?tab=${tab}`, sectionSel, { viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expect.poll(() => page.locator(sectionSel).evaluate((el) => el.getBoundingClientRect().top < window.innerHeight && el.getBoundingClientRect().bottom > 0)).toBe(true);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.reload();
    await expect(page.locator(sectionSel)).toBeVisible();
    await expect.poll(() => page.locator(sectionSel).evaluate((el) => el.getBoundingClientRect().top < window.innerHeight && el.getBoundingClientRect().bottom > 0)).toBe(true);
  }
}

export async function checkShellRouteScroll(page: Page): Promise<void> {
  await openRoute(page, '/civ/Franks', '#detail h1', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.evaluate(() => window.scrollTo({ top: 1400, behavior: 'instant' }));
  await nextFrames(page, 2);
  await page.locator('header.topbar a.brand').click();
  await expect(page.locator('main')).toBeVisible();
  await nextFrames(page, 4);
  expect(await page.evaluate(() => window.scrollY), '温跳首页回顶').toBe(0);

  await openRoute(page, '/civ/Franks', '#detail h1', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.evaluate(() => window.scrollTo({ top: 1400, behavior: 'instant' }));
  await page.locator('header.topbar a.topbar-ver').click();
  await expect(page).toHaveURL(/#\/about-data$/);
  await nextFrames(page, 4);
  expect(await page.evaluate(() => window.scrollY), '温跳关于数据回顶').toBe(0);

  await openRoute(page, '/civ/Franks', '#detail h1', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.evaluate(() => window.scrollTo({ top: 1400, behavior: 'instant' }));
  await page.locator('header.topbar a[data-t="duel"]').click();
  await expect(page).toHaveURL(/#\/duel$/);
  await nextFrames(page, 4);
  expect(await page.evaluate(() => window.scrollY), '温跳单位 PK 回顶').toBe(0);

  await openRoute(page, '/civ/Franks', '#detail h1', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.getByTestId('civ-bonuses-catalog-link').scrollIntoViewIfNeeded();
  await nextFrames(page, 2);
  await page.getByTestId('civ-bonuses-catalog-link').click();
  await expect(page).toHaveURL(/#\/bonuses\?/);
  await nextFrames(page, 4);
  expect(await page.evaluate(() => window.scrollY), '温跳加成目录回顶').toBe(0);

  for (const [route, sel] of [
    ['/civ/Franks#techtree', '#techtree'],
    ['/unit/569?tab=sim', '#unit-sim'],
    ['/unit/569?tab=history', '#unit-history'],
    ['/duel#duel-model', '#duel-model'],
  ] as const) {
    await openRoute(page, route, sel, { viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expect.poll(() => page.locator(sel).evaluate((el) => el.getBoundingClientRect().top < window.innerHeight && el.getBoundingClientRect().bottom > 0)).toBe(true);
  }

  await openRoute(page, '/duel#duel-model', '#duel-model', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect.poll(() => page.locator('#duel-model').evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await nextFrames(page, 3);
  const duelOpenY = await page.evaluate(() => window.scrollY);
  await page.locator('header.topbar a.brand').click();
  await expect(page).toHaveURL(/#\/$/);
  await page.goBack();
  await expect(page.locator('#duel-model')).toBeVisible();
  await expect.poll(() => page.locator('#duel-model').evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - duelOpenY)).toBeLessThanOrEqual(24);

  await page.locator('#duel-model > summary').click();
  await expect.poll(() => page.locator('#duel-model').evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  await page.locator('header.topbar a.brand').click();
  await expect(page).toHaveURL(/#\/$/);
  await page.goBack();
  await expect(page.locator('#duel-model')).toBeVisible();
  await expect.poll(() => page.locator('#duel-model').evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
}

export async function checkTreeSummarySlowCancel(context: BrowserContext): Promise<void> {
  for (const intervene of [false, true] as const) {
    const p = await context.newPage();
    await p.setViewportSize({ width: 1280, height: 900 });
    try {
      await openRoute(p, '/civ/Japanese#techtree', '.tsum-toggle', { viewport: { width: 1280, height: 900 }, theme: 'light' });
      await p.locator('.tsum-toggle').click();
      const summary = p.getByTestId('tree-unavailable-summary');
      await expect(summary).toBeVisible();
      const targetLink = summary.locator('a.tsum-item[data-summary-key="82:t321"]');
      await expect(targetLink).toBeVisible();
      await targetLink.scrollIntoViewIfNeeded();
      await targetLink.click();
      await expect(p.locator('#tech h1')).toBeVisible();
      await expect(p.locator('a.tree-summary-return')).toBeVisible();

      let releaseTrees!: () => void;
      let markIntercepted!: () => void;
      const holdTrees = new Promise<void>((resolve) => (releaseTrees = resolve));
      const intercepted = new Promise<void>((resolve) => (markIntercepted = resolve));
      await p.route(/\/assets\/trees-[^/]+\.js(?:\?.*)?$/, async (route) => {
        markIntercepted();
        await holdTrees;
        await route.continue();
      });
      await p.reload();
      await expect(p.locator('a.tree-summary-return')).toBeVisible();
      await installRuntimeScrollApiCounters(p, '__tsCounts');

      await p.locator('a.tree-summary-return').click();
      await intercepted;
      const pendingSummary = p.getByTestId('tree-unavailable-summary');
      await expect(pendingSummary).toHaveAttribute('aria-busy', 'true');
      const stateDuringPending = await p.evaluate(() => (window.history.state as { usr?: { treeSummary?: { open?: boolean; focus?: string } } } | null)?.usr?.treeSummary);
      expect(stateDuringPending?.open).toBe(true);
      expect(stateDuringPending?.focus).toBe('82:t321');

      if (intervene) {
        await p.mouse.wheel(0, 260);
        await nextFrames(p, 3);
        const userY = await p.evaluate(() => window.scrollY);
        await p.evaluate(() => {
          const c = (window as unknown as { __tsCounts: { scrollTo: number; scrollBy: number; scrollIntoView: number } }).__tsCounts;
          c.scrollTo = 0;
          c.scrollBy = 0;
          c.scrollIntoView = 0;
        });
        releaseTrees();
        await expect(pendingSummary).toHaveAttribute('aria-busy', 'false');
        await nextFrames(p, 6);
        const counts = await p.evaluate(() => (window as unknown as { __tsCounts: { scrollTo: number; scrollBy: number; scrollIntoView: number } }).__tsCounts);
        expect(counts, '用户介入后 scrollTo/scrollBy/scrollIntoView 计数均须为 0').toEqual({ scrollTo: 0, scrollBy: 0, scrollIntoView: 0 });
        expect(Math.abs((await p.evaluate(() => window.scrollY)) - userY)).toBeLessThanOrEqual(24);
        const focusedKey = await p.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.summaryKey ?? null);
        expect(focusedKey).not.toBe('82:t321');
        const stateAfter = await p.evaluate(() => (window.history.state as { usr?: { treeSummary?: { open?: boolean; focus?: string } } } | null)?.usr?.treeSummary);
        expect(stateAfter?.open).toBe(true);
        expect(stateAfter?.focus).toBeUndefined();
      } else {
        releaseTrees();
        await expect(pendingSummary).toHaveAttribute('aria-busy', 'false');
        await expect(pendingSummary.locator('a.tsum-item[data-summary-key="82:t321"]')).toBeFocused({ timeout: 5000 });
        const stateAfter = await p.evaluate(() => (window.history.state as { usr?: { treeSummary?: { open?: boolean; focus?: string } } } | null)?.usr?.treeSummary);
        expect(stateAfter?.open).toBe(true);
        expect(stateAfter?.focus).toBeUndefined();

        await p.evaluate(() => window.scrollTo({ top: 320, behavior: 'instant' }));
        await nextFrames(p, 3);
        const newY = await p.evaluate(() => window.scrollY);
        await p.locator('header.topbar a.brand').click();
        await expect(p).toHaveURL(/#\/$/);
        await p.goBack();
        await expect(p.getByTestId('tree-unavailable-summary')).toBeVisible();
        await expect.poll(async () => Math.abs((await p.evaluate(() => window.scrollY)) - newY)).toBeLessThanOrEqual(24);
      }
    } finally {
      await p.close();
    }
  }
}

export async function checkReverseCounterEntryIsolation(page: Page, openCounterDetails: (p: Page) => Promise<void>): Promise<void> {
  await openRoute(page, '/unit/569', '#unit-reverse-counters', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await openCounterDetails(page);
  const firstRowLink = page.locator('#unit-reverse-counters [data-reverse-row] a').first();
  await expect(firstRowLink).toBeVisible();
  await firstRowLink.scrollIntoViewIfNeeded();
  await nextFrames(page, 3);
  const entryARowTop = await firstRowLink.evaluate((el) => el.closest('[data-reverse-row]')?.getBoundingClientRect().top ?? 0);
  const entryARowId = await firstRowLink.evaluate((el) => el.id);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  await firstRowLink.click();
  await expect(page).not.toHaveURL(/#\/unit\/569$/);

  await page.locator('header.topbar a.brand').click();
  await expect(page).toHaveURL(/#\/$/);
  await page.evaluate(() => {
    const a = document.createElement('a');
    a.href = '#/unit/569';
    a.id = 'test-push-paladin';
    a.textContent = '游侠测试入口';
    document.querySelector('main')?.prepend(a);
  });
  await page.locator('#test-push-paladin').click();
  await expect(page.locator('#unit h1')).toContainText('游侠');
  await nextFrames(page, 5);
  expect(await page.evaluate(() => window.scrollY), 'Entry B 新 PUSH 同 URL 必须落顶').toBe(0);

  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);
  await page.goBack();
  await expect(page).not.toHaveURL(/#\/unit\/569$/);
  await page.goBack();
  await expect(page.locator('#unit h1')).toContainText('游侠');
  await expect.poll(async () => {
    const top = await page.locator('#unit-reverse-counters [data-reverse-row]').first().evaluate((el) => el.getBoundingClientRect().top);
    return Math.abs(top - entryARowTop);
  }, { timeout: 5000 }).toBeLessThanOrEqual(4);
  if (entryARowId) {
    await expect(page.locator(`[id="${entryARowId.replace(/"/g, '\\"')}"]`)).toBeFocused();
  }
}

export async function checkTechsRouteScroll(page: Page, context: BrowserContext): Promise<void> {
  // 织布机 -> 城镇中心 / 村民冷温回顶与后退原入口可见
  await openRoute(page, '/tech/22', '#tech h1', { viewport: { width: 390, height: 844 }, theme: 'light' });
  const tcLink = page.locator('#tech a[href="#/building/109"]').first();
  await tcLink.scrollIntoViewIfNeeded();
  await nextFrames(page, 3);
  const loomTcY = await page.evaluate(() => window.scrollY);
  await tcLink.click();
  await expect(page.locator('#building h1')).toContainText('城镇中心');
  await nextFrames(page, 4);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.goBack();
  await expect(page.locator('#tech h1')).toContainText('织布机');
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - loomTcY)).toBeLessThanOrEqual(24);
  await expect(tcLink).toBeInViewport();

  const villagerLink = page.locator('#tech a[href="#/unit/83"]').first();
  await villagerLink.scrollIntoViewIfNeeded();
  await nextFrames(page, 3);
  const loomVilY = await page.evaluate(() => window.scrollY);
  await villagerLink.click();
  await expect(page.locator('#unit h1')).toContainText('村民');
  await nextFrames(page, 4);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.goBack();
  await expect(page.locator('#tech h1')).toContainText('织布机');
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - loomVilY)).toBeLessThanOrEqual(24);

  // ?tab=affects 优先级：滚动到底部附近链接 -> 村民 -> goBack 不拉回；随后 REPLACE 改文明不拉回；双 default 直切新 tab 到位
  await openRoute(page, '/tech/22?tab=affects', '#affects', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect.poll(() => page.locator('#affects').evaluate((el) => el.getBoundingClientRect().top < window.innerHeight)).toBe(true);
  const bottomVillagerLink = page.locator('#tech a[href="#/unit/83"]').last();
  await bottomVillagerLink.scrollIntoViewIfNeeded();
  await nextFrames(page, 3);
  const bottomY = await page.evaluate(() => window.scrollY);
  expect(bottomY).toBeGreaterThan(200);
  await bottomVillagerLink.click();
  await expect(page.locator('#unit h1')).toContainText('村民');
  await page.goBack();
  await expect(page.locator('#tech h1')).toContainText('织布机');
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - bottomY)).toBeLessThanOrEqual(24);
  await pickCiv(page, '#affciv', 'Franks');
  await nextFrames(page, 5);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - bottomY)).toBeLessThanOrEqual(24);

  // 连续直切 ?tab=affects -> ?tab=notes（叠加载期 resize）
  await page.evaluate(() => {
    window.dispatchEvent(new Event('resize'));
    window.location.hash = '#/tech/22?tab=notes';
  });
  await expect(page.locator('#tech-notes')).toBeVisible();
  await expect.poll(() => page.locator('#tech-notes').evaluate((el) => el.getBoundingClientRect().top < window.innerHeight && el.getBoundingClientRect().bottom > 0)).toBe(true);

  // 冷 back_forward 拦 core-*.js 抢滚双向对照（savedY === 0 与 savedY > 0）
  for (const [label, targetY] of [
    ['savedY=0', 0],
    ['savedY>0', 600],
  ] as const) {
    for (const intervene of [false, true] as const) {
      const p = await context.newPage();
      await p.setViewportSize({ width: 1280, height: 900 });
      try {
        await openRoute(p, '/tech/22', '#tech h1', { viewport: { width: 1280, height: 900 }, theme: 'light' });
        if (targetY > 0) {
          await p.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), targetY);
          await nextFrames(p, 4);
        }
        const savedY = await p.evaluate(() => window.scrollY);
        // 跳转到外部空白文档以模拟冷 back_forward 重建文档
        await p.goto('about:blank');
        let releaseCore!: () => void;
        let markIntercepted!: () => void;
        const holdCore = new Promise<void>((resolve) => (releaseCore = resolve));
        const intercepted = new Promise<void>((resolve) => (markIntercepted = resolve));
        await p.route(/\/assets\/core-[^/]+\.js(?:\?.*)?$/, async (route) => {
          markIntercepted();
          await holdCore;
          await route.continue();
        });
        await installScrollApiCounters(p, '__rsCounts');
        await p.goBack({ waitUntil: 'commit' });
        await intercepted;
        expect(await p.locator('#tech h1').count(), `${label}/${intervene} 拦截期 h1 未渲染`).toBe(0);
        if (intervene) {
          await p.mouse.wheel(0, 120);
          await p.evaluate(() => {
            const c = (window as unknown as { __rsCounts: { scrollTo: number; scrollBy: number; scrollIntoView: number } }).__rsCounts;
            c.scrollTo = 0;
            c.scrollBy = 0;
            c.scrollIntoView = 0;
          });
        }
        releaseCore();
        await expect(p.locator('#tech h1')).toContainText('织布机');
        await nextFrames(p, 8);
        if (intervene) {
          const counts = await p.evaluate(() => (window as unknown as { __rsCounts: { scrollTo: number; scrollBy: number; scrollIntoView: number } }).__rsCounts);
          expect(counts, `${label} 介入后三项滚动 API 计数须为 0`).toEqual({ scrollTo: 0, scrollBy: 0, scrollIntoView: 0 });
        } else {
          const actualY = await p.evaluate(() => window.scrollY);
          expect(Math.abs(actualY - savedY), `${label} 无介入组正常恢复`).toBeLessThanOrEqual(24);
        }
      } finally {
        await p.close();
      }
    }
  }
}
