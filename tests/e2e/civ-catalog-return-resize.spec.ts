import { CATALOG_CASES, readActiveFocus, readCatalogEntryGeometry, readStableCatalogEntryGeometry } from './helpers/civCatalogReturn';
import {
  clickCatalogSectionBlank,
  enterCatalogThenHoldPendingReturn,
  expectCatalogEntryFullyExposed,
  exposeCatalogResizeControl,
  insertMainTopSpacer,
  prepareHeldFocusedWideReturn,
  releaseCatalogHold,
  runCatalogResizeRound,
  type CatalogResizeCiv,
} from './helpers/civCatalogReturnResize';
import { enterCatalog, expectCatalogEntryRestored } from './helpers/civCatalogReturn';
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
