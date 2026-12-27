/** 竞技场直帝第 3 专题纯单方自身工作台（issue 2661）全链路 E2E。 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('home 1100px 3-col preview, #/maps 3-topic return, and Ctrl+K search to single-civ workbench', async ({ page }) => {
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
  await expect(page.locator('[data-k="strategy"]')).toContainText('直帝推进');

  await openRoute(page, '/maps?map=arena', '[data-testid="map-strategy-card"]', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('[data-testid="map-strategy-card"]')).toContainText('3 个专题');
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
  await expect(page.locator('#fi-window-heading')).toHaveText('直帝火药推进');
});

test('single-civ UI, gold threshold, Malians +10%, Artillery 14, 5 tools + 2 self-checks, 4 widths & Axe', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial', '#fi-window-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-page')).toHaveAttribute('data-civ-mode', 'single');
  await expect(page.locator('#strategy-page')).toContainText('算首炮何时到墙、能出多少兵、墙内金够用多久。');
  await expect(page.locator('#strategy-civ-opp')).toHaveCount(0);
  await expect(page.locator('.st-pair-compare')).toHaveCount(0);
  await expect(page.locator('.is-opp')).toHaveCount(0);
  await expect(page.locator('#strategy-results')).toContainText('22:21.1');
  await expect(page.locator('#strategy-results')).toContainText('3,450');
  await expect(page.locator('#strategy-results')).toContainText('39.2%');
  await expect(page.locator('#strategy-results')).toContainText('已超次金');

  // R1 P1-3: assert self-check values directly inside the self-check section
  const selfCheckSection = page.locator('section[aria-labelledby="fi-selfcheck-heading"]');
  await expect(selfCheckSection).toContainText('37.30 秒');
  await expect(selfCheckSection).toContainText('8A–2B');
  await expect(selfCheckSection).toContainText('9A–1B');

  // R1 P2-2: short verbatim filter labels
  const filterLabels = await page.locator('.st-filter-group button').allTextContents();
  expect(filterLabels).toEqual(['全部', 'A 化学起跑', 'B 升代门槛', 'C 火药与续航']);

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

  // Scoped CivPicker touch targets >= 44x44px
  await page.locator('#strategy-civ-self').click();
  const cpSizes = await page.evaluate(() => {
    const close = document.querySelector('.st-page.is-single .cp-x') as HTMLElement | null;
    const opt = document.querySelector('.st-page.is-single .cp-opt') as HTMLElement | null;
    const cr = close?.getBoundingClientRect();
    const or = opt?.getBoundingClientRect();
    return { cw: cr?.width ?? 0, ch: cr?.height ?? 0, oh: or?.height ?? 0 };
  });
  expect(cpSizes.cw).toBeGreaterThanOrEqual(44);
  expect(cpSizes.ch).toBeGreaterThanOrEqual(44);
  expect(cpSizes.oh).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');

  // Matrix single-button assign & inline evidence aria-controls (all 56/56 civs have evidence button)
  await page.getByRole('button', { name: '逐国核对 · 56 国' }).click();
  await expect(page.locator('#strategy-56-table .st-56-card')).toHaveCount(56);
  await expect(page.locator('#strategy-56-table .st-56-card button[aria-controls]')).toHaveCount(56);
  await expect(page.locator('#strategy-56-table')).toContainText('双火药 19 国 · 仅火枪 4 国 · 仅手推炮 6 国 · 双无 27 国');
  await expect(page.locator('#strategy-civ-matrix')).not.toContainText('设为守方');
  await expect(page.locator('#strategy-civ-matrix')).not.toContainText('设为对手');
  // R1 P1-4: verify non-highlight civs (Teutons & Britons) expand/collapse evidence cleanly and keep focus
  for (const zh of ['条顿', '不列颠']) {
    const btn = page.locator('#strategy-56-table .st-56-card', { hasText: zh }).getByRole('button', { name: `查看${zh}依据` });
    await btn.click();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    const panelId = await btn.getAttribute('aria-controls');
    await expect(page.locator(`#${panelId}`)).toContainText('DE Update 188329');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-controls'))).toBe(panelId);
  }
  const malCard = page.locator('#strategy-56-table .st-56-card', { hasText: '马里' });
  await malCard.getByRole('button', { name: '将马里代入推演' }).click();
  await expect(page.locator('#strategy-results')).toContainText('2,800');
  await expect(page.locator('#strategy-results')).toContainText('31.8%');
  await expect(page.locator('#strategy-results')).toContainText('9,680 金');
  await expect(page.locator('#strategy-results')).not.toContainText('10,120');

  // Exact 3,200 neutral vs 11,250 deficit
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&ar=1&sw=2&post=3.7', '#strategy-results', { viewport: { width: 390, height: 844 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('次金刚好用完');
  await expect(page.locator('.st-fi-tag.is-over')).toHaveCount(0);
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&ar=4&sw=2&post=10', '#strategy-results', { viewport: { width: 360, height: 800 }, waitFonts: true });
  await expect(page.locator('#strategy-results')).toContainText('127.8%');
  await expect(page.locator('#strategy-results')).toContainText('缺口 2,450 金');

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
        for (const pair of Array.from(document.querySelectorAll('.st-fi-duel-samples'))) {
          const cells = pair.querySelectorAll('.st-fi-sample-cell');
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
  // relics?opp=Teutons -> fast-imperial strips opp zero alert -> back to relics restores opp=Teutons
  await openRoute(page, '/strategy?map=arena&topic=relics&opp=Teutons', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '直帝火药推进' }).click();
  await expect(page).toHaveURL(/topic=fast-imperial/);
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await page.getByRole('button', { name: '墙外圣物争夺' }).click();
  await expect(page).toHaveURL(/topic=relics/);
  await expect(page).toHaveURL(/opp=Teutons/);

  // castle-drop?opp=Franks -> fast-imperial strips opp zero alert -> back restores Franks
  await openRoute(page, '/strategy?map=arena&topic=castle-drop&opp=Franks', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.getByRole('button', { name: '直帝火药推进' }).click();
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await page.getByRole('button', { name: '隔墙拍堡破墙' }).click();
  await expect(page).toHaveURL(/opp=Franks/);

  // R1 P1-2 (cached): relics?opp=Teutons -> fast-imperial -> bad hash opp=Italians -> back to relics MUST keep Teutons
  await openRoute(page, '/strategy?map=arena&topic=relics&opp=Teutons', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#strategy-page')).toContainText('按图推演资源与攻防。');
  await page.getByRole('button', { name: '直帝火药推进' }).click();
  await expect(page).toHaveURL(/topic=fast-imperial/);
  await page.evaluate(() => { window.location.hash = '#/strategy?map=arena&topic=fast-imperial&opp=Italians'; });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('不支持对手文明参数');
  await page.getByRole('button', { name: '墙外圣物争夺' }).click();
  await expect(page).toHaveURL(/topic=relics/);
  await expect(page).toHaveURL(/opp=Teutons/);
  await expect(page).not.toHaveURL(/opp=Italians/);

  // R1 P1-2 (cold-open uncached): full reload clears in-session cache -> castle-drop MUST use default Teutons
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&opp=Italians', '#strategy-page', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await page.reload();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('不支持对手文明参数');
  await page.getByRole('button', { name: '隔墙拍堡破墙' }).click();
  await expect(page).toHaveURL(/topic=castle-drop/);
  await expect(page).not.toHaveURL(/opp=Italians/);
  await expect(page.locator('#strategy-civ-opp')).toHaveAttribute('data-value', 'Teutons');

  // R1 P1-1 & P2-2: Britons 800 gold workload (no chem) & Khmer whole-second 22:44
  await openRoute(page, '/strategy?map=arena&topic=fast-imperial&civ=Britons', '#strategy-results', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#fi-cost-heading').locator('..')).toContainText('凑齐升帝所需的 800 金');
  await expect(page.locator('#fi-cost-heading').locator('..')).not.toContainText('凑齐升帝所需的 1,000 金');
  await expect(page.locator('#fi-army-heading').locator('..')).toContainText('1,000 金');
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
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeDisabled();
  await expect(page.locator('.st-fi-duel-link')).toHaveCount(0);

  // 「修正条件」focuses #st-banner-reset when no visible invalid field exists
  await page.locator('[data-dock-action^="action-3:"]').click();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('st-banner-reset');
  await page.locator('#st-banner-reset').click();
  await expect(page).not.toHaveURL(/opp=|dimp=|dtcs=|ctr=/);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-dock-action^="action-0:"]')).toBeEnabled();
  await expect(page.locator('.st-live-status')).toContainText('已恢复默认条件，当前文明为土耳其。');
  await nextFrames(page, 2);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');

  // R4 regression: P50 copy -> P90 -> back to P50 must NOT resurrect stale copy status
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } });
  });
  await page.locator('[data-dock-action^="action-0:"]').click();
  await expect(page.locator('#strategy-page')).toContainText('方案链接已复制');
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '远 · P90' }).click();
  await expect(page.locator('#strategy-page')).not.toContainText('方案链接已复制');
  await page.getByRole('group', { name: '推进距离' }).getByRole('button', { name: '典型 · P50' }).click();
  await expect(page.locator('#strategy-page')).not.toContainText('方案链接已复制');
});
