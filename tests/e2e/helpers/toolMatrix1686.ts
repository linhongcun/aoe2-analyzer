import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { frozenHits } from './toolBaseline1686';

const DOCK = '[data-testid="calc-dock"]';
const widths = [1280, 390, 360] as const;
const heights = { 1280: 800, 390: 844, 360: 760 };
type Step = (page: Page) => Promise<void>;

export function watchPageErrors(page: Page, teamFitFailure = false) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (
      teamFitFailure &&
      /\/assets\/TeamFitResults-[^/]+\.js$/.test(message.location().url) &&
      /^Failed to load resource: net::ERR_FAILED$/.test(message.text())
    )
      return;
    errors.push(`${message.text()} ${message.location().url}`);
  });
  return errors;
}

// Hit-test the start of the result at the top of the page, independently of the dock's implementation.
export function resultStartExposed(target: Locator) {
  return target.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(left + width / 2, top + Math.min(1, height / 2)));
  });
}

export function resultHeadingExposed(target: Locator) {
  return target.evaluate((el) => {
    const title = el.querySelector('h2') ?? el;
    const { left, top, width, height } = title.getBoundingClientRect();
    return title.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
}

export async function expectDockGeometry(page: Page, id: string | null) {
  const jump = page.locator('.calc-dock-jump');
  if (!id) return expect(jump).toHaveCount(0);
  const target = page.locator(`#${id}`);
  await expect(target).toBeAttached();
  if (page.viewportSize()!.width >= 1024) return expect(jump).toBeHidden();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  if (await resultStartExposed(target)) return expect(jump).toHaveCount(0);
  const url = page.url();
  await expect(jump).toHaveText('看结果');
  await jump.click();
  await expect(target).toBeFocused();
  await expect.poll(() => resultHeadingExposed(target)).toBe(true);
  await expect(jump).toHaveCount(0);
  expect(page.url()).toBe(url);
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await expect(jump).toHaveCount(0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  if (await resultStartExposed(target)) await expect(jump).toHaveCount(0);
  else await expect(jump).toBeVisible();
}

interface Scenario {
  route: string;
  ready: string;
  prepare?: Step;
  regions?: string[];
  sticky?: 'ready' | 'stale' | 'result';
  // null means a dock without a jump; undefined means the page has no CalcDock contract here.
  target?: string | null;
  copy?: 'enabled' | 'disabled';
  check?: Step;
  chunk?: 'loading' | 'failure';
}

export function toolMatrix(name: string, scenario: Scenario) {
  for (const width of widths)
    for (const theme of ['light', 'dark'] as const) {
      test(`1686 ${name} ${width} ${theme}${scenario.chunk === 'failure' ? ' [expected chunk failure]' : ''}`, async ({ page }) => {
        test.setTimeout(90000);
        const errors = watchPageErrors(page, scenario.chunk === 'failure');
        await page.setViewportSize({ width, height: heights[width] });
        await page.addInitScript((v) => localStorage.setItem('aoe2-theme', v), theme);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        let release = () => {};
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const chunkUrl = '**/assets/TeamFitResults-*.js';
        if (scenario.chunk)
          await page.route(chunkUrl, async (route) => {
            if (scenario.chunk === 'failure') return route.abort('failed');
            await gate;
            await route.continue();
          });
        try {
          await page.goto(`./#${scenario.route}`);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await expect(page.locator(scenario.ready).first()).toBeVisible({ timeout: 15000 });
          await scenario.prepare?.(page);
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
          const key = `${name}/${width}/${theme}`;
          const full = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
          const hits = full.violations.flatMap((v) => v.nodes.map((n) => [v.id, n.target.join(' '), n.html])).sort();
          await test.info().attach('full-page-fingerprints', { body: JSON.stringify({ key, hits }), contentType: 'application/json' });
          expect(hits, key).toEqual(frozenHits(key));
          const regions = [...(scenario.regions ?? [])];
          if (scenario.sticky) {
            const sticky = page.getByTestId('duel-sticky-result');
            if (width < 781) {
              await expect(sticky).toHaveAttribute('data-state', scenario.sticky);
              regions.push('[data-testid="duel-sticky-result"]');
            } else {
              await expect(sticky).toHaveCount(0);
              test.info().annotations.push({ type: 'target-not-rendered', description: 'sticky hidden at desktop breakpoint' });
            }
          }
          if (scenario.target !== undefined) regions.push(DOCK);
          if (scenario.target) regions.push(`#${scenario.target}`);
          if (scenario.target === null || !regions.length || (scenario.sticky && width >= 781)) {
            test.info().annotations.push({ type: 'target-not-rendered', description: `${name}: result jump not rendered; additional main host scan` });
            const host = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
            expect(host.violations, `${key}: main host`).toEqual([]);
          }
          if (regions.length) {
            const scan = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']);
            for (const selector of regions) {
              await expect(page.locator(selector).first()).toBeVisible();
              scan.include(selector);
            }
            expect((await scan.analyze()).violations, `${key}: ${regions.join(', ')}`).toEqual([]);
          }
          if (scenario.copy) {
            const copy = page.locator(DOCK).getByRole('button', { name: /^复制/ });
            if (scenario.copy === 'enabled') await expect(copy).toBeEnabled();
            else await expect(copy).toBeDisabled();
          }
          if (scenario.target !== undefined) await expectDockGeometry(page, scenario.target);
          await scenario.check?.(page);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), key).toBe(true);
        } finally {
          release();
          if (scenario.chunk) await page.unrouteAll({ behavior: 'wait' });
          expect(errors).toEqual([]);
        }
      });
    }
}
