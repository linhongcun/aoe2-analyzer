/**
 * Focused E2E checks for the 9 atomic dashboards (issue 2643):
 * 1) Static share page <base> menu clicks (desktop + 390px drawer) & root hash routes regression.
 * 2) Network isolation & fault-tolerant degradation (team-bonuses bonusUsage, gold-and-cost trees & relicIncome).
 * 3) POP single-positioning stability (activeElement stays on origin row link).
 * 4) Responsive dual-theme Axe & 360px touch-target hygiene.
 */
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test } from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('static share pages with <base> navigate via menus & 390px drawer without 404 or burger focus steal', async ({ page }) => {
  // Root page slashless legacy routes must not be hijacked by static_pages boot
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#civs');
  await expect(page.locator('#grid .card')).toHaveCount(56);
  await page.goto('./#unit/569');
  await expect(page.locator('#unit h1')).toContainText('游侠');
  await page.goto('./#dashboard?tab=economy&farms=24');
  await expect(page).toHaveURL(/#\/dashboards\/gathering\?farms=24$/);

  // Secondary static page /dashboards/gathering/ with <base="../../"> preserves outer query and anchor; router drops duplicate hc
  await page.goto('./dashboards/gathering/?hc=0&hc=1#dash-econ-farm');
  await expect(page.locator('#dash-econ-farm')).toBeVisible();
  expect(new URL(page.url()).search).toBe('?hc=0&hc=1');
  await expect(page).toHaveURL(/#\/dashboards\/gathering#dash-econ-farm$/);
  await expect(page.locator('.dash-fallback-banner')).toBeVisible();

  // Desktop ToolsMenu click from <base="../../"> page
  await page.locator('header.topbar button[aria-controls="tools-menu"]').click();
  await page.locator('#tools-menu a[data-t="market"]').click();
  await expect(page).toHaveURL(/#\/market$/);
  await expect(page.locator('.market-page h1')).toBeVisible();

  // First-level static page /market/ WikiMenu click
  await page.goto('./market/');
  await expect(page.locator('.market-page')).toBeVisible();
  await page.locator('header.topbar button[aria-controls="wiki-menu"]').click();
  await page.locator('#wiki-menu a[data-t="civs"]').click();
  await expect(page).toHaveURL(/#\/civs$/);
  await expect(page.locator('#grid .card')).toHaveCount(56);

  // Bare anchor on legacy /dashboard/ static page
  await page.goto('./dashboard/?tab=economy#dash-econ-woodline');
  await expect(page.locator('#dash-econ-woodline')).toBeVisible();
  await expect(page).toHaveURL(/#\/dashboards\/gathering#dash-econ-woodline$/);

  // 390px mobile drawer click from <base="../../"> page moves focus to H1 (not .burger)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./dashboards/gathering/');
  await expect(page.locator('#dashboard-title')).toBeVisible();
  await page.locator('button.burger').click();
  await page.locator('#tools-economy').click();
  await page.locator('#main-navigation a[data-t="market"]').click();
  await expect(page).toHaveURL(/#\/market$/);
  await expect(page.locator('.market-page h1')).toBeVisible();
  await expect(page.locator('button.burger')).not.toBeFocused();
});

test('objective boards isolate civ_evaluation JSON requests', async ({ page }) => {
  const evalHits: string[] = [];
  page.on('request', (req) => {
    if (/civ_evaluation[^/]*\.json/.test(req.url())) evalHits.push(req.url());
  });
  for (const slug of ['ceilings', 'early-unlocks', 'team-bonuses', 'breakpoints', 'mechanisms', 'gathering', 'gold-and-cost', 'eco-benchmarks']) {
    await page.goto(`./#/dashboards/${slug}`);
    await expect(page.locator('#dashboard')).toBeVisible();
  }
  expect(evalHits).toEqual([]);
});

test.describe('objective board chunk-abort degradation', () => {
  test.use({ allowConsoleErrors: true });

  test('gold-and-cost degrades trees and relicIncome independently without hiding trade mechanics', async ({ page }) => {
    let failTrees = true;
    await page.route(/\/assets\/trees-[^/]+\.js$/, (route) => (failTrees ? route.abort() : route.continue()));
    await page.goto('./#/dashboards/gold-and-cost');
    const trade = page.locator('#dash-econ-trade');
    const caravanRow = trade.locator('tbody tr[data-trade-mechanic-id="tech-48"]');
    await expect(trade.locator('tbody tr')).toHaveCount(7);
    await expect(caravanRow).toContainText('可研究文明暂未核实');
    failTrees = false;
    await trade.getByRole('button', { name: '重试科技树' }).click();
    await expect(caravanRow).toContainText('56/56 国可研究（含瓦兰吉人）');
  });

  test('gold-and-cost keeps non-trade passive list and trade mechanics when relicIncome aborts', async ({ page }) => {
    await page.route(/\/assets\/relicIncome-[^/]+\.js$/, (route) => route.abort());
    await page.goto('./#/dashboards/gold-and-cost');
    await expect(page.locator('#dash-econ-relic')).toContainText('重新加载');
    await expect(page.locator('#dash-econ-passive-gold [data-passive-gold-key]')).toHaveCount(4);
    await expect(page.locator('#dash-econ-trade tbody tr')).toHaveCount(7);
  });

  test('team-bonuses renders 56 civs when bonusUsage aborts and retries locally', async ({ page }) => {
    let failBonus = true;
    await page.route(/\/assets\/bonusUsage-[^/]+\.js$/, (route) => (failBonus ? route.abort() : route.continue()));
    await page.goto('./#/dashboards/team-bonuses');
    await expect(page.locator('.combat-team-card')).toHaveCount(12);
    await expect(page.locator('.combat-team-card .combat-level-pill').first()).toContainText('计入状态暂不可用');
    failBonus = false;
    await page.getByRole('button', { name: '重试计入状态' }).click();
    await expect(page.locator('.combat-team-card .combat-level-pill').first()).toContainText(/已计入|部分计入|仅文本/);
    await page.getByRole('button', { name: /团战商路 3/ }).click();
    await expect(page.locator('.combat-team-card')).toHaveCount(3);
  });
});

test('POP single-positioning keeps origin row link focused after returning from sandbox', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/dashboards/gathering#dash-econ-farm');
  await expect(page.locator('#dash-econ-farm-title')).toBeFocused();
  await page.getByTestId('econ-phys-farm-expand').click();
  await expect(page.getByTestId('econ-phys-farm-board').locator('.econ-phys-row')).toHaveCount(55);

  const link = page.getByTestId('econ-phys-farm-row-Khmer').locator('a.econ-phys-link');
  await link.click();
  await expect(page).toHaveURL(/#\/sandbox\?v=1&civ=Khmer/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/dashboards\/gathering#dash-econ-farm$/);
  await expect(page.getByTestId('econ-phys-farm-board').locator('.econ-phys-row')).toHaveCount(55);
  await expect(page.getByTestId('econ-phys-farm-row-Khmer').locator('a.econ-phys-link')).toBeFocused();
  // Ensure 80ms anchor timer does not steal focus back to heading
  await page.waitForTimeout(250);
  await expect(page.getByTestId('econ-phys-farm-row-Khmer').locator('a.econ-phys-link')).toBeFocused();
});

test('responsive dual-theme Axe and 360px hygiene on team-bonuses & gold-and-cost', async ({ page }) => {
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize(vp);
      for (const route of ['/dashboards/team-bonuses', '/dashboards/gold-and-cost'] as const) {
        await page.goto(`./#${route}`);
        await applyTheme(page, theme);
        await expect(page.locator('#dashboard')).toBeVisible();
        await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
        await expectNoHorizontalOverflow(page, `${route} ${theme}@${vp.width}`);
        await expectNoWrappedNums(page, '#dashboard', `${route} ${theme}@${vp.width}`);
        if (vp.width !== 360 && ((vp.width === 1280 && theme === 'light') || (vp.width === 390 && theme === 'dark'))) {
          await expectAxeClean(page, { include: '#dashboard', tags: AXE_TAGS, label: `${route} ${theme}@${vp.width}` });
        }
      }
    }
  }
});

test('R1 regressions: legacy naval conflict single-replace, state preservation, active farm toggle, and 360px scopeBrief', async ({ page }) => {
  // P1-1: Cold-open legacy windows with land param + #dash-naval does exactly 1 replaceState, stays on land, drops anchor, shows notice
  await page.addInitScript(() => {
    const w = window as unknown as { __dashReplaces?: string[] };
    w.__dashReplaces = [];
    const orig = history.replaceState.bind(history);
    history.replaceState = function (state: unknown, title: string, url?: string | URL | null) {
      if (url != null && String(url) !== '') w.__dashReplaces!.push(String(url));
      return orig(state, title, url);
    };
  });
  await page.goto('./');
  const rootUrl = page.url().split('#')[0]!;
  for (const [legacyQuery, expectedHash] of [
    ['?tab=windows&span=24#dash-naval', '#/dashboards/civ-model?span=24'],
    ['?tab=windows&scope=all#dash-naval', '#/dashboards/civ-model?scope=all'],
  ] as const) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('about:blank');
    await page.goto(`${rootUrl}#/dashboard${legacyQuery}`);
    await expect(page.locator('#dashboard .dash-fallback-banner')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${expectedHash.replace(/[?#]/g, '\\$&')}$`));
    await page.waitForTimeout(150);
    const replaces = await page.evaluate(() => (window as unknown as { __dashReplaces?: string[] }).__dashReplaces ?? []);
    expect(replaces, legacyQuery).toHaveLength(1);
    expect(new URL(page.url()).hash, legacyQuery).toBe(expectedHash);
  }

  // P2-1: Legacy redirect preserves non-conflicting location.state fields alongside focusSection
  await page.goto('./#/civs');
  await expect(page.locator('#grid .card')).toHaveCount(56);
  await page.evaluate(() => {
    window.history.replaceState(
      { usr: { focusSection: 'dash-econ-a2', fromMarker: 'keep-me' }, key: 'legacy-r1', idx: 0 },
      '',
      './#/dashboard?tab=economy',
    );
  });
  await page.reload();
  await expect(page).toHaveURL(/#\/dashboards\/gold-and-cost\?sub=resources$/);
  const usrState = await page.evaluate(() => (window.history.state as { usr?: Record<string, unknown> } | null)?.usr ?? {});
  expect(usrState.focusSection).toBe('dash-econ-a2');
  expect(usrState.fromMarker).toBe('keep-me');

  // P2-2: Farm scale & handcart segmented controls have visually distinct active styles after blur
  for (const [vp, theme] of [
    [{ width: 1280, height: 900 }, 'light'],
    [{ width: 390, height: 844 }, 'dark'],
  ] as const) {
    await page.setViewportSize(vp);
    await page.goto('./#/dashboards/gathering?farms=24&hc=1');
    await applyTheme(page, theme);
    await expect(page.locator('.econ-phys-seg')).toHaveCount(2);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    const readPair = async (groupIdx: number) => page.locator('.econ-phys-seg').nth(groupIdx).locator('button').evaluateAll((btns) => {
      const pick = (el: Element) => {
        const cs = getComputedStyle(el);
        return { checked: el.getAttribute('aria-checked'), bg: cs.backgroundColor, color: cs.color, border: cs.borderColor, fw: cs.fontWeight };
      };
      return btns.map(pick);
    });
    const scaleBtns = await readPair(0);
    const activeScale = scaleBtns.find((b) => b.checked === 'true')!;
    const inactiveScale = scaleBtns.find((b) => b.checked === 'false')!;
    expect(activeScale.bg, `scale bg ${theme}@${vp.width}`).not.toBe(inactiveScale.bg);
    expect(activeScale.color, `scale color ${theme}@${vp.width}`).not.toBe(inactiveScale.color);
    const hcBtns = await readPair(1);
    const activeHc = hcBtns.find((b) => b.checked === 'true')!;
    const inactiveHc = hcBtns.find((b) => b.checked === 'false')!;
    expect(activeHc.bg, `hc bg ${theme}@${vp.width}`).not.toBe(inactiveHc.bg);
  }

  // P2-3: 360px team-bonuses scopeBrief keeps 全 56 国 on one single line
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/dashboards/team-bonuses');
  await expect(page.locator('.dash-scope-brief')).toBeVisible();
  const scopeTops = await page.locator('.dash-scope-brief .num.nw').evaluateAll((els) => {
    const target = els.find((el) => (el.textContent ?? '').includes('56 国'));
    if (!target || !target.firstChild) return null;
    const range = document.createRange();
    range.selectNodeContents(target.firstChild);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    return rects.map((r) => Math.round(r.top));
  });
  expect(scopeTops).not.toBeNull();
  expect(new Set(scopeTops!).size).toBe(1);
});

test('civ-model keeps single win-rate disclaimer across land, naval, nogold & collapsed scope (issue 2744, issue 2780)', async ({ page }) => {
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `civ-model ${theme}@${vp.width}x${vp.height}`;
      await page.setViewportSize(vp);
      await page.goto('./#/dashboards/civ-model');
      await applyTheme(page, theme);
      await expect(page.locator('#dashboard')).toBeVisible();
      await expect(page.locator('#dashboard-title')).toHaveText('时代与缺金模型（1v1 参考）');
      const desc = page.locator('.dash-head-desc');
      await expect(desc).toHaveText('比较各时代强弱和后期缺金表现。');
      const descLineTops = await desc.evaluate((el) => {
        const node = el.firstChild;
        if (!node) return null;
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top));
      });
      expect(descLineTops, `${label} 导语节点存在`).not.toBeNull();
      expect(new Set(descLineTops!).size, `${label} 导语单行显示`).toBe(1);

      const scopeBar = page.locator('details.dash-scope-bar');
      await expect(scopeBar).toHaveAttribute('open', '');
      await expect(scopeBar.locator('.dash-scope-summary')).toBeVisible();
      await expect(scopeBar.locator('.dash-scope-summary')).toContainText('模型评分 · 1v1 无贸易启发式模型，不代表实战胜率');

      const scopeBody = scopeBar.locator('.dash-scope-body');
      await expect(scopeBody).toBeVisible();
      await expect(scopeBody).toContainText('按陆战 7 类、海战 6 类能力给 56 国打 0–10 分，反映面板与科技树覆盖度，不适用于团战商路对局。');
      await expect(scopeBody).not.toContainText('不代表实战胜率');

      const countDisclaimer = () =>
        page.locator('#dashboard').evaluate((el) => (el.textContent ?? '').split('不代表实战胜率').length - 1);

      expect(await countDisclaimer(), `${label} 陆战展开`).toBe(1);
      await expect(page.locator('#dash-age-windows .dash-warning-strip')).toContainText('封建时代攻城与僧侣尚未解锁');
      await expect(page.locator('#dash-age-windows .dash-warning-strip')).not.toContainText('模型评分，不代表实战胜率。');

      await scopeBar.locator('.dash-scope-summary').click();
      await expect(scopeBar).not.toHaveAttribute('open');
      expect(await countDisclaimer(), `${label} 陆战收起`).toBe(1);
      await scopeBar.locator('.dash-scope-summary').click();
      await expect(scopeBar).toHaveAttribute('open', '');

      await expectNoHorizontalOverflow(page, label);
      await expectNoWrappedNums(page, '#dashboard', label);
    }
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  for (const [route, stripSel, expectedRule] of [
    ['/dashboards/civ-model?theater=naval', '#dash-naval .dash-info-strip', '海战主力需要黄金'],
    ['/dashboards/civ-model?sub=nogold', '#dash-scissors .dash-warning-strip', '落差 = 缺金均分 − 有金均分'],
  ] as const) {
    await page.goto(`./#${route}`);
    await expect(page.locator(stripSel)).toContainText(expectedRule);
    await expect(page.locator(stripSel)).not.toContainText('模型评分，不代表实战胜率。');
    const hits = await page.locator('#dashboard').evaluate((el) => (el.textContent ?? '').split('不代表实战胜率').length - 1);
    expect(hits, route).toBe(1);
  }
});
