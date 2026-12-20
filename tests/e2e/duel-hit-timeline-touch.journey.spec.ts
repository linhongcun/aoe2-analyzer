import { expect, nextFrames, openRoute, test, withIsolatedPage, type Page } from './helpers/journey';
import {
  clearHitEvents,
  expectFuzzyTouch,
  expectInertOutsideFocus,
  expectOutsideTouchOutcome,
  hitControlRect,
  installHitEventProbe,
  readHitEvents,
  touchDragTo,
  touchDragUp,
  waitTouchScrollSettled,
} from './helpers/duelHitTouch';

const ELEPHANT_MIRROR = '/duel?a=558.Persians.4.f&b=558.Persians.4.f&m=1';

async function readTimelineState(page: Page) {
  return page.evaluate(() => ({
    time: document.querySelector('[data-t="replay-time"]')?.textContent?.trim() ?? '',
    selected: document.querySelector('[data-t="duel-hit-selected"]')?.textContent?.trim() ?? '',
    play: document.querySelector('.br-btn-pri')?.textContent?.trim() ?? '',
    scroll: scrollY,
    focus: document.activeElement?.getAttribute('data-t') ?? document.activeElement?.tagName ?? '',
    open: Boolean(document.querySelector<HTMLDetailsElement>('.duel-hit-list-details')?.open),
  }));
}

async function expectStartOutsideTimelineRoot(page: Page, x: number, y: number) {
  const inside = await page.evaluate(([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest('.duel-hit-one')), [x, y] as const);
  expect(inside, `起点 (${x}, ${y}) 应位于 .duel-hit-one 之外`).toBe(false);
}

async function expectInertState(
  after: Awaited<ReturnType<typeof readTimelineState>>,
  before: Awaited<ReturnType<typeof readTimelineState>>,
  outcome: 'retargeted' | 'background',
  events: Awaited<ReturnType<typeof readHitEvents>>,
  label: string,
) {
  expect({ time: after.time, selected: after.selected, play: after.play, scroll: after.scroll, open: after.open }, label).toEqual({
    time: before.time,
    selected: before.selected,
    play: before.play,
    scroll: before.scroll,
    open: before.open,
  });
  expectInertOutsideFocus(outcome, events, before.focus, after.focus, label);
}

for (const width of [360, 390, 1280]) {
  const height = width === 1280 ? 900 : 850;
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`touch below last precise list item stays inert at ${width} (${reducedMotion})`, async ({ browser }) => {
      await withIsolatedPage(
        browser,
        async (page) => {
          await page.emulateMedia({ reducedMotion });
          await openRoute(page, ELEPHANT_MIRROR, '.duel-hit-range', { theme: 'light', waitFonts: true });
          const range = page.locator('.duel-hit-range').nth(1);
          await range.tap();
          await expect(page.locator('.duel-hit-list-details')).toHaveJSProperty('open', true);

          const last = page.locator('.duel-hit-list-item').last();
          const lastId = await last.evaluate((el) => el.dataset.t!);
          await installHitEventProbe(page);

          await last.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await nextFrames(page, 2);
          const fuzzyRect = await hitControlRect(page, lastId);
          const fuzzyStart = { x: fuzzyRect.centerX, y: fuzzyRect.bottom + 7 };
          await expectStartOutsideTimelineRoot(page, fuzzyStart.x, fuzzyStart.y);
          const beforeFuzzy = await readTimelineState(page);
          await clearHitEvents(page);
          await page.touchscreen.tap(fuzzyStart.x, fuzzyStart.y);
          await nextFrames(page, 2);
          expect(await readTimelineState(page), `w=${width} outside=7 tap`).toEqual(beforeFuzzy);
          expectFuzzyTouch(await readHitEvents(page), fuzzyStart, fuzzyRect, lastId);

          for (const [outside, distance] of [
            [10, 6],
            [16, 12],
          ] as const) {
            await last.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await nextFrames(page, 2);
            const rect = await hitControlRect(page, lastId);
            const start = { x: rect.centerX, y: rect.bottom + outside };
            await expectStartOutsideTimelineRoot(page, start.x, start.y);
            const before = await readTimelineState(page);
            await clearHitEvents(page);
            await touchDragUp(page, start.x, start.y, distance);
            await waitTouchScrollSettled(page);
            await page.waitForTimeout(150);
            const events = await readHitEvents(page);
            const outcome = expectOutsideTouchOutcome(events, start, rect, lastId);
            await expectInertState(await readTimelineState(page), before, outcome, events, `w=${width} outside=${outside} drag=${distance}`);
          }

          await last.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await nextFrames(page, 2);
          const posRect = await hitControlRect(page, lastId);
          await page.touchscreen.tap(posRect.centerX, posRect.centerY);
          await expect(page.locator('[data-t="replay-time"]')).toHaveText('60.8 秒');
        },
        { width, height },
        { isMobile: width < 600, hasTouch: true },
      );
    });
  }

  test(`touch along left edge of elephant range and first list item stays inert at ${width}`, async ({ browser }) => {
    await withIsolatedPage(
      browser,
      async (page) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await openRoute(page, ELEPHANT_MIRROR, '.duel-hit-range', { theme: 'light', waitFonts: true });
        await installHitEventProbe(page);

        const range = page.locator('.duel-hit-range').nth(1);
        const rangeId = await range.evaluate((el) => el.dataset.t!);
        await range.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await nextFrames(page, 2);
        const rangeRect = await hitControlRect(page, rangeId);
        const rangeFuzzyStart = { x: rangeRect.left - 7, y: rangeRect.centerY };
        await expectStartOutsideTimelineRoot(page, rangeFuzzyStart.x, rangeFuzzyStart.y);
        let before = await readTimelineState(page);
        await clearHitEvents(page);
        await page.touchscreen.tap(rangeFuzzyStart.x, rangeFuzzyStart.y);
        await nextFrames(page, 2);
        expect(await readTimelineState(page), `w=${width} range left-7 tap`).toEqual(before);
        expectFuzzyTouch(await readHitEvents(page), rangeFuzzyStart, rangeRect, rangeId);

        const rangeStart = { x: rangeRect.left - 10, y: rangeRect.centerY };
        const rangeEnd = { x: rangeRect.left - 4, y: rangeRect.centerY - 10 };
        await expectStartOutsideTimelineRoot(page, rangeStart.x, rangeStart.y);
        before = await readTimelineState(page);
        await clearHitEvents(page);
        await touchDragTo(page, rangeStart, rangeEnd);
        await waitTouchScrollSettled(page);
        const rangeEvents = await readHitEvents(page);
        const rangeOutcome = expectOutsideTouchOutcome(rangeEvents, rangeStart, rangeRect, rangeId);
        await expectInertState(await readTimelineState(page), before, rangeOutcome, rangeEvents, `w=${width} range left perimeter`);

        await range.tap();
        await expect(page.locator('.duel-hit-list-details')).toHaveJSProperty('open', true);

        const first = page.locator('[data-t="duel-hit-list-a-0"]');
        await first.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await nextFrames(page, 2);
        const firstRect = await hitControlRect(page, 'duel-hit-list-a-0');
        const firstFuzzyStart = { x: firstRect.left - 7, y: firstRect.centerY };
        await expectStartOutsideTimelineRoot(page, firstFuzzyStart.x, firstFuzzyStart.y);
        before = await readTimelineState(page);
        await clearHitEvents(page);
        await page.touchscreen.tap(firstFuzzyStart.x, firstFuzzyStart.y);
        await nextFrames(page, 2);
        expect(await readTimelineState(page), `w=${width} first item left-7 tap`).toEqual(before);
        expectFuzzyTouch(await readHitEvents(page), firstFuzzyStart, firstRect, 'duel-hit-list-a-0');

        const firstStart = { x: firstRect.left - 10, y: firstRect.centerY };
        const firstEnd = { x: firstRect.left - 4, y: firstRect.centerY - 10 };
        await expectStartOutsideTimelineRoot(page, firstStart.x, firstStart.y);
        before = await readTimelineState(page);
        await clearHitEvents(page);
        await touchDragTo(page, firstStart, firstEnd);
        await waitTouchScrollSettled(page);
        const firstEvents = await readHitEvents(page);
        const firstOutcome = expectOutsideTouchOutcome(firstEvents, firstStart, firstRect, 'duel-hit-list-a-0');
        await expectInertState(await readTimelineState(page), before, firstOutcome, firstEvents, `w=${width} first item left perimeter`);
      },
      { width, height },
      { isMobile: width < 600, hasTouch: true },
    );
  });
}

test('outside-root touchstart requires document-level capture even when card stops propagation at 390', async ({ browser }) => {
  await withIsolatedPage(
    browser,
    async (page) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openRoute(page, ELEPHANT_MIRROR, '.duel-hit-range', { theme: 'light', waitFonts: true });
      await installHitEventProbe(page);

      await page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('.duel-result-card');
        if (!card) throw new Error('missing .duel-result-card');
        const win = window as unknown as { stoppedOutsideStarts: number; removeOutsideBarrier: () => void };
        win.stoppedOutsideStarts = 0;
        const blockOutsideStart = (event: Event) => {
          const point = typeof TouchEvent !== 'undefined' && event instanceof TouchEvent ? event.changedTouches[0] : (event as PointerEvent);
          if (!point || document.elementFromPoint(point.clientX, point.clientY)?.closest('.duel-hit-one')) return;
          win.stoppedOutsideStarts += 1;
          event.stopPropagation();
        };
        card.addEventListener('pointerdown', blockOutsideStart, true);
        card.addEventListener('touchstart', blockOutsideStart, true);
        win.removeOutsideBarrier = () => {
          card.removeEventListener('pointerdown', blockOutsideStart, true);
          card.removeEventListener('touchstart', blockOutsideStart, true);
        };
      });

      const readStopped = () => page.evaluate(() => (window as unknown as { stoppedOutsideStarts: number }).stoppedOutsideStarts);
      try {
        const range = page.locator('.duel-hit-range').nth(1);
        const rangeId = await range.evaluate((el) => el.dataset.t!);
        await range.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await nextFrames(page, 2);
        const rangeRect = await hitControlRect(page, rangeId);
        const rangeStart = { x: rangeRect.left - 7, y: rangeRect.centerY };
        await expectStartOutsideTimelineRoot(page, rangeStart.x, rangeStart.y);
        const beforeRange = await readTimelineState(page);
        const stoppedBeforeRange = await readStopped();
        await clearHitEvents(page);
        await page.touchscreen.tap(rangeStart.x, rangeStart.y);
        await nextFrames(page, 2);
        expect(await readStopped(), 'range left-7 应在结果卡捕获阶段阻断向容器传播').toBeGreaterThanOrEqual(stoppedBeforeRange + 2);
        expect(await readTimelineState(page), 'range left-7 document capture guard').toEqual(beforeRange);
        expectFuzzyTouch(await readHitEvents(page), rangeStart, rangeRect, rangeId);

        await range.tap();
        await expect(page.locator('.duel-hit-list-details')).toHaveJSProperty('open', true);

        const last = page.locator('.duel-hit-list-item').last();
        const lastId = await last.evaluate((el) => el.dataset.t!);
        await last.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await nextFrames(page, 2);
        const lastRect = await hitControlRect(page, lastId);
        const lastStart = { x: lastRect.centerX, y: lastRect.bottom + 7 };
        await expectStartOutsideTimelineRoot(page, lastStart.x, lastStart.y);
        const beforeLast = await readTimelineState(page);
        const stoppedBeforeLast = await readStopped();
        await clearHitEvents(page);
        await page.touchscreen.tap(lastStart.x, lastStart.y);
        await nextFrames(page, 2);
        expect(await readStopped(), 'last bottom+7 应在结果卡捕获阶段阻断向容器传播').toBeGreaterThanOrEqual(stoppedBeforeLast + 2);
        expect(await readTimelineState(page), 'last bottom+7 document capture guard').toEqual(beforeLast);
        expectFuzzyTouch(await readHitEvents(page), lastStart, lastRect, lastId);
      } finally {
        await page.evaluate(() => (window as unknown as { removeOutsideBarrier?: () => void }).removeOutsideBarrier?.());
      }
    },
    { width: 390, height: 850 },
    { isMobile: true, hasTouch: true },
  );
});
