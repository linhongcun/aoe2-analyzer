import { ensureBatchUnlocked, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';

const CIV = 'Lithuanians';
const LEITIS_ID = 'lithuanians-leitis-skirmisher';
const HC_ID = 'lithuanians-winged-hussar-handcannon';
const HIGH_ID = 'lithuanians-leitis-handcannon';
const LOW_ID = 'lithuanians-halberdier-skirmisher-zero-gold';
const LEITIS_TITLE = '精锐烈堤司配精锐掷矛手或长戟兵';
const HC_TITLE = '波兰翼骑兵＋火枪手';
const LEITIS_WEAKNESS = '弓多留掷矛，纯重骑压线换长戟。烈堤司靠城堡补兵。每件驻守圣物只给骑士系和烈堤司加一攻，最多加四。攻城另补。';
const HC_WEAKNESS = '波兰翼骑兵不享圣物加攻，忌硬冲长戟护弓。两线不占城堡队列，但每补一名火枪手仍需 50 金，断金只能用存量火枪。';
const HIGH_TITLE = '精锐烈堤司＋火枪手';
const LOW_TITLE = '塔盾长戟兵＋塔盾精锐掷矛手';
const HIGH_WEAKNESS = '烈堤司受城堡产能约束且忌密集长戟；火枪须先研化学';
const LOW_WEAKNESS = '纯步兵缺机动切攻城器；免金仅指训练 0 金，塔盾与升级费另计';
const INVALID_AFTER_HALBERDIER = ['47', '199', '200', '201', '211', '212', '219', '437'];
const HALBERDIER_FULL_TECHS = ['39', '67', '68', '74', '76', '80', '81', '82', '215', '435', '602', '692'];
const MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

type RouteDef = {
  id: string;
  title: string;
  weakness: string;
  rows: readonly { uid: string; qty: string }[];
  productionTechs: readonly number[];
  productionRows: readonly { unit: number; building: number; count: string }[];
};

const ROUTES: readonly RouteDef[] = [
  {
    id: LEITIS_ID,
    title: LEITIS_TITLE,
    weakness: LEITIS_WEAKNESS,
    rows: [
      { uid: '1236', qty: '15' },
      { uid: '6', qty: '15' },
    ],
    productionTechs: [],
    productionRows: [
      { unit: 1236, building: 82, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
  },
  {
    id: HC_ID,
    title: HC_TITLE,
    weakness: HC_WEAKNESS,
    rows: [
      { uid: '1707', qty: '15' },
      { uid: '5', qty: '15' },
    ],
    productionTechs: [47],
    productionRows: [
      { unit: 1707, building: 101, count: '1' },
      { unit: 5, building: 87, count: '1' },
    ],
  },
  {
    id: HIGH_ID,
    title: HIGH_TITLE,
    weakness: HIGH_WEAKNESS,
    rows: [
      { uid: '1236', qty: '15' },
      { uid: '5', qty: '15' },
    ],
    productionTechs: [47],
    productionRows: [
      { unit: 1236, building: 82, count: '1' },
      { unit: 5, building: 87, count: '1' },
    ],
  },
  {
    id: LOW_ID,
    title: LOW_TITLE,
    weakness: LOW_WEAKNESS,
    rows: [
      { uid: '359', qty: '15' },
      { uid: '6', qty: '15' },
    ],
    productionTechs: [],
    productionRows: [
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
  },
];
const [LEITIS_ROUTE, HC_ROUTE, HIGH_ROUTE, LOW_ROUTE] = ROUTES;

function directRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}`;
}

function enemyRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}&kind=rush&eg=1`;
}

function directUrlPattern(route: RouteDef): RegExp {
  return new RegExp(`#\\/formations\\?civ=${CIV}&route=${route.id}(?:&unlock=\\d+)?$`);
}

function tabUrlPattern(route: RouteDef): RegExp {
  return new RegExp(`#\\/formations\\?civ=${CIV}&age=4&route=${route.id}(?:&unlock=\\d+)?$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectLithuaniansDuelQuery(params: URLSearchParams, route: RouteDef): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(CIV);
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(route.rows.map((row) => ({ ...row })));
  expect(decoded.input.a.relics).toBeUndefined();
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual([]);
  expect(decoded.input.b.rows).toEqual([{ uid: '569', qty: '10' }]);
}

type DecodedProduction = {
  config: {
    civ: string;
    age: number;
    walk: number;
    farm: number;
    techs: number[];
    rows: { unit: number; building: number; count: string }[];
  };
  errors: string[];
};

function decodeProductionWithDomain(search: string): DecodedProduction {
  const output = execFileSync(
    process.execPath,
    [join(REPO_ROOT, 'node_modules/vite-node/vite-node.mjs'), join(REPO_ROOT, 'tests/e2e/helpers/decodeProductionCli.ts'), search],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  return JSON.parse(output) as DecodedProduction;
}

function expectLithuaniansProductionQuery(params: URLSearchParams, route: RouteDef): void {
  expect(params.get('civ')).toBe(CIV);
  expect(params.get('age')).toBe('4');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe(CIV);
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([...route.productionTechs]);
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

function numericSorted(ids: readonly string[]): string[] {
  return [...ids].sort((a, b) => Number(a) - Number(b));
}

function mixedATechs(page: Page): string[] {
  return decodeMixedDuel(hashParams(page)).input.a.techs;
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Lithuanians formation production href');
  return { duel, production };
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function openSideATechs(page: Page): Promise<void> {
  const details = page.locator('.mix-side.side-a details.mix-techs');
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
}

async function rowCost(page: Page, index: number): Promise<Record<string, string>> {
  const entries = await page
    .getByTestId('production-row')
    .nth(index)
    .locator('.production-line-result > div')
    .first()
    .locator('.res')
    .evaluateAll((els) => els.map((el) => ({ name: el.querySelector('img')?.getAttribute('title') ?? '', value: (el.textContent ?? '').trim() })));
  return Object.fromEntries(entries.map((entry) => [entry.name, entry.value]));
}

async function normalizedRowText(page: Page, index: number): Promise<string> {
  return (await page.getByTestId(`mix-a-row-${index}`).textContent())?.replace(/\s+/g, ' ').trim() ?? '';
}

async function expectEntityRoundTrip(page: Page, route: RouteDef, unit: { id: number; zh: string }, returnPattern?: RegExp): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-roster-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=${CIV}`);
  await expect(entity).toContainText(unit.zh);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=${CIV}`);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern ?? tabUrlPattern(route), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect(entity).toBeInViewport();
}

async function expectLeitisChoicePanel(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator(`#formation-${LEITIS_ID}`)).toHaveText(LEITIS_TITLE);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(LEITIS_WEAKNESS);
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
}

test('立陶宛原锚点单向 replace、中性入口、四签切换与首卡三单位精确回焦', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const viewport of MATRIX) {
    await openHash('/civs', { ready: '#grid .card', viewport, theme: 'light' });
    for (const route of ROUTES) {
      await page.goto(`./#/civ/${CIV}#formation-${route.id}`);
      await expect(page).toHaveURL(directUrlPattern(route));
      await expect(page.locator(`#formation-${route.id}`)).toBeFocused();
      await page.goBack();
      await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });
    }

    await openHash(`/civ/${CIV}#more`, { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
    await page.getByTestId('civ-tool-formations').click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${CIV}$`));
    await expect(page.locator('#formation-lithuanians-feudal-scouts')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('fm-tri-age-4').click();
    await expect(page).toHaveURL(/#\/formations\?civ=Lithuanians&age=4(?:&unlock=\d+)?$/);
    await expectLeitisChoicePanel(page);
    const tabs = page.getByTestId('formations-result').getByRole('tab');
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(0)).toContainText(LEITIS_TITLE);
    await expect(tabs.nth(1)).toContainText(HC_TITLE);
    await expect(tabs.nth(2)).toContainText(HIGH_TITLE);
    await expect(tabs.nth(3)).toContainText(LOW_TITLE);
    await tabs.nth(1).click();
    await expect(page).toHaveURL(tabUrlPattern(HC_ROUTE));
    await expect(page.locator(`#formation-${HC_ID}`)).toHaveText(HC_TITLE);
    await expect(page.locator('.fm-weakness-text')).toHaveText(HC_WEAKNESS);
    await tabs.nth(0).click();
    await expect(page).toHaveURL(tabUrlPattern(LEITIS_ROUTE));

    if (viewport.width === 1280) {
      const initialActions = await readActionHrefs(page);
      for (const unit of [
        { id: 1236, zh: '精锐烈堤司' },
        { id: 6, zh: '精锐掷矛手' },
      ]) {
        await expectEntityRoundTrip(page, LEITIS_ROUTE, unit);
      }
      await expect(page.locator(`#formation-${LEITIS_ID}-roster-unit-359`)).toHaveCount(0);
      await page.getByTestId('fm-choice-1').click();
      await expect(page).toHaveURL(/pick=359/);
      await expectEntityRoundTrip(
        page,
        LEITIS_ROUTE,
        { id: 359, zh: '长戟兵' },
        new RegExp(`#\\/formations\\?civ=${CIV}&age=4&route=${LEITIS_ID}&pick=359(?:&unlock=\\d+)?$`),
      );
      await page.getByTestId('fm-choice-0').click();
      await expect(page).not.toHaveURL(/pick=/);
      expect(await readActionHrefs(page)).toEqual(initialActions);

      await openHash(`${directRoute(HIGH_ROUTE)}&unlock=47`, { ready: `#formation-${HIGH_ID}`, viewport, theme: 'light' });
      await expect(page.locator(`#formation-${HIGH_ID}`)).toHaveText(HIGH_TITLE);
      await expect(page.locator('.fm-weakness-text')).toHaveText(HIGH_WEAKNESS);
      await expect(page.getByTestId('fm-roster-qty-1236')).toContainText('15 名');
      await expect(page.getByTestId('fm-roster-qty-5')).toContainText('15 名');
      await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');

      await page.getByTestId('fm-tier-card-low').click();
      await expect(page).toHaveURL(tabUrlPattern(LOW_ROUTE));
      await expect(page.locator(`#formation-${LOW_ID}`)).toHaveText(LOW_TITLE);
      await expect(page.locator('.fm-weakness-text')).toHaveText(LOW_WEAKNESS);
      await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
      await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
      await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
    }
  }
});

test('立陶宛首卡圣物 0、1、4、0 四态只影响烈堤司且次卡无圣物选择器', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(enemyRoute(LEITIS_ROUTE), { ready: `#formation-${LEITIS_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectLithuaniansDuelQuery(hashParams(page), LEITIS_ROUTE);
  await expect(page.locator('[data-t="relic-a-block"]')).toHaveCount(1);
  await expect(page.locator('[data-t="relic-a-tag"]')).toContainText('默认 0 件');
  await expect(page.locator('[data-t="relic-a-hint"]')).toContainText('只加在本方骑士系和烈堤司的行：精锐烈堤司。');
  const initialFirst = await normalizedRowText(page, 0);
  const initialSecond = await normalizedRowText(page, 1);
  expect(initialFirst).toContain('攻击力16（近战）');
  await expect(page.getByRole('radio', { name: '0 件', exact: true })).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('radio', { name: '1 件', exact: true }).click();
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.relics).toBe('1');
  await expect(page.locator('[data-t="relic-a-tag"]')).toContainText('攻击 +1');
  expect(await normalizedRowText(page, 0)).toContain('攻击力17（近战）');
  expect(await normalizedRowText(page, 1)).toBe(initialSecond);

  await page.getByRole('radio', { name: '4 件', exact: true }).click();
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.relics).toBe('4');
  await expect(page.locator('[data-t="relic-a-tag"]')).toContainText('攻击 +4');
  expect(await normalizedRowText(page, 0)).toContain('攻击力20（近战）');
  expect(await normalizedRowText(page, 1)).toBe(initialSecond);

  await page.getByRole('radio', { name: '0 件', exact: true }).click();
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.relics).toBeUndefined();
  await expect(page.locator('[data-t="relic-a-tag"]')).toContainText('默认 0 件');
  expect(await normalizedRowText(page, 0)).toContain('攻击力16（近战）');
  expect(await normalizedRowText(page, 1)).toBe(initialSecond);

  await openHash(enemyRoute(HC_ROUTE), { ready: '[data-testid="fm-unlock-gate-card"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await ensureBatchUnlocked(page);
  await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectLithuaniansDuelQuery(hashParams(page), HC_ROUTE);
  await expect(page.locator('[data-t="relic-a-block"]')).toHaveCount(0);
});

test('立陶宛首卡换长戟失效科技逐个移除与时代预设恢复', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const viewport of MATRIX) {
    const calculateName = viewport.width === 1280 ? '计算混编结果' : '计算';
    await openHash(enemyRoute(LEITIS_ROUTE), { ready: `#formation-${LEITIS_ID}`, viewport, theme: 'light' });
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
    await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
    await expect.poll(() => mixedATechs(page).includes('219')).toBe(true);
    await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '长戟兵', '359');
    await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1236');
    await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '359');
    await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
    await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
    expect(decodeMixedDuel(hashParams(page)).input.a.relics).toBeUndefined();
    await expect(page.locator('.mix-error h2').filter({ hasText: '请修正配置后再计算' })).toBeVisible();
    await expect(page.getByRole('button', { name: calculateName, exact: true })).toBeDisabled();
    await expect(page.getByTestId('mixed-result')).toHaveCount(0);
    await openSideATechs(page);
    for (const id of INVALID_AFTER_HALBERDIER) {
      await expect(page.locator('.mix-field-error').filter({ hasText: `无效或不再适用的科技：${id}` })).toHaveCount(1);
    }

    if (viewport.width === 1280) {
      const removeButtons = page.getByRole('button', { name: '移除此科技', exact: true });
      while ((await removeButtons.count()) > 0) await removeButtons.first().click();
    } else {
      await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
      await expect.poll(() => numericSorted(mixedATechs(page))).toEqual(numericSorted(HALBERDIER_FULL_TECHS));
      expect(mixedATechs(page)).toHaveLength(12);
      expect(numericSorted(mixedATechs(page))).toEqual(expect.arrayContaining(['74', '76', '215', '602']));
    }
    expect(decodeMixedDuel(hashParams(page)).input.a.rows).toEqual([
      { uid: '1236', qty: '15' },
      { uid: '359', qty: '15' },
    ]);
    expect(decodeMixedDuel(hashParams(page)).input.a.relics).toBeUndefined();
    for (const id of INVALID_AFTER_HALBERDIER) expect(mixedATechs(page)).not.toContain(id);
    await expect(page.locator('.mix-error h2').filter({ hasText: '请修正配置后再计算' })).toHaveCount(0);
    const calculate = page.getByRole('button', { name: calculateName, exact: true });
    await expect(calculate).toBeEnabled();
    await calculate.click();
    await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-t="replay-stage-canvas"]')).toBeVisible({ timeout: 30_000 });
  }
});

test('立陶宛双卡生产默认、首卡手换长戟空科技与次卡化学取消重勾', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(directRoute(LEITIS_ROUTE), { ready: `#formation-${LEITIS_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const firstActions = await readActionHrefs(page);
  expectLithuaniansProductionQuery(queryFromHref(firstActions.production), LEITIS_ROUTE);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectLithuaniansProductionQuery(hashParams(page), LEITIS_ROUTE);
  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '长戟兵', '359');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1236');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect.poll(() => hashParams(page).get('rows')).toBe('1236:82:1,359:12:1');
  expect(hashParams(page).get('techs')).toBe('');
  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern(LEITIS_ROUTE), { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(firstActions);
  expectLithuaniansProductionQuery(queryFromHref(firstActions.production), LEITIS_ROUTE);

  await openHash(directRoute(HC_ROUTE), { ready: `#formation-${HC_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const secondActions = await readActionHrefs(page);
  expectLithuaniansProductionQuery(queryFromHref(secondActions.production), HC_ROUTE);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectLithuaniansProductionQuery(hashParams(page), HC_ROUTE);
  expect(await rowCost(page, 1)).toEqual({ 食物: '45', 黄金: '50' });
  const chemistry = page.getByRole('checkbox', { name: /化学/ });
  await expect(chemistry).toBeChecked();
  await chemistry.uncheck();
  await expect.poll(() => hashParams(page).get('techs')).toBe('');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '5');
  await expect(page.locator('#production-unit-error-1')).toHaveText('单位在当前文明、时代和科技方案下不可用，请重新选择。');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  await chemistry.check();
  await expect.poll(() => hashParams(page).get('techs')).toBe('47');
  await expect(page.locator('#production-unit-error-1')).toHaveCount(0);
  await expect(page.getByTestId('production-total')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern(HC_ROUTE), { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(secondActions);
  expectLithuaniansProductionQuery(queryFromHref(secondActions.production), HC_ROUTE);
});

test('立陶宛四卡双宽双主题短板完整、无横溢且数字不折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of MATRIX) {
    for (const theme of ['light', 'dark'] as const) {
      for (const route of ROUTES) {
        await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport, theme, waitFonts: true });
        await expect(page.locator(`#formation-${route.id}`)).toHaveText(route.title);
        await expect(page.locator('.fm-weakness-text')).toHaveText(route.weakness);
        await expectNoHorizontalOverflow(page, `${viewport.width}px ${theme} 立陶宛阵容页无横向溢出`);
        await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${viewport.width}px ${theme} 立陶宛数字不折行`);
      }
    }
  }
});
