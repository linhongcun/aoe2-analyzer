import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';

const CIV = 'Vikings';
const BERSERK_ID = 'vikings-berserk-skirmisher-siege';
const TARGET_ID = 'vikings-bogsveigar-arbalest-pikeman';
const BERSERK_TITLE = '酋长精锐狂战士＋精锐掷矛手';
const TARGET_TITLE = '博格斯维加尔劲弩手＋酋长护卫（长枪兵／冠军剑士）';
const BERSERK_WEAKNESS = '维京无长戟兵、火枪手、手推炮、重型投石车、重装骑马弩、翼骑、游侠与骑射';
const TARGET_WEAKNESS = '劲弩缺扳指，长枪不能升长戟。对纯重骑或缺金时用长枪。重骑混弓时，已研酋长且能供双金再考虑冠军。酋长也强化长枪';
const BERSERK_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '463', '602'];
const TARGET_TECHS = ['47', '49', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '463', '602'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

type RouteDef = {
  id: string;
  title: string;
  weakness: string;
  techs: readonly string[];
  units: readonly { id: number; zh: string }[];
  rows: readonly { uid: string; qty: string }[];
  productionRows: readonly { unit: number; building: number; count: string }[];
};

const ROUTES: readonly RouteDef[] = [
  {
    id: BERSERK_ID,
    title: BERSERK_TITLE,
    weakness: BERSERK_WEAKNESS,
    techs: BERSERK_TECHS,
    units: [
      { id: 694, zh: '精锐狂战士' },
      { id: 6, zh: '精锐掷矛手' },
    ],
    rows: [
      { uid: '694', qty: '10' },
      { uid: '6', qty: '10' },
    ],
    productionRows: [
      { unit: 694, building: 82, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
  },
  {
    id: TARGET_ID,
    title: TARGET_TITLE,
    weakness: TARGET_WEAKNESS,
    techs: TARGET_TECHS,
    units: [
      { id: 492, zh: '劲弩手' },
      { id: 358, zh: '长枪兵' },
      { id: 567, zh: '冠军剑士' },
    ],
    rows: [
      { uid: '492', qty: '10' },
      { uid: '358', qty: '10' },
    ],
    productionRows: [
      { unit: 492, building: 87, count: '1' },
      { unit: 358, building: 12, count: '1' },
    ],
  },
];
const [BERSERK_ROUTE, TARGET_ROUTE] = ROUTES;

function directRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}`;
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

function expectVikingsDuelQuery(params: URLSearchParams, route: RouteDef): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(CIV);
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([...route.techs]);
  expect(decoded.input.a.rows).toEqual(route.rows.map((row) => ({ ...row })));
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('567');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_TECHS);
  expect(decoded.input.b.rows).toEqual([
    { uid: '569', qty: '10' },
    { uid: '359', qty: '10' },
  ]);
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

function expectVikingsProductionQuery(params: URLSearchParams, route: RouteDef): void {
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

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Vikings formation action href');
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

async function expectEntityRoundTrip(page: Page, route: RouteDef, unit: { id: number; zh: string }): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=${CIV}`);
  await expect(entity).toContainText(unit.zh);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=${CIV}`);
  await page.goBack();
  await expect(page).toHaveURL(tabUrlPattern(route), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect(entity).toBeInViewport();
}

async function expectTargetChoicePanel(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator(`#formation-${TARGET_ID}`)).toHaveText(TARGET_TITLE);
  await expect(panel.locator('.formation-block > h4').first()).toHaveText('现在出什么 · 必配主力');
  await expect(panel.locator('.formation-choice-title')).toHaveText('择一搭档（按局势选一组，不同时必出）');
  const choices = panel.locator('.formation-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0).locator('.formation-choice-head b')).toContainText('方案 1');
  await expect(choices.nth(0).locator('.formation-choice-head small')).toHaveText('默认');
  await expect(choices.nth(1).locator('.formation-choice-head b')).toContainText('方案 2');
  await expect(choices.nth(1).locator('.formation-choice-head small')).toHaveCount(0);
  await expect(panel.locator('.formation-choice-head small')).toHaveCount(1);
  await expect(panel.locator('.formation-weakness p')).toHaveText(TARGET_WEAKNESS);
  await expect(panel.locator('.formation-candidate-badge')).toHaveCount(0);
}

test('维京原锚点单向 replace、中性入口、双签切换与第二卡三单位精确回焦', async ({ page, openHash }) => {
  test.setTimeout(240_000);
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
    await expect(page.locator('#formation-vikings-feudal-men-at-arms')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
    await expect(page).toHaveURL(/#\/formations\?civ=Vikings&age=4$/);
    await expect(page.locator(`#formation-${BERSERK_ID}`)).toBeVisible();
    const tabs = page.getByTestId('formations-result').getByRole('tab');
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(0)).toContainText(BERSERK_TITLE);
    await expect(tabs.nth(1)).toContainText(TARGET_TITLE);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await tabs.nth(1).click();
    await expect(page).toHaveURL(tabUrlPattern(TARGET_ROUTE));
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expectTargetChoicePanel(page);
    await tabs.nth(0).click();
    await expect(page).toHaveURL(tabUrlPattern(BERSERK_ROUTE));
    await expect(page.locator('.formation-weakness p')).toHaveText(BERSERK_WEAKNESS);
    await tabs.nth(1).click();
    await expect(page).toHaveURL(tabUrlPattern(TARGET_ROUTE));

    if (viewport.width === 1280) {
      const initialActions = await readActionHrefs(page);
      for (const unit of TARGET_ROUTE.units) await expectEntityRoundTrip(page, TARGET_ROUTE, unit);
      expect(await readActionHrefs(page)).toEqual(initialActions);
      await expect(page.locator('.formation-choice-head small')).toHaveCount(1);
    }
  }
});

test('维京双工具默认解码、混编手换冠军重算与生产手换冠军防污染', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    expectVikingsDuelQuery(queryFromHref(initialActions.duel), route);
    expectVikingsProductionQuery(queryFromHref(initialActions.production), route);

    await page.locator('.formation-action-primary').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectVikingsDuelQuery(hashParams(page), route);
    await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', route.rows[0]!.uid);
    await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', route.rows[1]!.uid);
    await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
    await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');

    if (route.id === TARGET_ID) {
      await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
      await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '冠军剑士', '567');
      await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '492');
      await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '567');
      await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
      await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
      const edited = decodeMixedDuel(hashParams(page));
      expect(edited.errors).toEqual([]);
      expect(edited.input.a.rows).toEqual([
        { uid: '492', qty: '10' },
        { uid: '567', qty: '10' },
      ]);
      expect(edited.input.a.techs).toEqual([...TARGET_TECHS]);
      expect(edited.input.a.techs).toEqual(expect.arrayContaining(['463', '49']));
      await expect(page.locator('.mix-field-error')).toHaveCount(0);
      await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
      await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
    }
    await page.goBack();
    await expect(page).toHaveURL(directUrlPattern(route), { timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);

    await page.locator('.formation-action-secondary').click();
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectVikingsProductionQuery(hashParams(page), route);
    for (const [index, expected] of route.productionRows.entries()) {
      await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(expected.unit));
      await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(expected.building));
      await expect(page.locator(`#production-count-${index}`)).toHaveValue(expected.count);
    }
    if (route.id === TARGET_ID) {
      await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '冠军剑士', '567');
      await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '492');
      await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '567');
      await expect(page.locator('#production-building-1')).toHaveValue('12');
      await expect.poll(() => hashParams(page).get('rows')).toBe('492:87:1,567:12:1');
      expect(hashParams(page).get('techs')).toBe('');
    }
    await page.goBack();
    await expect(page).toHaveURL(directUrlPattern(route), { timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);
    expectVikingsDuelQuery(queryFromHref(initialActions.duel), route);
    expectVikingsProductionQuery(queryFromHref(initialActions.production), route);
  }
});

test('维京第二卡双宽双主题长标题与 54 字短板完整、无横溢且数字不折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of MATRIX) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(directRoute(TARGET_ROUTE), { ready: `#formation-${TARGET_ID}`, viewport, theme, waitFonts: true });
      await expectTargetChoicePanel(page);
      await expectNoHorizontalOverflow(page, `${viewport.width}px ${theme} 维京阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${viewport.width}px ${theme} 维京数字不折行`);
    }
  }
});
