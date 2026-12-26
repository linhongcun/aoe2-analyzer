/**
 * Global search journey: lazy-loaded CommandPalette & core chunk gates (Issue 371 / 395),
 * empty-state 6 shortcuts, retired route exclusion, alias/pinyin search, batch expand,
 * keyboard navigation & Esc focus return.
 */
import { readFileSync } from 'node:fs';
import type { Route } from '@playwright/test';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, nextFrames, openRoute, test, type Page } from './helpers/journey';

const monkName = (JSON.parse(readFileSync(new URL('../../data/game/units.json', import.meta.url), 'utf8')) as { id: number; zh: string }[]).find(
  (u) => u.id === 125,
)!.zh;

async function holdChunk(page: Page, pattern: RegExp) {
  let release!: () => void;
  let requests = 0;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(pattern, async (route: Route) => {
    requests++;
    await held;
    await route.continue();
  });
  return {
    wait: () => expect.poll(() => requests, 'must intercept chunk').toBe(1),
    release,
    dispose: async () => {
      release();
      await page.unrouteAll({ behavior: 'wait' });
    },
  };
}

test('lazy CommandPalette & core chunk gates: non-option loading placeholder, typing preservation & async alias', async ({ page }) => {
  // 1. Hold CommandPalette chunk: loading state has zero listbox/options and keeps typed query
  const paletteGate = await holdChunk(page, /\/assets\/CommandPalette-[^/]+\.js(?:\?.*)?$/);
  try {
    await openRoute(page, '/', '#home h1', { viewport: { width: 1280, height: 900 } });
    await page.keyboard.press('Control+k');
    await paletteGate.wait();
    const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
    const inputBefore = dialog.getByLabel('全局搜索', { exact: true });
    await expect(dialog.getByRole('status')).toHaveText('正在加载搜索面板…');
    await expect(dialog.getByRole('option')).toHaveCount(0);
    await inputBefore.fill('沙盘');
    paletteGate.release();
    await expect(dialog.getByText('正在加载搜索面板…', { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('combobox', { name: '全局搜索', exact: true })).toHaveValue('沙盘');
    await expect(dialog.getByRole('option').filter({ hasText: '沙盘' }).first()).toBeVisible();
  } finally {
    await paletteGate.dispose();
  }

  // 2. Hold core chunk: loading status shown before async unit alias "和尚" arrives
  const coreGate = await holdChunk(page, /\/assets\/core-[^/]+\.js(?:\?.*)?$/);
  try {
    await page.reload();
    await expect(page.locator('#home h1')).toBeVisible();
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
    const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
    await box.fill('和尚');
    await coreGate.wait();
    await expect(dialog.getByRole('status')).toHaveText('正在加载百科资料…');
    await expect(dialog.getByRole('listbox')).toHaveCount(0);
    coreGate.release();
    const unitOptions = dialog.getByRole('option').filter({ has: page.locator('.tag', { hasText: /^单位$/ }) });
    await expect(unitOptions.filter({ hasText: monkName })).toBeVisible();
  } finally {
    await coreGate.dispose();
  }
});

test('empty-state 6 shortcuts, retired page exclusion, keyboard navigation, batch expand & WCAG AA', async ({ page }) => {
  await openRoute(page, '/civs', '#grid .card', { viewport: { width: 1280, height: 900 } });
  const searchBtn = page.getByRole('button', { name: '全局搜索', exact: true });
  await searchBtn.click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  const options = dialog.getByRole('listbox', { name: '搜索结果', exact: true }).getByRole('option');
  await expect(options).toHaveCount(6);
  await expect(dialog.locator('[role="option"] .cmdk-t b')).toHaveText(['沙盘', '单位 PK', '阵容推荐', '生产与费用', '科技模拟器', '文明']);

  // Retired entries never appear
  for (const retired of ['开一局', '手填复盘', '团战分工', '对局助手']) {
    await box.fill(retired);
    const titles = await dialog.locator('[role="option"] .cmdk-t b').allTextContents();
    for (const t of titles) expect(['开一局', '手填复盘', '团战分工', '对局助手']).not.toContain(t.trim());
  }

  for (const q of ['趣味玩法', '趣味阵容']) { await box.fill(q); await expect(options.first()).toContainText('趣味玩法合集'); }
  await box.press('Enter'); await expect(page).toHaveURL(/#\/formations\?mode=fun$/);
  await searchBtn.click(); await expect(box).toBeVisible();
  await box.fill('骑士');
  await expect(options.first()).toBeVisible();
  await expectAxeClean(page, { include: '[role="dialog"]', label: 'cmdk axe' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(searchBtn).toBeFocused();
  await expectNoHorizontalOverflow(page);
});

test('maps L2 lazy load, failure retry, clear/late-response race, zero mapModels & narrow disambiguation', async ({ page, browser }) => {
  // 1. Empty query does NOT fetch mapCatalog; non-empty triggers mapCatalog; search stage triggers ZERO mapModels
  const mapCatalogReqs: string[] = [];
  const mapModelReqs: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (/\/assets\/mapCatalog-[^/]+\.js/.test(url)) mapCatalogReqs.push(url);
    if (/\/assets\/mapMetricFormat-[^/]+\.js|mapModels/.test(url)) mapModelReqs.push(url);
  });

  await openRoute(page, '/', '#home h1', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.home-search-placeholder')).toHaveText('搜索文明、单位、地图或工具');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  await expect(box).toHaveAttribute('placeholder', '搜索文明、单位、地图或工具');
  await expect(dialog.getByText('常用工具直达')).toBeVisible();
  expect(mapCatalogReqs, 'empty query must not load mapCatalog').toEqual([]);
  expect(mapModelReqs, 'empty query must not load mapModels').toEqual([]);

  // 2. Non-empty query loads mapCatalog on demand; clearing while in-flight keeps empty state
  const holdMaps = await holdChunk(page, /\/assets\/mapCatalog-[^/]+\.js(?:\?.*)?$/);
  try {
    await box.fill('黑森林');
    await holdMaps.wait();
    await expect(dialog.getByRole('status')).toHaveText('正在加载百科资料…');
    await box.fill('');
    await expect(dialog.getByText('常用工具直达')).toBeVisible();
    holdMaps.release();
    await expect(dialog.getByText('常用工具直达')).toBeVisible();
    await expect(dialog.locator('.cmdk-list li').filter({ hasText: '黑森林' })).toHaveCount(0);
  } finally {
    await holdMaps.dispose();
  }

  // 3. Two-level failure retry: mapCatalog failure takes precedence over waiting/empty, retry restores input focus & latest query
  const failCtx = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const failPage = await failCtx.newPage();
  let failOnce = true;
  let retryMapReqs = 0;
  let retryCoreReqs = 0;
  failPage.on('request', (req) => {
    if (/\/assets\/core-[^/]+\.js/.test(req.url())) retryCoreReqs++;
  });
  await failPage.route(/\/assets\/mapCatalog-[^/]+\.js(?:\?.*)?$/, async (route) => {
    retryMapReqs++;
    if (failOnce) {
      failOnce = false;
      await route.abort('failed');
      return;
    }
    await route.continue();
  });
  try {
    await openRoute(failPage, '/', '#home h1', { viewport: { width: 360, height: 800 } });
    await failPage.locator('[data-search-trigger="home-search"]').click();
    const d = failPage.getByRole('dialog', { name: '全局搜索', exact: true });
    const b = d.getByRole('combobox', { name: '全局搜索', exact: true });
    await b.fill('黑森林');
    await expect(d.getByRole('alert')).toContainText('搜索资料加载失败。请检查网络后重试。');
    await expect(b).toHaveValue('黑森林');
    await expect(d.getByRole('listbox')).toHaveCount(0);
    await b.fill('竞技场');
    const coreBeforeRetry = retryCoreReqs;
    await d.getByRole('button', { name: '重试加载' }).click();
    await expect(b).toBeFocused();
    await expect(d.getByRole('option').filter({ hasText: '竞技场' }).first()).toBeVisible();
    expect(retryMapReqs).toBe(2);
    expect(retryCoreReqs).toBe(coreBeforeRetry);
  } finally {
    await failCtx.close();
  }

  // 4. Desktop & 360px mixed ranking, cross-type collisions, pinyin, duplicate swamp disambiguation & thumbnail fallback
  await box.fill('bf');
  const bfOptions = dialog.getByRole('option');
  await expect(bfOptions).toHaveCount(5);
  await expect(bfOptions.nth(0)).toContainText('黑森林');
  await expect(bfOptions.nth(0).locator('.tag')).toHaveText('地图');
  await expect(bfOptions.nth(1)).toContainText('百夫长');
  await expect(bfOptions.nth(2)).toContainText('边防部队');
  await expect(bfOptions.nth(3)).toContainText('北方人之怒');
  await expect(bfOptions.nth(4)).toContainText('北方群岛');
  expect(mapModelReqs, 'search stage must not load mapModels').toEqual([]);

  for (const [q, firstTag, hasMapTag] of [
    ['蒙古', '文明', true],
    ['市场', '建筑', true],
    ['游牧', '科技', true],
    ['堡垒', '科技', true],
    ['地图', '百科', false],
  ] as const) {
    await box.fill(q);
    await expect(dialog.getByRole('option').first().locator('.tag'), q).toHaveText(firstTag);
    if (hasMapTag) await expect(dialog.getByRole('option').filter({ has: page.locator('.tag', { hasText: /^地图$/ }) }).first(), q).toBeVisible();
  }
  await box.fill('岛屿');
  await expect(dialog.getByRole('option')).toHaveCount(3);
  await box.fill('heisenlin');
  await expect(dialog.getByRole('option').first()).toContainText('黑森林');
  await box.fill('jjc');
  await expect(dialog.getByRole('option').first()).toContainText('竞技场');
  await box.fill('lvzhou');
  await expect(dialog.getByRole('option').first()).toContainText('绿洲');
  await box.fill('luzhou');
  await expect(dialog.getByRole('option').first()).toContainText('绿洲');

  // 360px duplicate 沼泽 disambiguation & Morass thumbnail fallback
  const imgCtx = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const imgPage = await imgCtx.newPage();
  const errors: string[] = [];
  imgPage.on('pageerror', (e) => errors.push(e.message));
  await imgPage.route('**/img/maps/morass*', (route) => route.abort());
  try {
    await openRoute(imgPage, '/', '#home h1', { viewport: { width: 360, height: 800 } });
    await imgPage.locator('[data-search-trigger="home-search"]').click();
    const d = imgPage.getByRole('dialog', { name: '全局搜索', exact: true });
    const b = d.getByRole('combobox', { name: '全局搜索', exact: true });
    await b.fill('沼泽');
    const swampOpts = d.getByRole('option');
    await expect(swampOpts).toHaveCount(4);
    await expect(swampOpts.nth(0).locator('.cmdk-disambig')).toBeVisible();
    await expect(swampOpts.nth(0).locator('.cmdk-disambig')).toHaveText('Bogland');
    await expect(swampOpts.nth(0)).toContainText('封闭陆图');
    await expect(swampOpts.nth(1).locator('.cmdk-disambig')).toBeVisible();
    await expect(swampOpts.nth(1).locator('.cmdk-disambig')).toHaveText('Morass');
    await expect(swampOpts.nth(1)).toContainText('其他');
    // Morass image fallback renders .cmdk-ph without losing row height
    await expect(swampOpts.nth(1).locator('.cmdk-ph')).toBeVisible();
    // Non-duplicate maps still hide English on narrow width
    await expect(swampOpts.nth(2).locator('.cmdk-t > small:first-of-type')).toBeHidden();
    await expect(swampOpts.nth(3).locator('.cmdk-t > small:first-of-type')).toBeHidden();
    const row0Box = await swampOpts.nth(0).boundingBox();
    const row1Box = await swampOpts.nth(1).boundingBox();
    expect(row0Box && row0Box.height >= 58).toBe(true);
    expect(row1Box && row1Box.height >= 58).toBe(true);
    await expectNoHorizontalOverflow(imgPage, '360 swamp');
    // Short viewport still keeps dialog operable
    await imgPage.setViewportSize({ width: 360, height: 480 });
    await expect(b).toBeVisible();
    await expect(swampOpts.first()).toBeVisible();
    await expectNoHorizontalOverflow(imgPage, '360x480 short viewport');
    expect(errors).toEqual([]);
  } finally {
    await imgCtx.close();
  }
});

test('390px global search direct map scroll-to-top, >2200ms focus retention, user takeover, same-map param & three returns', async ({ page }) => {
  await openRoute(page, '/unit/569', 'h1', { viewport: { width: 390, height: 844 } });
  await page.evaluate(() => window.scrollTo(0, 620));
  await nextFrames(page, 2);
  const unitScrollBefore = await page.evaluate(() => window.scrollY);
  expect(unitScrollBefore).toBeGreaterThan(200);

  // 1. Open global search -> bf -> Enter -> Black Forest 4v4: scrollY===0, h1 & back visible, h1 STAYS focused after 2500ms
  const searchBtn = page.getByRole('button', { name: '全局搜索', exact: true });
  await searchBtn.click();
  const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
  const box = dialog.getByRole('combobox', { name: '全局搜索', exact: true });
  await box.fill('bf');
  await expect(dialog.getByRole('option').first()).toContainText('黑森林');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  const h1 = page.locator('h1.map-detail-h1');
  const backBtn = page.getByRole('button', { name: '返回目录' });
  await expect(h1).toHaveText('黑森林');
  await expect(h1).toBeInViewport();
  await expect(backBtn).toBeInViewport();
  await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(h1).toBeFocused();
  await page.waitForTimeout(2500);
  await expect(h1, '390px map h1 must remain focused past 2200ms coordinator fallback').toBeFocused();

  // 2. Browser Back restores unit page scroll & trigger focus, palette stays closed
  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/569$/);
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - unitScrollBefore)).toBeLessThanOrEqual(8);
  await expect(searchBtn).toBeFocused();

  // 3. Direct search -> Arena 1v1 -> same-map param change does NOT scroll to top
  await searchBtn.click();
  await box.fill('Arena');
  await dialog.getByRole('option').first().click();
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);
  await expect(h1).toHaveText('竞技场');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(h1).toBeFocused();
  await page.waitForTimeout(2400);
  await expect(h1).toBeFocused();

  const size4v4Btn = page.getByTestId('map-physical-workbench').getByRole('group', { name: '对局规模' }).getByRole('button', { name: /4v4/ });
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="map-physical-workbench"] [aria-label="对局规模"]');
    if (el) window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 120));
  });
  await nextFrames(page, 2);
  const scrollBeforeSize = await page.evaluate(() => window.scrollY);
  expect(scrollBeforeSize).toBeGreaterThan(100);
  await size4v4Btn.click();
  await expect.poll(() => hashParams(page).get('size')).toBe('4v4');
  await nextFrames(page, 2);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeSize)).toBeLessThanOrEqual(4);
  await page.evaluate(() => window.scrollTo(0, 600));
  await nextFrames(page, 2);
  await page.evaluate(() => {
    window.location.hash = '/maps?map=arena&size=4v4&role=pocket';
  });
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await nextFrames(page, 2);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(400);

  // 4. Direct search -> Islands (basic) -> user focus takeover not hijacked after 2400ms; in-page 返回目录 goes to full 83 catalog
  await searchBtn.click();
  await box.fill('岛屿');
  await dialog.getByRole('option').first().click();
  await expect(page).toHaveURL(/#\/maps\?map=islands$/);
  await expect(h1).toHaveText('岛屿');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await backBtn.focus();
  await expect(backBtn).toBeFocused();
  await page.waitForTimeout(2400);
  await expect(backBtn, 'user focus takeover must not be overwritten').toBeFocused();

  await backBtn.click();
  await expect(page).toHaveURL(/#\/maps$/);
  await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');

  // 5. 390px catalog scrolled map click lands at scrollY=0 with h1 & back button visible
  const islandsCardLink = page.locator('[data-map-link="islands"]');
  await islandsCardLink.scrollIntoViewIfNeeded();
  await nextFrames(page, 2);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await islandsCardLink.click();
  await expect(page).toHaveURL(/#\/maps\?map=islands$/);
  await nextFrames(page, 2);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(h1).toBeInViewport();
  await expect(backBtn).toBeInViewport();
});

test('home cold start loads zero tool chunks/JSON/Workers and keeps CLS <= 0.01 on 1280 and 390', async ({ browser }) => {
  const forbidden = /(?:\/assets\/(?:core|CommandPalette|Duel|BuildOrderList|FormationsPage|Production|mapCatalog|.*worker.*)-[^/]+\.js|civ-formations\.json|units\.json)/i;
  for (const vp of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ] as const) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const badReqs: string[] = [];
    page.on('request', (req) => {
      if (forbidden.test(req.url())) badReqs.push(req.url());
    });
    await page.addInitScript(() => {
      let cls = 0;
      const win = window as unknown as { __homeCls?: number };
      win.__homeCls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) cls += shift.value;
        }
        win.__homeCls = cls;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    try {
      await openRoute(page, '/', '#home [data-preview="production"]', { viewport: vp, waitFonts: true });
      await page.waitForTimeout(400);
      await page.evaluate(async () => {
        await Promise.all(
          Array.from(document.querySelectorAll('#home .home-preview img')).map((img) => {
            const el = img as HTMLImageElement;
            return el.complete ? Promise.resolve() : new Promise((resolve) => { el.onload = resolve; el.onerror = resolve; });
          }),
        );
      });
      await nextFrames(page, 3);
      const cls = await page.evaluate(() => (window as unknown as { __homeCls?: number }).__homeCls ?? 0);
      expect(badReqs, `${vp.width} forbidden cold-start requests`).toEqual([]);
      expect(cls, `${vp.width} cold-start CLS`).toBeLessThanOrEqual(0.01);
    } finally {
      await ctx.close();
    }
  }
});

test('home tool card previews keep fold geometry, #2227 order, single-line metrics, single-link hit/focus & 404 fallback', async ({ page, browser }) => {
  const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
  const viewports = [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const;

  for (const vp of viewports) {
    await openRoute(page, '/', '#home [data-preview="production"]', { viewport: vp, waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 2);
      const label = `${theme}@${vp.width}`;
      await expectNoHorizontalOverflow(page, label);

      const cards = await page.locator('#home a[data-k="sandbox"], #home a[data-k="duel"], #home a[data-k="formations"], #home a[data-k="production"]').evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          const pv = el.querySelector('.home-preview')!;
          return {
            key: el.getAttribute('data-k')!,
            href: el.getAttribute('href')!,
            bottom: r.bottom,
            ariaHidden: pv.getAttribute('aria-hidden'),
            pointerEvents: getComputedStyle(pv).pointerEvents,
            nestedInteractive: el.querySelectorAll('a, button, [tabindex]').length,
          };
        }),
      );
      expect(cards.map((c) => c.key).sort(), label).toEqual(['duel', 'formations', 'production', 'sandbox']);
      for (const c of cards) {
        expect([c.ariaHidden, c.pointerEvents, c.nestedInteractive, c.href], `${label} ${c.key}`).toEqual(['true', 'none', 0, `#/${c.key}`]);
      }

      if (vp.width === 1280) {
        for (const c of cards) expect(c.bottom, `${label} ${c.key} above fold`).toBeLessThanOrEqual(900);
        expect(await page.locator('#home .home-wiki-card').evaluate((el) => el.getBoundingClientRect().bottom), label).toBeLessThanOrEqual(900);
      } else {
        const order = await page.locator('#home .home-mobile-task, #home .home-wiki-card, #home .home-quick-card, #home [data-testid="home-catalog"]').evaluateAll((els) =>
          els.map((el) => el.getAttribute('data-k') ?? el.getAttribute('data-testid') ?? 'wiki'),
        );
        expect(order, label).toEqual(['sandbox', 'duel', 'formations', 'strategy', 'wiki', 'production', 'home-catalog']);
      }

      const wrappedMetrics = await page.locator('#home .home-preview .num.nw').evaluateAll((els) =>
        els
          .filter((el) => {
            const st = getComputedStyle(el);
            return st.display !== 'none' && st.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
          })
          .filter((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
            const lines = new Set(rects.map((r) => Math.round((r.top + r.bottom) / 2 / 6)));
            return lines.size > 1;
          })
          .map((el) => el.textContent?.trim()),
      );
      expect(wrappedMetrics, `${label} wrapped preview metrics`).toEqual([]);

      if (vp.width === 360) {
        await expect(page.locator('#home .home-pv-arrival-extra')).toBeHidden();
        await expect(page.locator('#home .home-pv-hp').first()).toBeHidden();
        await expect(page.locator('#home .home-pv-arrival')).toBeVisible();
      } else if (vp.width === 390) {
        await expect(page.locator('#home .home-pv-arrival-extra')).toBeVisible();
        await expect(page.locator('#home .home-pv-hp').first()).toBeVisible();
      }
      if (vp.width === 1280) {
        await expectAxeClean(page, { include: '#home .home-bento-wrap', tags: axeTags, label: `${label} bento axe` });
      }
    }
  }

  await openRoute(page, '/', '#home [data-preview="sandbox"]', { viewport: { width: 1280, height: 900 } });
  const duelCard = page.locator('#home a[data-k="duel"]');
  await duelCard.focus();
  await expect(duelCard).toBeFocused();
  const focusOutline = await duelCard.evaluate((el) => ({ style: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth }));
  expect(focusOutline.style).not.toBe('none');
  expect(parseFloat(focusOutline.width)).toBeGreaterThanOrEqual(2);

  for (const [key, area, expectedPath] of [
    ['sandbox', 'preview', '#/sandbox'],
    ['formations', 'title', '#/formations'],
    ['production', 'whitespace', '#/production'],
    ['duel', 'preview', '#/duel'],
  ] as const) {
    await openRoute(page, '/', `#home a[data-k="${key}"]`, { viewport: { width: 1280, height: 900 } });
    const card = page.locator(`#home a[data-k="${key}"]`);
    if (area === 'preview') {
      const box = await card.locator('.home-preview').boundingBox();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    } else if (area === 'title') {
      await card.locator('h2, .home-task-title').first().click();
    } else {
      const box = await card.boundingBox();
      await page.mouse.click(box!.x + 8, box!.y + 8);
    }
    await expect.poll(() => new URL(page.url()).hash).toMatch(key === 'duel' ? /^#\/duel(\?.*)?$/ : new RegExp(`^${expectedPath}$`));
  }

  await openRoute(page, '/', '#home [data-preview="formations"]', { viewport: { width: 1100, height: 900 } });
  const fmPreview1100 = page.locator('#home [data-preview="formations"]');
  await expect(fmPreview1100).toContainText('法兰克 · 帝王稳态');
  await expect(fmPreview1100).toContainText('×44');
  expect((await fmPreview1100.textContent())?.match(/×44/g)?.length).toBe(2);
  await page.setViewportSize({ width: 1099, height: 900 });
  await expect(fmPreview1100.locator('.home-pv-cond')).toHaveCount(0);
  await expect(fmPreview1100).toContainText('×44');

  await openRoute(page, '/sandbox', '#builds [data-testid="sbx-reading-tabs"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#builds')).toContainText('经济曲线');
  await openRoute(page, '/formations', '[data-testid="fm-default-example-banner"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('fm-roster-qty-569')).toContainText('44 只');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('44 只');
  await openRoute(page, '/production', 'main', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('main')).toContainText('持续生产');

  const fbCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const fbPage = await fbCtx.newPage();
  const pageErrors: string[] = [];
  fbPage.on('pageerror', (err) => pageErrors.push(err.message));
  await fbPage.route(/\/img\/(units|buildings|stats)\/[^/]+\.webp/, (route) => route.fulfill({ status: 404, body: '' }));
  try {
    await openRoute(fbPage, '/', '#home [data-preview="production"]', { viewport: { width: 1280, height: 900 } });
    await applyTheme(fbPage, 'dark');
    await expect(fbPage.locator('#home .home-preview .home-pv-fb')).toHaveCount(10);
    await expect(fbPage.locator('#home .home-preview img')).toHaveCount(0);
    expect(await fbPage.locator('#home .home-preview .home-pv-fb').allTextContents()).toEqual(['民', '房', '游', '戟', '游', '矛', '食', '木', '金', '石']);
    expect(await fbPage.locator('#home a[data-k="production"]').evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(900);
    expect(pageErrors).toEqual([]);
  } finally {
    await fbCtx.close();
  }
});

test('detail headings scale, lang=en, semantic levels, removed kickers & long names (issue 2568)', async ({ page }) => {
  test.setTimeout(120_000);
  const styleOf = (sel: string) =>
    page.evaluate((s) => {
      const el = document.querySelector<HTMLElement>(s);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { fs: parseFloat(cs.fontSize), fw: parseInt(cs.fontWeight, 10), lh: +(parseFloat(cs.lineHeight) / parseFloat(cs.fontSize)).toFixed(2), lang: el.getAttribute('lang') };
    }, sel);
  const checkHeadingsSeq = (scope: string) =>
    page.evaluate((sel) => {
      const hs = [...document.querySelectorAll<HTMLElement>(`${sel} h1, ${sel} h2, ${sel} h3, ${sel} h4, ${sel} h5, ${sel} h6`)].filter((e) => !e.closest('.detail-share-card'));
      const jumps: string[] = [];
      let prev = 0;
      for (const h of hs) {
        const lv = Number(h.tagName[1]);
        if (prev && lv > prev + 1) jumps.push(`h${prev}->h${lv}:${h.textContent?.trim().slice(0, 14)}`);
        prev = lv;
      }
      return jumps;
    }, scope);
  const entities = [
    { path: '/civ/Franks', h1: '.civ-identity h1', en: '.civ-identity h1 span', h2s: ['#civ-bonus-title', '#civ-kit-title', '#civ-tt-title', '#civ-profile-title', '.civ-patches .et-title'], share: '#civ-share-title', first: '#bonuses .brow' },
    { path: '/unit/569', h1: '#unit.ud .dh-hero h1', en: '#unit.ud .ud-en', h2s: ['#unit-core-title', '#unit-reverse-title', '#unit-peers-heading', '#unit-civ-rank .ucr-head h2', '#unit-history .et-title'], share: '#unit-share-title', first: '#unit-core .ud-core-modes' },
    { path: '/building/82', h1: '#building.bd .dh-hero h1', en: '#building.bd .bd-en', h2s: ['#building-core h2', '#building-workspace > h2', '#building-catalog-section > h2', '#building-civ-rank .ucr-head h2', '#building-history .et-title'], share: '#building-share-title', first: '#building-core .bd-profile-seg' },
    { path: '/tech/22', h1: '#tech.td .dh-hero h1', en: '#tech.td .td-en', h2s: ['#tech-research h2', '#tech-conditions .ds-card-title', '#tech-links h2', '#tech-civs h2', '#tech-history h2'], share: '#tech-share-title', first: '#tech-research' },
    { path: '/maps?map=arabia', h1: 'h1.map-detail-h1', en: '.map-detail-en', h2s: ['#map-wb-base-stats-head', '#map-wb-zones-head', '#map-opening-head', '.map-rail-title'], share: null, first: '[data-testid="map-topology-svg"]' },
    { path: '/maps?map=shoals', h1: 'h1.map-detail-h1', en: '.map-detail-en', h2s: ['.map-overview-copy h2', '.map-basic-sources h2'], share: null, first: '.map-overview-copy' },
  ] as const;
  for (const vp of [{ width: 1280, height: 900, t: 'light' }, { width: 721, height: 900, t: 'dark' }, { width: 720, height: 900, t: 'dark' }, { width: 390, height: 844, t: 'light' }, { width: 360, height: 800, t: 'dark' }] as const) {
    const mob = vp.width <= 720;
    for (const e of entities) {
      await openRoute(page, e.path, e.h1, { viewport: { width: vp.width, height: vp.height }, theme: vp.t });
      await expect(page.locator(e.h1)).toBeVisible();
      const h1s = await styleOf(e.h1);
      expect(h1s, `${e.path}@${vp.width}`).toMatchObject({ fs: mob ? 30 : 40, fw: 800, lh: 1.15 });
      const ens = await styleOf(e.en);
      expect(ens, `${e.path} en@${vp.width}`).toMatchObject({ fs: mob ? 14 : 16, fw: 500, lang: 'en' });
      for (const s of e.h2s) expect(await styleOf(s), `${e.path} ${s}@${vp.width}`).toMatchObject({ fs: mob ? 18 : 20, fw: 700, lh: 1.3 });
      if (e.share) expect(await styleOf(e.share), `${e.path} share@${vp.width}`).toMatchObject({ fs: 18, fw: 700, lh: 1.3 });
      if (e.path === '/unit/569') {
        await expect(page.locator('.upeers-kicker, .dh-kicker')).toHaveCount(0);
        await expect(page.locator('#unit-peers')).not.toContainText('PEER COMPARISON');
      }
      if (e.path === '/building/82') {
        expect(await checkHeadingsSeq('#building-catalog-section')).toEqual([]);
        await expect(page.locator('#building-prod h3, #building-tech h3')).toHaveCount(2);
      }
      if (e.path === '/maps?map=arabia') expect(await checkHeadingsSeq('#map-details')).toEqual([]);
      if (vp.width === 360) expect(await page.locator(e.first).first().evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(800);
      await expectNoHorizontalOverflow(page, `${e.path}@${vp.width}`);
    }
    await openRoute(page, '/civ/Persians/bonus/1', '#bonus h1', { viewport: { width: vp.width, height: vp.height }, theme: vp.t });
    expect(await styleOf('#bonus .bon-hero h1'), `bonus@${vp.width}`).toMatchObject({ fs: mob ? 22 : 28, fw: 700, lh: 1.36 });
    expect(await styleOf('#bonus .bon-hero-en'), `bonus en@${vp.width}`).toMatchObject({ fs: mob ? 14 : 16, fw: 500, lang: 'en' });
    expect(await styleOf('#bonus .bonusbody h4.bonus-coverage-title'), `cov@${vp.width}`).toMatchObject({ fs: 18, fw: 700 });
    expect(await styleOf('#bonus .bon-aside .sideblk h4'), `aside@${vp.width}`).toMatchObject({ fs: 18, fw: 700 });
    await expect(page.locator('.bon-hero .dh-kicker')).toHaveCount(0);
    await expectNoWrappedNums(page, '#bonus .bon-hero', `bonus-persians@${vp.width}`);
    await expectNoHorizontalOverflow(page, `bonus@${vp.width}`);
  }
  await expect(page.locator('.ds-kicker')).toHaveCount(0);
  for (const p of ['/unit/2701', '/unit/878?civ=Slavs', '/civ/Ethiopians', '/building/49', '/unit/2584', '/unit/1753', '/unit/1253', '/tech/756', '/civ/Franks/bonus/3']) {
    await openRoute(page, p, 'h1', { viewport: { width: 360, height: 800 }, theme: 'light' });
    await expectNoHorizontalOverflow(page, `${p}@360`);
    await expectNoWrappedNums(page, 'h1', `${p} h1@360`);
  }
  await openRoute(page, '/dashboards/civ-model', '.ds-kicker', { viewport: { width: 1280, height: 900 } });
  expect(await page.locator('.ds-kicker').count()).toBeGreaterThan(0);
});
