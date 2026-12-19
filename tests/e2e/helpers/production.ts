import type { MarketConfig, MarketPlan } from '../../../src/domain/market';
import { expect, type Page } from './journey';

export const PROD_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
export const RELIC_CHUNK_RE = /\/(?:assets\/relicIncome-[^/]+\.js|src\/data\/relicIncome\.ts)(?:\?|$)/;

export async function pickProdCiv(page: Page, civ: string): Promise<void> {
  await page.locator('#production-civ').click();
  await page.getByRole('dialog', { name: '生产文明', exact: true }).locator(`[role="option"][data-civ="${civ}"]`).click();
}

export async function pickProdUnit(page: Page, index: number, query: string, unitId: string): Promise<void> {
  await page.locator(`#production-unit-${index}`).click();
  const dialog = page.getByRole('dialog', { name: `需求 ${index + 1} 单位`, exact: true });
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
}

export function armyCostHash({
  civ,
  age = '4',
  rows,
  done = [],
  targets = [],
}: {
  civ: string;
  age?: string;
  rows: { unit: number; qty: string }[];
  done?: string[];
  targets?: string[];
}): string {
  return (
    '/production?' +
    new URLSearchParams({
      mode: 'army-cost',
      acv: '1',
      acdata: '188329',
      civ,
      age,
      acunits: JSON.stringify(rows),
      acdone: JSON.stringify(done),
      actargets: JSON.stringify(targets),
    }).toString()
  );
}

export function relicIncomeHash(civ: string, count: string, minutes = '10', target = '0', atheism = 'none', gtr = '0'): string {
  return `/relic-income?v=1&civ=${civ}&count=${count}&minutes=${minutes}&target=${target}&gtr=${gtr}&atheism=${atheism}`;
}

export function marketHash(editA: Partial<MarketPlan> = {}, editB: Partial<MarketPlan> = {}): string {
  const basePlan = (): MarketPlan => ({
    civ: 'Britons',
    guilds: false,
    unique: false,
    stock: { Food: '0', Wood: '0', Gold: '0', Stone: '200' },
    base: { Food: '115', Wood: '100', Stone: '130' },
    orders: [
      { resource: 'Stone', direction: 'sell', lots: '2' },
      { resource: 'Food', direction: 'buy', lots: '1' },
    ],
  });
  const config: MarketConfig = {
    plans: [
      { ...basePlan(), ...editA, stock: { ...basePlan().stock, ...editA.stock }, base: { ...basePlan().base, ...editA.base } },
      { ...basePlan(), ...editB, stock: { ...basePlan().stock, ...editB.stock }, base: { ...basePlan().base, ...editB.base } },
    ],
  };
  return '/market?' + new URLSearchParams({ v: '1', state: JSON.stringify(config) }).toString();
}

export async function routeRelicOutcomes(page: Page, outcomes: readonly ('fail' | 'success' | 'invalid')[]) {
  let idx = 0;
  const urls: string[] = [];
  await page.route(RELIC_CHUNK_RE, async (route) => {
    const outcome = outcomes[Math.min(idx++, outcomes.length - 1)]!;
    urls.push(route.request().url());
    if (outcome === 'fail') {
      await route.abort();
    } else if (outcome === 'success') {
      await route.continue();
    } else {
      await route.fulfill({
        status: 200,
        body: 'export const RELIC_INCOME_RAW={};export const RELIC_INCOME_MODULE_URL=import.meta.url;',
        contentType: 'text/javascript',
      });
    }
  });
  return { count: () => urls.length, urls };
}

export async function expectQtyStepperGeometry(page: Page, inputSelector: string, label: string): Promise<void> {
  const input = page.locator(inputSelector);
  await expect(input, `${label} visible`).toBeVisible();
  await input.scrollIntoViewIfNeeded();
  const group = input.locator('xpath=..');
  const buttons = group.locator('button');
  await expect(buttons).toHaveCount(2);
  const [decBox, inBox, incBox] = await Promise.all([buttons.nth(0).boundingBox(), input.boundingBox(), buttons.nth(1).boundingBox()]);
  expect(decBox && inBox && incBox, `${label} measurable`).toBeTruthy();
  expect(decBox!.width, `${label} minus width >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(decBox!.height, `${label} minus height >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(inBox!.width, `${label} input width >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(inBox!.height, `${label} input height >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(incBox!.width, `${label} plus width >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(incBox!.height, `${label} plus height >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(decBox!.x + decBox!.width, `${label} minus does not overlap input`).toBeLessThanOrEqual(inBox!.x + 0.5);
  expect(inBox!.x + inBox!.width, `${label} input does not overlap plus`).toBeLessThanOrEqual(incBox!.x + 0.5);
}
