import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

export const row = (rank: Locator, civ: string) => rank.locator(`tr[data-civ="${civ}"]`);
export const panel = (rank: Locator, civ: string) => rank.locator(`tr[data-rank-panel][data-rank-civ="${civ}"]`);
export const quote = (rank: Locator) => rank.locator('[data-t="rank-training-quote"]');
export const research = (rank: Locator, id: number) => rank.locator(`[data-rank-content="research:${id}"]`);
export const source = (rank: Locator) => rank.locator('[data-t="rank-auto-detail"]');
export const metric = (card: Locator, col: string) => card.locator(`tr[data-metric="${col}"] td`);
export const price = (card: Locator, stage: string, resource: string) => card.locator(`[data-price-stage~="${stage}"] [data-resource="${resource}"]`);
export const errorsFrom = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
};

export async function theme(page: Page, value: 'light' | 'dark') {
  await page.addInitScript((mode) => localStorage.setItem('aoe2-theme', mode), value);
}

export async function target(trigger: Locator, container: Locator) {
  const id = await container.getAttribute('id');
  expect(id).toBeTruthy();
  await expect(trigger).toHaveAttribute('aria-controls', id!);
  expect(await container.evaluate((el) => [...document.querySelectorAll('[id]')].filter((node) => node.id === el.id).length)).toBe(1);
  const rect = await trigger.boundingBox();
  expect(rect?.height).toBeGreaterThanOrEqual(44);
  expect(rect?.width).toBeGreaterThanOrEqual(44);
  return id!;
}

export async function visualChecks(page: Page, rank: Locator, withAxe = true) {
  expect(
    await rank.evaluate((root) => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      clipped: [...root.querySelectorAll<HTMLElement>('.ucr-source-card')].filter((elm) => elm.scrollWidth > elm.clientWidth + 1).length,
      wraps: [...root.querySelectorAll('.ucr-source-card .num.nw')].filter((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size > 1;
      }).length,
    })),
  ).toEqual({ overflow: 0, clipped: 0, wraps: 0 });
  if (withAxe) {
    const result = await new AxeBuilder({ page }).include(`#${await rank.getAttribute('id')}`).analyze();
    expect(result.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
  }
}
