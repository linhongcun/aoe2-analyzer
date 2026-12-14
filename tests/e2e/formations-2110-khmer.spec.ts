import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

const HUSSAR_ID = 'khmer-hussar-heavy-scorpion';
const ELEPHANT_ID = 'khmer-elephant-skirmisher';
const HALBERDIER_ID = 'khmer-halberdier-heavy-scorpion';
const HUSSAR_TITLE = '翼骑兵＋重型弩炮';
const ELEPHANT_TITLE = '精锐象兵＋精锐掷矛手';
const HALBERDIER_TITLE = '守线 · 长戟兵＋重型弩炮';
const ELEPHANT_WEAKNESS = '精锐象兵怕成群长戟，需掷矛手支援。小股作战要防僧侣招降，狭窄地形难展开，别孤军深入';
const HALBERDIER_WEAKNESS = '有侧路用翼骑绕切，重骑能直冲弩炮时用长戟守线。长戟难挡远程攻城器';
const HUSSAR_DUEL_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '377', '435'];
const ELEPHANT_DUEL_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '622'];
const HALBERDIER_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '377', '602'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const ROUTE_IDS = [HUSSAR_ID, ELEPHANT_ID, HALBERDIER_ID] as const;
const TITLES = [HUSSAR_TITLE, ELEPHANT_TITLE, HALBERDIER_TITLE] as const;
const EXPECTED = [
  {
    id: HUSSAR_ID,
    techs: HUSSAR_DUEL_TECHS,
    duelRows: [
      { uid: '441', qty: '10' },
      { uid: '542', qty: '10' },
    ],
    productionRows: [
      { unit: 441, building: 101, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ],
  },
  {
    id: ELEPHANT_ID,
    techs: ELEPHANT_DUEL_TECHS,
    duelRows: [
      { uid: '1134', qty: '10' },
      { uid: '6', qty: '10' },
    ],
    productionRows: [
      { unit: 1134, building: 101, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
  },
  {
    id: HALBERDIER_ID,
    techs: HALBERDIER_DUEL_TECHS,
    duelRows: [
      { uid: '359', qty: '10' },
      { uid: '542', qty: '10' },
    ],
    productionRows: [
      { unit: 359, building: 12, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ],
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
  return `/formations?civ=Khmer&route=${id}`;
}

function directUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Khmer&route=${id}$`);
}

function tabUrl(id: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Khmer&age=4&route=${id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Khmer formation action href');
  return { duel, production };
}

function expectKhmerQueries(actions: { duel: string; production: string }, expected: (typeof EXPECTED)[number]): void {
  const duel = decodeMixedDuel(queryFromHref(actions.duel));
  expect(duel.errors).toEqual([]);
  expect(duel.input.a).toMatchObject({ civ: 'Khmer', age: '4', techs: [...expected.techs], rows: [...expected.duelRows] });
  expect(duel.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
  const productionParams = queryFromHref(actions.production);
  expect(productionParams.get('civ')).toBe('Khmer');
  expect(productionParams.get('age')).toBe('4');
  expect(productionParams.get('techs')).toBe('');
  const production = decodeProduction(`?${productionParams.toString()}`);
  expect(production.errors).toEqual([]);
  expect(production.config).toMatchObject({ civ: 'Khmer', age: 4, walk: 3, farm: 1, techs: [] });
  expect(production.config.rows).toEqual([...expected.productionRows]);
}

test('高棉三路线旧锚点单向落地、中性入口、三签切换且全为正式路线', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const id of ROUTE_IDS) {
    await openHash('/about-data', { ready: 'main', viewport });
    await page.goto(`./#/civ/Khmer#formation-${id}`);
    await expect(page).toHaveURL(directUrl(id));
    await expect(page.locator(`#formation-${id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Khmer#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Khmer$/);
  await expect(page.locator('#formation-khmer-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Khmer&age=4$/);
  await expect(page.locator(`#formation-${HUSSAR_ID}`)).toBeVisible();

  await openHash(directRoute(HALBERDIER_ID), { ready: `#formation-${HALBERDIER_ID}`, viewport });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, title] of TITLES.entries()) await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(title);
  await expect(page.getByTestId('formations-page').locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(`#formation-${HALBERDIER_ID}`)).toHaveText(HALBERDIER_TITLE);
  await expect(page.locator('.formation-weakness p')).toHaveText(HALBERDIER_WEAKNESS);
  await expect(page.locator(`#formation-${HALBERDIER_ID}-unit-359`)).toHaveText('长戟兵');
  await expect(page.locator(`#formation-${HALBERDIER_ID}-unit-542`)).toHaveText('重型弩炮');

  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabUrl(ELEPHANT_ID));
  await expect(page.locator('.formation-weakness p')).toHaveText(ELEPHANT_WEAKNESS);
  await tabs.nth(1).focus();
  await page.keyboard.press('Home');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(HUSSAR_ID));
  await page.keyboard.press('End');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(HALBERDIER_ID));
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(HUSSAR_ID));
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(page).toHaveURL(tabUrl(HALBERDIER_ID));
});

test('高棉第 1/3 卡共现重型弩炮独立回焦且互不抢焦', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const [routeId, otherRouteId] of [
    [HUSSAR_ID, HALBERDIER_ID],
    [HALBERDIER_ID, HUSSAR_ID],
  ] as const) {
    await openHash(directRoute(routeId), { ready: `#formation-${routeId}`, viewport });
    const entity = page.locator(`#formation-${routeId}-unit-542`);
    const other = page.locator(`#formation-${otherRouteId}-unit-542`);
    await expect(entity).toHaveCount(1);
    await expect(entity).toHaveAttribute('href', '#/unit/542?civ=Khmer');
    await expect(entity).toHaveText('重型弩炮');
    await expect(other).toHaveCount(0);
    await entity.scrollIntoViewIfNeeded();
    const scrollY = await page.evaluate(() => window.scrollY);
    await entity.click();
    await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).hash).toBe('#/unit/542?civ=Khmer');
    await page.goBack();
    await expect(page).toHaveURL(directUrl(routeId));
    await expect(entity).toBeFocused({ timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);
    await expect(other).toHaveCount(0);
  }
});

test('高棉三卡双工具帝王混编顺序与持续生产建筑行精确回归', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const expected of EXPECTED) {
    await openHash(directRoute(expected.id), { ready: `#formation-${expected.id}`, viewport });
    expectKhmerQueries(await readActionHrefs(page), expected);
  }

  await openHash(directRoute(HALBERDIER_ID), { ready: `#formation-${HALBERDIER_ID}`, viewport });
  const actions = await readActionHrefs(page);
  await page.locator('.formation-action-primary').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectKhmerQueries({ duel: `#/duel?${hashParams(page).toString()}`, production: actions.production }, EXPECTED[2]);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '542');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
  await page.goBack();
  await expect(page).toHaveURL(directUrl(HALBERDIER_ID));

  await page.locator('.formation-action-secondary').click();
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectKhmerQueries({ duel: actions.duel, production: `#/production?${hashParams(page).toString()}` }, EXPECTED[2]);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '542');
  await expect(page.locator('#production-building-1')).toHaveValue('49');
  await page.goBack();
  await expect(page).toHaveURL(directUrl(HALBERDIER_ID));
  expect(await readActionHrefs(page)).toEqual(actions);
});

test('高棉象兵 41 字与守线 32 字短板双宽双主题完整排版', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(directRoute(ELEPHANT_ID), { ready: `#formation-${ELEPHANT_ID}`, viewport: { width, height }, theme, waitFonts: true });
      await expect(page.locator('.formation-weakness p')).toHaveText(ELEPHANT_WEAKNESS);
      await expect(page.getByTestId('formations-page').locator('.formation-candidate-badge')).toHaveCount(0);
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 高棉象兵页无横向溢出`);
      await openHash(directRoute(HALBERDIER_ID), { ready: `#formation-${HALBERDIER_ID}`, viewport: { width, height }, theme, waitFonts: true });
      await expect(page.locator('.formation-weakness p')).toHaveText(HALBERDIER_WEAKNESS);
      await expectNoHorizontalOverflow(page, `${width}px ${theme} 高棉守线页无横向溢出`);
    }
  }
});
