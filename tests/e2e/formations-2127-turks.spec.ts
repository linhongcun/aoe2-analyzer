import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const HANDCANNON_ID = 'turks-hussar-handcannon';
const SIPAHI_ID = 'turks-sipahi-cav-archer-field';
const EXISTING_ID = 'turks-existing-line-choice';
const HIGH_ID = 'turks-heavy-camel-handcannon-bbc';
const HANDCANNON_ROUTE = `/formations?civ=Turks&route=${HANDCANNON_ID}`;
const EXISTING_ROUTE = `/formations?civ=Turks&route=${EXISTING_ID}`;
const HANDCANNON_WEAKNESS = '游侠配掷矛，金足可换重装骆驼护火枪，每名多60金。纯重骑须重估前排数量。遇长戟护弓，有退路可用已有西帕希骑射';
const SIPAHI_WEAKNESS = '骑射成型依赖前期靶场、马厩科技与城堡研究西帕希骑兵';
const EXISTING_WEAKNESS = '只适合延续已有火枪或骑射残编，从零双铺会因科技和黄金投入过高而拖延';
const HIGH_WEAKNESS = '双金高耗；近战接敌须手控手推炮点后排，防自动友伤';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  { id: HANDCANNON_ID, title: '翼骑兵＋火枪手＋手推炮', weakness: HANDCANNON_WEAKNESS },
  { id: SIPAHI_ID, title: '西帕希重装骑射手＋翼骑兵', weakness: SIPAHI_WEAKNESS },
  { id: EXISTING_ID, title: '已有基础的选择：重装骑射手或精锐苏丹亲兵', weakness: EXISTING_WEAKNESS },
  { id: HIGH_ID, title: '重装骆驼兵＋火枪手＋手推炮', weakness: HIGH_WEAKNESS },
] as const;

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Turks&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Turks&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectTurksMixedDuelQuery(params: URLSearchParams, routeId: typeof HANDCANNON_ID | typeof SIPAHI_ID | typeof EXISTING_ID): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Turks');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(
    routeId === HANDCANNON_ID
      ? [
          { uid: '441', qty: '14' },
          { uid: '5', qty: '14' },
          { uid: '36', qty: '2' },
        ]
      : routeId === SIPAHI_ID
        ? [
            { uid: '474', qty: '15' },
            { uid: '441', qty: '15' },
          ]
        : [{ uid: '474', qty: '30' }],
  );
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

function productionExpectation(routeId: string): {
  techs: string;
  techIds: number[];
  rowsText: string;
  rows: { unit: number; building: number; count: string }[];
} {
  if (routeId === HANDCANNON_ID) {
    return {
      techs: '',
      techIds: [],
      rowsText: '441:101:1,5:87:1,36:49:1',
      rows: [
        { unit: 441, building: 101, count: '1' },
        { unit: 5, building: 87, count: '1' },
        { unit: 36, building: 49, count: '1' },
      ],
    };
  }
  if (routeId === SIPAHI_ID) {
    return {
      techs: '',
      techIds: [],
      rowsText: '474:87:1,441:101:1',
      rows: [
        { unit: 474, building: 87, count: '1' },
        { unit: 441, building: 101, count: '1' },
      ],
    };
  }
  return { techs: '', techIds: [], rowsText: '474:87:1', rows: [{ unit: 474, building: 87, count: '1' }] };
}

function expectTurksProductionQuery(params: URLSearchParams, routeId: string): void {
  const expected = productionExpectation(routeId);
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Turks',
    '4',
    '3',
    '1',
    expected.techs,
    expected.rowsText,
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Turks', age: 4, walk: 3, farm: 1, techs: expected.techIds });
  expect(decoded.config.rows).toEqual(expected.rows);
}

async function readProductionHref(page: Page): Promise<string> {
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Turks formation production href');
  return production;
}

async function readDuelHref(page: Page): Promise<string> {
  const duel = await page.locator('#fm-duel').getAttribute('href');
  if (!duel) throw new Error('missing Turks formation duel href');
  return duel;
}

async function expectRouteCard(page: Page, route: (typeof ROUTES)[number]): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, item] of ROUTES.entries()) await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(item.title);
  await expect(tabs.nth(ROUTES.findIndex((item) => item.id === route.id))).toHaveAttribute('aria-selected', 'true');
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  if (route.id === EXISTING_ID) {
    await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
    await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(2);
  } else {
    await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  }
}

async function expectEntityRoundTrip(page: Page, routeId: string, unit: { id: number; zh: string }, useTabUrl = false, returnPattern?: RegExp): Promise<void> {
  const entity = page.locator(`#formation-${routeId}-roster-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Turks`);
  await expect(entity).toContainText(unit.zh);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Turks`);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern ?? (useTabUrl ? tabRoutePattern(routeId) : routePattern(routeId)), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
}

test('土耳其四锚点单向落地、中性入口、高金友伤边界与 natural-gap 档位', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Turks#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Turks#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Turks$/);
  await expect(page.locator('#formation-turks-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Turks&age=4$/);
  await expect(page.locator(`#formation-${HANDCANNON_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectRouteCard(page, ROUTES[0]);
  await expect(page.getByTestId('fm-tier-card-high')).toContainText('重装骆驼兵＋火枪手＋手推炮');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('天然缺档');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('缺长枪兵、长戟兵和精锐掷矛手');

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  for (const index of [1, 2, 3, 0]) {
    await tabs.nth(index).click();
    await expect(page).toHaveURL(tabRoutePattern(ROUTES[index]!.id));
    await expectRouteCard(page, ROUTES[index]!);
  }
});

test('土耳其代表单位详情往返精准回焦且动作链接不污染', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(HANDCANNON_ROUTE, { ready: `#formation-${HANDCANNON_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const firstProd = await readProductionHref(page);
  await expectEntityRoundTrip(page, HANDCANNON_ID, { id: 441, zh: '翼骑兵' });
  expect(await readProductionHref(page)).toEqual(firstProd);
  await expectEntityRoundTrip(page, HANDCANNON_ID, { id: 36, zh: '手推炮' });
  expect(await readProductionHref(page)).toEqual(firstProd);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(2).click();
  await expect(page).toHaveURL(tabRoutePattern(EXISTING_ID));
  await expectRouteCard(page, ROUTES[2]);
  const thirdProd = await readProductionHref(page);
  await expectEntityRoundTrip(page, EXISTING_ID, { id: 474, zh: '重装骑射手' }, true);
  expect(await readProductionHref(page)).toEqual(thirdProd);
  await expect(page.locator(`#formation-${EXISTING_ID}-roster-unit-557`)).toHaveCount(0);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=557/);
  await expectEntityRoundTrip(
    page,
    EXISTING_ID,
    { id: 557, zh: '精锐苏丹亲兵' },
    true,
    new RegExp(`#\\/formations\\?civ=Turks&age=4&route=${EXISTING_ID}&pick=557$`),
  );
  await page.getByTestId('fm-choice-0').click();
  await expect(page).not.toHaveURL(/pick=/);
  expect(await readProductionHref(page)).toEqual(thirdProd);
});

test('土耳其首卡混编 PK 三行与化学生产实点带入精确', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(HANDCANNON_ROUTE, { ready: `#formation-${HANDCANNON_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
  expectTurksProductionQuery(queryFromHref(await readProductionHref(page)), HANDCANNON_ID);

  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectTurksProductionQuery(hashParams(page), HANDCANNON_ID);
  await expect(page.getByTestId('production-row')).toHaveCount(3);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '441');
  await expect(page.locator('#production-building-0')).toHaveValue('101');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '5');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await expect(page.locator('#production-unit-2')).toHaveAttribute('data-value', '36');
  await expect(page.locator('#production-building-2')).toHaveValue('49');
  expect(hashParams(page).get('techs')).toBe('');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);

  await openHash(`${HANDCANNON_ROUTE}&kind=rush&eg=1`, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  expectTurksMixedDuelQuery(queryFromHref(await readDuelHref(page)), HANDCANNON_ID);
  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectTurksMixedDuelQuery(hashParams(page), HANDCANNON_ID);
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(3);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '441');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '5');
  await expect(page.locator('#mix-a-unit-2')).toHaveAttribute('data-value', '36');
  for (const [index, qty] of ['14', '14', '2'].entries()) await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(qty);
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
});

test('土耳其次卡混编与第三卡均不含苏丹亲兵替代（显式示例空科技PK）', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(`/formations?civ=Turks&route=${SIPAHI_ID}&kind=rush&eg=1`, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  expectTurksMixedDuelQuery(queryFromHref(await readDuelHref(page)), SIPAHI_ID);
  expectTurksProductionQuery(queryFromHref(await readProductionHref(page)), SIPAHI_ID);

  await openHash(`${EXISTING_ROUTE}&kind=rush&eg=1`, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const existingDuel = await readDuelHref(page);
  const existingProd = await readProductionHref(page);
  expectTurksMixedDuelQuery(queryFromHref(existingDuel), EXISTING_ID);
  expectTurksProductionQuery(queryFromHref(existingProd), EXISTING_ID);
  expect(existingProd).not.toContain('557');

  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectTurksMixedDuelQuery(hashParams(page), EXISTING_ID);
  expect(page.url()).not.toContain('557');
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });

  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectTurksProductionQuery(hashParams(page), EXISTING_ID);
  await expect(page.getByTestId('production-row')).toHaveCount(1);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '474');
  await expect(page.locator('#production-building-0')).toHaveValue('87');
  expect(hashParams(page).get('rows')).not.toContain('557');
});

test('土耳其首卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}px ${theme}`;
      await openHash(HANDCANNON_ROUTE, { ready: `#formation-${HANDCANNON_ID}`, viewport, theme, waitFonts: true });
      await expectRouteCard(page, ROUTES[0]);
      await expectNoHorizontalOverflow(page, `${label} 阵容页零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
    }
  }
});
