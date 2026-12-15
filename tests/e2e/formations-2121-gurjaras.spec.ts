import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';
import { expectCandidateSwitchState, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const HUSSAR_ID = 'gurjaras-hussar-elephant-archer';
const CHAKRAM_ID = 'gurjaras-camel-chakram';
const CANDIDATE_ID = 'gurjaras-camel-elephant-archer';
const HUSSAR_TITLE = '刹帝利折价翼骑兵＋边防部队精锐骑象射手';
const CHAKRAM_TITLE = '重装骆驼兵＋精锐飞轮刃投掷手';
const CANDIDATE_TITLE = '重装骆驼兵替翼骑护卫精锐骑象射手';
const CANDIDATE_WEAKNESS = '重骑反复穿线且黄金充足才换双金。刹帝利和边防部队须在城堡分别研究。续产另勾刹帝利，只减食不减金。';
const ROUTE_IDS = [HUSSAR_ID, CHAKRAM_ID, CANDIDATE_ID] as const;
const TITLES = [HUSSAR_TITLE, CHAKRAM_TITLE, CANDIDATE_TITLE] as const;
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
  return `/formations?civ=Gurjaras&route=${id}`;
}

function enemyRoute(id: string): string {
  return `/formations?civ=Gurjaras&route=${id}&kind=rush&eg=1`;
}

function enemyUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Gurjaras&route=${id}&kind=rush&eg=1$`);
}

function directUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Gurjaras&route=${id}$`);
}

function tabUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Gurjaras&age=4&route=${id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectGurjarasDuelQuery(params: URLSearchParams, firstRoute: boolean): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({
    civ: 'Gurjaras',
    age: '4',
    techs: [],
    rows: firstRoute
      ? [
          { uid: '441', qty: '15' },
          { uid: '875', qty: '15' },
        ]
      : [
          { uid: '330', qty: '15' },
          { uid: '875', qty: '15' },
        ],
  });
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] });
}

function expectChakramDuelQuery(params: URLSearchParams): void {
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({
    civ: 'Gurjaras',
    age: '4',
    techs: [],
    rows: [
      { uid: '330', qty: '15' },
      { uid: '1743', qty: '15' },
    ],
  });
}

function expectGurjarasProductionQuery(params: URLSearchParams, firstRoute: boolean): void {
  expect(params.get('civ')).toBe('Gurjaras');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  expect(params.get('rows')).toBe(firstRoute ? '441:101:1,875:87:1' : '330:101:1,875:87:1');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Gurjaras', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(
    firstRoute
      ? [
          { unit: 441, building: 101, count: '1' },
          { unit: 875, building: 87, count: '1' },
        ]
      : [
          { unit: 330, building: 101, count: '1' },
          { unit: 875, building: 87, count: '1' },
        ],
  );
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Gurjaras formation production href');
  return { duel, production };
}

async function openSideATechs(page: Page): Promise<void> {
  const details = page.locator('.mix-side.side-a details.mix-techs');
  if ((await details.count()) && !(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
}

async function meleeArmors(page: Page): Promise<string[]> {
  return page.locator('[data-testid^="mix-a-row-"]').evaluateAll((rows) =>
    rows.map((row) => {
      const stat = [...row.querySelectorAll('.mix-stats > div')].find((el) => el.querySelector('dt')?.textContent?.trim() === '护甲（近战 / 穿刺）');
      return stat?.querySelector('dd')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    }),
  );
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

test('瞿折罗三路线旧锚点单向落地、中性入口、候选按钮分流与共现单位独立回焦', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const id of ROUTE_IDS) {
    await openHash('/about-data', { ready: 'main', viewport });
    await page.goto(`./#/civ/Gurjaras#formation-${id}`);
    await expect(page).toHaveURL(directUrl(id));
    await expect(page.locator(`#formation-${id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Gurjaras#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Gurjaras$/);
  await expect(page.locator('#formation-gurjaras-feudal-camel-scout')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Gurjaras&age=4$/);
  await expect(page.locator(`#formation-${HUSSAR_ID}`)).toBeVisible();
  await expectCandidateSwitchState(page, CANDIDATE_ID, false);

  await openHash(directRoute(CANDIDATE_ID), { ready: `#formation-${CANDIDATE_ID}`, viewport });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  for (const [index, title] of TITLES.slice(0, 2).entries()) await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(title);
  await expectCandidateSwitchState(page, CANDIDATE_ID, true);
  await expect(page.locator(`#formation-${CANDIDATE_ID}`)).toHaveText(CANDIDATE_TITLE);
  await expect(page.locator('.fm-weakness-text')).toHaveText(CANDIDATE_WEAKNESS);
  await expect(page.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  await expect(page.locator(`#formation-${CANDIDATE_ID}-support-tech-836`)).toHaveAttribute('href', '#/tech/836?civ=Gurjaras');
  await expect(page.locator(`#formation-${CANDIDATE_ID}-support-tech-836`)).toContainText('边防部队');

  await tabs.nth(0).click();
  await expect(page).toHaveURL(tabUrl(HUSSAR_ID));
  await expectCandidateSwitchState(page, CANDIDATE_ID, false);
  await tabs.nth(0).focus();
  await page.keyboard.press('End');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(CHAKRAM_ID));
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(HUSSAR_ID));
  await page.keyboard.press('Home');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(HUSSAR_ID));
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(CHAKRAM_ID));
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(HUSSAR_ID));

  const openCandidate = page.getByTestId(`fm-open-candidate-${CANDIDATE_ID}`);
  await openCandidate.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(tabUrl(CANDIDATE_ID));
  await expectCandidateSwitchState(page, CANDIDATE_ID, true);
  await expect(page.locator(`#formation-${CANDIDATE_ID}`)).toBeFocused({ timeout: 10_000 });
  await tabs.nth(0).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(tabUrl(HUSSAR_ID));
  await expectCandidateSwitchState(page, CANDIDATE_ID, false);

  for (const [routeId, otherRouteId, unitId, zh] of [
    [HUSSAR_ID, CANDIDATE_ID, 875, '精锐骑象射手'],
    [CANDIDATE_ID, HUSSAR_ID, 875, '精锐骑象射手'],
    [CHAKRAM_ID, CANDIDATE_ID, 330, '重装骆驼兵'],
    [CANDIDATE_ID, CHAKRAM_ID, 330, '重装骆驼兵'],
  ] as const) {
    await openHash(directRoute(routeId), { ready: `#formation-${routeId}`, viewport });
    const entity = page.locator(`#formation-${routeId}-roster-unit-${unitId}`);
    await expect(entity).toHaveCount(1);
    await expect(entity).toHaveAttribute('href', `#/unit/${unitId}?civ=Gurjaras`);
    await expect(entity).toContainText(zh);
    await entity.scrollIntoViewIfNeeded();
    const scrollY = await page.evaluate(() => window.scrollY);
    await entity.click();
    await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).hash).toBe(`#/unit/${unitId}?civ=Gurjaras`);
    await page.goBack();
    await expect(page).toHaveURL(directUrl(routeId));
    await expect(entity).toBeFocused({ timeout: 10_000 });
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollY)).toBeLessThanOrEqual(48);
    await expect(page.locator(`#formation-${otherRouteId}-roster-unit-${unitId}`)).toHaveCount(0);
  }
});

test('瞿折罗候选与原翼骑卡 PK 边防部队近甲切换精确、刹帝利不改近战护甲', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(enemyRoute(CANDIDATE_ID), { ready: '#fm-duel', viewport });
  const candidateActions = await readActionHrefs(page);
  expect(candidateActions.duel).toBeTruthy();
  expectGurjarasDuelQuery(queryFromHref(candidateActions.duel!), false);
  expectGurjarasProductionQuery(queryFromHref(candidateActions.production), false);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectGurjarasDuelQuery(hashParams(page), false);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '330');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '875');
  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await openSideATechs(page);
  expect(await meleeArmors(page)).toEqual(['7 / 4', '6 / 4']);
  const guards = page.locator('#mix-a-tech-836');
  await expect(guards).toBeChecked();
  await guards.uncheck();
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.techs).not.toContain('836');
  expect(await meleeArmors(page)).toEqual(['3 / 4', '2 / 4']);
  await guards.check();
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.techs).toContain('836');
  expect(await meleeArmors(page)).toEqual(['7 / 4', '6 / 4']);
  const kshatriyas = page.locator('#mix-a-tech-835');
  await expect(kshatriyas).toBeVisible();
  await kshatriyas.uncheck();
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.techs).not.toContain('835');
  expect(await meleeArmors(page)).toEqual(['7 / 4', '6 / 4']);
  await kshatriyas.check();
  await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.techs).toContain('835');
  expect(await meleeArmors(page)).toEqual(['7 / 4', '6 / 4']);
  await page.goBack();
  await expect(page).toHaveURL(enemyUrl(CANDIDATE_ID));
  expect(await readActionHrefs(page)).toEqual(candidateActions);

  await openHash(enemyRoute(HUSSAR_ID), { ready: '#fm-duel', viewport });
  const hussarActions = await readActionHrefs(page);
  expect(hussarActions.duel).toBeTruthy();
  expectGurjarasDuelQuery(queryFromHref(hussarActions.duel!), true);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectGurjarasDuelQuery(hashParams(page), true);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '441');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '875');
  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await openSideATechs(page);
  expect(await meleeArmors(page)).toEqual(['3 / 6', '6 / 4']);
  await page.locator('#mix-a-tech-836').uncheck();
  expect(await meleeArmors(page)).toEqual(['3 / 6', '2 / 4']);
  await page.locator('#mix-a-tech-836').check();
  expect(await meleeArmors(page)).toEqual(['3 / 6', '6 / 4']);
  await page.goBack();
  await expect(page).toHaveURL(enemyUrl(HUSSAR_ID));
  expect(await readActionHrefs(page)).toEqual(hussarActions);
});

test('瞿折罗候选与原翼骑持续生产刹帝利只折食不折金且取消完全还原', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(directRoute(CANDIDATE_ID), { ready: `#formation-${CANDIDATE_ID}`, viewport });
  const candidateActions = await readActionHrefs(page);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectGurjarasProductionQuery(hashParams(page), false);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '330');
  await expect(page.locator('#production-building-0')).toHaveValue('101');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '875');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  expect(await rowCost(page, 0)).toEqual({ 食物: '55', 黄金: '60' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '70', 黄金: '80' });
  const kshatriyas = page.locator('input[aria-label="刹帝利"]');
  await kshatriyas.check();
  await expect.poll(() => hashParams(page).get('techs')).toBe('835');
  expect(await rowCost(page, 0)).toEqual({ 食物: '41', 黄金: '60' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '52.5', 黄金: '80' });
  await kshatriyas.uncheck();
  await expect.poll(() => hashParams(page).get('techs')).toBe('');
  expect(await rowCost(page, 0)).toEqual({ 食物: '55', 黄金: '60' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '70', 黄金: '80' });
  await page.goBack();
  await expect(page).toHaveURL(directUrl(CANDIDATE_ID));
  expect(await readActionHrefs(page)).toEqual(candidateActions);

  await openHash(directRoute(HUSSAR_ID), { ready: `#formation-${HUSSAR_ID}`, viewport });
  const hussarActions = await readActionHrefs(page);
  expectGurjarasProductionQuery(queryFromHref(hussarActions.production), true);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectGurjarasProductionQuery(hashParams(page), true);
  expect(await rowCost(page, 0)).toEqual({ 食物: '80' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '70', 黄金: '80' });
  await page.locator('input[aria-label="刹帝利"]').check();
  await expect.poll(() => hashParams(page).get('techs')).toBe('835');
  expect(await rowCost(page, 0)).toEqual({ 食物: '60' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '52.5', 黄金: '80' });
  await page.locator('input[aria-label="刹帝利"]').uncheck();
  await expect.poll(() => hashParams(page).get('techs')).toBe('');
  expect(await rowCost(page, 0)).toEqual({ 食物: '80' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '70', 黄金: '80' });
  await page.goBack();
  await expect(page).toHaveURL(directUrl(HUSSAR_ID));
  expect(await readActionHrefs(page)).toEqual(hussarActions);
});

test('瞿折罗第 2 路投影回归与候选 48 字短板双宽双主题完整排版', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(enemyRoute(CHAKRAM_ID), { ready: '#fm-duel', viewport });
  const actions = await readActionHrefs(page);
  expect(actions.duel).toBeTruthy();
  expectChakramDuelQuery(queryFromHref(actions.duel!));
  const production = queryFromHref(actions.production);
  expect(production.get('rows')).toBe('330:101:1,1743:82:1');
  expect(production.get('techs')).toBe('');
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(directRoute(CANDIDATE_ID), { ready: `#formation-${CANDIDATE_ID}`, viewport: { width, height }, theme, waitFonts: true });
      await expect(page.locator('.fm-weakness-text')).toHaveText(CANDIDATE_WEAKNESS);
      await expect(page.getByTestId('formations-page').locator('.fm-pill-candidate')).toHaveCount(1);
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 瞿折罗阵容页无横向溢出`);
    }
  }
});
