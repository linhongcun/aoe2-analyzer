import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const CAMEL_ARCHER_ID = 'berbers-hussar-camel-archer';
const ZERO_CASTLE_ID = 'berbers-camel-genitour-zero-castle';
const ZERO_GOLD_ID = 'berbers-hussar-genitour-zero-gold';
const ZERO_CASTLE_ROUTE = `/formations?civ=Berbers&route=${ZERO_CASTLE_ID}`;
const ZERO_CASTLE_ENEMY_ROUTE = `${ZERO_CASTLE_ROUTE}&kind=rush&eg=1`;
const ZERO_CASTLE_URL = new RegExp(`#\\/formations\\?civ=Berbers&route=${ZERO_CASTLE_ID}$`);
const ZERO_CASTLE_ENEMY_URL = new RegExp(`#\\/formations\\?civ=Berbers&route=${ZERO_CASTLE_ID}&kind=rush&eg=1$`);
const ZERO_CASTLE_TAB_URL = new RegExp(`#\\/formations\\?civ=Berbers&age=4&route=${ZERO_CASTLE_ID}$`);
const ZERO_CASTLE_TITLE = '无城堡时，精锐标枪骑兵配重装骆驼兵或冠军剑士';
const ZERO_CASTLE_WEAKNESS = '敌骑多用折价骆驼。长戟护弓时可换冠军，仍耗金。断金补翼骑，遇强步兵群可补火枪。无城堡不计骆驼回血和征招。';
const CURRENT_AGE_TECHS = ['67', '74', '199', '211', '435', '602', '39', '68', '76', '93', '200', '212', '215', '437', '47', '75', '77', '201', '219'];
const INVALID_TECHS = ['80', '81', '82'];
const ROUTES = [
  { id: CAMEL_ARCHER_ID, title: '折价翼骑兵＋精锐骆驼射手', age: '帝王时代' },
  { id: ZERO_CASTLE_ID, title: ZERO_CASTLE_TITLE, age: '帝王时代' },
  { id: ZERO_GOLD_ID, title: '零城堡断金：折价翼骑兵＋精锐标枪骑兵', age: '帝王时代' },
] as const;

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Berbers&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Berbers&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectZeroCastleDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Berbers');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.techs).not.toContain('579');
  expect(decoded.input.a.rows).toEqual([
    { uid: '1012', qty: '15' },
    { uid: '330', qty: '15' },
  ]);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [] });
  expect(decoded.input.b.rows).toEqual([{ uid: '569', qty: '10' }]);
}

function expectZeroCastleProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Berbers',
    '4',
    '3',
    '1',
    '',
    '1012:87:1,330:101:1',
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Berbers formation production href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, route] of ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
  }
  await expect(tabs.nth(3).locator('.formation-tab-title')).toHaveText('折价重装骆驼兵＋精锐骆驼射手／配中型投石车');
}

async function expectZeroCastleCard(page: Page): Promise<void> {
  await expectTabOrder(page);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(page.locator(`#formation-tab-${ZERO_CASTLE_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${ZERO_CASTLE_ID}`);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${ZERO_CASTLE_ID}`)).toHaveText(ZERO_CASTLE_TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${ZERO_CASTLE_ID}-roster-unit-1012`, `formation-${ZERO_CASTLE_ID}-roster-unit-330`]);
  await expect(panel.locator(`#formation-${ZERO_CASTLE_ID}-roster-unit-567`)).toHaveCount(0);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(ZERO_CASTLE_WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function expectGenitourRoundTrip(page: Page, routeId: string, returnPattern: RegExp): Promise<void> {
  const initialActions = await readActionHrefs(page);
  const entity = page.locator(`#formation-${routeId}-roster-unit-1012`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', '#/unit/1012?civ=Berbers');
  await expect(entity).toContainText('精锐标枪骑兵');
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText('精锐标枪骑兵');
  expect(new URL(page.url()).hash).toBe('#/unit/1012?civ=Berbers');
  await page.goBack();
  await expect(page).toHaveURL(returnPattern, { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

async function expectInitialMixedRows(page: Page): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Berbers');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1012');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '330');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
}

async function replaceCamelWithChampion(page: Page): Promise<void> {
  await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '冠军剑士', '567');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1012');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect
    .poll(() => JSON.parse(hashParams(page).get('ma')!).rows)
    .toEqual([
      { uid: '1012', qty: '15' },
      { uid: '567', qty: '15' },
    ]);
  const sideA = page.locator('.mix-side.side-a');
  const techDetails = sideA.locator('details.mix-techs');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  for (const id of INVALID_TECHS) await expect(sideA.locator('p.mix-field-error').filter({ hasText: `无效或不再适用的科技：${id}` })).toBeVisible();
  await expect(page.locator('.mix-calculate')).toContainText('配置尚未就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
}

async function expectRecoveredChampionRows(page: Page): Promise<void> {
  await expect(page.locator('.mix-calculate')).toContainText('双方配置已就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1012');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
}

test('柏柏尔三锚点单向落地、中性入口、三签顺序与第二卡精确结构', async ({ page, openHash }) => {
  test.setTimeout(210_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Berbers#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Berbers#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Berbers$/);
  await expect(page.locator('#formation-berbers-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Berbers&age=4$/);
  await expect(page.locator(`#formation-${CAMEL_ARCHER_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectTabOrder(page);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(ZERO_CASTLE_TAB_URL);
  await expectZeroCastleCard(page);
  expect([ZERO_CASTLE_TITLE, ZERO_CASTLE_WEAKNESS].map((text) => text.length)).toEqual([22, 52]);
});

test('柏柏尔共现精锐标枪骑兵在第二三卡资料往返均独立精准回焦', async ({ page, openHash }) => {
  test.setTimeout(210_000);
  await openHash(ZERO_CASTLE_ROUTE, { ready: `#formation-${ZERO_CASTLE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectZeroCastleCard(page);
  await expectGenitourRoundTrip(page, ZERO_CASTLE_ID, ZERO_CASTLE_URL);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(2).click();
  await expect(page).toHaveURL(tabRoutePattern(ZERO_GOLD_ID));
  await expect(page.locator(`#formation-${ZERO_GOLD_ID}`)).toHaveText(ROUTES[2].title);
  await expect(page.locator(`#formation-${ZERO_GOLD_ID}-roster-unit-1012`)).toContainText('精锐标枪骑兵');
  await expectGenitourRoundTrip(page, ZERO_GOLD_ID, tabRoutePattern(ZERO_GOLD_ID));
});

test('柏柏尔混编 PK 手换冠军剑士后逐项移除骑兵护甲恢复并可重算', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(ZERO_CASTLE_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectZeroCastleDuelQuery(queryFromHref(initialActions.duel!));
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectZeroCastleDuelQuery(hashParams(page));
  await expectInitialMixedRows(page);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  const sideA = page.locator('.mix-side.side-a');
  await sideA.getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => (JSON.parse(hashParams(page).get('ma')!).techs as string[]).includes('82')).toBe(true);
  await replaceCamelWithChampion(page);
  for (const id of INVALID_TECHS) {
    const invalid = sideA.locator('p.mix-field-error').filter({ hasText: `无效或不再适用的科技：${id}` });
    await expect(invalid).toHaveCount(1);
    await invalid.getByRole('button', { name: '移除此科技', exact: true }).click();
  }
  await expect(sideA.locator('p.mix-field-error').filter({ hasText: '无效或不再适用的科技' })).toHaveCount(0);
  await expectRecoveredChampionRows(page);
  const techs = JSON.parse(hashParams(page).get('ma')!).techs as string[];
  for (const removed of INVALID_TECHS) expect(techs).not.toContain(removed);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await page.goBack();
  await expect(page).toHaveURL(ZERO_CASTLE_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('柏柏尔混编 PK 手换冠军剑士后按当前时代科技重选整组恢复并可重算', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(ZERO_CASTLE_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectZeroCastleDuelQuery(hashParams(page));
  await expectInitialMixedRows(page);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => (JSON.parse(hashParams(page).get('ma')!).techs as string[]).includes('82')).toBe(true);
  await replaceCamelWithChampion(page);
  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expectRecoveredChampionRows(page);
  const techs = JSON.parse(hashParams(page).get('ma')!).techs as string[];
  expect(techs).toEqual(CURRENT_AGE_TECHS);
  expect(techs).toHaveLength(19);
  for (const removed of INVALID_TECHS) expect(techs).not.toContain(removed);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await page.goBack();
  await expect(page).toHaveURL(ZERO_CASTLE_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('柏柏尔持续生产默认双行、手换冠军剑士落兵营且返回不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(ZERO_CASTLE_ROUTE, { ready: `#formation-${ZERO_CASTLE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectZeroCastleProductionQuery(queryFromHref(initialActions.production));
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectZeroCastleProductionQuery(hashParams(page));
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1012');
  await expect(page.locator('#production-building-0')).toHaveValue('87');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '330');
  await expect(page.locator('#production-building-1')).toHaveValue('101');

  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '冠军剑士', '567');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1012');
  await expect(page.locator('#production-building-0')).toHaveValue('87');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect.poll(() => hashParams(page).get('rows')).toBe('1012:87:1,567:12:1');
  expect(hashParams(page).get('techs')).toBe('');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(ZERO_CASTLE_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectZeroCastleProductionQuery(hashParams(page));
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '330');
});

test('柏柏尔第二卡双宽双主题零横溢、数字零折行与文本无裁切', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of [1280, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(ZERO_CASTLE_ROUTE, {
        ready: `#formation-${ZERO_CASTLE_ID}`,
        viewport: { width, height: width < 721 ? 844 : 900 },
        theme,
        waitFonts: true,
      });
      await expectZeroCastleCard(page);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      const weak = page.getByTestId('formation-route-panel').locator('.fm-weakness-text');
      const metrics = await weak.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }));
      expect(metrics.sw, `${label} 短板无横向裁切`).toBeLessThanOrEqual(metrics.cw + 1);
      expect(metrics.sh, `${label} 短板无纵向裁切`).toBeLessThanOrEqual(metrics.ch + 1);
    }
  }
});
