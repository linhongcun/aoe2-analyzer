import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import {
  expect,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  hashParams,
  test,
  type Locator,
  type Page,
} from './fixtures';

const ROUTE_ID = 'shu-crossbow-arbalester';
const CANDIDATE_ROUTE_ID = 'shu-arbalester-anti-cavalry';
const ROUTE_URL = `/formations?civ=Shu&route=${ROUTE_ID}`;
const CANDIDATE_ROUTE_URL = `/formations?civ=Shu&route=${CANDIDATE_ROUTE_ID}`;
const TITLE = '已有步弓转劲弩（可配警戒箭塔＋轻型骑兵）';
const CANDIDATE_TITLE = '已有步弓升劲弩，长戟兵或精锐白毦兵护弓';
const WEAKNESS = '无步弓不强转。轻骑追击，警戒箭塔守点。缺铸铁、鼓风炉和血统。弩箭匣占城堡研究，不享弓科折扣，在此强化劲弩、不强化塔。';
const CANDIDATE_WEAKNESS = '重骑压线，先用兵营长戟护弓。城堡有空且金够再换白毦。盘蛇阵须在城堡研究，长戟与白毦靠近同类或彼此才加生命。';
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;

type MixedSideSnapshot = {
  civ: string;
  age: string;
  techs: string[];
  rows: { uid: string; qty: string }[];
  buildings?: unknown;
};

function directUrlPattern(routeId = ROUTE_ID): RegExp {
  return new RegExp(`#\\/formations\\?civ=Shu&route=${routeId}$`);
}

function tabUrlPattern(routeId = ROUTE_ID): RegExp {
  return new RegExp(`#\\/formations\\?civ=Shu&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function mixedSide(params: URLSearchParams, key: 'ma' | 'mb'): MixedSideSnapshot {
  const raw = params.get(key);
  if (!raw) throw new Error(`missing mixed side ${key}`);
  return JSON.parse(raw) as MixedSideSnapshot;
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Shu formation production href');
  return { duel, production };
}

function expectFirstDuelParams(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const side = mixedSide(params, 'ma');
  expect(side.civ).toBe('Shu');
  expect(side.age).toBe('4');
  expect(side.rows).toEqual([
    { uid: '492', qty: '15' },
    { uid: '546', qty: '15' },
  ]);
  expect(side.rows.map((row) => row.uid)).not.toContain('234');
  expect(side.techs).not.toContain('1069');
  expect(side.techs).not.toContain('1070');
  expect(side.buildings).toBeUndefined();
}

function expectCandidateDuelParams(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const side = mixedSide(params, 'ma');
  expect(side.civ).toBe('Shu');
  expect(side.age).toBe('4');
  expect(side.rows).toEqual([
    { uid: '492', qty: '15' },
    { uid: '359', qty: '15' },
  ]);
  expect(side.rows.map((row) => row.uid)).not.toContain('1961');
  expect(side.techs).not.toContain('1070');
  expect(side.buildings).toBeUndefined();
}

function expectFirstProductionParams(params: URLSearchParams): void {
  expect(params.get('civ')).toBe('Shu');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  expect(params.get('rows')).toBe('492:87:1,546:101:1');
}

function expectCandidateProductionParams(params: URLSearchParams): void {
  expect(params.get('civ')).toBe('Shu');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  expect(params.get('rows')).toBe('492:87:1,359:12:1');
}

async function expectReadableText(locator: Locator, label: string): Promise<void> {
  const metrics = await locator.evaluate((el) => {
    const style = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
    const lines: { top: number; bottom: number }[] = [];
    for (const rect of rects) {
      if (!lines.some((line) => rect.top < line.bottom - 2 && rect.bottom > line.top + 2)) lines.push({ top: rect.top, bottom: rect.bottom });
    }
    return {
      lines: lines.length,
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      textOverflow: style.textOverflow,
    };
  });
  expect(metrics.lines, `${label} 已渲染文本`).toBeGreaterThanOrEqual(1);
  expect(metrics.scrollWidth, `${label} 无横向裁切`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollHeight, `${label} 无纵向裁切`).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.textOverflow, `${label} 无省略截断`).not.toBe('ellipsis');
}

async function expectSelectedTabState(page: Page, routeId: string): Promise<void> {
  const result = page.getByTestId('formations-result');
  const selected = result.locator('[role="tab"][aria-selected="true"][tabindex="0"]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute('id', `formation-tab-${routeId}`);
  await expect(selected).toHaveAttribute('aria-controls', `formation-panel-${routeId}`);
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${routeId}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${routeId}`);
}

async function expectCandidateBadgeState(page: Page, candidateSelected: boolean): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0).locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(tabs.nth(1).locator('.formation-candidate-badge')).toHaveCount(1);
  await expect(page.locator('.formation-route-tabs .formation-candidate-badge')).toHaveCount(1);
  await expect(page.getByTestId('formation-route-panel').locator('.formation-candidate-badge')).toHaveCount(candidateSelected ? 1 : 0);
}

async function clickEntityAndBack(page: Page, routeId: string, kind: 'unit' | 'building' | 'tech', id: number, zh: string): Promise<void> {
  const entity = page.locator(`#formation-${routeId}-${kind}-${id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/${kind}/${id}?civ=Shu`);
  await expect(entity).toContainText(zh);
  await entity.click();
  await expect(page).toHaveURL(new RegExp(`#\\/${kind}\\/${id}\\?civ=Shu$`));
  await expect(page.locator(`#${kind} h1`)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(`#${kind} h1`)).toContainText(zh);
  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern(routeId), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
}

async function openSideATechs(page: Page): Promise<void> {
  const details = page.locator('.mix-side.side-a details.mix-techs');
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
}

async function expectFirstRouteCard(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expectSelectedTabState(page, ROUTE_ID);
  await expectCandidateBadgeState(page, false);
  await expect(panel.locator(`#formation-${ROUTE_ID}`)).toHaveText(TITLE);
  await expect(panel.locator('.formation-age-badge')).toContainText('帝王时代');
  await expect(panel.locator('.formation-block').first().locator('> h4')).toHaveText('现在出什么 · 主力兵种');
  await expect(panel.locator('.formation-choice')).toHaveCount(0);
  await expect(panel.locator('.formation-weakness p')).toHaveText(WEAKNESS);
  await expect(panel.locator('#fm-duel')).toHaveCount(0);
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([
    `formation-${ROUTE_ID}-unit-492`,
    `formation-${ROUTE_ID}-unit-546`,
    `formation-${ROUTE_ID}-building-234`,
    `formation-${ROUTE_ID}-tech-1069`,
  ]);
}

async function expectCandidateRouteCard(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expectSelectedTabState(page, CANDIDATE_ROUTE_ID);
  await expectCandidateBadgeState(page, true);
  await expect(panel.locator(`#formation-${CANDIDATE_ROUTE_ID}`)).toHaveText(CANDIDATE_TITLE);
  await expect(panel.locator('.formation-age-badge')).toContainText('帝王时代');
  await expect(panel.locator('.formation-block').first().locator('> h4')).toHaveText('现在出什么 · 必配主力');
  await expect(panel.locator('.formation-choice-title')).toHaveText('择一搭档（按局势选一组，不同时必出）');
  const choices = panel.locator('.formation-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0).locator('.formation-choice-head small')).toHaveText('默认');
  await expect(choices.nth(1).locator('.formation-choice-head small')).toHaveCount(0);
  await expect(panel.locator('.formation-choice-head small')).toHaveCount(1);
  await expect(panel.locator('.formation-weakness p')).toHaveText(CANDIDATE_WEAKNESS);
  await expect(panel.locator('#fm-duel')).toHaveCount(0);
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([
    `formation-${CANDIDATE_ROUTE_ID}-unit-492`,
    `formation-${CANDIDATE_ROUTE_ID}-unit-359`,
    `formation-${CANDIDATE_ROUTE_ID}-unit-1961`,
    `formation-${CANDIDATE_ROUTE_ID}-tech-1070`,
  ]);
}

test('蜀阵容旧锚点单向落地、页末入口回返与双签键盘循环候选标记', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const routeId of [ROUTE_ID, CANDIDATE_ROUTE_ID] as const) {
    await openHash('/about-data', { ready: '#about-data .src-table', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await page.goto(`./#/civ/Shu#formation-${routeId}`);
    await expect(page).toHaveURL(directUrlPattern(routeId));
    const heading = page.locator(`#formation-${routeId}`);
    await expect(heading).toBeVisible({ timeout: 15_000 });
    await expect(heading).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Shu#more', { ready: '[data-testid="civ-tool-formations"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const entry = page.getByTestId('civ-tool-formations');
  await entry.click();
  await expect(page).toHaveURL(/#\/formations\?civ=Shu$/);
  await expect(page.locator('#formation-shu-feudal-archers')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Shu&age=4$/);
  await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-result').getByRole('tab').nth(1).click();
  await expect(page).toHaveURL(tabUrlPattern(CANDIDATE_ROUTE_ID));
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations\?civ=Shu$/, { timeout: 10_000 });
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Shu#more$/, { timeout: 10_000 });
  await expect(entry).toBeFocused({ timeout: 10_000 });

  await openHash('/formations?civ=Shu&age=4', { ready: `#formation-${ROUTE_ID}`, viewport: { width: 390, height: 844 }, theme: 'dark' });
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expectSelectedTabState(page, ROUTE_ID);
  await expectCandidateBadgeState(page, false);
  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern(CANDIDATE_ROUTE_ID));
  await expect(tabs.nth(1)).toBeFocused();
  await expectSelectedTabState(page, CANDIDATE_ROUTE_ID);
  await expectCandidateBadgeState(page, true);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern());
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(tabUrlPattern(CANDIDATE_ROUTE_ID));
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL(tabUrlPattern());
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(tabUrlPattern(CANDIDATE_ROUTE_ID));
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(tabUrlPattern());
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(tabUrlPattern(CANDIDATE_ROUTE_ID));
  await expect(tabs.nth(1)).toBeFocused();
  await expectSelectedTabState(page, CANDIDATE_ROUTE_ID);
  await expectCandidateBadgeState(page, true);
});

test('蜀既有劲弩轻骑路线内容、四项资料回焦与默认双工具参数保持基线', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(ROUTE_URL, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectFirstRouteCard(page);
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  expectFirstProductionParams(queryFromHref(initialActions.production));

  for (const [kind, id, zh] of [
    ['unit', 492, '劲弩手'],
    ['unit', 546, '轻型骑兵'],
    ['building', 234, '警戒箭塔'],
    ['tech', 1069, '弩箭匣'],
  ] as const) {
    await clickEntityAndBack(page, ROUTE_ID, kind, id, zh);
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }
  await expect(page.locator(`#formation-${CANDIDATE_ROUTE_ID}-unit-492`)).toHaveCount(0);

  await openHash(`/formations?civ=Shu&route=${ROUTE_ID}&kind=rush&eg=1`, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectFirstDuelParams(hashParams(page));
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Shu');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '546');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');

  await openHash(`/formations?civ=Shu&route=${ROUTE_ID}`, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectFirstProductionParams(hashParams(page));
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Shu');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '546');
  await expect(page.locator('#production-building-0')).toHaveValue('87');
  await expect(page.locator('#production-building-1')).toHaveValue('101');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
});

test('蜀反骑候选路线资料独立回焦、混编手动盘蛇阵与生产手动换白毦', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(CANDIDATE_ROUTE_URL, { ready: `#formation-${CANDIDATE_ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectCandidateRouteCard(page);
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  expectCandidateProductionParams(queryFromHref(initialActions.production));

  for (const [kind, id, zh] of [
    ['unit', 492, '劲弩手'],
    ['unit', 359, '长戟兵'],
    ['unit', 1961, '精锐白毦兵'],
    ['tech', 1070, '盘蛇阵'],
  ] as const) {
    await clickEntityAndBack(page, CANDIDATE_ROUTE_ID, kind, id, zh);
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }
  await expect(page.locator(`#formation-${ROUTE_ID}-unit-492`)).toHaveCount(0);

  await openHash(`${CANDIDATE_ROUTE_URL}&kind=rush&eg=1`, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  expectCandidateDuelParams(hashParams(page));
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '359');
  await openSideATechs(page);
  const coiledSerpent = page.locator('#mix-a-tech-1070');
  await expect(coiledSerpent).toBeVisible();
  await expect(coiledSerpent).not.toBeChecked();

  await coiledSerpent.click();
  await expect(coiledSerpent).toBeChecked();
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('mixed-result').locator('[data-t="pk-modeled-card"]')).toContainText('相邻额外生命 · 盘蛇阵');
  expect(mixedSide(hashParams(page), 'ma').techs).toContain('1070');

  await coiledSerpent.click();
  await expect(coiledSerpent).not.toBeChecked();
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  expect(mixedSide(hashParams(page), 'ma').techs).not.toContain('1070');

  await page.locator('#mix-a-unit-1').click();
  const mixedPicker = page.getByRole('dialog', { name: 'A 方第 2 行单位', exact: true });
  await mixedPicker.locator('.cp-q').fill('精锐白毦兵');
  await mixedPicker.locator('[role="option"][data-unit="1961"]').click();
  await expect(mixedPicker).toHaveCount(0);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '1961');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  const whiteFeatherSide = mixedSide(hashParams(page), 'ma');
  expect(whiteFeatherSide.rows).toEqual([
    { uid: '492', qty: '15' },
    { uid: '1961', qty: '15' },
  ]);
  expect(whiteFeatherSide.techs).not.toContain('1070');
  await expect(coiledSerpent).not.toBeChecked();

  await coiledSerpent.click();
  await expect(coiledSerpent).toBeChecked();
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('mixed-result').locator('[data-t="pk-modeled-card"]')).toContainText('相邻额外生命 · 盘蛇阵');
  expect(mixedSide(hashParams(page), 'ma').rows).toEqual([
    { uid: '492', qty: '15' },
    { uid: '1961', qty: '15' },
  ]);
  expect(mixedSide(hashParams(page), 'ma').techs).toContain('1070');

  await openHash(CANDIDATE_ROUTE_URL, { ready: `#formation-${CANDIDATE_ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectCandidateProductionParams(hashParams(page));
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-0')).toHaveValue('87');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-count-1')).toHaveValue('1');

  await page.locator('#production-unit-1').click();
  const productionPicker = page.getByRole('dialog', { name: '需求 2 单位', exact: true });
  await productionPicker.locator('.cp-q').fill('精锐白毦兵');
  await productionPicker.locator('[role="option"][data-unit="1961"]').click();
  await expect(productionPicker).toHaveCount(0);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '1961');
  await expect(page.locator('#production-building-1')).toHaveValue('82');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await expect.poll(() => hashParams(page).get('rows')).toBe('492:87:1,1961:82:1');
  expect(hashParams(page).get('techs')).toBe('');

  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern(CANDIDATE_ROUTE_ID), { timeout: 10_000 });
  await expect(page.locator(`#formation-${CANDIDATE_ROUTE_ID}`)).toBeVisible({ timeout: 10_000 });
  const restoredActions = await readActionHrefs(page);
  expect(restoredActions).toEqual(initialActions);
  expect(restoredActions.duel).toBeNull();
  expectCandidateProductionParams(queryFromHref(restoredActions.production));
});

test('蜀反骑候选七档宽度双主题完整排版、零横溢、数字零折行与热区无遮挡', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(CANDIDATE_ROUTE_URL, {
        ready: `#formation-${CANDIDATE_ROUTE_ID}`,
        viewport: { width, height: width <= 480 ? 844 : 900 },
        theme,
        waitFonts: true,
      });
      await expectCandidateRouteCard(page);
      const panel = page.getByTestId('formation-route-panel');
      await expectReadableText(panel.locator(`#formation-${CANDIDATE_ROUTE_ID}`), `${label} 候选标题`);
      await expectReadableText(panel.locator('.formation-weakness p'), `${label} 候选短板`);
      await expectReadableText(panel.locator('#fm-empty-duel-hint'), `${label} 操作提示`);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectUnobscured44Targets(
        page.locator('[data-testid="formations-result"] :is(button, a.formation-action, a.formation-entity)'),
        `${label} 热区无遮挡且不小于 44×44`,
      );
    }
  }
});
