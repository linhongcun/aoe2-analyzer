import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const HUSSAR_ID = 'cumans-hussar-kipchak';
const PALADIN_ID = 'cumans-paladin-skirmisher';
const HALBERDIER_ID = 'cumans-halberdier-kipchak';
const FRANKS_A_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  {
    id: HUSSAR_ID,
    title: '高速翼骑兵＋精锐钦察',
    weakness: '开阔地用翼骑转场，退路受限可换长戟守点。钦察受城堡产量限制，缺城堡可用靶场重装骑射过渡，仍缺护腕',
    rows: [
      { uid: '441', qty: '10' },
      { uid: '1233', qty: '10' },
    ],
    techs: ['47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212', '219', '435', '436', '437', '689'],
    productionRows: [
      { unit: 441, building: 101, count: '1' },
      { unit: 1233, building: 82, count: '1' },
    ],
    productionRowsText: '441:101:1,1233:82:1',
  },
  {
    id: PALADIN_ID,
    title: '高速游侠＋精锐掷矛手',
    weakness: '库曼缺护腕且无全部石墙、城门与高级箭塔',
    rows: [
      { uid: '569', qty: '10' },
      { uid: '6', qty: '10' },
    ],
    techs: ['47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212', '219', '435', '437'],
    productionRows: [
      { unit: 569, building: 101, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
    productionRowsText: '569:101:1,6:87:1',
  },
  {
    id: HALBERDIER_ID,
    title: '守点 · 长戟兵＋精锐钦察',
    weakness: '重骑压线时长戟能就地拦截，但转场慢。钦察仍要城堡和木金，缺石墙和高级箭塔，别让后排失去退路',
    rows: [
      { uid: '359', qty: '10' },
      { uid: '1233', qty: '10' },
    ],
    techs: ['47', '67', '68', '74', '75', '76', '77', '199', '200', '211', '212', '215', '219', '435', '436', '437', '602'],
    productionRows: [
      { unit: 359, building: 12, count: '1' },
      { unit: 1233, building: 82, count: '1' },
    ],
    productionRowsText: '359:12:1,1233:82:1',
  },
] as const;

type CumansRoute = (typeof ROUTES)[number];

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Cumans&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Cumans&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectCumansDuelQuery(params: URLSearchParams, route: CumansRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Cumans');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([...route.techs]);
  expect(decoded.input.a.rows).toEqual(route.rows.map((row) => ({ ...row })));
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_A_TECHS);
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

function expectCumansProductionQuery(params: URLSearchParams, route: CumansRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Cumans',
    '4',
    '3',
    '1',
    '',
    route.productionRowsText,
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Cumans', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Cumans formation action href');
  return { duel, production };
}

async function expectRouteCard(page: Page, route: CumansRoute): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, item] of ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(item.title);
    await expect(tabs.nth(index).locator('.formation-tab-age')).toHaveText('帝王时代');
  }
  await expect(tabs.nth(ROUTES.findIndex((item) => item.id === route.id))).toHaveAttribute('aria-selected', 'true');
  await expect(result.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('.formation-age-badge')).toContainText('帝王时代');
  await expect(panel.locator('.formation-choice')).toHaveCount(0);
  await expect(panel.locator('.formation-weakness p')).toHaveText(route.weakness);
  await expect(panel.locator('.formation-action')).toHaveCount(2);
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(route.rows.map((row) => `formation-${route.id}-unit-${row.uid}`));
  for (const href of [
    await panel.locator('.formation-action-primary').getAttribute('href'),
    await panel.locator('.formation-action-secondary').getAttribute('href'),
  ]) {
    expect(href).toBeTruthy();
    expect(href).not.toContain('1260');
  }
}

async function expectDefaultDuelControls(page: Page, route: CumansRoute): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Cumans');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  for (const [index, row] of route.rows.entries()) {
    await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', row.uid);
    await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(row.qty);
  }
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
}

async function expectDefaultProductionControls(page: Page, route: CumansRoute): Promise<void> {
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Cumans');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  for (const [index, row] of route.productionRows.entries()) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(row.unit));
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(row.building));
    await expect(page.locator(`#production-count-${index}`)).toHaveValue(row.count);
  }
}

async function expectKipchakRoundTrip(page: Page, route: CumansRoute, useTabUrl = false): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-unit-1233`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', '#/unit/1233?civ=Cumans');
  await expect(entity).toContainText('精锐钦察');
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe('#/unit/1233?civ=Cumans');
  await page.goBack();
  await expect(page).toHaveURL(useTabUrl ? tabRoutePattern(route.id) : routePattern(route.id), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
}

test('库曼三锚点单向落地、三签顺序与零候选徽标', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Cumans#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Cumans#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Cumans$/);
  await expect(page.locator('#formation-cumans-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Cumans&age=4$/);
  await expect(page.locator(`#formation-${HUSSAR_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectRouteCard(page, ROUTES[0]);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  for (const index of [1, 2, 0]) {
    await tabs.nth(index).click();
    await expect(page).toHaveURL(tabRoutePattern(ROUTES[index]!.id));
    await expectRouteCard(page, ROUTES[index]!);
  }
});

test('库曼共现精锐钦察在第 1/3 卡独立回焦且动作链接不变', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(`/formations?civ=Cumans&route=${HUSSAR_ID}`, { ready: `#formation-${HUSSAR_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const firstActions = await readActionHrefs(page);
  await expectKipchakRoundTrip(page, ROUTES[0]);
  expect(await readActionHrefs(page)).toEqual(firstActions);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(2).click();
  await expect(page).toHaveURL(tabRoutePattern(HALBERDIER_ID));
  await expectRouteCard(page, ROUTES[2]);
  const thirdActions = await readActionHrefs(page);
  await expectKipchakRoundTrip(page, ROUTES[2], true);
  expect(await readActionHrefs(page)).toEqual(thirdActions);
});

test('库曼三卡双工具默认带入逐项精确且生产科技均为空', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const route of ROUTES) {
    await openHash(`/formations?civ=Cumans&route=${route.id}`, { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    const actions = await readActionHrefs(page);
    expectCumansDuelQuery(queryFromHref(actions.duel), route);
    expectCumansProductionQuery(queryFromHref(actions.production), route);

    await page.locator('.formation-action-primary').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectCumansDuelQuery(hashParams(page), route);
    await expectDefaultDuelControls(page, route);
    await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(routePattern(route.id), { timeout: 10_000 });

    await page.locator('.formation-action-secondary').click();
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectCumansProductionQuery(hashParams(page), route);
    await expectDefaultProductionControls(page, route);
    expect(hashParams(page).get('techs')).toBe('');
    expect(hashParams(page).get('rows')).not.toContain('1260');
    await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
  }
});

test('库曼守点新卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}px ${theme}`;
      await openHash(`/formations?civ=Cumans&route=${HALBERDIER_ID}`, { ready: `#formation-${HALBERDIER_ID}`, viewport, theme, waitFonts: true });
      await expectRouteCard(page, ROUTES[2]);
      await expectNoHorizontalOverflow(page, `${label} 阵容页零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
    }
  }
});
