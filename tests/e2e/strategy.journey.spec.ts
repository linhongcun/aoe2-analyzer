/** 战略模块（issue 2665）全链路 E2E：首页 5 卡三列防挤压、窄桌面顶栏、地图导流与 POP 回焦、纯单方双专题与双主题 Axe。 */
import AxeBuilder from '@axe-core/playwright';
import { pickEntityOption } from './helpers/entityPicker';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('home 5-card 3-column grid keeps zero inner overflow at 1100/1280/1440 and topbar fits 901-1020', async ({ page }) => {
  for (const width of [1100, 1280, 1440] as const) {
    await openRoute(page, '/', '#home [data-preview="strategy"]', { viewport: { width, height: 900 }, waitFonts: true });
    await nextFrames(page, 2);
    await expectNoHorizontalOverflow(page, `home@${width}`);

    const metrics = await page.locator('#home .home-quick-card').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const copy = el.querySelector('.home-task-copy')!;
        return {
          key: el.getAttribute('data-k'),
          copyWidth: Math.round(copy.clientWidth),
          bottom: Math.round(r.bottom * 100) / 100,
          overflow: Math.max(0, el.scrollWidth - el.clientWidth),
        };
      }),
    );
    expect(metrics.map((m) => m.key), `home@${width}`).toEqual(['formations', 'strategy', 'production']);
    for (const m of metrics) {
      expect(m.copyWidth, `${m.key}@${width} copyWidth`).toBeGreaterThanOrEqual(230);
      expect(m.bottom, `${m.key}@${width} bottom`).toBeLessThanOrEqual(900);
      expect(m.overflow, `${m.key}@${width} inner overflow`).toBe(0);
    }
  }

  for (const width of [901, 1020] as const) {
    await openRoute(page, '/', 'header.topbar.editorial-topbar', { viewport: { width, height: 800 }, waitFonts: true });
    await nextFrames(page, 2);
    await expectNoHorizontalOverflow(page, `topbar@${width}`);
    const verHidden = await page.locator('header.topbar.editorial-topbar .topbar-ver').evaluate((el) => getComputedStyle(el).display === 'none');
    expect(verHidden, `topbar-ver hidden at ${width}`).toBe(true);
    const wrapped = await page.locator('header.topbar.editorial-topbar .ngroup > .nitem, header.topbar.editorial-topbar .wiki-menu > .nitem, header.topbar.editorial-topbar .tools > .nitem').evaluateAll((els) =>
      els.filter((el) => el.getBoundingClientRect().height > 48).length,
    );
    expect(wrapped, `topbar no wrapped items at ${width}`).toBe(0);
  }
});

test('map strategy card navigates from arena and restores focus/scroll on browser Back', async ({ page }) => {
  await openRoute(page, '/maps?map=arena', '[data-testid="map-strategy-card"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const link = page.locator('[data-testid="map-strategy-link"]');
  await expect(link).toHaveAttribute('href', '#/strategy?map=arena&topic=relics');
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await expect(page.locator('#strategy-page')).toBeVisible();
  await expect(page.locator('#strategy-results')).toBeVisible();

  await page.goBack();
  await expect(page.locator('[data-testid="map-strategy-link"]')).toBeVisible();
  await nextFrames(page, 4);
  const focusedId = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
  expect(focusedId).toBe('map-strategy-link');
});

test('strategy workbench switches single-civ topics, sizes, handles bad query recovery, and passes Axe in light/dark', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-civ-self')).toBeVisible();
  await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
    await nextFrames(page, 2);
    await expectNoHorizontalOverflow(page, `strategy-relics-${theme}@1280`);
    const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
    expect(axe.violations, `relics ${theme} axe`).toEqual([]);
  }

  // Switch to 4 件 radio and verify 3,443.03 gold (unified t=0) & 1v1 solo control delta
  await page.getByRole('radiogroup', { name: '抢几件圣物' }).getByRole('radio', { name: '4' }).click();
  await expect(page.locator('#strategy-results')).toContainText('3,443.03');
  await expect(page.locator('#strategy-results')).toContainText('墙外余池');

  // Switch to castle-drop topic and verify forward drop ledger & breach cards + gate 64
  await pickEntityOption(page, '#st-topic', 'castle-drop');
  await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
  await expect(page.locator('#strategy-results')).toContainText('128.18 秒');
  await expect(page.locator('#strategy-results')).toContainText('65.0 秒');
  await expect(page.locator('#strategy-results')).toContainText('实闭门 · 护甲 6/6 · 105.0 秒');

  // Verify 4v4 hides 1v1 note in relics and drops workshop travel total in castle-drop
  await pickEntityOption(page, '#st-size', '4v4');
  await expect(page.locator('#strategy-results')).toContainText('缺实测距离，暂不合计');
  await pickEntityOption(page, '#st-topic', 'relics');
  await expect(page.locator('.st-relic-solo-note')).toHaveCount(0);

  // Bad query shows single alert banner
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&task=food&wk=11', '#strategy-page', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expectNoHorizontalOverflow(page, 'strategy-mobile@390');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('已保留有效条件，暂停复制方案和工具链接。');
  const axeMob = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
  expect(axeMob.violations, 'castle-drop mobile axe').toEqual([]);
});

test('top dropdown strip geometry, above-the-fold 4th card, keyboard loop, drawer z-index, thumb fallback, linkage & Axe', async ({ page, context }) => {
  // 1) Desktop single-row 3-column geometry (<= 96px) & zero row jump across all 4 maps
  for (const width of [1280, 1440, 721] as const) {
    await openRoute(page, '/strategy?map=arena&topic=relics', '#st-map', { viewport: { width, height: 900 }, waitFonts: true });
    await nextFrames(page, 2);
    const snap = async () => page.evaluate(() => {
      const strip = document.querySelector('.st-card.st-top-strip')!;
      const sr = strip.getBoundingClientRect();
      const ids = ['st-map', 'st-topic', 'st-size'] as const;
      const btns = ids.map((id) => {
        const el = document.getElementById(id)!;
        const r = el.getBoundingClientRect();
        return { id, top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) };
      });
      const labels = ids.map((id) => document.querySelector(`label[for="${id}"]`)?.textContent?.trim() ?? '');
      const selects = strip.querySelectorAll('select').length;
      const heroBottom = document.querySelector('.st-answer-hero')?.getBoundingClientRect().bottom ?? Infinity;
      return { height: Math.round(sr.height), btns, labels, selects, heroBottom };
    });
    const base = await snap();
    expect(base.selects, `no native select@${width}`).toBe(0);
    expect(base.labels, `labels@${width}`).toEqual(['地图', '专题', '对局规模']);
    expect(base.height, `desktop strip height@${width}`).toBeLessThanOrEqual(96);
    expect(new Set(base.btns.map((b) => b.top)).size, `single row@${width}`).toBe(1);
    for (const b of base.btns) expect(b.height, `${b.id} height@${width}`).toBeGreaterThanOrEqual(44);
    expect(base.heroBottom, `answer hero visible@${width}`).toBeLessThanOrEqual(900);

    for (const mapId of ['arabia', 'black-forest', 'nomad', 'arena'] as const) {
      await pickEntityOption(page, '#st-map', mapId);
      const cur = await snap();
      expect(cur.height, `stable height ${mapId}@${width}`).toBe(base.height);
      expect(cur.btns.map((b) => b.left), `stable left ${mapId}@${width}`).toEqual(base.btns.map((b) => b.left));
    }
  }

  // 2) Mobile 2-row geometry (<= 160px), 54px summary bar + answer hero above fixed dock, physical strip after comparison
  const mobileChecks = [
    { vp: { width: 390, height: 844 }, url: '/strategy', expectDistChart: true, expectCard4Text: 'P10–P90' },
    { vp: { width: 360, height: 800 }, url: '/strategy?map=arabia&topic=hill-control&age=3', expectDistChart: false, expectCard4Text: '基地最大开口' },
  ] as const;
  for (const mc of mobileChecks) {
    await openRoute(page, mc.url, '#st-map', { viewport: mc.vp, waitFonts: true });
    await expect(page.locator('#strategy-results')).toBeVisible();
    if (mc.expectDistChart) {
      await expect(page.locator('.st-relic-dist-row')).toHaveCount(3);
      await expect(page.locator('.st-relic-dist-chart')).toContainText(mc.expectCard4Text);
    } else {
      await expect(page.locator('.st-phys-cell').nth(3)).toContainText(mc.expectCard4Text);
    }
    await nextFrames(page, 2);
    await expectNoHorizontalOverflow(page, `mobile-fold@${mc.vp.width}`);
    const geom = await page.evaluate(() => {
      const strip = document.querySelector('.st-card.st-top-strip')!.getBoundingClientRect();
      const mapR = document.getElementById('st-map')!.getBoundingClientRect();
      const sizeR = document.getElementById('st-size')!.getBoundingClientRect();
      const topicR = document.getElementById('st-topic')!.getBoundingClientRect();
      const summaryR = document.querySelector('.st-cond-summary-bar')!.getBoundingClientRect();
      const heroR = (document.querySelector('.st-answer-hero') ?? document.getElementById('strategy-results'))!.getBoundingClientRect();
      const cmpEl = document.querySelector('.st-cmp-section, #strategy-civ-matrix');
      const physEl = document.querySelector('.st-physical');
      const physAfterCmp = Boolean(cmpEl && physEl && (cmpEl.compareDocumentPosition(physEl) & Node.DOCUMENT_POSITION_FOLLOWING));
      const dock = document.querySelector('.tool-head-actions.tool-head-dock-fixed')!.getBoundingClientRect();
      return {
        stripH: Math.round(strip.height),
        summaryH: Math.round(summaryR.height),
        mapTop: Math.round(mapR.top),
        sizeTop: Math.round(sizeR.top),
        topicTop: Math.round(topicR.top),
        mapW: mapR.width,
        sizeW: sizeR.width,
        topicW: topicR.width,
        minBtnH: Math.min(mapR.height, sizeR.height, topicR.height),
        heroTop: heroR.top,
        dockTop: dock.top,
        physAfterCmp,
      };
    });
    expect(geom.stripH, `strip height@${mc.vp.width}`).toBeLessThanOrEqual(160);
    expect(geom.summaryH, `summary bar height@${mc.vp.width}`).toBeLessThanOrEqual(56);
    expect(Math.abs(geom.mapTop - geom.sizeTop), `row1 aligned@${mc.vp.width}`).toBeLessThanOrEqual(1);
    expect(geom.mapW, `map wider than size@${mc.vp.width}`).toBeGreaterThan(geom.sizeW);
    expect(geom.topicTop, `topic on row2@${mc.vp.width}`).toBeGreaterThan(geom.mapTop);
    expect(geom.topicW, `topic full width@${mc.vp.width}`).toBeGreaterThan(geom.mapW + geom.sizeW);
    expect(geom.minBtnH, `44px target@${mc.vp.width}`).toBeGreaterThanOrEqual(44);
    expect(geom.heroTop, `hero starts above dock@${mc.vp.width}`).toBeLessThan(geom.dockTop);
    expect(geom.physAfterCmp, `physical strip after comparison@${mc.vp.width}`).toBe(true);

    // Bottom sheet z-index > CalcDock (19), option rows >= 52px, full 11-char title & backdrop cancel
    await page.locator('#st-topic').click();
    const panel = page.locator('.cp-panel.eop-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute('data-placement', 'sheet');
    const sheetInfo = await page.evaluate(() => {
      const p = document.querySelector('.cp-panel.eop-panel')!;
      const dock = document.querySelector('.tool-head-actions.tool-head-dock-fixed')!;
      const opts = [...p.querySelectorAll('[role="option"]')];
      const dockR = dock.getBoundingClientRect();
      const topEl = document.elementFromPoint(dockR.left + dockR.width / 2, dockR.top + dockR.height / 2);
      const metas = opts.map((o) => o.querySelector('.eop-opt-meta')?.textContent?.trim() ?? null);
      return {
        panelZ: Number(getComputedStyle(p).zIndex),
        dockZ: Number(getComputedStyle(dock).zIndex),
        minOptH: Math.min(...opts.map((o) => o.getBoundingClientRect().height)),
        coversDock: Boolean(topEl && (p.contains(topEl) || topEl.classList.contains('eop-mask'))),
        metas,
      };
    });
    expect(sheetInfo.panelZ).toBeGreaterThan(sheetInfo.dockZ);
    expect(sheetInfo.panelZ).toBe(61);
    expect(sheetInfo.dockZ).toBe(19);
    expect(sheetInfo.minOptH, `mobile opt height@${mc.vp.width}`).toBeGreaterThanOrEqual(52);
    expect(sheetInfo.coversDock, `sheet covers dock@${mc.vp.width}`).toBe(true);
    if (mc.vp.width === 390) {
      expect(sheetInfo.metas[0]).toContain('抢几件圣物能滚出多少金，多久回本？');
      expect(sheetInfo.metas[3]).toContain('反直帝：塔爆与破墙奇袭');
      expect(sheetInfo.metas[3]).toContain('能否抢在对手直帝前落塔或破墙打断经济？');
    } else {
      expect(sheetInfo.metas[0]).toContain('高地控坡与洼地主金');
      expect(sheetInfo.metas[0]).toContain('占高地、平地或洼地对射');
      expect(sheetInfo.metas[1]).toContain('开放快攻与自身主金账');
      expect(sheetInfo.metas[2]).toContain('边路步弓体系与封建压制');
      expect(sheetInfo.metas[3]).toContain('中路斥候与骑兵支援');
    }
    await page.locator('.eop-mask').click({ position: { x: 10, y: 10 } });
    await expect(panel).toHaveCount(0);
    await expect(page.locator('#st-topic')).toBeFocused();

    // Switching to 2-topic Black Forest keeps exact same strip height
    await pickEntityOption(page, '#st-map', 'black-forest');
    const bfH = await page.locator('.st-card.st-top-strip').evaluate((el) => Math.round(el.getBoundingClientRect().height));
    expect(bfH, `BF height constant@${mc.vp.width}`).toBe(geom.stripH);
    await expect(page.locator('#st-size')).toHaveAttribute('data-value', '4v4');
    await expect(page).not.toHaveURL(/size=/);
  }

  // 3) Keyboard loop (360px DOM Tab order strictly matches visual order: st-map -> st-size -> st-topic)
  await openRoute(page, '/strategy?map=arena&topic=relics', '#st-map', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await page.locator('#st-map').focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('st-size');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('st-topic');
  await page.locator('#st-size').focus();
  await page.keyboard.press('ArrowDown');
  const sizePanel = page.locator('.cp-panel.eop-panel');
  await expect(sizePanel).toBeVisible();
  await expect(sizePanel.locator('[role="listbox"]')).toBeFocused();
  await expect(page.locator('#st-size')).toHaveAttribute('aria-expanded', 'true');
  const ctrlId = await page.locator('#st-size').getAttribute('aria-controls');
  expect(ctrlId).toBeTruthy();
  expect(await sizePanel.getAttribute('id')).toBe(ctrlId);
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  await expect(sizePanel).toHaveCount(0);
  await expect(page.locator('#st-size')).toBeFocused();
  await expect(page.locator('#st-size')).toHaveAttribute('data-value', '1v1');
  await page.keyboard.press('ArrowDown');
  await expect(sizePanel).toBeVisible();
  await expect(sizePanel.locator('[role="listbox"]')).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.cp-panel.eop-panel')))).toBe(true);
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.cp-panel.eop-panel')))).toBe(true);
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(sizePanel).toHaveCount(0);
  await expect(page.locator('#st-size')).toBeFocused();
  await expect(page.locator('#st-size')).toHaveAttribute('data-value', '2v2');

  // 4) Key cross-map / pocket-cavalry / #/maps / #/sandbox / copy / back / reset / invalid params flows
  await openRoute(page, '/strategy?map=arena&topic=anti-fast-imperial&age=3&size=3v3', '#strategy-results', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('#strategy-page .st-physical')).toContainText('边家至敌边墙');
  await expect(page.locator('#strategy-results')).toContainText('33.08 格');
  await pickEntityOption(page, '#st-map', 'arabia');
  await expect(page.locator('#st-topic')).toHaveAttribute('data-value', 'hill-control');
  await expect(page.locator('#st-size')).toHaveAttribute('data-value', '1v1');

  await openRoute(page, '/maps?map=arabia&size=4v4', '[data-testid="map-strategy-link"]', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await page.locator('[data-testid="map-strategy-link"]').click();
  await expect(page.locator('#st-topic')).toHaveAttribute('data-value', 'hill-control');
  await expect(page.locator('#st-size')).toHaveAttribute('data-value', '4v4');

  // pocket-cavalry explicit 1v1 vs omitted 4v4 & reopen + sandbox hint
  await openRoute(page, '/strategy?map=arabia&topic=pocket-cavalry&size=1v1&age=3', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await expect(page.locator('#strategy-page .st-physical')).toContainText('己方至敌方');
  await expect(page.locator('#strategy-results')).toContainText('己方到敌方');
  await expect(page.locator('#strategy-results')).toContainText('73.66');
  await pickEntityOption(page, '#st-size', '4v4');
  await expect(page).not.toHaveURL(/size=/);
  await expect(page.locator('#strategy-page .st-physical')).toContainText('中路至同侧己边');
  await expect(page.locator('#strategy-results')).toContainText('中路到同侧己边');
  await expect(page.locator('#strategy-results')).toContainText('59.51');
  const omittedUrl = page.url();
  const freshCtx = await context.browser()!.newContext({ viewport: { width: 360, height: 800 } });
  const freshPage = await freshCtx.newPage();
  await freshPage.goto(omittedUrl, { waitUntil: 'networkidle' });
  await expect(freshPage.locator('#st-size')).toHaveAttribute('data-value', '4v4');
  await expect(freshPage.locator('#strategy-results')).toContainText('59.51');
  await freshCtx.close();
  const sandboxHref = await page.locator('.st-tool-links a[href*="/sandbox"]').first().getAttribute('href');
  expect(sandboxHref).toBeTruthy();
  await page.locator('.st-tool-links a[href*="/sandbox"]').first().click();
  await expect(page.locator('#builds')).toContainText('4v4');
  await expect(page.locator('#builds')).toContainText('1v1');

  // Bad topic + size echo invalid, block copy/outbound, size change keeps bad topic, banner reset recovers & focuses #strategy-civ-self
  await openRoute(page, '/strategy?map=arena&topic=bad-topic&size=bad-size', '#st-map', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('#st-topic')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#st-size')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#st-topic')).toHaveAttribute('data-value', 'relics');
  await expect(page.locator('#st-size')).toHaveAttribute('data-value', '1v1');
  await expect(page.getByRole('button', { name: '复制', exact: true })).toBeDisabled();
  await expect(page.locator('.st-tool-links a[href]')).toHaveCount(0);
  await pickEntityOption(page, '#st-size', '2v2');
  expect(page.url()).toContain('topic=bad-topic');
  await page.locator('#st-banner-reset').click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await nextFrames(page, 4);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');

  // Breadcrumb "战略" appears once and 1280 -> 900 resize keeps focus inside #st-controls-panel
  await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-civ-self', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  expect(await page.locator('nav[aria-label="面包屑"]').getByText(/^战略$/).count()).toBe(1);
  await page.locator('#strategy-civ-self').focus();
  await page.setViewportSize({ width: 900, height: 900 });
  await nextFrames(page, 4);
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('#st-controls-panel')))).toBe(true);

  // 6) Multi-viewport double-theme Axe WCAG 2.1 A/AA (360/390/720/721/900/1280/1440, excluding pre-existing 901 global header issue)
  for (const vp of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 720, height: 900 },
    { width: 721, height: 900 },
    { width: 900, height: 900 },
    { width: 1280, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await openRoute(page, '/strategy?map=arena&topic=relics', '#st-map', { viewport: vp, waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `axe-${theme}@${vp.width}`);
      const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
      expect(axe.violations, `strategy axe ${theme}@${vp.width}`).toEqual([]);
    }
  }
});

test.describe('map thumbnail fallback', () => {
  test.use({ allowConsoleErrors: true });

  test('broken arena thumbnail falls back independently to map icon and retries after switching maps', async ({ page }) => {
    let blockArenaImg = true;
    await page.route(/\/img\/maps\/arena\.webp(\?|$)/, (route) => (blockArenaImg ? route.abort() : route.continue()));
    await openRoute(page, '/strategy?map=arena&topic=relics', '#st-map', { viewport: { width: 360, height: 800 }, waitFonts: true });
    await expect(page.locator('#st-map .st-top-map-fallback')).toBeVisible();
    await page.locator('#st-map').click();
    for (const okMap of ['arabia', 'black-forest', 'nomad']) {
      await expect.poll(async () =>
        page.locator(`.cp-panel.eop-panel [role="option"][data-option-value="${okMap}"] img`).evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0)),
      ).toBeGreaterThan(0);
    }
    const imgStates = await page.locator('.cp-panel.eop-panel [role="option"]').evaluateAll((els) =>
      els.map((el) => {
        const img = el.querySelector('img');
        return {
          val: el.getAttribute('data-option-value'),
          hasFallback: Boolean(el.querySelector('.st-top-map-fallback')),
          naturalWidth: img ? img.naturalWidth : 0,
        };
      }),
    );
    expect(imgStates.find((s) => s.val === 'arena')?.hasFallback).toBe(true);
    for (const okMap of ['arabia', 'black-forest', 'nomad']) {
      expect(imgStates.find((s) => s.val === okMap)?.hasFallback, okMap).toBe(false);
      expect(imgStates.find((s) => s.val === okMap)?.naturalWidth, okMap).toBeGreaterThan(0);
    }
    blockArenaImg = false;
    await page.locator('.cp-panel.eop-panel [role="option"][data-option-value="arabia"]').click();
    await expect(page.locator('#st-map')).toHaveAttribute('data-value', 'arabia');
    await page.locator('#st-map').click();
    await expect(page.locator('.cp-panel.eop-panel [role="option"][data-option-value="arena"] img')).toBeVisible();
    await expect.poll(async () =>
      page.locator('.cp-panel.eop-panel [role="option"][data-option-value="arena"] img').evaluate((img: HTMLImageElement) => img.naturalWidth),
    ).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
  });
});

async function waitForScrollStable(page: import('@playwright/test').Page) {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
    let prev = window.scrollY;
    let same = 0;
    for (let i = 0; i < 90 && same < 5; i += 1) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      const cur = window.scrollY;
      same = Math.abs(cur - prev) < 0.5 ? same + 1 : 0;
      prev = cur;
    }
  });
}

async function readResultsBounds(page: import('@playwright/test').Page, headingSel: string) {
  return page.evaluate((sel) => {
    const header = document.querySelector('header.topbar')?.getBoundingClientRect();
    const dockEl = document.querySelector('.tool-head-actions.tool-head-dock-fixed');
    const dockTop = dockEl ? dockEl.getBoundingClientRect().top : window.innerHeight;
    const results = document.getElementById('strategy-results')!;
    const heading = (document.querySelector(sel) ?? results.querySelector('h2, h3, .st-answer-hero'))?.getBoundingClientRect();
    return {
      activeId: document.activeElement?.id ?? '',
      panelHidden: Boolean((document.getElementById('st-controls-panel') as HTMLElement | null)?.hidden),
      scrollMarginTop: getComputedStyle(results).scrollMarginTop,
      scrollY: Math.round(window.scrollY),
      headerBottom: header?.bottom ?? 0,
      dockTop,
      headingTop: heading?.top ?? -1,
      headingBottom: heading?.bottom ?? 9999,
      resultsTop: results.getBoundingClientRect().top,
    };
  }, headingSel);
}

test('results jump collapses compact controls first, clears sticky header, and keeps pure collapse/Escape intact (issue 2737)', async ({ page }) => {
  test.setTimeout(90_000);
  // Desktop & compact widths (light/dark, normal & reduced motion)
  const deskCases = [
    { vp: { width: 1440, height: 900 }, margin: '76px', url: '/strategy?map=arena&topic=relics', heading: '.st-answer-hero h2', reduced: false, mode: 'collapsed' },
    { vp: { width: 960, height: 800 }, margin: '76px', url: '/strategy?map=arena&topic=relics', heading: '.st-answer-hero h2', reduced: false, mode: 'collapsed' },
    { vp: { width: 800, height: 844 }, margin: '72px', url: '/strategy?map=arena&topic=relics', heading: '.st-answer-hero h2', reduced: false, mode: 'collapsed' },
    { vp: { width: 800, height: 844 }, margin: '72px', url: '/strategy?map=arena&topic=relics', heading: '.st-answer-hero h2', reduced: false, mode: 'expanded-panel' },
    { vp: { width: 1440, height: 900 }, margin: '76px', url: '/strategy?map=arabia&topic=pocket-cavalry&size=1v1&age=2', heading: '#pk-travel-heading', reduced: true, mode: 'collapsed' },
    { vp: { width: 800, height: 844 }, margin: '72px', url: '/strategy?map=arabia&topic=pocket-cavalry&size=1v1&age=2', heading: '#pk-travel-heading', reduced: true, mode: 'expanded-dock' },
  ] as const;
  for (const dc of deskCases) {
    await page.emulateMedia({ reducedMotion: dc.reduced ? 'reduce' : 'no-preference' });
    await openRoute(page, dc.url, '#strategy-results', { viewport: dc.vp, waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => window.scrollTo(0, 0));
      await waitForScrollStable(page);
      if (dc.mode.startsWith('expanded')) {
        if (await page.locator('#st-controls-panel').isHidden()) {
          await page.locator('#st-cond-toggle').click();
          await expect(page.locator('#st-controls-panel')).toBeVisible();
          await expect(page.locator('#strategy-civ-self')).toBeFocused();
        }
        await expect(page.locator('#st-controls-panel')).toBeVisible();
      } else if (dc.vp.width <= 900 && await page.locator('#st-controls-panel').isVisible()) {
        await page.locator('#st-cond-toggle').click();
        await expect(page.locator('#st-controls-panel')).toBeHidden();
      }
      if (dc.mode === 'expanded-panel') {
        const panelBtn = page.getByRole('button', { name: '收起并看结果' });
        await panelBtn.focus();
        await page.keyboard.press('Enter');
      } else {
        const btn = page.locator('[data-dock-action="primary-nav"]');
        if (theme === 'dark') {
          await btn.focus();
          await page.keyboard.press('Space');
        } else {
          await btn.click();
        }
      }
      await waitForScrollStable(page);
      const b = await readResultsBounds(page, dc.heading);
      const tag = `${dc.vp.width} ${theme} ${dc.mode}`;
      expect(b.scrollMarginTop, tag).toBe(dc.margin);
      expect(b.activeId, tag).toBe('strategy-results');
      if (dc.vp.width <= 900) expect(b.panelHidden, tag).toBe(true);
      expect(b.headingTop, `${tag} headingTop>=headerBottom (${b.headingTop} vs ${b.headerBottom})`).toBeGreaterThanOrEqual(b.headerBottom);
    }
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // Mobile 390x844 & 360x800: pocket-cavalry, relics, plus black-forest & nomad cross-map smoke
  const mobCases = [
    { vp: { width: 390, height: 844 }, url: '/strategy?map=arabia&topic=pocket-cavalry&size=1v1&age=2', heading: '#pk-travel-heading', opener: 'dock', submit: 'dock', kb: false },
    { vp: { width: 360, height: 800 }, url: '/strategy?map=arabia&topic=pocket-cavalry&size=1v1&age=2', heading: '#pk-travel-heading', opener: 'summary', submit: 'panel', kb: true },
    { vp: { width: 390, height: 844 }, url: '/strategy?map=arena&topic=relics', heading: '.st-answer-hero h2', opener: 'summary', submit: 'dock', kb: false },
    { vp: { width: 360, height: 800 }, url: '/strategy?map=arena&topic=relics', heading: '.st-answer-hero h2', opener: 'dock', submit: 'dock', kb: true },
    { vp: { width: 390, height: 844 }, url: '/strategy?map=black-forest&topic=chokepoint', heading: '.st-answer-hero h2', opener: 'summary', submit: 'dock', kb: false },
    { vp: { width: 390, height: 844 }, url: '/strategy?map=nomad&topic=dock-boom', heading: '.st-answer-hero h2', opener: 'summary', submit: 'dock', kb: false },
  ] as const;
  for (const mc of mobCases) {
    await openRoute(page, mc.url, '#strategy-results', { viewport: mc.vp, waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => window.scrollTo(0, 0));
      await waitForScrollStable(page);
      const opener = mc.opener === 'dock' ? page.locator('[data-dock-action="primary-nav"]') : page.locator('#st-cond-toggle');
      if (mc.kb) { await opener.focus(); await page.keyboard.press('Enter'); } else { await opener.click(); }
      await expect(page.locator('#st-controls-panel')).toBeVisible();
      await expect(page.locator('#strategy-civ-self')).toBeFocused();
      const submit = mc.submit === 'panel' ? page.getByRole('button', { name: '收起并看结果' }) : page.locator('[data-dock-action="primary-nav"]');
      if (mc.kb) { await submit.focus(); await page.keyboard.press('Space'); } else { await submit.click(); }
      await waitForScrollStable(page);
      const b = await readResultsBounds(page, mc.heading);
      const tag = `${mc.url} ${mc.vp.width} ${theme}`;
      expect(b.scrollMarginTop, tag).toBe('72px');
      expect(b.panelHidden, tag).toBe(true);
      expect(b.activeId, tag).toBe('strategy-results');
      expect(b.headingTop, `${tag} headingTop>=headerBottom`).toBeGreaterThanOrEqual(b.headerBottom);
      expect(b.headingBottom, `${tag} headingBottom<=dockTop`).toBeLessThanOrEqual(b.dockTop);
      if (mc.url.includes('pocket-cavalry')) {
        const kpiBottom = await page.locator('#strategy-results .st-answer-hero strong').first().evaluate((el) => el.getBoundingClientRect().bottom);
        expect(kpiBottom, `${tag} primary readout visible`).toBeLessThanOrEqual(b.dockTop);
      }
    }
  }

  // Pure collapse (summary button, panel button) & Escape never scroll to #strategy-results
  for (const vp of [{ width: 390, height: 844 }, { width: 800, height: 844 }] as const) {
    await openRoute(page, '/strategy?map=arena&topic=relics', '#strategy-results', { viewport: vp, waitFonts: true });
    for (const closeMode of ['summary', 'panel', 'escape'] as const) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await waitForScrollStable(page);
      await page.locator('#st-cond-toggle').click();
      await expect(page.locator('#st-controls-panel')).toBeVisible();
      await expect(page.locator('#strategy-civ-self')).toBeFocused();
      if (closeMode === 'panel') {
        await page.locator('.st-mobile-controls-actions').getByRole('button', { name: '收起', exact: true }).scrollIntoViewIfNeeded();
      }
      await waitForScrollStable(page);
      const beforeY = await page.evaluate(() => {
        const w = window as unknown as { __stResScrolls?: number; __origSiv?: typeof HTMLElement.prototype.scrollIntoView };
        w.__stResScrolls = 0;
        const orig = HTMLElement.prototype.scrollIntoView;
        w.__origSiv = orig;
        HTMLElement.prototype.scrollIntoView = function (this: HTMLElement, ...args) {
          if (this.id === 'strategy-results') w.__stResScrolls = (w.__stResScrolls ?? 0) + 1;
          return orig.apply(this, args);
        };
        return Math.round(window.scrollY);
      });
      if (closeMode === 'panel') await page.locator('.st-mobile-controls-actions').getByRole('button', { name: '收起', exact: true }).click();
      else if (closeMode === 'summary') await page.locator('#st-cond-toggle').click();
      else await page.keyboard.press('Escape');
      await waitForScrollStable(page);
      const b = await readResultsBounds(page, '.st-answer-hero h2');
      const resScrolls = await page.evaluate(() => {
        const w = window as unknown as { __stResScrolls?: number; __origSiv?: typeof HTMLElement.prototype.scrollIntoView };
        if (w.__origSiv) HTMLElement.prototype.scrollIntoView = w.__origSiv;
        return w.__stResScrolls ?? 0;
      });
      expect(b.panelHidden, `${vp.width} ${closeMode}`).toBe(true);
      expect(b.activeId, `${vp.width} ${closeMode}`).toBe('st-cond-toggle');
      expect(resScrolls, `${vp.width} ${closeMode} no strategy-results scrollIntoView`).toBe(0);
      expect(b.scrollY, `${vp.width} ${closeMode} no downward jump (${beforeY}->${b.scrollY})`).toBeLessThanOrEqual(beforeY + 10);
    }
  }
});
