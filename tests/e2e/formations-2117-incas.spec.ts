import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const KAMAYUK_ID = 'incas-kamayuk-skirmisher';
const SLINGER_ID = 'incas-halberdier-slinger-zero-gold';
const CHAMPI_ID = 'incas-champi-candidate';
const KAMAYUK_TITLE = '印加枪兵长＋按弓兵压力加入精锐掷矛手';
const SLINGER_TITLE = '折价长戟兵＋零金安第斯投石手';
const CHAMPI_TITLE = '精锐蔷琵战士';
const SLINGER_WEAKNESS = '投石手本就免金，安第斯弹弓加攻击、消除最小射程。长戟拦重骑，遇重投分散换位，有金且侧路通才考虑蔷琵。';
const FRANKS_ROWS = [{ uid: '569', qty: '10' }];
const ROUTE_IDS = [KAMAYUK_ID, SLINGER_ID, CHAMPI_ID] as const;
const TITLES = [KAMAYUK_TITLE, SLINGER_TITLE, CHAMPI_TITLE] as const;
const IMPERIAL_ROUTE_IDS = [SLINGER_ID, CHAMPI_ID] as const;
const IMPERIAL_TITLES = [TITLES[1], TITLES[2]] as const;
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
  return `/formations?civ=Incas&route=${id}`;
}

function enemyRoute(id: string): string {
  return `/formations?civ=Incas&route=${id}&kind=rush&eg=1`;
}

function directUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Incas&route=${id}$`);
}

function tabUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Incas&age=4&route=${id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectSlingerDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({
    civ: 'Incas',
    age: '4',
    techs: [],
    rows: [
      { uid: '359', qty: '15' },
      { uid: '185', qty: '15' },
    ],
  });
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: FRANKS_ROWS });
}

function expectSlingerProductionQuery(params: URLSearchParams): void {
  expect(params.get('civ')).toBe('Incas');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  expect(params.get('rows')).toBe('359:12:1,185:87:1');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Incas', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 359, building: 12, count: '1' },
    { unit: 185, building: 87, count: '1' },
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Incas formation production href');
  return { duel, production };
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

test('印加三路线旧锚点单向落地、封建默认入口、关键科技展示与帝王候选徽标回归', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const id of ROUTE_IDS) {
    await openHash('/about-data', { ready: 'main', viewport });
    await page.goto(`./#/civ/Incas#formation-${id}`);
    await expect(page).toHaveURL(directUrl(id));
    await expect(page.locator(`#formation-${id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Incas#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Incas$/);
  await expect(page.locator('#formation-incas-feudal-archers')).toBeVisible();
  await expect(page.getByTestId('formations-page').locator('.formation-candidate-badge')).toHaveCount(0);

  await openHash(directRoute(SLINGER_ID), { ready: `#formation-${SLINGER_ID}`, viewport });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  for (const [index, title] of IMPERIAL_TITLES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(title);
    await expect(tabs.nth(index)).toHaveAttribute('aria-controls', `formation-panel-${IMPERIAL_ROUTE_IDS[index]}`);
  }
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(`#formation-${SLINGER_ID}`)).toHaveText(SLINGER_TITLE);
  await expect(page.locator('.formation-weakness p')).toHaveText(SLINGER_WEAKNESS);
  await expect(page.locator(`#formation-${SLINGER_ID}-tech-516`)).toContainText('安第斯弹弓');
  await expect(page.locator(`#formation-${SLINGER_ID}-tech-517`)).toContainText('织物盾');
  await expect(page.getByTestId('formations-page').locator('.formation-candidate-badge')).toHaveCount(1);
  await expect(tabs.nth(1).locator('.formation-candidate-badge')).toHaveText('候选路线');

  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabUrl(CHAMPI_ID));
  await expect(page.getByTestId('formations-page').locator('.formation-candidate-badge')).toHaveCount(2);
  await expect(page.getByTestId('formation-route-panel').locator('.formation-candidate-badge')).toHaveText('候选路线');
  await tabs.nth(1).focus();
  await page.keyboard.press('Home');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(SLINGER_ID));
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(CHAMPI_ID));
  await page.keyboard.press('End');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(CHAMPI_ID));
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(SLINGER_ID));
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(CHAMPI_ID));

  await openHash(directRoute(KAMAYUK_ID), { ready: `#formation-${KAMAYUK_ID}`, viewport });
  await expect(page.getByTestId('formations-result').getByRole('tab')).toHaveCount(0);
  await expect(page.locator(`#formation-${KAMAYUK_ID}`)).toHaveText(KAMAYUK_TITLE);
  await expect(page.locator('.formation-age-badge')).toContainText('城堡时代');
});

test('印加第 2 路双工具默认带入且持续生产投石手本就零金', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(directRoute(SLINGER_ID), { ready: `#formation-${SLINGER_ID}`, viewport });
  expect((await readActionHrefs(page)).duel).toBeNull();
  await expect(page.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');

  await openHash(enemyRoute(SLINGER_ID), { ready: '#fm-duel', viewport });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectSlingerDuelQuery(queryFromHref(initialActions.duel!));
  expectSlingerProductionQuery(queryFromHref(initialActions.production));

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectSlingerDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Incas');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '185');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await page.goBack();
  await expect(page.locator('#fm-production-confirm')).toBeVisible();

  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectSlingerProductionQuery(hashParams(page));
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Incas');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '185');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  expect(await rowCost(page, 1)).toEqual({ 食物: '35', 木材: '25' });
  expect(await rowCost(page, 1)).not.toHaveProperty('黄金');
  await page.goBack();
  await expect(page.locator('#fm-duel')).toBeVisible();
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('印加 50 字定稿短板双宽双主题完整排版且候选徽标不抢占正式路线', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(directRoute(SLINGER_ID), { ready: `#formation-${SLINGER_ID}`, viewport: { width, height }, theme, waitFonts: true });
      await expect(page.locator('.formation-weakness p')).toHaveText(SLINGER_WEAKNESS);
      await expect(page.locator(`#formation-${SLINGER_ID}-tech-516`)).toBeVisible();
      await expect(page.locator(`#formation-${SLINGER_ID}-tech-517`)).toBeVisible();
      await expect(page.getByTestId('formation-route-panel').locator('.formation-candidate-badge')).toHaveCount(0);
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 印加阵容页无横向溢出`);
    }
  }
});
