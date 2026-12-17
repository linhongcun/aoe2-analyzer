import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const SERJEANT_ID = 'sicilians-serjeant-light-cavalry';
const DONJON_ID = 'sicilians-donjon-arbalester-light-cavalry';
const CAVALIER_ID = 'sicilians-cavalier-arbalester';
const CAVALIER_ROUTE = `/formations?civ=Sicilians&route=${CAVALIER_ID}`;
const CAVALIER_ENEMY_ROUTE = `${CAVALIER_ROUTE}&kind=rush&eg=1`;
const CAVALIER_ENEMY_URL = new RegExp(`#\\/formations\\?civ=Sicilians&route=${CAVALIER_ID}&kind=rush&eg=1$`);
const CAVALIER_TAB_URL = new RegExp(`#\\/formations\\?civ=Sicilians&age=4&route=${CAVALIER_ID}$`);
const CAVALIER_TITLE = '缺石野战 · 重装骑士＋劲弩手';
const CAVALIER_WEAKNESS = '已有骑士线、劲弩和充足黄金，且已在城堡研究锁子甲时再考虑。两兵都耗金，仍怕强弓，野战不计城楼火力';
const DONJON_WEAKNESS = '前推耗石，村民久驻误工。轻骑难切长戟护炮和墙后巨投，斥候线止于轻骑。默认野战不含城楼，缺石可看骑士线';
const ROUTES = [
  {
    id: SERJEANT_ID,
    title: '精锐萨金特卫兵＋前线城楼＋轻骑兵＋巨投',
    age: '帝王时代',
    units: ['1661', '546'],
    rows: '1661:1665:1,546:101:1,331:82:1',
    buildings: ['1665'],
  },
  {
    id: DONJON_ID,
    title: '前线城楼＋劲弩手＋轻型骑兵',
    age: '帝王时代',
    units: ['492', '546'],
    rows: '492:87:1,546:101:1',
    buildings: ['1665'],
  },
  {
    id: CAVALIER_ID,
    title: CAVALIER_TITLE,
    age: '帝王时代',
    units: ['283', '492'],
    rows: '283:101:1,492:87:1',
    buildings: [] as string[],
  },
] as const;
type SicilianRoute = (typeof ROUTES)[number];

function routeUrl(routeId: string): string {
  return `/formations?civ=Sicilians&route=${routeId}`;
}

function enemyRouteUrl(routeId: string): string {
  return `/formations?civ=Sicilians&route=${routeId}&kind=rush&eg=1`;
}

function enemyRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Sicilians&route=${routeId}&kind=rush&eg=1$`);
}

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Sicilians&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Sicilians&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectDuelQuery(params: URLSearchParams, route: SicilianRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Sicilians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  const expectedQty = route.id === SERJEANT_ID ? '14' : '15';
  expect(decoded.input.a.rows).toEqual(route.units.map((uid) => ({ uid, qty: expectedQty })));
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [] });
  expect(decoded.input.b.rows).toEqual([{ uid: '569', qty: '10' }]);
  expect(decoded.input.b.buildings).toBeUndefined();
}

function expectProductionQuery(params: URLSearchParams, route: SicilianRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Sicilians',
    '4',
    '3',
    '1',
    '',
    route.rows,
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Sicilians formation production href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, route] of ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
  }
  await expect(tabs.nth(3).locator('.formation-tab-title')).toHaveText('减伤长戟兵＋轻型骑兵／精锐掷矛手');
}

async function expectCavalierCard(page: Page): Promise<void> {
  await expectTabOrder(page);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(page.locator(`#formation-tab-${CAVALIER_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${CAVALIER_ID}`);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${CAVALIER_ID}`)).toHaveText(CAVALIER_TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${CAVALIER_ID}-roster-unit-283`, `formation-${CAVALIER_ID}-roster-unit-492`]);
  await expect(panel.locator(`#formation-${CAVALIER_ID}-roster-unit-283`)).toContainText('重装骑士');
  await expect(panel.locator(`#formation-${CAVALIER_ID}-roster-unit-492`)).toContainText('劲弩手');
  await expect(panel.locator(`#formation-${CAVALIER_ID}-support-tech-757`)).toContainText('锁子甲');
  await expect(panel.locator(`#formation-${CAVALIER_ID}-support-building-1665`)).toHaveCount(0);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(CAVALIER_WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
}

async function expectEntityRoundTrip(
  page: Page,
  routeId: string,
  kind: 'unit' | 'building' | 'tech',
  id: string,
  text: string,
  pageSelector: string,
  useTabUrl = false,
): Promise<void> {
  const initialActions = await readActionHrefs(page);
  const scopedKind = kind === 'unit' ? 'roster-unit' : `support-${kind}`;
  const entity = page.locator(`#formation-${routeId}-${scopedKind}-${id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/${kind}/${id}?civ=Sicilians`);
  await expect(entity).toContainText(text);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator(pageSelector)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(pageSelector)).toContainText(text);
  expect(new URL(page.url()).hash).toBe(`#/${kind}/${id}?civ=Sicilians`);
  await page.goBack();
  await expect(page).toHaveURL(useTabUrl ? tabRoutePattern(routeId) : routePattern(routeId), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

async function expectMixedRows(page: Page, route: SicilianRoute): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Sicilians');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(route.units.length);
  const expectedQty = route.id === SERJEANT_ID ? '14' : '15';
  for (const [index, uid] of route.units.entries()) {
    await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', uid);
    await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(expectedQty);
  }
  await expect(page.locator('#mix-a-bldg-add')).toContainText('+ 防御建筑（0/3）');
  await expect(page.locator('#mix-b-bldg-add')).toContainText('+ 防御建筑（0/3）');
  expect(JSON.parse(hashParams(page).get('ma')!).buildings).toBeUndefined();
  expect(JSON.parse(hashParams(page).get('mb')!).buildings).toBeUndefined();
}

async function expectProductionRows(page: Page, route: SicilianRoute): Promise<void> {
  const allRows = route.rows.split(',');
  await expect(page.getByTestId('production-row')).toHaveCount(allRows.length);
  for (const [index, encoded] of allRows.entries()) {
    const [unit, building, count] = encoded.split(':');
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', unit);
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(building);
    await expect(page.locator(`#production-count-${index}`)).toHaveValue(count);
  }
}

async function firstCavalierArmor(page: Page): Promise<string> {
  const details = page.locator('[data-testid="mix-a-row-0"] details.mix-row-stats');
  await expect(details).toHaveCount(1);
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
  const text = await details.locator('.mix-stats > div').evaluateAll((rows) => {
    const row = rows.find((el) => el.querySelector('dt')?.textContent?.includes('护甲（近战 / 穿刺）'));
    return row?.querySelector('dd')?.textContent?.trim() ?? '';
  });
  expect(text).not.toBe('');
  return text;
}

test('西西里三锚点单向落地、中性入口、三签顺序与第三卡精确结构', async ({ page, openHash }) => {
  test.setTimeout(210_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Sicilians#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Sicilians#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Sicilians$/);
  await expect(page.locator('#formation-sicilians-feudal-serjeant-push')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Sicilians&age=4$/);
  await expect(page.locator(`#formation-${SERJEANT_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectTabOrder(page);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(2).click();
  await expect(page).toHaveURL(CAVALIER_TAB_URL);
  await expectCavalierCard(page);
  expect([DONJON_WEAKNESS, CAVALIER_TITLE, CAVALIER_WEAKNESS].map((text) => text.length)).toEqual([50, 15, 48]);
});

test('西西里共现劲弩手、城楼支点与锁子甲支点详情往返均精准回焦', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(routeUrl(SERJEANT_ID), { ready: `#formation-${SERJEANT_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectEntityRoundTrip(page, SERJEANT_ID, 'building', '1665', '城楼', '#building h1');
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabRoutePattern(DONJON_ID));
  await expectEntityRoundTrip(page, DONJON_ID, 'building', '1665', '城楼', '#building h1', true);
  await expectEntityRoundTrip(page, DONJON_ID, 'unit', '492', '劲弩手', '#unit h1', true);
  await tabs.nth(2).click();
  await expect(page).toHaveURL(CAVALIER_TAB_URL);
  await expectCavalierCard(page);
  await expectEntityRoundTrip(page, CAVALIER_ID, 'unit', '492', '劲弩手', '#unit h1', true);
  await expectEntityRoundTrip(page, CAVALIER_ID, 'tech', '757', '锁子甲', '#tech h1', true);
});

test('西西里三签混编实点带入 精确行、巨投不入野战且双方均无防御建筑配置', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const route of ROUTES) {
    await openHash(enemyRouteUrl(route.id), { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    expect(initialActions.duel).toBeTruthy();
    expectDuelQuery(queryFromHref(initialActions.duel!), route);
    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectDuelQuery(hashParams(page), route);
    await expectMixedRows(page, route);
    const maRows = JSON.parse(hashParams(page).get('ma')!).rows.map((row: { uid: string }) => row.uid);
    expect(maRows).toEqual(route.units);
    if (route.id === SERJEANT_ID) expect(maRows).not.toContain('331');
    await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
    await page.goBack();
    await expect(page).toHaveURL(enemyRoutePattern(route.id), { timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }
});

test('西西里第三签单变量勾选并取消锁子甲后重装骑士护甲在 2/2 与 3/4 间往返', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(CAVALIER_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectDuelQuery(hashParams(page), ROUTES[2]);
  await expectMixedRows(page, ROUTES[2]);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
  const baseArmor = await firstCavalierArmor(page);
  expect(baseArmor).toBe('2 / 2');

  const techDetails = page.locator('.mix-side.side-a details.mix-techs');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  const chainmail = page.locator('#mix-a-tech-757');
  await expect(chainmail).not.toBeChecked();
  await chainmail.click();
  await expect(chainmail).toBeChecked();
  await expect.poll(() => JSON.parse(hashParams(page).get('ma')!).techs.includes('757')).toBe(true);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
  expect(await firstCavalierArmor(page)).toBe('3 / 4');

  await chainmail.click();
  await expect(chainmail).not.toBeChecked();
  await expect.poll(() => JSON.parse(hashParams(page).get('ma')!).techs.includes('757')).toBe(false);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
  expect(await firstCavalierArmor(page)).toBe('2 / 2');

  await page.goBack();
  await expect(page).toHaveURL(CAVALIER_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('西西里三签持续生产均空科技、首签巨投保留且返回不污染默认链接', async ({ page, openHash }) => {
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
    expect(hashParams(page).get('techs')).toBe('');
    if (route.id === SERJEANT_ID) expect(hashParams(page).get('rows')).toContain('331:82:1');
    await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(routePattern(route.id), { timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }
});

test('西西里第三卡双宽双主题零横溢、数字零折行与文本无裁切', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of [1280, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(CAVALIER_ROUTE, { ready: `#formation-${CAVALIER_ID}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
      await expectCavalierCard(page);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      const weak = page.getByTestId('formation-route-panel').locator('.fm-weakness-text');
      const metrics = await weak.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }));
      expect(metrics.sw, `${label} 短板无横向裁切`).toBeLessThanOrEqual(metrics.cw + 1);
      expect(metrics.sh, `${label} 短板无纵向裁切`).toBeLessThanOrEqual(metrics.ch + 1);
    }
  }
});
