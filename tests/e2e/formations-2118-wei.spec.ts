import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const FIRST_ID = 'wei-heavy-cavalry-heavy-scorpion';
const SECOND_ID = 'wei-heavy-cavalry-elite-skirmisher';
const THIRD_ID = 'wei-hussar-elite-skirmisher';
const FOURTH_ID = 'wei-hussar-xianbei';
const FIRST_ROUTE = `/formations?civ=Wei&route=${FIRST_ID}`;
const FIRST_URL = new RegExp(`#\\/formations\\?civ=Wei&route=${FIRST_ID}$`);
const FIRST_WEAKNESS = '双金升级贵，配曹操须护住他保光环。重骑压线且金紧，可让长戟接替整排骑兵。弩炮仍耗金，更费木和人口，部分换防待验';
const HEAVY_SCORPION_A_TECHS = ['39', '47', '67', '68', '75', '81', '82', '435', '1062'];
const SKIRMISH_A_TECHS = ['39', '47', '67', '68', '75', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437', '1062'];
const XIANBEI_A_TECHS = ['39', '67', '68', '81', '82', '199', '200', '211', '212', '435', '437'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_CASTLE_TECHS = ['39', '67', '68', '81', '82', '199', '200', '211', '212'];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  {
    id: FIRST_ID,
    title: '帝王正面输出',
    ageLabel: '帝王时代',
    weakness: FIRST_WEAKNESS,
    units: [
      { id: 1946, zh: '重装黑光铠骑兵' },
      { id: 542, zh: '重型弩炮' },
    ],
    duelRows: [
      { uid: '1946', qty: '10' },
      { uid: '542', qty: '10' },
    ],
    productionRows: [
      { unit: 1946, building: 101, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ],
    productionRowsRaw: '1946:101:1,542:49:1',
    age: '4',
    aTechs: HEAVY_SCORPION_A_TECHS,
    bTechs: FRANKS_IMPERIAL_TECHS,
    bRows: [
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ],
  },
  {
    id: SECOND_ID,
    title: '帝王有限金拉锯',
    ageLabel: '帝王时代',
    weakness: '单金前排持续战损难补，成型前怕强弓与重骑压迫',
    units: [
      { id: 1946, zh: '重装黑光铠骑兵' },
      { id: 6, zh: '精锐掷矛手' },
    ],
    duelRows: [
      { uid: '1946', qty: '10' },
      { uid: '6', qty: '10' },
    ],
    productionRows: [
      { unit: 1946, building: 101, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
    productionRowsRaw: '1946:101:1,6:87:1',
    age: '4',
    aTechs: SKIRMISH_A_TECHS,
    bTechs: FRANKS_IMPERIAL_TECHS,
    bRows: [
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ],
  },
  {
    id: THIRD_ID,
    title: '帝王断金残局',
    ageLabel: '帝王时代',
    weakness: '免金残局输出有限，只能牵制控图，不能硬接满金主力',
    units: [
      { id: 441, zh: '翼骑兵' },
      { id: 6, zh: '精锐掷矛手' },
    ],
    duelRows: [
      { uid: '441', qty: '10' },
      { uid: '6', qty: '10' },
    ],
    productionRows: [
      { unit: 441, building: 101, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
    productionRowsRaw: '441:101:1,6:87:1',
    age: '4',
    aTechs: SKIRMISH_A_TECHS,
    bTechs: FRANKS_IMPERIAL_TECHS,
    bRows: [
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ],
  },
  {
    id: FOURTH_ID,
    title: '鲜卑过渡',
    ageLabel: '城堡时代',
    weakness: '鲜卑充能多箭后期输出上限有限，帝王配曹操光环可大幅减损但严防暴毙，终局仍须转重骑与弩炮',
    units: [
      { id: 546, zh: '轻型骑兵' },
      { id: 1952, zh: '鲜卑掠骑兵' },
    ],
    duelRows: [
      { uid: '546', qty: '10' },
      { uid: '1952', qty: '10' },
    ],
    productionRows: [
      { unit: 546, building: 101, count: '1' },
      { unit: 1952, building: 87, count: '1' },
    ],
    productionRowsRaw: '546:101:1,1952:87:1',
    age: '3',
    aTechs: XIANBEI_A_TECHS,
    bTechs: FRANKS_CASTLE_TECHS,
    bRows: [
      { uid: '38', qty: '10' },
      { uid: '24', qty: '10' },
    ],
  },
] as const;

type WeiRoute = (typeof ROUTES)[number];
const IMPERIAL_ROUTES = ROUTES.filter((route) => route.age === '4');

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Wei&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Wei&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectWeiDuelQuery(params: URLSearchParams, route: WeiRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Wei');
  expect(decoded.input.a.age).toBe(route.age);
  expect(decoded.input.a.techs).toEqual([...route.aTechs]);
  expect(decoded.input.a.rows).toEqual([...route.duelRows]);
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe(route.age);
  expect(decoded.input.b.techs).toEqual([...route.bTechs]);
  expect(decoded.input.b.rows).toEqual([...route.bRows]);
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

function expectWeiProductionQuery(params: URLSearchParams, route: WeiRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Wei',
    route.age,
    '3',
    '1',
    '',
    route.productionRowsRaw,
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Wei', age: Number(route.age), walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Wei formation action href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, route] of IMPERIAL_ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
    await expect(tabs.nth(index).locator('.formation-tab-age')).toHaveText(route.ageLabel);
  }
}

async function expectRouteCard(page: Page, route: WeiRoute): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  if (route.age === '4') {
    await expectTabOrder(page);
    await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
    await expect(page.locator(`#formation-tab-${route.id}`)).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toHaveAttribute('id', `formation-panel-${route.id}`);
    await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${route.id}`);
  } else {
    await expect(result.getByRole('tab')).toHaveCount(0);
    expect(await panel.getAttribute('id')).toBeNull();
    expect(await panel.getAttribute('aria-labelledby')).toBeNull();
  }
  await expect(result.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('.formation-age-badge')).toContainText(route.ageLabel);
  await expect(panel.locator('.formation-block > h4').first()).toHaveText('现在出什么 · 主力兵种');
  await expect(panel.locator('.formation-choice')).toHaveCount(0);
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(route.units.map(({ id }) => `formation-${route.id}-unit-${id}`));
  for (const unit of route.units) {
    await expect(page.locator(`#formation-${route.id}-unit-${unit.id}`)).toHaveAttribute('href', `#/unit/${unit.id}?civ=Wei`);
    await expect(page.locator(`#formation-${route.id}-unit-${unit.id}`)).toContainText(unit.zh);
  }
  await expect(panel.locator('.formation-weakness p')).toHaveText(route.weakness);
  await expect(panel.locator('.formation-action')).toHaveCount(2);
  await expect(panel.locator('.formation-action-hint')).toContainText('按本文明与当前时代带入主力混编 PK 与持续生产。');
}

async function expectEntityRoundTrip(
  page: Page,
  route: WeiRoute,
  unit: { id: number; zh: string },
  initialActions: { duel: string; production: string },
): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(unit.zh);
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Wei`);
  await page.goBack();
  await expect(page).toHaveURL(routePattern(route.id), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

test('魏首卡旧锚点单向落地、中性入口转帝王、三签顺序与零候选徽标', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  await page.goto(`./#/civ/Wei#formation-${FIRST_ID}`);
  await expect(page).toHaveURL(FIRST_URL);
  await expect(page.locator(`#formation-${FIRST_ID}`)).toBeFocused({ timeout: 15_000 });
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });

  await openHash('/civ/Wei#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Wei$/);
  await expect(page.locator('#formation-wei-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Wei&age=4$/);
  await expect(page.locator(`#formation-${FIRST_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectRouteCard(page, ROUTES[0]);
  expect(FIRST_WEAKNESS).toHaveLength(55);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  for (const [index, route] of IMPERIAL_ROUTES.entries()) {
    await tabs.nth(index).click();
    await expect(page).toHaveURL(tabRoutePattern(route.id));
    await expectRouteCard(page, route);
  }
});

test('魏首卡单位详情往返精准回焦且动作链接不变', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash(FIRST_ROUTE, { ready: `#formation-${FIRST_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectRouteCard(page, ROUTES[0]);
  const initialActions = await readActionHrefs(page);
  expectWeiDuelQuery(queryFromHref(initialActions.duel), ROUTES[0]);
  expectWeiProductionQuery(queryFromHref(initialActions.production), ROUTES[0]);
  for (const unit of ROUTES[0].units) await expectEntityRoundTrip(page, ROUTES[0], unit, initialActions);
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('魏首卡双工具默认带入重装黑光铠骑兵与重型弩炮', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash(FIRST_ROUTE, { ready: `#formation-${FIRST_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectWeiDuelQuery(queryFromHref(initialActions.duel), ROUTES[0]);
  expectWeiProductionQuery(queryFromHref(initialActions.production), ROUTES[0]);

  await page.locator('.formation-action-primary').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectWeiDuelQuery(hashParams(page), ROUTES[0]);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1946');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '542');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(FIRST_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await page.locator('.formation-action-secondary').click();
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectWeiProductionQuery(hashParams(page), ROUTES[0]);
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1946');
  await expect(page.locator('#production-building-0')).toHaveValue('101');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '542');
  await expect(page.locator('#production-building-1')).toHaveValue('49');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
});

test('魏其他三路卡片结构、短板与双工具投影回归', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const route of [ROUTES[1], ROUTES[2], ROUTES[3]]) {
    await openHash(`/formations?civ=Wei&route=${route.id}`, { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expectRouteCard(page, route);
    const actions = await readActionHrefs(page);
    expectWeiDuelQuery(queryFromHref(actions.duel), route);
    expectWeiProductionQuery(queryFromHref(actions.production), route);
  }
});

test('魏首卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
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
