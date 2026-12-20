/** #2471: 回看滚动中途接管与矮屏密集列表的获焦滑块可见性。 */
import { replayViewState } from './helpers/duel';
import { expect, openRoute, test, withIsolatedPage, type Page } from './helpers/journey';
import {
  installControlledSmoothScroll,
  installRangeFocusProbe,
  installScrollBehaviorRecorder,
  rangeFocusProbeSamples,
  readControlledScrollCalls,
  readRangePresentation,
  readRangeSafetyGeometry,
  readScrollBehaviorCalls,
} from './helpers/duelReview';

const PAL_HALB_1V1 = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1';
const ELEPHANT_MIRROR = '/duel?a=558.Persians.4.f&b=558.Persians.4.f&m=1';
const FIRST_HIT = '[data-t="duel-hit-point-ab-a-0"]';
const MID_HIT = '[data-t="duel-hit-point-ba-b-2"]';
const RANGE = '[data-t="replay-range"]';

async function beginControlledReview(page: Page, useTouchActivation = false) {
  const midHit = page.locator(MID_HIT);
  await midHit.scrollIntoViewIfNeeded();
  if (useTouchActivation) await midHit.tap();
  else await midHit.click();
  await expect.poll(async () => (await readControlledScrollCalls(page)).length).toBe(1);
  await page.waitForTimeout(120);
  const [firstCall] = await readControlledScrollCalls(page);
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(firstCall?.behavior).toBe('smooth');
  expect(Math.abs(scrollY - firstCall!.scrollY)).toBeGreaterThan(20);
  expect(Math.abs(scrollY - firstCall!.top)).toBeGreaterThan(20);
  return firstCall!;
}

async function expectScrollFrozenAfter(page: Page, scrollY: number, tolerance = 1) {
  await page.waitForTimeout(760);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollY)).toBeLessThan(tolerance);
}

test('自动滚动中途滚轮、重选、调节滑块和原生调用播放均接管且旧请求不覆盖', async ({ browser }) => {
  test.setTimeout(120_000);
  for (const action of ['wheel', 'reselect', 'range', 'play'] as const) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: { width: 1280, height: 900 } });
        await installControlledSmoothScroll(page);
        const firstCall = await beginControlledReview(page);
        const range = page.locator(RANGE);
        const play = page.locator('.br-btn-pri');
        if (action === 'wheel') {
          await page.mouse.wheel(0, 4);
          const frozenY = await page.evaluate(() => window.scrollY);
          await expectScrollFrozenAfter(page, frozenY, 8);
          expect((await readControlledScrollCalls(page)).map((call) => call.behavior)).toEqual(['smooth', 'auto']);
        } else if (action === 'reselect') {
          await page.locator(FIRST_HIT).evaluate((el) => (el as HTMLElement).click());
          await expect.poll(async () => (await replayViewState(page)).timeText).toBe('0.5 秒');
          await page.waitForTimeout(760);
          const calls = await readControlledScrollCalls(page);
          expect(calls.map((call) => call.behavior)).toEqual(['smooth', 'auto', 'smooth']);
          expect(Math.abs((await page.evaluate(() => window.scrollY)) - calls[2]!.top)).toBeLessThan(2);
          const state = await replayViewState(page);
          expect(state.activeTestId).toBe('replay-range');
          expect(state.playText).toBe('播放');
        } else if (action === 'range') {
          await range.evaluate((el) => (el as HTMLInputElement).focus({ preventScroll: true }));
          await page.keyboard.press('ArrowRight');
          const frozenY = await page.evaluate(() => window.scrollY);
          await expectScrollFrozenAfter(page, frozenY);
          expect((await readControlledScrollCalls(page)).map((call) => call.behavior)).toEqual(['smooth', 'auto']);
          const state = await replayViewState(page);
          expect(state.timeText).toBe('5.1 秒');
          expect(state.activeTestId).toBe('replay-range');
        } else {
          await play.evaluate((el) => (el as HTMLElement).click());
          await expect(play).toContainText('暂停');
          const frozenY = await page.evaluate(() => window.scrollY);
          await expectScrollFrozenAfter(page, frozenY);
          expect((await readControlledScrollCalls(page)).map((call) => call.behavior)).toEqual(['smooth', 'auto']);
          const state = await replayViewState(page);
          expect(state.timeText).not.toBe('5 秒');
          expect(state.playText).toBe('暂停');
          expect(state.activeTestId).toBe('battle-replay');
        }
        expect(firstCall.top).toBeGreaterThan(0);
      },
      { width: 1280, height: 900 },
    );
  }
});

test('移动触控滚动在自动回看中途接管', async ({ browser }) => {
  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: { width: 390, height: 850 } });
      await installControlledSmoothScroll(page);
      await beginControlledReview(page, true);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 500, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: 480, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: 460, id: 1 }] });
      await page.waitForTimeout(60);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const frozenY = await page.evaluate(() => window.scrollY);
      await expectScrollFrozenAfter(page, frozenY, 8);
      expect((await readControlledScrollCalls(page)).map((call) => call.behavior)).toEqual(['smooth', 'auto']);
      const state = await replayViewState(page);
      expect(state.timeText).toBe('5 秒');
      expect(state.playText).toBe('播放');
    },
    { width: 390, height: 850 },
    { isMobile: true, hasTouch: true },
  );
});

test('矮屏密集列表 Enter 回看优先露出获焦滑块，减少动态只即时到位一次', async ({ browser }) => {
  test.setTimeout(100_000);
  for (const reducedMotion of [false, true] as const) {
    await withIsolatedPage(
      browser,
      async (page) => {
        if (reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
        await openRoute(page, ELEPHANT_MIRROR, '[data-t="duel-hit-list-details"]', { viewport: { width: 327, height: 567 } });
        await installRangeFocusProbe(page);
        await installScrollBehaviorRecorder(page);
        const details = page.locator('[data-t="duel-hit-list-details"]');
        await details.locator('summary').click();
        const row = details.locator('[data-t="duel-hit-list-b-15"]');
        await expect(row).toContainText('30.8 秒');
        await expect(row).toContainText('B 打 A');
        await expect(row).toContainText('采样 16');
        await row.scrollIntoViewIfNeeded();
        await row.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator(RANGE)).toBeFocused();
        await expect.poll(async () => (await readRangeSafetyGeometry(page)).timeText).toBe('30.8 秒');
        await page.waitForTimeout(reducedMotion ? 160 : 1400);

        const geometry = await readRangeSafetyGeometry(page);
        expect([geometry.viewportWidth, geometry.viewportHeight]).toEqual([327, 567]);
        expect(geometry.safeTop).toBeCloseTo(68, 1);
        expect(geometry.rangeTop - 4).toBeGreaterThanOrEqual(geometry.safeTop - 1);
        expect(geometry.rangeBottom + 4).toBeLessThanOrEqual(geometry.safeBottom + 1);
        expect(geometry.playBottom).toBeGreaterThan(geometry.safeBottom);
        expect(geometry.timeText).toBe('30.8 秒');
        expect(geometry.detailsOpen).toBe(true);
        expect(geometry.activeTestId).toBe('replay-range');
        expect([geometry.outlineStyle, geometry.outlineWidth, geometry.outlineOffset]).toEqual(['solid', '2px', '2px']);
        const focusSamples = await rangeFocusProbeSamples(page);
        expect(focusSamples).toHaveLength(1);
        expect(focusSamples[0]).toMatchObject({ outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '2px' });
        const behaviors = (await readScrollBehaviorCalls(page)).map((call) => call.behavior);
        if (reducedMotion) expect(behaviors).toEqual(['auto']);
        else expect(behaviors[0]).toBe('smooth');
      },
      { width: 327, height: 567 },
      { isMobile: true, hasTouch: true },
    );
  }
});

test('矮屏滚动未稳时玩家滚轮接管后不再执行旧滚动或校正', async ({ browser }) => {
  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, ELEPHANT_MIRROR, '[data-t="duel-hit-list-details"]', { viewport: { width: 327, height: 567 } });
      await installControlledSmoothScroll(page);
      const details = page.locator('[data-t="duel-hit-list-details"]');
      await details.locator('summary').click();
      const row = details.locator('[data-t="duel-hit-list-b-15"]');
      await row.scrollIntoViewIfNeeded();
      await row.evaluate((el) => {
        (el as HTMLElement).focus();
        (el as HTMLElement).click();
      });
      await expect.poll(async () => (await readControlledScrollCalls(page)).length).toBe(1);
      await page.waitForTimeout(120);
      await page.mouse.wheel(0, 4);
      const frozenY = await page.evaluate(() => window.scrollY);
      await expectScrollFrozenAfter(page, frozenY, 8);
      expect((await readControlledScrollCalls(page)).map((call) => call.behavior)).toEqual(['smooth', 'auto']);
      const geometry = await readRangeSafetyGeometry(page);
      expect(geometry.timeText).toBe('30.8 秒');
      expect(geometry.detailsOpen).toBe(true);
      expect(geometry.activeTestId).toBe('replay-range');
      const rangePres = await readRangePresentation(page);
      expect(rangePres.outlineStyle).toBe('solid');
      expect(rangePres.className).toContain('br-range-review-focus');
    },
    { width: 327, height: 567 },
    { isMobile: true, hasTouch: true },
  );
});
