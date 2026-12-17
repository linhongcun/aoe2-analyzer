import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Locator, type Page } from './fixtures';

const ROUTE_ID = 'shu-crossbow-arbalester';
const ANTI_ROUTE_ID = 'shu-arbalester-anti-cavalry';
const ROUTE_URL = `/formations?civ=Shu&route=${ROUTE_ID}`;
const ANTI_ROUTE_URL = `/formations?civ=Shu&route=${ANTI_ROUTE_ID}`;
const LOW_ROUTE_ID = 'shu-halberdier-skirmisher-zero-gold';
const TITLE = '已有步弓转劲弩（可配警戒箭塔＋轻型骑兵）';
const ANTI_TITLE = '已有步弓升劲弩，长戟兵或精锐白毦兵护弓';
const LOW_TITLE = '盘蛇长戟兵＋精锐掷矛手';
const WEAKNESS = '无步弓不强转。轻骑追击，警戒箭塔守点。缺铸铁、鼓风炉和血统。弩箭匣占城堡研究，不享弓科折扣，在此强化劲弩、不强化塔。';
const ANTI_WEAKNESS = '重骑压线，先用兵营长戟护弓。城堡有空且金够再换白毦。盘蛇阵须在城堡研究，长戟与白毦靠近同类或彼此才加生命。';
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

function expectAntiDuelParams(params: URLSearchParams): void {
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

function expectAntiProductionParams(params: URLSearchParams): void {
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

async function expectImperialTabState(page: Page, selectedId: string): Promise<void> {
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, title] of [ANTI_TITLE, TITLE, LOW_TITLE].entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(title);
  }
  await expect(page.locator(`#formation-tab-${selectedId}`)).toHaveAttribute('aria-selected', 'true');
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${selectedId}`);
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${selectedId}`);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(page.locator('[data-testid^="fm-open-candidate-"]')).toHaveCount(0);
  await expect(page.getByTestId('fm-back-to-formal-route')).toHaveCount(0);
}

async function clickEntityAndBack(
  page: Page,
  routeId: string,
  kind: 'unit' | 'building' | 'tech',
  id: number,
  zh: string,
  returnPattern: RegExp = directUrlPattern(routeId),
): Promise<void> {
  const scopedKind = kind === 'unit' ? 'roster-unit' : `support-${kind}`;
  const entity = page.locator(`#formation-${routeId}-${scopedKind}-${id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/${kind}/${id}?civ=Shu`);
  await expect(entity).toContainText(zh);
  await entity.click();
  await expect(page).toHaveURL(new RegExp(`#\\/${kind}\\/${id}\\?civ=Shu$`));
  await expect(page.locator(`#${kind} h1`)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(`#${kind} h1`)).toContainText(zh);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern, { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
}

async function openSideATechs(page: Page): Promise<void> {
  const details = page.locator('.mix-side.side-a details.mix-techs');
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
}

async function expectFirstRouteCard(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expectImperialTabState(page, ROUTE_ID);
  await expect(panel.locator(`#formation-${ROUTE_ID}`)).toHaveText(TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${ROUTE_ID}-roster-unit-492`, `formation-${ROUTE_ID}-roster-unit-546`]);
  await expect(panel.locator(`#formation-${ROUTE_ID}-support-building-234`)).toHaveAttribute('href', '#/building/234?civ=Shu');
  await expect(panel.locator(`#formation-${ROUTE_ID}-support-tech-1069`)).toHaveAttribute('href', '#/tech/1069?civ=Shu');
}

async function expectAntiRouteCard(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expectImperialTabState(page, ANTI_ROUTE_ID);
  await expect(panel.locator(`#formation-${ANTI_ROUTE_ID}`)).toHaveText(ANTI_TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(ANTI_WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${ANTI_ROUTE_ID}-roster-unit-492`, `formation-${ANTI_ROUTE_ID}-roster-unit-359`]);
  await expect(panel.locator(`#formation-${ANTI_ROUTE_ID}-support-tech-1070`)).toHaveAttribute('href', '#/tech/1070?civ=Shu');
}

test('蜀阵容旧锚点单向落地、页末入口回返、三签顺序与键盘循环', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  for (const routeId of [ANTI_ROUTE_ID, ROUTE_ID, LOW_ROUTE_ID] as const) {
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
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Shu&age=4$/);
  await expect(page.locator(`#formation-${ANTI_ROUTE_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectImperialTabState(page, ANTI_ROUTE_ID);
  await expect(page.getByTestId('fm-tier-card-high')).toContainText('劲弩手＋精锐白毦兵');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText(LOW_TITLE);

  await page.locator(`#formation-tab-${ROUTE_ID}`).click();
  await expect(page).toHaveURL(tabUrlPattern(ROUTE_ID));
  await expectImperialTabState(page, ROUTE_ID);
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations\?civ=Shu$/, { timeout: 10_000 });
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Shu#more$/, { timeout: 10_000 });
  await expect(entry).toBeFocused({ timeout: 10_000 });

  await openHash('/formations?civ=Shu&age=4', { ready: `#formation-${ANTI_ROUTE_ID}`, viewport: { width: 390, height: 844 }, theme: 'dark' });
  await expectImperialTabState(page, ANTI_ROUTE_ID);
  const antiTab = page.locator(`#formation-tab-${ANTI_ROUTE_ID}`);
  await antiTab.focus();
  await page.keyboard.press('ArrowRight');
  await expectImperialTabState(page, ROUTE_ID);
  await page.keyboard.press('ArrowRight');
  await expectImperialTabState(page, LOW_ROUTE_ID);
  await expect(page.locator(`#formation-${LOW_ROUTE_ID}`)).toHaveText(LOW_TITLE);
  await expect(page.locator(`#formation-${LOW_ROUTE_ID}-support-tech-1070`)).toContainText('盘蛇阵');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await page.keyboard.press('ArrowLeft');
  await expectImperialTabState(page, ROUTE_ID);
  await page.keyboard.press('Home');
  await expectImperialTabState(page, ANTI_ROUTE_ID);
  await page.keyboard.press('End');
  await expectImperialTabState(page, LOW_ROUTE_ID);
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
  await expect(page.locator(`#formation-${ANTI_ROUTE_ID}-roster-unit-492`)).toHaveCount(0);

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

test('蜀反骑正式路线资料独立回焦、混编手动盘蛇阵与生产手动换白毦', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(ANTI_ROUTE_URL, { ready: `#formation-${ANTI_ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectAntiRouteCard(page);
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  expectAntiProductionParams(queryFromHref(initialActions.production));

  for (const [kind, id, zh] of [
    ['unit', 492, '劲弩手'],
    ['unit', 359, '长戟兵'],
    ['tech', 1070, '盘蛇阵'],
  ] as const) {
    await clickEntityAndBack(page, ANTI_ROUTE_ID, kind, id, zh);
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }
  await expect(page.locator(`#formation-${ROUTE_ID}-roster-unit-492`)).toHaveCount(0);

  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=1961/);
  await clickEntityAndBack(page, ANTI_ROUTE_ID, 'unit', 1961, '精锐白毦兵', new RegExp(`#\\/formations\\?civ=Shu&age=4&route=${ANTI_ROUTE_ID}&pick=1961$`));
  await page.getByTestId('fm-choice-0').click();
  await expect(page).not.toHaveURL(/pick=/);
  expect(await readActionHrefs(page)).toEqual(initialActions);

  await openHash(`${ANTI_ROUTE_URL}&kind=rush&eg=1`, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  expectAntiDuelParams(hashParams(page));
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

  await openHash(ANTI_ROUTE_URL, { ready: `#formation-${ANTI_ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectAntiProductionParams(hashParams(page));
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
  await expect(page).toHaveURL(directUrlPattern(ANTI_ROUTE_ID), { timeout: 10_000 });
  await expect(page.locator(`#formation-${ANTI_ROUTE_ID}`)).toBeVisible({ timeout: 10_000 });
  const restoredActions = await readActionHrefs(page);
  expect(restoredActions).toEqual(initialActions);
  expect(restoredActions.duel).toBeNull();
  expectAntiProductionParams(queryFromHref(restoredActions.production));
});

test('蜀反骑正式路线七档宽度双主题完整排版、零横溢、数字零折行与热区无遮挡', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(ANTI_ROUTE_URL, {
        ready: `#formation-${ANTI_ROUTE_ID}`,
        viewport: { width, height: width <= 480 ? 844 : 900 },
        theme,
        waitFonts: true,
      });
      await expectAntiRouteCard(page);
      const panel = page.getByTestId('formation-route-panel');
      await expectReadableText(panel.locator(`#formation-${ANTI_ROUTE_ID}`), `${label} 反骑标题`);
      await expectReadableText(panel.locator('.fm-weakness-text'), `${label} 反骑短板`);
      await expectReadableText(panel.locator('#fm-empty-duel-hint'), `${label} 操作提示`);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectUnobscured44Targets(
        page.locator('[data-testid="formations-result"] :is(button, a.fm-btn, a.fm-roster-unit-link)'),
        `${label} 热区无遮挡且不小于 44×44`,
      );
    }
  }
});
