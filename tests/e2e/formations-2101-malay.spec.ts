import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test } from './fixtures';

const ELEPHANT_ID = 'malay-battle-elephant-progression';
const MIXED_ID = 'malay-elite-elephant-arbalester';
const SWORDSMAN_ID = 'malay-two-handed-swordsman-sustain';
const SINGLE_HINT = '按本文明与当前时代带入主力单兵等资源 PK 与持续生产。单兵按等资源试算。对手仅作示例。进入工具后，请核对研究条件。';
const MIXED_HINT = '按本文明与当前时代带入主力混编 PK 与持续生产。混编按每种十名试算，数量可调整。对手仅作示例。进入工具后，请核对研究条件。';
const MALAY_MIXED_TECHS = ['39', '47', '67', '68', '75', '81', '199', '200', '201', '211', '212', '219', '437'];
const FRANKS_MIXED_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const RESPONSIVE_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;
const THEMES = ['light', 'dark'] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TITLE_ARROW = String.fromCharCode(0x2192);

type ProductionRowExpectation = { unit: number; building: number; count: string };
type RouteDef = {
  id: string;
  title: string;
  ageLabel: string;
  age: number;
  mode: 'single' | 'mix';
  weakness: string;
  hint: string;
  units: readonly { id: number; zh: string }[];
  productionRows: readonly ProductionRowExpectation[];
  productionTotal: string;
  duelA?: string;
  duelB?: string;
  pkCount?: string;
};

const ROUTES: readonly RouteDef[] = [
  {
    id: ELEPHANT_ID,
    title: `城堡时代象兵${TITLE_ARROW}经济允许时精锐象兵`,
    ageLabel: '城堡时代',
    age: 3,
    mode: 'single',
    weakness: '象兵仍耗食金且缺血统与后两级骑兵护甲，长戟和僧侣阻断接近时须停推',
    hint: SINGLE_HINT,
    units: [{ id: 1132, zh: '象兵' }],
    productionRows: [{ unit: 1132, building: 101, count: '1' }],
    productionTotal: '15',
    duelA: '1132.Malay.3.c',
    duelB: '38.Franks.3.c',
    pkCount: '23',
  },
  {
    id: MIXED_ID,
    title: '精锐象兵＋劲弩手',
    ageLabel: '帝王时代',
    age: 4,
    mode: 'mix',
    weakness: '有弓群且金足再升精锐象兵和劲弩手。用劲弩清长戟，仍要防僧侣招降',
    hint: MIXED_HINT,
    units: [
      { id: 1134, zh: '精锐象兵' },
      { id: 492, zh: '劲弩手' },
    ],
    productionRows: [
      { unit: 1134, building: 101, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ],
    productionTotal: '23',
  },
  {
    id: SWORDSMAN_ID,
    title: '缺金持续补兵：双手剑士',
    ageLabel: '帝王时代',
    age: 4,
    mode: 'single',
    weakness: '强征兵役要先花食金研究，之后双手剑士补兵免金，仍怕强弓和重骑。断金只能护住已有劲弩，新训仍耗金',
    hint: SINGLE_HINT,
    units: [{ id: 473, zh: '双手剑士' }],
    productionRows: [{ unit: 473, building: 12, count: '1' }],
    productionTotal: '10',
    duelA: '473.Malay.4.f',
    duelB: '569.Franks.4.f',
    pkCount: '42',
  },
];
const [ELEPHANT_ROUTE, MIXED_ROUTE, SWORDSMAN_ROUTE] = ROUTES;
const IMPERIAL_ROUTES = ROUTES.filter((route) => route.age === 4);

function directRoute(routeId: string): string {
  return `/formations?civ=Malay&route=${routeId}`;
}

function directUrlPattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Malay&route=${routeId}$`);
}

function tabUrlPattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Malay&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectMalayDuelQuery(params: URLSearchParams, route: RouteDef, landed = false): void {
  if (route.mode === 'single') {
    expect(params.get('m')).toBe('r');
    expect(params.get('a')).toBe(route.duelA);
    expect(params.get('b')).toBe(route.duelB);
    expect(params.get('bud')).toBe(landed ? '3000' : null);
    return;
  }
  expect(params.get('m')).toBe('mix');
  expect(params.get('rule')).toBe('frontline-v3');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({
    civ: 'Malay',
    age: '4',
    techs: MALAY_MIXED_TECHS,
    rows: [
      { uid: '1134', qty: '10' },
      { uid: '492', qty: '10' },
    ],
  });
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({
    civ: 'Franks',
    age: '4',
    techs: FRANKS_MIXED_TECHS,
    rows: [
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ],
  });
}

type DecodedProduction = {
  config: {
    civ: string;
    age: number;
    walk: number;
    farm: number;
    techs: number[];
    rows: ProductionRowExpectation[];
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

function expectMalayProductionQuery(params: URLSearchParams, route: RouteDef): void {
  expect(params.get('civ')).toBe('Malay');
  expect(params.get('age')).toBe(String(route.age));
  expect(params.get('techs')).toBe('');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Malay');
  expect(decoded.config.age).toBe(route.age);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Malay formation action href');
  return { duel, production };
}

async function expectRouteState(page: Page, index: number, focused = false, expectUrl = true, tabbed = false): Promise<void> {
  const route = ROUTES[index]!;
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  if (expectUrl) await expect(page).toHaveURL(tabbed && route.age === 4 ? tabUrlPattern(route.id) : directUrlPattern(route.id));
  await expect(result.locator('.formation-candidate-badge')).toHaveCount(0);
  if (route.age === 3) {
    await expect(result.getByRole('tab')).toHaveCount(0);
    expect(await panel.getAttribute('id')).toBeNull();
    expect(await panel.getAttribute('aria-labelledby')).toBeNull();
    return;
  }
  const visibleIndex = IMPERIAL_ROUTES.findIndex((item) => item.id === route.id);
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  for (const [tabIndex, item] of IMPERIAL_ROUTES.entries()) {
    await expect(tabs.nth(tabIndex).locator('.formation-tab-title')).toHaveText(item.title);
    await expect(tabs.nth(tabIndex)).toHaveAttribute('aria-controls', `formation-panel-${item.id}`);
    await expect(tabs.nth(tabIndex)).toHaveAttribute('tabindex', tabIndex === visibleIndex ? '0' : '-1');
  }
  const selected = result.locator('[role="tab"][aria-selected="true"][tabindex="0"]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute('id', `formation-tab-${route.id}`);
  await expect(panel).toHaveCount(1);
  await expect(panel).toHaveAttribute('id', `formation-panel-${route.id}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${route.id}`);
  if (focused) await expect(tabs.nth(visibleIndex)).toBeFocused();
}

async function expectRoutePanel(page: Page, route: RouteDef): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('.formation-age-badge')).toContainText(route.ageLabel);
  await expect(panel.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel.locator('.formation-entity')).toHaveCount(route.units.length);
  for (const [index, unit] of route.units.entries()) {
    await expect(panel.locator('.formation-entity').nth(index)).toHaveText(unit.zh);
  }
  await expect(panel.locator('.formation-weakness p')).toHaveText(route.weakness);
  await expect(panel.locator('.formation-action')).toHaveCount(2);
  await expect(panel.locator('.formation-action-primary')).toContainText('单位 PK 实算');
  await expect(panel.locator('.formation-action-secondary')).toContainText('持续生产测算');
  await expect(panel.locator('.formation-action-hint')).toHaveText(route.hint);
  await expect(panel.locator('.formation-partial-notes')).toHaveCount(0);
}

async function expectEntityReturn(page: Page, route: RouteDef, unit: { id: number; zh: string }): Promise<void> {
  const entityId = `formation-${route.id}-unit-${unit.id}`;
  const entity = page.locator(`#${entityId}`);
  await expect(entity).toHaveText(unit.zh);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Malay`);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Malay`);
  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern(route.id));
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect(entity).toBeInViewport();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(entityId);
  expect(
    await entity.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(hit && (hit === el || el.contains(hit)));
    }),
  ).toBe(true);
}

async function expectProductionControls(page: Page, route: RouteDef, total = route.productionTotal): Promise<void> {
  const rows = page.getByTestId('production-row');
  await expect(rows).toHaveCount(route.productionRows.length);
  await expect(page.getByTestId('production-total')).toHaveText(`合计 ${total} 人`);
  for (const [index, expected] of route.productionRows.entries()) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(expected.unit));
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(expected.building));
    await expect(page.locator(`#production-count-${index}`)).toHaveValue(expected.count);
  }
}

async function expectRowCost(page: Page, index: number, expected: Record<string, string>): Promise<void> {
  const cost = await page
    .getByTestId('production-row')
    .nth(index)
    .locator('.production-line-result > div')
    .first()
    .locator('.res')
    .evaluateAll((els) => els.map((el) => [el.querySelector('img')?.getAttribute('alt') ?? '', (el.textContent ?? '').trim()] as const));
  expect(Object.fromEntries(cost)).toEqual(expected);
}

async function expectMixedControls(page: Page): Promise<void> {
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Malay');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1134');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
}

async function visibleTextProblems(page: Page): Promise<unknown[]> {
  return page
    .locator('[data-testid="formations-result"] :is(.formation-tab-title, h3, .formation-weakness p, .formation-entity b, .formation-action span)')
    .evaluateAll((els) =>
      els.flatMap((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height || style.display === 'none' || style.visibility === 'hidden') return [];
        const horizontal = el.scrollWidth - el.clientWidth;
        const vertical = el.scrollHeight - el.clientHeight;
        return horizontal <= 1 && vertical <= 1 && style.textOverflow !== 'ellipsis'
          ? []
          : [{ text: (el.textContent ?? '').trim(), horizontal, vertical, textOverflow: style.textOverflow }];
      }),
    );
}

async function expectProductionLanding(page: Page, route: RouteDef): Promise<void> {
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectMalayProductionQuery(hashParams(page), route);
  await expectProductionControls(page, route);
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
}

test('马来三条正式路线旧锚点单向落地、封建默认入口、帝王双签面板的键盘循环', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/about-data', { ready: '#about-data', viewport: { width: 1280, height: 900 }, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Malay#formation-${route.id}`);
    await expect(page).toHaveURL(directUrlPattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused();
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Malay#more', { ready: '[data-testid="civ-tool-formations"]' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Malay$/);
  await expect(page.locator('#formation-malay-feudal-archers')).toBeVisible();
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Malay&age=4$/);
  await expect(page.locator(`#formation-${MIXED_ID}`)).toBeVisible();
  await expectRouteState(page, 1, false, false);

  await openHash(directRoute(ELEPHANT_ID), { ready: `#formation-${ELEPHANT_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectRouteState(page, 0);
  await expectRoutePanel(page, ELEPHANT_ROUTE!);

  await openHash(directRoute(MIXED_ID), { ready: `#formation-${MIXED_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  for (const [visibleIndex, route] of IMPERIAL_ROUTES.entries()) {
    await tabs.nth(visibleIndex).click();
    const index = ROUTES.findIndex((item) => item.id === route.id);
    await expectRouteState(page, index, false, true, true);
    await expectRoutePanel(page, route);
  }

  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expectRouteState(page, 2, true, true, true);
  await page.keyboard.press('ArrowRight');
  await expectRouteState(page, 1, true, true, true);
  await page.keyboard.press('ArrowLeft');
  await expectRouteState(page, 2, true, true, true);
  await page.keyboard.press('Home');
  await expectRouteState(page, 1, true, true, true);
  await page.keyboard.press('End');
  await expectRouteState(page, 2, true, true, true);
  await page.keyboard.press('ArrowUp');
  await expectRouteState(page, 1, true, true, true);
  await page.keyboard.press('ArrowDown');
  await expectRouteState(page, 2, true, true, true);
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
});

test('马来三卡四个单位资料实点往返精准回焦，工具链接保持默认投影', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const route of ROUTES) {
    await openHash(directRoute(route.id), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    expectMalayDuelQuery(queryFromHref(initialActions.duel), route);
    expectMalayProductionQuery(queryFromHref(initialActions.production), route);
    for (const unit of route.units) {
      await expectEntityReturn(page, route, unit);
      expect(await readActionHrefs(page)).toEqual(initialActions);
    }
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
  }
});

test('马来三路线单位 PK 与持续生产实点落地，强征兵役手勾往返只改变民兵线造价', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const route of [ELEPHANT_ROUTE, SWORDSMAN_ROUTE] as const) {
    await openHash(directRoute(route.id), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    expectMalayDuelQuery(queryFromHref(initialActions.duel), route);
    expectMalayProductionQuery(queryFromHref(initialActions.production), route);

    await page.locator('.formation-action-primary').click();
    await expect(page.locator('[data-t="pk-cost-a"]')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => hashParams(page).get('bud')).toBe('3000');
    expectMalayDuelQuery(hashParams(page), route, true);
    await expect(page.locator('[data-t="pk-cost-a"] [data-t="pk-count"] b')).toHaveText(route.pkCount!);
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(directUrlPattern(route.id));

    await page.locator('.formation-action-secondary').click();
    await expectProductionLanding(page, route);
    if (route.id === ELEPHANT_ID) {
      await page.goBack();
      await expect(page).toHaveURL(directUrlPattern(route.id));
      continue;
    }

    const levy = page.getByRole('checkbox', { name: '强征兵役', exact: true });
    await expect(levy).toBeEnabled();
    await expect(levy).not.toBeChecked();
    await expectRowCost(page, 0, { 食物: '50', 黄金: '20' });
    await levy.check();
    await expect.poll(() => hashParams(page).get('techs')).toBe('625');
    await expectProductionControls(page, route, '8');
    await expectRowCost(page, 0, { 食物: '70' });
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await levy.uncheck();
    await expect.poll(() => hashParams(page).get('techs')).toBe('');
    await expectProductionControls(page, route, '10');
    await expectRowCost(page, 0, { 食物: '50', 黄金: '20' });
    await expect(page.locator('[role="alert"]')).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(directUrlPattern(route.id));
    expect(await readActionHrefs(page)).toEqual(initialActions);
    expectMalayDuelQuery(queryFromHref(initialActions.duel), route);
    expectMalayProductionQuery(queryFromHref(initialActions.production), route);
  }

  await openHash(directRoute(MIXED_ID), { ready: `#formation-${MIXED_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const mixedActions = await readActionHrefs(page);
  expectMalayDuelQuery(queryFromHref(mixedActions.duel), MIXED_ROUTE!);
  expectMalayProductionQuery(queryFromHref(mixedActions.production), MIXED_ROUTE!);
  await page.locator('.formation-action-primary').click();
  await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
  expectMalayDuelQuery(hashParams(page), MIXED_ROUTE!, true);
  await expectMixedControls(page);
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern(MIXED_ID));

  await page.locator('.formation-action-secondary').click();
  await expectProductionLanding(page, MIXED_ROUTE!);
  await expectRowCost(page, 0, { 食物: '65', 黄金: '45.5' });
  await expectRowCost(page, 1, { 木材: '25', 黄金: '45' });
  const levy = page.getByRole('checkbox', { name: '强征兵役', exact: true });
  await expect(levy).not.toBeChecked();
  await levy.check();
  await expect.poll(() => hashParams(page).get('techs')).toBe('625');
  await expectProductionControls(page, MIXED_ROUTE!);
  await expectRowCost(page, 0, { 食物: '65', 黄金: '45.5' });
  await expectRowCost(page, 1, { 木材: '25', 黄金: '45' });
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  await levy.uncheck();
  await expect.poll(() => hashParams(page).get('techs')).toBe('');
  await expectProductionControls(page, MIXED_ROUTE!);
  await expectRowCost(page, 0, { 食物: '65', 黄金: '45.5' });
  await expectRowCost(page, 1, { 木材: '25', 黄金: '45' });
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
});

test('马来三路线在 7 个宽度双主题完整换行、无横溢无截断、数字不折行且热区达标', async ({ page, openHash }) => {
  test.setTimeout(900_000);
  for (const width of RESPONSIVE_WIDTHS) {
    for (const theme of THEMES) {
      const label = `${width}px ${theme}`;
      for (const [index, route] of ROUTES.entries()) {
        await openHash(directRoute(route.id), {
          ready: `#formation-${route.id}`,
          viewport: { width, height: width <= 720 ? 844 : 900 },
          theme,
          waitFonts: true,
        });
        await expectRouteState(page, index);
        await expectRoutePanel(page, route);
        expect(await visibleTextProblems(page), `${label} ${route.id} 文本完整无裁切`).toEqual([]);
        await expectNoHorizontalOverflow(page, `${label} ${route.id} 无横向溢出`);
        await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} ${route.id} 数字不折行`);
        for (const item of IMPERIAL_ROUTES) {
          if (route.age === 4) await expect(page.locator(`#formation-tab-${item.id} .formation-tab-title`)).not.toHaveCSS('white-space', 'nowrap');
        }
        const controls = page.locator(
          '[data-testid="formations-result"] :is(button.formation-route-tab, a.formation-entity, a.formation-action, button.formation-copy-btn)',
        );
        await expectUnobscured44Targets(controls, `${label} ${route.id} 热区达到 44×44`);
        await expect(page.locator('[role="alert"]')).toHaveCount(0);
      }
    }
  }
});
