/**
 * Civs journey: 56-civ catalog, DLC/unit/tech requirement filters, quick filter chips,
 * preview drawer, compact view, pinyin search, CivPicker keyboard navigation,
 * civ detail overview/kit (regional & unique units/buildings), Wei/Shu/FinalCivs & WCAG AA.
 */
import civs from '../../data/game/civs.json' with { type: 'json' };
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  nextFrames,
  openRoute,
  pickCiv,
  test,
  withIsolatedPage,
  type Page,
} from './helpers/journey';
import {
  CATALOG_CASES,
  completeCatalogRoundTrip,
  enterCatalog,
  expectCatalogDestination,
  expectCatalogEntryRestored,
  expectFirstEvidenceAfterTab,
  expectFormationsAfterShiftTab,
  checkPendingCatalogReturn,
  checkInvalidCatalogEntry,
  readActiveFocus,
  readCatalogEntryGeometry,
  readFocusRevealMetrics,
  scrollCatalog,
} from './helpers/civCatalogReturn';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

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
  await expect(page.getByTestId('civ-tool-builds')).toBeVisible();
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

  // 格鲁吉亚团队横幅保留修复费用链接：无框左对齐主色文字链接、≥44px
  await openRoute(page, '/civ/Georgians', '[data-testid="civ-team"] .community-tool-entry', { viewport: { width: 1280, height: 900 } });
  const repairLink = page.locator('[data-testid="civ-team"] .community-tool-entry');
  await expect(repairLink).toHaveAttribute('href', '#/building/109#repair-cost');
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
  await expectFormationsAfterShiftTab(page);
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
      else await expectFormationsAfterShiftTab(page);
    }, { width: item.width, height: item.height }, { isMobile: item.input === 'touch', hasTouch: item.input === 'touch' });
  }
});

test('civ bonuses catalog return makes only the minimum reveal correction after width changes', async ({ browser }) => {
  await withIsolatedPage(browser, async (page) => {
    await openRoute(page, '/civ/Franks#bonuses', '#bonuses .brow-action', { viewport: { width: 390, height: 844 }, theme: 'light' });
    const before = await readCatalogEntryGeometry(page);
    await enterCatalog(page, CATALOG_CASES.Franks, 'mouse');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goBack();
    const link = page.getByTestId('civ-bonuses-catalog-link');
    await expect(link).toBeFocused({ timeout: 3000 });
    await nextFrames(page, 2);
    const first = await readCatalogEntryGeometry(page);
    await nextFrames(page, 3);
    const second = await readCatalogEntryGeometry(page);
    expect(Math.abs(first.scrollY - second.scrollY)).toBeLessThanOrEqual(1);
    expect(Math.abs(first.top - second.top)).toBeLessThanOrEqual(1);
    expect(second.scrollY).toBeLessThan(before.scrollY);
    expect(second.width).toBeGreaterThan(before.width);
    const geometry = await readFocusRevealMetrics(page, '[data-testid="civ-bonuses-catalog-link"]');
    expect(geometry.outerTopGap).toBeGreaterThanOrEqual(0);
    expect(geometry.outerTopGap).toBeLessThan(1);
    expect(geometry.bottom).toBeLessThanOrEqual(geometry.viewportBottom);
  }, { width: 390, height: 844 });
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
  await enterCatalog(page, CATALOG_CASES.Franks, 'keyboard');
  const textOnly = page.getByRole('radio', { name: /仅文本/ });
  await textOnly.click();
  const rows = page.locator('#blist .bg-row');
  await expect(rows).toHaveCount(2);
  const row = rows.filter({ hasText: '城堡' }).locator('a').first();
  await nextFrames(page, 3);
  const y = await page.evaluate(() => window.scrollY);
  await row.press('Enter');
  await expect(page.locator('#bonus h1')).toBeVisible();
  await page.goBack();
  await expect(row).toBeFocused();
  await expect(textOnly).toBeChecked();
  await expect(rows).toHaveCount(2);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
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
