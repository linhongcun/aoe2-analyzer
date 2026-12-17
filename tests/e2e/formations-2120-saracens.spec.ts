import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const FIRST_ID = 'saracens-hussar-mameluke';
const SECOND_ID = 'saracens-hussar-arbalester-zero-castle';
const FIRST_ROUTE = `/formations?civ=Saracens&route=${FIRST_ID}`;
const FIRST_ENEMY_ROUTE = `/formations?civ=Saracens&route=${FIRST_ID}&kind=rush&eg=1`;
const FIRST_URL = new RegExp(`#\\/formations\\?civ=Saracens&route=${FIRST_ID}$`);
const FIRST_TAB_URL = new RegExp(`#\\/formations\\?civ=Saracens&age=4&route=${FIRST_ID}$`);
const FIRST_TITLE = '精锐马穆鲁克配翼骑兵或精锐掷矛手';
const FIRST_WEAKNESS = '有侧路用翼骑，长戟挡路可换掷矛压弓。无城堡难补马穆鲁克，遇重骑可另试重装骆驼配劲弩。';
const SECOND_TITLE = '零城堡满配翼骑兵＋劲弩手';
const SECOND_WEAKNESS = '缺长戟和重型骑士使前排上限偏低，纯零城堡路线正面怕双金强阵';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  {
    id: FIRST_ID,
    title: FIRST_TITLE,
    weakness: FIRST_WEAKNESS,
    rows: [
      { uid: '556', qty: '15' },
      { uid: '441', qty: '15' },
    ],
    productionRows: [
      { unit: 556, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ],
    productionRowsText: '556:82:1,441:101:1',
  },
  {
    id: SECOND_ID,
    title: SECOND_TITLE,
    weakness: SECOND_WEAKNESS,
    rows: [
      { uid: '441', qty: '15' },
      { uid: '492', qty: '15' },
    ],
    productionRows: [
      { unit: 441, building: 101, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ],
    productionRowsText: '441:101:1,492:87:1',
  },
] as const;

type SaracensRoute = (typeof ROUTES)[number];

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Saracens&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Saracens&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectSaracensDuelQuery(params: URLSearchParams, route: SaracensRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Saracens');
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

function expectSaracensProductionQuery(params: URLSearchParams, route: SaracensRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Saracens',
    '4',
    '3',
    '1',
    '',
    route.productionRowsText,
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Saracens', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Saracens formation production href');
  return { duel, production };
}

async function expectRouteCard(page: Page, route: SaracensRoute): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(FIRST_TITLE);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(SECOND_TITLE);
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText('翼骑重投马穆鲁克／冠军剑士马穆鲁克');
  await expect(tabs.nth(3).locator('.formation-tab-title')).toHaveText('长枪兵＋翼骑兵／精锐掷矛手');
  await expect(tabs.nth(route.id === FIRST_ID ? 0 : 1)).toHaveAttribute('aria-selected', 'true');
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  if (route.id === FIRST_ID) {
    await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(2);
    const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
    expect(entityIds).toEqual([`formation-${FIRST_ID}-roster-unit-556`, `formation-${FIRST_ID}-roster-unit-441`]);
    await expect(panel.locator(`#formation-${FIRST_ID}-roster-unit-6`)).toHaveCount(0);
  } else {
    await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
    const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
    expect(entityIds).toEqual([`formation-${SECOND_ID}-roster-unit-441`, `formation-${SECOND_ID}-roster-unit-492`]);
  }
}

async function expectDefaultDuelControls(page: Page, route: SaracensRoute): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Saracens');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(route.rows.length);
  for (const [index, row] of route.rows.entries()) {
    await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', row.uid);
    await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(row.qty);
  }
  await expect(page.locator(`#mix-a-unit-${route.rows.length}`)).toHaveCount(0);
}

async function expectDefaultProductionControls(page: Page, route: SaracensRoute): Promise<void> {
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Saracens');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByTestId('production-row')).toHaveCount(route.productionRows.length);
  for (const [index, row] of route.productionRows.entries()) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(row.unit));
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(row.building));
    await expect(page.locator(`#production-count-${index}`)).toHaveValue(row.count);
  }
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function expectEntityRoundTrip(
  page: Page,
  route: SaracensRoute,
  unit: { id: number; zh: string },
  useTabUrl = false,
  returnPattern?: RegExp,
): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-roster-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Saracens`);
  await expect(entity).toContainText(unit.zh);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Saracens`);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern ?? (useTabUrl ? tabRoutePattern(route.id) : routePattern(route.id)), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
}

test('萨拉森旧锚点单向落地、中性入口与双签切换', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Saracens#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Saracens#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Saracens$/);
  await expect(page.locator('#formation-saracens-feudal-archers')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Saracens&age=4$/);
  await expect(page.locator(`#formation-${FIRST_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectRouteCard(page, ROUTES[0]);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabRoutePattern(SECOND_ID));
  await expectRouteCard(page, ROUTES[1]);
  await tabs.nth(0).click();
  await expect(page).toHaveURL(FIRST_TAB_URL);
  await expectRouteCard(page, ROUTES[0]);
});

test('萨拉森共现翼骑兵双卡独立回焦且查看精锐掷矛手不改默认动作', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(FIRST_ROUTE, { ready: `#formation-${FIRST_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectRouteCard(page, ROUTES[0]);
  const firstActions = await readActionHrefs(page);
  expect(firstActions.duel).toBeNull();
  expectSaracensProductionQuery(queryFromHref(firstActions.production), ROUTES[0]);
  await expectEntityRoundTrip(page, ROUTES[0], { id: 441, zh: '翼骑兵' });
  expect(await readActionHrefs(page)).toEqual(firstActions);
  await expect(page.locator(`#formation-${FIRST_ID}-roster-unit-6`)).toHaveCount(0);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=6/);
  await expectEntityRoundTrip(page, ROUTES[0], { id: 6, zh: '精锐掷矛手' }, true, /pick=6/);
  await page.getByTestId('fm-choice-0').click();
  await expect(page).not.toHaveURL(/pick=/);
  expect(await readActionHrefs(page)).toEqual(firstActions);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabRoutePattern(SECOND_ID));
  await expectRouteCard(page, ROUTES[1]);
  const secondActions = await readActionHrefs(page);
  await expectEntityRoundTrip(page, ROUTES[1], { id: 441, zh: '翼骑兵' }, true);
  expect(await readActionHrefs(page)).toEqual(secondActions);
});

test('萨拉森双路线默认混编 PK 与持续生产实点带入精确', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const route of ROUTES) {
    await openHash(`/formations?civ=Saracens&route=${route.id}&kind=rush&eg=1`, {
      ready: '#fm-duel',
      viewport: { width: 1280, height: 900 },
      theme: 'light',
    });
    const actions = await readActionHrefs(page);
    expect(actions.duel).toBeTruthy();
    expectSaracensDuelQuery(queryFromHref(actions.duel!), route);
    expectSaracensProductionQuery(queryFromHref(actions.production), route);

    await page.locator('#fm-duel').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectSaracensDuelQuery(hashParams(page), route);
    await expectDefaultDuelControls(page, route);
    await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });

    await openProductionViaConfirm(page);
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectSaracensProductionQuery(hashParams(page), route);
    await expectDefaultProductionControls(page, route);
    await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
  }
});

test('萨拉森首卡手换精锐掷矛手后空科技直接重算通过且返回不污染', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(FIRST_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectSaracensDuelQuery(hashParams(page), ROUTES[0]);
  await expectDefaultDuelControls(page, ROUTES[0]);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '精锐掷矛手', '6');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '556');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '6');
  await expect
    .poll(() => JSON.parse(hashParams(page).get('ma')!).rows)
    .toEqual([
      { uid: '556', qty: '15' },
      { uid: '6', qty: '15' },
    ]);
  await expect.poll(() => JSON.parse(hashParams(page).get('ma')!).techs).toEqual([]);
  await expect(page.locator('p.mix-field-error')).toHaveCount(0);
  await expect(page.locator('.mix-calculate')).toContainText('双方配置已就绪');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectSaracensDuelQuery(hashParams(page), ROUTES[0]);
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '441');
});

test('萨拉森首卡生产手换精锐掷矛手落靶场且返回不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(FIRST_ROUTE, { ready: `#formation-${FIRST_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectSaracensProductionQuery(hashParams(page), ROUTES[0]);
  await expectDefaultProductionControls(page, ROUTES[0]);

  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '精锐掷矛手', '6');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '556');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '6');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await expect.poll(() => hashParams(page).get('rows')).toBe('556:82:1,6:87:1');
  expect(hashParams(page).get('techs')).toBe('');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(FIRST_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectSaracensProductionQuery(hashParams(page), ROUTES[0]);
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '441');
});

test('萨拉森首卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}px ${theme}`;
      await openHash(FIRST_ROUTE, { ready: `#formation-${FIRST_ID}`, viewport, theme, waitFonts: true });
      await expectRouteCard(page, ROUTES[0]);
      await expectNoHorizontalOverflow(page, `${label} 阵容页零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
    }
  }
});
