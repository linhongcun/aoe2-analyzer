import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const CIV = 'Varangians';
const JARL_ID = 'varangians-jarl-hussar-siege';
const VG_ID = 'varangians-gothikon-vg-skirmisher';
const JARL_TITLE = '精锐首领＋高血翼骑兵（混合图可接养鱼场供金）';
const VG_TITLE = '哥瑟砍精锐瓦兰吉卫队＋精锐掷矛手';
const JARL_WEAKNESS = '无冠军劲弩火枪炮重投游侠与钻井采金；混合图靠养鱼场配圣物供金须另计续建伐木工，黄金容错极薄';
const VG_WEAKNESS = '重骑压线别让掷矛挤掉前排，每补一名卫队耗45金。定期投斧须在城堡研究哥瑟砍，默认混编未选这项科技';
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
    id: JARL_ID,
    title: JARL_TITLE,
    weakness: JARL_WEAKNESS,
    rows: [
      { uid: '2709', qty: '15' },
      { uid: '441', qty: '15' },
    ],
    productionRows: [
      { unit: 2709, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ],
  },
  {
    id: VG_ID,
    title: VG_TITLE,
    weakness: VG_WEAKNESS,
    rows: [
      { uid: '2704', qty: '15' },
      { uid: '6', qty: '15' },
    ],
    productionRows: [
      { unit: 2704, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ],
  },
];
const [JARL_ROUTE, VG_ROUTE] = ROUTES;

function directRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}`;
}

function enemyRoute(route: RouteDef): string {
  return `/formations?civ=${CIV}&route=${route.id}&kind=rush&eg=1`;
}

function directUrlPattern(route: RouteDef): RegExp {
  return new RegExp(`#\\/formations\\?civ=${CIV}&route=${route.id}$`);
}

function tabUrlPattern(route: RouteDef): RegExp {
  return new RegExp(`#\\/formations\\?civ=${CIV}&age=4&route=${route.id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectVarangiansDuelQuery(params: URLSearchParams, route: RouteDef) {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(CIV);
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.techs).not.toContain('1474');
  expect(decoded.input.a.rows).toEqual(route.rows.map((row) => ({ ...row })));
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual([]);
  expect(decoded.input.b.rows).toEqual([{ uid: '569', qty: '10' }]);
  return decoded;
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

function expectVarangiansProductionQuery(params: URLSearchParams, route: RouteDef): void {
  expect(params.get('civ')).toBe(CIV);
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe(CIV);
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Varangians formation production href');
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
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
}

test('瓦兰吉原锚点单向 replace、中性入口、双签切换、养鱼场支点与资料精确回焦', async ({ page, openHash }) => {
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
    await expect(page.locator('#formation-varangians-feudal-scouts')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('fm-tri-age-4').click();
    await expect(page).toHaveURL(/#\/formations\?civ=Varangians&age=4$/);
    await expectRoutePanel(page, JARL_ROUTE);
    await expect(page.getByTestId('formation-route-panel').getByTestId('fm-support-pills')).toContainText('升级前置与关键支点');
    await expect(page.locator(`#formation-${JARL_ID}-support-building-199`)).toHaveAttribute('href', '#/building/199?civ=Varangians');
    await expect(page.locator(`#formation-${JARL_ID}-support-building-199`)).toContainText('养鱼场');
    const tabs = page.getByTestId('formations-result').getByRole('tab');
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(0)).toContainText(JARL_TITLE);
    await expect(tabs.nth(1)).toContainText(VG_TITLE);
    await expect(tabs.nth(2)).toContainText('哥瑟砍精锐瓦兰吉卫队＋文德尔传承重装骑士');
    await expect(tabs.nth(3)).toContainText('长戟兵＋翼骑兵／精锐掷矛手');
    await tabs.nth(1).click();
    await expect(page).toHaveURL(tabUrlPattern(VG_ROUTE));
    await expectRoutePanel(page, VG_ROUTE);
    await expect(page.locator(`#formation-${VG_ID}-support-tech-1474`)).toHaveAttribute('href', '#/tech/1474?civ=Varangians');
    await expect(page.locator(`#formation-${VG_ID}-support-tech-1474`)).toContainText('哥瑟砍');
    await expect(page.locator('.fm-weakness-text')).not.toContainText('1473');
    await expect(page.locator('.fm-weakness-text')).not.toContainText('文德尔传承');
    await tabs.nth(0).click();
    await expect(page).toHaveURL(tabUrlPattern(JARL_ROUTE));

    if (viewport.width === 1280) {
      await expectEntityRoundTrip(page, JARL_ROUTE, { id: 2709, zh: '精锐首领' });
      await tabs.nth(1).click();
      await expectEntityRoundTrip(page, VG_ROUTE, { id: 2704, zh: '精锐瓦兰吉卫队' });
      await expectEntityRoundTrip(page, VG_ROUTE, { id: 6, zh: '精锐掷矛手' });
    }
  }
});

test('瓦兰吉双工具默认解码且哥瑟砍手动勾选、取消与重算正常', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    expect((await readActionHrefs(page)).duel).toBeNull();
    await expect(page.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');

    await openHash(enemyRoute(route), { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    expect(initialActions.duel).toBeTruthy();
    expectVarangiansDuelQuery(queryFromHref(initialActions.duel!), route);
    expectVarangiansProductionQuery(queryFromHref(initialActions.production), route);

    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectVarangiansDuelQuery(hashParams(page), route);
    for (const [index, expected] of route.rows.entries()) {
      await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', expected.uid);
      await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(expected.qty);
    }

    if (route.id === VG_ID) {
      await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('[data-t="pk-modeled-card"]')).toHaveCount(0);
      const techDetails = page.locator('.mix-side.side-a details.mix-techs');
      if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
      await page.locator('#mix-a-tech-1474').click();
      await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.techs).toContain('1474');
      await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
      await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('充能远程攻击 · 哥瑟砍', { timeout: 30_000 });
      await page.locator('#mix-a-tech-1474').click();
      await expect.poll(() => decodeMixedDuel(hashParams(page)).input.a.techs).not.toContain('1474');
      await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
      await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('[data-t="pk-modeled-card"]')).toHaveCount(0);
    }
    await page.goBack();
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);

    await openProductionViaConfirm(page);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectVarangiansProductionQuery(hashParams(page), route);
    for (const [index, expected] of route.productionRows.entries()) {
      await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(expected.unit));
      await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(expected.building));
      await expect(page.locator(`#production-count-${index}`)).toHaveValue(expected.count);
    }
    await page.goBack();
    await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);
    expectVarangiansDuelQuery(queryFromHref(initialActions.duel!), route);
    expectVarangiansProductionQuery(queryFromHref(initialActions.production), route);
  }
});

test('瓦兰吉第二卡双宽双主题 48 字短板完整、无横溢且数字不折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of MATRIX) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(directRoute(VG_ROUTE), { ready: `#formation-${VG_ID}`, viewport, theme, waitFonts: true });
      await expectRoutePanel(page, VG_ROUTE);
      await expectNoHorizontalOverflow(page, `${viewport.width}px ${theme} 瓦兰吉阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${viewport.width}px ${theme} 瓦兰吉数字不折行`);
    }
  }
});
