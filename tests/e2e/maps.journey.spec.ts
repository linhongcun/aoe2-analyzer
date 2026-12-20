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
  openRoute,
  test,
  type Page,
} from './helpers/journey';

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
  await expect(page.getByTestId('map-unmodeled-size-notice')).toHaveCount(0);
  await expect(page.locator('#map-details')).toContainText('1 局');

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
