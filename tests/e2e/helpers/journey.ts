import type { Browser, BrowserContext } from '@playwright/test';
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
  opts: { ignoreConsole?: RegExp; isMobile?: boolean; hasTouch?: boolean } = {},
): Promise<T> {
  const context = await browser.newContext({
    viewport,
    ...(opts.isMobile !== undefined ? { isMobile: opts.isMobile } : {}),
    ...(opts.hasTouch !== undefined ? { hasTouch: opts.hasTouch } : {}),
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !(opts.ignoreConsole && opts.ignoreConsole.test(m.text()))) {
      errors.push(`console.error: ${m.text()}`);
    }
  });
  try {
    const result = await fn(page);
    expect(errors, '隔离页面不应出现运行时或控制台错误').toEqual([]);
    return result;
  } finally {
    await context.close();
  }
}

/** Open an extra tab on an existing BrowserContext with automatic pageerror/console.error guard. */
export async function withWatchedTab<T>(context: BrowserContext, fn: (tab: Page) => Promise<T>, opts: { ignoreConsole?: RegExp } = {}): Promise<T> {
  const tab = await context.newPage();
  const errors: string[] = [];
  tab.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  tab.on('console', (m) => {
    if (m.type() === 'error' && !(opts.ignoreConsole && opts.ignoreConsole.test(m.text()))) {
      errors.push(`console.error: ${m.text()}`);
    }
  });
  try {
    const result = await fn(tab);
    expect(errors, '新标签页不应出现运行时或控制台错误').toEqual([]);
    return result;
  } finally {
    await tab.close();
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
