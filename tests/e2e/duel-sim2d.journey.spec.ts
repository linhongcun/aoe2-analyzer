/**
 * Duel 2D simulation journey: Canvas playback, speed & markers, deterministic vs stochastic seeds,
 * 10-run multi-sample, over-120 & worker-error retry recovery, and 2D breakeven probe.
 */
import { AXE_WCAG21, buildMixedDuelHash, canvasPixelSignature, installFailFirstWorker } from './helpers/duel';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  openRoute,
  test,
  withWatchedTab,
} from './helpers/journey';

const AB = 'a=359.Byzantines.4.f.&b=569.Franks.4.f.';

test('2D Canvas playback, speed controls, end-frame sync, share image & sticky mobile bar', async ({ page }) => {
  await openRoute(page, '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27', '[data-t="battle-replay"]', {
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
  const replay = page.locator('[data-t="battle-replay"]');
  await expect(replay.locator('[data-t="replay-stage-svg"]')).toHaveCount(0);
  const lightSig = await canvasPixelSignature(page);
  expect(lightSig).not.toBe('');

  // Theme switch redraws canvas live
  await applyTheme(page, 'dark');
  await page.waitForTimeout(100);
  expect(await canvasPixelSignature(page)).not.toBe(lightSig);
  await applyTheme(page, 'light');

  // Speed & play/pause/replay
  const speedGroup = replay.getByRole('radiogroup', { name: '回放倍速' });
  await speedGroup.getByRole('radio', { name: '5×', exact: true }).click();
  await replay.getByRole('button', { name: '播放', exact: true }).click();
  await page.waitForTimeout(250);
  await replay.getByRole('button', { name: '暂停', exact: true }).click();
  expect(await replay.locator('[data-t="replay-time"]').textContent()).not.toMatch(/^0 \/ /);

  // End frame matches outcome head & trade row
  await replay.locator('[data-t="replay-marker-end"]').click();
  const aAlive = Number((await replay.locator('[data-t="replay-live-alive-a"]').textContent())?.trim());
  const aLost = Number((await replay.locator('[data-t="replay-live-lost-a"]').textContent())?.trim());
  const bLost = Number((await replay.locator('[data-t="replay-live-lost-b"]').textContent())?.trim());
  expect(aAlive).toBeGreaterThan(0);
  await expect(page.locator('[data-t="duel-outcome-head"]')).toContainText(`终局存活 ${aAlive} / 17`);
  await expect(page.locator('[data-t="pk-trade-value"]')).toHaveText(`1 : ${(bLost / aLost).toFixed(2)}`);

  // Share card preview
  await page.getByRole('button', { name: '生成分享图', exact: true }).click();
  await expect(page.locator('.share-preview img')).toBeVisible();

  // Mobile sticky bar stays synchronized
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId('duel-sticky-result')).toContainText(`剩余 ${aAlive} 个单位`);
  await expectNoHorizontalOverflow(page);
});

test('deterministic vs stochastic seed URL roundtrip, swap preservation & 10-run multi-sample', async ({ page, context }) => {
  // Deterministic melee hides retry/multi-run and cleans stale seed
  const meleeUrl = '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27';
  await openRoute(page, `${meleeUrl}&seed=573671`, '[data-t="replay-deterministic"]', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="replay-deterministic"]')).toContainText('不影响本局结果');
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);

  // Stochastic gunpowder writes seed, reproduces in new tab, survives swap & runs 10-sample
  await openRoute(page, '/duel?a=5.Turks.4.c.&b=569.Franks.4.c.&m=n&na=20&nb=10', '[data-t="replay-retry-seed"]');
  await page.locator('[data-t="replay-retry-seed"]').click();
  await expect(page).toHaveURL(/seed=\d+/);
  const customSeed = hashParams(page).get('seed');
  const seededHeadline = (await page.locator('#duel-res .duel-win').textContent()) ?? '';

  await withWatchedTab(context, async (tab) => {
    await tab.goto(page.url());
    await expect(tab.locator('#duel-res .duel-win')).toHaveText(seededHeadline);
  });

  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(hashParams(page).get('seed')).toBe(customSeed);
  await page.locator('[data-t="replay-reset-seed"]').click();
  await expect(page).not.toHaveURL(/seed=/);

  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-panel"]')).toContainText('有效返回 10 / 10 局', { timeout: 15_000 });
  await page.locator('#duel-na').fill('15');
  await expect(page.locator('[data-t="replay-multi-panel"]')).toHaveCount(0);

  // Mixed stochastic preserves seed on swap
  const qMix = buildMixedDuelHash(
    { civ: 'Turks', age: '4', techs: [], rows: [{ uid: '5', qty: '20' }] },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] },
  );
  await openRoute(page, qMix, '[data-t="replay-retry-seed"]');
  await page.locator('[data-t="replay-retry-seed"]').click();
  await expect(page).toHaveURL(/seed=\d+/);
  const mixSeed = hashParams(page).get('seed');
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(hashParams(page).get('seed')).toBe(mixSeed);
});

test('2D breakeven threshold probe, stale recalculation, 200 cap & mode-switch cleanup', async ({ page }) => {
  await openRoute(page, `/duel?${AB}&m=n&na=10&nb=10`, '#duel-res', { viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-n"]')).toHaveText('18 人');
  await expect(page.locator('#duel-be .be-tab > [data-n]')).toHaveCount(3);
  await expect(page).toHaveURL(/be=1/);
  await expect(page.locator('#duel-be .be-tab > [data-n="18"]')).toContainText('2D A 胜', { timeout: 15_000 });
  await page.locator('[data-t="be-open-primary"]').click();
  await expect(page.locator('#duel-na')).toHaveValue('18');
  await expect(page.locator('#duel-res [data-t="duel-engine-pill"]')).toHaveText('2D 逐单位仿真');

  // 1v1 stale & recalculate
  await openRoute(page, `/duel?${AB}&m=1`, '#duel-res');
  await page.getByRole('button', { name: '算盈亏平衡' }).click();
  await expect(page.locator('[data-t="be-n"]')).toHaveText('2 人');
  await page.getByRole('radio', { name: '无科技' }).first().click();
  await expect(page.locator('[data-t="be-stale"]')).toContainText('参数已变，请重新计算');
  await page.getByRole('button', { name: '重新计算' }).click();
  await expect(page.locator('[data-t="be-stale"]')).toHaveCount(0);

  // 200 cap & mode switch clears be=1
  await page.goto('about:blank');
  await openRoute(page, '/duel?a=83.Franks.4..&b=569.Franks.4.f.&m=n&na=10&nb=200&be=1', '[data-t="be-cap"]');
  await expect(page.locator('[data-t="be-cap"] b')).toHaveText('200 个以内未找到稳定获胜门槛');
  await page.getByRole('radio', { name: '1v1', exact: true }).click();
  await expect(page).not.toHaveURL(/be=1/);
});

test('120v120 canvas, over-cap & Petard fallbacks, rapid-edit stability & worker error retry', async ({ page, context }) => {
  // Over-cap fallback & Petard static fallback
  await openRoute(page, '/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=150&nb=150', '#duel-res', {
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析');
  await expect(page.locator('[data-t="replay-fallback"]')).toHaveAttribute('data-fallback-kind', 'over-unit-cap');
  await expect(page.locator('[role="alert"]')).toHaveCount(0);

  await openRoute(page, '/duel?a=440.Franks.4.f.&b=359.Japanese.4.f.&m=1', '#duel-res');
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('静态对照');

  // 120v120 direct 2D & rapid na edits
  await openRoute(page, '/duel?a=359.Goths.4.f.&b=569.Franks.4.f.&m=n&na=120&nb=120', '[data-t="battle-replay"]');
  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真');
  const na = page.locator('#duel-na');
  for (const val of ['10', '20', '30', '17']) await na.fill(val);
  await expect(page.locator('[data-t="replay-A"]')).toContainText('/ 17 个单位');

  // Worker error fallback & in-place retry recovery (single + mixed)
  await withWatchedTab(context, async (errPage) => {
    await installFailFirstWorker(errPage);
    await errPage.setViewportSize({ width: 1280, height: 900 });
    await errPage.goto('./#/duel?a=1227.Bulgarians.4.f.&b=569.Franks.4.f.&m=n&na=120&nb=120');
    await expect(errPage.locator('[data-t="replay-fallback"][data-fallback-kind="worker-error"]')).toBeVisible();
    await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析');
    const urlBefore = errPage.url();
    await errPage.locator('[data-t="replay-worker-retry"]').click();
    await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真', { timeout: 15_000 });
    expect(errPage.url()).toBe(urlBefore);

    const qMix120 = buildMixedDuelHash(
      { civ: 'Goths', age: '4', techs: [], rows: [{ uid: '359', qty: '120' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '120' }] },
    );
    await errPage.goto(`./#${qMix120}`);
    await expect(errPage.locator('[data-t="replay-fallback"][data-fallback-kind="worker-error"]')).toBeVisible();
    await errPage.locator('[data-t="replay-worker-retry"]').click();
    await expect(errPage.locator('[data-t="duel-engine-pill"]').first()).toHaveText('2D 逐单位仿真', { timeout: 15_000 });
  });

  await expectNoWrappedNums(page, '#duel');
  await expectAxeClean(page, { include: '#duel', tags: AXE_WCAG21, label: 'duel-sim2d axe' });
});
