/**
 * Civs journey: 56-civ catalog, DLC/unit/tech requirement filters, quick filter chips,
 * preview drawer, compact view, pinyin search, CivPicker keyboard navigation,
 * civ detail overview/kit (regional & unique units/buildings), Wei/Shu/FinalCivs & WCAG AA.
 */
import civs from '../../data/game/civs.json' with { type: 'json' };
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectResponsiveClean, nextFrames, openRoute, pickCiv, test, withIsolatedPage, type Page } from './helpers/journey';
import { CATALOG_CASES, completeCatalogRoundTrip, enterCatalog, expectCatalogDestination, expectCatalogEntryRestored, expectFirstEvidenceAfterTab, expectPatchesAfterShiftTab, checkPendingCatalogReturn, checkInvalidCatalogEntry, readActiveFocus, readCatalogEntryGeometry, checkCatalogWidthChange, scrollCatalog } from './helpers/civCatalogReturn'; import { checkRepairCostJourney } from './helpers/buildingRepairCost'; import { checkCivToolsShareJourney } from './helpers/civToolsShare'; import { checkTreeSummarySlowCancel } from './helpers/routeScroll'; import { runCivChaptersAndPatchesLazyAudit } from './helpers/tree';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

type KitMeasurement = { ids: string[]; gaps: { from: string; to: string; gap: number }[]; contentWidth: number; gridColumns: string; colWidths: number[]; firstTops: number[]; rb?: { top: number; bottom: number }; barBottom: number; unitGaps: number[]; stageGaps: number[]; sepGaps: number[]; smallTargets: string[]; empty: number; emptyCols: number; longText: string; titleOk: boolean; overlap: number };
async function settleKit(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready); await nextFrames(page, 4); const y = await page.evaluate(() => scrollY); await nextFrames(page, 3); expect(await page.evaluate(() => scrollY), '章节落点稳定后不补滚').toBe(y);
}
async function measureKit(page: Page): Promise<KitMeasurement> {
  return page.evaluate(() => {
    const R = (el: Element) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };
    const vis = (el: Element) => { const r = el.getBoundingClientRect(), c = getComputedStyle(el); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
    const groups = [...document.querySelectorAll<HTMLElement>('#kit .civ-kit-group')].filter(vis).map((g) => { const title = g.querySelector<HTMLElement>(':scope > .civ-group-title')!, items = [...g.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el !== title && vis(el)); return { id: g.dataset.testid ?? '', tr: title.getBoundingClientRect(), items: items.map((el) => ({ cls: String(el.className), r: R(el) })) }; });
    const gaps = groups.slice(1).map((g, i) => ({ from: groups[i]!.id, to: g.id, gap: g.tr.top - Math.max(...groups[i]!.items.map((x) => x.r.bottom)) }));
    const rowsOf = (id: string) => groups.find((g) => g.id === id)?.items.filter((x) => x.cls.includes('kit-row')) ?? [];
    const gapsOf = (items: { r: { top: number; bottom: number; left: number; right: number } }[], horizontal = false) => items.slice(1).map((x, i) => horizontal && Math.abs(x.r.top - items[i]!.r.top) < 2 ? x.r.left - items[i]!.r.right : x.r.top - items[i]!.r.bottom);
    const stageItems = [...document.querySelectorAll<HTMLElement>('#kit [data-testid="civ-regional-units"] .kit-stage-link')].map((el) => ({ cls: String(el.className), r: R(el) }));
    const kit = document.querySelector<HTMLElement>('#kit')!, kr = kit.getBoundingClientRect(), kcs = getComputedStyle(kit), colsEl = document.querySelector<HTMLElement>('#kit .civ-kit-cols'), cols = [...document.querySelectorAll<HTMLElement>('#kit .civ-kit-col')];
    const probe = document.createElement('span'); probe.style.color = 'var(--color-text-2)'; document.body.append(probe); const span = document.querySelector('#kit .civ-group-title span')!, scs = getComputedStyle(span), text2 = getComputedStyle(probe).color; probe.remove();
    const rb = document.querySelector<HTMLElement>('[data-testid="civ-regional-buildings"] > .civ-group-title')?.getBoundingClientRect();
    return { ids: groups.map((g) => g.id), gaps, contentWidth: kr.width - parseFloat(kcs.paddingLeft) - parseFloat(kcs.paddingRight) - parseFloat(kcs.borderLeftWidth) - parseFloat(kcs.borderRightWidth), gridColumns: colsEl ? getComputedStyle(colsEl).gridTemplateColumns : '', colWidths: cols.map((el) => el.getBoundingClientRect().width), firstTops: cols.map((el) => el.querySelector('.civ-group-title')?.getBoundingClientRect().top ?? NaN), rb: rb && { top: rb.top, bottom: rb.bottom }, barBottom: document.querySelector('nav.detail-chapters')?.getBoundingClientRect().bottom ?? 0,
      unitGaps: gapsOf(rowsOf('civ-unique-units')), stageGaps: gapsOf(stageItems, true), sepGaps: [...gapsOf(rowsOf('civ-unique-techs')), ...gapsOf(rowsOf('civ-regional-buildings'))], smallTargets: [...document.querySelectorAll<HTMLElement>('#kit a[href], #kit button')].filter(vis).filter((el) => { const r = el.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map((el) => (el.textContent ?? '').trim()), empty: groups.filter((g) => !g.items.length).length, emptyCols: cols.filter((el) => !el.querySelector('.civ-kit-group')).length,
      longText: document.querySelector('[data-testid="civ-unique-techs"] .kit-row:last-of-type .kit-sub')?.textContent ?? '', titleOk: scs.fontSize === '12px' && scs.fontWeight === '400' && scs.color === text2, overlap: groups.filter((g) => g.items.some((x) => x.r.top < g.tr.bottom - 0.5)).length };
  });
}
async function tabTo(page: Page, target: ReturnType<Page['locator']>, key = 'Tab', max = 120): Promise<void> {
  for (let i = 0; i < max; i++) { if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return; await page.keyboard.press(key); await nextFrames(page, 1); }
  await expect(target, '真实键盘导航应到达目标链接').toBeFocused();
}
async function expectRingPixels(page: Page, target: ReturnType<Page['locator']>, bottomExpected = 0): Promise<void> {
  for (let frame = 0; frame < 2; frame++) {
    if (frame) await nextFrames(page, 1);
    const g = await target.evaluate((el) => { const r = el.getBoundingClientRect(), c = getComputedStyle(el), groups = [...document.querySelectorAll<HTMLElement>('#kit .civ-kit-group')], gi = groups.findIndex((x) => x.contains(el)), nt = groups[gi + 1]?.querySelector('.civ-group-title')?.getBoundingClientRect(), kit = document.querySelector('#kit')?.getBoundingClientRect(), nav = document.querySelector('nav.detail-chapters')?.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, color: c.outlineColor, ow: parseFloat(c.outlineWidth), oo: parseFloat(c.outlineOffset), style: c.outlineStyle, visible: el.matches(':focus-visible'), clearance: nt ? nt.top - (r.bottom + parseFloat(c.outlineWidth) + parseFloat(c.outlineOffset)) : 99, kitLeft: kit?.left ?? -99, kitRight: kit?.right ?? 9999, navBottom: nav?.bottom ?? 0 }; });
    const png = await page.screenshot({ type: 'png' });
    const m = await page.evaluate(async ({ png: b64, g }) => {
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(img, 0, 0); const d = ctx.getImageData(0, 0, c.width, c.height).data, rgb = g.color.match(/[\d.]+/g)!.map(Number);
      const is = (x: number, y: number) => { if (x < 0 || y < 0 || x >= c.width || y >= c.height) return false; const i = (y * c.width + x) * 4; return Math.abs(d[i]! - rgb[0]!) <= 2 && Math.abs(d[i + 1]! - rgb[1]!) <= 2 && Math.abs(d[i + 2]! - rgb[2]!) <= 2 && d[i + 3]! >= 250; };
      const scan = (x0: number, y0: number, x1: number, y1: number) => { let n = 0; for (let y = Math.floor(y0); y < Math.ceil(y1); y++) for (let x = Math.floor(x0); x < Math.ceil(x1); x++) if (is(x, y)) n++; return n; };
      const ix = Math.max(6, Math.round(g.width * 0.25)), iy = Math.max(8, Math.round(g.height * 0.25)), hx = [Math.ceil(g.left + ix), Math.floor(g.right - ix)], vy = [Math.ceil(g.top + iy), Math.floor(g.bottom - iy)];
      const counts = { top: scan(hx[0]!, g.top - 6, hx[1]!, g.top + 1), bottom: scan(hx[0]!, g.bottom - 1, hx[1]!, g.bottom + 6), left: scan(g.left - 6, vy[0]!, g.left + 1, vy[1]!), right: scan(g.right - 1, vy[0]!, g.right + 6, vy[1]!), corners: [[g.left - 6, g.top - 6], [g.right - 6, g.top - 6], [g.left - 6, g.bottom - 6], [g.right - 6, g.bottom - 6]].map(([x, y]) => scan(x!, y!, x! + 12, y! + 12)) };
      const bx0 = Math.ceil(g.left + 5), bx1 = Math.ceil(g.right - 5), by = Math.round(g.bottom + g.oo);
      return { counts, bottomRows: [0, 1].map((n) => scan(bx0, by + n, bx1, by + n + 1)), hw: hx[1]! - hx[0]!, vw: vy[1]! - vy[0]! };
    }, { png: png.toString('base64'), g });
    expect([g.visible, g.ow, g.oo, g.style], '焦点应为可见 2px/2px 实线').toEqual([true, 2, 2, 'solid']); expect(g.top - g.oo - g.ow, '焦点顶边不被吸顶章节栏遮住').toBeGreaterThanOrEqual(g.navBottom - 0.5); expect([g.left - g.oo - g.ow >= g.kitLeft - 0.5, g.right + g.oo + g.ow <= g.kitRight + 0.5], '焦点不被容器横向裁切').toEqual([true, true]);
    expect(m.counts.top).toBeGreaterThanOrEqual(Math.floor(m.hw * 1.5)); expect(m.counts.bottom).toBeGreaterThanOrEqual(Math.floor(m.hw * 1.5)); expect(m.counts.left).toBeGreaterThanOrEqual(Math.floor(m.vw * 1.5)); expect(m.counts.right).toBeGreaterThanOrEqual(Math.floor(m.vw * 1.5));
    for (const n of m.counts.corners) expect(n, '焦点四角逐帧可见').toBeGreaterThanOrEqual(5);
    if (bottomExpected) { expect(m.bottomRows[0], '末科技底边首排逐排像素').toBe(bottomExpected); expect(m.bottomRows[1], '末科技底边次排逐排像素').toBeGreaterThanOrEqual(bottomExpected - 6); expect(g.clearance, '焦点框底沿到下一标题色带净空').toBeGreaterThanOrEqual(7.99); }
  }
}
async function expectKitKeyboard(page: Page, width: number): Promise<void> {
  const techs = page.locator('[data-testid="civ-unique-techs"] > a.kit-row'), prev = techs.nth((await techs.count()) - 2), last = techs.last(), regional = page.locator('[data-testid="civ-regional-units"] a').first();
  const anchorY = await page.evaluate(() => scrollY); await tabTo(page, prev); await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), anchorY); await nextFrames(page, 1); const y = await page.evaluate(() => scrollY);
  await page.keyboard.press('Tab'); await nextFrames(page, 1); await expect(last).toBeFocused(); expect(await page.evaluate(() => scrollY)).toBe(y); await expectRingPixels(page, last, width === 390 ? 306 : 284);
  await page.keyboard.press('Tab'); await nextFrames(page, 1); await expect(regional).toBeFocused(); expect(await page.evaluate(() => scrollY)).toBe(y); await expectRingPixels(page, regional);
  await page.keyboard.press('Shift+Tab'); await nextFrames(page, 1); await expect(last).toBeFocused(); expect(await page.evaluate(() => scrollY)).toBe(y); await expectRingPixels(page, last, width === 390 ? 306 : 284);
  await page.keyboard.press('Shift+Tab'); await nextFrames(page, 1); await expect(prev).toBeFocused(); expect(await page.evaluate(() => scrollY)).toBe(y);
}
test('civ catalog filters, DLC & requirement chips, preview drawer, compact view & pinyin search', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/civs', '#grid .card', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await expect(page.locator('[data-testid="civ-quick-filters"] .civ-qchip')).toHaveCount(14);

  // Filter by DLC + Knight unit -> Burgundians & Sicilians -> remove & clear
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  await page.locator('#dlc').selectOption({ label: '西方霸主' });
  await page.locator('#option-search').fill('骑士');
  await page.getByRole('checkbox', { name: '添加单位 骑士', exact: true }).check();
  await expect
    .poll(() => page.locator('#grid .card').evaluateAll((els) => els.map((e) => e.getAttribute('data-civ')).sort()))
    .toEqual(['Burgundians', 'Sicilians']);
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);

  // Quick type chip syncs URL & copy filter link works
  const cavChip = page.locator('.civ-qchip[data-ty="cav"]');
  await cavChip.click();
  await expect(page).toHaveURL(/[?&]ty=cav/);
  await page.locator('.civ-copy-filter .detail-copy-button').click();
  await expect(page.locator('.civ-copy-filter [role="status"]')).toHaveText('链接已复制');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('ty=cav');
  await cavChip.click();

  // Preview drawer uses real civ bonus & links to full detail
  const franks = civs.find((c) => c.en === 'Franks')!;
  await page.locator('#grid .card[data-civ="Franks"] .civ-preview-btn').click();
  const preview = page.getByRole('complementary', { name: '文明速览' });
  await expect(preview).toContainText(franks.bon[0]!);
  await preview.getByRole('link', { name: '查看详情 法兰克', exact: true }).click();
  await expect(page.locator('#detail h1')).toContainText('法兰克');

  // 360px compact view & Chinese/English/pinyin search
  await openRoute(page, '/civs', '#grid .card', { viewport: { width: 360, height: 800 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  const search = page.getByRole('searchbox', { name: '搜索文明', exact: true });
  for (const q of ['亚美尼亚', 'Armenians', 'yameiniya', 'ymny']) {
    await search.fill(q);
    await expect(page.locator('#grid .card')).toHaveCount(1);
    await expect(page.locator('#grid .card').first()).toHaveAttribute('data-civ', 'Armenians');
  }
  await expectNoHorizontalOverflow(page);
});

test('civ detail kit (regional/unique units & buildings), crumbs, Wei/Shu/FinalCivs & CivPicker', async ({ page }) => {
  await openRoute(page, '/civ/Franks', '#detail h1', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#detail h1')).toContainText('法兰克');
  await expect(page.getByTestId('civ-profile-tool-builds')).toBeVisible();
  await expect(page.locator('nav.crumbs a').first()).toHaveAttribute('href', '#/');

  // Regional & unique buildings verification across representative civs
  await openRoute(page, '/civ/Armenians', '[data-testid="civ-regional-buildings"]');
  await expect(page.getByTestId('civ-regional-buildings')).toContainText('骡车');
  await expect(page.getByTestId('civ-regional-buildings')).toContainText('强化教堂');

  await openRoute(page, '/civ/Sicilians', '[data-testid="civ-unique-buildings"]');
  await expect(page.getByTestId('civ-unique-buildings')).toContainText('城楼');

  // Newer DLC civs (Wei / Shu / Muisca) load cleanly without missing modules
  for (const [en, zh] of [
    ['Wei', '魏'],
    ['Shu', '蜀'],
    ['Muisca', '穆伊斯卡'],
  ] as const) {
    await openRoute(page, `/civ/${en}`, '#detail h1');
    await expect(page.locator('#detail h1')).toContainText(zh);
  }

  // CivPicker search & select works from tech tree / detail navigation
  await openRoute(page, '/civ/Franks', '#detail h1');
  await expectResponsiveClean(page, { scope: '#detail', widths: [360, 1280], themes: ['light', 'dark'], label: 'civ-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#detail', tags: AXE_TAGS, label: 'civ-detail axe' });

  // Verify CivPicker helper on /bonuses jump
  await openRoute(page, '/bonuses', '#blist li');
  await pickCiv(page, '#bon-jump', 'Franks', { assertValue: false });
  await expect(page.locator('#bg-Franks .bg-head a')).toBeFocused();
});

async function checkKitCase(page: Page, civ: 'Franks' | 'Armenians', width: 390 | 360, theme: 'light' | 'dark', entry: 'click' | 'direct'): Promise<void> {
  const ready = '[data-testid="civ-unique-techs"] > a.kit-row', viewport = { width, height: 844 };
  if (entry === 'click') {
    await openRoute(page, `/civ/${civ}`, ready, { viewport, theme, waitFonts: true });
    await page.locator('nav.civ-chapters a').filter({ hasText: '兵种与科技' }).first().click();
    await expect.poll(() => new URL(page.url()).hash).toBe(`#/civ/${civ}#kit`);
    await expect(page.locator('#civ-kit-title')).toBeFocused();
  } else await openRoute(page, `/civ/${civ}#kit`, ready, { viewport, theme, waitFonts: true });
  await settleKit(page);
  const m = await measureKit(page), ids = civ === 'Franks' ? 'civ-unique-units,civ-unique-techs,civ-regional-units' : 'civ-unique-units,civ-unique-techs,civ-regional-units,civ-regional-buildings';
  expect([m.ids.join(','), m.empty, m.emptyCols, m.overlap, m.smallTargets, m.gaps.length], '合列组序、空组、热区与相邻组数').toEqual([ids, 0, 0, 0, [], civ === 'Franks' ? 2 : 3]);
  for (const g of m.gaps) expect(Math.abs(g.gap - 12), `${g.from}→${g.to} 组距`).toBeLessThanOrEqual(0.5);
  expect([m.sepGaps.every((n) => Math.abs(n) <= 0.5), m.titleOk], '分隔项外距 0 与说明层级').toEqual([true, true]);
  if (civ === 'Franks') expect(m.stageGaps.length > 0 && m.stageGaps.every((n) => Math.abs(n - 6) <= 0.5), '两阶横向间距 6px').toBe(true);
  if (civ === 'Armenians') {
    expect([m.unitGaps.length > 0 && m.unitGaps.every((n) => Math.abs(n - 6) <= 0.5), m.longText.includes('步兵 (除长矛兵系以外) 生命值 +30；牧师战士治疗速度 +100%。')], '单位行距与长说明完整').toEqual([true, true]);
    expect(m.rb, '区域建筑标题存在').toBeTruthy(); expect(m.rb!.top).toBeGreaterThanOrEqual(m.barBottom - 0.5); expect(m.rb!.bottom).toBeLessThanOrEqual(844);
    if (width === 390) { expect(Math.abs(m.rb!.top - 737.06)).toBeLessThanOrEqual(0.5); expect(Math.abs(m.rb!.bottom - 767.31)).toBeLessThanOrEqual(0.5); }
  }
  await expectNoHorizontalOverflow(page, `${civ} ${width} ${theme} ${entry} 横向溢出`);
  await expectNoWrappedNums(page, '#kit', `${civ} ${width} ${theme} ${entry} 数字折行`);
  await expectKitKeyboard(page, width);
}
for (const civ of ['Franks', 'Armenians'] as const) for (const width of [390, 360] as const) for (const theme of ['light', 'dark'] as const) for (const entry of ['click', 'direct'] as const)
  test(`civ kit merged spacing/focus ${civ} ${width} ${theme} ${entry}`, async ({ page }) => checkKitCase(page, civ, width, theme, entry));

test('civ kit merged group orders cover all 56 civs without empty residue', async ({ page }) => {
  await openRoute(page, `/civ/${civs[0]!.en}`, '#kit .civ-kit-group', { viewport: { width: 360, height: 844 }, theme: 'dark' });
  await page.evaluate(() => { (window as unknown as { kitSweep?: string }).kitSweep = 'alive'; });
  const counts: Record<string, number> = {}, reps: Record<string, string> = {};
  for (const c of civs) {
    await page.evaluate((en) => { window.location.hash = `/civ/${en}`; }, c.en);
    await expect(page.locator('#detail h1')).toContainText(c.zh); await expect(page.locator('#kit .civ-kit-group').first()).toBeVisible();
    const m = await measureKit(page), key = m.ids.slice(2).map((id) => id.replace(/^civ-/, '')).join(',');
    counts[key] = (counts[key] ?? 0) + 1; reps[c.en] = key;
    expect([m.empty, m.emptyCols, m.gaps.every((g) => Math.abs(g.gap - 12) <= 0.5)], `${c.en} 空组与相邻组距`).toEqual([0, 0, true]);
  }
  expect(counts, '六种组序固定分布').toEqual({ 'regional-units': 39, 'regional-units,regional-buildings': 8, 'unique-buildings,regional-units': 4, 'regional-buildings': 1, 'unique-buildings': 1, '': 3 });
  expect([reps.Franks, reps.Armenians, reps.Portuguese, reps.Georgians, reps.Bulgarians, reps.Japanese]).toEqual(['regional-units', 'regional-units,regional-buildings', 'unique-buildings,regional-units', 'regional-buildings', 'unique-buildings', '']);
  expect(await page.evaluate(() => (window as unknown as { kitSweep?: string }).kitSweep), '56 文明为同页切换').toBe('alive');
});

test('civ kit container boundary and desktop two-column alignment', async ({ page }) => {
  for (const [w, cw, one] of [[1157, 679, true], [1158, 680, false], [1159, 681, false]] as const) {
    await openRoute(page, '/civ/Armenians#kit', '#kit .civ-kit-group', { viewport: { width: w, height: 900 } });
    const m = await measureKit(page);
    expect(Math.abs(m.contentWidth - cw), `${w}px 视口容器宽`).toBeLessThanOrEqual(0.2);
    if (one) expect([m.gridColumns.split(' ').filter(Boolean).length, m.gaps.map((g) => Math.round(g.gap))]).toEqual([1, [12, 12, 12]]);
    else expect([m.gridColumns.split(' ').filter(Boolean).length, m.colWidths[0]!]).toEqual([2, cw === 680 ? 328 : 328.5]);
  }
  for (const theme of ['light', 'dark'] as const) for (const civ of ['Franks', 'Armenians'] as const) {
    await openRoute(page, `/civ/${civ}#kit`, '#kit .civ-kit-group', { viewport: { width: 1280, height: 900 }, theme });
    const m = await measureKit(page);
    expect([m.gridColumns.split(' ').filter(Boolean).length, Math.abs(m.firstTops[0]! - m.firstTops[1]!) <= 1, m.colWidths.length], `${civ} ${theme} 桌面双列`).toEqual([2, true, 2]);
  }
});

test('civ kit click-through targets, tech tree entry, axe and core loading retry', async ({ page, browser }) => {
  for (const [id, zh, age] of [[281, '掷斧兵', '城堡时代'], [2700, '骑马弩兵', '城堡时代'], [2701, '重装骑马弩兵', '帝王时代']] as const) {
    await openRoute(page, '/civ/Franks#kit', '#kit .civ-kit-group', { viewport: { width: 390, height: 844 } });
    const link = page.locator(`#kit a[href="#/unit/${id}?civ=Franks"]`);
    await expect(link).toBeVisible(); await link.click();
    await expect.poll(() => new URL(page.url()).hash).toBe(`#/unit/${id}?civ=Franks`);
    await expect(page.locator('#unit h1')).toContainText(zh); await expect(page.locator('#unitciv')).toHaveAttribute('data-value', 'Franks'); await expect(page.locator('[data-t="display-age"]')).toContainText(age);
  }
  for (const [id, zh, en, age, ageText] of [[1808, '骡车', 'Mule Cart', 1, '黑暗时代'], [1806, '强化教堂', 'Fortified Church', 3, '城堡时代']] as const) {
    await openRoute(page, '/civ/Armenians#kit', '#kit .civ-kit-group', { viewport: { width: 390, height: 844 } });
    const link = page.locator(`#kit a[href="#/building/${id}?civ=Armenians&age=${age}"]`);
    await expect(link.locator('.kit-icons img')).toBeVisible(); await expect(link).toContainText(en); await expect(link.locator('.kit-bdesc')).not.toBeEmpty(); await link.click();
    await expect.poll(() => new URL(page.url()).hash).toBe(`#/building/${id}?civ=Armenians&age=${age}`);
    await expect(page.locator('#building h1')).toContainText(zh); await expect(page.locator('#building-civ')).toHaveAttribute('data-value', 'Armenians'); await expect(page.getByRole('radiogroup', { name: '当前时代' }).getByRole('radio', { name: ageText, exact: true })).toHaveAttribute('aria-checked', 'true');
  }
  await openRoute(page, '/civ/Franks#kit', '#kit .civ-kit-group', { viewport: { width: 390, height: 844 } });
  await expect(page.getByTestId('civ-head-techtree')).toBeVisible(); await page.locator('.civ-kit-tree-link').click();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/civ/Franks#techtree'); await expect(page.locator('#techtree')).toBeFocused(); await expect(page.locator('#techtree')).toHaveAttribute('data-tree-civ', 'Franks');
  await expectAxeClean(page, { include: '#techtree', tags: AXE_TAGS, label: 'civ techtree landing axe' });
  await openRoute(page, '/civ/Franks#kit', '#kit .civ-kit-group', { viewport: { width: 390, height: 844 } });
  await expectAxeClean(page, { include: '#kit', tags: AXE_TAGS, label: 'civ kit axe' });
  await withIsolatedPage(browser, async (p) => {
    await p.route(/\/assets\/core-[^/]+\.js/, (route) => route.abort());
    await openRoute(p, '/civ/Franks#kit', '.civ-core-error', { viewport: { width: 390, height: 844 } });
    await expect(p.locator('.civ-core-error')).toContainText('兵种、科技和建筑加载失败。');
    await p.unroute(/\/assets\/core-[^/]+\.js/); const y = await p.evaluate(() => scrollY);
    await p.getByRole('button', { name: '重新加载' }).click();
    await expect(p.locator('[data-testid="civ-unique-techs"] > a.kit-row').first()).toBeVisible();
    expect([await p.evaluate(() => scrollY), await p.locator('#civ-kit-title').evaluate((el) => el === document.activeElement)], '重试回焦标题且不滚动').toEqual([y, true]);
  }, { width: 390, height: 844 }, { ignoreConsole: /dynamically imported module|Failed to fetch|Failed to load resource|ChunkLoadError|preload/i });
});

test('civ bonus cards: 4-tier grid, odd-last span, effect-first meta, team banner & boundary civs', async ({ page }) => {
  await openRoute(page, '/civ/Armenians', '#bonuses .brow', { viewport: { width: 1280, height: 900 } });
  const blrows = page.locator('#bonuses .blrows');
  const cards = blrows.locator('> .brow');
  await expect(cards).toHaveCount(5);
  const colCount = () => blrows.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
  expect(await colCount()).toBe(2);

  // 奇数末项跨列通栏；同行等高
  const [c0, c4, r0, r1] = await Promise.all([cards.nth(0).boundingBox(), cards.nth(4).boundingBox(), cards.nth(0).boundingBox(), cards.nth(1).boundingBox()]);
  expect(c4!.width).toBeGreaterThan(c0!.width * 1.9);
  expect(Math.abs(r0!.height - r1!.height)).toBeLessThanOrEqual(1);

  // 效果先于元信息；左侧对象图标渲染
  const first = cards.first();
  await expect(first.locator('.brow-icon .ic')).toBeVisible();
  const textFirst = await first.evaluate((el) => {
    const t = el.querySelector('.brow-t')!;
    const m = el.querySelector('.brow-meta')!;
    return Boolean(t.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(textFirst).toBe(true);

  // 4 档断点列数：>1100 双列 / 901–1100 单列 / 721–900 双列 / <=720 单列
  for (const [w, n] of [
    [1000, 1],
    [820, 2],
    [390, 1],
    [360, 1],
  ] as const) {
    await page.setViewportSize({ width: w, height: 900 });
    await expect.poll(colCount, { message: `${w}px columns` }).toBe(n);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(colCount).toBe(2);

  // 法兰克 4 条偶数 2+2 满排
  await openRoute(page, '/civ/Franks', '#bonuses .brow', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#bonuses .blrows > .brow')).toHaveCount(4);
  const fCards = page.locator('#bonuses .blrows > .brow');
  const [f0, f2, f3] = await Promise.all([fCards.nth(0).boundingBox(), fCards.nth(2).boundingBox(), fCards.nth(3).boundingBox()]);
  expect(Math.abs(f2!.width - f0!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(f3!.width - f0!.width)).toBeLessThanOrEqual(1);

  // 单层暖黄团队横幅：共享图标与说明，无嵌套白卡与冗余底行
  const team = page.getByTestId('civ-team');
  await expect(team).toContainText('团队加成 · 1v1 中对本文明常驻生效');
  await expect(team.locator('.civ-team-icon .ic')).toBeVisible();
  await expect(team.locator('.civ-team-list > .brow')).toHaveCount(1);
  await expect(team).not.toContainText('工具是否计入请查看依据');
  await expect(team.locator('.blrows')).toHaveCount(0);

  // 目录链接带入文明搜索并可返回；360 下保持 >=44px 触控
  const catalogLink = page.getByTestId('civ-bonuses-catalog-link');
  await catalogLink.click();
  await expect(page).toHaveURL(/#\/bonuses\?q=/);
  await expect(page.locator('#blist li').first()).toBeVisible();
  await page.goBack();
  await expect(catalogLink).toBeFocused();
  await expect(page.locator('#bonuses .brow').first()).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  const linkBox = await catalogLink.boundingBox();
  expect(linkBox!.height).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalOverflow(page);
  // 大字号放不下时整项折至标题下方左对齐
  await page.addStyleTag({
    content: '#bonuses .civ-section-head > h2{font-size:26px} #bonuses .civ-bonus-catalog-link{font-size:18px}',
  });
  await nextFrames(page);
  const [h2Box, wrappedLink] = await Promise.all([page.locator('#civ-bonus-title').boundingBox(), catalogLink.boundingBox()]);
  if (wrappedLink!.y > h2Box!.y + h2Box!.height) {
    expect(Math.abs(wrappedLink!.x - h2Box!.x)).toBeLessThanOrEqual(2);
  }

  // 目录链接常态计算色与根变量 --color-accent 完全一致（浅/深主题）
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    const isAccent = await catalogLink.evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--color-accent)';
      el.after(probe);
      const same = getComputedStyle(el).color === getComputedStyle(probe).color;
      probe.remove();
      return same;
    });
    expect(isAccent, `${theme} 主题目录链接应使用 --color-accent`).toBe(true);
  }
  await applyTheme(page, 'light');
  await page.setViewportSize({ width: 1280, height: 900 });
});

test('civ bonus boundary civs: notes bar, warnings, Jurchens atomic state, Georgia repair link & retry paths', async ({ page, browser }) => {
  // 撒克逊人 / 波斯 / 印加：点评落卡内底栏通栏
  for (const [en, insightId] of [
    ['Saxons', 'saxons-stone'],
    ['Persians', 'persians-tc-hp'],
    ['Incas', 'incas-stone'],
  ] as const) {
    await openRoute(page, `/civ/${en}`, '.brow .civ-inline-note', { viewport: { width: 1280, height: 900 } });
    const note = page.locator(`.brow .civ-inline-note:has([data-insight-id="${insightId}"])`);
    await expect(note).toHaveCount(1);
    const [card, noteBox] = await Promise.all([note.locator('xpath=ancestor::li[1]').boundingBox(), note.boundingBox()]);
    expect(noteBox!.width).toBeGreaterThan(card!.width * 0.8);
  }

  // 女真第 4 条：5 分类 + 部分计入 + ⓘ 原子组不拆、44×44 可点
  await openRoute(page, '/civ/Jurchens', '#bonuses .brow', { viewport: { width: 1280, height: 900 } });
  const jCard = page.locator('#bonuses .blrows > .brow').nth(3);
  await expect(jCard.locator('.brow-cat')).toHaveCount(5);
  const state = jCard.locator('.brow-state');
  await expect(state.locator('.brow-level.part')).toHaveText('部分计入');
  // 分隔点 · 收进原子组起首：折行时随「部分计入 ⓘ」整体换行，不留在上一行末尾
  await expect(jCard.locator('.brow-meta > .brow-sep')).toHaveCount(4);
  await expect(state.locator('.brow-sep').first()).toHaveText('·');
  const stateStyle = await state.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { display: cs.display, wrap: cs.flexWrap };
  });
  // 规则声明 inline-flex；作为 .brow-meta 的 flex 子项按规范块化为 flex，仍是不可拆原子组
  expect(stateStyle).toEqual({ display: 'flex', wrap: 'nowrap' });
  const action = state.locator('.brow-action');
  const actionBox = await action.boundingBox();
  expect(Math.round(actionBox!.width)).toBe(44);
  expect(Math.round(actionBox!.height)).toBe(44);
  await action.click({ position: { x: 22, y: 22 } });
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(action).toBeFocused();

  // 瞿折罗 / 魏：游戏说明与数据不一致警告保留
  for (const en of ['Gurjaras', 'Wei'] as const) {
    await openRoute(page, `/civ/${en}`, '.brow .civ-bonus-warning', { viewport: { width: 1280, height: 900 } });
    await expect(page.locator('.brow .civ-bonus-warning').first()).toHaveText('游戏说明与游戏数据不一致');
  }

  // 格鲁吉亚团队横幅保留修复费用链接：带参直达、无框左对齐主色文字链接、≥44px
  await openRoute(page, '/civ/Georgians', '[data-testid="civ-team"] .community-tool-entry', { viewport: { width: 1280, height: 900 } });
  const repairLink = page.locator('[data-testid="civ-team"] .community-tool-entry');
  await expect(repairLink).toHaveAttribute('href', '#/building/109?civ=Georgians#repair-cost');
  const repairStyle = await repairLink.evaluate((el) => {
    const cs = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return { bg: cs.backgroundColor, border: cs.borderTopWidth, color: cs.color, h: box.height };
  });
  expect(repairStyle.bg).toBe('rgba(0, 0, 0, 0)');
  expect(repairStyle.border).toBe('0px');
  expect(repairStyle.h).toBeGreaterThanOrEqual(44);

  // 两路异步失败独立重试（独立页面避免模块级缓存命中）：计入状态失败 → 重试读取恢复且聚焦标题；弹窗明细失败 → 仅重试明细
  await withIsolatedPage(
    browser,
    async (p2) => {
      await p2.route(/\/assets\/bonusUsage-[^/]+\.js/, (route) => route.abort());
      await openRoute(p2, '/civ/Armenians', '.civ-bonus-level-error', { viewport: { width: 1280, height: 900 } });
      await expect(p2.getByTestId('civ-bonus-level-error')).toContainText('暂时无法读取计入状态。');
      await p2.unroute(/\/assets\/bonusUsage-[^/]+\.js/);
      await p2.getByRole('button', { name: '重试读取' }).click();
      await expect(p2.locator('#civ-bonus-title')).toBeFocused();
      await expect(p2.locator('#bonuses .brow-level').first()).toHaveText(/已计入|部分计入|仅文本/);

      await p2.route(/\/assets\/BonusBody-[^/]+\.js/, (route) => route.abort());
      await p2.locator('#bonuses .brow').first().locator('.brow-action').click();
      const dialog = p2.locator('dialog[open]');
      await expect(dialog).toContainText('这条加成的明细读取失败');
      await p2.unroute(/\/assets\/BonusBody-[^/]+\.js/);
      await dialog.getByRole('button', { name: '重试读取明细' }).click();
      await expect(dialog.locator('[data-usage], .busage, .affef').first()).toBeVisible();
      await p2.keyboard.press('Escape');
    },
    { width: 1280, height: 900 },
    { ignoreConsole: /dynamically imported module|Failed to fetch|Failed to load resource|ChunkLoadError|preload/i },
  );

  // 360 双主题无横向溢出与数字不折行；双宽双主题 Axe
  await openRoute(page, '/civ/Armenians', '#bonuses .brow', { viewport: { width: 390, height: 844 } });
  await expectResponsiveClean(page, { scope: '#bonuses', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'civ-bonuses' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#bonuses', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: 'civ-bonuses axe' });
});

test('civ bonuses catalog browser-back restores focus, reading position and natural order', async ({ page }) => {
  const franks = CATALOG_CASES.Franks;
  await openRoute(page, '/civ/Franks?civList=ty%3Dcav#bonuses', '#bonuses .brow-action', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.evaluate(() => window.scrollTo(0, Math.min(210, document.documentElement.scrollHeight - window.innerHeight)));
  await nextFrames(page, 1);
  const before = await readCatalogEntryGeometry(page);
  await enterCatalog(page, franks, 'keyboard');
  await scrollCatalog(page, 'top');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/civ/Franks?civList=ty%3Dcav#bonuses');
  await expectCatalogEntryRestored(page, before, true);
  await expectFirstEvidenceAfterTab(page, franks.firstEvidence);

  await page.goForward();
  await expectCatalogDestination(page, franks);
  await expect(page.getByTestId('civ-bonuses-catalog-link')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('civ-bonuses-catalog-link')).toBeFocused({ timeout: 3000 });
  await expectPatchesAfterShiftTab(page);
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('civ-bonuses-catalog-link')).toBeFocused();

  await page.evaluate(() => window.scrollTo(0, 0));
  await nextFrames(page, 1);
  const reentered = await readCatalogEntryGeometry(page);
  await page.keyboard.press('Enter');
  await expectCatalogDestination(page, franks);
  await scrollCatalog(page, 'bottom');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/civ/Franks?civList=ty%3Dcav#bonuses');
  await expectCatalogEntryRestored(page, reentered, true);

  await pickCiv(page, '#civ-head-switch', 'Britons', { assertValue: false });
  const switched = await readActiveFocus(page);
  expect([switched.id, switched.text]).toEqual(['civ-head-switch', '切换文明不列颠']);
  const britonsBefore = await readCatalogEntryGeometry(page);
  await enterCatalog(page, CATALOG_CASES.Britons, 'mouse');
  await scrollCatalog(page, 'bottom');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/civ/Britons?civList=ty%3Dcav');
  await expectCatalogEntryRestored(page, britonsBefore, false);
});

test('civ bonuses catalog return covers input, theme, motion and width representatives', async ({ browser }) => {
  const cases = [
    { civ: CATALOG_CASES.Britons, width: 1280, height: 900, theme: 'dark', motion: 'reduce', input: 'mouse', firstKey: 'tab', catalogScroll: 'bottom' },
    { civ: CATALOG_CASES.Franks, width: 390, height: 844, theme: 'light', motion: 'no-preference', input: 'touch', firstKey: 'shift', catalogScroll: 'top' },
    { civ: CATALOG_CASES.Britons, width: 390, height: 844, theme: 'dark', motion: 'no-preference', input: 'keyboard', firstKey: 'tab', catalogScroll: 'top' },
  ] as const;
  for (const item of cases) {
    await withIsolatedPage(browser, async (page) => {
      await page.emulateMedia({ reducedMotion: item.motion });
      await openRoute(page, `/civ/${item.civ.en}`, '#bonuses .brow-action', { viewport: { width: item.width, height: item.height }, theme: item.theme });
      await page.evaluate(() => window.scrollTo(0, Math.min(180, document.documentElement.scrollHeight - window.innerHeight)));
      await nextFrames(page, 1);
      const before = await completeCatalogRoundTrip(page, item.civ, item.input, item.catalogScroll);
      await expectCatalogEntryRestored(page, before, item.input === 'keyboard');
      if (item.firstKey === 'tab') await expectFirstEvidenceAfterTab(page, item.civ.firstEvidence);
      else await expectPatchesAfterShiftTab(page);
    }, { width: item.width, height: item.height }, { isMobile: item.input === 'touch', hasTouch: item.input === 'touch' });
  }
});

test('civ bonuses catalog return makes only the minimum reveal correction after width changes', async ({ browser }) => {
  // 保留锚点鼠标回程，另用独立新页覆盖未带锚点的真实滚轮和键盘回程。
  for (const [civ, anchored] of [
    [CATALOG_CASES.Franks, true],
    [CATALOG_CASES.Britons, false],
    [CATALOG_CASES.Franks, false],
  ] as const) {
    await withIsolatedPage(browser, (page) => checkCatalogWidthChange(page, civ, anchored), { width: 390, height: 844 });
  }
});

test('civ bonuses catalog return ignores missing, cancelled, refreshed, replaced and new-tab journeys', async ({ page }) => {
  await openRoute(page, '/civ/Franks', '#detail h1', { viewport: { width: 390, height: 844 } });
  await page.keyboard.press('Tab');
  expect((await readActiveFocus(page)).text).toBe('跳到主内容');

  await page.evaluate(() => {
    const link = document.querySelector('[data-testid="civ-bonuses-catalog-link"]');
    const cancel = (event: Event) => { event.preventDefault(); link?.removeEventListener('click', cancel, true); };
    link?.addEventListener('click', cancel, true);
  });
  await page.getByTestId('civ-bonuses-catalog-link').click();
  await nextFrames(page, 1);
  expect(new URL(page.url()).hash).toBe('#/civ/Franks');
  await page.evaluate(() => { window.location.hash = `/bonuses?q=${encodeURIComponent('法兰克')}`; });
  await expect(page.locator('#bq')).toHaveValue('法兰克');
  await page.goBack();
  await nextFrames(page, 4);
  expect((await readActiveFocus(page)).testId).not.toBe('civ-bonuses-catalog-link');

  await enterCatalog(page, CATALOG_CASES.Franks, 'mouse');
  await page.reload();
  await expect(page.locator('#bq')).toHaveValue('法兰克');
  await page.goBack();
  await nextFrames(page, 4);
  expect((await readActiveFocus(page)).testId).not.toBe('civ-bonuses-catalog-link');

  await enterCatalog(page, CATALOG_CASES.Franks, 'mouse');
  await page.goBack();
  await expect(page.getByTestId('civ-bonuses-catalog-link')).toBeFocused({ timeout: 3000 });
  await page.locator('nav.civ-chapters a').filter({ hasText: '兵种与科技' }).first().click();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/civ/Franks#kit');
  await page.goBack();
  await nextFrames(page, 4);
  expect((await readActiveFocus(page)).testId).not.toBe('civ-bonuses-catalog-link');

  const link = page.getByTestId('civ-bonuses-catalog-link');
  for (const open of [() => link.click({ button: 'middle' }), () => link.click({ modifiers: ['ControlOrMeta'] })]) {
    const [popup] = await Promise.all([page.context().waitForEvent('page'), open()]);
    await expectCatalogDestination(popup, CATALOG_CASES.Franks);
    expect(new URL(page.url()).hash).toBe('#/civ/Franks');
    await popup.close();
  }
});

test('civ bonuses catalog return waits for the chapter, respects intervening focus and falls back only when needed', async ({ browser }) => {
  const openAndEnter = async (page: Page) => {
    await openRoute(page, '/civ/Franks#bonuses', '#bonuses .brow-action', { viewport: { width: 390, height: 844 }, theme: 'light' });
    await enterCatalog(page, CATALOG_CASES.Franks, 'keyboard');
  };

  for (const action of ['wait', 'Tab', 'focus', 'scroll'] as const) {
    await withIsolatedPage(browser, async (page) => {
      await openAndEnter(page);
      await checkPendingCatalogReturn(page, action);
    });
  }

  for (const state of ['hidden', 'disabled', 'unfocusable', 'missing-both'] as const) {
    await withIsolatedPage(browser, async (page) => {
      await openAndEnter(page);
      await checkInvalidCatalogEntry(page, state);
    });
  }
});

test('civ bonuses chapter, dialog, single detail and filtered catalog keep distinct return targets', async ({ page }) => {
  await openRoute(page, '/civ/Franks', '#bonuses .brow-action', { viewport: { width: 390, height: 844 } });
  const chapter = page.locator('nav.civ-chapters').getByText('加成', { exact: true });
  await chapter.click();
  await expect(page.locator('#civ-bonus-title')).toBeFocused();
  const button = page.locator('#bonuses .brow-action').first();
  await button.click();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await button.click();
  const detail = page.getByRole('link', { name: /查看完整详情/ });
  await detail.click();
  await expect(page.locator('#bonus h1')).toBeVisible();
  await page.goBack();
  await expect(button).toBeFocused();

  const before = await readCatalogEntryGeometry(page);
  await enterCatalog(page, CATALOG_CASES.Franks, 'keyboard'); await page.getByRole('button', { name: '筛选' }).click();
  const textOnly = page.getByRole('radio', { name: /有计入/ });
  await textOnly.click(); await page.getByRole('button', { name: /^筛选/ }).click();
  const rows = page.locator('#blist .bg-row');
  await expect(rows).toHaveCount(5);
  const row = rows.filter({ hasText: '城堡' }).locator('a').first();
  await nextFrames(page, 3);
  const y = await page.evaluate(() => window.scrollY);
  await row.press('Enter');
  await expect(page.locator('#bonus h1')).toBeVisible();
  await page.goBack();
  await expect(row).toBeFocused();
  await expect(rows).toHaveCount(5);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  await page.getByRole('button', { name: /^筛选/ }).press('Enter'); await expect(textOnly).toBeChecked();
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Franks#bonuses$/);
  await expectCatalogEntryRestored(page, before, true);
  await chapter.click();
  await expect(page.locator('#civ-bonus-title')).toBeFocused();
  await button.click();
  await detail.click();
  await page.locator('.bon-back-btn').click();
  await expect(page).toHaveURL(/#\/civ\/Franks$/);
  await expect(page.getByTestId('civ-bonuses-catalog-link')).not.toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
test('repair-cost compact note: entries, occlusion, 4 states, keyboard & zero leaks', ({ page }) => checkRepairCostJourney(page)); test('civ prep tools dedup, 5-chapter nav, POP return, share card alignment, dual copy & folded footer', ({ page, context, browser }) => { test.setTimeout(120_000); return checkCivToolsShareJourney(page, context, browser); }); test('tree unavailable summary return: slow trees load bidirectional cancel control and subsequent POP restore', ({ context }) => { test.setTimeout(120_000); return checkTreeSummarySlowCancel(context); }); test('civ chapters show all 5 items at 360/390 without fade clipping and keep #patches icons lazy until scrolled (issue 2617)', async ({ browser }) => { test.setTimeout(90_000); await runCivChaptersAndPatchesLazyAudit(browser); });
