import { ensureBatchUnlocked, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Page } from './fixtures';

const HANDCANNON_ID = 'hindustani-handcannon-hussar';
const CAMEL_GHULAM_ID = 'hindustani-camel-ghulam-field';
const ESCORT_ID = 'hindustani-ghulam-escort';
const ESCORT_ROUTE = `/formations?civ=Hindustanis&route=${ESCORT_ID}`;
const ESCORT_ENEMY_ROUTE = `${ESCORT_ROUTE}&kind=rush&eg=1`;
const ESCORT_URL = new RegExp(`#\\/formations\\?civ=Hindustanis&route=${ESCORT_ID}(?:&unlock=\\d+)?$`);
const ESCORT_ENEMY_URL = new RegExp(`#\\/formations\\?civ=Hindustanis&route=${ESCORT_ID}&kind=rush&eg=1(?:&unlock=\\d+)?$`);
const ESCORT_TAB_URL = new RegExp(`#\\/formations\\?civ=Hindustanis&age=4&route=${ESCORT_ID}(?:&unlock=\\d+)?$`);
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;
const THEMES = ['light', 'dark'] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  {
    id: HANDCANNON_ID,
    title: '火枪手＋翼骑兵＋手推炮',
    age: '帝王时代',
    weakness: '火枪与翼骑同耗食物受经济与金流制约；翼骑前排怕强步兵＋劲弩混编正面绞杀，火枪射速慢须防崩线',
    units: [
      { id: 5, zh: '火枪手' },
      { id: 441, zh: '翼骑兵' },
      { id: 36, zh: '手推炮' },
    ],
    choiceCount: 0,
    defaultCount: 0,
    mainHeading: '现在出什么 · 主力兵种',
  },
  {
    id: CAMEL_GHULAM_ID,
    title: '帝王骆驼兵／精锐古拉姆',
    age: '帝王时代',
    weakness: '精锐古拉姆依赖城堡产能且缺步兵钢甲，忌与冠军剑士等强近战步兵硬拼',
    units: [
      { id: 207, zh: '帝王骆驼兵' },
      { id: 1749, zh: '精锐古拉姆' },
    ],
    choiceCount: 2,
    defaultCount: 1,
    mainHeading: '现在出什么 · 主力兵种（按局势择一，不同时必出）',
  },
  {
    id: ESCORT_ID,
    title: '精锐古拉姆配火枪手或帝王骆驼兵',
    age: '帝王时代',
    weakness: '城堡要能补兵，两路都耗双金。长戟护弓时配火枪，重骑护弓时换帝王骆驼，遇冠军护弓别硬接。',
    units: [
      { id: 1749, zh: '精锐古拉姆' },
      { id: 5, zh: '火枪手' },
      { id: 207, zh: '帝王骆驼兵' },
    ],
    choiceCount: 2,
    defaultCount: 1,
    mainHeading: '现在出什么 · 必配主力',
  },
  {
    id: 'hindustanis-pikeman-trash-zero-gold',
    title: '长枪兵＋翼骑兵／精锐掷矛手',
    age: '帝王时代',
    weakness: '缺长戟与步兵钢甲，首选纯近战怕强弓；免金仅指训练 0 金，升级费另计',
    units: [
      { id: 358, zh: '长枪兵' },
      { id: 441, zh: '翼骑兵' },
      { id: 6, zh: '精锐掷矛手' },
    ],
    choiceCount: 2,
    defaultCount: 1,
    mainHeading: '现在出什么 · 必配主力',
  },
] as const;
type HindustaniRoute = (typeof ROUTES)[number];
const ESCORT = ROUTES[2];

function routeUrl(routeId: string): string {
  return `/formations?civ=Hindustanis&route=${routeId}`;
}

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Hindustanis&route=${routeId}(?:&unlock=\\d+)?$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Hindustanis&age=4&route=${routeId}(?:&unlock=\\d+)?$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectEscortDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Hindustanis');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '1749', qty: '15' },
    { uid: '5', qty: '15' },
  ]);
  for (const excluded of ['36', '441', '207']) expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain(excluded);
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

function expectEscortProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Hindustanis',
    '4',
    '3',
    '1',
    '47',
    '1749:82:1,5:87:1',
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Hindustanis', age: 4, walk: 3, farm: 1, techs: [47] });
  expect(decoded.config.rows).toEqual([
    { unit: 1749, building: 82, count: '1' },
    { unit: 5, building: 87, count: '1' },
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Hindustanis formation production href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, route] of ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
  }
}

async function expectRouteCard(page: Page, route: HindustaniRoute): Promise<void> {
  await expectTabOrder(page);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(page.locator(`#formation-tab-${route.id}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${route.id}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${route.id}`);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText(route.age);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(route.choiceCount);
  const activeUnits = route.id === HANDCANNON_ID ? [...route.units] : route.id === CAMEL_GHULAM_ID ? [route.units[0]] : [route.units[0], route.units[1]];
  if (route.id !== HANDCANNON_ID) {
    await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(choices.nth(0)).toContainText(route.id === CAMEL_GHULAM_ID ? route.units[0].zh : route.units[1].zh);
    await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
    await expect(choices.nth(1)).toContainText(route.id === CAMEL_GHULAM_ID ? route.units[1].zh : route.units[2].zh);
  }
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(activeUnits.map(({ id }) => `formation-${route.id}-roster-unit-${id}`));
  expect(new Set(entityIds).size).toBe(entityIds.length);
  for (const unit of activeUnits) {
    await expect(page.locator(`#formation-${route.id}-roster-unit-${unit.id}`)).toHaveAttribute('href', `#/unit/${unit.id}?civ=Hindustanis`);
    await expect(page.locator(`#formation-${route.id}-roster-unit-${unit.id}`)).toContainText(unit.zh);
  }
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  if (route.id === HANDCANNON_ID) {
    await expect(panel.locator(`#formation-${route.id}-support-tech-507`)).toHaveAttribute('href', '#/tech/507?civ=Hindustanis');
    await expect(panel.locator(`#formation-${route.id}-support-tech-507`)).toContainText('印度火铳');
  }
  const unlockGate = panel.locator('[data-testid="fm-unlock-gate-card"]');
  const unlockGateCount = await unlockGate.count();
  expect(unlockGateCount).toBeLessThanOrEqual(1);
  if (unlockGateCount > 0) await expect(panel.locator('#fm-production-confirm')).toBeDisabled();
}

async function expectReadableCardText(page: Page, route: HindustaniRoute, label: string): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  for (const locator of [panel.locator(`#formation-${route.id}`), panel.locator('.fm-weakness-text')]) {
    const metrics = await locator.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        textOverflow: style.textOverflow,
      };
    });
    expect(metrics.scrollWidth, `${label} 文本无横向裁切`).toBeLessThanOrEqual(metrics.clientWidth + 1);
    expect(metrics.scrollHeight, `${label} 文本无纵向裁切`).toBeLessThanOrEqual(metrics.clientHeight + 1);
    expect(metrics.textOverflow, `${label} 文本无省略`).not.toBe('ellipsis');
  }
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function expectEntityRoundTrip(
  page: Page,
  route: HindustaniRoute,
  unit: { id: number; zh: string },
  useTabUrl = false,
  returnPattern?: RegExp,
): Promise<void> {
  const initialActions = await readActionHrefs(page);
  const entity = page.locator(`#formation-${route.id}-roster-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Hindustanis`);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(unit.zh);
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Hindustanis`);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern ?? (useTabUrl ? tabRoutePattern(route.id) : routePattern(route.id)), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

async function expectInitialEscortMixedRows(page: Page): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Hindustanis');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1749');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '5');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
}

async function replaceSecondRowWithCamel(page: Page): Promise<void> {
  await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '帝王骆驼兵', '207');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1749');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '207');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect
    .poll(() => JSON.parse(hashParams(page).get('ma')!).rows)
    .toEqual([
      { uid: '1749', qty: '15' },
      { uid: '207', qty: '15' },
    ]);
  const sideA = page.locator('.mix-side.side-a');
  const techDetails = sideA.locator('details.mix-techs');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  for (const id of ['211', '212', '219']) {
    await expect(sideA.locator('p.mix-field-error').filter({ hasText: `无效或不再适用的科技：${id}` })).toBeVisible();
  }
  await expect(page.locator('.mix-calculate')).toContainText('配置尚未就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
}

async function expectRecoveredCamelRows(page: Page): Promise<void> {
  await expect(page.locator('.mix-calculate')).toContainText('双方配置已就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1749');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '207');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
}

test('印度斯坦四锚点单向落地、中性入口、四签顺序与四张卡默认标记数量', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Hindustanis#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Hindustanis#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Hindustanis$/);
  await expect(page.locator('#formation-hindustanis-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Hindustanis&age=4(?:&unlock=\d+)?$/);
  await expect(page.locator(`#formation-${HANDCANNON_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectRouteCard(page, ROUTES[0]);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabRoutePattern(CAMEL_GHULAM_ID));
  await expectRouteCard(page, ROUTES[1]);
  await tabs.nth(2).click();
  await expect(page).toHaveURL(ESCORT_TAB_URL);
  await expectRouteCard(page, ESCORT);
  await expect(ESCORT.weakness).toHaveLength(43);
  await tabs.nth(3).click();
  await expect(page).toHaveURL(tabRoutePattern(ROUTES[3].id));
  await expectRouteCard(page, ROUTES[3]);
});

test('印度斯坦跨卡同名单位资料后退均精准回焦本卡实体且动作链接无污染', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  const viewport = { width: 1280, height: 900 };
  await openHash(routeUrl(HANDCANNON_ID), { ready: `#formation-${HANDCANNON_ID}`, viewport, theme: 'light' });
  await expectRouteCard(page, ROUTES[0]);
  await expectEntityRoundTrip(page, ROUTES[0], { id: 5, zh: '火枪手' });

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expectRouteCard(page, ROUTES[1]);
  await expectEntityRoundTrip(page, ROUTES[1], { id: 207, zh: '帝王骆驼兵' }, true);
  await expect(page.locator(`#formation-${CAMEL_GHULAM_ID}-roster-unit-1749`)).toHaveCount(0);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=1749/);
  await expectEntityRoundTrip(
    page,
    ROUTES[1],
    { id: 1749, zh: '精锐古拉姆' },
    true,
    new RegExp(`#\\/formations\\?civ=Hindustanis&age=4&route=${CAMEL_GHULAM_ID}&pick=1749$`),
  );
  await page.getByTestId('fm-choice-0').click();
  await expect(page).not.toHaveURL(/pick=/);

  await tabs.nth(2).click();
  await expectRouteCard(page, ESCORT);
  for (const unit of [
    { id: 1749, zh: '精锐古拉姆' },
    { id: 5, zh: '火枪手' },
  ] as const) {
    await expectEntityRoundTrip(page, ESCORT, unit, true);
    await tabs.nth(2).click();
    await expectRouteCard(page, ESCORT);
  }
  await expect(page.locator(`#formation-${ESCORT_ID}-roster-unit-207`)).toHaveCount(0);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=207/);
  await expectEntityRoundTrip(
    page,
    ESCORT,
    { id: 207, zh: '帝王骆驼兵' },
    true,
    new RegExp(`#\\/formations\\?civ=Hindustanis&age=4&route=${ESCORT_ID}&pick=207$`),
  );
});

test('印度斯坦混编 PK 手换帝王骆驼后逐项移除失效科技恢复并可重算', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(ESCORT_ENEMY_ROUTE, { ready: '[data-testid="fm-unlock-gate-card"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await ensureBatchUnlocked(page);
  await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectEscortDuelQuery(queryFromHref(initialActions.duel!));
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectEscortDuelQuery(hashParams(page));
  await expectInitialEscortMixedRows(page);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  const sideA = page.locator('.mix-side.side-a');
  await sideA.getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => (JSON.parse(hashParams(page).get('ma')!).techs as string[]).includes('219')).toBe(true);
  await replaceSecondRowWithCamel(page);
  const techDetails = sideA.locator('details.mix-techs');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  for (const id of ['211', '212', '219']) {
    const invalid = sideA.locator('p.mix-field-error').filter({ hasText: `无效或不再适用的科技：${id}` });
    await expect(invalid).toHaveCount(1);
    await invalid.getByRole('button', { name: '移除此科技', exact: true }).click();
  }
  await expect(sideA.locator('p.mix-field-error').filter({ hasText: '无效或不再适用的科技' })).toHaveCount(0);
  await expectRecoveredCamelRows(page);
  expect([...(JSON.parse(hashParams(page).get('ma')!).techs as string[])].sort((a, b) => Number(a) - Number(b))).toEqual([
    '67',
    '68',
    '74',
    '75',
    '76',
    '215',
    '507',
    '602',
  ]);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1749');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '207');
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(ESCORT_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('印度斯坦混编 PK 手换帝王骆驼后按当前时代科技一键恢复并可重算', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(ESCORT_ENEMY_ROUTE, { ready: '[data-testid="fm-unlock-gate-card"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await ensureBatchUnlocked(page);
  await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
  const initialActions = await readActionHrefs(page);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectEscortDuelQuery(hashParams(page));
  await expectInitialEscortMixedRows(page);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  const sideA = page.locator('.mix-side.side-a');
  await sideA.getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => (JSON.parse(hashParams(page).get('ma')!).techs as string[]).includes('219')).toBe(true);
  await replaceSecondRowWithCamel(page);
  await sideA.getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expectRecoveredCamelRows(page);
  const techs = JSON.parse(hashParams(page).get('ma')!).techs as string[];
  for (const required of ['39', '80', '81', '82', '435']) expect(techs).toContain(required);
  for (const removed of ['211', '212', '219']) expect(techs).not.toContain(removed);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
  expect(JSON.parse(hashParams(page).get('ma')!).rows).toEqual([
    { uid: '1749', qty: '15' },
    { uid: '207', qty: '15' },
  ]);
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(ESCORT_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('印度斯坦持续生产带入化学两行、手换帝王骆驼自动切马厩且回退不污染', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(ESCORT_ROUTE, { ready: `#formation-${ESCORT_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectEscortProductionQuery(queryFromHref(initialActions.production));
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectEscortProductionQuery(hashParams(page));
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1749');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '5');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await expect(page.locator('#production-count-1')).toHaveValue('1');

  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '帝王骆驼兵', '207');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1749');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '207');
  await expect(page.locator('#production-building-1')).toHaveValue('101');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await expect.poll(() => hashParams(page).get('rows')).toBe('1749:82:1,207:101:1');
  expect(hashParams(page).get('techs')).toBe('47');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(ESCORT_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectEscortProductionQuery(hashParams(page));
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '5');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
});

test.describe('印度斯坦阵容读取失败恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('拦截阵容分包后显示真实共享错误态并重试恢复第三卡', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    let failModule = true;
    await page.route(/\/assets\/civFormations-[^/]+\.js(?:\?.*)?$/, (route) => {
      if (failModule) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash(ESCORT_ROUTE, { ready: '[data-testid="formations-error"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expect(page.getByTestId('formations-error')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('formations-error')).toContainText('配兵建议加载失败');
    await expect(page.getByTestId('formations-error')).toContainText('已保留印度斯坦、封建时代和所选路线。');
    failModule = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator(`#formation-${ESCORT_ID}`)).toBeVisible({ timeout: 15_000 });
    await expectRouteCard(page, ESCORT);
    await page.unrouteAll({ behavior: 'wait' });
  });
});

test('印度斯坦四卡七组断点浅深主题完整排版、零横溢、数字零折行与热区无遮挡', async ({ page, openHash }) => {
  test.setTimeout(600_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of THEMES) {
      for (const route of ROUTES) {
        const label = `${width}px ${theme} ${route.id}`;
        await openHash(routeUrl(route.id), {
          ready: `#formation-${route.id}`,
          viewport: { width, height: width <= 480 ? 844 : 900 },
          theme,
          waitFonts: true,
        });
        await expectRouteCard(page, route);
        await expectReadableCardText(page, route, label);
        await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
        await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
        await expectUnobscured44Targets(
          page.locator('[data-testid="formations-result"] :is(button, a.fm-btn, a.fm-roster-unit-link)'),
          `${label} 热区无遮挡且不小于 44×44`,
        );
      }
    }
  }
});
