/**
 * Sandbox timeline & player journey: 4D chart keyboard/legend/anti-whiteboard controls,
 * readout locking & harassment markers, animation/steps/chart tab sync, bottleneck jump,
 * wood reconciliation, same-tick sub-steps, no practice residue & responsive Axe hygiene.
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectResponsiveClean, hashParams, nextFrames, openRoute, test } from './helpers/journey';
import {
  activateSandboxAnimation,
  activateSandboxChart,
  activateSandboxSteps,
  expectWoodReconZeroResidual,
  SANDBOX_AXE_TAGS,
  seekSandboxClock,
} from './helpers/sandbox';

const FRANKS_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const FRANKS_HARASS = '/sandbox?v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2&ev=gr:720:c,rs:630:w:4:30';

test('4D timeline chart keyboard navigation, area/step toggle, anti-whiteboard & harassment readout lock', async ({ page }) => {
  await openRoute(page, FRANKS_HARASS, '[data-testid="sbx-time-player"]', { viewport: { width: 1280, height: 900 } });
  await activateSandboxChart(page);
  await expect(page.locator('.tl-row, .tl-bar')).toHaveCount(0);

  // Keyboard traverse 4 dimensions
  const dimGroup = page.getByRole('radiogroup', { name: '时间线曲线维度' });
  await dimGroup.getByRole('radio', { name: '村民分配' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '实时库存' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-series="stone"]')).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '人口与军力' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '累计采集' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(dimGroup.getByRole('radio', { name: '村民分配' })).toHaveAttribute('aria-checked', 'true');

  // Stacked area + anti-whiteboard protection + step-line restore
  await page.locator('[data-shape="area"]').click();
  await expect(page.locator('[data-series="nonGather"]')).toHaveCount(1);
  for (const id of ['food', 'wood', 'gold']) {
    await page.locator(`[data-legend-series="${id}"]`).click();
    await expect(page.locator(`[data-series="${id}"]`)).toHaveCount(0);
  }
  await page.locator('[data-legend-series="nonGather"]').click();
  await expect(page.getByTestId('tlc-wb-hint')).toBeVisible();
  await expect(page.locator('[data-series="nonGather"]')).toHaveCount(1);

  await page.locator('[data-shape="step"]').click();
  await expect(page.getByTestId('tlc-wb-hint')).toHaveCount(0);
  await expect(page.locator('[data-series="food"]')).toHaveCount(1);

  // Click harassment band locks readout without polluting ?step=
  const readout = page.getByTestId('tl-readout');
  await expect(page.getByTestId('tl-legend-harass')).toBeVisible();
  const svg = page.locator('.tlc-svg');
  await svg.scrollIntoViewIfNeeded();
  const svgRect = (await svg.boundingBox())!;
  const sBox = (await page.locator('[data-harass-win="raid_shelter"]').first().boundingBox())!;
  await svg.click({ position: { x: sBox.x - svgRect.x + sBox.width / 2, y: sBox.y - svgRect.y + sBox.height / 2 } });
  await expect(readout).toContainText('已锁定');
  await expect(readout).toContainText('外部骚扰：');
  expect(hashParams(page).get('step')).toBeNull();

  // Keyboard stepping on chart canvas & Esc unlock
  const wrap = page.locator('.tlc-svg-wrap');
  await wrap.focus();
  await page.keyboard.press('Home');
  await expect(readout).toContainText('0:00');
  await page.keyboard.press('ArrowRight');
  await expect(readout).toContainText('0:10');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tlc-unlock')).toHaveCount(0);

  // Top bottleneck jump navigates to steps tab & retains selected line when returning to chart
  await page.getByTestId('sbx-top-bottleneck-btn').click();
  await expect.poll(() => hashParams(page).get('step')).not.toBeNull();
  await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
  await activateSandboxChart(page);
  await expect(page.locator('[data-selected-step-line]')).toHaveCount(1);
});

test('animation/steps sync, bottleneck jump to paid sub-event, zero-residual ledger & same-tick siblings', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, FRANKS_25, '[data-testid="sbx-time-player"]', { viewport: { width: 1280, height: 900 } });

  // Zero practice / autofollow residue & single-column layout
  await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('sbx-rate-12')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-testid^="sbx-practice"], [data-testid="sbx-autofollow-switch"], .sbx-player-col')).toHaveCount(0);

  // Top bottleneck jump selects step 22 and syncs clock
  await seekSandboxClock(page, '19:37');
  await page.getByTestId('sbx-top-bottleneck-btn').click();
  await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', '9:35.4');
  await expect(page.locator('[data-step="22"]')).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('[data-testid="sbx-time-player"]')).toHaveCount(0);

  // Jump to paid sub-event keeps scroll stable & syncs animation wood ledger
  const beforeY = await page.evaluate(() => window.scrollY);
  await page.locator('[data-step="22"] [data-testid="sbx-jump-paid-btn"]').first().click();
  await page.waitForTimeout(80);
  await expect(page.locator('[data-step="22"] [data-testid="sbx-fin-current"]')).toContainText('9:45.3');
  expect(await page.evaluate(() => window.scrollY)).toBe(beforeY);

  await activateSandboxAnimation(page);
  await expect(page.getByTestId('sbx-clock-input')).toHaveValue('9:45.3');
  await page.getByTestId('sbx-res-tile-wood').click();
  const closing = await expectWoodReconZeroResidual(page);
  expect(closing).toBeGreaterThanOrEqual(0);

  // Same-tick sibling step switching in steps tab
  await activateSandboxSteps(page);
  await page.locator('[data-step="37"] .tl-step').click();
  const siblingBtns = page.locator('[data-step="37"] .sbx-detail-sametick button');
  await expect(siblingBtns).toHaveCount(3);
  await siblingBtns.nth(1).click();
  await expect(page.locator('[data-step="38"]')).toHaveAttribute('data-selected', 'true');

  // Key-only filter hides non-key step & offers restore all
  await page.getByTestId('sbx-filter-key').click();
  await page.getByTestId('sbx-filter-all').click();
  await expect(page.locator('[data-step="38"]')).toBeVisible();
});

test('horizon divider alignment, responsive layout hygiene & Axe WCAG AA', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, '/sandbox?v=1&civ=Bengalis&map=arena&bld=82:1&prod=83:109:1,1759:82:1&hz=25', '[data-testid="sbx-time-player"]', {
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  await activateSandboxChart(page);
  await expect(page.locator('[data-horizon-divider]')).toHaveCount(1);
  await expect(page.locator('[data-series="stone"]')).toHaveCount(1);

  await activateSandboxAnimation(page);
  await expect(page.locator('[data-testid^="sbx-growth-"], .is-growth-pill, .is-grow-hit')).toHaveCount(0, { timeout: 3000 });
  await expectAxeClean(page, { include: '.cbo-result', tags: SANDBOX_AXE_TAGS, label: 'sandbox-timeline light axe' });
  await expectResponsiveClean(page, { scope: '.cbo-result', widths: [360, 390, 1280], themes: ['light', 'dark'], label: 'sandbox-timeline' });
  await expectNoHorizontalOverflow(page);
});

test('main & mini player playback sync and positive growth feedback vs backward silence', async ({ page }) => {
  test.setTimeout(90_000);
  // 1. Main player plays to end (25:00) and replays on click
  await openRoute(page, FRANKS_25, '[data-testid="sbx-time-player"]', { viewport: { width: 1280, height: 900 } });
  const clockInput = page.getByTestId('sbx-clock-input');
  await seekSandboxClock(page, '24:59');
  await page.getByTestId('sbx-btn-play').click();
  await expect(page.getByTestId('sbx-play-status')).toContainText('已到终点', { timeout: 4_000 });
  await expect(clockInput).toHaveValue('25:00');
  await expect(page.getByTestId('sbx-btn-play')).toContainText('重播');
  await page.getByTestId('sbx-btn-play').click();
  await expect(page.getByTestId('sbx-play-status')).toContainText('播放中');
  await expect(page.getByTestId('sbx-btn-play')).toContainText('暂停');
  await page.getByTestId('sbx-btn-play').click();
  await expect(page.getByTestId('sbx-play-status')).not.toContainText('播放中');

  // 2. Mini-player at 390px advances shared clock without scrolling and pauses cleanly
  await openRoute(page, FRANKS_25, '[data-testid="sbx-time-player"]', { viewport: { width: 390, height: 844 } });
  await seekSandboxClock(page, '18:50');
  await page.getByTestId('sbx-clock-input').blur();
  await nextFrames(page, 2);
  const scrollTarget = await page.evaluate(() => {
    const player = document.querySelector('[data-testid="sbx-time-player"]')!;
    const mid = document.querySelector('.sbx-base-mid-grid')!;
    const topbar = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const playerLimit = player.getBoundingClientRect().bottom + window.scrollY - topbar;
    const midLimit = mid.getBoundingClientRect().top + window.scrollY - (window.innerHeight - 60);
    return Math.ceil(Math.max(playerLimit, midLimit) + 12);
  });
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'auto' }), scrollTarget);
  await nextFrames(page, 2);
  await expect(page.getByTestId('sbx-mini-player')).toBeVisible();
  const beforeScrollY = await page.evaluate(() => window.scrollY);
  const beforeClock = await page.getByTestId('sbx-clock-input').inputValue();
  await page.getByTestId('sbx-mini-play').click();
  await expect(page.getByTestId('sbx-play-status')).toContainText('播放中');
  await expect.poll(() => page.getByTestId('sbx-clock-input').inputValue()).not.toBe(beforeClock);
  expect(await page.evaluate(() => window.scrollY)).toBe(beforeScrollY);
  await page.getByTestId('sbx-mini-play').click();
  await expect(page.getByTestId('sbx-play-status')).not.toContainText('播放中');

  // 3. Forward seek triggers positive growth badges; backward seek stays silent
  await openRoute(page, '/sandbox?v=1&civ=Franks', '[data-testid="sbx-time-player"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-testid^="sbx-growth-"]')).toHaveCount(0);
  await seekSandboxClock(page, '0:00');
  await seekSandboxClock(page, '1:15.1');
  await expect(page.getByTestId('sbx-growth-villager-food')).toHaveText('+4');
  await expect(page.getByTestId('sbx-growth-building-70')).toHaveText('建成 +2');
  expect(await page.locator('.is-grow-hit').count()).toBeGreaterThan(0);
  await seekSandboxClock(page, '0:00');
  await expect(page.locator('[data-testid^="sbx-growth-"]')).toHaveCount(0);
});
