import { CATALOG_CASES, readActiveFocus, readCatalogEntryGeometry, readStableCatalogEntryGeometry } from './helpers/civCatalogReturn';
import {
  clickCatalogSectionBlank,
  enterCatalogThenHoldPendingReturn,
  expectCatalogEntryFullyExposed,
  exposeCatalogResizeControl,
  insertMainTopSpacer,
  prepareHeldFocusedWideReturn,
  prepareNarrowCatalogEntry,
  releaseCatalogHold,
  runCatalogResizeRound,
  type CatalogResizeCiv,
} from './helpers/civCatalogReturnResize';
import { expectCatalogDestination, enterCatalog, expectCatalogEntryRestored } from './helpers/civCatalogReturn';
import { expect, nextFrames, openRoute, test, withIsolatedPage, type Page } from './helpers/journey';

const franks: CatalogResizeCiv = CATALOG_CASES.Franks;

async function openNarrowFranks(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openRoute(page, '/civ/Franks', '#bonuses .brow-action', { viewport: { width: 390, height: 844 }, theme: 'light' });
}

async function readEntryCenterHit(page: Page) {
  return page.getByTestId('civ-bonuses-catalog-link').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit !== null && el.contains(hit);
  });
}

test('civ catalog return survives rotated early widening rounds with one focus and natural first keys', async ({ browser }) => {
  test.setTimeout(240_000);
  const groups = [
    { civ: CATALOG_CASES.Franks, firstKey: 'tab', natural: false, sequence: ['immediate', 'frame1', 'frame2'] },
    { civ: CATALOG_CASES.Franks, firstKey: 'shift', natural: false, sequence: ['frame1', 'frame2', 'immediate'] },
    { civ: CATALOG_CASES.Britons, firstKey: 'tab', natural: true, sequence: ['frame2', 'immediate', 'frame1'] },
    { civ: CATALOG_CASES.Britons, firstKey: 'shift', natural: true, sequence: ['immediate', 'frame2', 'frame1'] },
  ] as const;
  for (const group of groups) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await openRoute(page, `/civ/${group.civ.en}`, '#bonuses .brow-action', { viewport: { width: 390, height: 844 }, theme: 'light' });
        await exposeCatalogResizeControl(page);
        for (const mode of group.sequence) await runCatalogResizeRound(page, group.civ, mode, group.firstKey, group.natural);
      },
      { width: 390, height: 844 },
    );
  }
});

test('civ catalog return keeps safe position, does not replay, and classifies small scrolls', async ({ browser }) => {
  test.setTimeout(150_000);
  await withIsolatedPage(
    browser,
    async (page) => {
      await openNarrowFranks(page);
      await page.evaluate(() => window.scrollTo(0, 347));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(347);
      const before = await readCatalogEntryGeometry(page);
      await enterCatalog(page, franks, 'keyboard');
      await page.evaluate(() => {
        const win = window as unknown as { catalogFocusCount?: number };
        win.catalogFocusCount = 0;
        document.addEventListener(
          'focusin',
          (event) => {
            if (event.target instanceof HTMLElement && event.target.dataset.testid === 'civ-bonuses-catalog-link') win.catalogFocusCount! += 1;
          },
          { capture: true },
        );
      });
      await page.goBack();
      await expectCatalogEntryRestored(page, before, true);
      await readStableCatalogEntryGeometry(page);
      await nextFrames(page, 2);
      await page.setViewportSize({ width: 1280, height: 900 });
      await nextFrames(page, 8);
      expect(await page.evaluate(() => (window as unknown as { catalogFocusCount?: number }).catalogFocusCount)).toBe(1);
      expect((await readActiveFocus(page)).testId).toBe('civ-bonuses-catalog-link');
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(347);
    },
    { width: 390, height: 844 },
  );

  for (const kind of ['insert', 'independent'] as const) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openNarrowFranks(page);
        await enterCatalogThenHoldPendingReturn(page, franks);
        await nextFrames(page, 2);
        if (kind === 'insert') await insertMainTopSpacer(page);
        else await page.evaluate(() => window.scrollBy(0, 4));
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(351);
        await nextFrames(page, 2);
        await releaseCatalogHold(page);
        if (kind === 'insert') {
          await expect(page.getByTestId('civ-bonuses-catalog-link')).toBeFocused({ timeout: 3000 });
          expect(await page.evaluate(() => window.scrollY)).toBe(351);
        } else {
          expect((await readActiveFocus(page)).testId).not.toBe('civ-bonuses-catalog-link');
          expect(await page.evaluate(() => window.scrollY)).toBe(351);
        }
      },
      { width: 390, height: 844 },
    );
  }

  for (const kind of ['wheel', 'program', 'insert'] as const) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openNarrowFranks(page);
        await prepareHeldFocusedWideReturn(page, franks);
        const beforeY = await page.evaluate(() => window.scrollY);
        if (kind === 'wheel') {
          await page.mouse.move(640, 500);
          await page.mouse.wheel(0, 4);
        } else if (kind === 'program') await page.evaluate(() => window.scrollBy(0, 4));
        else await insertMainTopSpacer(page);
        if (kind !== 'insert') await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(beforeY + 4);
        await nextFrames(page, 2);
        await releaseCatalogHold(page);
        await expect(page.getByTestId('civ-bonuses-catalog-link')).toBeFocused();
        if (kind === 'insert') {
          await expectCatalogEntryFullyExposed(page);
          expect(await page.evaluate(() => window.scrollY)).toBe(321);
          expect(await page.evaluate(() => (window as unknown as { __catalogFocusCount?: number }).__catalogFocusCount)).toBe(1);
        } else {
          expect(await page.evaluate(() => window.scrollY)).toBe(beforeY + 4);
          expect(await readEntryCenterHit(page)).toBe(false);
        }
      },
      { width: 390, height: 844 },
    );
  }
});

test('civ catalog return cancellation covers player takeover in pending and focused-review phases', async ({ browser }) => {
  test.setTimeout(240_000);
  for (const action of ['tab', 'click', 'blank', 'wheel', 'focus', 'nav', 'program'] as const) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openNarrowFranks(page);
        await enterCatalogThenHoldPendingReturn(page, franks);
        if (action === 'tab') await page.keyboard.press('Tab');
        if (action === 'click') await page.locator('#bonuses .brow-action').first().click();
        if (action === 'blank') await clickCatalogSectionBlank(page);
        if (action === 'wheel') {
          await page.mouse.move(200, 500);
          await page.mouse.wheel(0, 4);
        }
        if (action === 'focus') await page.locator('#civ-head-switch').evaluate((el) => el.focus({ preventScroll: true }));
        if (action === 'program') await page.evaluate(() => window.scrollBy(0, 4));
        if (action === 'nav') {
          await page.goForward();
          await expect(page.locator('#bq')).toHaveValue('法兰克');
          return;
        }
        await releaseCatalogHold(page);
        expect((await readActiveFocus(page)).testId).not.toBe('civ-bonuses-catalog-link');
        if (action === 'click') {
          await expect(page.locator('dialog.civ-bonus-dialog[open]')).toBeVisible();
          await expect(page.locator('#civ-bonus-dialog-title')).toBeFocused();
          expect(await page.evaluate(() => window.scrollY)).toBe(347);
        }
        if (action === 'blank') {
          expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
          expect(await page.evaluate(() => window.scrollY)).toBe(347);
        }
        if (action === 'focus') expect(await page.evaluate(() => window.scrollY)).toBe(347);
        if (action === 'wheel' || action === 'program') expect(await page.evaluate(() => window.scrollY)).toBe(351);
      },
      { width: 390, height: 844 },
    );
  }

  for (const action of ['tab', 'click', 'touch', 'blank', 'focus', 'nav'] as const) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openNarrowFranks(page);
        await prepareHeldFocusedWideReturn(page, franks);
        if (action === 'tab') await page.keyboard.press('Tab');
        if (action === 'click') await page.locator('#bonuses .brow-action').first().click();
        if (action === 'touch') await page.locator('#bonuses .brow-action').first().tap();
        if (action === 'blank') await clickCatalogSectionBlank(page);
        if (action === 'focus') await page.locator('#civ-head-switch').evaluate((el) => el.focus({ preventScroll: true }));
        if (action === 'nav') {
          await page.goForward();
          await expect(page.locator('#bq')).toHaveValue('法兰克');
          return;
        }
        await releaseCatalogHold(page);
        if (action === 'tab') {
          await expect(page.getByLabel(franks.firstEvidence, { exact: true }).first()).toBeFocused();
          expect(await page.evaluate(() => window.scrollY)).toBe(347);
        } else if (action === 'click' || action === 'touch') {
          await expect(page.locator('dialog.civ-bonus-dialog[open]')).toBeVisible();
          await expect(page.locator('#civ-bonus-dialog-title')).toBeFocused();
          expect(await page.evaluate(() => window.scrollY)).toBe(347);
        } else if (action === 'blank') {
          expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
          expect(await page.evaluate(() => window.scrollY)).toBe(347);
        } else if (action === 'focus') {
          expect((await readActiveFocus(page)).id).toBe('civ-head-switch');
          expect(await page.evaluate(() => window.scrollY)).toBe(347);
        }
        if (action !== 'tab') expect((await readActiveFocus(page)).testId).not.toBe('civ-bonuses-catalog-link');
      },
      { width: 390, height: 844 },
      { hasTouch: action === 'touch' },
    );
  }
});

test('civ catalog return treats same-frame scrollBy(0, 4) before measure as independent without ariaBusy', async ({ browser }) => {
  await withIsolatedPage(
    browser,
    async (page) => {
      await openNarrowFranks(page);
      await prepareNarrowCatalogEntry(page, franks, false);
      await page.keyboard.press('Enter');
      await expectCatalogDestination(page, franks);
      await page.evaluate(() => {
        const win = window as unknown as { __earlyLive?: { fired: boolean; stop: boolean; focusCount: number; prevTop: number | null; sameCount: number } };
        const state = { fired: false, stop: false, focusCount: 0, prevTop: null as number | null, sameCount: 0 };
        win.__earlyLive = state;
        document.addEventListener(
          'focusin',
          (event) => {
            if (event.target instanceof HTMLElement && event.target.dataset.testid === 'civ-bonuses-catalog-link') state.focusCount += 1;
          },
          { capture: true },
        );
        const tick = () => {
          if (state.stop || state.fired) return;
          const el = document.querySelector<HTMLElement>('[data-testid="civ-bonuses-catalog-link"]');
          if (el && document.activeElement === el && window.innerWidth === 1280) {
            const top = el.getBoundingClientRect().top;
            if (top < 109) {
              state.sameCount = state.prevTop === top ? state.sameCount + 1 : 1;
              state.prevTop = top;
              if (state.sameCount === 2) {
                state.fired = true;
                window.scrollBy(0, 4);
                return;
              }
            }
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goBack();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __earlyLive?: { fired: boolean } }).__earlyLive?.fired)).toBe(true);
      await nextFrames(page, 12);
      const result = await page.evaluate(() => ({
        scrollY: window.scrollY,
        focusCount: (window as unknown as { __earlyLive?: { focusCount: number } }).__earlyLive?.focusCount,
      }));
      expect(result).toEqual({ scrollY: 351, focusCount: 1 });
      await expect(page.getByTestId('civ-bonuses-catalog-link')).toBeFocused();
      expect(await readEntryCenterHit(page)).toBe(false);
    },
    { width: 390, height: 844 },
  );
});

test('civ catalog return cancels same-frame scrollBy(0, 4) in both held phases and skips replaced source key', async ({ browser }) => {
  for (const phase of ['pending', 'focused'] as const) {
    await withIsolatedPage(
      browser,
      async (page) => {
        await openNarrowFranks(page);
        await prepareNarrowCatalogEntry(page, franks, false);
        await page.keyboard.press('Enter');
        await expectCatalogDestination(page, franks);
        await page.evaluate(() => {
          const win = window as unknown as { __earlyHold?: { armed: boolean; fired: boolean; focusCount: number; held: boolean } };
          const state = { armed: false, fired: false, focusCount: 0, held: false };
          win.__earlyHold = state;
          document.addEventListener(
            'focusin',
            (event) => {
              if (event.target instanceof HTMLElement && event.target.dataset.testid === 'civ-bonuses-catalog-link') state.focusCount += 1;
            },
            { capture: true },
          );
          const tick = () => {
            if (state.fired) return;
            if (state.armed) {
              state.fired = true;
              window.scrollBy(0, 4);
              return;
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
          const observer = new MutationObserver(() => {
            const section = document.querySelector('[data-testid="civ-bonuses"]');
            if (!section) return;
            section.ariaBusy = 'true';
            observer.disconnect();
          });
          observer.observe(document.documentElement, { childList: true, subtree: true });
        });
        await page.goBack();
        await expect(page.getByTestId('civ-bonuses')).toHaveAttribute('aria-busy', 'true');
        if (phase === 'focused') {
          await page.evaluate(() => {
            const win = window as unknown as { __earlyHold?: { held: boolean } };
            document.addEventListener(
              'focusin',
              (event) => {
                if (!(event.target instanceof HTMLElement) || event.target.dataset.testid !== 'civ-bonuses-catalog-link') return;
                const section = document.querySelector('[data-testid="civ-bonuses"]');
                if (section) section.ariaBusy = 'true';
                if (win.__earlyHold) win.__earlyHold.held = true;
              },
              { capture: true, once: true },
            );
            const section = document.querySelector('[data-testid="civ-bonuses"]');
            if (section) section.ariaBusy = 'false';
          });
          await expect.poll(() => page.evaluate(() => (window as unknown as { __earlyHold?: { held: boolean } }).__earlyHold?.held)).toBe(true);
          await page.setViewportSize({ width: 1280, height: 900 });
          await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1280);
        }
        await nextFrames(page, 2);
        await page.evaluate(() => {
          const state = (window as unknown as { __earlyHold?: { armed: boolean } }).__earlyHold;
          if (state) state.armed = true;
        });
        await expect.poll(() => page.evaluate(() => (window as unknown as { __earlyHold?: { fired: boolean } }).__earlyHold?.fired)).toBe(true);
        await releaseCatalogHold(page);
        const result = await page.evaluate(() => ({
          scrollY: window.scrollY,
          tag: document.activeElement?.tagName,
          testId: document.activeElement instanceof HTMLElement ? (document.activeElement.dataset.testid ?? '') : '',
          focusCount: (window as unknown as { __earlyHold?: { focusCount: number } }).__earlyHold?.focusCount,
        }));
        if (phase === 'pending') expect(result).toEqual({ scrollY: 351, tag: 'BODY', testId: '', focusCount: 0 });
        else {
          expect(result).toEqual({ scrollY: 351, tag: 'A', testId: 'civ-bonuses-catalog-link', focusCount: 1 });
          expect(await readEntryCenterHit(page)).toBe(false);
        }
      },
      { width: 390, height: 844 },
    );
  }

  await withIsolatedPage(
    browser,
    async (page) => {
      await openNarrowFranks(page);
      await enterCatalogThenHoldPendingReturn(page, franks);
      await page.evaluate(() => {
        const win = window as unknown as { __replacedKeyFocusCount?: number };
        win.__replacedKeyFocusCount = 0;
        document.addEventListener(
          'focusin',
          (event) => {
            if (event.target instanceof HTMLElement && event.target.dataset.testid === 'civ-bonuses-catalog-link') win.__replacedKeyFocusCount! += 1;
          },
          { capture: true },
        );
        const prev = (window.history.state ?? {}) as Record<string, unknown>;
        window.history.replaceState({ ...prev, key: 'replaced-source-key' }, '');
      });
      await releaseCatalogHold(page);
      expect(await page.evaluate(() => (window as unknown as { __replacedKeyFocusCount?: number }).__replacedKeyFocusCount)).toBe(0);
      expect((await readActiveFocus(page)).testId).not.toBe('civ-bonuses-catalog-link');
    },
    { width: 390, height: 844 },
  );
});
