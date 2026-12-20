import { expect, nextFrames, openRoute, test, withIsolatedPage, type Page } from './helpers/journey';
import {
  clearHitEvents,
  expectCrossTargetFuzzyTouch,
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
  const inside = await page.evaluate(
    ([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest('.duel-hit-one')),
    [x, y] as const,
  );
  expect(inside, `起点 (${x}, ${y}) 应位于 .duel-hit-one 之外`).toBe(false);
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
            expect(await readTimelineState(page), `w=${width} outside=${outside} drag=${distance}`).toEqual(before);
            expectCrossTargetFuzzyTouch(await readHitEvents(page), start, rect, lastId);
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
        const rangeStart = { x: rangeRect.left - 10, y: rangeRect.centerY };
        const rangeEnd = { x: rangeRect.left - 4, y: rangeRect.centerY - 10 };
        await expectStartOutsideTimelineRoot(page, rangeStart.x, rangeStart.y);
        let before = await readTimelineState(page);
        await clearHitEvents(page);
        await touchDragTo(page, rangeStart, rangeEnd);
        await waitTouchScrollSettled(page);
        expect(await readTimelineState(page), `w=${width} range left perimeter`).toEqual(before);
        expectCrossTargetFuzzyTouch(await readHitEvents(page), rangeStart, rangeRect, rangeId);

        await range.tap();
        await expect(page.locator('.duel-hit-list-details')).toHaveJSProperty('open', true);

        const first = page.locator('[data-t="duel-hit-list-a-0"]');
        await first.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await nextFrames(page, 2);
        const firstRect = await hitControlRect(page, 'duel-hit-list-a-0');
        const firstStart = { x: firstRect.left - 10, y: firstRect.centerY };
        const firstEnd = { x: firstRect.left - 4, y: firstRect.centerY - 10 };
        await expectStartOutsideTimelineRoot(page, firstStart.x, firstStart.y);
        before = await readTimelineState(page);
        await clearHitEvents(page);
        await touchDragTo(page, firstStart, firstEnd);
        await waitTouchScrollSettled(page);
        expect(await readTimelineState(page), `w=${width} first item left perimeter`).toEqual(before);
        expectCrossTargetFuzzyTouch(await readHitEvents(page), firstStart, firstRect, 'duel-hit-list-a-0');
      },
      { width, height },
      { isMobile: width < 600, hasTouch: true },
    );
  });
}
