import { ensureBatchUnlocked, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

const FIRST_ID = 'persian-savar-crossbow-bombard';
const CASTLE_ID = 'persians-castle-parthian-cav-archer';
const HIGH_ID = 'persians-savar-handcannon';
const LOW_ID = 'persians-halberdier-crossbow-zero-gold';
const FIRST_TITLE = '萨瓦尔＋弩手＋手推炮';
const CASTLE_TITLE = '提前帕提亚骑射手（帝王转萨瓦尔＋免金弩）';
const HIGH_TITLE = '萨瓦尔＋火枪手';
const LOW_TITLE = '长戟兵＋免金弩手';
const LOW_WEAKNESS = '打高远甲刮痧且木负荷高；免金仅指训练 0 金，升级与特科费另计';
const ROUTE_IDS = [FIRST_ID, CASTLE_ID, HIGH_ID, LOW_ID] as const;
const viewport = { width: 1280, height: 900 };

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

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

function decodeProduction(search: string): DecodedProduction {
  const output = execFileSync(
    process.execPath,
    [join(REPO_ROOT, 'node_modules/vite-node/vite-node.mjs'), join(REPO_ROOT, 'tests/e2e/helpers/decodeProductionCli.ts'), search],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  return JSON.parse(output) as DecodedProduction;
}

function directRoute(id: string): string {
  return `/formations?civ=Persians&route=${id}`;
}

function directUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Persians&route=${id}(?:&unlock=\\d+)?$`);
}

function tabUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Persians&age=4&route=${id}(?:&unlock=\\d+)?$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

const enemyRoute = (id: string) => `/formations?civ=Persians&route=${id}&kind=rush&eg=1`;
const enemyUrl = (id: string) => new RegExp(`#\\/formations\\?civ=Persians&route=${id}&kind=rush&eg=1$`);
function expectDuelQuery(params: URLSearchParams, firstRoute: boolean): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Persians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(
    firstRoute
      ? [
          { uid: '1813', qty: '14' },
          { uid: '24', qty: '14' },
          { uid: '36', qty: '2' },
        ]
      : [
          { uid: '359', qty: '15' },
          { uid: '24', qty: '15' },
        ],
  );
  expect(decoded.input.a.techs).not.toContain('488');
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] });
}

function expectProductionQuery(params: URLSearchParams, firstRoute: boolean): void {
  expect(params.get('civ')).toBe('Persians');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe(firstRoute ? '47' : '');
  expect(params.get('rows')).toBe(firstRoute ? '1813:101:1,24:87:1,36:49:1' : '359:12:1,24:87:1');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.rows).toEqual(
    firstRoute
      ? [
          { unit: 1813, building: 101, count: '1' },
          { unit: 24, building: 87, count: '1' },
          { unit: 36, building: 49, count: '1' },
        ]
      : [
          { unit: 359, building: 12, count: '1' },
          { unit: 24, building: 87, count: '1' },
        ],
  );
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Persians formation production href');
  return { duel, production };
}

async function openSideATechs(page: Page): Promise<void> {
  const details = page.locator('.mix-side.side-a details.mix-techs');
  if ((await details.count()) && !(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
}

async function pickUnit(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function rowCost(page: Page, index: number): Promise<Record<string, string>> {
  const entries = await page
    .getByTestId('production-row')
    .nth(index)
    .locator('.production-line-result > div')
    .first()
    .locator('.res')
    .evaluateAll((els) => els.map((el) => ({ name: el.querySelector('img')?.getAttribute('title') ?? '', value: (el.textContent ?? '').trim() })));
  return Object.fromEntries(entries.map((entry) => [entry.name, entry.value]));
}

async function rowSpendText(page: Page, index: number): Promise<string> {
  return (await page.getByTestId('production-row').nth(index).locator('.production-spend-list').innerText()).replace(/\s+/g, ' ');
}

async function mixedCombatSnapshot(page: Page): Promise<string[]> {
  return page
    .locator('[data-testid^="mix-a-row-"]')
    .evaluateAll((rows) =>
      rows.map((row) => [...row.querySelectorAll('.mix-stats')].map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()).join('|')),
    );
}

const mixedATechs = (page: Page) => decodeMixedDuel(hashParams(page)).input.a.techs;

async function expectImperialTabState(page: Page, selectedId: string): Promise<void> {
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, title] of [FIRST_TITLE, HIGH_TITLE, LOW_TITLE].entries()) {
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

test('波斯四路线旧锚点单向落地、封建默认入口、帝王三签与化学解锁', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const id of ROUTE_IDS) {
    await openHash('/about-data', { ready: 'main', viewport });
    await page.goto(`./#/civ/Persians#formation-${id}`);
    await expect(page).toHaveURL(directUrl(id));
    await expect(page.locator(`#formation-${id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Persians#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Persians$/);
  await expect(page.locator('#formation-persians-feudal-scouts')).toBeVisible();

  await openHash(directRoute(FIRST_ID), { ready: `#formation-${FIRST_ID}`, viewport });
  await expectImperialTabState(page, FIRST_ID);
  await expect(page.locator(`#formation-${FIRST_ID}`)).toHaveText(FIRST_TITLE);
  await expect(page.locator(`#formation-${FIRST_ID}-support-tech-488`)).toContainText('波斯步弓手');
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabUrl(HIGH_ID));
  await expectImperialTabState(page, HIGH_ID);
  await expect(page.locator(`#formation-${HIGH_ID}`)).toHaveText(HIGH_TITLE);
  await expect(page.getByTestId('fm-unlock-gate-card')).toBeVisible();
  await ensureBatchUnlocked(page);
  await expect(page.getByTestId('fm-roster-qty-1813')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-5')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,875 金');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');

  await tabs.nth(2).click();
  await expect(page).toHaveURL(tabUrl(LOW_ID));
  expect(page.url()).not.toContain('unlock=');
  await expectImperialTabState(page, LOW_ID);
  await expect(page.locator(`#formation-${LOW_ID}`)).toHaveText(LOW_TITLE);
  await expect(page.locator(`#formation-${LOW_ID}-support-tech-488`)).toContainText('波斯步弓手');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('675 金');
  await page.getByTestId('fm-cost-tech-488').click();
  await expect(page).toHaveURL(/ctech=488/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');

  await openHash(directRoute(CASTLE_ID), { ready: `#formation-${CASTLE_ID}`, viewport });
  await expect(page.getByTestId('formations-result').getByRole('tab')).toHaveCount(0);
  await expect(page.locator(`#formation-${CASTLE_ID}`)).toHaveText(CASTLE_TITLE);
  await expect(page.locator('[aria-current="step"]')).toContainText('城堡时代');
});

test('波斯三档共现弩手、萨瓦尔与火枪手独立回焦且恢复滚位', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const [routeId, otherRouteId, unitId, zh] of [
    [FIRST_ID, LOW_ID, 24, '弩手'],
    [FIRST_ID, HIGH_ID, 1813, '萨瓦尔'],
    [LOW_ID, FIRST_ID, 24, '弩手'],
    [HIGH_ID, FIRST_ID, 1813, '萨瓦尔'],
    [HIGH_ID, FIRST_ID, 5, '火枪手'],
  ] as const) {
    await openHash(directRoute(routeId), { ready: `#formation-${routeId}`, viewport });
    const entity = page.locator(`#formation-${routeId}-roster-unit-${unitId}`);
    await expect(entity).toHaveCount(1);
    await expect(entity).toContainText(zh);
    await entity.scrollIntoViewIfNeeded();
    const scrollY = await page.evaluate(() => window.scrollY);
    await entity.click();
    await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).hash).toBe(`#/unit/${unitId}?civ=Persians`);
    await page.goBack();
    await expect(page).toHaveURL(directUrl(routeId));
    await expect(entity).toBeFocused({ timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);
    await expect(page.locator(`#formation-${otherRouteId}-roster-unit-${unitId}`)).toHaveCount(0);
  }
});

test('波斯零金双工具默认带入、波斯步弓手手动支点与萨瓦尔火枪替换不污染返回链接', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(enemyRoute(LOW_ID), { ready: '#fm-duel', viewport });
  await expect(page.locator('[data-testid="fm-unlock-gate-card"]')).toHaveCount(0);
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectDuelQuery(queryFromHref(initialActions.duel!), false);
  expectProductionQuery(queryFromHref(initialActions.production), false);

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectDuelQuery(hashParams(page), false);
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Persians');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '24');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await openSideATechs(page);
  const kamandaran = page.locator('#mix-a-tech-488');
  await expect(kamandaran).toBeVisible();
  await expect(kamandaran).not.toBeChecked();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  const readCombatResult = async () => {
    const head = (await page.locator('[data-testid="mixed-result"] [data-t="duel-outcome-head"]').innerText()).replace(/\s+/g, ' ').trim();
    const armies = await page
      .locator('[data-testid="mixed-result"] .mix-army-result')
      .evaluateAll((els) => els.map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()));
    return { head, armies };
  };
  const outcomeBefore = await readCombatResult();
  const before = await mixedCombatSnapshot(page);
  await kamandaran.check();
  await expect.poll(() => mixedATechs(page)).toContain('488');
  expect(await mixedCombatSnapshot(page)).toEqual(before);
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  expect(await readCombatResult()).toEqual(outcomeBefore);
  await expect(page.locator('[data-t="duel-final-lost-a"]')).toContainText('300（175 食 · 125 木）');
  await kamandaran.uncheck();
  await expect.poll(() => mixedATechs(page)).not.toContain('488');
  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => mixedATechs(page)).toContain('488');
  await page.goBack();
  await expect(page).toHaveURL(enemyUrl(LOW_ID));

  const switchToSecondGroup = async () => {
    await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
    await expect.poll(() => mixedATechs(page).includes('200')).toBe(true);
    await pickUnit(page, '#mix-a-unit-0', 'A 方第 1 行单位', '萨瓦尔', '1813');
    await pickUnit(page, '#mix-a-unit-1', 'A 方第 2 行单位', '火枪手', '5');
    await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1813');
    await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '5');
    expect(decodeMixedDuel(hashParams(page)).input.a.rows).toEqual([
      { uid: '1813', qty: '15' },
      { uid: '5', qty: '15' },
    ]);
    const removals = page.locator('.mix-side.side-a .mix-field-error button').filter({ hasText: '移除此科技' });
    await expect.poll(() => removals.count()).toBeGreaterThan(0);
    await expect(page.getByRole('heading', { name: '请修正配置后再计算', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
    return removals;
  };

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectDuelQuery(hashParams(page), false);
  await openSideATechs(page);
  await switchToSecondGroup();
  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect(page.locator('.mix-side.side-a .mix-field-error button').filter({ hasText: '移除此科技' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '请修正配置后再计算', exact: true })).toHaveCount(0);
  await expect(page.locator('.mix-calculate')).toContainText('双方配置已就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  expect(decodeMixedDuel(hashParams(page)).input.a.rows).toEqual([
    { uid: '1813', qty: '15' },
    { uid: '5', qty: '15' },
  ]);
  const presetTechs = mixedATechs(page);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });

  await page.goBack();
  await expect(page).toHaveURL(enemyUrl(LOW_ID));
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectDuelQuery(hashParams(page), false);
  await openSideATechs(page);
  const removals = await switchToSecondGroup();
  while ((await removals.count()) > 0) await removals.first().click();
  const retainedTechs = mixedATechs(page);
  expect(retainedTechs).not.toEqual(presetTechs);
  await expect(page.locator('.mix-calculate')).toContainText('双方配置已就绪');
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();
  expect(decodeMixedDuel(hashParams(page)).input.a.rows).toEqual([
    { uid: '1813', qty: '15' },
    { uid: '5', qty: '15' },
  ]);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });

  await page.goBack();
  await expect(page).toHaveURL(enemyUrl(LOW_ID));
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectDuelQuery(hashParams(page), false);
  await page.goBack();
  await expect(page).toHaveURL(enemyUrl(LOW_ID));

  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectProductionQuery(hashParams(page), false);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '24');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  expect(await rowCost(page, 1)).toEqual({ 黄金: '45', 木材: '25' });
  expect(await rowSpendText(page, 1)).toContain('55.56 木材');
  expect(await rowSpendText(page, 1)).toContain('100 黄金');

  const productionKamandaran = page.locator('input[aria-label="波斯步弓手"]');
  await productionKamandaran.check();
  await expect.poll(() => hashParams(page).get('techs')).toBe('488');
  expect(await rowCost(page, 1)).toEqual({ 木材: '50' });
  expect(await rowSpendText(page, 1)).toContain('111.11 木材');
  expect(await rowSpendText(page, 1)).not.toContain('黄金');
  await productionKamandaran.uncheck();
  await expect.poll(() => hashParams(page).get('techs')).toBe('');
  expect(await rowCost(page, 1)).toEqual({ 黄金: '45', 木材: '25' });
  expect(await rowSpendText(page, 1)).toContain('55.56 木材');
  expect(await rowSpendText(page, 1)).toContain('100 黄金');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-count-1')).toHaveValue('1');

  const expectHandCannonHidden = async () => {
    await page.locator('#production-unit-1').click();
    const dialog = page.getByRole('dialog', { name: '需求 2 单位', exact: true });
    await expect(dialog).toBeVisible();
    await dialog.locator('.cp-q').fill('火枪手');
    await expect(dialog.locator('[role="option"][data-unit="5"]')).toHaveCount(0);
    await expect(dialog).toContainText('没有找到匹配');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  };
  await expectHandCannonHidden();
  await productionKamandaran.check();
  await expect.poll(() => hashParams(page).get('techs')).toBe('488');
  await expectHandCannonHidden();
  await productionKamandaran.uncheck();
  await expect.poll(() => hashParams(page).get('techs')).toBe('');

  await page.locator('input[aria-label="化学"]').check();
  await pickUnit(page, '#production-unit-0', '需求 1 单位', '萨瓦尔', '1813');
  await pickUnit(page, '#production-unit-1', '需求 2 单位', '火枪手', '5');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1813');
  await expect(page.locator('#production-building-0')).toHaveValue('101');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '5');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await expect(page.locator('#production-unit-2')).toHaveCount(0);
  await expect.poll(() => hashParams(page).get('rows')).toBe('1813:101:1,5:87:1');
  expect(hashParams(page).get('techs')).toBe('47');

  await page.goBack();
  await expect(page).toHaveURL(enemyUrl(LOW_ID));
  expect(await readActionHrefs(page)).toEqual(initialActions);
  expectProductionQuery(queryFromHref((await readActionHrefs(page)).production), false);
});

test('波斯原攻城路线生产回归与零金路线双宽双主题完整排版', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(enemyRoute(FIRST_ID), { ready: '[data-testid="fm-unlock-gate-card"]', viewport });
  await ensureBatchUnlocked(page);
  await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
  const actions = await readActionHrefs(page);
  expect(actions.duel).toBeTruthy();
  expectDuelQuery(queryFromHref(actions.duel!), true);
  expectProductionQuery(queryFromHref(actions.production), true);
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(directRoute(LOW_ID), { ready: `#formation-${LOW_ID}`, viewport: { width, height }, theme, waitFonts: true });
      await expect(page.locator('.fm-weakness-text')).toHaveText(LOW_WEAKNESS);
      await expect(page.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 波斯阵容页无横向溢出`);
    }
  }
});
