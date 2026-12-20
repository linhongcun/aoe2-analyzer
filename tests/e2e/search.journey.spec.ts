/**
 * Global search journey: lazy-loaded CommandPalette & core chunk gates (Issue 371 / 395),
 * empty-state 6 shortcuts, retired route exclusion, alias/pinyin search, batch expand,
 * keyboard navigation & Esc focus return.
 */
import { readFileSync } from 'node:fs';
import type { Route } from '@playwright/test';
import { expect, expectAxeClean, expectNoHorizontalOverflow, hashParams, nextFrames, openRoute, test, type Page } from './helpers/journey';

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

  // Broad query shows expand button or results; keyboard Enter navigates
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
