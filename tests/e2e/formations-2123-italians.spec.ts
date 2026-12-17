import { ensureBatchUnlocked, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';

const CIV = 'Italians';
const GENOESE_ID = 'italians-genoese-hussar-bbc';
const HC_ID = 'italians-pirotechnia-hc-hussar-bbc';
const GENOESE_TITLE = '精锐热那亚弩手＋翼骑兵＋折价手推炮';
const HC_TITLE = '烟火之术折价火枪手＋翼骑兵＋折价手推炮';
const GENOESE_WEAKNESS = '对纯重骑可用热那亚弩手，靠城堡补兵、翼骑掩护才能持续射击。敌骑配弓别硬接，手推炮按需拆防或压制攻城器。';
const HC_WEAKNESS = '强步兵护弓可试火枪。化学解锁，烟火之术须在城堡另研。城堡忙可用靶场补兵，没建城别套用满科技表现。';
const MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

type RouteDef = {
  id: string;
  title: string;
  weakness: string;
  rows: readonly { uid: string; qty: string }[];
  productionRows: readonly { unit: number; building: number; count: string }[];
};

const ROUTES: readonly RouteDef[] = [
  {
    id: GENOESE_ID,
    title: GENOESE_TITLE,
    weakness: GENOESE_WEAKNESS,
    rows: [
      { uid: '868', qty: '14' },
      { uid: '441', qty: '14' },
      { uid: '36', qty: '2' },
    ],
    productionRows: [
      { unit: 868, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ],
  },
  {
    id: HC_ID,
    title: HC_TITLE,
    weakness: HC_WEAKNESS,
    rows: [
      { uid: '5', qty: '14' },
      { uid: '441', qty: '14' },
      { uid: '36', qty: '2' },
    ],
    productionRows: [
      { unit: 5, building: 87, count: '1' },
      { unit: 441, building: 101, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ],
  },
];
const [GENOESE_ROUTE, HC_ROUTE] = ROUTES;

function directRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}`;
}

function enemyRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}&kind=rush&eg=1`;
}

function directUrlPattern(route: RouteDef): RegExp {
  return new RegExp(`#\\/formations\\?civ=${CIV}&route=${route.id}(?:&unlock=\\d+)?$`);
}

function tabUrlPattern(route: RouteDef): RegExp {
  return new RegExp(`#\\/formations\\?civ=${CIV}&age=4&route=${route.id}(?:&unlock=\\d+)?$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectItaliansDuelQuery(params: URLSearchParams, route: RouteDef): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(CIV);
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(route.rows.map((row) => ({ ...row })));
  expect(decoded.input.a.buildings).toBeUndefined();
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

function expectItaliansProductionQuery(params: URLSearchParams, route: RouteDef): void {
  expect(params.get('civ')).toBe(CIV);
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('47');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe(CIV);
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([47]);
  expect(decoded.config.techs).not.toContain(902);
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Italians formation production href');
  return { duel, production };
}

async function expectEntityRoundTrip(page: Page, route: RouteDef, unit: { id: number; zh: string }): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-roster-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=${CIV}`);
  await expect(entity).toContainText(unit.zh);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=${CIV}`);
  await page.goBack();
  await expect(page).toHaveURL(tabUrlPattern(route), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect(entity).toBeInViewport();
}

async function expectRoutePanel(page: Page, route: RouteDef): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
}

test('意大利原锚点单向 replace、中性入口、双签切换与共现单位双卡独立回焦', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const viewport of MATRIX) {
    await openHash('/civs', { ready: '#grid .card', viewport, theme: 'light' });
    for (const route of ROUTES) {
      await page.goto(`./#/civ/${CIV}#formation-${route.id}`);
      await expect(page).toHaveURL(directUrlPattern(route));
      await expect(page.locator(`#formation-${route.id}`)).toBeFocused();
      await page.goBack();
      await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });
    }

    await openHash(`/civ/${CIV}#more`, { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
    await page.getByTestId('civ-tool-formations').click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${CIV}$`));
    await expect(page.locator('#formation-italians-feudal-archers')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('fm-tri-age-4').click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${CIV}&age=4$`));
    await expectRoutePanel(page, GENOESE_ROUTE);
    const tabs = page.getByTestId('formations-result').getByRole('tab');
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(0)).toContainText(GENOESE_TITLE);
    await expect(tabs.nth(1)).toContainText(HC_TITLE);
    await expect(tabs.nth(2)).toContainText('冠军剑士＋烟火火枪手／重装骑士＋精锐热那亚弩手');
    await expect(tabs.nth(3)).toContainText('长枪兵＋翼骑兵');
    await tabs.nth(1).click();
    await expect(page).toHaveURL(tabUrlPattern(HC_ROUTE));
    await expectRoutePanel(page, HC_ROUTE);
    await tabs.nth(0).click();
    await expect(page).toHaveURL(tabUrlPattern(GENOESE_ROUTE));

    if (viewport.width === 1280) {
      for (const unit of [
        { id: 441, zh: '翼骑兵' },
        { id: 36, zh: '手推炮' },
      ]) {
        await expectEntityRoundTrip(page, GENOESE_ROUTE, unit);
        await tabs.nth(1).click();
        await expect(page).toHaveURL(tabUrlPattern(HC_ROUTE));
        await expectEntityRoundTrip(page, HC_ROUTE, unit);
        await tabs.nth(0).click();
        await expect(page).toHaveURL(tabUrlPattern(GENOESE_ROUTE));
      }
      await expectEntityRoundTrip(page, GENOESE_ROUTE, { id: 868, zh: '精锐热那亚弩手' });
      await tabs.nth(1).click();
      await expectEntityRoundTrip(page, HC_ROUTE, { id: 5, zh: '火枪手' });
    }
  }
});

test('意大利双工具默认解码、空战斗科技与生产只带化学', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    expect((await readActionHrefs(page)).duel).toBeNull();
    await expect(page.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');

    await openHash(enemyRoute(route), { ready: '[data-testid="fm-unlock-gate-card"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await ensureBatchUnlocked(page);
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 15_000 });
    const initialActions = await readActionHrefs(page);
    expect(initialActions.duel).toBeTruthy();
    expectItaliansDuelQuery(queryFromHref(initialActions.duel!), route);
    expectItaliansProductionQuery(queryFromHref(initialActions.production), route);

    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectItaliansDuelQuery(hashParams(page), route);
    for (const [index, expected] of route.rows.entries()) {
      await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', expected.uid);
      await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(expected.qty);
    }
    await page.goBack();
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);

    await openProductionViaConfirm(page);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectItaliansProductionQuery(hashParams(page), route);
    for (const [index, expected] of route.productionRows.entries()) {
      await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(expected.unit));
      await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(expected.building));
      await expect(page.locator(`#production-count-${index}`)).toHaveValue(expected.count);
    }
    await expect(page.getByRole('checkbox', { name: /化学/ })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: /烟火之术/ })).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);
    expectItaliansDuelQuery(queryFromHref(initialActions.duel!), route);
    expectItaliansProductionQuery(queryFromHref(initialActions.production), route);
  }
});

test('意大利双卡双宽双主题短板完整、无横溢且数字不折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of MATRIX) {
    for (const theme of ['light', 'dark'] as const) {
      for (const route of ROUTES) {
        await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport, theme, waitFonts: true });
        await expectRoutePanel(page, route);
        await expectNoHorizontalOverflow(page, `${viewport.width}px ${theme} 意大利阵容页无横向溢出`);
        await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${viewport.width}px ${theme} 意大利数字不折行`);
      }
    }
  }
});
