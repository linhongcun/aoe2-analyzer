import type { Browser } from '@playwright/test';
import {
  applyTheme,
  expect,
  expectAgeValue,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectTouchTargets,
  expectUnitOptionValue,
  expectUnobscured44Targets,
  hashParams,
  openCounterDetails,
  openHash,
  pickAge,
  pickCiv,
  pickInlineAge,
  pickUnitOption,
  readAgeOptions,
  readUnitOptionTexts,
  readUnitOptionValues,
  setTheme,
  test,
  THEMES,
  watchPageErrors,
  WIDTHS,
  wrappedFragments,
  wrappedNums,
  type Locator,
  type OpenHashOptions,
  type Page,
  type Theme,
} from '../fixtures';

export {
  applyTheme,
  expect,
  expectAgeValue,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectTouchTargets,
  expectUnitOptionValue,
  expectUnobscured44Targets,
  hashParams,
  openCounterDetails,
  openHash,
  pickAge,
  pickCiv,
  pickInlineAge,
  pickUnitOption,
  readAgeOptions,
  readUnitOptionTexts,
  readUnitOptionValues,
  setTheme,
  test,
  THEMES,
  watchPageErrors,
  WIDTHS,
  wrappedFragments,
  wrappedNums,
  type Locator,
  type OpenHashOptions,
  type Page,
  type Theme,
};

export interface RouteOptions extends OpenHashOptions {
  /** Check horizontal overflow and .num/.nw line-wrapping after opening. */
  checkLayout?: boolean;
  layoutScope?: string;
}

/** Navigate to an SPA hash route, wait for ready selector, and optionally assert layout hygiene. */
export async function openRoute(page: Page, hash: string, ready: string, opts: RouteOptions = {}): Promise<void> {
  const { checkLayout, layoutScope = 'main', ...openOpts } = opts;
  await openHash(page, hash, { ...openOpts, ready });
  if (checkLayout) {
    await expectNoHorizontalOverflow(page, `${hash} overflow`);
    await expectNoWrappedNums(page, layoutScope, `${hash} wrapped nums`);
  }
}

/** Verify no horizontal overflow and no wrapped .num/.nw across given widths and optional themes. */
export async function expectResponsiveClean(
  page: Page,
  opts: {
    scope?: string;
    widths?: readonly number[];
    themes?: readonly Theme[];
    label?: string;
  } = {},
): Promise<void> {
  const scope = opts.scope ?? 'main';
  const widths = opts.widths ?? [360, 1280];
  const themes = opts.themes ?? ['light'];
  const prefix = opts.label ?? 'responsive';
  for (const theme of themes) {
    if (opts.themes) await applyTheme(page, theme);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `${prefix} ${theme}@${width}px overflow`);
      await expectNoWrappedNums(page, scope, `${prefix} ${theme}@${width}px wrapped nums`);
    }
  }
}

/** Click a tab/button with aria-selected and assert optional panel visibility. */
export async function selectTab(tab: Locator, panel?: Locator): Promise<void> {
  await expect(tab).toBeVisible();
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  if (panel) await expect(panel).toBeVisible();
}

/** Fill a numeric/text input cleanly and verify its settled value. */
export async function fillInput(input: Locator, value: string | number): Promise<void> {
  const str = String(value);
  await expect(input).toBeVisible();
  await input.fill(str);
  await expect(input).toHaveValue(str);
}

/** Assert a query parameter inside HashRouter URL. */
export async function expectHashParam(page: Page, key: string, expected: string | null): Promise<void> {
  await expect.poll(() => hashParams(page).get(key)).toBe(expected);
}

/** Run a callback inside an isolated BrowserContext with automatic pageerror/console.error guard. */
export async function withIsolatedPage<T>(
  browser: Browser,
  fn: (page: Page) => Promise<T>,
  viewport: { width: number; height: number } = { width: 1280, height: 900 },
): Promise<T> {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const assertClean = watchPageErrors(page);
  try {
    const result = await fn(page);
    assertClean();
    return result;
  } finally {
    await context.close();
  }
}

/** Wait two animation frames for layout / scroll geometry to settle. */
export async function nextFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let left = n;
        const step = () => {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );
}
