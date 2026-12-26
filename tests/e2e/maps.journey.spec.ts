/**
 * Maps journey: 83-map catalog & filters, Black Forest & basic map merged multi-size notice,
 * invalid map fail-closed recovery, Arena 1v1 physical workbench & 4v4 topology,
 * Nomad scope notice, clipboard fallback, catalog return snapshots, and WCAG AA hygiene.
 */
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectResponsiveClean,
  hashParams,
  nextFrames,
  openRoute,
  test,
  type Page,
} from './helpers/journey';
import { assertArabiaCardsAndCallout, assertChapterJump, assertMapChapterSpyAndProvenance, assertMapFocusStrategy, assertOpeningReadingLayout } from './mapsOpeningJourney';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

interface BasicFoldMetrics {
  readonly figTop: number;
  readonly capBottom: number;
  readonly featEndBottom: number;
  readonly scoutHeadingBottom: number;
  readonly scoutFirstLineBottom: number;
  readonly scoutLastLineBottom: number;
  readonly scrollNeeded: number;
  readonly viewHeight: number;
}

async function measureBasicFold(page: Page): Promise<BasicFoldMetrics> {
  await page.evaluate(async () => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    await document.fonts.ready;
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('.map-overview img'));
    await Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))));
  });
  return page.evaluate(() => {
    const rectsForText = (el: Element): DOMRect[] => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
    };
    const fig = document.querySelector('.map-overview figure')!;
    const cap = document.querySelector('.map-overview figcaption')!;
    const headings = Array.from(document.querySelectorAll('.map-overview-copy h2'));
    const paras = Array.from(document.querySelectorAll('.map-overview-copy p'));
    const featP = paras[0]!;
    const scoutH = headings[1]!;
    const scoutP = paras[1]!;
    const capRects = rectsForText(cap);
    const featRects = rectsForText(featP);
    const scoutHRects = rectsForText(scoutH);
    const scoutPRects = rectsForText(scoutP);
    const capBottom = Math.ceil(Math.max(...capRects.map((r) => r.bottom)));
    const featEndBottom = Math.ceil(Math.max(...featRects.map((r) => r.bottom)));
    const scoutHeadingBottom = Math.ceil(Math.max(...scoutHRects.map((r) => r.bottom)));
    const scoutFirstLineBottom = Math.ceil(Math.min(...scoutPRects.map((r) => r.bottom)));
    const scoutLastLineBottom = Math.ceil(Math.max(...scoutPRects.map((r) => r.bottom)));
    const viewHeight = window.innerHeight;
    return {
      figTop: Math.floor(fig.getBoundingClientRect().top),
      capBottom,
      featEndBottom,
      scoutHeadingBottom,
      scoutFirstLineBottom,
      scoutLastLineBottom,
      scrollNeeded: Math.max(0, scoutLastLineBottom - viewHeight),
      viewHeight,
    };
  });
}

async function assertUniqueBasicTeamNotice(page: Page, size: '2v2' | '3v3' | '4v4'): Promise<void> {
  const bar = page.getByTestId('map-unmodeled-size-notice');
  await expect(bar).toBeVisible();
  await expect(page.locator('.map-basic-notice')).toHaveCount(0);
  await expect(page.getByTestId('map-basic-detail').getByRole('note')).toHaveCount(0);
  const nonEmptyStatuses = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[role="status"]')).filter((el) => (el.textContent ?? '').trim().length > 0).length,
  );
  expect(nonEmptyStatuses).toBe(1);
  await expect(bar.getByRole('status')).toHaveText(`本图尚未建立 ${size} 物理模型，暂无该人数的资源与距离资料。可查看地形与侦察。`);
  const cta = bar.getByRole('link', { name: `查看有 ${size} 资料的地图` });
  await expect(cta).toHaveAttribute('href', `#/maps?forSize=${size}`);
  const box = await cta.boundingBox();
  expect(box && box.width >= 44 && box.height >= 44).toBe(true);
  const ctaLines = await cta.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top));
    return tops.length > 0 ? Math.max(...tops) - Math.min(...tops) : 0;
  });
  expect(ctaLines).toBeLessThanOrEqual(4);
}

test('83-map catalog, model tags, type filter, Black Forest workbench & invalid map recovery', async ({ page }) => {
  await openRoute(page, '/maps', '#map-details', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { level: 1, name: '地图', exact: true })).toBeVisible();
  await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await expect(page.getByTestId('map-catalog-model-tag-arabia')).toHaveText('有物理模型');
  await expect(page.getByTestId('map-catalog-model-tag-arena')).toHaveText('有物理模型');
  await expect(page.getByTestId('map-catalog-model-tag-black-forest')).toHaveText('有物理模型');

  // Black Forest detail & 1v1 sandbox handoff & small-sample caveat
  await page.locator('[data-map-link="black-forest"]').click();
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
  await expect(page.getByTestId('map-unmodeled-size-notice')).toHaveCount(0);
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', /#\/sandbox\?map=black-forest&size=1v1/);
  await openRoute(page, '/maps?map=black-forest&size=1v1', '[data-testid="map-physical-workbench"]');
  const bfBadge = page.getByTestId('map-wb-calibration-badge');
  await expect(bfBadge).toHaveAttribute('data-cal-state', 'calibrated'); await expect(bfBadge).toContainText(/非排位标准 2 人局录像.*已校准/);

  // Invalid map fail-closed (missing / unknown / conflict) & return to catalog
  for (const [query, expectedMsg] of [
    ['/maps?map=', '链接缺少地图名称。'],
    ['/maps?map=not-a-map&civ=Franks&age=3', '未找到这张地图。'],
    ['/maps?map=islands&map=arena', '链接指定了多张地图。'],
  ] as const) {
    await openRoute(page, query, '[role="alert"]');
    await expect(page.getByRole('alert')).toContainText(expectedMsg);
    await expect(page.getByTestId('map-basic-detail')).toHaveCount(0);
    await expect(page.getByTestId('map-unmodeled-size-notice')).toHaveCount(0);
    await page.getByRole('button', { name: '返回目录' }).click();
    await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  }

  // Closed type filter
  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('.map-result-count')).toContainText('11 / 83');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
});

test('Basic map merged multi-size notice, canonicalization, fold targets, long names & clipboard fallback', async ({ page, browser }) => {
  // Same-tab transitions: default -> 4v4 -> 2v2 -> 3v3 -> default without stealing focus
  await openRoute(page, '/maps?map=islands', '[data-testid="map-basic-detail"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.map-basic-notice')).toHaveText('尚未建模，暂无分人数的资源与距离资料。');
  await expect(page.getByTestId('map-unmodeled-size-notice')).toHaveCount(0);
  await expect(page.getByTestId('map-basic-detail').getByRole('link', { name: /资料的地图/ })).toHaveCount(0);

  const copyBtn = page.getByTestId('map-copy-detail-link').getByRole('button');
  await copyBtn.focus();
  for (const sz of ['4v4', '2v2', '3v3'] as const) {
    await page.evaluate((s) => { window.location.hash = `/maps?map=islands&size=${s}`; }, sz);
    await assertUniqueBasicTeamNotice(page, sz);
    await expect(page).toHaveURL(new RegExp(`#/maps\\?map=islands&size=${sz}$`));
    await expect(copyBtn).toBeFocused();
  }
  await page.evaluate(() => { window.location.hash = '/maps?map=islands'; });
  await expect(page.locator('.map-basic-notice')).toBeVisible();
  await expect(page.getByTestId('map-unmodeled-size-notice')).toHaveCount(0);

  // Size normalization (trimming valid team size; collapsing 1v1/empty/invalid/duplicates)
  await openRoute(page, '/maps?map=islands&size=%204v4%20', '[data-testid="map-unmodeled-size-notice"]');
  await expect(page).toHaveURL(/#\/maps\?map=islands&size=4v4$/);
  for (const badSize of ['size=1v1', 'size=', 'size=5v5', 'size=4v4&size=4v4', 'size=2v2&size=4v4']) {
    await openRoute(page, `/maps?map=islands&${badSize}`, '[data-testid="map-basic-detail"]');
    await expect(page).toHaveURL(/#\/maps\?map=islands$/);
    await expect(page.locator('.map-basic-notice')).toBeVisible();
    await expect(page.getByTestId('map-unmodeled-size-notice')).toHaveCount(0);
  }

  // Above-the-fold measurements across 1280/390/360 in both light & dark themes
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const sz of ['2v2', '3v3', '4v4'] as const) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openRoute(page, `/maps?map=islands&size=${sz}`, '[data-testid="map-unmodeled-size-notice"]');
      const d = await measureBasicFold(page);
      expect(d.figTop, `1280 ${theme} ${sz} figTop`).toBeLessThan(532);
      expect(d.scrollNeeded, `1280 ${theme} ${sz} scrollNeeded`).toBe(0);
      await expectNoHorizontalOverflow(page, `1280 ${theme} ${sz}`);
      await expectNoWrappedNums(page, '#map-details', `1280 ${theme} ${sz}`);

      await page.setViewportSize({ width: 390, height: 844 });
      const m390 = await measureBasicFold(page);
      expect(m390.figTop, `390 ${theme} ${sz} figTop`).toBeLessThan(500);
      expect(m390.capBottom, `390 ${theme} ${sz} capBottom`).toBeLessThanOrEqual(844);
      expect(m390.featEndBottom, `390 ${theme} ${sz} featEndBottom`).toBeLessThanOrEqual(844);
      expect(m390.scoutHeadingBottom, `390 ${theme} ${sz} scoutHeadingBottom`).toBeLessThanOrEqual(844);
      expect(m390.scoutFirstLineBottom, `390 ${theme} ${sz} scoutFirstLineBottom`).toBeLessThanOrEqual(844);
      expect(m390.scrollNeeded, `390 ${theme} ${sz} scrollNeeded`).toBeLessThan(99);
      await expectNoHorizontalOverflow(page, `390 ${theme} ${sz}`);
      await expectNoWrappedNums(page, '#map-details', `390 ${theme} ${sz}`);

      await page.setViewportSize({ width: 360, height: 844 });
      const m360 = await measureBasicFold(page);
      expect(m360.figTop, `360 ${theme} ${sz} figTop`).toBeLessThan(500);
      expect(m360.capBottom, `360 ${theme} ${sz} capBottom`).toBeLessThanOrEqual(844);
      expect(m360.featEndBottom, `360 ${theme} ${sz} featEndBottom`).toBeLessThanOrEqual(844);
      expect(m360.scoutHeadingBottom, `360 ${theme} ${sz} scoutHeadingBottom`).toBeLessThanOrEqual(844);
      expect(m360.scrollNeeded, `360 ${theme} ${sz} scrollNeeded`).toBeLessThan(123);
      await expectNoHorizontalOverflow(page, `360 ${theme} ${sz}`);
      await expectNoWrappedNums(page, '#map-details', `360 ${theme} ${sz}`);
    }
  }

  // Long names, four-lakes scouting content & land_nomad long description at 360px
  await applyTheme(page, 'light');
  for (const [id, sz, snippet] of [
    ['four-lakes', '4v4', '湖泊'],
    ['african_clearing', '4v4', '非洲林中空地'],
    ['scandinavia', '2v2', '斯堪的纳维亚'],
    ['land_nomad', '4v4', '陆地游牧'],
  ] as const) {
    await page.setViewportSize({ width: 360, height: 844 });
    await openRoute(page, `/maps?map=${id}&size=${sz}`, '[data-testid="map-unmodeled-size-notice"]');
    await assertUniqueBasicTeamNotice(page, sz);
    await expect(page.locator('#map-details')).toContainText(snippet);
    await expectNoHorizontalOverflow(page, `${id} ${sz} 360`);
    await expectNoWrappedNums(page, '#map-details', `${id} ${sz} 360`);
    const cta = page.getByTestId('map-unmodeled-size-notice').getByRole('link');
    await cta.focus();
    await expect(cta).toBeFocused();
  }

  // Copy link canonicalization: success & rejected clipboard fallback
  await openRoute(page, '/maps?map=islands&size=4v4&q=stale&coverage=basic', '[data-testid="map-unmodeled-size-notice"]', { viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/#\/maps\?map=islands&size=4v4$/);
  await page.evaluate(() => {
    const store = { last: '' };
    (window as unknown as { __clip: typeof store }).__clip = store;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { store.last = text; } },
    });
  });
  await page.getByTestId('map-copy-detail-link').getByRole('button').click();
  await expect(page.getByTestId('map-copy-detail-link').getByRole('button')).toContainText('已复制地图资料');
  const copied = await page.evaluate(() => (window as unknown as { __clip: { last: string } }).__clip.last);
  expect(copied).toMatch(/#\/maps\?map=islands&size=4v4$/);
  expect(copied).not.toMatch(/q=stale|coverage=/);

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } },
    });
  });
  await openRoute(page, '/maps?map=islands&size=2v2', '[data-testid="map-unmodeled-size-notice"]');
  await page.getByTestId('map-copy-detail-link').getByRole('button').click();
  const fallbackBox = page.getByTestId('map-share-fallback');
  await expect(fallbackBox).toBeVisible();
  await expect(fallbackBox.locator('textarea')).toHaveValue(/#\/maps\?map=islands&size=2v2$/);

  // Image load failure fallback & source links preservation (isolated context tolerates aborted img request)
  const imgCtx = await browser.newContext({ viewport: { width: 360, height: 844 } });
  const imgPage = await imgCtx.newPage();
  const pageErrors: string[] = [];
  imgPage.on('pageerror', (e) => pageErrors.push(e.message));
  try {
    await imgPage.route('**/img/maps/four-lakes*', (route) => route.abort());
    await openRoute(imgPage, '/maps?map=four-lakes&size=4v4', '[data-testid="map-unmodeled-size-notice"]');
    await expect(imgPage.locator('.map-overview .map-card-thumb-fallback')).toContainText('缩略图暂不可用');
    const sources = imgPage.locator('.map-basic-sources');
    await expect(sources.getByRole('link', { name: '预览图原件' })).toBeVisible();
    await expect(sources.getByRole('link', { name: '中文名与说明' })).toBeVisible();
    await expect(sources.getByRole('link', { name: '英文名与说明' })).toBeVisible();
    await expect(sources.locator('.map-checked-dates time')).toHaveCount(2);
    expect(pageErrors).toEqual([]);
  } finally {
    await imgCtx.close();
  }
});

test('Active-only same-size directory navigation, back focus, filter undo & catalog return snapshots', async ({ page, browser }) => {
  // Click (2v2), Enter (3v3), and Tab/hover do NOT auto-navigate
  await openRoute(page, '/maps?map=islands&size=2v2', '[data-testid="map-unmodeled-size-notice"]', { viewport: { width: 1280, height: 900 } });
  const cta2 = page.getByTestId('map-unmodeled-size-notice').getByRole('link', { name: '查看有 2v2 资料的地图' });
  await cta2.hover();
  await cta2.focus();
  await expect(page).toHaveURL(/#\/maps\?map=islands&size=2v2$/);
  const lenBefore2 = await page.evaluate(() => history.length);
  await cta2.click();
  await expect(page).toHaveURL(/#\/maps\?forSize=2v2$/);
  expect(await page.evaluate(() => history.length)).toBe(lenBefore2 + 1);
  await expect(page.locator('.map-result-count')).toContainText('4 / 83');
  await page.goBack();
  await expect(page).toHaveURL(/#\/maps\?map=islands&size=2v2$/);
  await expect(page.getByRole('heading', { level: 1, name: '岛屿' })).toBeFocused();

  await openRoute(page, '/maps?map=islands&size=3v3', '[data-testid="map-unmodeled-size-notice"]');
  const cta3 = page.getByTestId('map-unmodeled-size-notice').getByRole('link', { name: '查看有 3v3 资料的地图' });
  await cta3.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/maps\?forSize=3v3$/);
  await expect(page.locator('.map-result-count')).toContainText('4 / 83');
  await page.goBack();
  await expect(page).toHaveURL(/#\/maps\?map=islands&size=3v3$/);
  await expect(page.getByRole('heading', { level: 1, name: '岛屿' })).toBeFocused();

  // Touch tap (4v4), modeled map handoff, basic+forSize zero intersection & undo
  const touchCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const touchPage = await touchCtx.newPage();
  const touchErrors: string[] = [];
  touchPage.on('pageerror', (e) => touchErrors.push(e.message));
  try {
    await openRoute(touchPage, '/maps?map=islands&size=4v4', '[data-testid="map-unmodeled-size-notice"]');
    await touchPage.getByTestId('map-unmodeled-size-notice').getByRole('link', { name: '查看有 4v4 资料的地图' }).tap();
    await expect(touchPage).toHaveURL(/#\/maps\?forSize=4v4$/);
    await expect(touchPage.locator('.map-result-count')).toContainText('4 / 83');
    await touchPage.locator('[data-coverage-card="basic"]').click();
    await expect(touchPage.locator('.map-result-count')).toContainText('0 / 83');
    await touchPage.getByRole('button', { name: '移除人数 4v4', exact: true }).click();
    await expect(touchPage.locator('.map-result-count')).toContainText('79 / 83');
    await touchPage.goBack();
    await expect(touchPage).toHaveURL(/#\/maps\?map=islands&size=4v4$/);
    await expect(touchPage.getByRole('heading', { level: 1, name: '岛屿' })).toBeFocused();
    expect(touchErrors).toEqual([]);
  } finally {
    await touchCtx.close();
  }

  // Catalog return: search "岛屿" -> 3/83 -> name link & quick preview restore query, count, just-viewed, focus, cardTop
  await openRoute(page, '/maps?q=%E5%B2%9B%E5%B1%BF', '[data-map-link="islands"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.map-result-count')).toContainText('3 / 83');
  const topBefore = (await page.locator('[data-map-card="islands"]').boundingBox())!.y;
  await page.locator('[data-map-link="islands"]').click();
  await expect(page).toHaveURL(/#\/maps\?map=islands$/);
  await page.getByRole('button', { name: '返回目录' }).click();
  await expect(page).toHaveURL(/#\/maps\?q=%E5%B2%9B%E5%B1%BF$/);
  await expect(page.locator('.map-result-count')).toContainText('3 / 83');
  await expect(page.locator('[data-map-card="islands"]')).toContainText('刚查看');
  await expect(page.locator('[data-map-link="islands"]')).toBeFocused();
  const topAfter = (await page.locator('[data-map-card="islands"]').boundingBox())!.y;
  expect(Math.abs(topAfter - topBefore)).toBeLessThanOrEqual(4);

  // Quick preview return closes preview & restores focus; modeled 3v3+sort return preserves snapshot
  await page.locator('[data-map-preview-btn="islands"]').click();
  await expect(page.getByTestId('map-preview-detail-link')).toBeVisible();
  await page.getByTestId('map-preview-detail-link').click();
  await expect(page).toHaveURL(/#\/maps\?map=islands$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/maps\?q=%E5%B2%9B%E5%B1%BF$/);
  await expect(page.locator('[data-map-card="islands"]')).toContainText('刚查看');
  await expect(page.locator('[data-map-link="islands"]')).toBeFocused();
  await expect(page.getByTestId('map-preview-detail-link')).toHaveCount(0);

  await openRoute(page, '/maps?coverage=model&featured=1&forSize=3v3&sort=name', '[data-map-link="arabia"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.map-result-count')).toContainText('4 / 83');
  await page.locator('[data-map-link="arabia"]').click();
  await expect(page).toHaveURL(/#\/maps\?map=arabia&size=3v3$/);
  await page.getByRole('button', { name: '返回目录' }).click();
  await expect(page).toHaveURL(/#\/maps\?coverage=model&featured=1&forSize=3v3&sort=name$/);
  await expect(page.locator('[data-map-link="arabia"]')).toBeFocused();

  // Reflow before returning keeps target visible & separate direct detail does not reuse stale snapshot
  await openRoute(page, '/maps?q=%E5%B2%9B%E5%B1%BF', '[data-map-link="islands"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-map-link="islands"]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goBack();
  await expect(page.locator('[data-map-link="islands"]')).toBeFocused();
  await expect(page.locator('[data-map-link="islands"]')).toBeInViewport();
  await openRoute(page, '/maps?map=islands', '[data-testid="map-basic-detail"]');
  await page.getByRole('button', { name: '返回目录' }).click();
  await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
});

test('Modeled opening dedup, chapter keyboard focus & responsive reading order', async ({ page }) => {
  await openRoute(page, '/maps?map=arabia&size=1v1', '[data-testid="map-opening-section"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.getByTestId('map-opening-section')).toHaveCount(1);
  await expect(page.locator('.map-zone-summary-bar, [data-testid="map-nomad-zero-tc-declaration"]')).toHaveCount(0);
  await expect(page.getByTestId('map-physical-workbench')).not.toContainText('开局实体');
  expect(await page.evaluate(() => document.activeElement?.id ?? '')).not.toMatch(/^map-(opening|wb-zones)-head$/);
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const vp of [
      { width: 1280, height: 900, cols: 4, resource: '资源分布', opening: '开局条件' },
      { width: 390, height: 844, cols: 2, resource: '资源', opening: '开局' },
      { width: 360, height: 844, cols: 2, resource: '资源', opening: '开局' },
    ] as const) {
      const label = `${theme} ${vp.width}x${vp.height}`;
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'auto' }));
      await nextFrames(page, 2);
      await assertOpeningReadingLayout(page, vp.cols, label);
      await assertChapterJump(page, vp.resource, 'map-wb-zones-head', false, `${label} resources click`);
      await assertChapterJump(page, vp.opening, 'map-opening-head', true, `${label} opening Enter`);
      await page.keyboard.press('Tab');
      const summary = page.locator('#map-wb-provenance-details > summary');
      await expect(summary, `${label} next Tab reaches provenance summary`).toBeFocused();
      await page.keyboard.press('Enter');
      expect(await page.locator('#map-wb-provenance-details').evaluate((el: HTMLDetailsElement) => el.open), `${label} provenance opens`).toBe(true);
      await page.keyboard.press('Enter');
      expect(await page.locator('#map-wb-provenance-details').evaluate((el: HTMLDetailsElement) => el.open), `${label} provenance closes`).toBe(false);
      await assertMapChapterSpyAndProvenance(page, { opening: vp.opening, provenance: vp.width <= 720 ? '口径' : '数据口径' }, label);
      await expectNoHorizontalOverflow(page, `${label} opening overflow`);
      await expectNoWrappedNums(page, '#map-details', `${label} opening wrapped nums`);
    }
  }
});

test('Modeled opening redraws without stale state across continuous map and size switches', async ({ page }) => {
  await openRoute(page, '/maps?map=arena&size=3v3&role=pocket', '[data-testid="map-opening-section"]', { viewport: { width: 1280, height: 900 } });
  const opening = page.getByTestId('map-opening-section');
  const scope = page.getByTestId('map-opening-sandbox-scope');
  await expect(opening).toContainText('预建石墙与城门');
  await expect(opening).toContainText('城门朝向中场');
  await expect(scope).toHaveText('3v3 仅查资料，试算需改用 1v1，支持完整开局方案，可结合文明看差异。');
  await expect(page.locator('[data-topo-slot]')).toHaveCount(6);
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', '#/sandbox?map=arena&src_map=arena&src_size=3v3&src_role=pocket');

  await page.evaluate(() => { window.location.hash = '/maps?map=black-forest&size=4v4'; });
  await expect(scope).toHaveText('4v4 仅查资料，试算需改用 1v1，可按偏近、典型或偏远的可走距离试算开局。');
  await expect(opening).toContainText('树海分隔，林间隘口需自行封堵');
  await expect(opening).not.toContainText('城门朝向中场');
  const sizeGroup = page.getByTestId('map-physical-workbench').getByRole('group', { name: '对局规模' });
  const bf1 = sizeGroup.getByRole('button', { name: /1v1/ });
  await bf1.click();
  await expect(scope).toHaveText('1v1 沙盘可按偏近、典型或偏远的可走距离试算开局。');
  await expect(bf1).toBeFocused();
  await sizeGroup.getByRole('button', { name: /4v4/ }).click();
  await expect(scope).toHaveText('4v4 仅查资料，试算需改用 1v1，可按偏近、典型或偏远的可走距离试算开局。');

  await page.evaluate(() => { window.location.hash = '/maps?map=nomad&size=4v4'; });
  await expect(scope).toHaveText('4v4 仅查资料，试算需改用 1v1，从散民汇合、建城算到首名新训村民，外环可捕鱼，但试算不含后续经济、船坞或渔船。');
  await expect(opening).toContainText('随机分散');
  await expect(opening).toContainText('0 座');
  await expect(opening).not.toContainText('树海分隔');
  await page.getByTestId('map-physical-workbench').getByRole('group', { name: '对局规模' }).getByRole('button', { name: /1v1/ }).click();
  await expect(scope).toHaveText('1v1 沙盘从散民汇合、建城算到首名新训村民，外环可捕鱼，但试算不含后续经济、船坞或渔船。');
  await expect(opening).not.toContainText('1 座');

  await openRoute(page, '/maps?map=islands&size=4v4', '[data-testid="map-unmodeled-size-notice"]');
  await expect(page.getByTestId('map-opening-section')).toHaveCount(0);
  await expect(page.getByTestId('map-zone-ledger')).toHaveCount(0);
  await expect(page.getByTestId('map-nomad-zone-ledger')).toHaveCount(0);
});

test('Arabia 2v2 sandbox conversion roundtrip, share reopen & invalid-param cleanup notice', async ({ page }) => {
  await openRoute(page, '/maps?map=arabia&size=2v2&seed=max&herd=cow', '[data-testid="map-opening-section"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('map-opening-sandbox-scope')).toHaveText('2v2 仅查资料，试算需改用 1v1，支持完整开局方案，可结合文明看差异。');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', '#/sandbox?map=arabia&tier=max&herd=cow&src_map=arabia&src_size=2v2&src_seed=max&src_herd=cow');
  await page.getByTestId('map-sandbox-link').click();
  await expect(page.getByTestId('sbx-origin-banner')).toBeVisible();
  expect(['map', 'tier', 'herd', 'src_map', 'src_size', 'src_seed', 'src_herd'].map((key) => hashParams(page).get(key))).toEqual(['arabia', 'max', 'cow', 'arabia', '2v2', 'max', 'cow']);
  await expect(page.getByTestId('sbx-map-tier-max')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('sbx-map-herd-cow')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('sbx-origin-banner')).toContainText('来自阿拉伯半岛 2v2 偏远');

  await page.getByTestId('sbx-map-tier-typical').click();
  await expect.poll(() => hashParams(page).get('tier')).toBeNull();
  await page.getByTestId('sbx-map-herd-sheep').click();
  await expect.poll(() => hashParams(page).get('herd')).toBeNull();
  expect([hashParams(page).get('src_seed'), hashParams(page).get('src_herd')]).toEqual(['max', 'cow']);
  await expect(page.getByTestId('sbx-origin-return-link')).toHaveAttribute('href', '#/maps?map=arabia&size=2v2&seed=max&herd=cow');
  await page.getByTestId('sbx-origin-return-link').click();
  await expect(page).toHaveURL(/#\/maps\?map=arabia&size=2v2&seed=max&herd=cow$/);
  await expect(page.getByTestId('map-physical-workbench')).toContainText('2v2 双边家 · P90 档');
  await expect(page.getByTestId('map-physical-workbench')).toContainText('7 牛');

  await page.evaluate(() => {
    const store = { last: '' };
    (window as unknown as { __clip: typeof store }).__clip = store;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { store.last = text; } } });
  });
  await page.getByTestId('map-copy-detail-link').getByRole('button').click();
  const copied = await page.evaluate(() => (window as unknown as { __clip: { last: string } }).__clip.last);
  expect(copied).toMatch(/#\/maps\?map=arabia&size=2v2&seed=max&herd=cow$/);
  await page.goto(copied);
  await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
  await expect(page).toHaveURL(/#\/maps\?map=arabia&size=2v2&seed=max&herd=cow$/);
  await expect(page.getByTestId('map-physical-workbench')).toContainText('2v2 双边家 · P90 档');

  await openRoute(page, '/maps?map=arabia&size=2v2&seed=bad&herd=bad', '[data-testid="map-physical-workbench"]');
  await expect(page).toHaveURL(/#\/maps\?map=arabia&size=2v2$/);
  await expect(page.locator('.map-wb-notice-bar').filter({ hasText: '已按有效条件显示' })).toContainText('距离档位、牲畜与当前地图或人数不符，已按有效条件显示。');
});

test('Arena 1v1 physical workbench, 4v4 multi-size topology, Nomad scope & responsive WCAG AA', async ({ page }) => {
  // Arena 1v1 workbench & legacy param cleanup
  await openRoute(page, '/maps?map=arena&civ=Franks&opp=Goths&age=3&goldpos=forward&seed=max&herd=cow', '[data-testid="map-physical-workbench"]', {
    viewport: { width: 1280, height: 900 },
  });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page).toHaveURL(/#\/maps\?map=arena&seed=max&herd=cow$/);
  await expect(page.getByTestId('map-unmodeled-size-notice')).toHaveCount(0);
  const badge = wb.getByTestId('map-wb-calibration-badge');
  await expect(badge).toHaveAttribute('data-cal-state', 'calibrated');
  await expect(wb.getByTestId('map-arena-1v1-spatial-panel').locator('[data-spatial-item]')).toHaveCount(12);
  await expect(wb.getByTestId('map-arena-relic-split-card')).toContainText('3:2');
  await badge.click();
  await expect(page.locator('#map-wb-provenance-details')).toHaveAttribute('open', '');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', '#/sandbox?map=arena&tier=max&herd=cow');

  // Arena 4v4 multi-size topology & pocket route selection
  await openRoute(page, '/maps?map=arena', '[data-testid="map-physical-workbench"]');
  await wb.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /4v4/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('4v4');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'multi');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(8);
  await wb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' }).click();
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await wb.locator('[data-topo-slot="2"]').click();
  await expect.poll(() => hashParams(page).get('route')).toBe('pocket_to_ally_pocket_wall');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', '#/sandbox?map=arena&src_map=arena&src_size=4v4&src_role=pocket&src_route=pocket_to_ally_pocket_wall');
  await page.getByTestId('map-sandbox-link').click();
  await expect(page.getByTestId('sbx-origin-banner')).toContainText('来自竞技场 4v4');
  expect([hashParams(page).get('role'), hashParams(page).get('route'), hashParams(page).get('src_role'), hashParams(page).get('src_route')]).toEqual([null, null, 'pocket', 'pocket_to_ally_pocket_wall']);
  await page.getByTestId('sbx-origin-return-link').click();
  await expect(page).toHaveURL(/#\/maps\?map=arena&size=4v4&role=pocket&route=pocket_to_ally_pocket_wall$/);

  // Nomad 4 sizes keep nominal vs replay grid note without basic notice
  for (const [sz, nominal, grid] of [
    ['1v1', '120', '126'],
    ['2v2', '168', '176'],
    ['3v3', '200', '210'],
    ['4v4', '220', '231'],
  ] as const) {
    await openRoute(page, `/maps?map=nomad&size=${sz}`, '#map-details');
    await expect(page.locator('#map-details')).toContainText('无初始城镇中心');
    await expect(page.locator('#map-details')).toContainText(`${nominal} 格`);
    await expect(page.locator('#map-details')).toContainText(`${grid} 格`);
    await expect(page.getByTestId('map-unmodeled-size-notice')).toHaveCount(0);
  }

  // Arabia cards, disclosure & deer-chicken callout + focus strategy (cold vs in-app/chapters)
  await assertArabiaCardsAndCallout(page);
  await assertMapFocusStrategy(page);
  // Arabia & Islands 4v4 responsive & WCAG AA check
  await openRoute(page, '/maps?map=arabia', '[data-testid="map-physical-workbench"]');
  await expectResponsiveClean(page, { scope: '#map-details', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'maps-arabia' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#map-details', tags: AXE_TAGS, label: 'maps-arabia axe' });

  await openRoute(page, '/maps?map=islands&size=4v4', '[data-testid="map-unmodeled-size-notice"]');
  await expectResponsiveClean(page, { scope: '#map-details', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'maps-islands-4v4' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#map-details', tags: AXE_TAGS, label: 'maps-islands-4v4 axe' });
  await expectNoHorizontalOverflow(page);
});

test('基地核心资源采集距：360/390 四图（含游牧 1v1-4v4）名称与主值同行且右端对齐、1280 桌面对照', async ({ page }) => {
  const assertSiteListAligned = async (selector: string, label: string) => {
    const result = await page.evaluate((sel) => {
      const rows = [...document.querySelectorAll<HTMLElement>(`${sel} .map-site-row`)];
      const rights: number[] = [];
      const issues: string[] = [];
      for (const row of rows) {
        const nameEl = row.querySelector<HTMLElement>('.map-site-name')!;
        const valEl = row.querySelector<HTMLElement>('.map-site-right > :first-child')!;
        const nr = nameEl.getBoundingClientRect();
        const vr = valEl.getBoundingClientRect();
        const nameMid = nr.top + nr.height / 2;
        const valMid = vr.top + vr.height / 2;
        if (Math.abs(nameMid - valMid) > 6) issues.push(`${nameEl.textContent}:row-diff=${Math.round(nameMid - valMid)}`);
        if (nr.right > vr.left + 1) issues.push(`${nameEl.textContent}:overlap`);
        const sub = row.querySelector<HTMLElement>('.map-site-sub');
        const range = row.querySelector<HTMLElement>('.map-site-range');
        if (sub && sub.getBoundingClientRect().top < nr.bottom - 1) issues.push(`${nameEl.textContent}:sub-above`);
        if (range && range.getBoundingClientRect().top < (sub ? sub.getBoundingClientRect().bottom : nr.bottom) - 1) issues.push(`${nameEl.textContent}:range-overlap`);
        rights.push(vr.right);
      }
      const spread = rights.length ? Math.max(...rights) - Math.min(...rights) : 0;
      return { count: rows.length, spread, issues };
    }, selector);
    expect(result.count, `${label} rows`).toBeGreaterThan(0);
    expect(result.issues, `${label} issues`).toEqual([]);
    expect(result.spread, `${label} right spread`).toBeLessThanOrEqual(1);
  };

  for (const vp of [{ width: 360, height: 800 }, { width: 390, height: 844 }] as const) {
    const theme = vp.width === 360 ? 'light' : 'dark';
    for (const [mapId, tier] of [['arabia', 'typical'], ['arabia', 'max'], ['arena', 'typical'], ['arena', 'max'], ['black-forest', 'typical'], ['black-forest', 'max']] as const) {
      await openRoute(page, `/maps?map=${mapId}&seed=${tier}`, '[data-testid="map-base-site-distances-card"]', { viewport: vp, theme });
      await assertSiteListAligned('[data-testid="map-base-site-distances-card"]', `${mapId}-${tier}@${vp.width}`);
      await expectNoHorizontalOverflow(page);
    }

    // 确认阿拉伯 P50 与 P90 切换数据刷新
    await openRoute(page, '/maps?map=arabia&seed=typical', '[data-testid="map-base-site-distances-card"]', { viewport: vp, theme });
    const p50Wood = await page.locator('[data-site-key="siteWoodFromTcTiles"] .map-site-right > :first-child').textContent();
    await openRoute(page, '/maps?map=arabia&seed=max', '[data-testid="map-base-site-distances-card"]', { viewport: vp, theme });
    const p90Wood = await page.locator('[data-site-key="siteWoodFromTcTiles"] .map-site-right > :first-child').textContent();
    expect(p50Wood).not.toBe(p90Wood);

    // 标准游牧 1v1-4v4
    for (const sz of ['1v1', '2v2', '3v3', '4v4'] as const) {
      await openRoute(page, `/maps?map=nomad&size=${sz}`, '[data-testid="map-nomad-r15-list"]', { viewport: vp, theme });
      await assertSiteListAligned('[data-testid="map-nomad-r15-list"]', `nomad-${sz}@${vp.width}`);
      await expectNoHorizontalOverflow(page);
    }
  }

  // 1280 桌面对照：保持原有左右 flex 两列
  await openRoute(page, '/maps?map=arabia&seed=typical', '[data-testid="map-base-site-distances-card"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const desk = await page.evaluate(() => {
    const row = document.querySelector<HTMLElement>('[data-testid="map-base-site-distances-card"] .map-site-row')!;
    const left = row.querySelector<HTMLElement>('.map-site-left')!;
    return { rowDisplay: getComputedStyle(row).display, leftDisplay: getComputedStyle(left).display };
  });
  expect(desk.rowDisplay).toBe('flex');
  expect(desk.leftDisplay).toBe('flex');
});
