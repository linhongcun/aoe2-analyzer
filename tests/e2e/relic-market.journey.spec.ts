/**
 * Relic & Market journey: production relic lazy-load gating & corrupt/network retry recovery
 * (Issue 2171 / 2188), standalone /relic-income presets/civs/atheism/grand-trunk-road/retry (Issue 2249),
 * and /market trading/dual-plan/merged card (Issue 2249 / 2367).
 */
import type { MarketOrder, MarketPlan } from '../../src/domain/market';
import { dockButton, measureCalcDock, scrollToDocumentTop, settleCalcDock, waitForScrollSettled } from './calcDock';
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectResponsiveClean, expectUnobscured44Targets, openRoute, pickCiv, test, withIsolatedPage, type Page } from './helpers/journey';
import { marketHash, PROD_AXE_TAGS, RELIC_CHUNK_RE, relicIncomeHash, routeRelicOutcomes, verifyMarketLedgerMobileLayout } from './helpers/production';

const PROD_RELIC_SAMPLE = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1&sup=1&relics=4';
const marketStock = (patch: Partial<MarketPlan['stock']> = {}): MarketPlan['stock'] => ({ Food: '0', Wood: '0', Gold: '0', Stone: '200', ...patch });
const sellOrders = (resource: MarketOrder['resource'], lots: string): MarketOrder[] => [{ resource, direction: 'sell', lots }];
const buyGoldHash = (gold: string) => marketHash({ stock: marketStock({ Gold: gold }) }, {});
const nextEntries = (page: Page) => page.locator('.market-next-compare > .market-next');
const marketJumpSelectors = { title: '#market-compare-title', critical: '[data-market-critical="next-compare"]', scope: '.market-compare' };

test('production relic chunk fail/corrupt retry recovery & stale navigation isolation', async ({ browser }) => {
  // 1. Network abort -> error state with panel/summary retry -> retry succeeds -> 21 villagers
  await withIsolatedPage(
    browser,
    async (p1) => {
      const tracker1 = await routeRelicOutcomes(p1, ['fail', 'success']);
      await p1.goto(`./#${PROD_RELIC_SAMPLE}`);
      await expect(p1.getByTestId('supply-relic-pending')).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
      await expect(p1.getByTestId('production-total')).toHaveCount(0);
      await p1.locator('[data-relic-retry="panel"]').first().click();
      await expect(p1.getByTestId('production-total')).toHaveText('合计 21 人', { timeout: 15_000 });
      expect(tracker1.count()).toBeGreaterThanOrEqual(2);
    },
    { width: 1280, height: 900 },
    { ignoreConsole: /ERR_FAILED|Failed to load resource/ },
  );

  // 2. Corrupt module payload -> validation failure -> summary retry succeeds -> 21 villagers
  await withIsolatedPage(browser, async (p2) => {
    const tracker2 = await routeRelicOutcomes(p2, ['invalid', 'success']);
    await p2.goto(`./#${PROD_RELIC_SAMPLE}`);
    await expect(p2.getByTestId('supply-relic-pending')).toHaveAttribute('data-state', 'error', { timeout: 15_000 });
    await expect(p2.getByTestId('production-total')).toHaveCount(0);
    await p2.locator('[data-relic-retry="summary"]').first().click();
    await expect(p2.getByTestId('production-total')).toHaveText('合计 21 人', { timeout: 15_000 });
    expect(tracker2.count()).toBeGreaterThanOrEqual(2);
  });
});

test('standalone /relic-income: quick buttons, validation, civ bonuses, atheism pause & trunk-road conflict', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/relic-income', '[data-testid="relic-rate-Gold"]', { viewport: { width: 390, height: 844 } });
  await expect(page.getByRole('button', { name: '1 件', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('2');
  await expect(page.getByRole('button', { name: '2 件', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('60 金／游戏分钟');

  // Invalid count pauses calculation & disables copy
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('1000001');
  await expect(page.getByRole('alert')).toContainText('输入有误，已暂停计算');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '修正输入', exact: true }).click();
  await expect(page.locator('#relic-count')).toBeFocused();
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('0');
  await expect(page.getByText('没有生效的圣物，本期无贡献。')).toBeVisible();

  // Burgundians 7.5 min food+gold + Atheism pause/resume
  await openRoute(page, relicIncomeHash('Burgundians', '2', '7.5', '100'), '[data-testid="relic-rate-Gold"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('relic-rate-Food')).toHaveText('40 食物／游戏分钟');
  await expect(page.getByTestId('relic-gap')).toHaveText('40 金');

  await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('unknown');
  await expect(page.locator('#relic-result-title')).toHaveText('黄金与食物已暂停');
  await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('none');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('60 金／游戏分钟');

  // Civ exceptions (Aztecs, Hindustanis, Lithuanians) & Grand Trunk Road conflict cleanup
  for (const [civ, count, gtr, gold] of [
    ['Aztecs', '1', '0', '39.9 金／游戏分钟'],
    ['Hindustanis', '1', '1', '33 金／游戏分钟'],
    ['Lithuanians', '5', '0', '150 金／游戏分钟'],
  ] as const) {
    await openRoute(page, relicIncomeHash(civ, count, '10', '0', 'none', gtr), '[data-testid="relic-rate-Gold"]');
    await expect(page.getByTestId('relic-rate-Gold')).toHaveText(gold);
  }
  await expect(page.getByTestId('relic-lithuanian-bonus')).toContainText('+4');

  await openRoute(page, relicIncomeHash('Hindustanis', '1', '10', '0', 'none', '1'), '[data-testid="relic-rate-Gold"]');
  await pickCiv(page, '#relic-civ', 'Franks');
  await expect(page.locator('#relic-error-grand-trunk-road')).toHaveText('当前文明无法研究大干道。');
  const trunkCheck = page.getByRole('checkbox', { name: '本方已研究大干道（仅印度斯坦）', exact: true });
  await trunkCheck.click();
  await expect(trunkCheck).toHaveCount(0);

  await expectResponsiveClean(page, { scope: 'main', widths: [360, 1280], themes: ['light', 'dark'], label: 'relic-income' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main', tags: PROD_AXE_TAGS, label: 'relic-income axe' });
});

test('/market: dual-plan comparison, A/B overwrite & undo, merged equal-plan card & bad link reset', async ({ page }) => {
  // Default identical A/B plans merge cleanly, and editing A enables overwrite + undo
  await openRoute(page, '/market', '[data-testid="market-summary-0"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('market-status-pill-0')).toBeVisible();
  await expect(page.getByRole('button', { name: '用 A 覆盖 B', exact: true })).toBeDisabled();
  await page.locator('#market-stock-a-wood').fill('1');
  await page.getByRole('button', { name: '用 A 覆盖 B', exact: true }).click();
  await expect(page.locator('#market-feedback-text')).toContainText('A 已保留，B 已被覆盖。');
  await expect(page.locator('#market-undo')).toBeFocused();
  await page.locator('#market-undo').click();
  await expect(page.locator('#market-feedback-text')).toContainText('已恢复方案 B。');

  // Divergent plans (Saracens 5% vs Britons Guilds) show distinct quotes
  await openRoute(page, marketHash({ civ: 'Saracens' }, { civ: 'Britons', guilds: true }), '[data-testid="market-summary-0"]');
  await expect(page.getByTestId('market-summary-0')).toContainText('5%');
  await expect(page.getByTestId('market-summary-1')).toBeVisible();

  // Bad state param shows alert & resets cleanly
  await openRoute(page, '/market?v=2&state=bad', '[role="alert"]');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: '重置两案', exact: true }).click();
  await expect(page.getByTestId('market-result')).toBeVisible();

  // Back to valid market for responsive + WCAG AA check
  await openRoute(page, '/market', '[data-testid="market-summary-0"]');
  await expectResponsiveClean(page, { scope: 'main', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'market' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main', tags: PROD_AXE_TAGS, label: 'market axe' });
  await expectNoHorizontalOverflow(page);

  // Confirm relic chunk is not eagerly fetched by /market
  const relicReqs: string[] = [];
  page.on('request', (req) => {
    if (RELIC_CHUNK_RE.test(req.url())) relicReqs.push(req.url());
  });
  await openRoute(page, '/market', '[data-testid="market-summary-0"]');
  expect(relicReqs).toEqual([]);
});

test('/market #2445: next-lot comparison critical copy, breakpoints, mobile edit-B landing & responsive AA', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const cases = [
    { gold: '121', conclusion: '可再买 1 组 · 刚好够', support: '再买 100 食物 · 买价 152 金 · 现有 152 金' },
    { gold: '120', conclusion: '还缺 1 金', support: '再买 100 食物 · 买价 152 金 · 现有 151 金' },
    { gold: '200', conclusion: '可再买 1 组 · 余 79 金', support: '再买 100 食物 · 买价 152 金 · 现有 231 金' },
    { gold: '1000000000', conclusion: '可再买 1 组 · 余 999,999,879 金', support: '再买 100 食物 · 买价 152 金 · 现有 1,000,000,031 金' },
  ] as const;

  for (const item of cases) {
    await openRoute(page, buyGoldHash(item.gold), '[data-market-critical="next-compare"]', { viewport: { width: 1280, height: 844 }, theme: 'light' });
    const entries = nextEntries(page);
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText('方案 A');
    await expect(entries.nth(0)).toContainText(item.conclusion);
    await expect(entries.nth(0)).toContainText(item.support);
    await expect(entries.nth(1)).toContainText('方案 B');
    await expect(entries.nth(1)).toContainText('还缺 121 金');
    await expect(entries.nth(1)).toContainText('再买 100 食物 · 买价 152 金 · 现有 31 金');
    await expect(page.locator('.market-summary .market-next')).toHaveCount(0);
    await expect(page.getByTestId('market-progress-0')).toContainText('已成交 3 / 3 组 · 全部成交');
    await expect(page.getByTestId('market-progress-0').getByTestId('market-status-pill-0')).toHaveText('全部成交');
  }

  const desktopRects = await page.evaluate(() =>
    [...document.querySelectorAll('.market-next-compare > .market-next')].map((el) => {
      const rect = el.getBoundingClientRect();
      return { top: rect.top, left: rect.left, right: rect.right };
    }),
  );
  expect(desktopRects).toHaveLength(2);
  expect(Math.abs(desktopRects[0]!.top - desktopRects[1]!.top)).toBeLessThan(2);
  expect(desktopRects[1]!.left).toBeGreaterThanOrEqual(desktopRects[0]!.right + 15);

  // Content-width container breakpoint: scan the one-column page range and locate the actual 560px transition.
  await openRoute(page, buyGoldHash('121'), '[data-market-critical="next-compare"]', { viewport: { width: 700, height: 844 } });
  let transition: { width: number; contentWidth: number } | null = null;
  for (let width = 590; width <= 700; width += 1) {
    await page.setViewportSize({ width, height: 844 });
    await settleCalcDock(page);
    const metrics = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('.market-compare')!;
      const grid = document.querySelector<HTMLElement>('.market-next-compare')!;
      const panelStyle = getComputedStyle(panel);
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
      return {
        columns,
        contentWidth: panel.clientWidth - Number.parseFloat(panelStyle.paddingLeft) - Number.parseFloat(panelStyle.paddingRight),
      };
    });
    if (metrics.columns === 2) {
      transition = { width, contentWidth: metrics.contentWidth };
      break;
    }
  }
  if (!transition) throw new Error('560px container transition was not found in viewport scan');
  expect(transition.contentWidth).toBeGreaterThanOrEqual(560);
  expect(transition.contentWidth).toBeLessThan(562);
  await page.setViewportSize({ width: transition.width - 1, height: 844 });
  await settleCalcDock(page);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.market-next-compare')!).gridTemplateColumns.split(' ').filter(Boolean).length)).toBe(1);

  // Ordering follows the 900/901 viewport rule independently of the content-width column count.
  await page.setViewportSize({ width: 900, height: 844 });
  await settleCalcDock(page);
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  await settleCalcDock(page);
  await expect(nextEntries(page).nth(0)).toContainText('方案 B');
  await expect(nextEntries(page).nth(0)).toContainText('编辑中');
  await expect(nextEntries(page).nth(1)).toContainText('方案 A');
  expect(await page.locator('article.market-summary').nth(0).getAttribute('data-testid')).toBe('market-summary-1');
  // Continuous A/B edit switches keep the active plan first at <=900px without stale ordering.
  for (const letter of ['A', 'B', 'A'] as const) {
    await page.getByRole('button', { name: `编辑方案 ${letter}`, exact: true }).click();
    await settleCalcDock(page);
    await expect(nextEntries(page).nth(0)).toContainText(`方案 ${letter}`);
    await expect(nextEntries(page).nth(0)).toContainText('编辑中');
  }
  await page.setViewportSize({ width: 901, height: 844 });
  await settleCalcDock(page);
  await expect(nextEntries(page).nth(0)).toContainText('方案 A');
  await expect(nextEntries(page).nth(1)).toContainText('方案 B');
  expect(await page.locator('article.market-summary').nth(0).getAttribute('data-testid')).toBe('market-summary-0');

  // Mobile editing-B landing: focus H2, B first, and the complete shared critical area stays above the fixed bar's 8px safety line.
  for (const [width, height, theme] of [
    [390, 844, 'dark'],
    [360, 760, 'light'],
  ] as const) {
    await openRoute(page, buyGoldHash('120'), '[data-market-critical="next-compare"]', { viewport: { width, height }, theme });
    await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
    await scrollToDocumentTop(page);
    await expect(dockButton(page, '看结果')).toBeVisible();
    if (width === 360) {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
      await dockButton(page, '看结果').click({ force: true });
    } else {
      await dockButton(page, '看结果').focus();
      await page.keyboard.press('Enter');
    }
    await waitForScrollSettled(page);
    await settleCalcDock(page);
    const metrics = await measureCalcDock(page, marketJumpSelectors);
    expect(metrics.activeId).toBe('market-compare-title');
    expect(metrics.focusOutline).toEqual({ width: '2px', offset: '2px', style: 'solid' });
    for (const button of metrics.buttons.filter((item) => item.visible)) {
      expect(button.width, `${button.label} mobile dock hit width`).toBeGreaterThanOrEqual(44);
      expect(button.height, `${button.label} mobile dock hit height`).toBeGreaterThanOrEqual(44);
    }
    expect(metrics.critical).toBeTruthy();
    expect(metrics.critical!.bottom).toBeLessThanOrEqual(metrics.safeBottom + 0.5);
    expect(metrics.critical!.height).toBeGreaterThan(170);
    expect(metrics.critical!.height).toBeLessThan(280);
    const entries = nextEntries(page);
    await expect(entries.nth(0)).toContainText('方案 B');
    await expect(entries.nth(0)).toContainText('编辑中');
    await expect(entries.nth(1)).toContainText('方案 A');
    expect(await page.locator('article.market-summary').nth(0).getAttribute('data-testid')).toBe('market-summary-1');
    await expect(entries.nth(0)).toContainText('还缺 121 金');
    await expect(entries.nth(1)).toContainText('还缺 1 金');
  }

  await expectUnobscured44Targets(page.locator('.tool-head-actions button'), 'market mobile dock 44px continuous targets');

  // Real touch: tapping edit-B and then the dock result button follows the same ordering/focus contract.
  await withIsolatedPage(
    browser,
    async (touchPage) => {
      await openRoute(touchPage, buyGoldHash('120'), '[data-market-critical="next-compare"]', { viewport: { width: 390, height: 844 }, theme: 'dark' });
      const editB = touchPage.getByRole('button', { name: '编辑方案 B', exact: true });
      await editB.scrollIntoViewIfNeeded();
      const editBox = await editB.boundingBox();
      if (!editBox) throw new Error('edit-B button has no touch box');
      await touchPage.touchscreen.tap(editBox.x + editBox.width / 2, editBox.y + editBox.height / 2);
      await expect(nextEntries(touchPage).nth(0)).toContainText('方案 B');
      await scrollToDocumentTop(touchPage);
      const jump = dockButton(touchPage, '看结果');
      await expect(jump).toBeVisible();
      const jumpBox = await jump.boundingBox();
      if (!jumpBox) throw new Error('result dock button has no touch box');
      await touchPage.touchscreen.tap(jumpBox.x + jumpBox.width / 2, jumpBox.y + jumpBox.height / 2);
      await waitForScrollSettled(touchPage);
      const touchMetrics = await measureCalcDock(touchPage, marketJumpSelectors);
      expect(touchMetrics.activeId).toBe('market-compare-title');
      expect(touchMetrics.critical!.bottom).toBeLessThanOrEqual(touchMetrics.safeBottom + 0.5);
    },
    { width: 390, height: 844 },
    { isMobile: true, hasTouch: true },
  );

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openRoute(page, buyGoldHash('1000000000'), '[data-market-critical="next-compare"]', { viewport: { width: 1280, height: 844 }, theme: 'light' });
  await expect(page.locator('main p').filter({ hasText: '预算估算，游戏实际报价优先' })).toHaveCount(3);
  const sharedUrl = page.url();
  await page.reload();
  await expect(page.locator('[data-market-critical="next-compare"]')).toBeVisible();
  expect(page.url()).toBe(sharedUrl);
  await expectResponsiveClean(page, { scope: 'main', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'market-next-compare' });
  await expectAxeClean(page, { include: 'main', tags: PROD_AXE_TAGS, label: 'market next comparison axe' });
  await expectNoHorizontalOverflow(page);
});

test('/market #2445: sell-resource accounting, Saracens/Britons independent quotes & mixed directions', async ({ page }) => {
  test.setTimeout(90_000);
  const scenarios: { label: string; editA: Partial<MarketPlan>; conclusion: string; support: string; forbidden?: string }[] = [
    {
      label: 'food exact',
      editA: { stock: marketStock({ Food: '200' }), orders: sellOrders('Food', '1') },
      conclusion: '可再卖 1 组 · 刚好够',
      support: '再卖 100 食物 · 可换 79 金 · 现有 100 食物',
    },
    {
      label: 'food shortfall',
      editA: { stock: marketStock({ Food: '140' }), orders: sellOrders('Food', '1') },
      conclusion: '还缺 60 食物',
      support: '再卖 100 食物 · 可换 79 金 · 现有 40 食物',
      forbidden: '还缺 60 金',
    },
    {
      label: 'wood surplus',
      editA: { stock: marketStock({ Wood: '250' }), orders: sellOrders('Wood', '1') },
      conclusion: '可再卖 1 组 · 余 50 木材',
      support: '再卖 100 木材 · 可换 69 金 · 现有 150 木材',
    },
    {
      label: 'wood shortfall',
      editA: { stock: marketStock({ Wood: '100' }), orders: sellOrders('Wood', '1') },
      conclusion: '还缺 100 木材',
      support: '再卖 100 木材 · 可换 69 金 · 现有 0 木材',
      forbidden: '还缺 100 金',
    },
    {
      label: 'stone exact',
      editA: { stock: marketStock({ Stone: '300' }), orders: sellOrders('Stone', '2') },
      conclusion: '可再卖 1 组 · 刚好够',
      support: '再卖 100 石料 · 可换 88 金 · 现有 100 石料',
    },
    {
      label: 'stone shortfall',
      editA: { stock: marketStock({ Stone: '200' }), orders: sellOrders('Stone', '2') },
      conclusion: '还缺 100 石料',
      support: '再卖 100 石料 · 可换 88 金 · 现有 0 石料',
      forbidden: '还缺 100 金',
    },
    {
      label: 'food upper stock',
      editA: { stock: marketStock({ Food: '1000000000' }), orders: sellOrders('Food', '1') },
      conclusion: '可再卖 1 组 · 余 999,999,800 食物',
      support: '再卖 100 食物 · 可换 79 金 · 现有 999,999,900 食物',
    },
    {
      label: 'wood upper stock',
      editA: { stock: marketStock({ Wood: '1000000000' }), orders: sellOrders('Wood', '1') },
      conclusion: '可再卖 1 组 · 余 999,999,800 木材',
      support: '再卖 100 木材 · 可换 69 金 · 现有 999,999,900 木材',
    },
    {
      label: 'stone upper stock',
      editA: { stock: marketStock({ Stone: '1000000000' }), orders: sellOrders('Stone', '2') },
      conclusion: '可再卖 1 组 · 余 999,999,700 石料',
      support: '再卖 100 石料 · 可换 88 金 · 现有 999,999,800 石料',
    },
  ];

  for (const scenario of scenarios) {
    await openRoute(page, marketHash(scenario.editA, {}), '[data-market-critical="next-compare"]', { viewport: { width: 1280, height: 844 } });
    const first = nextEntries(page).nth(0);
    await expect(first, scenario.label).toContainText(scenario.conclusion);
    await expect(first, scenario.label).toContainText(scenario.support);
    if (scenario.forbidden) await expect(first, scenario.label).not.toContainText(scenario.forbidden);
  }

  await openRoute(page, marketHash({ civ: 'Saracens' }, {}), '[data-market-critical="next-compare"]');
  await expect(nextEntries(page).nth(0)).toContainText('可再买 1 组 · 余 2 金');
  await expect(nextEntries(page).nth(0)).toContainText('再买 100 食物 · 买价 123 金 · 现有 125 金');
  await expect(nextEntries(page).nth(1)).toContainText('还缺 121 金');
  await expect(nextEntries(page).nth(1)).toContainText('再买 100 食物 · 买价 152 金 · 现有 31 金');

  await openRoute(
    page,
    marketHash(
      { stock: marketStock({ Gold: '121' }) },
      { stock: marketStock({ Stone: '200' }), orders: sellOrders('Stone', '2') },
    ),
    '[data-market-critical="next-compare"]',
  );
  await expect(nextEntries(page).nth(0)).toContainText('再买 100 食物 · 买价 152 金 · 现有 152 金');
  await expect(nextEntries(page).nth(1)).toContainText('还缺 100 石料');
  await expect(nextEntries(page).nth(1)).toContainText('再卖 100 石料 · 可换 88 金 · 现有 0 石料');
});

test('/market #2445: merged/fallback states, critical actions, keyboard detail return & pagination stay intact', async ({ page }) => {
  test.setTimeout(90_000);

  // #2367 merged card: no duplicated top area, upgraded inline next-lot panel, keyboard detail round-trip.
  await openRoute(page, '/market', '[data-testid="market-summary-0"]', { viewport: { width: 1280, height: 844 } });
  await expect(page.locator('.market-next-compare')).toHaveCount(0);
  const merged = page.getByTestId('market-summary-0');
  await expect(merged.locator('h3')).toHaveText('A、B 相同');
  await expect(merged.locator('.market-next')).toHaveCount(1);
  await expect(merged.locator('.market-next')).toContainText('还缺 121 金');
  await expect(merged.locator('.market-next')).toContainText('再买 100 食物 · 买价 152 金 · 现有 31 金');
  await expect(merged.locator('.market-progress')).toContainText('已成交 3 / 3 组 · 全部成交');
  await merged.getByRole('button', { name: '看 A 明细', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#market-result-title')).toBeFocused();
  await page.getByRole('button', { name: '返回编辑 A', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#market-civ-a')).toBeFocused();

  // 30 sold lots keep the existing 25+5 pagination and title refocus.
  await openRoute(
    page,
    marketHash({ stock: marketStock({ Wood: '3000' }), orders: sellOrders('Wood', '30') }, {}),
    '[data-testid="market-summary-0"]',
  );
  await page.getByTestId('market-summary-0').getByRole('button', { name: '看 A 明细', exact: true }).click();
  await expect(page.locator('.market-pagination')).toContainText('1 / 2 页');
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(page.locator('.market-pagination')).toContainText('2 / 2 页');
  await expect(page.locator('#market-result-title')).toBeFocused();

  // Mixed full/partial on mobile: top compare stays hidden, jump falls back to H3 of the edited plan, and return-to-order focus closes the loop.
  await openRoute(
    page,
    marketHash({ stock: marketStock({ Gold: '121' }) }, { stock: marketStock({ Stone: '100' }) }),
    '[data-testid="market-summary-0"]',
    { viewport: { width: 390, height: 844 } },
  );
  await expect(page.locator('.market-next-compare')).toHaveCount(0);
  await expect(page.getByTestId('market-summary-0').locator('.market-next')).toContainText('可再买 1 组 · 刚好够');
  const partial = page.getByTestId('market-summary-1');
  await expect(partial.locator('.market-stop')).toContainText('第 1 单第 2 组');
  await expect(partial.locator('.market-next')).toHaveCount(0);
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  await scrollToDocumentTop(page);
  await expect(dockButton(page, '看结果')).toBeVisible();
  await dockButton(page, '看结果').click({ force: true });
  await waitForScrollSettled(page);
  const fallbackMetrics = await measureCalcDock(page, { ...marketJumpSelectors, title: '#market-summary-1', critical: '[data-market-critical="1"]' });
  expect(fallbackMetrics.activeId).toBe('market-summary-1');
  await partial.getByRole('button', { name: '回第 1 单', exact: true }).click();
  await expect(page.locator('#market-order-b-1-lots')).toBeFocused();

  // #2367 still merges identical partial plans, while two different partial plans keep separate first-stop cards and no next-lot modules.
  const samePartial = { stock: marketStock({ Stone: '100' }) };
  await openRoute(page, marketHash(samePartial, samePartial), 'article.market-summary');
  const mergedPartial = page.locator('article.market-summary');
  await expect(mergedPartial).toHaveCount(1);
  await expect(mergedPartial.locator('h3')).toHaveText('A、B 相同');
  await expect(mergedPartial.locator('.market-stop')).toContainText('第 1 单第 2 组');
  await expect(mergedPartial.locator('.market-next')).toHaveCount(0);
  await expect(page.locator('.market-next-compare')).toHaveCount(0);

  const buyTwice: MarketOrder[] = [
    { resource: 'Food', direction: 'buy', lots: '1' },
    { resource: 'Food', direction: 'buy', lots: '1' },
  ];
  await openRoute(page, marketHash({ stock: marketStock({ Stone: '100' }) }, { stock: marketStock({ Gold: '150' }), orders: buyTwice }), '[data-testid="market-summary-0"]');
  await expect(page.locator('.market-next-compare')).toHaveCount(0);
  await expect(page.getByTestId('market-summary-0').locator('.market-stop')).toContainText('第 1 单第 2 组');
  await expect(page.getByTestId('market-summary-1').locator('.market-stop')).toContainText('第 2 单第 1 组');
  await expect(page.locator('.market-summary .market-next')).toHaveCount(0);
  await expectAxeClean(page, { include: 'main', tags: PROD_AXE_TAGS, label: 'market partial fallback axe' });

  const zeroOrders: MarketOrder[] = [
    { resource: 'Food', direction: 'buy', lots: '1' },
    { resource: 'Stone', direction: 'sell', lots: '2' },
  ];
  const fallbackCases: { label: string; editB: Partial<MarketPlan>; status: string }[] = [
    { label: 'zero', editB: { orders: zeroOrders }, status: '零成交' },
    { label: 'empty', editB: { orders: [] }, status: '未添加交易' },
    { label: 'invalid', editB: { stock: marketStock({ Gold: '' }) }, status: '待修正' },
  ];
  for (const item of fallbackCases) {
    await openRoute(page, marketHash({ stock: marketStock({ Gold: '121' }) }, item.editB), '[data-testid="market-summary-0"]');
    await expect(page.locator('.market-next-compare'), item.label).toHaveCount(0);
    await expect(page.getByTestId('market-summary-0').locator('.market-next'), item.label).toBeVisible();
    const second = page.getByTestId('market-summary-1');
    await expect(page.getByTestId('market-status-pill-1'), item.label).toHaveText(item.status);
    await expect(second.locator('.market-next'), item.label).toHaveCount(0);
    if (item.label === 'zero') await expect(second.locator('.market-stop')).toContainText('第 1 单第 1 组');
    if (item.label === 'empty') await expect(second.locator('.market-empty')).toContainText('未添加交易。添加一单一组即可试算。');
    if (item.label === 'invalid') {
      await expect(second).toContainText('待修正，本案暂停计算。');
      await expect(second).not.toContainText('累计获金');
      await expect(second).not.toContainText('还缺');
      await expect(second).not.toContainText('现有');
      await expect(second.locator('.market-progress')).toHaveCount(0);
      await second.getByRole('button', { name: '修正方案 B', exact: true }).click();
      await expect(page.locator('#market-stock-b-gold')).toBeFocused();
    }
  }

  await openRoute(page, marketHash({ stock: marketStock({ Gold: '' }) }, { stock: marketStock({ Gold: '' }) }), '[data-testid="market-summary-0"]');
  await expect(page.getByTestId('market-summary-0').locator('h3')).toHaveText('方案 A');
  await expect(page.getByTestId('market-summary-1')).toBeVisible();
});

test('/relic-income compact display: four combinations, narrow-screen jump rects, conflict recovery & share fallback', async ({ page, context, browser }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const readTable = (p: Page) =>
    p.evaluate(() => {
      const grid = document.querySelector<HTMLElement>('.relic-timeline-grid');
      if (!grid) return null;
      const head = grid.querySelector<HTMLElement>('.relic-timeline-row.is-head');
      const cols = (el: Element | null) => (el ? getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length : 0);
      const rows = [...grid.querySelectorAll<HTMLElement>('.relic-timeline-row:not(.is-head)')].map((r) => ({
        cells: [...r.querySelectorAll('[role="rowheader"], [role="cell"]')].map((c) => c.textContent?.replace(/\s+/g, ' ').trim() ?? ''), tracks: cols(r), bottom: r.getBoundingClientRect().bottom,
      }));
      const hr = head?.getBoundingClientRect();
      return { headers: [...grid.querySelectorAll('[role="columnheader"]')].map((e) => e.textContent?.trim() ?? ''), headTracks: cols(head), headTop: hr?.top ?? -1, headBottom: hr?.bottom ?? Infinity, rows };
    });
  const sel = { title: '#relic-result-title', critical: '[data-relic-critical]', scope: '[data-testid="relic-result"]' };
  const assertLanding = async (p: Page, mode: 'kb' | 'touch', label: string) => {
    await scrollToDocumentTop(p); const btn = dockButton(p, '看结果'); await expect(btn).toBeVisible();
    if (mode === 'kb') { await btn.focus(); await p.keyboard.press('Enter'); }
    else { const b = await btn.boundingBox(); if (!b) throw new Error('no jump box'); await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); }
    await waitForScrollSettled(p); await settleCalcDock(p); const m = await measureCalcDock(p, sel);
    expect(m.activeId, `${label} ${mode}`).toBe('relic-result-title');
    if (mode === 'kb') expect(m.focusOutline).toEqual({ width: '2px', offset: '2px', style: 'solid' });
    const t = await readTable(p);
    expect([t?.headers, t?.headTracks, t?.rows[0]?.cells, t?.rows.every((r) => r.cells.length === 2 && r.tracks === 2)]).toEqual([['游戏分钟', '黄金'], 2, ['5', '150'], true]);
    expect(m.fixedBar && t!.headTop >= 0 && t!.headBottom <= m.barTop! - 8 && t!.rows[0]!.bottom <= m.barTop! - 8).toBe(true);
  };
  for (const [width, height, theme, reducedMotion] of [[390, 844, 'dark', 'no-preference'], [390, 844, 'light', 'reduce'], [360, 800, 'light', 'no-preference'], [360, 800, 'dark', 'reduce']] as const) {
    await withIsolatedPage(browser, async (p) => {
      await p.emulateMedia({ reducedMotion });
      await openRoute(p, '/relic-income', '[data-testid="relic-rate-Gold"]', { viewport: { width, height }, theme });
      await expect(p.getByTestId('relic-rate-Food')).toHaveCount(0);
      await expect(p.getByTestId('relic-compact-hint')).toHaveText('食物收入为 0 · 未设置黄金目标');
      await expect(p.locator('#relic-target-title')).toHaveCount(0); await expect(p.getByRole('progressbar')).toHaveCount(0);
      await assertLanding(p, 'kb', `${width}x${height}-${theme}`); await assertLanding(p, 'touch', `${width}x${height}-${theme}`); await expectNoHorizontalOverflow(p);
    }, { width, height }, { isMobile: true, hasTouch: true });
  }
  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/relic-income', '[data-testid="relic-rate-Gold"]', { viewport: { width: 1280, height: 844 }, theme });
    const dl = await page.evaluate(() => { const w = document.querySelector<HTMLElement>('.relic-resources')!; const rows = [...document.querySelectorAll<HTMLElement>('.relic-timeline-row:not(.is-head)')].map((r) => ({ cells: [...r.querySelectorAll('[role="rowheader"], [role="cell"]')].map((c) => c.textContent?.trim()), bottom: r.getBoundingClientRect().bottom })); return { single: Math.abs(w.getBoundingClientRect().width - w.querySelector('.relic-resource.is-gold')!.getBoundingClientRect().width) < 2, rows, h: window.innerHeight }; });
    expect([dl.single, dl.rows.map((r) => r.cells), dl.rows[1]!.bottom <= dl.h]).toEqual([true, [['5', '150'], ['10 终点', '300']], true]); await expectNoHorizontalOverflow(page);
  }
  await expectAxeClean(page, { include: '[data-testid="relic-result"]', tags: PROD_AXE_TAGS, label: 'relic compact axe' });
  await openRoute(page, relicIncomeHash('Burgundians', '2', '10', '100'), '[data-testid="relic-rate-Gold"]', { viewport: { width: 1280, height: 844 }, theme: 'dark' });
  await expect(page.getByTestId('relic-rate-Food')).toHaveText('40 食物／游戏分钟'); await expect(page.getByTestId('relic-compact-hint')).toHaveCount(0);
  await expect(page.getByTestId('relic-target-status')).toHaveText('每游戏分钟'); await expect(page.getByTestId('relic-gap')).toHaveText('40 金');
  await expectAxeClean(page, { include: '[data-testid="relic-result"]', tags: PROD_AXE_TAGS, label: 'relic dual+target dark axe' });
  const targetInput = page.locator('#relic-target'); await targetInput.fill('0');
  await expect(page.getByTestId('relic-compact-hint')).toHaveText('未设置黄金目标'); await expect(page.locator('#relic-target-title')).toHaveCount(0);
  expect((await readTable(page))?.headers).toEqual(['游戏分钟', '黄金', '食物']);
  await pickCiv(page, '#relic-civ', 'Franks'); await expect(page.getByTestId('relic-rate-Food')).toHaveCount(0);
  await expect(page.getByTestId('relic-compact-hint')).toHaveText('食物收入为 0 · 未设置黄金目标'); await expect(page.getByTestId('relic-total-Gold')).toHaveText('600 金');
  expect((await readTable(page))?.headers).toEqual(['游戏分钟', '黄金']);
  for (const [val, status, gap] of [['100', '每游戏分钟', '40 金'], ['60', '每游戏分钟 · 已覆盖', '0 金'], ['40', '每游戏分钟 · 已覆盖', '0 金']] as const) {
    await targetInput.fill(val); await expect(page.getByTestId('relic-compact-hint')).toHaveText('食物收入为 0');
    await expect(page.getByTestId('relic-target-status')).toHaveText(status); await expect(page.getByTestId('relic-gap')).toHaveText(gap);
  }
  await targetInput.fill('0'); await expect(page.getByTestId('relic-compact-hint')).toHaveText('食物收入为 0 · 未设置黄金目标');
  await openRoute(page, relicIncomeHash('Burgundians', '0', '10', '100'), '[data-testid="relic-rate-Gold"]');
  await expect(page.getByTestId('relic-compact-hint')).toHaveText('食物收入为 0'); await expect(page.getByText('没有生效的圣物，本期无贡献。')).toBeVisible();
  await page.locator('#relic-count').fill('2'); await page.locator('#relic-minutes').fill('0'); await expect(page.getByTestId('relic-total-Food')).toHaveText('0 食物');
  expect((await readTable(page))?.rows.map((r) => r.cells)).toEqual([['0 终点', '0', '0']]);
  await page.locator('#relic-minutes').fill('7.5'); expect((await readTable(page))?.rows.map((r) => r.cells)).toEqual([['5', '300', '200'], ['7.5 终点', '450', '300']]);
  await page.locator('#relic-minutes').fill('36'); expect((await readTable(page))?.rows.map((r) => r.cells[0])).toEqual(['5', '10', '15', '20', '25', '30', '36 终点']);
  await page.locator('#relic-minutes').fill('0.00001'); await expect(page.getByTestId('relic-total-Gold')).toHaveText('6E-4 金'); await expect(page.getByTestId('relic-total-Food')).toHaveText('4E-4 食物');
  await page.locator('#relic-minutes').fill('10'); await page.locator('#relic-target').fill('60.001');
  await expect(page.getByTestId('relic-gap')).toHaveText('1E-3 金'); await expect(page.getByTestId('relic-target-status')).toHaveText('每游戏分钟');
  await openRoute(page, relicIncomeHash('Franks', '1', '10', '0.001'), '[data-testid="relic-rate-Gold"]');
  await expect(page.getByTestId('relic-target-value')).toHaveText('1E-3 金'); await expect(page.getByTestId('relic-target-status')).toHaveText('每游戏分钟 · 已覆盖');
  await openRoute(page, relicIncomeHash('Burgundians', '2', '10', '100', 'unknown'), '#relic-result-title');
  await expect(page.locator('#relic-result-title')).toHaveText('黄金与食物已暂停'); await expect(page.getByTestId('relic-compact-hint')).toHaveCount(0); await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();
  await page.locator('#relic-count').fill('-1'); await expect(page.getByRole('alert')).toContainText('输入有误，已暂停计算'); await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '修正输入', exact: true }).focus(); await page.keyboard.press('Enter'); await expect(page.locator('#relic-count')).toBeFocused();
  await page.locator('#relic-count').fill('3'); await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('changing'); await expect(page.locator('#relic-result-title')).toHaveText('黄金与食物已暂停');
  await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('none'); await expect(page.getByTestId('relic-rate-Gold')).toHaveText('90 金／游戏分钟'); await expect(page.getByTestId('relic-gap')).toHaveText('10 金');
  await openRoute(page, relicIncomeHash('Burgundians', '2', '10', '100', 'multiple'), '#relic-result-title'); await expect(page.locator('#relic-result-title')).toHaveText('黄金与食物已暂停'); await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();
  for (const [ath, btn, focusId, gold, total, gap, food] of [['none', '改选印度斯坦', '#relic-grand-trunk-road', '66 金／游戏分钟', '660 金', '34 金', null], ['one', '取消大干道', '#relic-civ', '30 金／游戏分钟', '300 金', '70 金', '20 食物／游戏分钟']] as const) {
    await openRoute(page, `/relic-income?v=1&civ=Burgundians&count=2&minutes=10&target=100&gtr=1&atheism=${ath}`, '[role="alert"]');
    await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: btn, exact: true }).click(); await expect(page.locator(focusId)).toBeFocused();
    await expect(page.getByTestId('relic-rate-Gold')).toHaveText(gold); await expect(page.getByTestId('relic-total-Gold')).toHaveText(total); await expect(page.getByTestId('relic-gap')).toHaveText(gap);
    if (food) await expect(page.getByTestId('relic-rate-Food')).toHaveText(food); else await expect(page.getByTestId('relic-rate-Food')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();
  }
  await openRoute(page, '/relic-income?gtr=1', '[role="alert"]'); await page.getByRole('button', { name: '重置圣物方案', exact: true }).click();
  await expect(page.locator('#relic-civ')).toBeFocused(); await expect(page.getByTestId('relic-compact-hint')).toHaveText('食物收入为 0 · 未设置黄金目标');
  const expectKeys = (url: string, atheism: string) => expect(Object.fromEntries(new URLSearchParams(new URL(url).hash.split('?')[1]).entries())).toEqual({ v: '1', civ: 'Burgundians', count: '3', minutes: '10', target: '0', gtr: '0', atheism });
  for (const atheism of ['none', 'unknown'] as const) { await openRoute(page, relicIncomeHash('Burgundians', '3', '10', '0', atheism), '#relic-result-title'); await page.getByRole('button', { name: '复制方案链接', exact: true }).click(); await expect(page.getByText('方案链接已复制，包含文明、圣物数、时长与研究状态。')).toBeVisible(); expectKeys(await page.evaluate(() => navigator.clipboard.readText()), atheism); }
  await withIsolatedPage(browser, async (p) => {
    await p.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('denied')) } }));
    for (const atheism of ['none', 'unknown'] as const) {
      await openRoute(p, relicIncomeHash('Burgundians', '3', '10', '0', atheism), '#relic-result-title', { viewport: { width: 390, height: 844 } });
      await p.getByRole('button', { name: '复制方案链接', exact: true }).click();
      const url = await p.getByRole('textbox', { name: '完整方案链接', exact: true }).inputValue(); expectKeys(url, atheism);
      await p.goto('about:blank'); await p.goto(url);
      await expect(p.locator('#relic-result-title')).toHaveText(atheism === 'none' ? '分资源收入' : '黄金与食物已暂停');
      if (atheism === 'none') await expect(p.getByTestId('relic-rate-Food')).toHaveText('60 食物／游戏分钟');
    }
  }, { width: 390, height: 844 });
});

test('/market 逐组成交明细：360/390 方向与数量同行且落在值列、1280 五列表格对照', async ({ page }) => { await verifyMarketLedgerMobileLayout(page, openRoute, expectNoHorizontalOverflow); });
