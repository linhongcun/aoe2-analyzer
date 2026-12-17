import { ensureBatchUnlocked, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const FIRST_ID = 'bohemians-handcannon-halberdier';
const TARGET_ID = 'bohemians-halberdier-arbalester-artillery';
const HIGH_ID = 'bohemians-hussite-wagon-handcannon-houfnice';
const LOW_ID = 'bohemians-halberdier-skirmisher-zero-gold';
const FIRST_ROUTE = `/formations?civ=Bohemians&route=${FIRST_ID}`;
const TARGET_ROUTE = `/formations?civ=Bohemians&route=${TARGET_ID}`;
const TARGET_ENEMY_ROUTE = `${TARGET_ROUTE}&kind=rush&eg=1`;
const FIRST_TAB_URL = new RegExp(`#\\/formations\\?civ=Bohemians&age=4&route=${FIRST_ID}(?:&unlock=\\d+)?$`);
const TARGET_URL = new RegExp(`#\\/formations\\?civ=Bohemians&route=${TARGET_ID}(?:&unlock=\\d+)?$`);
const TARGET_ENEMY_URL = new RegExp(`#\\/formations\\?civ=Bohemians&route=${TARGET_ID}&kind=rush&eg=1(?:&unlock=\\d+)?$`);
const TARGET_TAB_URL = new RegExp(`#\\/formations\\?civ=Bohemians&age=4&route=${TARGET_ID}(?:&unlock=\\d+)?$`);
const FIRST_TITLE = '火枪手＋长戟兵＋手推炮';
const TARGET_TITLE = '长戟兵＋劲弩手＋手推炮／榴弹炮';
const FIRST_WEAKNESS = '火枪、长戟和密集阵地仍怕范围伤害，炮兵要主动处理共同威胁';
const TARGET_WEAKNESS = '强弓压住火枪且已有弓线时再换劲弩。留出展开空间，少量配炮并控火。预填量不是配比，比较时核对炮种和行序';
const HIGH_TITLE = '精锐胡斯派战车＋火枪手＋榴弹炮';
const LOW_TITLE = '长戟兵＋精锐掷矛手';
const HIGH_WEAKNESS = '战车受城堡产能约束且推进偏慢；榴弹炮与火枪须先研化学，防多线绕袭';
const LOW_WEAKNESS = '纯步兵缺机动切攻城器；免金仅指训练 0 金，升级费另计';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  { id: FIRST_ID, title: FIRST_TITLE, weakness: FIRST_WEAKNESS },
  { id: TARGET_ID, title: TARGET_TITLE, weakness: TARGET_WEAKNESS },
  { id: HIGH_ID, title: HIGH_TITLE, weakness: HIGH_WEAKNESS },
  { id: LOW_ID, title: LOW_TITLE, weakness: LOW_WEAKNESS },
] as const;

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Bohemians&route=${routeId}(?:&unlock=\\d+)?$`);
}

function enemyRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Bohemians&route=${routeId}&kind=rush&eg=1(?:&unlock=\\d+)?$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectedRows(routeId: string): { uid: string; qty: string }[] {
  return routeId === FIRST_ID
    ? [
        { uid: '5', qty: '14' },
        { uid: '359', qty: '14' },
        { uid: '36', qty: '2' },
      ]
    : [
        { uid: '359', qty: '14' },
        { uid: '492', qty: '14' },
        { uid: '36', qty: '2' },
      ];
}

function expectBohemiansDuelQuery(params: URLSearchParams, routeId: string): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Bohemians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(expectedRows(routeId));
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

function expectedProductionRows(routeId: string): { unit: number; building: number; count: string }[] {
  return routeId === FIRST_ID
    ? [
        { unit: 5, building: 87, count: '1' },
        { unit: 359, building: 12, count: '1' },
        { unit: 36, building: 49, count: '1' },
      ]
    : [
        { unit: 359, building: 12, count: '1' },
        { unit: 492, building: 87, count: '1' },
        { unit: 36, building: 49, count: '1' },
      ];
}

function expectBohemiansProductionQuery(params: URLSearchParams, routeId: string): void {
  const rows = routeId === FIRST_ID ? '5:87:1,359:12:1,36:49:1' : '359:12:1,492:87:1,36:49:1';
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Bohemians',
    '4',
    '3',
    '1',
    '47',
    rows,
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Bohemians', age: 4, walk: 3, farm: 1, techs: [47] });
  expect(decoded.config.rows).toEqual(expectedProductionRows(routeId));
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Bohemians formation production href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, route] of ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
  }
}

async function expectRouteCard(page: Page, routeId: string): Promise<void> {
  await expectTabOrder(page);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const route = ROUTES.find((item) => item.id === routeId)!;
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(page.locator(`#formation-tab-${routeId}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${routeId}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${routeId}`);
  await expect(panel.locator(`#formation-${routeId}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(routeId === TARGET_ID ? 2 : 0);
  if (routeId === TARGET_ID) {
    await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  }
  await expect(panel.locator('.fm-roster-unit-link')).toHaveCount(routeId === LOW_ID ? 2 : 3);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  const unlockGateCount = await panel.locator('[data-testid="fm-unlock-gate-card"]').count();
  expect(unlockGateCount).toBeLessThanOrEqual(1);
  if (unlockGateCount > 0) await expect(panel.locator('#fm-production-confirm')).toBeDisabled();
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function expectEntityRoundTrip(page: Page, routeId: string, unit: { id: number; zh: string }, returnPattern?: RegExp): Promise<void> {
  const actionsBefore = await readActionHrefs(page);
  const entity = page.locator(`#formation-${routeId}-roster-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Bohemians`);
  await expect(entity).toContainText(unit.zh);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(unit.zh);
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Bohemians`);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern ?? routePattern(routeId), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(actionsBefore);
}

async function expectDefaultDuelControls(page: Page, routeId: string): Promise<void> {
  const rows = expectedRows(routeId);
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(rows.length);
  for (const [index, row] of rows.entries()) {
    await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', row.uid);
    await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(row.qty);
  }
  await expect(page.locator(`#mix-a-unit-${rows.length}`)).toHaveCount(0);
}

async function expectDefaultProductionControls(page: Page, routeId: string): Promise<void> {
  const rows = expectedProductionRows(routeId);
  await expect(page.getByTestId('production-row')).toHaveCount(rows.length);
  for (const [index, row] of rows.entries()) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(row.unit));
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(row.building));
    await expect(page.locator(`#production-count-${index}`)).toHaveValue(row.count);
  }
}

test('波希米亚四条帝王锚点单向落地、中性入口、四签切换与零候选徽标', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const viewport = { width: 1280, height: 900 };
  for (const route of ROUTES) {
    await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
    await page.goto(`./#/civ/Bohemians#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Bohemians#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Bohemians$/);
  await expect(page.locator('#formation-bohemians-feudal-archers')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Bohemians&age=4(?:&unlock=\d+)?$/);
  await expect(page.locator(`#formation-${FIRST_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectRouteCard(page, FIRST_ID);
  expect([TARGET_TITLE, TARGET_WEAKNESS].map((text) => text.length)).toEqual([15, 50]);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(TARGET_TAB_URL);
  await expectRouteCard(page, TARGET_ID);
  await tabs.nth(0).click();
  await expect(page).toHaveURL(FIRST_TAB_URL);
  await expectRouteCard(page, FIRST_ID);

  await openHash(`/formations?civ=Bohemians&age=4&route=${HIGH_ID}&unlock=47`, { ready: `#formation-${HIGH_ID}`, viewport, theme: 'light' });
  await expectRouteCard(page, HIGH_ID);
  await expect(page.getByTestId('fm-roster-qty-1706')).toContainText('14 名');
  await expect(page.getByTestId('fm-roster-qty-5')).toContainText('14 名');
  await expect(page.getByTestId('fm-roster-qty-1709')).toContainText('2 名');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Bohemians&age=4&route=${LOW_ID}$`));
  await expectRouteCard(page, LOW_ID);
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
});

test('波希米亚共现单位双卡独立回焦且查看榴弹炮不改默认动作链接', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  const viewport = { width: 1280, height: 900 };
  await openHash(FIRST_ROUTE, { ready: `#formation-${FIRST_ID}`, viewport, theme: 'light' });
  await expectRouteCard(page, FIRST_ID);
  for (const unit of [
    { id: 359, zh: '长戟兵' },
    { id: 36, zh: '手推炮' },
  ]) {
    await expectEntityRoundTrip(page, FIRST_ID, unit);
  }

  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport, theme: 'light' });
  await expectRouteCard(page, TARGET_ID);
  const targetActions = await readActionHrefs(page);
  for (const unit of [
    { id: 359, zh: '长戟兵' },
    { id: 36, zh: '手推炮' },
    { id: 492, zh: '劲弩手' },
  ]) {
    await expectEntityRoundTrip(page, TARGET_ID, unit);
  }
  await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-1709`)).toHaveCount(0);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=1709/);
  await expectEntityRoundTrip(
    page,
    TARGET_ID,
    { id: 1709, zh: '榴弹炮' },
    new RegExp(`#\\/formations\\?civ=Bohemians&age=4&route=${TARGET_ID}&pick=1709(?:&unlock=\\d+)?$`),
  );
  await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-1709`)).toBeFocused();
  expect(targetActions.duel).toBeNull();
  expectBohemiansProductionQuery(queryFromHref(targetActions.production), TARGET_ID);
});

test('波希米亚新旧两卡双工具默认混编与生产行序精确带入', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const routeId of [FIRST_ID, TARGET_ID] as const) {
    await openHash(`/formations?civ=Bohemians&route=${routeId}`, { ready: `#formation-${routeId}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    const actions = await readActionHrefs(page);
    expect(actions.duel).toBeNull();
    expectBohemiansProductionQuery(queryFromHref(actions.production), routeId);

    await openProductionViaConfirm(page);
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectBohemiansProductionQuery(hashParams(page), routeId);
    await expectDefaultProductionControls(page, routeId);
    await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);

    await openHash(`/formations?civ=Bohemians&route=${routeId}&kind=rush&eg=1`, {
      ready: '[data-testid="fm-unlock-gate-card"]',
      viewport: { width: 1280, height: 900 },
      theme: 'light',
    });
    await ensureBatchUnlocked(page);
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
    const enemyActions = await readActionHrefs(page);
    expect(enemyActions.duel).toBeTruthy();
    expectBohemiansDuelQuery(queryFromHref(enemyActions.duel!), routeId);

    await page.locator('#fm-duel').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectBohemiansDuelQuery(hashParams(page), routeId);
    await expectDefaultDuelControls(page, routeId);
    await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(enemyRoutePattern(routeId), { timeout: 10_000 });
  }
});

test('波希米亚新卡末行手动换榴弹炮后 PK 重算通过且返回不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(TARGET_ENEMY_ROUTE, { ready: '[data-testid="fm-unlock-gate-card"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await ensureBatchUnlocked(page);
  await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
  const initialActions = await readActionHrefs(page);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  await expectDefaultDuelControls(page, TARGET_ID);

  await pickUnitInDialog(page, '#mix-a-unit-2', 'A 方第 3 行单位', '榴弹炮', '1709');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#mix-a-unit-2')).toHaveAttribute('data-value', '1709');
  await expect
    .poll(() => JSON.parse(hashParams(page).get('ma')!).rows)
    .toEqual([
      { uid: '359', qty: '14' },
      { uid: '492', qty: '14' },
      { uid: '1709', qty: '2' },
    ]);
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#mix-result-title')).toContainText(/获胜|双方同刻全部阵亡/);
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(TARGET_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectBohemiansDuelQuery(hashParams(page), TARGET_ID);
  await expect(page.locator('#mix-a-unit-2')).toHaveAttribute('data-value', '36');
});

test('波希米亚新卡末行手动换榴弹炮后生产落精确行且返回不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  await expectDefaultProductionControls(page, TARGET_ID);
  const total = page.getByTestId('production-total');
  await expect(total).toBeVisible();

  await pickUnitInDialog(page, '#production-unit-2', '需求 3 单位', '榴弹炮', '1709');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await expect(page.locator('#production-unit-2')).toHaveAttribute('data-value', '1709');
  await expect(page.locator('#production-building-2')).toHaveValue('49');
  await expect.poll(() => hashParams(page).get('rows')).toBe('359:12:1,492:87:1,1709:49:1');
  expect(hashParams(page).get('techs')).toBe('47');
  await expect(total).toBeVisible();
  await expect(page.locator('[data-testid="production-row"]').nth(2)).toContainText('产量');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(TARGET_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectBohemiansProductionQuery(hashParams(page), TARGET_ID);
  await expect(page.locator('#production-unit-2')).toHaveAttribute('data-value', '36');
});

test('波希米亚新卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}px ${theme}`;
      await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport, theme, waitFonts: true });
      await expectRouteCard(page, TARGET_ID);
      await expectNoHorizontalOverflow(page, `${label} 阵容页零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
    }
  }
});
