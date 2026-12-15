import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const STEPPE_ID = 'khitans-steppe-mounted-trebuchet';
const LIAODAO_ID = 'khitans-liaodao-rocket-cart';
const LIAODAO_ROUTE = `/formations?civ=Khitans&route=${LIAODAO_ID}`;
const LIAODAO_ENEMY_ROUTE = `${LIAODAO_ROUTE}&kind=rush&eg=1`;
const LIAODAO_URL = new RegExp(`#\\/formations\\?civ=Khitans&route=${LIAODAO_ID}$`);
const LIAODAO_ENEMY_URL = new RegExp(`#\\/formations\\?civ=Khitans&route=${LIAODAO_ID}&kind=rush&eg=1$`);
const LIAODAO_TAB_URL = new RegExp(`#\\/formations\\?civ=Khitans&age=4&route=${LIAODAO_ID}$`);
const LIAODAO_TITLE = '精锐辽刀兵＋重型火箭推车／精锐掷矛手';
const LIAODAO_WEAKNESS = '辽刀兵配火箭推车耗金，怕强弓拉扯。推车打密集阵，缺金反弓可把部分或全部推车换成掷矛手，多补要留人口';
const CURRENT_AGE_TECHS = ['67', '74', '199', '211', '602', '68', '76', '93', '200', '212', '215', '437', '1006', '47', '77', '201', '219'];
const ROUTES = [
  { id: STEPPE_ID, title: '草原枪／翼骑配骆驼投石机', age: '帝王时代' },
  { id: LIAODAO_ID, title: LIAODAO_TITLE, age: '帝王时代' },
] as const;

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Khitans&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Khitans&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectLiaodaoDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Khitans');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '1922', qty: '15' },
    { uid: '1907', qty: '15' },
  ]);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [] });
  expect(decoded.input.b.rows).toEqual([{ uid: '569', qty: '10' }]);
}

function expectLiaodaoProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Khitans',
    '4',
    '3',
    '1',
    '',
    '1922:82:1,1907:49:1',
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Khitans formation production href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(2);
  for (const [index, route] of ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
  }
}

async function expectLiaodaoCard(page: Page): Promise<void> {
  await expectTabOrder(page);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(page.locator(`#formation-tab-${LIAODAO_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${LIAODAO_ID}`);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${LIAODAO_ID}`)).toHaveText(LIAODAO_TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${LIAODAO_ID}-roster-unit-1922`, `formation-${LIAODAO_ID}-roster-unit-1907`]);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(LIAODAO_WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function expectSkirmisherRoundTrip(page: Page): Promise<void> {
  const initialActions = await readActionHrefs(page);
  const panel = page.getByTestId('formation-route-panel');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(`#formation-${LIAODAO_ID}-roster-unit-6`)).toHaveCount(0);

  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=6/);
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'true');
  const entity = page.locator(`#formation-${LIAODAO_ID}-roster-unit-6`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', '#/unit/6?civ=Khitans');
  await expect(entity).toContainText('精锐掷矛手');
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText('精锐掷矛手');
  expect(new URL(page.url()).hash).toBe('#/unit/6?civ=Khitans');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Khitans&age=4&route=${LIAODAO_ID}&pick=6$`), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });

  await page.getByTestId('fm-choice-0').click();
  await expect(page).not.toHaveURL(/pick=/);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(`#formation-${LIAODAO_ID}-roster-unit-6`)).toHaveCount(0);
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

async function expectInitialMixedRows(page: Page): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Khitans');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1922');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '1907');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
}

async function replaceRocketCartWithSkirmisher(page: Page): Promise<void> {
  await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '精锐掷矛手', '6');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1922');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '6');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect
    .poll(() => JSON.parse(hashParams(page).get('ma')!).rows)
    .toEqual([
      { uid: '1922', qty: '15' },
      { uid: '6', qty: '15' },
    ]);
  const sideA = page.locator('.mix-side.side-a');
  const techDetails = sideA.locator('details.mix-techs');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  await expect(sideA.locator('p.mix-field-error').filter({ hasText: '无效或不再适用的科技：377' })).toBeVisible();
  await expect(page.locator('.mix-calculate')).toContainText('配置尚未就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
}

async function expectRecoveredSkirmisherRows(page: Page): Promise<void> {
  await expect(page.locator('.mix-calculate')).toContainText('双方配置已就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1922');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '6');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
}

test('契丹两锚点单向落地、中性入口、双签顺序与第二卡精确结构', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Khitans#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Khitans#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Khitans$/);
  await expect(page.locator('#formation-khitans-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Khitans&age=4$/);
  await expect(page.locator(`#formation-${STEPPE_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectTabOrder(page);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(LIAODAO_TAB_URL);
  await expectLiaodaoCard(page);
  await expect(LIAODAO_WEAKNESS).toHaveLength(49);
  await tabs.nth(0).click();
  await expect(page).toHaveURL(tabRoutePattern(STEPPE_ID));
  await expect(page.locator(`#formation-${STEPPE_ID}`)).toHaveText(ROUTES[0].title);
});

test('契丹第二卡查看精锐掷矛手资料返回精确回焦且不改变方案一默认', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash(LIAODAO_ROUTE, { ready: `#formation-${LIAODAO_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectLiaodaoCard(page);
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  expectLiaodaoProductionQuery(queryFromHref(initialActions.production));
  await expectSkirmisherRoundTrip(page);
  expect((await readActionHrefs(page)).duel).toBeNull();
  expectLiaodaoProductionQuery(queryFromHref((await readActionHrefs(page)).production));
});

test('契丹混编 PK 手换精锐掷矛手后移除失效攻城技师恢复并可重算', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(LIAODAO_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectLiaodaoDuelQuery(queryFromHref(initialActions.duel!));
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectLiaodaoDuelQuery(hashParams(page));
  await expectInitialMixedRows(page);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  const sideA = page.locator('.mix-side.side-a');
  await sideA.getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => (JSON.parse(hashParams(page).get('ma')!).techs as string[]).includes('377')).toBe(true);
  await replaceRocketCartWithSkirmisher(page);
  const invalid = sideA.locator('p.mix-field-error').filter({ hasText: '无效或不再适用的科技：377' });
  await expect(invalid).toHaveCount(1);
  await invalid.getByRole('button', { name: '移除此科技', exact: true }).click();
  await expect(sideA.locator('p.mix-field-error').filter({ hasText: '无效或不再适用的科技' })).toHaveCount(0);
  await expectRecoveredSkirmisherRows(page);
  expect(JSON.parse(hashParams(page).get('ma')!).techs).not.toContain('377');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await page.goBack();
  await expect(page).toHaveURL(LIAODAO_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('契丹混编 PK 手换精锐掷矛手后按当前时代科技一键恢复十七项并可重算', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(LIAODAO_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectLiaodaoDuelQuery(hashParams(page));
  await expectInitialMixedRows(page);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => (JSON.parse(hashParams(page).get('ma')!).techs as string[]).includes('377')).toBe(true);
  await replaceRocketCartWithSkirmisher(page);
  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expectRecoveredSkirmisherRows(page);
  const techs = JSON.parse(hashParams(page).get('ma')!).techs as string[];
  expect(techs).toEqual(CURRENT_AGE_TECHS);
  expect(techs).toHaveLength(17);
  for (const required of ['93', '1006']) expect(techs).toContain(required);
  expect(techs).not.toContain('377');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await page.goBack();
  await expect(page).toHaveURL(LIAODAO_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('契丹持续生产默认双行、手换精锐掷矛手落靶场且返回不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(LIAODAO_ROUTE, { ready: `#formation-${LIAODAO_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectLiaodaoProductionQuery(queryFromHref(initialActions.production));
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectLiaodaoProductionQuery(hashParams(page));
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1922');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '1907');
  await expect(page.locator('#production-building-1')).toHaveValue('49');

  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '精锐掷矛手', '6');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1922');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '6');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await expect.poll(() => hashParams(page).get('rows')).toBe('1922:82:1,6:87:1');
  expect(hashParams(page).get('techs')).toBe('');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(LIAODAO_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectLiaodaoProductionQuery(hashParams(page));
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '1907');
});

test('契丹第二卡双宽双主题零横溢、数字零折行与文本无裁切', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of [1280, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(LIAODAO_ROUTE, { ready: `#formation-${LIAODAO_ID}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
      await expectLiaodaoCard(page);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      const weak = page.getByTestId('formation-route-panel').locator('.fm-weakness-text');
      const metrics = await weak.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }));
      expect(metrics.sw, `${label} 短板无横向裁切`).toBeLessThanOrEqual(metrics.cw + 1);
      expect(metrics.sh, `${label} 短板无纵向裁切`).toBeLessThanOrEqual(metrics.ch + 1);
    }
  }
});
