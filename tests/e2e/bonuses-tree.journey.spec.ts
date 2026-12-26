/**
 * Bonuses & Tech Tree journey: tech tree keyboard building jump & unavailable summary copy,
 * 56-civ 281-bonus encyclopedia filtering/search, bonus detail & modal focus loop,
 * coverage tool links & responsive WCAG AA hygiene.
 */
import civs from '../../data/game/civs.json' with { type: 'json' };
import {
  applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectResponsiveClean, expectUnobscured44Targets, nextFrames, openRoute, pickCiv, test, withIsolatedPage, type Locator, type Page,
} from './helpers/journey';
import { runBonusEffectFirstDensityAudit, runBonusFilterAndReturnAudit } from './helpers/bonusCatalogRows';
import { expectTreeNodeTouchRoundTrip, openTechTreeScenario, pickTreeCiv, readTreeGeometry, runTechTreeViewportPerfAudit, settleTreeGeometry } from './helpers/tree';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('tech tree compressed first screen across widths, inputs, themes and entries', async ({ browser }) => {
  test.setTimeout(90_000);
  const cases = [
    { width: 390, input: 'touch', theme: 'light', entry: 'card', maxT: 465, minImperial: 24, minNodes: 8, desktop: false },
    { width: 390, input: 'mouse', theme: 'light', entry: 'card', maxT: 481, minImperial: 8, minNodes: 8, desktop: false },
    { width: 360, input: 'touch', theme: 'dark', entry: 'card', maxT: 465, minImperial: 24, minNodes: 8, desktop: false },
    { width: 360, input: 'mouse', theme: 'dark', entry: 'cold', maxT: 481, minImperial: 8, minNodes: 8, desktop: false },
    { width: 1280, input: 'mouse', theme: 'light', entry: 'card', maxT: 433, minImperial: 112, minNodes: 11, desktop: true },
    { width: 1280, input: 'touch', theme: 'dark', entry: 'cold', maxT: 433, minImperial: 112, minNodes: 11, desktop: true },
  ] as const;
  for (const item of cases) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openTechTreeScenario(page, item);
        const m = await readTreeGeometry(page);
        const label = `${item.width} ${item.theme} ${item.input} ${item.entry}`;
        expect(m.t, `${label} T`).toBeLessThanOrEqual(item.maxT);
        expect(m.castleExposed, `${label} castle`).toBeGreaterThanOrEqual(112);
        expect(m.imperialExposed, `${label} imperial`).toBeGreaterThanOrEqual(item.minImperial);
        expect(m.completeKeys.length, `${label} nodes`).toBeGreaterThanOrEqual(item.minNodes);
        expect(m.completeLabels.slice(0, 8).join('|'), `${label} first nodes`).toBe('民兵，单位|武士，单位|长矛兵，单位|纵火，科技|长剑士，单位|长枪兵，单位|软甲，科技|护卫，科技');
        expect(m.fullBands, `${label} age rows`).toEqual(item.desktop ? ['0', '1', '2', '3'] : expect.arrayContaining(['2']));
        expect(m.scrollWidth, `${label} overflow`).toBeLessThanOrEqual(item.width);
        expect(m.legendDirectCount, `${label} legend`).toBe(6);
        if (item.input === 'touch') expect(m.hint, `${label} touch hint`).toBe('轻点图标预览，左右滑动浏览科技树。');
        else expect(m.hint, `${label} mouse hint`).toContain('点左右按钮浏览全部 14 列建筑科技树');
        await expectUnobscured44Targets(page.locator('#civ-tt-civ, #civ-tt-cmp, .civ-tt-tools .tjump-btn, .civ-tt-tools .tsum-toggle, .civ-tt-scroll-btn'), `${label} 44px controls`);
      },
      { width: item.width, height: item.desktop ? 900 : 844 },
      { isMobile: item.input === 'touch', hasTouch: item.input === 'touch' },
    );
  }
});

test('tech tree 360 dark touch directly picks long-name compare civs and cancel refocuses', async ({ browser }) => {
  await withIsolatedPage(
    browser,
    async (page) => {
      await openTechTreeScenario(page, { width: 360, input: 'touch', theme: 'dark', entry: 'card' });
      await page.locator('#civ-tt-cmp').tap();
      const panel = page.locator('.cp-panel');
      await expect(panel).toBeVisible();
      const before = await panel.evaluate((el) => {
        const rect = (sel: string) => el.querySelector(sel)!.getBoundingClientRect();
        return { candidateTop: rect('.cp-opt[data-civ="Ethiopians"]').top, listBottom: rect('.cp-list').bottom, viewportHeight: innerHeight };
      });
      expect(before.candidateTop, 'first Ethiopian candidate starts below the fold').toBeGreaterThan(before.viewportHeight);
      await panel.locator('.cp-opt[data-civ="Ethiopians"]').tap({ timeout: 10_000 });
      await expect(page.locator('#civ-tt-cmp')).toHaveAttribute('aria-label', '差异对照：埃塞俄比亚 Ethiopians');
      const expectCompareGeometry = async (label: string) => {
        const m = await readTreeGeometry(page);
        expect(m.t, `${label} T`).toBeLessThanOrEqual(544);
        expect(m.treeVisibleHeight, `${label} tree height`).toBeGreaterThanOrEqual(300);
        expect(m.castleExposed, `${label} castle`).toBeGreaterThanOrEqual(57);
        expect(m.completeLabels.slice(0, 4).join('|'), `${label} first four`).toBe('民兵，单位|武士，单位|长矛兵，单位|纵火，科技');
        expect(m.fullBands, `${label} feudal row`).toEqual(expect.arrayContaining(['0', '1']));
        expect(m.legendDirectCount, `${label} diff legend`).toBe(7);
        expect(m.scrollWidth, `${label} overflow`).toBeLessThanOrEqual(360);
      };
      await expectCompareGeometry('Franks-Ethiopians');
      expect(await page.locator('#civ-tt-cmp .cp-name').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'long compare name not clipped').toBe(true);
      const clearBox = await page.locator('.civ-tt-clear').boundingBox();
      expect([Math.round(clearBox!.width), Math.round(clearBox!.height)], 'compare clear hit area').toEqual([44, 44]);
      await page.locator('.civ-tt-clear').tap();
      await expect(page.locator('#civ-tt-cmp')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.locator('.civ-tt-tools .tjump-btn')).toBeFocused();
      await pickTreeCiv(page, 'touch', 'civ-tt-civ', 'Ethiopians');
      await expect(page).toHaveURL(/#\/civ\/Ethiopians#techtree$/);
      await pickTreeCiv(page, 'touch', 'civ-tt-cmp', 'Dravidians');
      await expect(page.locator('#civ-tt-cmp')).toHaveAttribute('aria-label', '差异对照：达罗毗荼 Dravidians');
      await expectCompareGeometry('Ethiopians-Dravidians');
    },
    { width: 360, height: 844 },
    { isMobile: true, hasTouch: true },
  );
});

test('tech tree touch preview close and detail back restore militia and knight geometry within 1px', async ({ browser }) => {
  test.setTimeout(120_000);
  for (const item of [{ width: 390, theme: 'light' }, { width: 360, theme: 'dark' }] as const) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openTechTreeScenario(page, { width: item.width, input: 'touch', theme: item.theme, entry: 'card' });
        await expectTreeNodeTouchRoundTrip(page, 'cell:12:1:0:u74', /#\/unit\/74\?civ=Franks$/, `${item.width} militia`);
        await page.locator('.civ-tt-tools .tjump-btn').tap();
        await page.locator('.tjump-list [data-bid="101"]').tap();
        await expect(page.locator('.tjump-status')).toContainText('已定位：马厩');
        await expect.poll(() => page.locator('.civ-techtree .tscroll').evaluate((el) => el.scrollLeft)).toBeGreaterThan(300);
        await settleTreeGeometry(page);
        await expectTreeNodeTouchRoundTrip(page, 'cell:101:4:1:u38', /#\/unit\/38\?civ=Franks$/, `${item.width} knight`);
      },
      { width: item.width, height: 844 },
      { isMobile: true, hasTouch: true },
    );
  }
});

test('tech tree keyboard jump, Esc cancel without scrolling & Japanese unavailable summary copy', async ({ page }) => {
  await openRoute(page, '/civ/Franks#techtree', '.tree-pane[data-tree-civ="Franks"] .tree .tcell', { viewport: { width: 1280, height: 900 } });
  const root = page.locator('.tree-pane[data-tree-civ="Franks"]');
  const scroller = root.locator('.tscroll');
  await scroller.evaluate((el) => {
    el.scrollLeft = 240;
  });
  const jumpBtn = root.getByRole('button', { name: /跳到建筑/ });
  await jumpBtn.focus();
  await page.keyboard.press('ArrowDown');
  await expect(jumpBtn).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(jumpBtn).toBeFocused();
  expect(await scroller.evaluate((el) => el.scrollLeft)).toBe(240);
  const urlBefore = page.url();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeLessThanOrEqual(4);
  expect(page.url()).toBe(urlBefore);
  // Japanese unavailable summary lists 9 groups / 16 items & copies checklist
  await page.evaluate(() => {
    const calls: string[] = [];
    (window as unknown as { __treeCopy: string[] }).__treeCopy = calls;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => (calls.push(text), Promise.resolve()) },
    });
  });
  await openRoute(page, '/civ/Japanese#techtree', '.tree .tcell');
  await page.getByRole('button', { name: '不可用项汇总', exact: true }).click();
  const summary = page.getByTestId('tree-unavailable-summary');
  await expect(summary).toHaveAttribute('aria-busy', 'false');
  await expect(summary.locator('.tsum-group')).toHaveCount(9);
  await expect(summary.locator('.tsum-item')).toHaveCount(16);
  await summary.getByRole('button', { name: /^复制(清单|已列出清单)$/ }).click();
  await expect(summary.getByRole('status')).toContainText('已复制日本的全部清单');
  const copied = await page.evaluate(() => (window as unknown as { __treeCopy: string[] }).__treeCopy[0]!);
  expect(copied.match(/^- /gm)).toHaveLength(16);
  expect(copied).toContain('轮作');
});

test('bonuses encyclopedia: 56 civs / 281 entries, English search, team filter, modal & detail coverage', async ({ page }) => {
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 1280, height: 844 } });
  await expect(page.locator('#bonuses h1')).toHaveText('文明加成');
  await expect(page.locator('#blist > section')).toHaveCount(civs.length);
  await expect(page.locator('#blist li')).toHaveCount(281);
  // English search finds Stone Miners without leaking English text in list rows
  await page.locator('#bq').fill('Stone Miners');
  await expect(page.locator('#blist li')).toHaveCount(2);
  await expect(page.locator('#blist')).not.toContainText('Stone Miners');
  await page.locator('#blist li a').first().click();
  await expect(page.locator('#bonus .bon-hero-en')).toContainText(/Stone Miners/i);
  // Team + text-only filter & empty reset
  await openRoute(page, '/bonuses', '#bonuses h1');
  await page.locator('#bq').fill('');
  await page.getByRole('radio', { name: '团队', exact: true }).click();
  await page.getByRole('radio', { name: /仅文本/ }).click();
  await expect(page.locator('#blist li').first().locator('.bg-team-note')).toHaveText('团队加成 · 1v1 本方常驻');
  await page.locator('#bq').fill('没有这个加成zz');
  await expect(page.locator('#blist[role="status"]')).toContainText('没有符合条件的加成。');
  await page.getByRole('button', { name: '清除筛选' }).click();
  await expect(page.locator('#blist li')).toHaveCount(281);
  // Jump to civ preserves search query
  await page.locator('#bq').fill('a');
  await pickCiv(page, '#bon-jump', 'Franks', { assertValue: false });
  await expect(page.locator('#bq')).toHaveValue('a');
  // Civ detail bonus modal focus & Esc return
  await openRoute(page, '/civ/Britons', '[data-bonus-id="Britons-0"]');
  const trigger = page.locator('[data-bonus-id="Britons-0"]').getByRole('button', { name: /作用与依据/ });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  // Bonus coverage details (Romans eco, Franks team, Spanish builder) + responsive Axe
  await openRoute(page, '/civ/Romans/bonus/0', '#bonus h1');
  await expect(page.locator('#bonus')).toContainText(/采集|真实成本|等采集时间/);
  await openRoute(page, '/civ/Franks/bonus/team', '#bonus h1');
  await expect(page.locator('#bonus .bon-meta')).toContainText('1v1 本方常驻');
  await expectResponsiveClean(page, { scope: '#bonus', widths: [360, 1280], themes: ['light', 'dark'], label: 'bonus-detail' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#bonus', tags: AXE_TAGS, label: 'bonus-detail axe' });
  await expectNoHorizontalOverflow(page);
});

test('bonus detail simplified hero covers four examples across widths and themes', async ({ page }) => {
  test.setTimeout(90_000);
  const cases = [
    { p: '/civ/Franks/bonus/1', w: 390, t: 'light', c: '法兰克 · 文明加成 2', zh: '磨坊科技免费', en: 'Mill technologies free', meta: ['经济 · 科技 · 费用'], s: '已计入' },
    { p: '/civ/Lithuanians/bonus/0', w: 390, t: 'dark', c: '立陶宛 · 文明加成 1', zh: '每座城镇中心提供的食物 +100', en: 'Each Town Center provides +100 food', meta: ['经济 · 建筑'], s: '仅文本' },
    { p: '/civ/Persians/bonus/1', w: 1280, t: 'light', c: '波斯 · 文明加成 2', zh: '城镇中心和码头的生命值 +100%，在黑暗/封建/城堡/帝王时代的工作速度 +5/10/15/20%', en: 'Town Centers and Docks +100% HP and work +5/10/15/20% faster in Dark/Feudal/Castle/Imperial Age', meta: ['经济 · 军事 · 建筑 · 海军', '黑暗/封建/城堡/帝王时代', '数值来自游戏数据'], s: '已计入' },
    { p: '/civ/Persians/bonus/1', w: 360, t: 'dark', c: '波斯 · 文明加成 2', zh: '城镇中心和码头的生命值 +100%，在黑暗/封建/城堡/帝王时代的工作速度 +5/10/15/20%', en: 'Town Centers and Docks +100% HP and work +5/10/15/20% faster in Dark/Feudal/Castle/Imperial Age', meta: ['经济 · 军事 · 建筑 · 海军', '黑暗/封建/城堡/帝王时代', '数值来自游戏数据'], s: '已计入' },
    { p: '/civ/Aztecs/bonus/team', w: 390, t: 'light', c: '阿兹特克 · 团队加成', zh: '圣物产生的黄金 +33%', en: 'Relics generate +33% gold', meta: ['经济 · 僧侣', '1v1 本方常驻'], s: '部分计入' },
    { p: '/civ/Aztecs/bonus/team', w: 1280, t: 'dark', c: '阿兹特克 · 团队加成', zh: '圣物产生的黄金 +33%', en: 'Relics generate +33% gold', meta: ['经济 · 僧侣', '1v1 本方常驻'], s: '部分计入' },
  ] as const;
  for (const x of cases) {
    const label = `${x.p} ${x.w} ${x.t}`; await openRoute(page, x.p, '#bonus h1', { viewport: { width: x.w, height: x.w > 760 ? 900 : 844 }, theme: x.t });
    await expect(page.locator('.bon-hero .dh-kicker'), `${label} eyebrow`).toHaveCount(0); await expect(page.locator('.bon-hero .tag'), `${label} identity pill`).toHaveCount(0); await expect(page.locator('.bon-hero .dh-hero-top'), `${label} breadcrumb`).toContainText(x.c);
    await expect(page.locator('#bonus h1'), `${label} chinese title`).toHaveText(x.zh); await expect(page.locator('.bon-hero-en'), `${label} english original`).toHaveText(x.en); await expect(page.locator('.bon-hero-en')).toHaveAttribute('lang', 'en');
    for (const m of x.meta) await expect(page.locator('.bon-meta'), `${label} meta`).toContainText(m);
    await expect(page.locator('.bon-status'), `${label} status`).toHaveText(`本站工具 · ${x.s}`); await expectNoHorizontalOverflow(page, `${label} overflow`); await expectNoWrappedNums(page, '#bonus .bon-hero', `${label} wrapped nums`);
    const g = await page.evaluate(() => {
      const rect = (selector: string) => { const r = document.querySelector(selector)!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
      return { icon: rect('.bon-hero-ic'), h1: rect('#bonus h1'), copy: rect('.bon-copy'), copyButton: rect('.bon-copy .detail-copy-button'), status: rect('.bon-status'), main: rect('.dmain') };
    });
    expect(g.copyButton.height, `${label} copy touch height`).toBeGreaterThanOrEqual(44);
    if (x.w <= 760) { expect(g.icon.bottom, `${label} mobile icon row`).toBeLessThanOrEqual(g.h1.y + 1); expect(Math.abs(g.copy.width - g.status.width), `${label} mobile copy width`).toBeLessThanOrEqual(1); }
    else { expect(g.copy.width, `${label} desktop action column`).toBeLessThanOrEqual(300); expect(Math.abs(g.copy.right - g.status.right), `${label} desktop copy alignment`).toBeLessThanOrEqual(1); }
    expect(g.main.y - g.status.bottom, `${label} status adjacent to coverage`).toBeGreaterThanOrEqual(15); expect(g.main.y - g.status.bottom, `${label} status coverage gap`).toBeLessThanOrEqual(30);
  }
});

test('bonus detail copy grant, denial fallback, keyboard focus, quick switching and cold routes', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); await openRoute(page, '/civ/Franks/bonus/1', '#bonus h1', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const copyButton = page.locator('.bon-copy .detail-copy-button');
  for (let i = 0; i < 60; i += 1) { if (await copyButton.evaluate((el) => el === document.activeElement)) break; await page.keyboard.press('Tab'); }
  await expect(copyButton).toBeFocused(); expect(await copyButton.evaluate((el) => { const cs = getComputedStyle(el); return [cs.outlineWidth, cs.outlineStyle, cs.outlineOffset]; })).toEqual(['3px', 'solid', '2px']);
  await page.keyboard.press('Enter'); await expect(copyButton).toHaveText(/链接已复制/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/civ\/Franks\/bonus\/1\/$/); await expect(page.locator('.detail-copy-fallback')).toHaveCount(0);
  const asideLinks = page.locator('.bon-aside .bside li a');
  await asideLinks.nth(0).click(); await asideLinks.nth(1).click();
  await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/1$/); await expect(copyButton).toHaveText(/复制链接/);
  await asideLinks.nth(0).click(); await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/0$/); await expect(page.locator('#bonus h1')).toHaveText('采果工的工作速度 +15%');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) } }));
  await copyButton.click(); const input = page.locator('.detail-copy-fallback input');
  await expect(page.locator('.detail-copy-fallback')).toContainText('请复制页面链接'); await expect(input).toBeFocused();
  const manual = await input.evaluate((el) => ({ value: el.value, start: el.selectionStart, end: el.selectionEnd }));
  expect(manual.value).toMatch(/\/civ\/Franks\/bonus\/0\/$/); expect([manual.start, manual.end]).toEqual([0, manual.value.length]);
  const boxes = await page.evaluate(() => ({ fallback: document.querySelector('.detail-copy-fallback')!.getBoundingClientRect(), status: document.querySelector('.bon-status')!.getBoundingClientRect() }));
  expect(boxes.fallback.bottom).toBeLessThanOrEqual(boxes.status.top + 1);
  await asideLinks.nth(1).click(); await expect(page.locator('.detail-copy-fallback')).toHaveCount(0); await expect(copyButton).toHaveText(/复制链接/);
  await openRoute(page, '/civ/franks/bonus/1', '#bonus h1', { viewport: { width: 390, height: 844 }, theme: 'dark' }); await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/1$/); await page.reload();
  await expect(page.locator('#bonus h1')).toHaveText('磨坊科技免费'); await expect(page.locator('.bon-status')).toHaveText('本站工具 · 已计入');
});

test('bonus detail evidence failure retry restores only the current item', async ({ browser }) => {
  await withIsolatedPage(browser, async (page) => {
    let unblock!: () => void; const gate = new Promise<void>((resolve) => { unblock = resolve; });
    await page.route(/\/assets\/BonusBody-[^/]+\.js/, (route) => void gate.then(() => route.abort())); await openRoute(page, '/civ/Lithuanians/bonus/1', '#bonus h1', { viewport: { width: 390, height: 844 }, theme: 'light' });
    await expect(page.locator('.bon-status')).toHaveText('本站工具 · 读取中…'); unblock(); await expect(page.locator('.bon-status')).toHaveText('本站工具 · 计入状态暂不可用'); await expect(page.locator('.dmain')).toContainText('这条加成的明细读取失败。'); await expect(page.locator('.dmain')).toContainText('上方中英文原文仍可阅读，也可以重试加载作用对象、数值示例与逐工具计入情况。');
    await page.locator('.bon-aside .bside li a').nth(0).click(); await expect(page).toHaveURL(/#\/civ\/Lithuanians\/bonus\/0$/); await expect(page.locator('#bonus h1')).toHaveText('每座城镇中心提供的食物 +100');
    await expect(page.locator('.bon-status')).toHaveText('本站工具 · 计入状态暂不可用');
    await page.unroute(/\/assets\/BonusBody-[^/]+\.js/); await page.getByRole('button', { name: '重试读取明细' }).click();
    await expect(page.locator('.bon-status')).toHaveText('本站工具 · 仅文本'); await expect(page.locator('.dmain')).toContainText('这条加成在游戏内生效，本站计算工具目前未计入。'); await expect(page.locator('.dmain')).not.toContainText('开局方案已包含这项加成'); await expect(page.locator('.dmain [data-usage="simulator"]')).toHaveCount(0);
  }, { width: 390, height: 844 }, { ignoreConsole: /dynamically imported module|Failed to fetch|Failed to load resource|ChunkLoadError|preload/i });
});

/* #2446：长列表中段主动筛选后的滚位归位（双端锚点、IME 防抖、豁免白名单） */
interface BonusAnchorMetrics {
  stickyBottom: number;
  anchorTop: number;
  h1Bottom: number;
  scrollY: number;
}
function bonusAnchorMetrics(page: Page, mobile: boolean): Promise<BonusAnchorMetrics> {
  return page.evaluate((isNarrow) => {
    const root = document.getElementById('bonuses')!;
    const sticky = root.querySelector(isNarrow ? '.bon-filter-main' : '.bon-filter')!;
    const topbar = document.querySelector('header.topbar');
    const anchor = (isNarrow ? root.querySelector('.bon-result-row') : root.querySelector('#blist'))!;
    return {
      stickyBottom: Math.max(topbar?.getBoundingClientRect().bottom ?? 0, sticky.getBoundingClientRect().bottom),
      anchorTop: anchor.getBoundingClientRect().top,
      h1Bottom: root.querySelector('h1')!.getBoundingClientRect().bottom,
      scrollY: window.scrollY,
    };
  }, mobile);
}
async function expectBonusAnchor(page: Page, mobile: boolean): Promise<BonusAnchorMetrics> {
  await expect
    .poll(async () => {
      const m = await bonusAnchorMetrics(page, mobile);
      return Math.abs(m.anchorTop - (m.stickyBottom + 8));
    })
    .toBeLessThanOrEqual(3);
  return bonusAnchorMetrics(page, mobile);
}
const scrollBonusesMid = (page: Page) => page.evaluate(() => window.scrollTo({ top: 9500, behavior: 'auto' }));
const firstBonusGroup = (page: Page) => page.locator('#blist > section').first();
async function instrumentBonusScrollTo(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __bonusScrollCalls?: number; __bonusScrollWrapped?: boolean };
    if (!w.__bonusScrollWrapped) {
      const original = window.scrollTo.bind(window) as (...args: unknown[]) => void;
      w.__bonusScrollWrapped = true;
      window.scrollTo = ((...args: unknown[]) => {
        w.__bonusScrollCalls = (w.__bonusScrollCalls ?? 0) + 1;
        original(...args);
      }) as typeof window.scrollTo;
    }
    w.__bonusScrollCalls = 0;
  });
}
const bonusScrollCalls = (page: Page) => page.evaluate(() => (window as unknown as { __bonusScrollCalls?: number }).__bonusScrollCalls ?? 0);
async function expectBoxFullyVisible(locator: Locator, viewportHeight: number, safeTop: number): Promise<void> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(safeTop - 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewportHeight + 1);
}

test('bonuses mid-list search anchors results below sticky bar on 390 light & 360 dark', async ({ page }) => {
  const bq = page.locator('#bq');
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await scrollBonusesMid(page);
  await bq.click();
  await bq.pressSequentially('法兰克');
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  const m = await expectBonusAnchor(page, true);
  expect(m.h1Bottom).toBeLessThanOrEqual(m.stickyBottom + 1);
  await expect(firstBonusGroup(page).locator('.bg-head h2')).toHaveText('法兰克');
  await expect(firstBonusGroup(page).locator('.bg-row').first()).toContainText('采果工');
  await expect(bq).toBeFocused();
  expect(await bq.evaluate((el) => (el as HTMLInputElement).selectionStart)).toBe(3);
  // 360 深色：清空后再中段搜索同词
  await applyTheme(page, 'dark');
  await page.setViewportSize({ width: 360, height: 800 });
  await bq.fill('');
  await expect(page.locator('#blist li')).toHaveCount(281);
  await scrollBonusesMid(page);
  await bq.click();
  await bq.pressSequentially('法兰克');
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  await expectBonusAnchor(page, true);
  await expect(firstBonusGroup(page).locator('.bg-row').first()).toContainText('采果工');
  await expectNoHorizontalOverflow(page);
});

test('bonuses mid-list multi-group search and clear-to-empty never bounce back', async ({ page }) => {
  const bq = page.locator('#bq');
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await scrollBonusesMid(page);
  await bq.click();
  await bq.pressSequentially('骑');
  await expect(page.locator('#bcnt')).toContainText('34 / 281');
  await expectBonusAnchor(page, true);
  await expect(firstBonusGroup(page).locator('.bg-head h2')).toHaveText('孟加拉');
  await expect(firstBonusGroup(page).locator('.bg-row').first()).toBeVisible();
  // 单文明态退格删空：恢复 281 条并稳稳归位首组，不弹回 9500
  await bq.fill('法兰克');
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  await expectBonusAnchor(page, true);
  await bq.fill('');
  await expect(page.locator('#blist li')).toHaveCount(281);
  const m = await expectBonusAnchor(page, true);
  expect(m.scrollY).toBeLessThan(2000);
  await expect(firstBonusGroup(page).locator('.bg-head h2')).toHaveText('亚美尼亚');
  await expect(firstBonusGroup(page).locator('.bg-row').first()).toBeVisible();
});

test('bonuses empty state anchors count+empty card and clear filters refocuses search', async ({ page }) => {
  const bq = page.locator('#bq');
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await scrollBonusesMid(page);
  await bq.click();
  await bq.pressSequentially('不存在词xyz');
  await expect(page.locator('#bcnt')).toContainText('0 / 281');
  const empty = page.locator('#blist.bon-empty');
  await expect(empty).toContainText('没有符合条件的加成。');
  // 内容不足一屏：计数行与空态卡已在吸顶区下方完整可见时跳过滚动
  const m = await bonusAnchorMetrics(page, true);
  expect(m.anchorTop).toBeGreaterThanOrEqual(m.stickyBottom);
  const box = await empty.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(m.stickyBottom - 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  await empty.getByRole('button', { name: '清除筛选' }).click();
  await expect(page.locator('#blist li')).toHaveCount(281);
  // 锚点已在吸顶区下方可见范围时就地保留；首组「亚美尼亚」完整露出
  const after = await bonusAnchorMetrics(page, true);
  expect(after.scrollY).toBeLessThan(2000);
  const headBox = await firstBonusGroup(page).locator('.bg-head').boundingBox();
  expect(headBox).not.toBeNull();
  expect(headBox!.y).toBeGreaterThanOrEqual(after.stickyBottom - 1);
  expect(headBox!.y + headBox!.height).toBeLessThanOrEqual(844);
  await expect(firstBonusGroup(page).locator('.bg-head h2')).toHaveText('亚美尼亚');
  await expect(bq).toBeFocused();
});

test('bonuses IME composition guard, Enter flush and desktop chip anchoring', async ({ page }) => {
  const bq = page.locator('#bq');
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await scrollBonusesMid(page);
  // IME 组词：compositionstart 期间不重排不归位，compositionend 单次归位
  await bq.dispatchEvent('compositionstart');
  await bq.fill('法兰克');
  await nextFrames(page, 3);
  await expect(page.locator('#blist li')).toHaveCount(281);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(9000);
  await bq.dispatchEvent('compositionend');
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  await expectBonusAnchor(page, true);
  await expect(bq).toBeFocused();
  // Enter 立即提交未防抖草稿
  await bq.fill('骑');
  await bq.press('Enter');
  await expect(page.locator('#bcnt')).toContainText('34 / 281');
  await expectBonusAnchor(page, true);
  // 桌面 1280：中段切芯片归位到 #blist，锚点已可见时不再拉扯
  await bq.fill('');
  await expect(page.locator('#blist li')).toHaveCount(281);
  await page.setViewportSize({ width: 1280, height: 900 });
  await nextFrames(page, 2);
  await scrollBonusesMid(page);
  await page.getByRole('radio', { name: /仅文本/ }).click();
  await expect(page.locator('#bcnt')).toContainText('/ 281');
  const dm = await expectBonusAnchor(page, false);
  const firstCardTop = await firstBonusGroup(page).evaluate((el) => el.getBoundingClientRect().top);
  expect(firstCardTop).toBeGreaterThanOrEqual(dm.stickyBottom - 1);
  const settledY = dm.scrollY;
  await page.getByRole('radio', { name: /有计入/ }).click();
  await nextFrames(page, 3);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - settledY)).toBeLessThanOrEqual(4);
  await scrollBonusesMid(page);
  await page.getByRole('radio', { name: '海军', exact: true }).click();
  await expectBonusAnchor(page, false);
  await expectNoHorizontalOverflow(page);
});
for (const width of [360, 390, 1280] as const) {
  test(`bonuses real Chromium IME composition cancels pending debounce at ${width}`, async ({ page }) => {
    const bq = page.locator('#bq');
    await openRoute(page, '/bonuses', '#blist li', { viewport: { width, height: 844 }, theme: 'light' });
    await bq.fill('a');
    await page.waitForTimeout(230);
    await scrollBonusesMid(page);
    await nextFrames(page, 1);
    const midScrollY = await page.evaluate(() => window.scrollY);
    expect(midScrollY).toBeGreaterThan(5000);
    await instrumentBonusScrollTo(page);
    await bq.click();
    await page.keyboard.press('Backspace');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'falan', selectionStart: 5, selectionEnd: 5 });
    await page.waitForTimeout(180);
    await expect(bq).toHaveValue('falan');
    expect(await page.evaluate(() => window.scrollY)).toBe(midScrollY);
    expect(await bonusScrollCalls(page)).toBe(0);
    await page.waitForTimeout(120);
    await cdp.send('Input.insertText', { text: '法兰克' });
    await expect(page.locator('#bcnt')).toContainText('5 / 281');
    await expect(page.locator('#blist li')).toHaveCount(5);
    await expect(firstBonusGroup(page).locator('.bg-head h2')).toHaveText('法兰克');
    await expect(bq).toHaveValue('法兰克');
    await expect(bq).toBeFocused();
    // 若浏览器在结果缩小时已把 scrollY 钳制到新 maxScroll 且锚点已露出在吸顶栏下方，BonusList 正确跳过多余滚动
    const afterIme = await bonusAnchorMetrics(page, width <= 720);
    expect(afterIme.anchorTop).toBeGreaterThanOrEqual(afterIme.stickyBottom - 1);
    expect(await bonusScrollCalls(page)).toBeLessThanOrEqual(1);
    await bq.pressSequentially('x');
    await expect(page.locator('#bcnt')).toContainText('0 / 281');
    await expect(bq).toHaveValue('法兰克x');
  });
}

test('bonuses 721x420 single-group search anchors below settled desktop filter', async ({ page }) => {
  const bq = page.locator('#bq');
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 721, height: 420 }, theme: 'light' });
  await scrollBonusesMid(page);
  await bq.fill('法兰克');
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  const m = await expectBonusAnchor(page, false);
  expect(m.anchorTop - m.stickyBottom).toBeGreaterThanOrEqual(5);
  expect(m.anchorTop - m.stickyBottom).toBeLessThanOrEqual(11);
  await expectBoxFullyVisible(firstBonusGroup(page).locator('.bg-head'), 420, m.stickyBottom);
  await expectBoxFullyVisible(firstBonusGroup(page).locator('.bg-row').first(), 420, m.stickyBottom);
});

test('bonuses focused input then shrinking to 721x420 still anchors single-group results', async ({ page }) => {
  const bq = page.locator('#bq');
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 721, height: 844 }, theme: 'light' });
  await scrollBonusesMid(page);
  await bq.click();
  await expect(bq).toBeFocused();
  await page.setViewportSize({ width: 721, height: 420 });
  await nextFrames(page, 2);
  await bq.fill('法兰克');
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  const m = await expectBonusAnchor(page, false);
  expect(m.anchorTop - m.stickyBottom).toBeGreaterThanOrEqual(5);
  expect(m.anchorTop - m.stickyBottom).toBeLessThanOrEqual(11);
  await expectBoxFullyVisible(firstBonusGroup(page).locator('.bg-head'), 420, m.stickyBottom);
  await expectBoxFullyVisible(firstBonusGroup(page).locator('.bg-row').first(), 420, m.stickyBottom);
  await expect(bq).toBeFocused();
});

test('bonuses 390x420 single-group search keeps count, group head and first row visible', async ({ page }) => {
  const bq = page.locator('#bq');
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 390, height: 420 }, theme: 'light' });
  await scrollBonusesMid(page);
  await bq.fill('法兰克');
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  const m = await expectBonusAnchor(page, true);
  expect(m.anchorTop - m.stickyBottom).toBeGreaterThanOrEqual(5);
  expect(m.anchorTop - m.stickyBottom).toBeLessThanOrEqual(11);
  await expectBoxFullyVisible(page.locator('.bon-result-row'), 420, m.stickyBottom);
  await expectBoxFullyVisible(firstBonusGroup(page).locator('.bg-head'), 420, m.stickyBottom);
  await expectBoxFullyVisible(firstBonusGroup(page).locator('.bg-row').first(), 420, m.stickyBottom);
});

test('bonuses 390x420 empty search keeps count row and empty card visible', async ({ page }) => {
  const bq = page.locator('#bq');
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 390, height: 420 }, theme: 'light' });
  await scrollBonusesMid(page);
  await bq.fill('不存在词xyz');
  await expect(page.locator('#bcnt')).toContainText('0 / 281');
  const m = await expectBonusAnchor(page, true);
  expect(m.anchorTop - m.stickyBottom).toBeGreaterThanOrEqual(5);
  expect(m.anchorTop - m.stickyBottom).toBeLessThanOrEqual(11);
  await expectBoxFullyVisible(page.locator('.bon-result-row'), 420, m.stickyBottom);
  await expectBoxFullyVisible(page.locator('#blist.bon-empty'), 420, m.stickyBottom);
});

test('bonuses same-word ?q hydration recalibrates draft and cancels pending debounce', async ({ page }) => {
  const bq = page.locator('#bq');
  await openRoute(page, '/bonuses', '#blist li', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await bq.fill('a');
  await expect(bq).toHaveValue('a');
  await expect.poll(async () => page.locator('#blist li').count()).toBeLessThan(281);
  const committedRows = await page.locator('#blist li').count();
  const committedCount = await page.locator('#bcnt').textContent();
  await bq.pressSequentially('b');
  await expect(bq).toHaveValue('ab');
  await page.evaluate(() => {
    window.location.hash = '#/bonuses?q=a';
  });
  await expect(page).toHaveURL(/#\/bonuses\?q=a$/);
  await expect(bq).toHaveValue('a');
  await page.waitForTimeout(180);
  await expect(bq).toHaveValue('a');
  expect(await page.locator('#blist li').count()).toBe(committedRows);
  await expect(page.locator('#bcnt')).toHaveText(committedCount!);
});

test('bonuses invalid detail notice clears after committing a search', async ({ page }) => {
  const notice = page.getByText('未找到这条加成，已返回加成目录。', { exact: true });
  await openRoute(page, '/civ/Franks/bonus/999', '#bq', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(notice).toBeVisible();
  await page.locator('#bq').fill('法兰克');
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  await expect(notice).toHaveCount(0);
});

test('bonuses scroll reset preserves jump-to-civ, detail return and ?q= hydration', async ({ page }) => {
  const bq = page.locator('#bq');
  // ?q= 外链直达水合：全新加载不归位（保持 scrollY = 0）
  await openRoute(page, '/bonuses?q=' + encodeURIComponent('法兰克'), '#bcnt', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  await nextFrames(page, 3);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // 中段搜索归位
  await bq.fill('');
  await expect(page.locator('#blist li')).toHaveCount(281);
  await scrollBonusesMid(page);
  await bq.click();
  await bq.pressSequentially('法兰克');
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  await expectBonusAnchor(page, true);
  // 跳到文明…：保留 #bq 原值并定位组头
  await pickCiv(page, '#bon-jump', 'Franks', { assertValue: false });
  await expect(bq).toHaveValue('法兰克');
  await expect(page.locator('#bg-Franks .bg-head a')).toBeFocused();
  // 进详情后退：恢复原筛选、原滚位与原行焦点
  const before = await page.evaluate(() => window.scrollY);
  await firstBonusGroup(page).locator('.bg-row a').first().click();
  await expect(page.locator('#bonus h1')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#bcnt')).toContainText('5 / 281');
  await expect(bq).toHaveValue('法兰克');
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThanOrEqual(30);
  await expect(firstBonusGroup(page).locator('.bg-row a').first()).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 900 });
  await nextFrames(page, 2);
  await expectAxeClean(page, { include: '#bonuses', tags: AXE_TAGS, label: 'bonuses-list axe' });
  await expectNoHorizontalOverflow(page);
});

test('bonuses effect-first density, wrapping, no-pill cats, contrast & team boundary across viewports/themes', async ({ browser }) => {
  test.setTimeout(90_000);
  await runBonusEffectFirstDensityAudit(browser);
});

test('bonuses exact filter counts, child click zones, Tab/Enter & cross-width return round-trips', async ({ browser }) => {
  test.setTimeout(90_000);
  await runBonusFilterAndReturnAudit(browser);
});
test('tech tree viewport image budget, overview gate, zero-blank fallback, 404 resilience & jump cap (issue 2617)', async ({ browser }) => { test.setTimeout(120_000); await runTechTreeViewportPerfAudit(browser); });
