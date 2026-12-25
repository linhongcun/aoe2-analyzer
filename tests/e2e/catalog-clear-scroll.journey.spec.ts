import { test, withIsolatedPage } from './helpers/journey';
import {
  CLEAR_SCROLL_SPECS,
  verifyCatalogClearScenario,
  verifyContinuousTypingAfterClear,
  verifyMapClearSortViewAndLiveNotice,
  verifyUnitClearBoundary,
  type ClearActivation,
  type ClearEntry,
  type ClearWidth,
} from './helpers/catalogClearScroll';

const CLEAR_WIDTHS: readonly ClearWidth[] = [360, 390, 1280];
const CLEAR_ENTRIES: readonly ClearEntry[] = ['empty', 'inline'];
const CLEAR_THEMES = ['light', 'dark'] as const;
const ACTIVATIONS: readonly ClearActivation[] = ['click', 'enter', 'space', 'tap'];

for (const [specIndex, spec] of CLEAR_SCROLL_SPECS.entries()) {
  test(`${spec.key} explicit clear corrects hidden focus ring and preserves visible position`, async ({ browser }) => {
    await withIsolatedPage(
      browser,
      async (page) => {
        for (const [themeIndex, theme] of CLEAR_THEMES.entries()) {
          for (const [entryIndex, entry] of CLEAR_ENTRIES.entries()) {
            for (const [widthIndex, width] of CLEAR_WIDTHS.entries()) {
              const index =
                themeIndex * CLEAR_SCROLL_SPECS.length * CLEAR_ENTRIES.length * CLEAR_WIDTHS.length +
                specIndex * CLEAR_ENTRIES.length * CLEAR_WIDTHS.length +
                entryIndex * CLEAR_WIDTHS.length +
                widthIndex;
              await verifyCatalogClearScenario(page, spec, entry, width, {
                theme,
                activation: ACTIVATIONS[index % ACTIVATIONS.length]!,
                reducedMotion: index % 3 === 0 ? 'reduce' : 'no-preference',
              });
            }
          }
        }
      },
      { width: 1280, height: 900 },
      { hasTouch: true },
    );
  });
}

test('360 unit inline clear boundary keeps 4px/exact positions and corrects 1px ring overlap instantly', async ({ browser }) => {
  await withIsolatedPage(
    browser,
    async (page) => {
      let index = 0;
      for (const reducedMotion of ['no-preference', 'reduce'] as const) {
        for (const theme of ['light', 'dark'] as const) {
          for (const offset of [-4, 0, 1] as const) {
            await verifyUnitClearBoundary(page, offset, {
              theme,
              reducedMotion,
              activation: ACTIVATIONS[index % ACTIVATIONS.length]!,
            });
            index += 1;
          }
        }
      }
    },
    { width: 360, height: 800 },
    { hasTouch: true },
  );
});

test('continuous typing after clear remains visible without further page movement', async ({ browser }) => {
  await withIsolatedPage(
    browser,
    async (page) => {
      await verifyContinuousTypingAfterClear(page, CLEAR_SCROLL_SPECS[0]!, 'empty', 360, '法兰克', '1 / 56 个文明', {
        theme: 'light',
        activation: 'click',
      });
      await verifyContinuousTypingAfterClear(page, CLEAR_SCROLL_SPECS[1]!, 'inline', 390, '骑士', '4 / 163 个系列', {
        theme: 'dark',
        activation: 'enter',
        reducedMotion: 'reduce',
      });
    },
    { width: 390, height: 844 },
    { hasTouch: true },
  );
});

test('map clear preserves non-default sort and compact view and announces restored total', async ({ page }) => {
  await verifyMapClearSortViewAndLiveNotice(page);
});
