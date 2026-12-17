import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const PALADIN_ID = 'franks-paladin-skirmisher';
const MOUNTED_CROSSBOW_ID = 'franks-heavy-mounted-crossbow-light-cav';
const AXEMAN_ID = 'franks-throwing-axeman-light-cav';
const LOW_ID = 'franks-halberdier-light-cavalry-zero-gold';
const PALADIN_ROUTE = `/formations?civ=Franks&route=${PALADIN_ID}`;
const PALADIN_ENEMY_ROUTE = `${PALADIN_ROUTE}&kind=rush&eg=1`;
const PALADIN_URL = new RegExp(`#\\/formations\\?civ=Franks&route=${PALADIN_ID}$`);
const PALADIN_ENEMY_URL = new RegExp(`#\\/formations\\?civ=Franks&route=${PALADIN_ID}&kind=rush&eg=1$`);
const PALADIN_TITLE = '游侠配精锐掷矛手或精锐掷斧兵';
const PALADIN_WEAKNESS = '对方远程多用掷矛。遇冠军护弓，已升骑士线、金足且城堡能补兵，可用游侠护掷斧。双线耗金，忌硬冲长戟。';
const CURRENT_AGE_TECHS = ['67', '74', '81', '602', '39', '68', '76', '82', '215', '75', '77', '80'];
const INVALID_TECHS = ['47', '199', '200', '211', '212'];
const ROUTES = [
  { id: PALADIN_ID, title: PALADIN_TITLE, age: '帝王时代' },
  { id: MOUNTED_CROSSBOW_ID, title: '重装骑马弩＋轻骑', age: '帝王时代' },
  { id: AXEMAN_ID, title: '精锐掷斧＋轻骑', age: '帝王时代' },
  { id: LOW_ID, title: '长戟兵＋轻型骑兵', age: '帝王时代' },
] as const;

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Franks&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Franks&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectPaladinDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Franks');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '569', qty: '15' },
    { uid: '6', qty: '15' },
  ]);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [] });
  expect(decoded.input.b.rows).toEqual([{ uid: '569', qty: '10' }]);
}

function expectPaladinProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Franks',
    '4',
    '3',
    '1',
    '',
    '569:101:1,6:87:1',
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Franks formation production href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, route] of ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
  }
}

async function expectPaladinCard(page: Page): Promise<void> {
  await expectTabOrder(page);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(page.locator(`#formation-tab-${PALADIN_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${PALADIN_ID}`);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${PALADIN_ID}`)).toHaveText(PALADIN_TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(0)).toContainText('精锐掷矛手');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(choices.nth(1)).toContainText('精锐掷斧兵');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${PALADIN_ID}-roster-unit-569`, `formation-${PALADIN_ID}-roster-unit-6`]);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(PALADIN_WEAKNESS);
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

async function expectUnitRoundTrip(page: Page, routeId: string, returnPattern: RegExp): Promise<void> {
  const initialActions = await readActionHrefs(page);
  const entity = page.locator(`#formation-${routeId}-roster-unit-531`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', '#/unit/531?civ=Franks');
  await expect(entity).toContainText('精锐掷斧兵');
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText('精锐掷斧兵');
  expect(new URL(page.url()).hash).toBe('#/unit/531?civ=Franks');
  await page.goBack();
  await expect(page).toHaveURL(returnPattern, { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

async function expectInitialMixedRows(page: Page): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '569');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '6');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
}

async function replaceSkirmisherWithAxeman(page: Page): Promise<void> {
  await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '精锐掷斧兵', '531');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '569');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '531');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect
    .poll(() => JSON.parse(hashParams(page).get('ma')!).rows)
    .toEqual([
      { uid: '569', qty: '15' },
      { uid: '531', qty: '15' },
    ]);
  const sideA = page.locator('.mix-side.side-a');
  const techDetails = sideA.locator('details.mix-techs');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  for (const id of INVALID_TECHS) await expect(sideA.locator('p.mix-field-error').filter({ hasText: `无效或不再适用的科技：${id}` })).toBeVisible();
  await expect(page.locator('.mix-calculate')).toContainText('配置尚未就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
}

async function expectRecoveredAxemanRows(page: Page): Promise<void> {
  await expect(page.locator('.mix-calculate')).toContainText('双方配置已就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '569');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '531');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
}

test('法兰克四锚点单向落地、中性入口、四签顺序与首卡精确结构', async ({ page, openHash }) => {
  test.setTimeout(210_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Franks#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Franks#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks$/);
  await expect(page.locator('#formation-franks-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=4$/);
  await expect(page.locator(`#formation-${PALADIN_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectPaladinCard(page);
  await expect(PALADIN_WEAKNESS).toHaveLength(49);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabRoutePattern(MOUNTED_CROSSBOW_ID));
  await expect(page.locator(`#formation-${MOUNTED_CROSSBOW_ID}`)).toHaveText(ROUTES[1].title);
  await tabs.nth(2).click();
  await expect(page).toHaveURL(tabRoutePattern(AXEMAN_ID));
  await expect(page.locator(`#formation-${AXEMAN_ID}`)).toHaveText(ROUTES[2].title);
  await tabs.nth(3).click();
  await expect(page).toHaveURL(tabRoutePattern(LOW_ID));
  await expect(page.locator(`#formation-${LOW_ID}`)).toHaveText(ROUTES[3].title);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await expect(page.getByTestId('formation-route-panel').locator('.fm-weakness-text')).toContainText('纯近战零远程');
});

test('法兰克共现精锐掷斧兵在首卡与第三卡资料往返均独立精准回焦', async ({ page, openHash }) => {
  test.setTimeout(210_000);
  await openHash(PALADIN_ROUTE, { ready: `#formation-${PALADIN_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectPaladinCard(page);
  await expect(page.locator(`#formation-${PALADIN_ID}-roster-unit-531`)).toHaveCount(0);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=531/);
  await expectUnitRoundTrip(page, PALADIN_ID, new RegExp(`#\\/formations\\?civ=Franks&age=4&route=${PALADIN_ID}&pick=531$`));
  await page.getByTestId('fm-choice-0').click();
  await expect(page).not.toHaveURL(/pick=/);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(2).click();
  await expect(page).toHaveURL(tabRoutePattern(AXEMAN_ID));
  await expect(page.locator(`#formation-${AXEMAN_ID}`)).toHaveText(ROUTES[2].title);
  await expect(page.locator(`#formation-${AXEMAN_ID}-roster-unit-531`)).toContainText('精锐掷斧兵');
  await expectUnitRoundTrip(page, AXEMAN_ID, tabRoutePattern(AXEMAN_ID));
});

test('法兰克混编 PK 手换精锐掷斧兵后逐项移除失效科技恢复并可重算', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(PALADIN_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectPaladinDuelQuery(queryFromHref(initialActions.duel!));
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectPaladinDuelQuery(hashParams(page));
  await expectInitialMixedRows(page);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  const sideA = page.locator('.mix-side.side-a');
  await sideA.getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => (JSON.parse(hashParams(page).get('ma')!).techs as string[]).includes('212')).toBe(true);
  await replaceSkirmisherWithAxeman(page);
  const removeButtons = sideA.getByRole('button', { name: '移除此科技', exact: true });
  while ((await removeButtons.count()) > 0) await removeButtons.first().click();
  await expect(sideA.locator('p.mix-field-error').filter({ hasText: '无效或不再适用的科技' })).toHaveCount(0);
  await expectRecoveredAxemanRows(page);
  for (const removed of INVALID_TECHS) expect(JSON.parse(hashParams(page).get('ma')!).techs).not.toContain(removed);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await page.goBack();
  await expect(page).toHaveURL(PALADIN_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('法兰克混编 PK 手换精锐掷斧兵后按当前时代科技一键恢复十二项并可重算', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(PALADIN_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectPaladinDuelQuery(hashParams(page));
  await expectInitialMixedRows(page);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => (JSON.parse(hashParams(page).get('ma')!).techs as string[]).includes('212')).toBe(true);
  await replaceSkirmisherWithAxeman(page);
  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expectRecoveredAxemanRows(page);
  const techs = JSON.parse(hashParams(page).get('ma')!).techs as string[];
  expect(techs).toEqual(CURRENT_AGE_TECHS);
  expect(techs).toHaveLength(12);
  for (const removed of INVALID_TECHS) expect(techs).not.toContain(removed);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  await page.goBack();
  await expect(page).toHaveURL(PALADIN_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('法兰克持续生产默认双行、手换精锐掷斧兵落城堡且返回不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(PALADIN_ROUTE, { ready: `#formation-${PALADIN_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectPaladinProductionQuery(queryFromHref(initialActions.production));
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectPaladinProductionQuery(hashParams(page));
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '569');
  await expect(page.locator('#production-building-0')).toHaveValue('101');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '6');
  await expect(page.locator('#production-building-1')).toHaveValue('87');

  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '精锐掷斧兵', '531');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '569');
  await expect(page.locator('#production-building-0')).toHaveValue('101');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '531');
  await expect(page.locator('#production-building-1')).toHaveValue('82');
  await expect.poll(() => hashParams(page).get('rows')).toBe('569:101:1,531:82:1');
  expect(hashParams(page).get('techs')).toBe('');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(PALADIN_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectPaladinProductionQuery(hashParams(page));
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '6');
});

test('法兰克首卡双宽双主题零横溢、数字零折行与文本无裁切', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of [1280, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(PALADIN_ROUTE, { ready: `#formation-${PALADIN_ID}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
      await expectPaladinCard(page);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      const weak = page.getByTestId('formation-route-panel').locator('.fm-weakness-text');
      const metrics = await weak.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }));
      expect(metrics.sw, `${label} 短板无横向裁切`).toBeLessThanOrEqual(metrics.cw + 1);
      expect(metrics.sh, `${label} 短板无纵向裁切`).toBeLessThanOrEqual(metrics.ch + 1);
    }
  }
});
