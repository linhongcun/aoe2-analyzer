/**
 * Buildings journey: 38-building catalog filters & pinyin search, building detail D2/7-axis peak stats,
 * civ scope toggle, unavailable civ guard, Mule Cart, civ rank sorting, garrison firepower preview,
 * workspace entry & responsive WCAG AA hygiene.
 */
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

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** 逐项核对峰值语义组真实行框：每个 metric / source 组单行无词中断行、热区 >= 44x44、文字与箭头间隔 >= 4px、视野与网格等宽。 */
async function expectPeakPortraitGeometry(page: Page, label: string) {
  const report = await page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>('[data-t="building-peak-grid"]');
    const los = grid?.querySelector<HTMLElement>('[data-stat="los"]');
    const triggers = [...document.querySelectorAll<HTMLButtonElement>('#building-core button.bd-peak-trigger')];
    const wrappedGroups: string[] = [];
    const undersized: string[] = [];
    const tightArrow: string[] = [];
    for (const btn of triggers) {
      const axis = btn.dataset.peakAxis ?? '?';
      const rect = btn.getBoundingClientRect();
      if (rect.width < 43.5 || rect.height < 43.5) {
        undersized.push(`${axis}:${rect.width.toFixed(1)}x${rect.height.toFixed(1)}`);
      }
      const arrow = btn.querySelector<SVGElement>('.bd-peak-arrow');
      const textWrap = btn.querySelector<HTMLElement>('.bd-peak-trigger-text');
      if (arrow && textWrap) {
        const gap = arrow.getBoundingClientRect().left - textWrap.getBoundingClientRect().right;
        if (gap < 3.5) tightArrow.push(`${axis}:${gap.toFixed(1)}px`);
      }
      for (const grp of btn.querySelectorAll<HTMLElement>('[data-peak-group]')) {
        const range = document.createRange();
        range.selectNodeContents(grp);
        const tops: number[] = [];
        for (const r of range.getClientRects()) {
          if (r.width <= 0 || r.height <= 0) continue;
          if (!tops.some((t) => Math.abs(t - r.top) < 3)) tops.push(r.top);
        }
        if (tops.length > 1) wrappedGroups.push(`${axis}.${grp.dataset.peakGroup}("${grp.textContent?.trim()}"):${tops.length}lines`);
      }
    }
    const gridW = grid?.getBoundingClientRect().width ?? 0;
    const losW = los?.getBoundingClientRect().width ?? 0;
    return {
      triggerCount: triggers.length,
      wrappedGroups,
      undersized,
      tightArrow,
      losMatchesGrid: gridW > 0 && Math.abs(gridW - losW) <= 1.5,
      gridW,
      losW,
    };
  });
  expect(report.wrappedGroups, `${label} 语义组不得组内断行`).toEqual([]);
  expect(report.undersized, `${label} 峰值按钮热区 >= 44x44`).toEqual([]);
  expect(report.tightArrow, `${label} 文字到箭头间隔 >= 4px`).toEqual([]);
  expect(report.losMatchesGrid, `${label} 视野应与网格等宽 (${report.losW} vs ${report.gridW})`).toBe(true);
}

/** 验证关闭弹窗后焦点准确回到触发按钮、滚位与 URL 不变、且触发按钮可见不被吸顶区遮挡。 */
async function expectFocusReturnedCleanly(page: Page, axis: string, expectedScrollY: number, expectedUrl: string) {
  await expect(page.locator('[data-t="building-peak-holders-modal"]')).toHaveCount(0);
  const trigger = page.locator(`#building-core button.bd-peak-trigger[data-peak-axis="${axis}"]`);
  await expect(trigger).toBeFocused();
  expect(page.url()).toBe(expectedUrl);
  const check = await page.evaluate((ax) => {
    const btn = document.querySelector<HTMLElement>(`#building-core button.bd-peak-trigger[data-peak-axis="${ax}"]`);
    if (!btn) return { ok: false, scrollY: window.scrollY, hit: '' };
    const r = btn.getBoundingClientRect();
    const cx = Math.min(window.innerWidth - 2, Math.max(2, r.left + r.width / 2));
    const cy = Math.min(window.innerHeight - 2, Math.max(2, r.top + r.height / 2));
    const hitEl = document.elementFromPoint(cx, cy);
    return { ok: Boolean(hitEl && btn.contains(hitEl)), scrollY: window.scrollY, hit: hitEl?.className ?? '' };
  }, axis);
  expect(Math.abs(check.scrollY - expectedScrollY), `关闭 ${axis} 后滚动位置不变`).toBeLessThanOrEqual(2);
  expect(check.ok, `回焦按钮 ${axis} 不得被遮挡 (hit=${check.hit})`).toBe(true);
}

test('buildings catalog: 38 cards, type/DLC/pinyin filters, preview & session persistence', async ({ page }) => {
  await openRoute(page, '/buildings', '#bgrid .b-card', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#buildings h1')).toHaveText('建筑');
  await expect(page.locator('#bcnt')).toHaveText('共 38 座建筑');

  await page.getByRole('group', { name: '类别' }).getByRole('button', { name: '军事', exact: true }).click();
  await expect(page.locator('#bcnt')).toHaveText('9 / 38 座建筑');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#bcnt')).toHaveText('共 38 座建筑');

  for (const query of ['兵营', 'bingying', 'by']) {
    await page.locator('#bq').fill(query);
    await expect(page.locator('#bgrid .b-card')).toHaveCount(1);
    await expect(page.locator('#bgrid .b-card')).toHaveAttribute('data-building-id', '12');
  }
  await page.locator('#bgrid .b-card .b-preview-btn').click();
  await expect(page.locator('#building-preview')).toBeVisible();
  await page.locator('#bgrid .b-card .b-name-link').click();
  await expect(page).toHaveURL(/#\/building\/12$/);
  await page.locator('nav.crumbs a', { hasText: '建筑' }).click();
  await expect(page.locator('#bq')).toHaveValue('by');
});

test('building detail overview, civ scope toggle, unique/Mule Cart & tool entries', async ({ page }) => {
  await openRoute(page, '/building/82', '#building h1', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('4800');
  await expect(page.getByTestId('building-siege-entry')).toBeVisible();
  await expect(page.getByTestId('building-construction-guide')).toBeVisible();
  await expect(page.getByTestId('building-healing-guide')).toBeVisible();

  // Civ filter scopes producible rows & supports toggling back to full catalog
  await openRoute(page, '/building/82?civ=Franks', '#building-prod [data-t="catalog-row"]');
  const prod = page.locator('#building-prod');
  await expect(prod).toHaveAttribute('data-scope', 'civ');
  await expect(prod.locator('[data-t="catalog-row"]')).toHaveCount(3);
  await prod.locator('[data-t="catalog-scope-toggle"]').click();
  await expect(prod).toHaveAttribute('data-scope', 'all');
  await pickCiv(page, '#building-civ', 'Britons');
  await expect(prod).toHaveAttribute('data-scope', 'civ');
  await expect(prod).toContainText('长弓兵');
  await expect(page.getByTestId('building-healing-entry')).toHaveAttribute('href', /^#\/garrison-healing\?hv=1&b=82&civ=Britons&age=3/);

  // Unavailable civ notice on Krepost (1251) & Mule Cart (1808)
  await openRoute(page, '/building/1251?civ=Franks', '#building h1');
  await expect(page.locator('[data-t="civ-scope"]')).toContainText('法兰克没有这座建筑');

  await openRoute(page, '/building/1808', '#building h1');
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('300');
  await pickCiv(page, '#building-civ', 'Armenians');
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
});

test('building civ rank, garrison firepower cap, workspace entry & responsive WCAG AA', async ({ page }) => {
  // Civ rank: Keep (Chinese Great Wall HP), Castle (Slavs stone), TC (Sicilians build time)
  await openRoute(page, '/building/235', '#building-civ-rank tbody tr[data-civ]', { viewport: { width: 1280, height: 900 } });
  const section = page.locator('#building-civ-rank');
  await expect(section.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Chinese');
  await section.locator('#bcr-search').fill('日本');
  await expect(section.locator('tbody tr[data-civ]')).toHaveCount(1);

  await openRoute(page, '/building/82', '#building-civ-rank .ucr-champs');
  await section.locator('.ucr-champs').getByRole('button', { name: /石料最省/ }).click();
  await expect(section.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Slavs');

  await openRoute(page, '/building/109', '#building-civ-rank .ucr-champs');
  await section.locator('.ucr-champs').getByRole('button', { name: /工期最短/ }).click();
  await expect(section.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Sicilians');

  // Garrison firepower preview: TC 0 -> 1 -> 15 capped at 10 arrows
  await openRoute(page, '/building/109?tab=garrison&civ=Franks&age=4', '[data-testid="garrison-preview"]');
  const total = page.getByTestId('garrison-total');
  await expect(total).toHaveText('0');
  await page.getByRole('spinbutton', { name: '驻军人数' }).fill('1');
  await expect(total).toHaveText('1');
  await page.getByRole('spinbutton', { name: '驻军人数' }).fill('15');
  await expect(total).toHaveText('10');

  // Responsive & WCAG AA check on Castle detail
  await openRoute(page, '/building/82?civ=Franks', '#building h1');
  await expectResponsiveClean(page, { scope: '#building', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'building-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#building', tags: AXE_TAGS, label: 'building-detail axe' });
  await expectNoHorizontalOverflow(page);
});

test('building peak portrait: 3 widths x 2 themes semantic groups, click/arrow hit, contrast & text zoom', async ({ page }) => {
  await openRoute(page, '/building/82', '[data-t="portrait-coverage-summary"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="portrait-coverage-summary"]')).toHaveText('各适用项样本 56/56');
  await expect(page.locator('[data-t="peak-cell-cov"]')).toHaveCount(0);
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('4800');
  await expect(page.locator('[data-t="building-extra-stats"] [data-stat="pop"] .bd-extra-val')).toHaveText('20');
  await expect(page.locator('[data-t="building-extra-stats"] [data-stat="rof"] .bd-extra-val')).toHaveText('2 秒');
  await expect(page.locator('[data-t="building-extra-stats"] [data-stat="minr"] .bd-extra-val')).toHaveText('1');

  await openRoute(page, '/building/82?civ=Franks&age=4&profile=full', '[data-t="portrait-coverage-summary"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('7027.68');
  await expect(page.locator('[data-stat="hp"] [data-t="stat-delta"]')).toHaveText('+2227.68');
  await expect(page.locator('[data-peak-axis="hp"] [data-peak-group="metric"]')).toHaveText('峰值 8130.71');
  await expect(page.locator('[data-peak-axis="hp"] [data-peak-group="source"]')).toHaveText('拜占庭');
  await expect(page.locator('[data-stat="ma"] [data-t="stat-value"]')).toHaveText('10');
  await expect(page.locator('[data-peak-axis="ma"] [data-peak-group="source"]')).toHaveText('30 家并列');
  await expect(page.locator('[data-stat="pa"] [data-t="stat-value"]')).toHaveText('13');
  await expect(page.locator('[data-peak-axis="pa"] [data-peak-group="source"]')).toHaveText('30 家并列');
  await expect(page.locator('[data-stat="gar"] [data-t="stat-value"]')).toHaveText('20');
  await expect(page.locator('[data-peak-axis="gar"] [data-peak-group="source"]')).toHaveText('全部并列');
  await expect(page.locator('[data-t="building-extra-stats"] [data-stat="minr"] .bd-extra-val')).toHaveText('0');

  // Verify accessible name & description on each axis
  const hpBtn = page.locator('button.bd-peak-trigger[data-peak-axis="hp"]');
  await expect(hpBtn).toHaveAttribute('aria-label', '生命值 峰值 8130.71 拜占庭 查看名单');
  const hpDescId = await hpBtn.getAttribute('aria-describedby');
  expect(hpDescId).toBeTruthy();
  await expect(page.locator(`[id="${hpDescId}"]`)).toHaveText('有效样本 56 / 帝王可建 56');

  // Three widths x two themes: semantic groups, geometry, overflow & axe contrast
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const [width, height] of [[1280, 900], [390, 844], [360, 844]] as const) {
      await page.setViewportSize({ width, height });
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `castle-full ${theme}@${width}`);
      await expectPeakPortraitGeometry(page, `castle-full ${theme}@${width}`);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectAxeClean(page, { include: '#building-core', tags: AXE_TAGS, label: `castle-core ${theme} axe` });
  }
  await applyTheme(page, 'light');

  // Click empty whitespace inside row & click chevron arrow directly
  const losBtn = page.locator('button.bd-peak-trigger[data-peak-axis="los"]');
  await losBtn.scrollIntoViewIfNeeded();
  const losBox = (await losBtn.boundingBox())!;
  await losBtn.click({ position: { x: Math.round(losBox.width * 0.65), y: Math.round(losBox.height / 2) } });
  await expect(page.locator('[data-t="building-peak-holders-modal"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-t="building-peak-holders-modal"]')).toHaveCount(0);

  await page.locator('button.bd-peak-trigger[data-peak-axis="hp"] .bd-peak-arrow').click();
  await expect(page.locator('[data-t="building-peak-holders-modal"]')).toBeVisible();
  await page.keyboard.press('Escape');

  // Text enlargement (200% root font-size) triggers column collapse cleanly with zero overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
  await nextFrames(page, 2);
  const zoomedCols = await page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>('[data-t="building-peak-grid"]');
    const hp = grid?.querySelector<HTMLElement>('[data-stat="hp"]');
    const ma = grid?.querySelector<HTMLElement>('[data-stat="ma"]');
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      singleCol: Boolean(hp && ma && Math.abs(hp.getBoundingClientRect().left - ma.getBoundingClientRect().left) < 2 && ma.getBoundingClientRect().top >= hp.getBoundingClientRect().bottom - 1),
    };
  });
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  expect(zoomedCols).toEqual({ overflow: false, singleCol: true });
});

test('building peak holders modal: 1/30/56 lists, bidirectional Tab, 3 close paths, mobile touch, history & async recovery', async ({ browser, page }) => {
  await openRoute(page, '/building/82?civ=Franks&age=4&profile=full', '[data-t="portrait-coverage-summary"]', { viewport: { width: 1280, height: 900 } });
  const initialUrl = page.url();

  // 1. HP (1 civ): Enter open, bidirectional Tab trap, Esc close & focus return
  const hpBtn = page.locator('button.bd-peak-trigger[data-peak-axis="hp"]');
  await hpBtn.scrollIntoViewIfNeeded();
  const hpScrollY = await page.evaluate(() => window.scrollY);
  await hpBtn.focus();
  await page.keyboard.press('Enter');
  const modal = page.locator('[data-t="building-peak-holders-modal"]');
  await expect(modal).toBeVisible();
  await expect(modal.locator('h2')).toHaveText('生命值 · 帝王峰值 8130.71');
  await expect(modal.locator('.bd-modal-sub')).toContainText('有效 56/56 · 唯一峰值');
  await expect(modal.locator('[data-holder-civ]')).toHaveCount(1);
  await expect(modal.locator('[data-holder-civ="Byzantines"]')).toBeVisible();
  const closeBtn = modal.getByRole('button', { name: '关闭名单' });
  const verifyBtn = modal.locator('[data-t="modal-verify-peak"]');
  await expect(closeBtn).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(verifyBtn).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(closeBtn).toBeFocused();
  await page.keyboard.press('Escape');
  await expectFocusReturnedCleanly(page, 'hp', hpScrollY, initialUrl);

  // 2. Melee armour (30 civs): Space open, Close button close & focus return
  const maBtn = page.locator('button.bd-peak-trigger[data-peak-axis="ma"]');
  await maBtn.focus();
  const maScrollY = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('Space');
  await expect(modal).toBeVisible();
  await expect(modal.locator('h2')).toHaveText('近战护甲 · 帝王峰值 10');
  await expect(modal.locator('.bd-modal-sub')).toContainText('有效 56/56 · 30 家并列');
  const maCivs = await modal.locator('[data-holder-civ]').evaluateAll((els) => els.map((e) => e.getAttribute('data-holder-civ')));
  expect(new Set(maCivs).size).toBe(30);
  await expect(modal.locator('[data-holder-civ="Franks"] .bd-modal-current-badge')).toHaveText('当前文明');
  await closeBtn.click();
  await expectFocusReturnedCleanly(page, 'ma', maScrollY, initialUrl);

  // 3. Garrison (56 civs): mouse open, backdrop click close & focus return (must not lose focus!)
  const garBtn = page.locator('button.bd-peak-trigger[data-peak-axis="gar"]');
  await garBtn.scrollIntoViewIfNeeded();
  const garScrollY = await page.evaluate(() => window.scrollY);
  await garBtn.click();
  await expect(modal).toBeVisible();
  await expect(modal.locator('h2')).toHaveText('驻扎容量 · 帝王峰值 20');
  await expect(modal.locator('.bd-modal-sub')).toContainText('有效 56/56 · 全部并列');
  const garCivs = await modal.locator('[data-holder-civ]').evaluateAll((els) => els.map((e) => e.getAttribute('data-holder-civ')));
  expect(new Set(garCivs).size).toBe(56);
  await page.mouse.click(12, 12);
  await expectFocusReturnedCleanly(page, 'gar', garScrollY, initialUrl);

  // 4. Pick Byzantines from HP modal preserves full profile & does not leave stale modal; history back/forward clears modal
  await hpBtn.click();
  await modal.locator('[data-holder-civ="Byzantines"] .bd-modal-pick').click();
  await expect(modal).toHaveCount(0);
  await expect(page).toHaveURL(/civ=Byzantines.*profile=full|profile=full.*civ=Byzantines/);
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('8130.71');

  // Open modal then trigger browser Back / Forward -> stale modal must close
  await page.locator('button.bd-peak-trigger[data-peak-axis="hp"]').click();
  await expect(modal).toBeVisible();
  await page.goBack();
  await expect(modal).toHaveCount(0);
  await expect(page).toHaveURL(/civ=Franks/);
  await page.locator('button.bd-peak-trigger[data-peak-axis="ma"]').click();
  await expect(modal).toBeVisible();
  await page.goForward();
  await expect(modal).toHaveCount(0);
  await expect(page).toHaveURL(/civ=Byzantines/);

  // 5. Verify peak from modal navigates to civ rank verify banner and closes modal
  await page.locator('button.bd-peak-trigger[data-peak-axis="hp"]').click();
  await verifyBtn.click();
  await expect(modal).toHaveCount(0);
  await expect(page.locator('#building-civ-rank .bd-verify-banner')).toBeVisible();

  // 6. Switch profile base/full & switch building -> no stale modal, fresh data on reopen
  await page.locator('[data-t="profile-base"]').click();
  await expect(page.locator('[data-t="civ-scope"]')).toContainText('无自选科技');
  await openRoute(page, '/building/79', '[data-t="portrait-coverage-summary"]');
  await expect(modal).toHaveCount(0);
  await page.locator('button.bd-peak-trigger[data-peak-axis="hp"]').click();
  await expect(modal.locator('h2')).toHaveText('生命值 · 帝王峰值 1604.46');
  await expect(modal.locator('.bd-modal-sub')).toContainText('有效 55/55 · 唯一峰值');
  await page.keyboard.press('Escape');

  // 7. Mobile touch (390x844 hasTouch) tap open + backdrop tap close returns focus cleanly
  await withIsolatedPage(
    browser,
    async (mobilePage) => {
      await openRoute(mobilePage, '/building/82?civ=Franks&age=4&profile=full', '[data-t="portrait-coverage-summary"]', { viewport: { width: 390, height: 844 } });
      const mGar = mobilePage.locator('button.bd-peak-trigger[data-peak-axis="gar"]');
      await mGar.scrollIntoViewIfNeeded();
      const scrollBefore = await mobilePage.evaluate(() => window.scrollY);
      const urlBefore = mobilePage.url();
      await mGar.tap();
      await expect(mobilePage.locator('[data-t="building-peak-holders-modal"]')).toBeVisible();
      await mobilePage.touchscreen.tap(20, 20);
      await expectFocusReturnedCleanly(mobilePage, 'gar', scrollBefore, urlBefore);
    },
    { width: 390, height: 844 },
    { isMobile: true, hasTouch: true },
  );

  // 8. Async trees load gate: loading does not flash coverage/modal; releasing restores real peaks
  await withIsolatedPage(browser, async (asyncPage) => {
    let releaseTrees!: () => void;
    const treesGate = new Promise<void>((resolve) => { releaseTrees = resolve; });
    let intercepted = false;
    await asyncPage.route(/assets\/trees-.*\.js/, async (route) => {
      intercepted = true;
      await treesGate;
      await route.continue();
    });
    await openRoute(asyncPage, '/building/82', '#building-core');
    if (intercepted) {
      await expect(asyncPage.locator('[data-t="portrait-coverage-summary"]')).toHaveCount(0);
      await expect(asyncPage.locator('[data-t="peak-cell-cov"]')).toHaveCount(0);
      await expect(asyncPage.locator('#building-core button.bd-peak-trigger')).toHaveCount(0);
    }
    releaseTrees();
    await expect(asyncPage.locator('[data-t="portrait-coverage-summary"]')).toHaveText('各适用项样本 56/56');
    await expect(asyncPage.locator('#building-core button.bd-peak-trigger')).toHaveCount(7);
  });
});

test('building peak portrait adjacent buildings: denominators, unbuildable, small sample, single-civ & N/A tails', async ({ page }) => {
  // Town Center 109 at 390px: attack 11 Georgians without mid-word wrap
  await openRoute(page, '/building/109', '[data-t="portrait-coverage-summary"]', { viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-peak-axis="atk"] [data-peak-group="metric"]')).toHaveText('峰值 11');
  await expect(page.locator('[data-peak-axis="atk"] [data-peak-group="source"]')).toHaveText('格鲁吉亚');
  await expectPeakPortraitGeometry(page, 'tc@390');

  // Watch Tower 79 at 1280px: HP 1604.46 Chinese, portrait 55/55 vs hero 55/56
  await openRoute(page, '/building/79', '[data-t="portrait-coverage-summary"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-peak-axis="hp"] [data-peak-group="metric"]')).toHaveText('峰值 1604.46');
  await expect(page.locator('[data-peak-axis="hp"] [data-peak-group="source"]')).toHaveText('中国');
  await expect(page.locator('[data-t="portrait-coverage-summary"]')).toHaveText('各适用项样本 55/55');
  await expect(page.locator('.bd-hero-stats')).toContainText('55/56');
  await expectPeakPortraitGeometry(page, 'watch-tower@1280');

  // Franks Bombard Tower 236: unbuildable notice + base 2220 + 18/18 modal
  await openRoute(page, '/building/236?civ=Franks', '[data-t="portrait-coverage-summary"]', { viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-t="civ-scope"]')).toContainText('法兰克没有这座建筑');
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('2220');
  await expect(page.locator('[data-t="portrait-coverage-summary"]')).toHaveText('各适用项样本 18/18');
  await page.locator('button.bd-peak-trigger[data-peak-axis="hp"]').click();
  await expect(page.locator('[data-t="building-peak-holders-modal"] .bd-modal-sub')).toContainText('有效 18/18');
  await page.keyboard.press('Escape');

  // Fortified Church 1806: per-cell 2/2 (no consolidated summary), rng/gar/los all-tied
  await openRoute(page, '/building/1806', '[data-t="peak-cell-cov"]', { viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-t="portrait-coverage-summary"]')).toHaveCount(0);
  await expect(page.locator('[data-t="peak-cell-cov"]')).toHaveCount(7);
  await expect(page.locator('[data-stat="hp"] [data-t="peak-cell-cov"]')).toHaveText('2/2');
  for (const ax of ['rng', 'gar', 'los'] as const) {
    await expect(page.locator(`[data-peak-axis="${ax}"] [data-peak-group="source"]`)).toHaveText('全部并列');
  }
  await expectPeakPortraitGeometry(page, 'church@390');

  // Donjon 1665 (default & Sicilians full): single-civ, no radar/ranking/triggers
  for (const route of ['/building/1665', '/building/1665?civ=Sicilians&age=4&profile=full']) {
    await openRoute(page, route, '[data-t="single-civ-note"]', { viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="building-peak-radar"]')).toHaveCount(0);
    await expect(page.locator('[data-t="portrait-coverage-summary"]')).toHaveCount(0);
    await expect(page.locator('#building-core button.bd-peak-trigger')).toHaveCount(0);
  }

  // Barracks 12 (5 triggers, 56/56) & Mill 68 (5 triggers, 51/51, 29 tied armours, gar 0 vs 10 Gurjaras)
  await openRoute(page, '/building/12', '[data-t="portrait-coverage-summary"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="portrait-coverage-summary"]')).toHaveText('各适用项样本 56/56');
  await expect(page.locator('#building-core button.bd-peak-trigger')).toHaveCount(5);

  await openRoute(page, '/building/68', '[data-t="portrait-coverage-summary"]', { viewport: { width: 390, height: 844 } });
  await expect(page.locator('[data-t="portrait-coverage-summary"]')).toHaveText('各适用项样本 51/51');
  await expect(page.locator('#building-core button.bd-peak-trigger')).toHaveCount(5);
  await expect(page.locator('[data-peak-axis="ma"] [data-peak-group="source"]')).toHaveText('29 家并列');
  await expect(page.locator('[data-peak-axis="pa"] [data-peak-group="source"]')).toHaveText('29 家并列');
  await expect(page.locator('[data-stat="gar"] [data-t="stat-value"]')).toHaveText('0');
  await expect(page.locator('[data-peak-axis="gar"] [data-peak-group="metric"]')).toHaveText('峰值 10');
  await expect(page.locator('[data-peak-axis="gar"] [data-peak-group="source"]')).toHaveText('瞿折罗');

  // Stone Wall 117 & Fish Trap 199: 4 triggers, atk/rng/gar N/A with no buttons, no extra stats row
  for (const [id, cov] of [[117, '54/54'], [199, '56/56']] as const) {
    await openRoute(page, `/building/${id}`, '[data-t="portrait-coverage-summary"]', { viewport: { width: 360, height: 844 } });
    await expect(page.locator('[data-t="portrait-coverage-summary"]')).toHaveText(`各适用项样本 ${cov}`);
    await expect(page.locator('#building-core button.bd-peak-trigger')).toHaveCount(4);
    for (const ax of ['atk', 'rng', 'gar'] as const) {
      await expect(page.locator(`[data-stat="${ax}"] [data-t="stat-value"]`)).toHaveText('不适用');
      await expect(page.locator(`[data-stat="${ax}"] button`)).toHaveCount(0);
    }
    await expect(page.locator('[data-t="building-extra-stats"]')).toHaveCount(0);
    await expectPeakPortraitGeometry(page, `building-${id}@360`);
  }
});

test('building detail tab=sim: dynamic preset state, cross-age, zero-tech farm & unlock pool projection', async ({ page }) => {
  // Franks Stable: 4-step (Imperial -> Castle -> Feudal -> Clear)
  await openRoute(page, '/building/101?tab=sim&civ=Franks', '#sim .simp-presets', { viewport: { width: 360, height: 800 } });
  const group = page.locator('#sim .simp-presets');
  const status = group.locator('[data-t="simp-preset-status"]');
  const feudalBtn = group.getByRole('button', { name: '封建预设', exact: true });
  const castleBtn = group.getByRole('button', { name: '城堡预设', exact: true });
  const impBtn = group.getByRole('button', { name: '帝王满科技', exact: true });
  const clearBtn = group.getByRole('button', { name: '清空', exact: true });

  await expect(clearBtn).not.toHaveAttribute('aria-pressed');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('未选科技');

  await impBtn.click();
  await expect(impBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toContainText('帝王满科技');
  await castleBtn.click();
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await feudalBtn.click();
  await expect(feudalBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'false');
  await clearBtn.click();
  await expect(feudalBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('未选科技');

  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [360, 390, 1280] as const) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      await expectNoHorizontalOverflow(page, `building-sim@${width}-${theme}`);
      await expectAxeClean(page, { include: '#sim .simp-presets', tags: AXE_TAGS, label: `building-sim presets axe ${width}-${theme}` });
    }
  }

  // Turks Bombard Tower 236: pool-outside unlock tech 64 must not break full/empty preset matching
  await openRoute(page, '/building/236?tab=sim&civ=Turks', '#sim .simp-presets', { viewport: { width: 1280, height: 900 } });
  const confirmUnlock = page.locator('[data-t="confirm-shape-unlock"]');
  await expect(confirmUnlock).toBeVisible();
  await confirmUnlock.click();
  await expect(page).toHaveURL(/techs=[^&]*64/);
  await impBtn.click();
  await expect(impBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toContainText('帝王满科技');
  await page.reload();
  await expect(impBtn).toHaveAttribute('aria-pressed', 'true');
  await clearBtn.click();
  await expect(page).toHaveURL(/techs=64(?:&|$)/);
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('未选科技');

  // Byzantines Barracks 12: same tech set across Castle and Imperial
  await openRoute(page, '/building/12?tab=sim&civ=Byzantines&age=3&profile=custom&techs=8,54,280', '#sim .simp-presets');
  await expect(castleBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');

  // Chinese Farm 50: zero-tech guard
  await openRoute(page, '/building/50?tab=sim&civ=Chinese', '#sim .simp-presets');
  await expect(impBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(status).toContainText('无可选科技');
});

test('G9 garrison preview checkbox renders 20px native box and 2px focus outline', async ({ page }) => {
  await openRoute(page, '/building/109?tab=garrison&civ=Franks', '.garrison-tech-grid label', {
    viewport: { width: 1280, height: 900 },
  });
  const lbl = page.locator('.garrison-tech-grid label', { hasText: '箭羽' }).first();
  const inp = lbl.locator('input[type="checkbox"]');
  await inp.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const info = await lbl.evaluate((el) => {
    const i = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const lr = el.getBoundingClientRect(), ir = i.getBoundingClientRect();
    return { lw: lr.width, lh: lr.height, iw: ir.width, ih: ir.height, ow: getComputedStyle(i).outlineWidth };
  });
  expect(info.lw).toBeGreaterThanOrEqual(44);
  expect(info.lh).toBeGreaterThanOrEqual(44);
  expect(info.iw).toBeCloseTo(20, 0);
  expect(info.ih).toBeCloseTo(20, 0);
  expect(info.ow).toBe('2px');
  const was = await inp.isChecked();
  await lbl.click();
  expect(await inp.isChecked()).toBe(!was);
  await lbl.click();
  expect(await inp.isChecked()).toBe(was);
});

test('building share card position, pill buttons, tablet single-column cost width & workspaces', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/building/82', '[data-t="building-share-card"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const card = page.locator('[data-t="building-share-card"]');
  await expect(card).toHaveCount(1);
  await expect(card.locator('#building-share-title')).toHaveText('分享城堡资料');
  await expect(page.locator('.ds-aside [data-t="building-share-card"]')).toHaveCount(0);
  await expect(page.locator('.ds-full > #building-history + [data-t="building-share-card"]')).toHaveCount(1);

  // Tablet breakpoint check: 720..959 single full-width cost card, 960/1280 restores 320px right column
  for (const [w, expectNarrow] of [[720, true], [721, true], [820, true], [900, true], [901, true], [959, true], [960, false], [1280, false]] as const) {
    await page.setViewportSize({ width: w, height: 900 });
    const costW = await page.locator('.ds-aside .ds-card').first().evaluate((el) => el.getBoundingClientRect().width);
    if (expectNarrow) expect(costW, `width=${w} cost card should fill column without empty half`).toBeGreaterThan(w - 140);
    else expect(costW, `width=${w} cost card should be ~320px sidebar`).toBeLessThanOrEqual(324);
  }

  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openRoute(page, '/building/82', '[data-t="building-share-card"]', { viewport: vp, theme });
      const info = await page.evaluate(() => {
        const hist = document.getElementById('building-history')!.getBoundingClientRect();
        const share = document.querySelector<HTMLElement>('[data-t="building-share-card"]')!.getBoundingClientRect();
        const btns = [...document.querySelectorAll<HTMLElement>('[data-t="building-share-card"] .share-actions > button')].map((b) => {
          const r = b.getBoundingClientRect();
          const cs = getComputedStyle(b);
          return { w: r.width, h: r.height, br: cs.borderRadius, desc: b.getAttribute('aria-describedby') };
        });
        return { leftDiff: Math.abs(share.left - hist.left), rightDiff: Math.abs(share.right - hist.right), btns };
      });
      expect(info.leftDiff).toBeLessThanOrEqual(1);
      expect(info.rightDiff).toBeLessThanOrEqual(1);
      expect(info.btns).toHaveLength(2);
      for (const b of info.btns) {
        expect(b.h).toBeGreaterThanOrEqual(44);
        expect(b.br).toBe('999px');
        expect(b.desc).toBe('building-share-desc');
      }
      await expectNoHorizontalOverflow(page, `building ${vp.width} ${theme}`);
    }
  }

  // Sim & garrison workspaces keep share card visible at bottom
  for (const tab of ['sim', 'garrison'] as const) {
    await openRoute(page, `/building/82?tab=${tab}&civ=Franks`, '[data-t="building-share-card"]', { viewport: { width: 390, height: 844 } });
    await expect(page.locator('.ds-full [data-t="building-share-card"]')).toHaveCount(1);
  }
});
