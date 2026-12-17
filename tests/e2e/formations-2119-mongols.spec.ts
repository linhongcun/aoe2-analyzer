import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const MANGUDAI_ID = 'mongols-mangudai-steppe-siege';
const ZERO_CASTLE_ID = 'mongols-hca-zero-castle';
const LOW_ID = 'mongols-pikeman-hussar-zero-gold';
const MANGUDAI_ROUTE = `/formations?civ=Mongols&route=${MANGUDAI_ID}`;
const MANGUDAI_TAB_URL = new RegExp(`#\\/formations\\?civ=Mongols&age=4&route=${MANGUDAI_ID}$`);
const ZERO_CASTLE_TAB_URL = new RegExp(`#\\/formations\\?civ=Mongols&age=4&route=${ZERO_CASTLE_ID}$`);
const MANGUDAI_TITLE = '精锐蒙古突骑＋翼骑兵／精锐草原枪兵＋操练攻城器';
const ZERO_CASTLE_TITLE = '重装骑射手＋精锐草原枪兵／翼骑兵';
const LOW_TITLE = '长枪兵＋高血翼骑兵／精锐掷矛手';
const MANGUDAI_WEAKNESS = '突骑耗金、占城堡队列，缺射手锁甲。能拉扯就保突骑，拆防再补重冲或重投。操练须在城堡研究，默认测算不带攻城器';
const ZERO_CASTLE_WEAKNESS = '枪弓堵路难展开时，有重装骑射和余金可用草原枪护卫。没建城堡不能研究征招和操练，拆防可补移速较慢的普通重冲';
const LOW_WEAKNESS = '缺长戟与骑兵钢甲，首选纯近战怕强弓；免金仅指训练 0 金，升级费另计';
const SIEGE_UNIT_IDS = ['35', '36', '279', '542', '548', '588', '331', '1709'];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  {
    id: MANGUDAI_ID,
    title: MANGUDAI_TITLE,
    weakness: MANGUDAI_WEAKNESS,
    units: [
      { id: 561, zh: '精锐蒙古突骑' },
      { id: 441, zh: '翼骑兵' },
      { id: 1372, zh: '精锐草原枪兵' },
    ],
    duelRows: [
      { uid: '561', qty: '15' },
      { uid: '441', qty: '15' },
    ],
    productionRows: [
      { unit: 561, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ],
    productionRowsRaw: '561:82:1,441:101:1',
  },
  {
    id: ZERO_CASTLE_ID,
    title: ZERO_CASTLE_TITLE,
    weakness: ZERO_CASTLE_WEAKNESS,
    units: [
      { id: 474, zh: '重装骑射手' },
      { id: 1372, zh: '精锐草原枪兵' },
      { id: 441, zh: '翼骑兵' },
    ],
    duelRows: [
      { uid: '474', qty: '15' },
      { uid: '1372', qty: '15' },
    ],
    productionRows: [
      { unit: 474, building: 87, count: '1' },
      { unit: 1372, building: 101, count: '1' },
    ],
    productionRowsRaw: '474:87:1,1372:101:1',
  },
  {
    id: LOW_ID,
    title: LOW_TITLE,
    weakness: LOW_WEAKNESS,
    units: [
      { id: 358, zh: '长枪兵' },
      { id: 441, zh: '翼骑兵' },
      { id: 6, zh: '精锐掷矛手' },
    ],
    duelRows: [
      { uid: '358', qty: '15' },
      { uid: '441', qty: '15' },
    ],
    productionRows: [
      { unit: 358, building: 12, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ],
    productionRowsRaw: '358:12:1,441:101:1',
  },
] as const;

type MongolsRoute = (typeof ROUTES)[number];

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Mongols&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectMongolsDuelQuery(params: URLSearchParams, route: MongolsRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Mongols');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([...route.duelRows]);
  expect(decoded.input.a.rows.map((row) => row.uid).filter((id) => SIEGE_UNIT_IDS.includes(id))).toEqual([]);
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

function expectMongolsProductionQuery(params: URLSearchParams, route: MongolsRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Mongols',
    '4',
    '3',
    '1',
    '',
    route.productionRowsRaw,
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Mongols', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
  expect(decoded.config.rows.map((row) => String(row.unit)).filter((id) => SIEGE_UNIT_IDS.includes(id))).toEqual([]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Mongols formation production href');
  return { duel, production };
}

async function expectRouteCard(page: Page, route: MongolsRoute): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(MANGUDAI_TITLE);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(ZERO_CASTLE_TITLE);
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText(LOW_TITLE);
  await expect(page.locator(`#formation-tab-${route.id}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${route.id}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${route.id}`);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(route.units.slice(0, 2).map(({ id }) => `formation-${route.id}-roster-unit-${id}`));
  await expect(panel.locator(`#formation-${route.id}-roster-unit-${route.units[2].id}`)).toHaveCount(0);
  for (const unit of route.units.slice(0, 2)) {
    await expect(page.locator(`#formation-${route.id}-roster-unit-${unit.id}`)).toHaveAttribute('href', `#/unit/${unit.id}?civ=Mongols`);
    await expect(page.locator(`#formation-${route.id}-roster-unit-${unit.id}`)).toContainText(unit.zh);
  }
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
}

async function expectEntityRoundTrip(page: Page, route: MongolsRoute, unit: { id: number; zh: string }, returnPattern?: RegExp): Promise<void> {
  const actionsBefore = await readActionHrefs(page);
  const entity = page.locator(`#formation-${route.id}-roster-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(unit.zh);
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Mongols`);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern ?? routePattern(route.id), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(actionsBefore);
}

async function expectDefaultDuelControls(page: Page, route: MongolsRoute): Promise<void> {
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  for (const [index, row] of route.duelRows.entries()) {
    await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', row.uid);
    await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(row.qty);
  }
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
  const maRows = (JSON.parse(hashParams(page).get('ma')!) as { rows: { uid: string; qty: string }[] }).rows;
  expect(maRows.map((row) => row.uid).filter((id) => SIEGE_UNIT_IDS.includes(id))).toEqual([]);
}

async function expectDefaultProductionControls(page: Page, route: MongolsRoute): Promise<void> {
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  for (const [index, row] of route.productionRows.entries()) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(row.unit));
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(row.building));
    await expect(page.locator(`#production-count-${index}`)).toHaveValue(row.count);
  }
  const rowUnits = (hashParams(page).get('rows') ?? '').split(',').map((row) => row.split(':')[0]);
  expect(rowUnits.filter((id) => SIEGE_UNIT_IDS.includes(id))).toEqual([]);
}

test('蒙古三条锚点单向 replace、中性入口、三签切换与逐字短板', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const viewport = { width: 1280, height: 900 };
  for (const route of ROUTES) {
    await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
    await page.goto(`./#/civ/Mongols#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Mongols#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Mongols$/);
  await expect(page.locator('#formation-mongols-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Mongols&age=4$/);
  await expect(page.locator(`#formation-${MANGUDAI_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectRouteCard(page, ROUTES[0]);
  expect([MANGUDAI_WEAKNESS, ZERO_CASTLE_WEAKNESS].map((text) => text.length)).toEqual([53, 52]);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(ZERO_CASTLE_TAB_URL);
  await expectRouteCard(page, ROUTES[1]);
  await tabs.nth(2).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Mongols&age=4&route=${LOW_ID}$`));
  await expectRouteCard(page, ROUTES[2]);
  await tabs.nth(0).click();
  await expect(page).toHaveURL(MANGUDAI_TAB_URL);
  await expectRouteCard(page, ROUTES[0]);
});

test('蒙古共现前排与远程分支在三卡分别往返独立精确回焦', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  const viewport = { width: 1280, height: 900 };
  for (const route of ROUTES) {
    await openHash(`/formations?civ=Mongols&route=${route.id}`, { ready: `#formation-${route.id}`, viewport, theme: 'light' });
    await expectRouteCard(page, route);
    const activeUnit = route.id === ZERO_CASTLE_ID ? { id: 1372, zh: '精锐草原枪兵' } : { id: 441, zh: '翼骑兵' };
    const alternateUnit = route.id === MANGUDAI_ID ? { id: 1372, zh: '精锐草原枪兵' } : route.id === ZERO_CASTLE_ID ? { id: 441, zh: '翼骑兵' } : { id: 6, zh: '精锐掷矛手' };
    await expectEntityRoundTrip(page, route, activeUnit);
    await expect(page.locator(`#formation-${route.id}-roster-unit-${alternateUnit.id}`)).toHaveCount(0);
    await page.getByTestId('fm-choice-1').click();
    await expect(page).toHaveURL(new RegExp(`pick=${alternateUnit.id}`));
    await expectEntityRoundTrip(page, route, alternateUnit, new RegExp(`#\\/formations\\?civ=Mongols&age=4&route=${route.id}&pick=${alternateUnit.id}$`));
  }
});

test('蒙古三卡双工具默认带入方案一且均不预装攻城器', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const route of ROUTES) {
    await openHash(`/formations?civ=Mongols&route=${route.id}&kind=rush&eg=1`, {
      ready: '#fm-duel',
      viewport: { width: 1280, height: 900 },
      theme: 'light',
    });
    const actions = await readActionHrefs(page);
    expect(actions.duel).toBeTruthy();
    expectMongolsDuelQuery(queryFromHref(actions.duel!), route);
    expectMongolsProductionQuery(queryFromHref(actions.production), route);

    await page.locator('#fm-duel').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectMongolsDuelQuery(hashParams(page), route);
    await expectDefaultDuelControls(page, route);
    await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(actions);

    await openProductionViaConfirm(page);
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectMongolsProductionQuery(hashParams(page), route);
    await expectDefaultProductionControls(page, route);
    await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
  }
});

test('蒙古首卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}px ${theme}`;
      await openHash(MANGUDAI_ROUTE, { ready: `#formation-${MANGUDAI_ID}`, viewport, theme, waitFonts: true });
      await expectRouteCard(page, ROUTES[0]);
      await expectNoHorizontalOverflow(page, `${label} 阵容页零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
    }
  }
});
