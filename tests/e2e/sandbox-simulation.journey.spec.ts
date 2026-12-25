/**
 * Sandbox simulation mechanics journey: camp crowding & auto-camps (issue 2387),
 * woodline degradation, local refresh & Armenian zero-wood mule cart move,
 * Muisca settlement & Khmer zero-false-positive farm handling (issue 2388),
 * physical loss bill, harassment compare & arena buy-stone compare (issue 2587).
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, openRoute, test } from './helpers/journey';
import {
  activateSandboxAnimation,
  activateSandboxSteps,
  expectWoodReconZeroResidual,
  openHorizonSnap,
  SANDBOX_AXE_TAGS,
  seekSandboxClock,
} from './helpers/sandbox';

const FRANKS_3TC_25 = '/sandbox?v=1&civ=Franks&age=3&bld=109:2&tech=13,14,202,203,213&prod=83:109:3&hz=25';
const SHORT_FEUDAL_15 = '/sandbox?v=1&civ=Generic&age=2&bld=101:1&prod=83:109:1,448:101:1&hz=15';
const JAPANESE_25 = '/sandbox?v=1&civ=Japanese&age=3&bld=109:2&tech=13,14,202,203,213&prod=83:109:3&hz=25';
const ARMENIANS_MULE_25 = '/sandbox?v=1&civ=Armenians&map=arabia&age=3&bld=109:1,87:2&tech=14,202,203,213&prod=83:109:2,24:87:2&hz=25';
const ARMENIANS_3TC_25 = '/sandbox?v=1&civ=Armenians&map=arabia&bld=109:2&tech=202,203&prod=83:109:3&hz=25';
const MUISCA_25 = '/sandbox?v=1&civ=Muisca&age=3&bld=109:2&tech=13,14,202,203,213&prod=83:109:3&hz=25';
const KHMER_25 = '/sandbox?v=1&civ=Khmer&age=3&bld=101:2&tech=14,202,203,213&prod=83:109:1,38:101:2&hz=25';
const KHMER_ARENA_3TC_25 = '/sandbox?v=1&civ=Khmer&map=arena&bld=109:2&tech=202,203&loom=0&prod=83:109:3&deer=3&hz=25';
const BRITONS_HARASS_20 = '/sandbox?v=1&civ=Britons&map=arabia&bld=109:1&prod=83:109:2&ev=rs:630:w:4:30,gr:720:c&hz=20';
const GENERIC_HARASS_UNBUILT = '/sandbox?v=1&map=arena&loom=0&deer=3&ev=gr:720:t';
const SICILIANS_ARENA_CASTLE = '/sandbox?v=1&civ=Sicilians&map=arena&bld=82:1&loom=0&deer=3';
const ITALIANS_ARENA_CASTLE = '/sandbox?v=1&civ=Italians&map=arena&bld=82:1&loom=0&deer=3';
const SAXONS_2TC = '/sandbox?v=1&civ=Saxons&map=arabia&bld=109:1&prod=83:109:2';
const WU_2TC = '/sandbox?v=1&civ=Wu&map=arabia&bld=109:1&prod=83:109:2';

test('auto-camps & woodline refresh: Franks/Japanese 25m ledger jump vs 15m short game restraint', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, FRANKS_3TC_25, '[data-testid="sbx-time-player"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await openHorizonSnap(page, '法兰克');
  await expect(page.getByTestId('sbx-bill-actions')).toContainText(/增营\s+\d+|刷新\s+\d+/);
  expect(await page.getByTestId('cbo-horizon-snap').innerText()).toMatch(/增营\s+[1-9]\d*|刷新\s+[1-9]\d*|补农田交存点\s+[1-9]\d*/);
  await page.getByTestId('sbx-summary-toggle').click();

  await activateSandboxSteps(page);
  const extList = page.getByTestId('sbx-ext-camp-list');
  await expect(extList).toBeVisible();
  const firstBtn = extList.getByTestId('sbx-ext-camp-time-btn').first();
  const jumpClock = (await firstBtn.innerText()).trim();
  await firstBtn.click();
  await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', jumpClock);

  await activateSandboxAnimation(page);
  await expect(page.getByTestId('sbx-clock-input')).toHaveValue(jumpClock);
  await page.getByTestId('sbx-res-tile-wood').click();
  await expect(page.getByTestId('sbx-res-detail-wood')).toContainText(/自动增营|刷新贴林/);
  await expectWoodReconZeroResidual(page);

  await seekSandboxClock(page, '1:00');
  await expect(page.getByTestId('sbx-spend-summary')).not.toContainText(/自动增营|刷新贴林/);

  await openRoute(page, JAPANESE_25, '[data-testid="sbx-time-player"]');
  await openHorizonSnap(page, '日本');
  await expect(page.getByTestId('sbx-bill-actions')).toContainText(/刷新\s+[1-9]\d*/);

  await openRoute(page, SHORT_FEUDAL_15, '[data-testid="sbx-time-player"]');
  await openHorizonSnap(page, '通用');
  await expect(page.getByTestId('sbx-bill-actions')).toContainText('无自动营地动作');
});

test('Armenian zero-wood mule cart move, Muisca settlement & Khmer zero-false-positive farms', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, ARMENIANS_MULE_25, '[data-testid="sbx-time-player"]', { viewport: { width: 1280, height: 900 }, theme: 'dark' });
  await openHorizonSnap(page, '亚美尼亚');
  await expect(page.getByTestId('sbx-bill-actions')).toContainText(/骡车前移\s+[1-9]\d*/);
  await page.getByTestId('sbx-summary-toggle').click();

  await activateSandboxSteps(page);
  const extList = page.getByTestId('sbx-ext-camp-list');
  await expect(extList).toContainText('伐木骡车贴林前移');
  await expect(extList).toContainText('0 木 · 0 食');
  const muleBtn = extList.locator('li', { hasText: '伐木骡车贴林前移' }).first().getByTestId('sbx-ext-camp-time-btn');
  const muleClock = (await muleBtn.innerText()).trim();
  await muleBtn.click();

  await activateSandboxAnimation(page);
  await expect(page.getByTestId('sbx-clock-input')).toHaveValue(muleClock);
  await page.getByTestId('sbx-res-tile-wood').click();
  await expect(page.getByTestId('sbx-recon-paid')).not.toContainText('-0');
  await expect(page.getByTestId('sbx-res-detail-wood')).toContainText('前移');

  await openRoute(page, MUISCA_25, '[data-testid="sbx-time-player"]', { theme: 'light' });
  await openHorizonSnap(page, '穆伊斯卡');
  await expect(page.getByTestId('sbx-bill-actions')).toContainText(/刷新\s+[1-9]\d*/);
  await expect(page.getByTestId('cbo-horizon-snap')).not.toContainText('骡车前移');

  await openRoute(page, KHMER_25, '[data-testid="sbx-time-player"]');
  await openHorizonSnap(page, '高棉');
  await expect(page.getByTestId('cbo-horizon-snap')).not.toContainText('补农田交存点');
  const resultText = await page.locator('.cbo-result').innerText();
  expect(resultText).not.toContain('农田免回仓未计入');
  expect(await page.locator('.cbo-result ol:empty, .cbo-result ul:empty').count()).toBe(0);

  await page.getByTestId('sbx-edit-config-btn').click();
  await expect(page.getByTestId('cbo-goal-summary')).toContainText('高棉农田直接入库，外圈也不用回仓');
});

test('issue 2587 physical bill, harassment compare, arena buy-stone & unmodeled notes', async ({ page }) => {
  test.setTimeout(120_000);
  // Module A: Armenians 3TC keyboard focus (Tab, Enter, Space), counterfactual & reset on override change
  await openRoute(page, ARMENIANS_3TC_25, '[data-testid="sbx-bill-chips"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.getByTestId('sbx-bill-actions')).toContainText('增营 2 / 骡车前移 7');
  const snapToggle = page.getByTestId('sbx-horizon-snap-toggle');
  const billToggle = page.getByTestId('sbx-bill-toggle');
  await snapToggle.focus();
  await page.keyboard.press('Tab');
  await expect(billToggle).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('sbx-bill-body')).toContainText('+960 木', { timeout: 15_000 });
  await expect(page.getByTestId('sbx-bill-zones')).not.toContainText('区 1 区');
  await expect(page.getByTestId('sbx-bill-action-list')).toContainText('09:49 前移');
  await page.keyboard.press('Space');
  await expect(billToggle.locator('..')).not.toHaveAttribute('open', '');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('sbx-bill-body')).toContainText('+960 木');
  await expectAxeClean(page, { include: '[data-testid="cbo-horizon-snap"]', tags: SANDBOX_AXE_TAGS });
  // Changing override resets disclosure cleanly (never stays open with blank body)
  await page.getByTestId('cbo-overrides-toggle').click();
  await page.getByRole('button', { name: '点封建村民增加' }).click();
  await expect(billToggle.locator('..')).not.toHaveAttribute('open', '', { timeout: 15_000 });

  await openRoute(page, KHMER_ARENA_3TC_25, '[data-testid="sbx-bill-chips"]');
  await expect(page.getByTestId('sbx-bill-farms')).toContainText('在岗农田 1圈 32 / 2圈 12 / 3圈 0');

  // Module A: Saxons & Wu pinned notes
  await openRoute(page, SAXONS_2TC, '[data-testid="cbo-feasibility-notes"]');
  await expect(page.getByTestId('cbo-feasibility-notes')).toContainText('撒克逊人建成资源点的赠资 +35 食、+10 石 未计入沙盘。');
  await openRoute(page, WU_2TC, '[data-testid="cbo-feasibility-notes"]');
  await expect(page.getByTestId('cbo-feasibility-notes')).toContainText('吴建成军事建筑或码头的赠资 +55 食 未计入沙盘。');

  // Module B: Britons 12:00 build_camp vs walk_tc (390 dark visible headers + apply scrolls heading into view + reverse direction)
  await openRoute(page, BRITONS_HARASS_20, '[data-testid="harass-receipt-strip"]', { viewport: { width: 390, height: 844 }, theme: 'dark' });
  await expect(page.getByTestId('harass-wait-wood-pill')).toContainText('等木 121.8s');
  await page.getByTestId('harass-gr-compare-btn').click();
  const harassResult = page.getByTestId('harass-gr-compare-result');
  await expect(harassResult).toContainText('早 31.5s', { timeout: 15_000 });
  await expect(harassResult).toContainText('−11 资');
  for (const label of ['当前 · 补营', '对比 · 回 TC', '回 TC相对补营']) {
    await expect(harassResult.locator('thead th', { hasText: label })).toBeVisible();
  }
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '[data-testid="harass-gr-compare-result"]');
  await expectAxeClean(page, { include: '[data-testid="harass-receipt-strip"]', tags: SANDBOX_AXE_TAGS });
  await page.getByTestId('harass-gr-apply-btn').click();
  await expect(page.locator('#cbo-result-heading')).toBeFocused({ timeout: 15_000 });
  await expect(page.locator('#cbo-result-heading')).toBeInViewport();
  // Reverse direction (walk_tc -> build_camp) shows swapped headers
  await page.getByTestId('harass-gr-compare-btn').click();
  await expect(harassResult.locator('thead th', { hasText: '当前 · 回 TC' })).toBeVisible({ timeout: 15_000 });
  await expect(harassResult.locator('thead th', { hasText: '对比 · 补营' })).toBeVisible();

  await openRoute(page, GENERIC_HARASS_UNBUILT, '[data-testid="harass-receipt-strip"]', { viewport: { width: 360, height: 740 }, theme: 'light' });
  await page.getByTestId('harass-gr-compare-btn').click();
  await expect(page.getByTestId('harass-gr-identical')).toContainText('木材不足', { timeout: 15_000 });
  await expectNoHorizontalOverflow(page);

  // Module C: Arena buy-stone compare (360 light Sicilians visible 2-col headers + partial 1/2 + Italians near tie)
  await openRoute(page, SICILIANS_ARENA_CASTLE, '[data-testid="sbx-arena-castle-compare"]', { viewport: { width: 360, height: 740 }, theme: 'light' });
  await page.getByTestId('sbx-arena-compare-btn').click();
  await expect(page.getByTestId('sbx-arena-verdict')).toContainText('纯挖石更早落堡', { timeout: 15_000 });
  await expect(page.getByTestId('sbx-arena-compare-result')).toContainText('341 金');
  await expect(page.getByTestId('sbx-arena-compare-result').locator('thead th', { hasText: '当前 · 纯挖石' })).toBeVisible();
  await expect(page.getByTestId('sbx-arena-compare-result').locator('thead th', { hasText: '对比 · 买石' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '[data-testid="sbx-arena-castle-compare"]');
  await expectAxeClean(page, { include: '[data-testid="sbx-arena-castle-compare"]', tags: SANDBOX_AXE_TAGS });

  await openRoute(page, ITALIANS_ARENA_CASTLE, '[data-testid="sbx-arena-castle-compare"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.getByTestId('sbx-arena-compare-btn').click();
  await expect(page.getByTestId('sbx-arena-verdict')).toContainText('近似持平', { timeout: 15_000 });
  await expect(page.getByTestId('sbx-arena-verdict')).toContainText('0.6s');
});

test('footer 8-section model notes, mobile 360/390 hygiene & shared eco page smoke', async ({ page }) => {
  await openRoute(page, '/sandbox', '[data-testid="cbo-goal-summary"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const footer = page.getByTestId('sandbox-science-footer');
  await footer.locator('summary').click();
  for (const phrase of ['固定游戏数据', '地图距离', '分流估算', '林线估算', '农田估算', '自动建造与前移', '文明差异', '模拟边界', '撒克逊人建成资源点的赠资', '吴建成军事建筑或码头的赠资']) {
    await expect(footer).toContainText(phrase);
  }
  await expectAxeClean(page, { include: '[data-testid="sandbox-science-footer"]', tags: SANDBOX_AXE_TAGS });

  for (const cfg of [
    { url: JAPANESE_25, width: 390, theme: 'light' as const },
    { url: ARMENIANS_MULE_25, width: 390, theme: 'dark' as const },
    { url: KHMER_25, width: 360, theme: 'light' as const },
  ]) {
    await openRoute(page, cfg.url, '[data-testid="sbx-time-player"]', { viewport: { width: cfg.width, height: 844 }, theme: cfg.theme });
    await seekSandboxClock(page, '25:00');
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNums(page, '[data-testid="sbx-resource-ledger"]');
    await expectNoWrappedNums(page, '[data-testid="sbx-base-stage"]');
  }
});
