import { ensureBatchUnlocked, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const CONQUISTADOR_ID = 'conquistador-hussar';
const PALADIN_ID = 'paladin-skirmisher';
const HANDCANNON_ID = 'handcannon-halberdier';
const HMC_ID = 'spanish-hmc-hussar';
const HIGH_ID = 'spanish-paladin-handcannon';
const LOW_ID = 'spanish-halberdier-skirmisher-zero-gold';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  {
    id: CONQUISTADOR_ID,
    title: '精锐西班牙征服者＋翼骑兵',
    weakness: '城堡能持续补兵、战场能拉扯时再延续征服者。翼骑也耗食物，食金或城堡产能吃紧时容易断兵。',
    rows: [
      { uid: '773', qty: '15' },
      { uid: '441', qty: '15' },
    ],
    productionRows: [
      { unit: 773, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ],
    productionRowsText: '773:82:1,441:101:1',
    productionTechs: '',
    productionTechIds: [],
  },
  {
    id: PALADIN_ID,
    title: '游侠＋精锐掷矛手',
    weakness: '已有骑士线且敌弓多，可用游侠配掷矛。两线争食，游侠补员费金，别正面久战密集长戟或骆驼。',
    rows: [
      { uid: '569', qty: '15' },
      { uid: '6', qty: '15' },
    ],
    productionRows: [
      { unit: 569, building: 101, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
    productionRowsText: '569:101:1,6:87:1',
    productionTechs: '',
    productionTechIds: [],
  },
  {
    id: HANDCANNON_ID,
    title: '火枪手＋长戟兵',
    weakness: '遇纯重骑压线，升长戟护住火枪，火枪需先研化学。推进慢，提防弓手、骑射和范围攻城器。',
    rows: [
      { uid: '5', qty: '15' },
      { uid: '359', qty: '15' },
    ],
    productionRows: [
      { unit: 5, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ],
    productionRowsText: '5:87:1,359:12:1',
    productionTechs: '47',
    productionTechIds: [47],
  },
  {
    id: HMC_ID,
    title: '重装骑马弩兵＋翼骑兵',
    weakness: '已有骑马弩研究再考虑延续，从零同时升两线花费高、成型慢。怕高远甲重骑贴身和骑射混编压制。',
    rows: [
      { uid: '2701', qty: '15' },
      { uid: '441', qty: '15' },
    ],
    productionRows: [
      { unit: 2701, building: 87, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ],
    productionRowsText: '2701:87:1,441:101:1',
    productionTechs: '',
    productionTechIds: [],
  },
  {
    id: HIGH_ID,
    title: '游侠＋火枪手',
    weakness: '双金高耗且忌硬冲密集长戟；火枪须先研化学，拆防另补手推炮',
    rows: [
      { uid: '569', qty: '15' },
      { uid: '5', qty: '15' },
    ],
    productionRows: [
      { unit: 569, building: 101, count: '1' },
      { unit: 5, building: 87, count: '1' },
    ],
    productionRowsText: '569:101:1,5:87:1',
    productionTechs: '47',
    productionTechIds: [47],
  },
  {
    id: LOW_ID,
    title: '长戟兵＋精锐掷矛手',
    weakness: '纯步兵缺机动切攻城器；免金仅指训练 0 金，升级费另计',
    rows: [
      { uid: '359', qty: '15' },
      { uid: '6', qty: '15' },
    ],
    productionRows: [
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
    productionRowsText: '359:12:1,6:87:1',
    productionTechs: '',
    productionTechIds: [],
  },
] as const;

type SpanishRoute = (typeof ROUTES)[number];

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Spanish&route=${routeId}(?:&unlock=\\d+)?$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Spanish&age=4&route=${routeId}(?:&unlock=\\d+)?$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectSpanishDuelQuery(params: URLSearchParams, route: SpanishRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Spanish');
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

function expectSpanishProductionQuery(params: URLSearchParams, route: SpanishRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Spanish',
    '4',
    '3',
    '1',
    route.productionTechs,
    route.productionRowsText,
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Spanish', age: 4, walk: 3, farm: 1, techs: [...route.productionTechIds] });
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Spanish formation production href');
  return { duel, production };
}

async function expectRouteCard(page: Page, route: SpanishRoute): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(6);
  for (const [index, item] of ROUTES.entries()) await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(item.title);
  await expect(tabs.nth(ROUTES.findIndex((item) => item.id === route.id))).toHaveAttribute('aria-selected', 'true');
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('[data-testid="fm-unlock-gate-card"]')).toHaveCount(route.productionTechIds.length > 0 ? 1 : 0);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText(
    route.productionTechIds.length > 0 ? '需要先确认训练解锁条件（化学）后再带入单位 PK。' : '尚未确认对手主力',
  );
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(route.rows.map((row) => `formation-${route.id}-roster-unit-${row.uid}`));
}

async function expectDefaultDuelControls(page: Page, route: SpanishRoute): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Spanish');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  for (const [index, row] of route.rows.entries()) {
    await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', row.uid);
    await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(row.qty);
  }
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
}

async function expectDefaultProductionControls(page: Page, route: SpanishRoute): Promise<void> {
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Spanish');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  for (const [index, row] of route.productionRows.entries()) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(row.unit));
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(row.building));
    await expect(page.locator(`#production-count-${index}`)).toHaveValue(row.count);
  }
}

async function expectHussarRoundTrip(page: Page, route: SpanishRoute, useTabUrl = false): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-roster-unit-441`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', '#/unit/441?civ=Spanish');
  await expect(entity).toContainText('翼骑兵');
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe('#/unit/441?civ=Spanish');
  await page.goBack();
  await expect(page).toHaveURL(useTabUrl ? tabRoutePattern(route.id) : routePattern(route.id), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
}

test('西班牙六锚点单向落地、中性入口与六签切换', async ({ page, openHash }) => {
  test.setTimeout(210_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Spanish#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Spanish#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Spanish$/);
  await expect(page.locator('#formation-spanish-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Spanish&age=4(?:&unlock=\d+)?$/);
  await expect(page.locator(`#formation-${CONQUISTADOR_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectRouteCard(page, ROUTES[0]);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  for (const index of [1, 2, 3, 4, 5, 0]) {
    await tabs.nth(index).click();
    await expect(page).toHaveURL(tabRoutePattern(ROUTES[index]!.id));
    await expectRouteCard(page, ROUTES[index]!);
  }
});

test('西班牙共现翼骑兵在征服者卡与骑马弩卡独立回焦且动作链接不变', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(`/formations?civ=Spanish&route=${CONQUISTADOR_ID}`, {
    ready: `#formation-${CONQUISTADOR_ID}`,
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  const firstActions = await readActionHrefs(page);
  await expectHussarRoundTrip(page, ROUTES[0]);
  expect(await readActionHrefs(page)).toEqual(firstActions);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(3).click();
  await expect(page).toHaveURL(tabRoutePattern(HMC_ID));
  await expectRouteCard(page, ROUTES[3]);
  const hmcActions = await readActionHrefs(page);
  await expectHussarRoundTrip(page, ROUTES[3], true);
  expect(await readActionHrefs(page)).toEqual(hmcActions);
});

test('西班牙六卡双工具默认带入逐项精确且仅火枪卡生产带化学', async ({ page, openHash }) => {
  test.setTimeout(420_000);
  for (const route of ROUTES) {
    await openHash(`/formations?civ=Spanish&route=${route.id}`, { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    expect((await readActionHrefs(page)).duel).toBeNull();
    await expect(page.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');

    await openHash(`/formations?civ=Spanish&route=${route.id}&kind=rush&eg=1`, {
      ready: `#formation-${route.id}`,
      viewport: { width: 1280, height: 900 },
      theme: 'light',
    });
    await ensureBatchUnlocked(page);
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
    const actions = await readActionHrefs(page);
    expect(actions.duel).toBeTruthy();
    expectSpanishDuelQuery(queryFromHref(actions.duel!), route);
    expectSpanishProductionQuery(queryFromHref(actions.production), route);

    await page.locator('#fm-duel').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectSpanishDuelQuery(hashParams(page), route);
    await expectDefaultDuelControls(page, route);
    await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });

    await openProductionViaConfirm(page);
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectSpanishProductionQuery(hashParams(page), route);
    await expectDefaultProductionControls(page, route);
    await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
  }
});

test('西班牙六卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const route of ROUTES) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      for (const theme of ['light', 'dark'] as const) {
        const label = `${viewport.width}px ${theme} ${route.id}`;
        await openHash(`/formations?civ=Spanish&route=${route.id}`, { ready: `#formation-${route.id}`, viewport, theme, waitFonts: true });
        await expectRouteCard(page, route);
        await expectNoHorizontalOverflow(page, `${label} 阵容页零横溢`);
        await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
      }
    }
  }
});
