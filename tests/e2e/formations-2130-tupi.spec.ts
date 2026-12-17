import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const BLACKWOOD_ID = 'tupi-blackwood-halberdier';
const CHAMPI_ID = 'tupi-champi-slinger';
const BLACKWOOD_ROUTE = `/formations?civ=Tupi&route=${BLACKWOOD_ID}`;
const BLACKWOOD_ENEMY_ROUTE = `/formations?civ=Tupi&route=${BLACKWOOD_ID}&kind=rush&eg=1`;
const BLACKWOOD_WEAKNESS = '黑檀木每批40木45金出2名占1人口。玩家曾用纯弓压制，能拉扯就留弓，敌骑贴身补长戟。攻城器暴露且侧路通再用蔷琵';
const CHAMPI_WEAKNESS = '蔷琵必须先安全接敌才能发挥对攻城器的作用';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  {
    id: BLACKWOOD_ID,
    title: '精锐黑檀木步弓手＋长戟兵',
    weakness: BLACKWOOD_WEAKNESS,
    rows: [
      { uid: '2581', qty: '15' },
      { uid: '359', qty: '15' },
    ],
    productionRows: [
      { unit: 2581, building: 82, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ],
    productionRowsText: '2581:82:1,359:12:1',
    supportTechs: [{ id: 1393, zh: '箭毒' }],
  },
  {
    id: CHAMPI_ID,
    title: '精锐蔷琵战士＋投石手',
    weakness: CHAMPI_WEAKNESS,
    rows: [
      { uid: '2554', qty: '15' },
      { uid: '185', qty: '15' },
    ],
    productionRows: [
      { unit: 2554, building: 12, count: '1' },
      { unit: 185, building: 87, count: '1' },
    ],
    productionRowsText: '2554:12:1,185:87:1',
    supportTechs: [{ id: 1392, zh: '卡西克' }],
  },
] as const;

type TupiRoute = (typeof ROUTES)[number];

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Tupi&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Tupi&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectTupiDuelQuery(params: URLSearchParams, route: TupiRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Tupi');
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

function expectTupiProductionQuery(params: URLSearchParams, route: TupiRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Tupi',
    '4',
    '3',
    '1',
    '',
    route.productionRowsText,
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Tupi', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Tupi formation production href');
  return { duel, production };
}

async function expectRouteCard(page: Page, route: TupiRoute): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(ROUTES[0].title);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(ROUTES[1].title);
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText('长戟兵＋中投＋精锐黑檀木步弓手／劲弩手／蔷琵黑檀木');
  await expect(tabs.nth(3).locator('.formation-tab-title')).toHaveText('长戟兵＋投石手／精锐掷矛手');
  await expect(tabs.nth(route.id === BLACKWOOD_ID ? 0 : 1)).toHaveAttribute('aria-selected', 'true');
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  for (const tech of route.supportTechs) {
    await expect(panel.locator(`#formation-${route.id}-support-tech-${tech.id}`)).toHaveAttribute('href', `#/tech/${tech.id}?civ=Tupi`);
    await expect(panel.locator(`#formation-${route.id}-support-tech-${tech.id}`)).toContainText(tech.zh);
  }
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(route.rows.map((row) => `formation-${route.id}-roster-unit-${row.uid}`));
}

async function expectEntityRoundTrip(page: Page, route: TupiRoute, unit: { id: number; zh: string }): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-roster-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Tupi`);
  await expect(entity).toContainText(unit.zh);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Tupi`);
  await page.goBack();
  await expect(page).toHaveURL(routePattern(route.id), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
}

test('图皮双锚点单向落地、中性入口与双签切换', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Tupi#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Tupi#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Tupi$/);
  await expect(page.locator('#formation-tupi-feudal-archers')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Tupi&age=4$/);
  await expect(page.locator(`#formation-${BLACKWOOD_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectRouteCard(page, ROUTES[0]);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabRoutePattern(CHAMPI_ID));
  await expectRouteCard(page, ROUTES[1]);
  await tabs.nth(0).click();
  await expect(page).toHaveURL(tabRoutePattern(BLACKWOOD_ID));
  await expectRouteCard(page, ROUTES[0]);
});

test('图皮首卡单位详情往返精准回焦且动作链接不污染', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(BLACKWOOD_ROUTE, { ready: `#formation-${BLACKWOOD_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectRouteCard(page, ROUTES[0]);
  const initialActions = await readActionHrefs(page);
  await expectEntityRoundTrip(page, ROUTES[0], { id: 2581, zh: '精锐黑檀木步弓手' });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await expectEntityRoundTrip(page, ROUTES[0], { id: 359, zh: '长戟兵' });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('图皮首卡混编 PK 与成对生产实点带入精确且批次显示正常', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(BLACKWOOD_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const actions = await readActionHrefs(page);
  expect(actions.duel).toBeTruthy();
  expectTupiDuelQuery(queryFromHref(actions.duel!), ROUTES[0]);
  expectTupiProductionQuery(queryFromHref(actions.production), ROUTES[0]);

  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectTupiDuelQuery(hashParams(page), ROUTES[0]);
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '2581');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });

  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectTupiProductionQuery(hashParams(page), ROUTES[0]);
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '2581');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  const blackwoodRow = page.getByTestId('production-row').nth(0);
  await expect(blackwoodRow).toContainText('每对造价');
  await expect(blackwoodRow).toContainText('每次训练 2 只');
  await expect(blackwoodRow).toContainText('对 / 分钟');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
});

test('图皮次卡蔷琵投石默认混编与生产行序回归', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash(`/formations?civ=Tupi&route=${CHAMPI_ID}&kind=rush&eg=1`, {
    ready: '#fm-duel',
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  const actions = await readActionHrefs(page);
  expect(actions.duel).toBeTruthy();
  expectTupiDuelQuery(queryFromHref(actions.duel!), ROUTES[1]);
  expectTupiProductionQuery(queryFromHref(actions.production), ROUTES[1]);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectTupiDuelQuery(hashParams(page), ROUTES[1]);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '2554');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '185');
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectTupiProductionQuery(hashParams(page), ROUTES[1]);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '2554');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '185');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
});

test('图皮首卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}px ${theme}`;
      await openHash(BLACKWOOD_ROUTE, { ready: `#formation-${BLACKWOOD_ID}`, viewport, theme, waitFonts: true });
      await expectRouteCard(page, ROUTES[0]);
      await expectNoHorizontalOverflow(page, `${label} 阵容页零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
    }
  }
});
