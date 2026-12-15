import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';
import { expectCandidateSwitchState, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const SAMURAI_ID = 'japanese-samurai-light-cavalry';
const HCA_ID = 'japanese-halberdier-hca-trebuchet';
const TOWER_ID = 'japanese-arbalester-tower';
const CANDIDATE_ID = 'japanese-champion-arbalester';
const SAMURAI_TITLE = '精锐日本武士＋轻型骑兵＋巨投';
const HCA_TITLE = '长戟兵＋重装骑射手＋弹射器巨型投石机';
const TOWER_TITLE = '射箭孔大型箭塔＋劲弩手＋轻型骑兵';
const CANDIDATE_TITLE = '兵营冠军剑士配靶场劲弩手';
const CANDIDATE_WEAKNESS = '城堡忙且剑士、步弓已有升级时再用。两线都耗金，从零转型代价高。已有武士继续用，重骑压线选长戟。';
const FRANKS_ROWS = [{ uid: '569', qty: '10' }];
const ROUTE_IDS = [SAMURAI_ID, HCA_ID, TOWER_ID, CANDIDATE_ID] as const;
const TITLES = [SAMURAI_TITLE, HCA_TITLE, TOWER_TITLE, CANDIDATE_TITLE] as const;
const REGRESSIONS = [
  {
    id: SAMURAI_ID,
    duelRows: [
      { uid: '560', qty: '10' },
      { uid: '546', qty: '10' },
    ],
    productionRows: '560:82:1,546:101:1,331:82:1',
  },
  {
    id: HCA_ID,
    duelRows: [
      { uid: '359', qty: '10' },
      { uid: '474', qty: '10' },
    ],
    productionRows: '359:12:1,474:87:1,331:82:1',
  },
  {
    id: TOWER_ID,
    duelRows: [
      { uid: '492', qty: '15' },
      { uid: '546', qty: '15' },
    ],
    productionRows: '492:87:1,546:101:1',
  },
] as const;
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
  return `/formations?civ=Japanese&route=${id}`;
}

function enemyRoute(id: string): string {
  return `/formations?civ=Japanese&route=${id}&kind=rush&eg=1`;
}

function directUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Japanese&route=${id}$`);
}

function tabUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Japanese&age=4&route=${id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectCandidateDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({
    civ: 'Japanese',
    age: '4',
    techs: [],
    rows: [
      { uid: '567', qty: '15' },
      { uid: '492', qty: '15' },
    ],
  });
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('331');
  expect(decoded.input.a.techs).not.toContain('315');
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: FRANKS_ROWS });
}

function expectCandidateProductionQuery(params: URLSearchParams): void {
  expect(params.get('civ')).toBe('Japanese');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  expect(params.get('rows')).toBe('567:12:1,492:87:1');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Japanese', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 567, building: 12, count: '1' },
    { unit: 492, building: 87, count: '1' },
  ]);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(331);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Japanese formation production href');
  return { duel, production };
}

test('日本四路线旧锚点单向落地、中性入口、候选按钮分流与第 4 路面板候选徽标', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const id of ROUTE_IDS) {
    await openHash('/about-data', { ready: 'main', viewport });
    await page.goto(`./#/civ/Japanese#formation-${id}`);
    await expect(page).toHaveURL(directUrl(id));
    await expect(page.locator(`#formation-${id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Japanese#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Japanese$/);
  await expect(page.locator('#formation-japanese-feudal-men-at-arms')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Japanese&age=4$/);
  await expect(page.locator(`#formation-${SAMURAI_ID}`)).toBeVisible();

  await openHash(directRoute(CANDIDATE_ID), { ready: `#formation-${CANDIDATE_ID}`, viewport });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, title] of TITLES.slice(0, 3).entries()) await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(title);
  await expectCandidateSwitchState(page, CANDIDATE_ID, true);
  await expect(page.locator(`#formation-${CANDIDATE_ID}`)).toHaveText(CANDIDATE_TITLE);
  await expect(page.locator('.fm-weakness-text')).toHaveText(CANDIDATE_WEAKNESS);
  await expect(page.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  await expect(page.locator(`#formation-${CANDIDATE_ID}-roster-unit-567`)).toBeVisible();
  await expect(page.locator(`#formation-${CANDIDATE_ID}-roster-unit-492`)).toBeVisible();

  await tabs.nth(0).click();
  await expect(page).toHaveURL(tabUrl(SAMURAI_ID));
  await expectCandidateSwitchState(page, CANDIDATE_ID, false);
  await tabs.nth(0).focus();
  await page.keyboard.press('End');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(TOWER_ID));
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(HCA_ID));
  await page.keyboard.press('Home');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(SAMURAI_ID));
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(TOWER_ID));
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(SAMURAI_ID));

  const openCandidate = page.getByTestId(`fm-open-candidate-${CANDIDATE_ID}`);
  await openCandidate.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(tabUrl(CANDIDATE_ID));
  await expectCandidateSwitchState(page, CANDIDATE_ID, true);
  await expect(page.locator(`#formation-${CANDIDATE_ID}`)).toBeFocused({ timeout: 10_000 });
  await tabs.nth(0).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(tabUrl(SAMURAI_ID));
  await expectCandidateSwitchState(page, CANDIDATE_ID, false);
});

test('日本第 3/4 卡共现劲弩手唯一锚点独立回焦且恢复滚位', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const [routeId, otherRouteId, unitId, zh] of [
    [TOWER_ID, CANDIDATE_ID, 492, '劲弩手'],
    [CANDIDATE_ID, TOWER_ID, 492, '劲弩手'],
    [CANDIDATE_ID, TOWER_ID, 567, '冠军剑士'],
  ] as const) {
    await openHash(directRoute(routeId), { ready: `#formation-${routeId}`, viewport });
    const entity = page.locator(`#formation-${routeId}-roster-unit-${unitId}`);
    await expect(entity).toHaveCount(1);
    await expect(entity).toHaveAttribute('href', `#/unit/${unitId}?civ=Japanese`);
    await expect(entity).toContainText(zh);
    await entity.scrollIntoViewIfNeeded();
    const scrollY = await page.evaluate(() => window.scrollY);
    await entity.click();
    await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).hash).toBe(`#/unit/${unitId}?civ=Japanese`);
    await page.goBack();
    await expect(page).toHaveURL(directUrl(routeId));
    await expect(entity).toBeFocused({ timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);
    await expect(page.locator(`#formation-${otherRouteId}-roster-unit-${unitId}`)).toHaveCount(0);
  }
});

test('日本第 4 路双工具冠军劲弩默认带入且前 3 路投影回归不变', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(directRoute(CANDIDATE_ID), { ready: `#formation-${CANDIDATE_ID}`, viewport });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  await expect(page.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  expectCandidateProductionQuery(queryFromHref(initialActions.production));

  await openHash(enemyRoute(CANDIDATE_ID), { ready: '#fm-duel', viewport });
  const enemyActions = await readActionHrefs(page);
  expect(enemyActions.duel).toBeTruthy();
  expectCandidateDuelQuery(queryFromHref(enemyActions.duel!));
  expectCandidateProductionQuery(queryFromHref(enemyActions.production));

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectCandidateDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Japanese');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeVisible();

  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectCandidateProductionQuery(hashParams(page));
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Japanese');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await expect(page.locator('#production-unit-2')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('#fm-duel')).toBeVisible();
  expect(await readActionHrefs(page)).toEqual(enemyActions);

  for (const regression of REGRESSIONS) {
    await openHash(enemyRoute(regression.id), { ready: '#fm-duel', viewport });
    const actions = await readActionHrefs(page);
    expect(actions.duel).toBeTruthy();
    const duel = decodeMixedDuel(queryFromHref(actions.duel!));
    expect(duel.errors).toEqual([]);
    expect(duel.input.a.civ).toBe('Japanese');
    expect(duel.input.a.age).toBe('4');
    expect(duel.input.a.techs).toEqual([]);
    expect(duel.input.a.rows).toEqual([...regression.duelRows]);
    const production = queryFromHref(actions.production);
    expect(production.get('civ')).toBe('Japanese');
    expect(production.get('age')).toBe('4');
    expect(production.get('techs')).toBe('');
    expect(production.get('rows')).toBe(regression.productionRows);
  }
});

test('日本第 4 路 47 字短板与候选徽标双宽双主题完整排版', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(directRoute(CANDIDATE_ID), { ready: `#formation-${CANDIDATE_ID}`, viewport: { width, height }, theme, waitFonts: true });
      await expect(page.locator('.fm-weakness-text')).toHaveText(CANDIDATE_WEAKNESS);
      await expect(page.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
      await expect(page.getByTestId('formation-route-panel').locator('.fm-pill-candidate')).toHaveCount(1);
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 日本阵容页无横向溢出`);
    }
  }
});
