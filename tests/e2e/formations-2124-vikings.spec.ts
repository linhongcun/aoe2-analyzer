import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const CIV = 'Vikings';
const BERSERK_ID = 'vikings-berserk-skirmisher-siege';
const TARGET_ID = 'vikings-bogsveigar-arbalest-pikeman';
const LOW_ID = 'vikings-pikeman-skirmisher-zero-gold';
const BERSERK_TITLE = '酋长精锐狂战士＋精锐掷矛手';
const TARGET_TITLE = '博格斯维加尔劲弩手＋酋长护卫（长枪兵／冠军剑士）';
const LOW_TITLE = '酋长高血长枪兵＋精锐掷矛手';
const BERSERK_WEAKNESS = '维京无长戟兵、火枪手、手推炮、重型投石车、重装骑马弩、翼骑、游侠与骑射';
const TARGET_WEAKNESS = '劲弩缺扳指，长枪不能升长戟。对纯重骑或缺金时用长枪。重骑混弓时，已研酋长且能供双金再考虑冠军。酋长也强化长枪';
const LOW_WEAKNESS = '缺长戟，纯步兵缺机动切攻城；免金仅指训练 0 金，酋长研究费与升级费另计';
const MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

type RouteDef = {
  id: string;
  title: string;
  weakness: string;
  units: readonly { id: number; zh: string }[];
  rows: readonly { uid: string; qty: string }[];
  productionRows: readonly { unit: number; building: number; count: string }[];
};

const ROUTES: readonly RouteDef[] = [
  {
    id: BERSERK_ID,
    title: BERSERK_TITLE,
    weakness: BERSERK_WEAKNESS,
    units: [
      { id: 694, zh: '精锐狂战士' },
      { id: 6, zh: '精锐掷矛手' },
    ],
    rows: [
      { uid: '694', qty: '15' },
      { uid: '6', qty: '15' },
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
    units: [
      { id: 492, zh: '劲弩手' },
      { id: 358, zh: '长枪兵' },
      { id: 567, zh: '冠军剑士' },
    ],
    rows: [
      { uid: '492', qty: '15' },
      { uid: '358', qty: '15' },
    ],
    productionRows: [
      { unit: 492, building: 87, count: '1' },
      { unit: 358, building: 12, count: '1' },
    ],
  },
  {
    id: LOW_ID,
    title: LOW_TITLE,
    weakness: LOW_WEAKNESS,
    units: [
      { id: 358, zh: '长枪兵' },
      { id: 6, zh: '精锐掷矛手' },
    ],
    rows: [
      { uid: '358', qty: '15' },
      { uid: '6', qty: '15' },
    ],
    productionRows: [
      { unit: 358, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
  },
];
const [BERSERK_ROUTE, TARGET_ROUTE] = ROUTES;

function directRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}`;
}

function enemyRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}&kind=rush&eg=1`;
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
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(route.rows.map((row) => ({ ...row })));
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('567');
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

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Vikings formation production href');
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

async function expectTargetChoicePanel(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator(`#formation-${TARGET_ID}`)).toHaveText(TARGET_TITLE);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(TARGET_WEAKNESS);
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
}

test('维京原锚点单向 replace、中性入口、三签切换与第二卡三单位精确回焦', async ({ page, openHash }) => {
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
    await page.getByTestId('fm-tri-age-4').click();
    await expect(page).toHaveURL(/#\/formations\?civ=Vikings&age=4$/);
    await expect(page.locator(`#formation-${BERSERK_ID}`)).toBeVisible();
    const tabs = page.getByTestId('formations-result').getByRole('tab');
    await expect(tabs).toHaveCount(3);
    await expect(tabs.nth(0)).toContainText(BERSERK_TITLE);
    await expect(tabs.nth(1)).toContainText(TARGET_TITLE);
    await expect(tabs.nth(2)).toContainText(LOW_TITLE);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await tabs.nth(1).click();
    await expect(page).toHaveURL(tabUrlPattern(TARGET_ROUTE));
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expectTargetChoicePanel(page);
    await tabs.nth(2).click();
    await expect(page).toHaveURL(tabUrlPattern(ROUTES[2]));
    await expect(page.locator('.fm-weakness-text')).toHaveText(LOW_WEAKNESS);
    await expect(page.locator(`#formation-${LOW_ID}-support-tech-463`)).toHaveAttribute('href', '#/tech/463?civ=Vikings');
    await expect(page.locator(`#formation-${LOW_ID}-support-tech-463`)).toContainText('酋长');
    await tabs.nth(0).click();
    await expect(page).toHaveURL(tabUrlPattern(BERSERK_ROUTE));
    await expect(page.locator('.fm-weakness-text')).toHaveText(BERSERK_WEAKNESS);
    await tabs.nth(1).click();
    await expect(page).toHaveURL(tabUrlPattern(TARGET_ROUTE));

    if (viewport.width === 1280) {
      const initialActions = await readActionHrefs(page);
      for (const unit of TARGET_ROUTE.units.slice(0, 2)) await expectEntityRoundTrip(page, TARGET_ROUTE, unit);
      await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-567`)).toHaveCount(0);
      await page.getByTestId('fm-choice-1').click();
      await expect(page).toHaveURL(/pick=567/);
      await expectEntityRoundTrip(page, TARGET_ROUTE, TARGET_ROUTE.units[2], new RegExp(`#\\/formations\\?civ=${CIV}&age=4&route=${TARGET_ID}&pick=567$`));
      await page.getByTestId('fm-choice-0').click();
      await expect(page).not.toHaveURL(/pick=/);
      expect(await readActionHrefs(page)).toEqual(initialActions);
    }
  }
});

test('维京双工具默认解码、混编手换冠军重算与生产手换冠军防污染', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    expect((await readActionHrefs(page)).duel).toBeNull();
    await expect(page.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');

    await openHash(enemyRoute(route), { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    expect(initialActions.duel).toBeTruthy();
    expectVikingsDuelQuery(queryFromHref(initialActions.duel!), route);
    expectVikingsProductionQuery(queryFromHref(initialActions.production), route);

    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectVikingsDuelQuery(hashParams(page), route);
    await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', route.rows[0]!.uid);
    await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', route.rows[1]!.uid);
    await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
    await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');

    if (route.id === TARGET_ID) {
      await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
      await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '冠军剑士', '567');
      await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '492');
      await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '567');
      await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
      await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
      const edited = decodeMixedDuel(hashParams(page));
      expect(edited.errors).toEqual([]);
      expect(edited.input.a.rows).toEqual([
        { uid: '492', qty: '15' },
        { uid: '567', qty: '15' },
      ]);
      expect(edited.input.a.techs).toEqual([]);
      await expect(page.locator('.mix-field-error')).toHaveCount(0);
      await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
      await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
    }
    await page.goBack();
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);

    await openProductionViaConfirm(page);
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
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);
    expectVikingsDuelQuery(queryFromHref(initialActions.duel!), route);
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
