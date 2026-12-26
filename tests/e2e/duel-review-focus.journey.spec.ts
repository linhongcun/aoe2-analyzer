/** #2471: 1v1 回看的主动接管、科技摘要持焦与合成激活即时焦点框。 */
import { ensureDuelSideExpanded, expectReplayAligned, replayViewState } from './helpers/duel';
import { expect, openRoute, test, withIsolatedPage, type Page } from './helpers/journey';
import {
  activeElementSnapshot,
  heldAnimationFrameCount,
  holdAnimationFrames,
  installRangeFocusProbe,
  rangeFocusProbeSamples,
  readRangePresentation,
  releaseHeldAnimationFrames,
} from './helpers/duelReview';

const PAL_HALB_1V1 = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1';
const FIRST_HIT = '[data-t="duel-hit-point-ab-a-0"]';
const MID_HIT = '[data-t="duel-hit-point-ba-b-2"]';
const TECH_SUMMARY_A = '#duel-a details.duel-tech > summary';
const TECH_SUMMARY_B = '#duel-b details.duel-tech > summary';
const TECH_DETAILS_A = '#duel-a details.duel-tech';
const TECH_DETAILS_B = '#duel-b details.duel-tech';

const VIEWPORTS = [
  { label: 'desktop', viewport: { width: 1280, height: 900 }, safeTop: 72, mobile: false },
  { label: 'mobile', viewport: { width: 390, height: 850 }, safeTop: 68, mobile: true },
] as const;

async function activateHeldFirstHit(page: Page) {
  const firstHit = page.locator(FIRST_HIT);
  await firstHit.scrollIntoViewIfNeeded();
  await holdAnimationFrames(page);
  await firstHit.click();
  await expect.poll(async () => (await replayViewState(page)).timeText).toBe('0.5 秒');
  await expect(page.locator('[data-t="replay-live-hp-a"]')).toHaveText('155');
  await expect(page.locator('[data-t="replay-live-hp-b"]')).toHaveText('45');
  expect(await heldAnimationFrameCount(page)).toBeGreaterThan(0);
}

test('回看待执行窗口内的原生正反向 Tab 不被旧回看夺走', async ({ browser }) => {
  test.setTimeout(120_000);
  for (const view of VIEWPORTS) {
    for (const key of ['Shift+Tab', 'Tab'] as const) {
      await withIsolatedPage(
        browser,
        async (page) => {
          await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: view.viewport });
          await ensureDuelSideExpanded(page, 'a');
          await activateHeldFirstHit(page);
          await page.keyboard.press(key);
          const moved = await activeElementSnapshot(page);
          expect(moved.testId).not.toBe('battle-replay');
          expect(moved.testId).not.toBe('replay-range');
          expect(moved.testId).not.toBe('duel-hit-point-ab-a-0');
          expect(moved.tag).not.toBe('');

          await releaseHeldAnimationFrames(page);
          await page.waitForTimeout(80);
          const afterRelease = await activeElementSnapshot(page);
          expect([afterRelease.testId, afterRelease.tag, afterRelease.text]).toEqual([moved.testId, moved.tag, moved.text]);
          expect(Math.abs(afterRelease.scrollY - moved.scrollY)).toBeLessThan(1);
          const state = await replayViewState(page);
          expect(state.timeText).toBe('0.5 秒');
          expect(state.playText).toBe('播放');
          expect(state.activeTestId).toBe(afterRelease.testId);

          await page.keyboard.press(key);
          const secondStop = await activeElementSnapshot(page);
          expect([secondStop.testId, secondStop.text]).not.toEqual([afterRelease.testId, afterRelease.text]);
          expect(secondStop.testId).not.toBe('battle-replay');
        },
        view.viewport,
        { isMobile: view.mobile, hasTouch: view.mobile },
      );
    }
  }
});

test('切局与离开当前页时待执行回看失效，不迟到聚焦', async ({ browser }) => {
  test.setTimeout(60_000);
  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: { width: 1280, height: 900 } });
      await ensureDuelSideExpanded(page, 'a');
      await activateHeldFirstHit(page);
      const resourceMode = page.getByRole('radio', { name: '等资源', exact: true });
      await resourceMode.click();
      await expect(resourceMode).toBeChecked();
      const moved = await activeElementSnapshot(page);
      await releaseHeldAnimationFrames(page);
      await page.waitForTimeout(80);
      const afterRelease = await activeElementSnapshot(page);
      expect([afterRelease.testId, afterRelease.tag, afterRelease.text]).toEqual([moved.testId, moved.tag, moved.text]);
      expect(afterRelease.testId).not.toBe('battle-replay');
      expect(afterRelease.testId).not.toBe('replay-range');
    },
    { width: 1280, height: 900 },
  );

  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: { width: 1280, height: 900 } });
      await ensureDuelSideExpanded(page, 'a');
      await activateHeldFirstHit(page);
      const preLeaveRafCount = await page.evaluate(() => ((window as { __heldRafQueue?: unknown[] }).__heldRafQueue ?? []).length);
      await page.evaluate(() => {
        window.location.hash = '/';
      });
      await expect(page.locator('[data-t="battle-replay"]')).toHaveCount(0);
      const staleHeldBeforeLeave = await page.evaluate(
        (n) => ((window as { __heldRafQueue?: (((t: number) => void) | undefined)[] }).__heldRafQueue ?? []).slice(0, n).filter(Boolean).length,
        preLeaveRafCount,
      );
      expect(staleHeldBeforeLeave).toBe(0);
      await releaseHeldAnimationFrames(page);
      await page.waitForTimeout(80);
      expect(await page.locator('[data-t="battle-replay"], [data-t="replay-range"]')).toHaveCount(0);
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
    },
    { width: 1280, height: 900 },
  );
});

test('科技摘要聚焦先于确认、确认先于放行、稳定后原生导航三路均保留', async ({ browser }) => {
  test.setTimeout(150_000);
  for (const view of VIEWPORTS) {
    for (const enterBeforeRelease of [false, true] as const) {
      await withIsolatedPage(
        browser,
        async (page) => {
          await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: view.viewport });
          await ensureDuelSideExpanded(page, 'a');
          await activateHeldFirstHit(page);
          const summary = page.locator(TECH_SUMMARY_A);
          const details = page.locator(TECH_DETAILS_A);
          await summary.evaluate((el) => (el as HTMLElement).focus());
          await expect(summary).toBeFocused();
          if (enterBeforeRelease) await page.keyboard.press('Enter');
          const beforeRelease = await activeElementSnapshot(page);
          await releaseHeldAnimationFrames(page);
          await page.waitForTimeout(80);

          await expect(summary).toBeFocused();
          await expect(details).toHaveJSProperty('open', enterBeforeRelease);
          if (!enterBeforeRelease) await page.keyboard.press('Enter');
          await expect(details).toHaveJSProperty('open', true);
          await expect(summary).toBeFocused();
          const afterRelease = await activeElementSnapshot(page);
          expect(Math.abs(afterRelease.scrollY - beforeRelease.scrollY)).toBeLessThan(1);
          expect((await replayViewState(page)).timeText).toBe('0.5 秒');
        },
        view.viewport,
        { isMobile: view.mobile, hasTouch: view.mobile },
      );
    }

    await withIsolatedPage(
      browser,
      async (page) => {
        await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: view.viewport });
        await ensureDuelSideExpanded(page, 'a');
        await ensureDuelSideExpanded(page, 'b');
        const firstHit = page.locator(FIRST_HIT);
        await firstHit.scrollIntoViewIfNeeded();
        await firstHit.click();
        await expectReplayAligned(page, view.safeTop);
        const shiftTabUntil = async (selector: string) => {
          for (let step = 0; step < 40; step++) {
            if (await page.locator(selector).evaluate((el) => document.activeElement === el)) return true;
            await page.keyboard.press('Shift+Tab');
          }
          return false;
        };
        const summaryB = page.locator(TECH_SUMMARY_B);
        const summaryA = page.locator(TECH_SUMMARY_A);
        expect(await shiftTabUntil(TECH_SUMMARY_B)).toBe(true);
        await page.keyboard.press('Enter');
        await expect(page.locator(TECH_DETAILS_B)).toHaveJSProperty('open', true);
        await expect(summaryB).toBeFocused();
        expect(await shiftTabUntil(TECH_SUMMARY_A)).toBe(true);
        await page.keyboard.press('Enter');
        await expect(page.locator(TECH_DETAILS_A)).toHaveJSProperty('open', true);
        await expect(page.locator(TECH_DETAILS_B)).toHaveJSProperty('open', true);
        await expect(summaryA).toBeFocused();
        expect((await replayViewState(page)).timeText).toBe('0.5 秒');
      },
      view.viewport,
      { isMobile: view.mobile, hasTouch: view.mobile },
    );
  }
});


test('高屏同屏与普通屏指针回点科技摘要均取消旧回看并展开持焦', async ({ browser }) => {
  test.setTimeout(90_000);
  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: { width: 1280, height: 1700 } });
      await ensureDuelSideExpanded(page, 'a');
      await page.evaluate(() => window.scrollTo({ top: 700, behavior: 'auto' }));
      const firstHit = page.locator(FIRST_HIT);
      const summaryA = page.locator(TECH_SUMMARY_A);
      await expect(firstHit).toBeVisible();
      await expect(summaryA).toBeVisible();
      await firstHit.click();
      await summaryA.click();
      await page.waitForTimeout(350);
      await expect(page.locator(TECH_DETAILS_A)).toHaveJSProperty('open', true);
      await expect(summaryA).toBeFocused();
      expect((await replayViewState(page)).timeText).toBe('0.5 秒');
      const finalY = await page.evaluate(() => window.scrollY);
      expect(finalY).toBeLessThan(1200);
    },
    { width: 1280, height: 1700 },
  );

  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: { width: 1280, height: 900 } });
      await ensureDuelSideExpanded(page, 'a');
      await activateHeldFirstHit(page);
      const summaryA = page.locator(TECH_SUMMARY_A);
      await summaryA.scrollIntoViewIfNeeded();
      await summaryA.click();
      await expect(page.locator(TECH_DETAILS_A)).toHaveJSProperty('open', true);
      await expect(summaryA).toBeFocused();
      const clicked = await activeElementSnapshot(page);
      await releaseHeldAnimationFrames(page);
      await page.waitForTimeout(80);
      const afterRelease = await activeElementSnapshot(page);
      expect([afterRelease.testId, afterRelease.tag, afterRelease.text]).toEqual([clicked.testId, clicked.tag, clicked.text]);
      expect(Math.abs(afterRelease.scrollY - clicked.scrollY)).toBeLessThan(1);
      await expect(page.locator(TECH_DETAILS_A)).toHaveJSProperty('open', true);
      await expect(summaryA).toBeFocused();
    },
    { width: 1280, height: 900 },
  );
});

test('鼠标操作后原生合成激活在首个焦点事件即给滑块完整焦点框，含高屏免滚、深色与禁用滑块兜底', async ({ browser }) => {
  test.setTimeout(120_000);
  for (const [view, theme, expectedColor] of [
    [VIEWPORTS[0], 'light', 'rgb(15, 118, 110)'],
    [VIEWPORTS[1], 'dark', 'rgb(94, 234, 212)'],
  ] as const) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: view.viewport, theme });
        await installRangeFocusProbe(page);
        const firstHit = page.locator(FIRST_HIT);
        await firstHit.scrollIntoViewIfNeeded();
        await firstHit.click();
        await expectReplayAligned(page, view.safeTop);

        await page.locator(MID_HIT).evaluate((el) => {
          (el as HTMLElement).focus();
          (el as HTMLElement).click();
        });
        const range = page.locator('[data-t="replay-range"]');
        await expect(range).toBeFocused();
        const focusSamples = await rangeFocusProbeSamples(page);
        expect(focusSamples).toHaveLength(1);
        expect(focusSamples[0]).toMatchObject({
          outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '2px', outlineColor: expectedColor,
        });
        expect(focusSamples[0]?.className).toContain('br-range-review-focus');
        const beforeFirstKey = await readRangePresentation(page);
        expect(beforeFirstKey).toMatchObject({
          focused: true, outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '2px', outlineColor: expectedColor,
        });

        await expectReplayAligned(page, view.safeTop);
        let state = await replayViewState(page);
        expect(state.timeText).toBe('5 秒');
        expect(state.activeTestId).toBe('replay-range');
        expect(state.activeOutlineStyle).toBe('solid');
        await page.keyboard.press('ArrowRight');
        await expect(range).toHaveAttribute('aria-valuetext', '5.1 秒，近战接敌 · 换血中');
        expect((await readRangePresentation(page)).outlineStyle).toBe('solid');
        await page.keyboard.press('ArrowLeft');
        await expect(range).toHaveAttribute('aria-valuetext', '5 秒，近战接敌 · 换血中');
        await page.keyboard.press('Tab');
        await expect(page.locator('.br-btn-pri')).toBeFocused();
        expect((await readRangePresentation(page)).outlineStyle).toBe('none');
        expect((await readRangePresentation(page)).className).not.toContain('br-range-review-focus');
        state = await replayViewState(page);
        expect(state.playText).toBe('播放');
      },
      view.viewport,
      { isMobile: view.mobile, hasTouch: view.mobile },
    );
  }

  await withIsolatedPage(
    browser,
    async (page) => {
      await openRoute(page, PAL_HALB_1V1, '[data-t="battle-replay"]', { viewport: { width: 1280, height: 1600 } });
      await installRangeFocusProbe(page);
      const scrollTargetY = await page.evaluate(() => Math.max(0, Math.round(window.scrollY + (document.querySelector('[data-t="duel-outcome-head"]')?.getBoundingClientRect().top ?? 0) - 120)));
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'auto' }), scrollTargetY);
      await expect.poll(async () => (await replayViewState(page)).scrollY).toBe(scrollTargetY);
      await page.locator(FIRST_HIT).click();
      await page.waitForTimeout(160);
      expect((await replayViewState(page)).scrollY).toBe(scrollTargetY);
      await page.locator(MID_HIT).evaluate((el) => {
        (el as HTMLElement).focus();
        (el as HTMLElement).click();
      });
      await expect(page.locator('[data-t="replay-range"]')).toBeFocused();
      expect((await replayViewState(page)).scrollY).toBe(scrollTargetY);
      expect((await readRangePresentation(page))).toMatchObject({
        focused: true, outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '2px', outlineColor: 'rgb(15, 118, 110)',
      });
      // 禁用滑块兜底：不给禁用项画假框，回落至回放区。
      await page.locator('[data-t="replay-range"]').evaluate((el) => { (el as HTMLInputElement).disabled = true; });
      await page.locator(FIRST_HIT).evaluate((el) => {
        (el as HTMLElement).focus();
        (el as HTMLElement).click();
      });
      await expect(page.locator('[data-t="battle-replay"]')).toBeFocused();
      const disabledRange = await readRangePresentation(page);
      expect(disabledRange.focused).toBe(false);
      expect(disabledRange.outlineStyle).toBe('none');
      expect(disabledRange.className).not.toContain('br-range-review-focus');
    },
    { width: 1280, height: 1600 },
  );
});
