import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const CIV = 'Slavs';
const FIRST_ID = 'slavs-boyar-heavy-scorpion';
const SECOND_ID = 'slavs-druzhina-infantry-hussar-siege';
const THIRD_ID = 'slavs-halberdier-heavy-scorpion';
const FIRST_TITLE = '精锐贵族铁骑＋重型弩炮／精锐掷矛手';
const SECOND_TITLE = '皇家卫队步兵＋满甲翼骑兵＋折价重型投石车';
const THIRD_TITLE = '长戟兵＋折价重型弩炮';
const FIRST_WEAKNESS = '贵族铁骑怕长戟和骑射，弩炮要护住阵型。换精锐掷矛手能省后排黄金，但会失去弩炮的穿透火力';
const SECOND_WEAKNESS = '皇家卫队与征招依赖城堡；贴身步兵极易吃满己方重投友伤致自爆，须分线或手动控火';
const THIRD_WEAKNESS = '已有弩炮时可用长戟拦骑，省下前排黄金但机动性下降。折价弩炮仍耗木金';
const SKIRMISHER_FULL_TECHS = ['67', '81', '199', '211', '435', '39', '68', '82', '93', '200', '212', '47', '75', '80', '219'];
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
  productionRows: readonly { unit: number; building: number; count: string }[];
};

const ROUTES: readonly RouteDef[] = [
  {
    id: FIRST_ID,
    title: FIRST_TITLE,
    weakness: FIRST_WEAKNESS,
    rows: [
      { uid: '878', qty: '20' },
      { uid: '542', qty: '10' },
    ],
    productionRows: [
      { unit: 878, building: 82, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ],
  },
  {
    id: SECOND_ID,
    title: SECOND_TITLE,
    weakness: SECOND_WEAKNESS,
    rows: [
      { uid: '567', qty: '12' },
      { uid: '441', qty: '12' },
      { uid: '588', qty: '6' },
    ],
    productionRows: [
      { unit: 567, building: 12, count: '1' },
      { unit: 441, building: 101, count: '1' },
      { unit: 588, building: 49, count: '1' },
    ],
  },
  {
    id: THIRD_ID,
    title: THIRD_TITLE,
    weakness: THIRD_WEAKNESS,
    rows: [
      { uid: '359', qty: '20' },
      { uid: '542', qty: '10' },
    ],
    productionRows: [
      { unit: 359, building: 12, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ],
  },
];
const [FIRST_ROUTE, , THIRD_ROUTE] = ROUTES;

function directRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}`;
}

function enemyRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}&kind=rush&eg=1`;
}

function enemyUrlPattern(route: RouteDef): RegExp {
  return new RegExp(`#\\/formations\\?civ=${CIV}&route=${route.id}&kind=rush&eg=1$`);
}

function directUrlPattern(route: RouteDef): RegExp {
  return new RegExp(`#\\/formations\\?civ=${CIV}&route=${route.id}$`);
}

function tabUrlPattern(route: RouteDef): RegExp {
  return new RegExp(`#\\/formations\\?civ=${CIV}&age=4&route=${route.id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectSlavsDuelQuery(params: URLSearchParams, route: RouteDef): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(CIV);
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(route.rows.map((row) => ({ ...row })));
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

function expectSlavsProductionQuery(params: URLSearchParams, route: RouteDef): void {
  expect(params.get('civ')).toBe(CIV);
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe(CIV);
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Slavs formation production href');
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

async function openSideATechs(page: Page) {
  const details = page.locator('.mix-side.side-a details.mix-techs');
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
  return details;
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

async function expectFirstChoicePanel(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator(`#formation-${FIRST_ID}`)).toHaveText(FIRST_TITLE);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(FIRST_WEAKNESS);
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
}

test('斯拉夫原锚点单向 replace、中性入口、三签切换与共现弩炮双卡独立回焦', async ({ page, openHash }) => {
  test.setTimeout(360_000);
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
    await expect(page.locator('#formation-slavs-feudal-scouts')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('fm-tri-age-4').click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${CIV}&age=4$`));
    await expectFirstChoicePanel(page);
    const tabs = page.getByTestId('formations-result').getByRole('tab');
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(0)).toContainText(FIRST_TITLE);
    await expect(tabs.nth(1)).toContainText(SECOND_TITLE);
    await expect(tabs.nth(2)).toContainText(THIRD_TITLE);
    await expect(tabs.nth(3)).toContainText('皇家卫队长戟兵＋翼骑兵／精锐掷矛手');
    for (const [index, route] of ROUTES.entries()) {
      await tabs.nth(index).click();
      await expect(page).toHaveURL(tabUrlPattern(route));
      await expect(tabs.nth(index)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('.fm-weakness-text')).toHaveText(route.weakness);
      await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);
    }

    if (viewport.width === 1280) {
      await tabs.nth(0).click();
      const initialFirstActions = await readActionHrefs(page);
      await expect(page.locator(`#formation-${FIRST_ID}-roster-unit-6`)).toHaveCount(0);
      await page.getByTestId('fm-choice-1').click();
      await expect(page).toHaveURL(/pick=6/);
      await expectEntityRoundTrip(page, FIRST_ROUTE, { id: 6, zh: '精锐掷矛手' }, new RegExp(`#\\/formations\\?civ=${CIV}&age=4&route=${FIRST_ID}&pick=6$`));
      await page.getByTestId('fm-choice-0').click();
      await expect(page).not.toHaveURL(/pick=/);
      expect(await readActionHrefs(page)).toEqual(initialFirstActions);
      await expectFirstChoicePanel(page);
      await expectEntityRoundTrip(page, FIRST_ROUTE, { id: 542, zh: '重型弩炮' });
      await tabs.nth(2).click();
      await expectEntityRoundTrip(page, THIRD_ROUTE, { id: 542, zh: '重型弩炮' });
      await expect(page.locator(`#formation-${FIRST_ID}-roster-unit-542`)).toHaveCount(0);
      await expectEntityRoundTrip(page, THIRD_ROUTE, { id: 359, zh: '长戟兵' });
    }
  }
});

test('斯拉夫三卡双工具默认链接逐项解码并实点带入', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    expect(initialActions.duel).toBeNull();
    expectSlavsProductionQuery(queryFromHref(initialActions.production), route);
    await openProductionViaConfirm(page);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectSlavsProductionQuery(hashParams(page), route);
    for (const [index, expected] of route.productionRows.entries()) {
      await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(expected.unit));
      await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(expected.building));
      await expect(page.locator(`#production-count-${index}`)).toHaveValue(expected.count);
    }

    await openHash(enemyRoute(route), { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
    const enemyActions = await readActionHrefs(page);
    expect(enemyActions.duel).toBeTruthy();
    expectSlavsDuelQuery(queryFromHref(enemyActions.duel!), route);
    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectSlavsDuelQuery(hashParams(page), route);
    for (const [index, expected] of route.rows.entries()) {
      await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', expected.uid);
      await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(expected.qty);
    }
    await page.goBack();
    await expect(page).toHaveURL(enemyUrlPattern(route), { timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(enemyActions);
  }
});

test('斯拉夫首卡混编手换掷矛后 377 失效，两宽分别覆盖移除与时代预设恢复', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const viewport of MATRIX) {
    const calculateName = viewport.width === 1280 ? '计算混编结果' : '计算';
    await openHash(enemyRoute(FIRST_ROUTE), { ready: '#fm-duel', viewport, theme: 'light' });
    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
    await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
    await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.techs.includes('377')).toBe(true);
    await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '精锐掷矛手', '6');
    await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '878');
    await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '6');
    await expect(page.locator('#mix-a-qty-0')).toHaveValue('20');
    await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
    let edited = decodeMixedDuel(hashParams(page));
    expect(edited.input.a.rows).toEqual([
      { uid: '878', qty: '20' },
      { uid: '6', qty: '10' },
    ]);
    await expect(page.locator('.mix-error h2').filter({ hasText: '请修正配置后再计算' })).toBeVisible();
    await expect(page.getByRole('button', { name: calculateName, exact: true })).toBeDisabled();
    await expect(page.getByTestId('mixed-result')).toHaveCount(0);

    await openSideATechs(page);
    await expect(page.locator('.mix-field-error').filter({ hasText: '无效或不再适用的科技：377' })).toBeVisible();
    if (viewport.width === 1280) {
      await page.getByRole('button', { name: '移除此科技', exact: true }).click();
      await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.techs.includes('377')).toBe(false);
    } else {
      await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
      await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.techs).toEqual(SKIRMISHER_FULL_TECHS);
      expect(decodeMixedDuel(hashParams(page)).input.a.techs).toHaveLength(15);
    }
    edited = decodeMixedDuel(hashParams(page));
    expect(edited.input.a.techs).not.toContain('377');
    expect(edited.input.a.rows).toEqual([
      { uid: '878', qty: '20' },
      { uid: '6', qty: '10' },
    ]);
    await expect(page.locator('.mix-error h2').filter({ hasText: '请修正配置后再计算' })).toHaveCount(0);
    const calculate = page.getByRole('button', { name: calculateName, exact: true });
    await expect(calculate).toBeEnabled();
    await calculate.click();
    await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-t="replay-stage-canvas"]')).toBeVisible({ timeout: 30_000 });

    await page.goBack();
    await expect(page).toHaveURL(enemyUrlPattern(FIRST_ROUTE), { timeout: 10_000 });
    const restored = await readActionHrefs(page);
    expect(restored.duel).toBeTruthy();
    expectSlavsDuelQuery(queryFromHref(restored.duel!), FIRST_ROUTE);
    expect(queryFromHref(restored.duel!).toString()).not.toContain('%226%22');
  }
});

test('斯拉夫首卡生产手换掷矛保留城堡、改用靶场且返回不污染默认', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash(directRoute(FIRST_ROUTE), { ready: `#formation-${FIRST_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectSlavsProductionQuery(hashParams(page), FIRST_ROUTE);
  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '精锐掷矛手', '6');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '878');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '6');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await expect.poll(() => hashParams(page).get('rows')).toBe('878:82:1,6:87:1');
  expect(hashParams(page).get('techs')).toBe('');
  expect(await rowCost(page, 1)).toEqual({ 食物: '25', 木材: '35' });
  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern(FIRST_ROUTE), { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  expectSlavsProductionQuery(queryFromHref(initialActions.production), FIRST_ROUTE);
});

test('斯拉夫首末卡双宽双主题新文案完整、无横溢且数字不折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of MATRIX) {
    for (const theme of ['light', 'dark'] as const) {
      for (const route of [FIRST_ROUTE, THIRD_ROUTE]) {
        await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport, theme, waitFonts: true });
        await expect(page.locator(`#formation-${route.id}`)).toHaveText(route.title);
        await expect(page.locator('.fm-weakness-text')).toHaveText(route.weakness);
        await expectNoHorizontalOverflow(page, `${viewport.width}px ${theme} 斯拉夫阵容页无横向溢出`);
        await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${viewport.width}px ${theme} 斯拉夫数字不折行`);
      }
    }
  }
});
