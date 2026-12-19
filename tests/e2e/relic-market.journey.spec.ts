/**
 * Relic & Market journey: production relic lazy-load gating & corrupt/network retry recovery
 * (Issue 2171 / 2188), standalone /relic-income presets/civs/atheism/grand-trunk-road/retry (Issue 2249),
 * and /market trading/dual-plan/merged card (Issue 2249 / 2367).
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectResponsiveClean, openRoute, pickCiv, test, withIsolatedPage } from './helpers/journey';
import { marketHash, PROD_AXE_TAGS, RELIC_CHUNK_RE, relicIncomeHash, routeRelicOutcomes } from './helpers/production';

const PROD_RELIC_SAMPLE = '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1&sup=1&relics=4';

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
