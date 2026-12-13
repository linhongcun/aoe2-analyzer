import type { Locator } from '@playwright/test';
import { expect, hashParams, type OpenHashOptions, type Page } from './fixtures';
import { qtyStepperInput, scrollQtyStepperIntoView, type QtyElementDesc, type QtyStepperRects } from './production-qty-stepper-2180-hit';
import type { EntryDef, ScenarioDef, ThemeName } from './production-qty-stepper-2180-scenarios';
import { viewportFor } from './production-qty-stepper-2180-scenarios';

export type OpenHashFn = (hash: string, opts?: OpenHashOptions) => Promise<void>;

export async function openScenario(page: Page, openHash: OpenHashFn, scenario: ScenarioDef, width: number, theme: ThemeName): Promise<void> {
  await openHash(scenario.hash, { ready: '[data-testid="production-total"]', viewport: viewportFor(width), theme, waitFonts: true });
  if (scenario.waitForRelicLedger) await expect(page.getByTestId('production-resource-Food')).toContainText('圣物抵扣', { timeout: 15_000 });
  for (const item of scenario.entries) {
    const input = qtyStepperInput(page, scenario.pageTestId, item.inputId);
    await expect(input).toBeVisible();
    await expect(input).toHaveValue(item.initial);
    await expect(input).toHaveAttribute('aria-label', item.inputLabel);
  }
}

export type ProbeEvent = {
  type: string;
  isTrusted: boolean;
  x: number;
  y: number;
  target: QtyElementDesc | null;
  active: QtyElementDesc | null;
  scrollX: number;
  scrollY: number;
};

export type PointExpectation = 'decrement' | 'input' | 'increment' | 'group' | 'outside';
export type ClickPoint = { name: string; x: number; y: number; expect: PointExpectation };

export async function installPointerProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Store = { __qty2180Events?: unknown[] };
    const win = window as unknown as Store;
    win.__qty2180Events = [];
    const describe = (el: Element | null) => {
      if (!el) return null;
      const control = el.closest('.qty-stepper-btn,.qty-stepper-input,.qty-stepper');
      const one = (item: Element) => ({
        tag: item.tagName,
        id: item.id || '',
        className: typeof item.className === 'string' ? item.className : String(item.className ?? ''),
        aria: item.getAttribute('aria-label'),
      });
      return { ...one(el), control: control ? one(control) : null };
    };
    for (const type of ['pointerdown', 'pointerup', 'click', 'focusin', 'focusout']) {
      document.addEventListener(
        type,
        (event) => {
          const mouse = event as MouseEvent;
          win.__qty2180Events?.push({
            type,
            isTrusted: event.isTrusted,
            x: mouse.clientX ?? 0,
            y: mouse.clientY ?? 0,
            target: describe(event.target instanceof Element ? event.target : null),
            active: describe(document.activeElement),
            scrollX,
            scrollY,
          });
        },
        true,
      );
    }
  });
}

export function centerY(rect: { top: number; bottom: number }): number {
  return (rect.top + rect.bottom) / 2;
}

export function addSegmentPoints(points: ClickPoint[], key: 'dec' | 'input' | 'inc', expectation: PointExpectation, rect: QtyStepperRects['dec']): void {
  const y = centerY(rect);
  const cx = (rect.left + rect.right) / 2;
  points.push(
    { name: `${key}-center`, x: cx, y, expect: expectation },
    { name: `${key}-left-inner-0.5`, x: rect.left + 0.5, y, expect: expectation },
    { name: `${key}-left-inner-0.125`, x: rect.left + 0.125, y, expect: expectation },
    { name: `${key}-right-inner-0.5`, x: rect.right - 0.5, y, expect: expectation },
    { name: `${key}-right-inner-0.125`, x: rect.right - 0.125, y, expect: expectation },
  );
}

export function addGapPoints(
  points: ClickPoint[],
  name: 'gap1' | 'gap2',
  start: number,
  end: number,
  before: PointExpectation,
  after: PointExpectation,
  y: number,
): void {
  const origins: [string, number][] = [
    ['left-end', start],
    ['middle', (start + end) / 2],
    ['right-end', end],
  ];
  for (const [originName, origin] of origins) {
    for (const [offsetName, offset] of [
      ['minus-0.0625', -0.0625],
      ['exact', 0],
      ['plus-0.0625', 0.0625],
    ] as const) {
      const x = origin + offset;
      const expectation = x < start ? before : x >= end ? after : 'group';
      points.push({ name: `${name}-${originName}-${offsetName}`, x, y, expect: expectation });
    }
  }
}

export function buildClickPoints(rects: QtyStepperRects): ClickPoint[] {
  const points: ClickPoint[] = [];
  addSegmentPoints(points, 'dec', 'decrement', rects.dec);
  addSegmentPoints(points, 'input', 'input', rects.input);
  addSegmentPoints(points, 'inc', 'increment', rects.inc);
  const y = centerY(rects.group);
  addGapPoints(points, 'gap1', rects.dec.right, rects.input.left, 'decrement', 'input', y);
  addGapPoints(points, 'gap2', rects.input.right, rects.inc.left, 'input', 'increment', y);
  for (const [name, start, end] of [
    ['gap1', rects.dec.right, rects.input.left],
    ['gap2', rects.input.right, rects.inc.left],
  ] as const) {
    for (const distance of [0.5, 0.125]) {
      points.push(
        { name: `${name}-left-inward-${distance}`, x: start + distance, y, expect: 'group' },
        { name: `${name}-right-inward-${distance}`, x: end - distance, y, expect: 'group' },
      );
    }
  }
  points.push(
    { name: 'dec-right-inner-0.0625', x: rects.dec.right - 0.0625, y: centerY(rects.dec), expect: 'decrement' },
    { name: 'input-right-inner-0.0625', x: rects.input.right - 0.0625, y: centerY(rects.input), expect: 'input' },
    { name: 'dec-left-inner-0.0625', x: rects.dec.left + 0.0625, y: centerY(rects.dec), expect: 'decrement' },
    { name: 'inc-right-inner-0.0625', x: rects.inc.right - 0.0625, y: centerY(rects.inc), expect: 'increment' },
    { name: 'group-left-outside-0.0625', x: rects.group.left - 0.0625, y, expect: 'outside' },
    { name: 'group-right-outside-0.0625', x: rects.group.right + 0.0625, y, expect: 'outside' },
  );
  return points;
}

export async function clearProbeAndBlur(page: Page): Promise<void> {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    (window as unknown as { __qty2180Events?: unknown[] }).__qty2180Events = [];
  });
}

export async function resetScenarioEntry(page: Page, scenario: ScenarioDef, item: EntryDef): Promise<void> {
  const input = qtyStepperInput(page, scenario.pageTestId, item.inputId);
  const targetHash = `#${scenario.hash}`;
  const currentHash = await page.evaluate(() => location.hash);
  if (currentHash !== targetHash) {
    await page.evaluate((hash) => {
      location.hash = hash;
    }, targetHash);
    await expect.poll(async () => input.inputValue(), { timeout: 10_000 }).toBe(item.initial);
  }
  await expect(input).toHaveValue(item.initial);
  await scrollQtyStepperIntoView(page, scenario.pageTestId, item.inputId);
  await clearProbeAndBlur(page);
}

export function expectedValue(item: EntryDef, expectation: PointExpectation): string {
  if (expectation === 'decrement') return String(Number(item.initial) - 1);
  if (expectation === 'increment') return String(Number(item.initial) + 1);
  return item.initial;
}

export async function readTotal(page: Page): Promise<string> {
  return (await page.getByTestId('production-total').textContent())?.trim() ?? '';
}

const compactText = (value: string) => value.replace(/\s+/g, '');

export async function expectLocatorSnippets(locator: Locator, snippets: string[], label: string): Promise<void> {
  for (const snippet of snippets) {
    await expect
      .poll(async () => compactText(await locator.innerText()), { timeout: 10_000, message: `${label} 应含 ${snippet}` })
      .toContain(compactText(snippet));
  }
}

export async function expectTextSnippets(page: Page, testId: string, snippets: string[], label: string): Promise<void> {
  if (!snippets.length) return;
  await expectLocatorSnippets(page.getByTestId(testId), snippets, `${label} ${testId}`);
}

export async function expectOutcomeSnippets(page: Page, item: EntryDef, operation: 'initial' | 'decrement' | 'increment', label: string): Promise<void> {
  await expect(page.getByTestId('production-total'), `${label} 合计`).toHaveText(item.totals[operation]);
  await expectTextSnippets(page, 'production-resource-Food', item.food[operation], label);
  await expectTextSnippets(page, 'supply-population', item.population[operation], label);
  await expectTextSnippets(page, 'supply-entities', item.entities[operation], label);
  if (item.civBadge[operation].length)
    await expectLocatorSnippets(page.getByTestId('supply-civ-badge').first(), item.civBadge[operation], `${label} 文明供给徽标`);
  if (item.key === 'relics') {
    const goldSnippets = {
      initial: ['圣物抵扣（4 件）', '−120 / 分钟', '净缺口 180 / 分钟'],
      decrement: ['圣物抵扣（3 件）', '−90 / 分钟', '净缺口 210 / 分钟'],
      increment: ['圣物抵扣（5 件）', '−150 / 分钟', '净缺口 150 / 分钟'],
    }[operation];
    await expectTextSnippets(page, 'production-resource-Gold', goldSnippets, label);
  }
  if (item.key === 'feitoria') {
    const summarySnippets = {
      initial: ['当前 2 座大商站合计外供', '+192 食/分', '+84 木/分', '+120 金/分', '+36 石/分', '占用 40 人口'],
      decrement: ['当前 1 座大商站合计外供', '+96 食/分', '+42 木/分', '+60 金/分', '+18 石/分', '占用 20 人口'],
      increment: ['当前 3 座大商站合计外供', '+288 食/分', '+126 木/分', '+180 金/分', '+54 石/分', '占用 60 人口'],
    }[operation];
    await expectLocatorSnippets(page.getByTestId('supply-feitoria-summary'), summarySnippets, `${label} 大商站四资源`);
  }
}

export function clickButtonInInputGroup(page: Page, scenario: ScenarioDef, item: EntryDef, index: 0 | 1) {
  return qtyStepperInput(page, scenario.pageTestId, item.inputId).locator('xpath=..').locator('button').nth(index).click();
}

export async function fillAndStepFromDraft(page: Page, scenario: ScenarioDef, item: EntryDef, direction: -1 | 1): Promise<void> {
  const input = qtyStepperInput(page, scenario.pageTestId, item.inputId);
  await resetScenarioEntry(page, scenario, item);
  await input.fill('4');
  await expect(input).toHaveValue('4');
  await clickButtonInInputGroup(page, scenario, item, direction < 0 ? 0 : 1);
  await expect(input).toHaveValue(direction < 0 ? '3' : '5');
}

export async function expectPhysicalClickNoop(page: Page, scenario: ScenarioDef, item: EntryDef, buttonIndex: 0 | 1, expected: string): Promise<void> {
  const button = qtyStepperInput(page, scenario.pageTestId, item.inputId).locator('xpath=..').locator('button').nth(buttonIndex);
  await expect(button).toBeDisabled();
  const box = await button.boundingBox();
  expect(box, '禁用按钮应有可见矩形').not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(qtyStepperInput(page, scenario.pageTestId, item.inputId)).toHaveValue(expected);
}

export function neutralizeArmyPlan(planText: string | null, item: EntryDef, value: string): unknown {
  const plan = JSON.parse(planText ?? 'null') as {
    supply?: { relics?: string; ships?: string; civSpecific?: Record<string, unknown> };
  } | null;
  if (!plan?.supply) return plan;
  if (item.inputId === 'production-supply-relics') plan.supply.relics = value;
  else if (item.inputId === 'production-supply-ships') plan.supply.ships = value;
  else if (item.inputId === 'production-supply-feitoria' && plan.supply.civSpecific) plan.supply.civSpecific.feitoria = value;
  else if (item.inputId === 'production-supply-mill-sheep' && plan.supply.civSpecific) plan.supply.civSpecific.millSheep = value;
  else if (item.inputId === 'production-supply-mill-cows' && plan.supply.civSpecific) plan.supply.civSpecific.millCows = value;
  else if (item.inputId === 'production-supply-tuntian-soldiers' && plan.supply.civSpecific) plan.supply.civSpecific.tuntianSoldiers = value;
  return plan;
}

export function normalizeArmyPlanForCompare(plan: unknown): unknown {
  const copy = JSON.parse(JSON.stringify(plan)) as { supply?: { civSpecific?: Record<string, unknown> } } | null;
  if (copy?.supply?.civSpecific && Object.keys(copy.supply.civSpecific).length === 0) delete copy.supply.civSpecific;
  return copy;
}

export function scenarioQuery(hash: string): URLSearchParams {
  return new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
}

export async function expectArmySourceAndPlanStable(page: Page, scenario: ScenarioDef, item: EntryDef, changedValue: string): Promise<void> {
  const original = scenarioQuery(scenario.hash);
  const current = hashParams(page);
  expect(current.get('asSource'), '阵容补给 asSource 原样保留').toBe(original.get('asSource'));
  const beforePlan = JSON.parse(original.get('asPlan') ?? 'null');
  const neutralized = neutralizeArmyPlan(current.get('asPlan'), item, item.initial);
  expect(normalizeArmyPlanForCompare(neutralized), '阵容补给 asPlan 非目标字段深比较不变').toEqual(normalizeArmyPlanForCompare(beforePlan));
  expect(JSON.parse(current.get('asPlan') ?? 'null').rows, '阵容补给建筑行不被数量控件改动').toEqual(beforePlan.rows);
  expect(current.get('asPlan'), '阵容补给目标字段确已变化').not.toBe(original.get('asPlan'));
  expect(changedValue).not.toBe(item.initial);
}

export function productionSupplyQueryKey(item: EntryDef): string | null {
  return (
    {
      relics: 'relics',
      ships: 'ships',
      feitoria: 'feit',
      sheep: 'msheep',
      cows: 'mcow',
      tuntian: 'tunt',
    }[item.key] ?? null
  );
}

export function expectProductionQueryRestored(restored: URLSearchParams, scenario: ScenarioDef, item: EntryDef, value: string): void {
  const original = scenarioQuery(scenario.hash);
  for (const key of ['civ', 'age', 'walk', 'farm', 'techs'] as const) {
    const fallback = key === 'walk' ? '3' : key === 'farm' ? '1' : key === 'techs' ? '' : null;
    expect(restored.get(key), `重开持续生产 ${key}`).toBe(original.get(key) ?? fallback);
  }
  const rows = original.get('rows');
  let expectedRows = rows;
  if (item.key === 'count' && rows) {
    const parts = rows.split(',').map((row, index) => {
      if (index !== 0) return row;
      const fields = row.split(':');
      fields[2] = value;
      return fields.join(':');
    });
    expectedRows = parts.join(',');
  }
  expect(restored.get('rows'), '重开持续生产全部需求行').toBe(expectedRows);
  const targetKey = productionSupplyQueryKey(item);
  for (const key of ['sup', 'relics', 'ships', 'feit', 'msheep', 'mcow', 'tunt'] as const) {
    expect(restored.get(key), `重开持续生产供给参数 ${key}`).toBe(key === targetKey ? value : original.get(key));
  }
}
