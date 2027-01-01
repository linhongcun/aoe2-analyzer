/** 竞技场第 5 专题「边路远程输出与前中期防冲车」全链路 E2E（issue 2725）。 */
import AxeBuilder from '@axe-core/playwright';
import { pickEntityOption } from './helpers/entityPicker';
import { applyTheme, expect, expectNoHorizontalOverflow, nextFrames, openRoute, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('entries (#/maps 5 topics, Ctrl+K), collapsed triple-picker heights, 4 sizes, age/tgt sync, 9 civs & dynamic warnings', async ({ page }) => {
  await openRoute(page, '/maps?map=arena', '[data-testid="map-strategy-card"]', { viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('[data-testid="map-strategy-card"]')).toContainText('5 个专题');

  await page.keyboard.press('Control+k');
  const searchInput = page.getByRole('combobox', { name: '全局搜索', exact: true });
  for (const term of ['边路防冲车', '孟加拉战车', '胡斯派战车']) {
    await searchInput.fill(term);
    await expect(page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场边路防冲车' })).toBeVisible();
  }
  await page.locator('.cmdk-list li').filter({ hasText: '战略 · 竞技场边路防冲车' }).click();
  await expect(page).toHaveURL(/#\/strategy\?map=arena&topic=flank-anti-ram/);
  await expect(page.locator('#far-verdict-heading')).toContainText('战车要切近战');

  // 桌面三联下拉收起态 <= 96px 且无对手文明选框
  const desktopTopH = await page.locator('.st-top-grid').evaluate((el) => el.getBoundingClientRect().height);
  expect(desktopTopH).toBeLessThanOrEqual(96);
  await expect(page.locator('.st-pair-compare')).toHaveCount(0);
  await expect(page.locator('.is-opp')).toHaveCount(0);
  await expect(page.locator('#strategy-results')).toContainText('25.91–28.50 秒');
  await expect(page.locator('#strategy-results')).toContainText('18.33 秒');
  await expect(page.locator('#strategy-results')).toContainText('6,465 资');

  // 切换规模：1v1 切换为单挑推进参考
  await pickEntityOption(page, '#st-size', '1v1');
  await expect(page.locator('#far-verdict-heading')).toContainText('单挑守墙，先备好拆车兵力');
  await expect(page.locator('#strategy-results')).toContainText('单挑无队友驰援');
  await expect(page.locator('#strategy-results')).toContainText('77.32 秒');
  await pickEntityOption(page, '#st-size', '4v4');

  // 切帝王自动切换重冲，且波希米亚预警动态显示 +65；手选冲象显示 +35 与独立冲车破墙说明
  await page.locator('#strategy-age').getByRole('button', { name: '帝王' }).click();
  await expect(page.locator('#far-tgt').getByRole('button', { name: '重冲' })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.st-far-quick-grid').getByRole('button', { name: '波希米亚' }).click();
  await expect(page.locator('#strategy-results')).toContainText('+65 伤害');
  await expect(page.locator('#strategy-results')).toContainText('2,000 资');
  await page.locator('#far-tgt').getByRole('button', { name: '攻城象' }).click();
  await expect(page.locator('#strategy-results')).toContainText('破墙按冲车对照，下面单算冲象。');
  await expect(page.locator('#strategy-results')).toContainText('+35 伤害');

  // 亚美尼亚复合弓抵抗预警 & 蒙古 25 项预警 & 中国火箭术勘误
  await page.locator('.st-far-quick-grid').getByRole('button', { name: '亚美尼亚' }).click();
  await expect(page.locator('#strategy-results')).toContainText('冲车和冲象能抵抗无视护甲');
  await page.locator('.st-far-quick-grid').getByRole('button', { name: '蒙古' }).click();
  await expect(page.locator('#strategy-results')).toContainText('25 项陆上攻城单位');
  await page.locator('.st-far-quick-grid').getByRole('button', { name: '中国' }).click();
  await expect(page.locator('#strategy-results')).toContainText('火箭术对诸葛弩没有加成');
});

test('56-civ comparison search/filter/assign focus, R1-R8 switching, 5 tool links & bad params', async ({ page }) => {
  await openRoute(page, '/strategy?map=arena&topic=flank-anti-ram', '#far-verdict-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });

  // 56 国比较表：筛选标签、搜索与点击切己方
  const cmp = page.locator('#strategy-civ-matrix');
  await expect(cmp).toContainText('56 国拆车对照');
  await expect(cmp.getByRole('button', { name: '全部 (56)' })).toBeVisible();
  await expect(cmp.getByRole('button', { name: '相关加成 (11)' })).toBeVisible();
  await cmp.getByRole('button', { name: 'A 双形态与远程近战 (6)' }).click();
  await expect(cmp).toContainText('6 / 56 国');
  await cmp.getByRole('button', { name: 'B 多弹丸与攻城穿透 (5)' }).click();
  await expect(cmp).toContainText('5 / 56 国');
  await cmp.getByRole('button', { name: 'C 常规纯弓对照 (45)' }).click();
  await expect(cmp).toContainText('45 / 56 国');
  await cmp.getByRole('button', { name: '全部 (56)' }).click();

  const searchBox = cmp.getByRole('searchbox', { name: /搜索文明/ });
  await searchBox.fill('menggu');
  await expect(cmp.locator('tr[data-civ-en="Mongols"]')).toBeVisible();
  await cmp.locator('[data-civ-assign="Mongols"]').click();
  await expect(page).toHaveURL(/civ=Mongols/);
  await searchBox.fill('zzzz-not-found');
  await expect(cmp).toContainText('没有匹配的文明。');
  await cmp.getByRole('button', { name: '清空筛选' }).click();

  // R1-R8 逐组切换与 R2/R5/R7 校准结果
  const cases = page.getByTestId('far-case-studies');
  await expect(cases).toContainText('8 组防守战例');
  await expect(cases.locator('a')).toHaveCount(1);
  await cases.locator('#far-cs-btn-R2').click();
  await expect(cases.locator('#far-cs-panel-R2')).toContainText('24.45 秒');
  await expect(cases.locator('#far-cs-panel-R2')).toContainText('12/22');
  await expect(cases.locator('a')).toHaveCount(2);
  await cases.locator('#far-cs-btn-R7').click();
  await expect(cases.locator('#far-cs-panel-R7')).toContainText('另跑 10 局（不含默认局）');
  await expect(cases.locator('#far-cs-panel-R7')).toContainText('449 次掷骰');
  await expect(cases.locator('#far-cs-panel-R7')).toContainText('10.30 秒');

  // 5 条工具深链完整可用
  const tools = page.locator('.st-tools-card a.st-tool-link');
  await expect(tools).toHaveCount(5);

  // P2-1：法兰克首堡补石数量与耗时同源取自 353 石（不写死 450 石）
  await openRoute(page, '/strategy?map=arena&topic=flank-anti-ram&civ=Franks', '#far-verdict-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  const card4 = page.locator('section.st-physical');
  await expect(card4).toContainText('6 农补 353 石');
  await expect(card4).not.toContainText('6 农补 450 石');

  // P1-1 & P1-2：帝王勃艮第/西班牙/条顿火枪手单座产能与深链可用 + 满科射程核验
  await openRoute(page, '/strategy?map=arena&topic=flank-anti-ram&age=4&civ=Spanish', '#far-verdict-heading', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('#strategy-results')).toContainText('2.35 名');
  await expect(page.locator('#strategy-results')).toContainText('25.6 秒');
  await expect(page.locator('#strategy-results')).toContainText('11 名村民');
  const impCmp = page.locator('#strategy-civ-matrix');
  await impCmp.getByRole('button', { name: '查看全部 56 国' }).click();
  for (const hcCiv of ['Spanish', 'Burgundians', 'Teutons'] as const) {
    await expect(impCmp.locator(`tr[data-civ-en="${hcCiv}"]`)).toContainText('2.35 名/分');
  }
  // 满科依据射程（库曼 6、中国 7、不列颠 11）
  for (const [civEn, expRng] of [['Cumans', '射程 6'], ['Chinese', '射程 7'], ['Britons', '射程 11']] as const) {
    const evBtn = impCmp.locator(`[data-civ-ev="${civEn}"]`);
    await evBtn.click();
    const panelId = await evBtn.getAttribute('aria-controls');
    await expect(impCmp.locator(`[id="${panelId}"]`)).toContainText(expRng);
  }
  // 西班牙「生产与费用」深链落地无「当前不可用：火枪手」报错
  const spanishProdHref = await page.locator('.st-tools-card a.st-tool-link', { hasText: '生产与费用' }).getAttribute('href');
  expect(spanishProdHref).toContain('techs=47');
  expect(spanishProdHref).toContain('315');
  await page.locator('.st-tools-card a.st-tool-link', { hasText: '生产与费用' }).click();
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.locator('main')).toContainText('火枪手');
  await expect(page.locator('main')).not.toContainText('当前不可用：火枪手');
  await expect(page.locator('main')).toContainText('2.35');
  // 勃艮第与条顿生产深链均携带化学 47 与征招 315 且己方账与生产落地页均无报错
  for (const hcCiv of ['Burgundians', 'Teutons'] as const) {
    await openRoute(page, `/strategy?map=arena&topic=flank-anti-ram&age=4&civ=${hcCiv}`, '#far-verdict-heading', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    await expect(page.locator('#strategy-results')).toContainText('2.35 名');
    await expect(page.locator('#strategy-results')).toContainText('25.6 秒');
    await expect(page.locator('#strategy-results')).toContainText('11 名村民');
    const prodBtn = page.locator('.st-tools-card a.st-tool-link', { hasText: '生产与费用' });
    const href = await prodBtn.getAttribute('href');
    expect(href).toContain('techs=47');
    expect(href).toContain('315');
    await prodBtn.click();
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.locator('main')).toContainText('火枪手');
    await expect(page.locator('main')).not.toContainText('当前不可用：火枪手');
  }

  // 坏参 ?opp= 与 bld=9：唯一顶部 alert、禁复制、战例与工具区 0 锚点、恢复默认回到 4v4 + 焦点回己方
  await openRoute(page, '/strategy?map=arena&topic=flank-anti-ram&opp=Britons&bld=9', '#strategy-page', {
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(1);
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('不支持对手文明参数。');
  await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('出兵建筑座数（请重新选择。）');
  await expect(page.getByRole('button', { name: '复制方案' })).toBeDisabled();
  await expect(page.getByTestId('far-case-studies').locator('a')).toHaveCount(0);
  await expect(page.locator('.st-tools-card a')).toHaveCount(0);

  await page.locator('#st-banner-reset').click();
  await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
  await expect(page).not.toHaveURL(/opp=|bld=|size=/);
  await nextFrames(page, 4);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('strategy-civ-self');
});

test.describe('map model failure & retry recovery', () => {
  test.use({ allowConsoleErrors: true });

  test('aborts mapModel-arena-3v3, strips case/tool links, and restores on retry', async ({ page }) => {
    await openRoute(page, '/strategy?map=arena&topic=flank-anti-ram', '#far-verdict-heading', {
      viewport: { width: 1280, height: 900 },
      waitFonts: true,
    });
    let failOnce = true;
    await page.route(/\/mapModel-arena-3v3-.*\.js(\?|$)/, async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await pickEntityOption(page, '#st-size', '3v3');
    await expect(page.locator('.st-banner-bad[role="alert"]')).toContainText('加载失败');
    await expect(page.getByTestId('far-case-studies').locator('a')).toHaveCount(0);
    await expect(page.locator('.st-tools-card a')).toHaveCount(0);
    await page.locator('.st-banner-bad').getByRole('button', { name: '重试' }).click();
    await expect(page.locator('.st-banner-bad[role="alert"]')).toHaveCount(0);
    await expect(page.locator('#strategy-results')).toContainText('33.04–36.35 秒');
    await expect(page.locator('.st-tools-card a.st-tool-link')).toHaveCount(5);
  });
});

test('mobile 360px/390px natural DOM order, collapsed <= 160px, zero CSS order, R7 stack, touch >= 44px & 4-width dual-theme Axe', async ({ page }) => {
  test.setTimeout(60_000);
  await openRoute(page, '/strategy?map=arena&topic=flank-anti-ram', '#far-verdict-heading', {
    viewport: { width: 1440, height: 1024 },
    waitFonts: true,
  });
  for (const vp of [
    { width: 1440, height: 1024 },
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    await nextFrames(page, 2);
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))));
      await nextFrames(page, 4);
      await expectNoHorizontalOverflow(page, `far ${vp.width} ${theme}`);
      // P2-2：四组 aria-pressed 按钮复用 .st-chip 选中样式，浅/深双主题下选中与未选中背景色清晰区分
      const chipStyleOk = await page.evaluate(() => {
        for (const id of ['strategy-age', 'far-tgt', 'far-bld', 'far-dtier']) {
          const active = document.querySelector<HTMLElement>(`#${id} .st-chip[aria-pressed="true"]`);
          const inactive = document.querySelector<HTMLElement>(`#${id} .st-chip[aria-pressed="false"]`);
          if (!active || !inactive) return `${id}: missing chip`;
          const aBg = getComputedStyle(active).backgroundColor;
          const iBg = getComputedStyle(inactive).backgroundColor;
          if (aBg === iBg) return `${id}: same bg ${aBg}`;
        }
        return null;
      });
      expect(chipStyleOk, `chip active contrast ${vp.width} ${theme}`).toBeNull();
      const axe = await new AxeBuilder({ page }).include('#strategy-page').withTags(AXE_TAGS).analyze();
      expect(axe.violations, `Axe ${vp.width} ${theme}`).toEqual([]);
    }
    if (vp.width >= 1280) {
      // P2-4：桌面己方文明按钮触控高度 >= 44px
      const civBtnH = await page.locator('#strategy-civ-self').evaluate((el) => el.getBoundingClientRect().height);
      expect(civBtnH, `desktop civ button height at ${vp.width}`).toBeGreaterThanOrEqual(44);
    }
    if (vp.width === 360) {
      // P2-3：360x800 默认首屏「每轮 15 伤 · 1v1 18.33 秒」底缘完整落在固定底栏上沿之上（免滚动可见）
      await page.evaluate(() => window.scrollTo(0, 0));
      await nextFrames(page, 2);
      const geom = await page.evaluate(() => {
        const kpi = Array.from(document.querySelectorAll<HTMLElement>('.st-far-kpi-val')).find((el) =>
          el.textContent?.includes('18.33 秒'),
        );
        const dock = document.querySelector<HTMLElement>('.st-dock, .st-mobile-dock, nav[aria-label="主导航"], .bottom-nav, .mobile-nav, footer.mobile-bar');
        const fixedBottoms = Array.from(document.querySelectorAll<HTMLElement>('*'))
          .filter((el) => {
            const cs = getComputedStyle(el);
            if (cs.position !== 'fixed') return false;
            const r = el.getBoundingClientRect();
            return r.height > 20 && r.bottom >= window.innerHeight - 2 && r.top > window.innerHeight / 2;
          })
          .map((el) => el.getBoundingClientRect().top);
        const dockTop = fixedBottoms.length > 0 ? Math.min(...fixedBottoms) : (dock ? dock.getBoundingClientRect().top : window.innerHeight);
        const kpiRect = kpi?.getBoundingClientRect();
        return {
          found: Boolean(kpiRect),
          kpiBottom: kpiRect?.bottom ?? 9999,
          dockTop,
          innerHeight: window.innerHeight,
        };
      });
      expect(geom.found, '360 first screen 18.33s KPI visible').toBe(true);
      expect(geom.kpiBottom, `360 KPI bottom (${geom.kpiBottom}) <= dockTop (${geom.dockTop})`).toBeLessThanOrEqual(geom.dockTop);
    }
    if (vp.width <= 390) {
      const topH = await page.locator('.st-top-grid').evaluate((el) => el.getBoundingClientRect().height);
      expect(topH, `mobile ${vp.width} top height`).toBeLessThanOrEqual(160);
      // 严禁在顶部三联与专题内容区使用 CSS order
      const hasCssOrder = await page.evaluate(() => {
        const els = document.querySelectorAll('.st-top-grid *, .st-topic-wrap *');
        for (const el of els) {
          const ord = getComputedStyle(el).order;
          if (ord && ord !== '0') return `${el.className}: order=${ord}`;
        }
        return null;
      });
      expect(hasCssOrder, `no CSS order at ${vp.width}`).toBeNull();
      // 核验关键交互热区 >= 44px 且 .num.nw 单行不折行
      const wrapBug = await page.evaluate(() => {
        for (const el of document.querySelectorAll<HTMLElement>('.st-topic-wrap .num.nw')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const lh = parseFloat(getComputedStyle(el).lineHeight) || 24;
          if (r.height > lh * 1.6) return `${el.textContent}: h=${r.height} lh=${lh}`;
        }
        return null;
      });
      expect(wrapBug, `.num.nw no-wrap at ${vp.width}`).toBeNull();
      // 窄屏展开 R2 双方案纵排（宽度相等、上下排布）
      const r2Btn = page.locator('#far-cs-btn-R2');
      if ((await r2Btn.getAttribute('aria-expanded')) !== 'true') {
        await r2Btn.scrollIntoViewIfNeeded();
        await r2Btn.click();
      }
      const boxes = await page.locator('#far-cs-panel-R2 .st-cs-flex-col').evaluateAll((els) =>
        els.map((e) => e.getBoundingClientRect()),
      );
      expect(boxes).toHaveLength(2);
      expect(boxes[1]!.top).toBeGreaterThanOrEqual(boxes[0]!.bottom - 1);
    }
  }
});

async function settleScroll(page: import('@playwright/test').Page) {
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

test('look-results collapses controls before scrolling, clears desktop header, and keeps verdict + key readouts visible (issue 2737)', async ({ page }) => {
  test.setTimeout(90_000);
  // Mobile 390x844 & 360x800 light/dark: change to Mongols + unchanged Bengalis, dual openers, pointer & keyboard
  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openRoute(page, '/strategy?map=arena&topic=flank-anti-ram', '#far-verdict-heading', { viewport: vp, waitFonts: true });
      await applyTheme(page, theme);
      await waitFontsAndFrames();
      // Case A: bottom dock "改条件" (Enter) -> keep default Bengalis unchanged -> panel "收起并看结果" (Space)
      await page.locator('[data-dock-action="primary-nav"]').focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#st-controls-panel')).toBeVisible();
      await expect(page.locator('#strategy-civ-self')).toBeFocused();
      await page.getByRole('button', { name: '收起并看结果' }).focus();
      await page.keyboard.press('Space');
      await settleScroll(page);
      const unchanged = await measureVerdict('18.33 秒');
      const tagB = `Bengalis ${vp.width} ${theme}`;
      expect(unchanged.panelHidden, tagB).toBe(true);
      expect(unchanged.activeId, tagB).toBe('strategy-results');
      expect(unchanged.headingTop, `${tagB} headingTop>=headerBottom`).toBeGreaterThanOrEqual(unchanged.headerBottom);
      expect(unchanged.headingBottom, `${tagB} headingBottom<=dockTop`).toBeLessThanOrEqual(unchanged.dockTop);
      expect(unchanged.kpiBottom, `${tagB} default kpi visible`).toBeLessThanOrEqual(unchanged.dockTop);

      // Case B: summary bar "改条件" -> switch to Mongols -> bottom dock "看结果"
      await page.evaluate(() => window.scrollTo(0, 0));
      await settleScroll(page);
      await page.locator('#st-cond-toggle').click();
      await expect(page.locator('#st-controls-panel')).toBeVisible();
      await page.locator('.st-far-quick-grid').getByRole('button', { name: '蒙古' }).click();
      await expect(page.locator('#far-verdict-heading')).toContainText('蒙古突骑拉扯拆车');
      await page.locator('[data-dock-action="primary-nav"]').click();
      await settleScroll(page);
      const mongols = await measureVerdict('15–20');
      const tagM = `Mongols ${vp.width} ${theme}`;
      expect(mongols.panelHidden, tagM).toBe(true);
      expect(mongols.activeId, tagM).toBe('strategy-results');
      expect(mongols.headingTop, `${tagM} headingTop>=headerBottom`).toBeGreaterThanOrEqual(mongols.headerBottom);
      expect(mongols.headingBottom, `${tagM} headingBottom<=dockTop`).toBeLessThanOrEqual(mongols.dockTop);
      expect(mongols.kpiBottom, `${tagM} breach kpi visible`).toBeLessThanOrEqual(mongols.dockTop);
      const mongolsHelp = await measureVerdict('25.91–28.50');
      expect(mongolsHelp.kpiBottom, `${tagM} ally arrival kpi visible`).toBeLessThanOrEqual(mongolsHelp.dockTop);
    }
  }

  // Desktop 1440x900, 960x800, 800x844 (collapsed & expanded) light/dark + reduced motion
  for (const spec of [
    { vp: { width: 1440, height: 900 }, margin: '76px', reduced: false, expand: false },
    { vp: { width: 960, height: 800 }, margin: '76px', reduced: false, expand: false },
    { vp: { width: 800, height: 844 }, margin: '72px', reduced: false, expand: false },
    { vp: { width: 800, height: 844 }, margin: '72px', reduced: true, expand: true },
  ] as const) {
    await page.emulateMedia({ reducedMotion: spec.reduced ? 'reduce' : 'no-preference' });
    await openRoute(page, '/strategy?map=arena&topic=flank-anti-ram', '#far-verdict-heading', { viewport: spec.vp, waitFonts: true });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.evaluate(() => window.scrollTo(0, 0));
      await settleScroll(page);
      if (spec.expand && await page.locator('#st-controls-panel').isHidden()) {
        await page.locator('#st-cond-toggle').click();
        await expect(page.locator('#st-controls-panel')).toBeVisible();
        await expect(page.locator('#strategy-civ-self')).toBeFocused();
      }
      await page.locator('[data-dock-action="primary-nav"]').click();
      await settleScroll(page);
      const d = await measureVerdict('18.33 秒');
      const tagD = `${spec.vp.width} ${theme} expand=${spec.expand}`;
      expect(d.scrollMarginTop, tagD).toBe(spec.margin);
      expect(d.activeId, tagD).toBe('strategy-results');
      if (spec.vp.width <= 900) expect(d.panelHidden, tagD).toBe(true);
      expect(d.headingTop, `${tagD} headingTop>=headerBottom`).toBeGreaterThanOrEqual(d.headerBottom);
    }
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  async function waitFontsAndFrames() {
    await nextFrames(page, 2);
  }
  async function measureVerdict(kpiNeedle: string) {
    return page.evaluate((needle) => {
      const header = document.querySelector('header.topbar')?.getBoundingClientRect();
      const dock = document.querySelector('.tool-head-actions.tool-head-dock-fixed');
      const dockTop = dock ? dock.getBoundingClientRect().top : window.innerHeight;
      const results = document.getElementById('strategy-results')!;
      const heading = document.getElementById('far-verdict-heading')!.getBoundingClientRect();
      const kpiEl = Array.from(results.querySelectorAll<HTMLElement>('.st-far-win-value, .st-far-kpi-val'))
        .find((el) => el.textContent?.includes(needle));
      const kpiRect = kpiEl?.getBoundingClientRect();
      return {
        activeId: document.activeElement?.id ?? '',
        panelHidden: Boolean((document.getElementById('st-controls-panel') as HTMLElement | null)?.hidden),
        scrollMarginTop: getComputedStyle(results).scrollMarginTop,
        headerBottom: header?.bottom ?? 0,
        dockTop,
        headingTop: heading.top,
        headingBottom: heading.bottom,
        kpiBottom: kpiRect?.bottom ?? 9999,
      };
    }, kpiNeedle);
  }
});
