/**
 * Sandbox simulation mechanics journey: camp crowding & auto-camps (Issue 2387),
 * woodline degradation, local refresh & Armenian zero-wood mule cart move,
 * Muisca settlement & Khmer zero-false-positive farm handling (Issue 2388),
 * clarity/growth feedback & footer 8-section model notes.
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
const MUISCA_25 = '/sandbox?v=1&civ=Muisca&age=3&bld=109:2&tech=13,14,202,203,213&prod=83:109:3&hz=25';
const KHMER_25 = '/sandbox?v=1&civ=Khmer&age=3&bld=101:2&tech=14,202,203,213&prod=83:109:1,38:101:2&hz=25';

test('auto-camps & woodline refresh: Franks/Japanese 25m ledger jump vs 15m short game restraint', async ({ page }) => {
  test.setTimeout(90_000);
  // 1. Franks 3TC 25m: auto-camps/refresh visible in horizon snap, step jump & wood recon
  await openRoute(page, FRANKS_3TC_25, '[data-testid="sbx-time-player"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await openHorizonSnap(page, '法兰克');
  await expect(page.getByTestId('cbo-horizon-auto-camps')).toContainText(/自动增营\s+\d+/);
  expect(await page.getByTestId('cbo-horizon-snap').innerText()).toMatch(/自动增营\s+[1-9]\d*|刷新伐木场\s+[1-9]\d*|补农田交存点\s+[1-9]\d*/);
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

  // Seek backward clears spend-summary auto-camp item
  await seekSandboxClock(page, '1:00');
  await expect(page.getByTestId('sbx-spend-summary')).not.toContainText(/自动增营|刷新贴林/);

  // 2. Japanese 25m: local lumber camp refresh recorded
  await openRoute(page, JAPANESE_25, '[data-testid="sbx-time-player"]');
  await openHorizonSnap(page, '日本');
  expect(await page.getByTestId('cbo-horizon-snap').innerText()).toMatch(/刷新伐木场\s+[1-9]\d*/);

  // 3. Short 15m game triggers 0 auto-camps
  await openRoute(page, SHORT_FEUDAL_15, '[data-testid="sbx-time-player"]');
  await openHorizonSnap(page, '通用');
  await expect(page.getByTestId('cbo-horizon-auto-camps')).toContainText('自动增营 0');
});

test('Armenian zero-wood mule cart move, Muisca settlement & Khmer zero-false-positive farms', async ({ page }) => {
  test.setTimeout(90_000);
  // 1. Armenians 25m: zero-wood mule cart move (0, never -0)
  await openRoute(page, ARMENIANS_MULE_25, '[data-testid="sbx-time-player"]', { viewport: { width: 1280, height: 900 }, theme: 'dark' });
  await openHorizonSnap(page, '亚美尼亚');
  await expect(page.getByTestId('cbo-horizon-snap')).toContainText(/骡车前移\s+[1-9]\d*\s*次/);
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

  // 2. Muisca settlement
  await openRoute(page, MUISCA_25, '[data-testid="sbx-time-player"]', { theme: 'light' });
  await openHorizonSnap(page, '穆伊斯卡');
  await expect(page.getByTestId('cbo-horizon-auto-camps')).toContainText(/自动增营\s+\d+/);
  await expect(page.getByTestId('cbo-horizon-snap')).not.toContainText('骡车前移');

  // 3. Khmer zero false-positive farm drop-off warnings
  await openRoute(page, KHMER_25, '[data-testid="sbx-time-player"]');
  await openHorizonSnap(page, '高棉');
  await expect(page.getByTestId('cbo-horizon-snap')).not.toContainText('补农田交存点');
  const resultText = await page.locator('.cbo-result').innerText();
  expect(resultText).not.toContain('农田免回仓未计入');
  expect(await page.locator('.cbo-result ol:empty, .cbo-result ul:empty').count()).toBe(0);

  await page.getByTestId('sbx-edit-config-btn').click();
  await expect(page.getByTestId('cbo-goal-summary')).toContainText('高棉农田直接入库，外圈也不用回仓');
});

test('footer 8-section model notes, mobile 360/390 hygiene & shared eco page smoke', async ({ page }) => {
  await openRoute(page, '/sandbox', '[data-testid="cbo-goal-summary"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const footer = page.getByTestId('sandbox-science-footer');
  await footer.locator('summary').click();
  for (const phrase of ['固定游戏数据', '地图距离', '分流估算', '林线估算', '农田估算', '自动建造与前移', '文明差异', '模拟边界']) {
    await expect(footer).toContainText(phrase);
  }
  await expectAxeClean(page, { include: '[data-testid="sandbox-science-footer"]', tags: SANDBOX_AXE_TAGS });

  // Mobile 360 & 390 dark/light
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
