/** 竞技场直帝第 3 专题纯单方自身工作台（issue 2661）全链路 E2E。 */
import AxeBuilder from '@axe-core/playwright';
import { pickEntityOption } from './helpers/entityPicker';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('home 1100px 3-col preview, #/maps 4-topic return, and Ctrl+K search to single-civ workbench', async ({ page }) => {
  await openRoute(page, '/', '.home-quick-grid', { viewport: { width: 1100, height: 900 }, waitFonts: true });
  const metrics = await page.evaluate(() => {
    const card = document.querySelector('[data-k="strategy"]') as HTMLElement | null;
    const copy = card?.querySelector('.home-task-copy') as HTMLElement | null;
    const pv = card?.querySelector('.home-preview') as HTMLElement | null;
    return {
      cardOverflow: card ? card.scrollWidth - card.clientWidth : -1,
      copyWidth: copy ? copy.getBoundingClientRect().width : 0,
      pvOverflow: pv ? pv.scrollWidth - pv.clientWidth : -1,
    };
  });
  expect(metrics.copyWidth).toBeGreaterThanOrEqual(230);
  expect(metrics.cardOverflow).toBeLessThanOrEqual(0);
  expect(metrics.pvOverflow).toBeLessThanOrEqual(0);
  await expect(page.locator('[data-k="strategy"]')).toContainText('反直帝');

  await openRoute(page, '/maps?map=arena', '[data-testid="map-strategy-card"]', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('[data-testid="map-strategy-card"]')).toContainText('4 个专题');
  const link = page.locator('[data-testid="map-strategy-link"]');
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await expect(page.locator('#strategy-page')).toBeVisible();
  await page.goBack();
  await nextFrames(page, 4);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('map-strategy-link');

  await page.keyboard.press('Control+k');
  const searchInput = page.getByRole('combobox', { name: '全局搜索', exact: true });
  await searchInput.fill('直帝');
  await expect(page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场直帝火药推进' })).toBeVisible();
  await page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场直帝火药推进' }).click();
  await expect(page).toHaveURL(/#\/strategy\?map=arena&topic=fast-imperial/);
  await expect(page.locator('#fi-window-heading')).toContainText('直帝火药推进');
});

test('single-civ UI, gold threshold, Malians +10%, Artillery 14, 5 tools + 2 self-checks, 4 widths & Axe', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial', '#fi-window-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-civ-self')).toBeVisible();
  await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
  await expect(page.locator('.st-pair-compare')).toHaveCount(0);
  await expect(page.locator('.is-opp')).toHaveCount(0);
  await expect(page.locator('#strategy-results')).toContainText('22:21.1');
  await expect(page.locator('#strategy-results')).toContainText('3,450');
  await expect(page.locator('#strategy-results')).toContainText('5,350 金');
  await expect(page.locator('#strategy-results')).toContainText('已超次金');
  await expect(page.locator('#fi-gold-curve-chart [role="slider"]')).toBeVisible();

  // issue 2695: assert default focused group 1 dual-scheme viewer inside self-check section
  const selfCheckSection = page.locator('section[aria-labelledby="fi-selfcheck-heading"]');
  await expect(selfCheckSection.locator('.st-cs-q-btn')).toHaveCount(2);
  await expect(selfCheckSection.locator('#fi-cs-btn-1')).toHaveAttribute('aria-expanded', 'true');
  await expect(selfCheckSection).toContainText('双方全灭 37.30 秒');
  await expect(selfCheckSection).toContainText('土耳其');
  await expect(selfCheckSection).toContainText('8 胜');
  await expect(selfCheckSection).toContainText('西班牙');
  await expect(selfCheckSection).toContainText('10 胜');
  await expect(selfCheckSection).not.toContainText(/8A–2B|9A–1B|0A–10B|A\s*胜|B\s*胜/);
  await expect(selfCheckSection.locator('a[href]')).toHaveCount(2);

  // Group filter labels on new comparison table
  const filterLabels = await page.locator('.st-filter-group button').allTextContents();
  expect(filterLabels).toEqual(['全部', '相关加成', '双火药', '仅手推炮', '仅火枪', '无火药']);

  // 5 tool links (no dciv, no tech 10 in /siege)
  await expect(page.locator('.st-tool-link')).toHaveCount(5);
  const siegeHref = await page.locator('.st-tool-link', { hasText: '攻城复算' }).getAttribute('href');
  expect(siegeHref).toContain('#/siege?');
  expect(siegeHref).not.toContain('dciv=');
  expect(siegeHref).not.toContain('techs=10');

  // Turks Artillery +2 range -> 14 tiles
  await page.locator('#fi-gart').click();
  await expect(page.locator('#strategy-results')).toContainText('14 格');
  await expect(page.locator('#strategy-results')).toContainText('+1 格');

  // Scoped CivPicker touch targets >= 44x44px (fixedPopover portals .cp-panel to body)
  await page.locator('#strategy-civ-self').click();
  const cpSizes = await page.evaluate(() => {
    const close = document.querySelector('.cp-panel .cp-x') as HTMLElement | null;
    const opt = document.querySelector('.cp-panel .cp-opt') as HTMLElement | null;
    const cr = close?.getBoundingClientRect();
    const or = opt?.getBoundingClientRect();
    return { cw: cr?.width ?? 0, ch: cr?.height ?? 0, oh: or?.height ?? 0 };
  });
  expect(cpSizes.cw).toBeGreaterThanOrEqual(44);
  expect(cpSizes.ch).toBeGreaterThanOrEqual(44);
  expect(cpSizes.oh).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');

  // New 56-civ comparison table (initial 7 -> expand all 56 -> Teutons/Britons evidence focus -> assign Malians)
  await expect(page.locator('.st-cmp-table tbody tr.st-cmp-row')).toHaveCount(7);
  await page.getByRole('button', { name: /查看全部 56 国/ }).click();
  await expect(page.locator('.st-cmp-table tbody tr.st-cmp-row')).toHaveCount(56);
  await expect(page.locator('.st-cmp-table tbody button[data-civ-ev]')).toHaveCount(56);
  await expect(page.locator('.st-cmp-section')).not.toContainText('设为守方');
  await expect(page.locator('.st-cmp-section')).not.toContainText('设为对手');
  for (const [en, zh] of [['Teutons', '条顿'], ['Britons', '不列颠']] as const) {
    const btn = page.locator(`button[data-civ-ev="${en}"]`);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    const panelId = await btn.getAttribute('aria-controls');
    await expect(page.locator(`[id="${panelId}"]`)).toContainText('DE Update 188329');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-civ-ev')), zh).toBe(en);
  }
  await page.locator('tr.st-cmp-row[data-civ-en="Malians"] [data-civ-assign="Malians"]').click();
  await expect(page.locator('#strategy-results')).toContainText('2,800');
  await expect(page.locator('#strategy-results')).toContainText('6,000 金');

  // Exact 3,200 neutral vs signed deficit −2,450
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&ar=1&sw=2&post=3.7', '#strategy-results', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('次金刚好用完');
  await expect(page.locator('.st-fi-tag.is-over')).toHaveCount(0);
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&ar=4&sw=2&post=10', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('−2,450 金');

  // Bohemians pre toggle without remounting table (3,725 -> 3,125 -> 3,725) & pre=0&post=5.1 signed 5,575
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Bohemians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const bohRow = page.locator('tr.st-cmp-row[data-civ-en="Bohemians"]');
  await expect(bohRow).toContainText('3,725 金');
  await page.locator('#fi-pre').click();
  await expect(bohRow).toContainText('3,125 金');
  await expect(page.locator('#strategy-results')).toContainText('5,675 金');
  await page.locator('#fi-pre').click();
  await expect(bohRow).toContainText('3,725 金');
  await expect(page.locator('#strategy-results')).toContainText('5,075 金');
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Bohemians&pre=0&post=5.1', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('5,575 金');

  // 4 widths x light/dark Axe check + R1 P1-3 zero text overlap in 2D self-check sample columns at 360/390
  for (const [w, h] of [[1440, 900], [1280, 900], [390, 844], [360, 800]] as const) {
    await openRoute(page, '/strategy?map=arena&topic=fast-imperial', '#fi-window-heading', { viewport: { width: w, height: h }, waitFonts: true });
    if (w <= 390) {
      const overlaps = await page.evaluate(() => {
        const out: string[] = [];
        const maxRight = (el: Element) => {
          let mr = 0;
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let n: Node | null;
          while ((n = walker.nextNode())) {
            if (!n.textContent?.trim()) continue;
            const r = document.createRange();
            r.selectNodeContents(n);
            for (const rect of Array.from(r.getClientRects())) mr = Math.max(mr, rect.right);
          }
          return mr;
        };
        const minLeft = (el: Element) => {
          let ml = Infinity;
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let n: Node | null;
          while ((n = walker.nextNode())) {
            if (!n.textContent?.trim()) continue;
            const r = document.createRange();
            r.selectNodeContents(n);
            for (const rect of Array.from(r.getClientRects())) ml = Math.min(ml, rect.left);
          }
          return ml;
        };
        for (const pair of Array.from(document.querySelectorAll('.st-cs-ds-grid'))) {
          const cells = pair.querySelectorAll('.st-cs-ds-col');
          if (cells.length === 2) {
            const lr = maxRight(cells[0]!);
            const rl = minLeft(cells[1]!);
            if (lr > rl + 0.5) out.push(`leftRight=${lr.toFixed(1)} > rightLeft=${rl.toFixed(1)}`);
          }
        }
        return out;
      });
      expect(overlaps, `self-check column overlap@${w}`).toEqual([]);
    }
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 4);
      await expectNoHorizontalOverflow(page, `fi@${w}-${theme}`);
      expect((await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze()).violations, `axe@${w}-${theme}`).toEqual([]);
    }
  }
});

test('same-topic switch strips/restores opp, retired params fail-closed, reset focuses picker, and copy status stays cleared', async ({ page }) => {
  // Arena 4/4 single-civ roundtrips carry zero opp leakage
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Spanish', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await pickEntityOption(page, '#st-topic', 'fast-imperial');
  await expect(page).toHaveURL(/topic=fast-imperial/);
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await pickEntityOption(page, '#st-topic', 'relics');
  await expect(page).toHaveURL(/topic=relics/);
  await expect(page).not.toHaveURL(/opp=/);

  await openRoute(page, '/strategy?map=arena&topic=castle-drop&civ=Spanish', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await pickEntityOption(page, '#st-topic', 'fast-imperial');
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await pickEntityOption(page, '#st-topic', 'castle-drop');
  await expect(page).toHaveURL(/topic=castle-drop/);
  await expect(page).not.toHaveURL(/opp=/);

  // Bad hash opp=Italians on fast-imperial does NOT leak into relics
  await openRoute(page, '/strategy?map=arena&topic=relics&civ=Spanish', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await pickEntityOption(page, '#st-topic', 'fast-imperial');
  await expect(page).toHaveURL(/topic=fast-imperial/);
  await page.evaluate(() => { window.location.hash = '#/strategy?map=arena&topic=fast-imperial&opp=Italians'; });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('不支持对手文明参数');
  await pickEntityOption(page, '#st-topic', 'relics');
  await expect(page).toHaveURL(/topic=relics/);
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // Cold-open bad opp on fast-imperial -> castle-drop stays clean with zero opp leakage
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&opp=Italians', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.reload();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('不支持对手文明参数');
  await pickEntityOption(page, '#st-topic', 'castle-drop');
  await expect(page).toHaveURL(/topic=castle-drop/);
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);

  // R1 P1-1 & P2-2: Britons 800 gold workload (no chem) & Khmer whole-second 22:44
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Britons', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#fi-cost-heading').locator('..')).toContainText('凑齐 800 金');
  await expect(page.locator('#fi-cost-heading').locator('..')).not.toContainText('凑齐 1,000 金');
  await expect(page.locator('#strategy-results')).toContainText('1,000 金');
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Khmer', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('22:44');
  await expect(page.locator('#strategy-results')).not.toContainText('22:44.0');

  // Retired opp + dimp + dtcs + ctr -> single merged alert, keeps valid Malians & post=3, disables copy/tools/self-checks
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Malians&post=3&opp=Britons&dimp=29&dtcs=3&ctr=6', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  const alertText = await page.locator('.st-banner-bad[role="alert"]').textContent();
  expect(alertText).toContain('直帝火药推进为单方战略，不支持对手文明参数。');
  expect(alertText).not.toContain('对手文明无效');
  expect(alertText).toContain('参数 dimp 不适用于直帝专题。');
  expect(alertText).toContain('参数 dtcs 不适用于直帝专题。');
  expect(alertText).toContain('参数 ctr 不适用于直帝专题。');
  await expect(page.locator('[data-dock-action="copy"]')).toBeDisabled();
  await expect(page.locator('[data-testid="fi-case-studies"] a[href]')).toHaveCount(0);

  // 「修正条件」focuses #st-banner-reset when no visible invalid field exists
  await page.locator('[data-dock-action="primary-nav"]').click();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('st-banner-reset');
  await page.locator('#st-banner-reset').click();
  await expect(page).not.toHaveURL(/opp=|dimp=|dtcs=|ctr=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-dock-action="copy"]')).toBeEnabled();
  await expect(page.locator('.st-live-status')).toContainText('已恢复默认条件，当前文明为土耳其。');
  await nextFrames(page, 2);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');

  // R4 regression: P50 copy -> P90 -> back to P50 must NOT resurrect stale copy status
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } });
  });
  await page.locator('[data-dock-action="copy"]').click();
  await expect(page.locator('#strategy-page')).toContainText('方案链接已复制');
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '远 · P90' }).click();
  await expect(page.locator('#strategy-page')).not.toContainText('方案链接已复制');
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '典型 · P50' }).click();
  await expect(page.locator('#strategy-page')).not.toContainText('方案链接已复制');
});

test('R2 P1-3: Bohemians ar=45 Tab pauses full-load rate instead of showing 241.1, recovers on 1 and 2', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Bohemians', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  const arInput = page.locator('#fi-ar');
  await arInput.fill('45');
  await arInput.press('Tab');
  await expect(page.locator('#strategy-results')).not.toContainText('满载 241.1 金/分');
  await expect(page.locator('#strategy-results')).toContainText('队列待修正');
  await arInput.fill('1');
  await arInput.press('Tab');
  await expect(page.locator('#strategy-results')).toContainText('满载 329.3 金/分');
  await arInput.fill('2');
  await arInput.press('Tab');
  await expect(page.locator('#strategy-results')).toContainText('满载 417.5 金/分');
});

test('FI dual-scheme viewer: byte-exact hrefs, details, keyboard, ar=45 reset, metrics & dock/reflow (issue 2695)', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const EXPECTED_BYTES = [661, 542, 558, 501] as const;
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial', '#fi-window-heading', {
    viewport: { width: 1440, height: 980 },
    waitFonts: true,
  });
  const section = page.locator('[data-testid="fi-case-studies"]');
  await expect(section.locator('.st-cs-q-btn')).toHaveCount(2);
  await expect(section.locator('#fi-cs-btn-1')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('#fi-cs-btn-1')).toHaveAttribute('aria-disabled', 'true');
  await expect(section.locator('#fi-cs-detail-panel-1')).toBeHidden();
  await expect(section).toContainText('兵种、科技和造价都不同，差异不能全归因于前排。');
  await expect(section).not.toContainText(/中性标靶|封建编组|这\s*5\s*组/);

  // Re-click active group 1 keeps it open; arrow nav moves focus without selecting
  await section.locator('#fi-cs-btn-1').click({ force: true });
  await section.locator('#fi-cs-btn-1').focus();
  await page.keyboard.press('Enter');
  await expect(section.locator('#fi-cs-btn-1')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(section.locator('#fi-cs-btn-2')).toBeFocused();
  await expect(section.locator('#fi-cs-btn-1')).toHaveAttribute('aria-expanded', 'true');

  // Collect group 1 hrefs + details
  const hrefBytes: number[] = [];
  hrefBytes.push(Buffer.byteLength((await section.locator('#fi-cs-replay-1-primary').getAttribute('href'))!, 'utf8'));
  hrefBytes.push(Buffer.byteLength((await section.locator('#fi-cs-replay-1-alt').getAttribute('href'))!, 'utf8'));
  await section.locator('#fi-cs-detail-btn-1').click();
  await expect(section.locator('#fi-cs-detail-btn-1')).toBeFocused();
  await expect(section.locator('#fi-cs-detail-panel-1')).toContainText('护炮 2,490 资，无前排 2,515 资');
  await expect(section.locator('#fi-cs-detail-panel-1')).toContainText('188329');

  // Switch to group 2 via keyboard Enter: auto-collapses details, collects 2 more hrefs
  await section.locator('#fi-cs-btn-2').focus();
  await page.keyboard.press('Enter');
  await expect(section.locator('#fi-cs-btn-2')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('#fi-cs-detail-panel-2')).toBeHidden();
  await expect(section.locator('#fi-cs-panel-2')).toContainText('土耳其胜 57.35 秒');
  await expect(section.locator('#fi-cs-panel-2')).toContainText('西班牙胜 44.85 秒');
  hrefBytes.push(Buffer.byteLength((await section.locator('#fi-cs-replay-2-primary').getAttribute('href'))!, 'utf8'));
  hrefBytes.push(Buffer.byteLength((await section.locator('#fi-cs-replay-2-alt').getAttribute('href'))!, 'utf8'));
  expect(hrefBytes).toEqual([...EXPECTED_BYTES]);
  expect(page.url()).not.toMatch(/cs=|case=/);

  // ar=45 bad param keeps single alert & 0 links, allows switching + details, reset restores active group 2
  await page.goto('./#/about-data');
  await expect(page.locator('#strategy-page')).toHaveCount(0);
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&ar=45', '#fi-window-heading', {
    viewport: { width: 360, height: 800 },
    waitFonts: true,
  });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(section.locator('a[href]')).toHaveCount(0);
  await expect(section).toContainText('修正条件后可用。');
  await section.locator('#fi-cs-btn-2').click();
  await section.locator('#fi-cs-detail-btn-2').click();
  await expect(section.locator('#fi-cs-detail-panel-2')).toBeVisible();
  await page.locator('#st-banner-reset').click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(section.locator('#fi-cs-btn-2')).toHaveAttribute('aria-expanded', 'true');
  await expect(section.locator('a[href]')).toHaveCount(2);
  await expect(section.locator('#fi-cs-replay-2-primary')).toBeVisible();

  // Metrics & Axe across 4 viewports x light/dark
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const theme of ['light', 'dark'] as const) {
    for (const [width, height] of [[1440, 980], [1280, 900], [390, 844], [360, 800]] as const) {
      await page.goto('./#/about-data');
      await expect(page.locator('#strategy-page')).toHaveCount(0);
      await openRoute(page, '/strategy?map=arena&topic=fast-imperial', '#fi-window-heading', {
        viewport: { width, height },
        theme,
        waitFonts: true,
      });
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
      await nextFrames(page, 4);
      const m = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="fi-case-studies"]') as HTMLElement;
        const rect = el.getBoundingClientRect();
        const q2 = document.getElementById('fi-cs-btn-2')!.getBoundingClientRect();
        const btns = Array.from(el.querySelectorAll<HTMLElement>('button, a[href]')).filter((n) => n.offsetParent !== null);
        const minW = Math.min(...btns.map((n) => n.getBoundingClientRect().width));
        const minH = Math.min(...btns.map((n) => n.getBoundingClientRect().height));
        const minFont = Math.min(
          ...Array.from(el.querySelectorAll<HTMLElement>('h2, h3, p, button, a, span, strong'))
            .filter((n) => n.offsetParent !== null && n.textContent?.trim())
            .map((n) => Number.parseFloat(getComputedStyle(n).fontSize)),
        );
        return {
          h: Math.round(rect.height),
          chars: el.innerText.replace(/\s+/g, '').length,
          q2Top: Math.round(q2.top - rect.top),
          minW: Math.round(minW),
          minH: Math.round(minH),
          minFont,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(m.overflow, `fi ${theme} ${width} overflow`).toBeLessThanOrEqual(1);
      expect(m.minW, `fi ${theme} ${width} minW`).toBeGreaterThanOrEqual(100);
      expect(m.minH, `fi ${theme} ${width} minH`).toBeGreaterThanOrEqual(44);
      expect(m.minFont, `fi ${theme} ${width} minFont`).toBeGreaterThanOrEqual(12);
      if (theme === 'light') {
        console.log(`FI_CASE_METRICS ${width}x${height}: h=${m.h}px chars=${m.chars} q2Top=${m.q2Top}px minW=${m.minW} minH=${m.minH} minFont=${m.minFont}`);
      }
      const axe = await new AxeBuilder({ page }).include('[data-testid="fi-case-studies"]').withTags(AXE_TAGS).analyze();
      expect(axe.violations, `fi ${theme} ${width} axe`).toEqual([]);
    }
  }

  // Mobile fixed-dock clearance & elementFromPoint 5-point check on 360/390
  const waitScroll = async (p: typeof page) => {
    let last = -1;
    await expect.poll(async () => {
      const y = await p.evaluate(() => Math.round(window.scrollY));
      const same = y === last;
      last = y;
      return same;
    }, { intervals: [100, 120, 150], timeout: 4000 }).toBe(true);
  };
  const hitCheck = (p: typeof page, sels: readonly string[]) => p.evaluate((ids) => {
    const tb = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const dk = Array.from(document.querySelectorAll('.tool-head-actions.tool-head-dock-fixed, .calc-dock'))
      .find((e) => getComputedStyle(e).position === 'fixed' && e.getBoundingClientRect().height > 0);
    const dkTop = dk ? dk.getBoundingClientRect().top : window.innerHeight;
    return ids.map((sel) => {
      const el = document.querySelector(sel)!;
      const r = el.getBoundingClientRect();
      const pts: [number, number][] = [
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + 2, r.top + r.height / 2],
        [r.right - 2, r.top + r.height / 2],
        [r.left + r.width / 2, r.top + 2],
        [r.left + r.width / 2, r.bottom - 2],
      ];
      const misses = pts.filter(([x, y]) => {
        const h = document.elementFromPoint(x, y);
        return !h || (h !== el && !el.contains(h));
      }).length;
      return { sel, top: Math.round(r.top), bottom: Math.round(r.bottom), tb: Math.round(tb), dkTop: Math.round(dkTop), misses };
    });
  }, sels);
  for (const [w, h, targetY] of [[360, 800, 520], [390, 844, 564]] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
    const p = await ctx.newPage();
    await openRoute(p, '/strategy?map=arena&topic=fast-imperial', '#fi-window-heading', { viewport: { width: w, height: h }, waitFonts: true });
    await p.locator('#fi-cs-btn-2').tap();
    await waitScroll(p);
    await p.evaluate((y) => { const r = document.getElementById('fi-cs-btn-1')!.getBoundingClientRect(); window.scrollBy({ top: r.top - y, behavior: 'auto' }); }, targetY);
    await nextFrames(p, 2);
    await p.locator('#fi-cs-btn-1').tap();
    await waitScroll(p);
    for (const r of await hitCheck(p, ['#fi-cs-detail-btn-1', '#fi-cs-replay-1-primary', '#fi-cs-replay-1-alt'])) {
      expect(r.misses, `fi ${w} ${r.sel} misses`).toBe(0);
      expect(r.bottom, `fi ${w} ${r.sel} above dock`).toBeLessThanOrEqual(r.dkTop - 10);
      expect(r.top, `fi ${w} ${r.sel} below topbar`).toBeGreaterThanOrEqual(r.tb);
    }
    await p.locator('#fi-cs-detail-btn-1').tap();
    await waitScroll(p);
    const firstRow = await p.evaluate(() => {
      const dk = Array.from(document.querySelectorAll('.tool-head-actions.tool-head-dock-fixed, .calc-dock'))
        .find((e) => getComputedStyle(e).position === 'fixed' && e.getBoundingClientRect().height > 0);
      const dkTop = dk ? dk.getBoundingClientRect().top : window.innerHeight;
      const first = document.querySelector('#fi-cs-detail-panel-1 .st-cs-detail-row')!.getBoundingClientRect();
      return { bottom: Math.round(first.bottom), dkTop: Math.round(dkTop) };
    });
    expect(firstRow.bottom, `fi ${w} first detail above dock`).toBeLessThanOrEqual(firstRow.dkTop - 10);
    await ctx.close();
  }

  // Cross-breakpoint & same-tier reflow focus visibility (1280 -> 901 -> 900 -> 360 -> 1280 -> 390 -> 1440)
  await page.goto('./#/about-data');
  await expect(page.locator('#strategy-page')).toHaveCount(0);
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial', '#fi-window-heading', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: /查看全部 56 国/ }).click();
  await page.locator('#fi-cs-btn-2').click();
  await page.locator('#fi-cs-detail-btn-2').click();
  await expect(page.locator('#fi-cs-detail-btn-2')).toBeFocused();
  for (const [vw, vh] of [[901, 900], [900, 900], [360, 800], [1280, 900], [390, 844], [1440, 980]] as const) {
    await page.setViewportSize({ width: vw, height: vh });
    await nextFrames(page, 4);
    await waitScroll(page);
    expect(await page.evaluate(() => document.activeElement?.id), `fi focus@${vw}`).toBe('fi-cs-detail-btn-2');
    const [rf] = await hitCheck(page, ['#fi-cs-detail-btn-2']);
    expect(rf!.top, `fi reflow top@${vw}`).toBeGreaterThanOrEqual(rf!.tb);
    expect(rf!.bottom, `fi reflow bottom@${vw}`).toBeLessThanOrEqual(rf!.dkTop);
  }
});

test.describe('FI map loading/error/retry guard (issue 2695)', () => {
  test.use({ allowConsoleErrors: true });

  test('stalled/failed mapModel-arena keeps 0 links while switchable, retry restores active group', async ({ page }) => {
    let release!: () => void;
    let shouldAbort = true;
    await page.route(/mapModel-arena-1v1-.*\.js(\?|$)/, async (route) => {
      await new Promise<void>((res) => { release = res; });
      if (shouldAbort) await route.abort('failed');
      else await route.continue();
    });
    await openRoute(page, '/strategy?map=arena&topic=fast-imperial', '#fi-window-heading', { viewport: { width: 390, height: 844 }, waitFonts: true });
    await expect.poll(() => Boolean(release)).toBe(true);
    const section = page.locator('[data-testid="fi-case-studies"]');
    await expect(section.locator('a[href]')).toHaveCount(0);
    await expect(section).toContainText('正在读取地图资料…');
    await section.locator('#fi-cs-btn-2').click();
    await expect(section.locator('a[href]')).toHaveCount(0);

    shouldAbort = true;
    release();
    await expect(section).toContainText('地图资料加载失败，请在上方重试。');
    await expect(section.locator('a[href]')).toHaveCount(0);

    shouldAbort = false;
    await page.getByRole('button', { name: '重试' }).click();
    await expect.poll(() => Boolean(release)).toBe(true);
    release();
    await expect(section.locator('#fi-cs-btn-2')).toHaveAttribute('aria-expanded', 'true');
    await expect(section.locator('a[href]')).toHaveCount(2);
    await expect(section.locator('#fi-cs-replay-2-primary')).toBeVisible();
  });
});
