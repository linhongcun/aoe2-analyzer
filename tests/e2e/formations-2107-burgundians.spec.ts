import { ensureBatchUnlocked, expectedBaselineQtys, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const PALADIN_ID = 'burgundians-paladin-handcannon-bbc';
const HALBERDIER_ID = 'burgundians-halberdier-handcannon-bbc';
const FLEMISH_ID = 'burgundians-flemish-militia-handcannon';
const FLEMISH_ROUTE = `/formations?civ=Burgundians&route=${FLEMISH_ID}`;
const FLEMISH_TAB_URL = new RegExp(`#\\/formations\\?civ=Burgundians&age=4&route=${FLEMISH_ID}(?:&unlock=\\d+)?$`);
const FLEMISH_TITLE = '对步骑混编或长戟护弓 · 弗拉芒民兵＋火枪手';
const FLEMISH_WEAKNESS = '遇斥候步兵混编或长戟护弓且金足时用民兵护火枪，每名35食25金兵营直训无需革命。别靠民兵硬接纯弓';
const HALBERDIER_WEAKNESS = '长戟怕远射，金紧或抗重骑仍可留。遇斥候步兵混编或长戟护弓且金足可试弗拉芒民兵。火枪手推炮耗金，炮量按需调';
const ROUTES = [
  {
    id: PALADIN_ID,
    title: '游侠＋火枪手＋手推炮',
    age: '帝王时代',
    units: ['569', '5', '36'],
    rows: '569:101:1,5:87:1,36:49:1',
    weakness: '勃艮第缺血统、扳指、帕提亚、射手锁甲、软甲、攻城技师与重冲/重投/劲弩，手推炮射程12偏短',
  },
  {
    id: HALBERDIER_ID,
    title: '长戟兵＋火枪手＋手推炮',
    age: '帝王时代',
    units: ['359', '5', '36'],
    rows: '359:12:1,5:87:1,36:49:1',
    weakness: HALBERDIER_WEAKNESS,
  },
  {
    id: FLEMISH_ID,
    title: FLEMISH_TITLE,
    age: '帝王时代',
    units: ['1699', '5'],
    rows: '1699:12:1,5:87:1',
    weakness: FLEMISH_WEAKNESS,
  },
] as const;
type BurgundianRoute = (typeof ROUTES)[number];

function routeUrl(routeId: string): string {
  return `/formations?civ=Burgundians&route=${routeId}`;
}

function enemyRouteUrl(routeId: string): string {
  return `/formations?civ=Burgundians&route=${routeId}&kind=rush&eg=1`;
}

function enemyRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Burgundians&route=${routeId}&kind=rush&eg=1(?:&unlock=\\d+)?$`);
}

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Burgundians&route=${routeId}(?:&unlock=\\d+)?$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Burgundians&age=4&route=${routeId}(?:&unlock=\\d+)?$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectDuelQuery(params: URLSearchParams, route: BurgundianRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Burgundians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  const expectedQtys = expectedBaselineQtys(route.units);
  expect(decoded.input.a.rows).toEqual(route.units.map((uid, idx) => ({ uid, qty: expectedQtys[idx]! })));
  expect(decoded.input.a.techs).not.toContain('755');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [] });
  expect(decoded.input.b.rows).toEqual([{ uid: '569', qty: '10' }]);
  expect(decoded.input.b.buildings).toBeUndefined();
}

function expectProductionQuery(params: URLSearchParams, route: BurgundianRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Burgundians',
    '4',
    '3',
    '1',
    '47',
    route.rows,
  ]);
  expect(params.get('techs')).not.toContain('755');
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Burgundians formation production href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, route] of ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
  }
  await expect(tabs.nth(3).locator('.formation-tab-title')).toHaveText('长戟兵＋精锐掷矛手／翼骑兵');
}

async function expectRouteCard(page: Page, route: BurgundianRoute): Promise<void> {
  await expectTabOrder(page);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(page.locator(`#formation-tab-${route.id}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${route.id}`);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(route.units.map((id) => `formation-${route.id}-roster-unit-${id}`));
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  const unlockGateCount = await panel.locator('[data-testid="fm-unlock-gate-card"]').count();
  expect(unlockGateCount).toBeLessThanOrEqual(1);
  if (unlockGateCount > 0) await expect(panel.locator('#fm-production-confirm')).toBeDisabled();
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('需要先确认训练解锁条件（化学）后再带入单位 PK。');
}

async function expectHandcannonRoundTrip(page: Page, route: BurgundianRoute): Promise<void> {
  const initialActions = await readActionHrefs(page);
  const entity = page.locator(`#formation-${route.id}-roster-unit-5`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', '#/unit/5?civ=Burgundians');
  await expect(entity).toContainText('火枪手');
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText('火枪手');
  expect(new URL(page.url()).hash).toBe('#/unit/5?civ=Burgundians');
  await page.goBack();
  await expect(page).toHaveURL(tabRoutePattern(route.id), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

async function expectMixedRows(page: Page, route: BurgundianRoute): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Burgundians');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(route.units.length);
  const expectedQtys = expectedBaselineQtys(route.units);
  for (const [index, uid] of route.units.entries()) {
    await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', uid);
    await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(expectedQtys[index]!);
  }
  await expect(page.locator('#mix-a-bldg-add')).toContainText('+ 防御建筑（0/3）');
  await expect(page.locator('#mix-b-bldg-add')).toContainText('+ 防御建筑（0/3）');
}

async function expectProductionRows(page: Page, route: BurgundianRoute): Promise<void> {
  await expect(page.getByTestId('production-row')).toHaveCount(route.units.length);
  const buildings = route.rows.split(',').map((row) => row.split(':')[1]!);
  for (const [index, uid] of route.units.entries()) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', uid);
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(buildings[index]);
    await expect(page.locator(`#production-count-${index}`)).toHaveValue('1');
  }
}

test('勃艮第三锚点单向落地、中性入口、三签顺序与第三卡精确结构', async ({ page, openHash }) => {
  test.setTimeout(210_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Burgundians#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Burgundians#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Burgundians$/);
  await expect(page.locator('#formation-burgundians-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Burgundians&age=4(?:&unlock=\d+)?$/);
  await expect(page.locator(`#formation-${PALADIN_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectTabOrder(page);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(2).click();
  await expect(page).toHaveURL(FLEMISH_TAB_URL);
  await expectRouteCard(page, ROUTES[2]);
  expect([HALBERDIER_WEAKNESS, FLEMISH_TITLE, FLEMISH_WEAKNESS].map((text) => text.length)).toEqual([52, 22, 48]);
});

test('勃艮第共现火枪手在三张卡资料往返均独立精准回焦且不污染动作链接', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(FLEMISH_ROUTE, { ready: `#formation-${FLEMISH_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  for (const [index, route] of ROUTES.entries()) {
    await tabs.nth(index).click();
    await expect(page).toHaveURL(tabRoutePattern(route.id));
    await expectRouteCard(page, route);
    await expectHandcannonRoundTrip(page, route);
  }
});

test('勃艮第三卡混编 PK 实点带入帝王 精确行且双方均无防御建筑配置', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const route of ROUTES) {
    await openHash(enemyRouteUrl(route.id), { ready: '[data-testid="fm-unlock-gate-card"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await ensureBatchUnlocked(page);
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
    const initialActions = await readActionHrefs(page);
    expect(initialActions.duel).toBeTruthy();
    expectDuelQuery(queryFromHref(initialActions.duel!), route);
    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectDuelQuery(hashParams(page), route);
    await expectMixedRows(page, route);
    await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
    await page.goBack();
    await expect(page).toHaveURL(enemyRoutePattern(route.id), { timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }
});

test('勃艮第三卡持续生产实点带入均含化学且绝不含弗拉芒革命', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const route of ROUTES) {
    await openHash(routeUrl(route.id), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    expectProductionQuery(queryFromHref(initialActions.production), route);
    await openProductionViaConfirm(page);
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectProductionQuery(hashParams(page), route);
    await expectProductionRows(page, route);
    expect(hashParams(page).get('techs')).toBe('47');
    expect(hashParams(page).get('techs')).not.toContain('755');
    await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(routePattern(route.id), { timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }
});

test('勃艮第三卡双宽双主题零横溢、数字零折行与文本无裁切', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of [1280, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(FLEMISH_ROUTE, { ready: `#formation-${FLEMISH_ID}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
      await expectRouteCard(page, ROUTES[2]);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      const weak = page.getByTestId('formation-route-panel').locator('.fm-weakness-text');
      const metrics = await weak.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }));
      expect(metrics.sw, `${label} 短板无横向裁切`).toBeLessThanOrEqual(metrics.cw + 1);
      expect(metrics.sh, `${label} 短板无纵向裁切`).toBeLessThanOrEqual(metrics.ch + 1);
    }
  }
});
