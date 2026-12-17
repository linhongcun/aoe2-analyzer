import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const CASTLE_ID = 'muisca-temple-guard-slinger';
const TARGET_ID = 'muisca-arbalester-temple-champi';
const SKIRMISHER_ID = 'muisca-arbalester-skirmisher';
const CHAMPI_ID = 'muisca-champi-barracks';
const CASTLE_TITLE = '神庙护卫＋投石手';
const TARGET_TITLE = '劲弩手配精锐神庙护卫或精锐蔷琵战士';
const SKIRMISHER_TITLE = '劲弩手＋精锐掷矛手';
const CHAMPI_TITLE = '精锐蔷琵战士';
const TARGET_WEAKNESS = '重骑压线优先用神庙护卫挡在劲弩前。蔷琵近远双高甲且省木低操作，遇弓炮轻骑混编可直接顶线，忌正撞重骑。劲弩缺锁甲';
const FRANKS_ROWS = [{ uid: '569', qty: '10' }];
const ROUTE_IDS = [CASTLE_ID, TARGET_ID, SKIRMISHER_ID, CHAMPI_ID] as const;
const TITLES = [CASTLE_TITLE, TARGET_TITLE, SKIRMISHER_TITLE, CHAMPI_TITLE] as const;
const IMPERIAL_ROUTE_IDS = [TARGET_ID, SKIRMISHER_ID, CHAMPI_ID] as const;
const IMPERIAL_TITLES = [TITLES[1], TITLES[2], TITLES[3]] as const;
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
  return `/formations?civ=Muisca&route=${id}`;
}

function enemyRoute(id: string): string {
  return `/formations?civ=Muisca&route=${id}&kind=rush&eg=1`;
}

function directUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Muisca&route=${id}$`);
}

function tabUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Muisca&age=4&route=${id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectTargetDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({
    civ: 'Muisca',
    age: '4',
    techs: [],
    rows: [
      { uid: '492', qty: '15' },
      { uid: '2587', qty: '15' },
    ],
  });
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('2554');
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: FRANKS_ROWS });
}

function expectTargetProductionQuery(params: URLSearchParams): void {
  expect(params.get('civ')).toBe('Muisca');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  expect(params.get('rows')).toBe('492:87:1,2587:12:1');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Muisca', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 492, building: 87, count: '1' },
    { unit: 2587, building: 12, count: '1' },
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Muisca formation production href');
  return { duel, production };
}

async function pickUnit(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

test('穆伊斯卡四路线旧锚点单向落地、封建默认入口、帝王三签键盘鼠标切换与目标路定稿文案', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const id of ROUTE_IDS) {
    await openHash('/about-data', { ready: 'main', viewport });
    await page.goto(`./#/civ/Muisca#formation-${id}`);
    await expect(page).toHaveURL(directUrl(id));
    await expect(page.locator(`#formation-${id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Muisca#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Muisca$/);
  await expect(page.locator('#formation-muisca-feudal-champi-infantry')).toBeVisible();

  await openHash(directRoute(TARGET_ID), { ready: `#formation-${TARGET_ID}`, viewport });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, title] of IMPERIAL_TITLES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(title);
    await expect(tabs.nth(index)).toHaveAttribute('aria-controls', `formation-panel-${IMPERIAL_ROUTE_IDS[index]}`);
  }
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(`#formation-${TARGET_ID}`)).toHaveText(TARGET_TITLE);
  await expect(page.locator('.fm-weakness-text')).toHaveText(TARGET_WEAKNESS);
  await expect(page.locator('.fm-choice-inline .ux-choice')).toHaveCount(2);
  await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-492`)).toContainText('劲弩手');
  await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-2587`)).toContainText('精锐神庙护卫');
  await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-2554`)).toHaveCount(0);
  await expect(page.locator(`#formation-${TARGET_ID}-support-tech-1365`)).toHaveAttribute('href', '#/tech/1365?civ=Muisca');
  await expect(page.locator(`#formation-${TARGET_ID}-support-tech-1365`)).toContainText('草药学');

  await page.locator(`#formation-tab-${CHAMPI_ID}`).click();
  await expect(page).toHaveURL(tabUrl(CHAMPI_ID));
  await expect(page.locator(`#formation-tab-${CHAMPI_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(`#formation-${CHAMPI_ID}`)).toHaveText(CHAMPI_TITLE);
  await page.locator(`#formation-tab-${CHAMPI_ID}`).focus();
  await page.keyboard.press('Home');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(TARGET_ID));
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(SKIRMISHER_ID));
  const lowId = 'muisca-skirmisher-slinger-pikeman-zero-gold';
  await page.keyboard.press('End');
  await expect(tabs.nth(3)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(lowId));
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(CHAMPI_ID));
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(3)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(lowId));
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(TARGET_ID));
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(3)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(lowId));

  await openHash(directRoute(CASTLE_ID), { ready: `#formation-${CASTLE_ID}`, viewport });
  await expect(page.getByTestId('formations-result').getByRole('tab')).toHaveCount(0);
  await expect(page.locator(`#formation-${CASTLE_ID}`)).toHaveText(CASTLE_TITLE);
  await expect(page.locator('[aria-current="step"]')).toContainText('城堡时代');
});

test('穆伊斯卡共现劲弩手与精锐蔷琵战士跨卡独立回焦且恢复滚位', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const [routeId, otherRouteId, unitId, zh] of [
    [TARGET_ID, SKIRMISHER_ID, 492, '劲弩手'],
    [SKIRMISHER_ID, TARGET_ID, 492, '劲弩手'],
    [CHAMPI_ID, TARGET_ID, 2554, '精锐蔷琵战士'],
  ] as const) {
    await openHash(directRoute(routeId), { ready: `#formation-${routeId}`, viewport });
    const entity = page.locator(`#formation-${routeId}-roster-unit-${unitId}`);
    await expect(entity).toHaveCount(1);
    await expect(entity).toContainText(zh);
    await entity.scrollIntoViewIfNeeded();
    const scrollY = await page.evaluate(() => window.scrollY);
    await entity.click();
    await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).hash).toBe(`#/unit/${unitId}?civ=Muisca`);
    await page.goBack();
    await expect(page).toHaveURL(directUrl(routeId));
    await expect(entity).toBeFocused({ timeout: 10_000 });
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollY)).toBeLessThanOrEqual(48);
    await expect(page.locator(`#formation-${otherRouteId}-roster-unit-${unitId}`)).toHaveCount(0);
  }

  await openHash(directRoute(TARGET_ID), { ready: `#formation-${TARGET_ID}`, viewport });
  await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-2554`)).toHaveCount(0);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=2554/);
  const targetChampi = page.locator(`#formation-${TARGET_ID}-roster-unit-2554`);
  await expect(targetChampi).toContainText('精锐蔷琵战士');
  await targetChampi.scrollIntoViewIfNeeded();
  const targetChampiScrollY = await page.evaluate(() => window.scrollY);
  await targetChampi.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe('#/unit/2554?civ=Muisca');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Muisca&age=4&route=${TARGET_ID}&pick=2554$`));
  await expect(targetChampi).toBeFocused({ timeout: 10_000 });
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - targetChampiScrollY)).toBeLessThanOrEqual(48);
  await expect(page.locator(`#formation-${CHAMPI_ID}-roster-unit-2554`)).toHaveCount(0);
});

test('穆伊斯卡第 2 路双工具默认神庙护卫、页内手换蔷琵且返回不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(directRoute(TARGET_ID), { ready: `#formation-${TARGET_ID}`, viewport });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  await expect(page.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  expectTargetProductionQuery(queryFromHref(initialActions.production));

  await openHash(enemyRoute(TARGET_ID), { ready: '#fm-duel', viewport });
  const enemyActions = await readActionHrefs(page);
  expect(enemyActions.duel).toBeTruthy();
  expectTargetDuelQuery(queryFromHref(enemyActions.duel!));
  expectTargetProductionQuery(queryFromHref(enemyActions.production));

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectTargetDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Muisca');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '2587');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await pickUnit(page, '#mix-a-unit-1', 'A 方第 2 行单位', '精锐蔷琵战士', '2554');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '2554');
  expect(decodeMixedDuel(hashParams(page)).input.a.rows).toEqual([
    { uid: '492', qty: '15' },
    { uid: '2554', qty: '15' },
  ]);
  await page.goBack();
  await expect(page.locator('#fm-duel')).toBeVisible();
  expect(await readActionHrefs(page)).toEqual(enemyActions);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectTargetDuelQuery(hashParams(page));
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeVisible();

  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectTargetProductionQuery(hashParams(page));
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Muisca');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#production-building-0')).toHaveValue('87');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '2587');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await pickUnit(page, '#production-unit-1', '需求 2 单位', '精锐蔷琵战士', '2554');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '2554');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect.poll(() => hashParams(page).get('rows')).toBe('492:87:1,2554:12:1');
  expect(hashParams(page).get('techs')).toBe('');
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeVisible();
  expect(await readActionHrefs(page)).toEqual(enemyActions);
  expectTargetProductionQuery(queryFromHref((await readActionHrefs(page)).production));

  await openHash(enemyRoute(CHAMPI_ID), { ready: '#fm-duel', viewport });
  const champiActions = await readActionHrefs(page);
  expect(champiActions.duel).toBeTruthy();
  const champiDuel = decodeMixedDuel(queryFromHref(champiActions.duel!));
  expect(champiDuel.errors).toEqual([]);
  expect(champiDuel.input.a).toMatchObject({ civ: 'Muisca', age: '4', techs: [], rows: [{ uid: '2554', qty: '30' }] });
  expect(champiDuel.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: FRANKS_ROWS });
  expect(queryFromHref(champiActions.production).get('rows')).toBe('2554:12:1');
});

test('穆伊斯卡第 2 路 55 字短板双宽双主题完整排版且无横向溢出', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(directRoute(TARGET_ID), { ready: `#formation-${TARGET_ID}`, viewport: { width, height }, theme, waitFonts: true });
      await expect(page.locator(`#formation-${TARGET_ID}`)).toHaveText(TARGET_TITLE);
      await expect(page.locator('.fm-weakness-text')).toHaveText(TARGET_WEAKNESS);
      await expect(page.locator('.fm-choice-inline .ux-choice')).toHaveCount(2);
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 穆伊斯卡阵容页无横向溢出`);
    }
  }
});
