import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test } from './fixtures';

const LIGHT_CAV_ID = 'vietnamese-light-cav-rattan';
const HALBERDIER_ID = 'vietnamese-halberdier-rattan';
const ELEPHANT_ID = 'vietnamese-elephant-skirmisher';
const DEFENSIVE_ID = 'vietnamese-defensive-tower';
const DIRECT_TARGET_ROUTE = `/formations?civ=Vietnamese&route=${HALBERDIER_ID}`;
const TARGET_WEAKNESS = '骑兵封路时换长戟守线。藤弓等量时训练用金相同，仍需城堡和木金。长戟另需食木、兵营升级和人口。';
const ROUTE_IDS = [LIGHT_CAV_ID, HALBERDIER_ID, ELEPHANT_ID, DEFENSIVE_ID] as const;
const ROUTE_TITLES = ['转场 · 轻骑＋精锐藤弓兵', '守线 · 长戟兵＋精锐藤弓兵', '正面主路 · 象兵＋帝王掷矛手', '守点补充 · 火矛驻塔'] as const;
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const ROUTES = [
  {
    id: LIGHT_CAV_ID,
    title: ROUTE_TITLES[0],
    units: [
      { id: 546, zh: '轻型骑兵' },
      { id: 1131, zh: '精锐藤弓兵' },
    ],
    duelTechs: ['39', '47', '67', '68', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'],
    productionRows: [
      { unit: 546, building: 101, count: '1' },
      { unit: 1131, building: 82, count: '1' },
    ],
    productionTotal: 35,
    lineOutput: [
      ['22.56 秒 / 个', '2.66 个 / 分钟'],
      ['12.03 秒 / 个', '4.99 个 / 分钟'],
    ],
  },
  {
    id: HALBERDIER_ID,
    title: ROUTE_TITLES[1],
    units: [
      { id: 359, zh: '长戟兵' },
      { id: 1131, zh: '精锐藤弓兵' },
    ],
    duelTechs: ['47', '67', '68', '74', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602'],
    productionRows: [
      { unit: 359, building: 12, count: '1' },
      { unit: 1131, building: 82, count: '1' },
    ],
    productionTotal: 37,
    lineOutput: [
      ['16.54 秒 / 个', '3.63 个 / 分钟'],
      ['12.03 秒 / 个', '4.99 个 / 分钟'],
    ],
  },
] as const;
const FUNCTION_MATRIX = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const;
const THEMES = ['light', 'dark'] as const;
const RESPONSIVE_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

type VietnameseRoute = (typeof ROUTES)[number];

function directRoute(routeId: string): string {
  return `/formations?civ=Vietnamese&route=${routeId}`;
}

function directUrlPattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Vietnamese&route=${routeId}$`);
}

function tabUrlPattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Vietnamese&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectVietnameseDuelQuery(params: URLSearchParams, route: VietnameseRoute): void {
  expect(params.get('m')).toBe('mix');
  expect(params.get('rule')).toBe('frontline-v3');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Vietnamese');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([...route.duelTechs]);
  expect(decoded.input.a.rows).toEqual(route.units.map(({ id }) => ({ uid: String(id), qty: '10' })));
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_DUEL_TECHS);
  expect(decoded.input.b.rows).toEqual([
    { uid: '569', qty: '10' },
    { uid: '359', qty: '10' },
  ]);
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

function expectVietnameseProductionQuery(params: URLSearchParams, route: VietnameseRoute): void {
  expect(params.get('civ')).toBe('Vietnamese');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Vietnamese');
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function expectSelectedTab(page: Page, index: number): Promise<void> {
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  const selected = result.locator('[role="tab"][aria-selected="true"][tabindex="0"]');
  await expect(selected).toHaveCount(1);
  await expect(tabs.nth(index)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(index)).toHaveAttribute('tabindex', '0');
  for (const [other, routeId] of ROUTE_IDS.entries()) {
    if (other !== index) await expect(tabs.nth(other)).toHaveAttribute('tabindex', '-1');
    const controls = await tabs.nth(other).getAttribute('aria-controls');
    expect(controls).toBe(`formation-panel-${routeId}`);
  }
  const panel = result.locator('[data-testid="formation-route-panel"]');
  await expect(panel).toHaveCount(1);
  await expect(panel).toHaveAttribute('id', `formation-panel-${ROUTE_IDS[index]}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${ROUTE_IDS[index]}`);
  await expect(selected).toHaveAttribute('aria-controls', `formation-panel-${ROUTE_IDS[index]}`);
}

async function expectCandidateBadgeState(page: Page, selectedIndex: number): Promise<void> {
  const result = page.getByTestId('formations-result');
  const tabBadges = result.locator('.formation-route-tabs .formation-candidate-badge');
  await expect(tabBadges).toHaveCount(1);
  await expect(tabBadges.first()).toHaveText('候选路线');
  const targetTab = page.locator(`#formation-tab-${HALBERDIER_ID}`);
  await expect(targetTab.locator('.formation-candidate-badge')).toHaveCount(1);
  for (const routeId of [LIGHT_CAV_ID, ELEPHANT_ID, DEFENSIVE_ID] as const) {
    await expect(page.locator(`#formation-tab-${routeId} .formation-candidate-badge`)).toHaveCount(0);
  }
  const panelBadge = result.locator('[data-testid="formation-route-panel"] .formation-head-meta .formation-candidate-badge');
  await expect(panelBadge).toHaveCount(selectedIndex === 1 ? 1 : 0);
  if (selectedIndex === 1) {
    await expect(result.locator('[data-testid="formation-route-panel"] .formation-head-meta .formation-age-badge')).toContainText('帝王时代');
    await expect(result.locator('[data-testid="formation-route-panel"] .formation-head-meta .formation-age-badge + .formation-candidate-badge')).toHaveText(
      '候选路线',
    );
  }
}

async function expectRouteState(page: Page, index: number, focused = false, useTabUrl = false): Promise<void> {
  await expect(page).toHaveURL(useTabUrl ? tabUrlPattern(ROUTE_IDS[index]) : directUrlPattern(ROUTE_IDS[index]));
  await expectSelectedTab(page, index);
  await expectCandidateBadgeState(page, index);
  if (focused) await expect(page.getByTestId('formations-result').getByRole('tab').nth(index)).toBeFocused();
}

async function expectEntityReturn(page: Page, route: VietnameseRoute, unit: { id: number; zh: string }): Promise<void> {
  const entityId = `formation-${route.id}-unit-${unit.id}`;
  const entity = page.locator(`#${entityId}`);
  await expect(entity).toHaveText(unit.zh);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Vietnamese`);
  if (unit.id === 1131) {
    const otherRouteId = route.id === LIGHT_CAV_ID ? HALBERDIER_ID : LIGHT_CAV_ID;
    await expect(page.locator(`#formation-${otherRouteId}-unit-1131`)).toHaveCount(0);
  }
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Vietnamese`);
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

async function expectMixedOutput(page: Page, route: VietnameseRoute): Promise<void> {
  await expect(page.locator('[data-testid="mixed-result"]')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('#mix-result-title')).toContainText(/方在此规则下获胜|双方同刻全部阵亡/);
  const armies = page.locator('.mix-army-result');
  await expect(armies).toHaveCount(2);
  await expect(armies.nth(0)).toContainText('A 方 · 越南');
  await expect(armies.nth(1)).toContainText('B 方 · 法兰克');
  const rowsA = armies.nth(0).locator('tbody tr');
  const rowsB = armies.nth(1).locator('tbody tr');
  await expect(rowsA).toHaveCount(2);
  await expect(rowsB).toHaveCount(2);
  for (const [index, unit] of route.units.entries()) {
    await expect(rowsA.nth(index)).toContainText(unit.zh);
    await expect(rowsA.nth(index).locator('td').first()).toHaveText('10');
  }
  await expect(rowsB.nth(0)).toContainText('游侠');
  await expect(rowsB.nth(1)).toContainText('长戟兵');
  await expect(rowsB.nth(0).locator('td').first()).toHaveText('10');
  await expect(rowsB.nth(1).locator('td').first()).toHaveText('10');
}

async function expectProductionOutput(page: Page, route: VietnameseRoute): Promise<void> {
  const rows = page.getByTestId('production-row');
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId('production-total')).toHaveText(`合计 ${route.productionTotal} 人`);
  for (const [index, expected] of route.productionRows.entries()) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(expected.unit));
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(expected.building));
    await expect(page.locator(`#production-count-${index}`)).toHaveValue(expected.count);
    const output = rows.nth(index).locator('.production-line-result');
    await expect(output).toContainText(route.lineOutput[index][0]);
    await expect(output).toContainText(route.lineOutput[index][1]);
  }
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
          : [
              {
                text: (el.textContent ?? '').trim(),
                horizontal,
                vertical,
                textOverflow: style.textOverflow,
              },
            ];
      }),
    );
}

test('越南新旧锚点单向 replace、页末入口回焦、四签键盘循环与候选标记状态', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/about-data', { ready: '#about-data', viewport: { width: 1280, height: 900 }, theme: 'light' });
  for (const routeId of [LIGHT_CAV_ID, HALBERDIER_ID] as const) {
    await page.goto(`./#/civ/Vietnamese#formation-${routeId}`);
    await expect(page).toHaveURL(directUrlPattern(routeId));
    await expect(page.locator(`#formation-${routeId}`)).toBeFocused();
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Vietnamese#more', { ready: '[data-testid="civ-tool-formations"]' });
  const neutralEntry = page.getByTestId('civ-tool-formations');
  await neutralEntry.click();
  await expect(page).toHaveURL(/#\/formations\?civ=Vietnamese$/);
  await expect(page.locator('#formation-vietnamese-feudal-archers')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Vietnamese&age=4$/);
  await expect(page.getByTestId('formations-result')).toBeVisible();
  await page.getByTestId('formations-result').getByRole('tab').nth(1).click();
  await expect(page).toHaveURL(tabUrlPattern(HALBERDIER_ID));
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations\?civ=Vietnamese$/, { timeout: 10_000 });
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Vietnamese#more$/);
  await expect(neutralEntry).toBeFocused();

  await openHash(DIRECT_TARGET_ROUTE, { ready: `#formation-${HALBERDIER_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, title] of ROUTE_TITLES.entries()) await expect(tabs.nth(index)).toContainText(title);
  await expect(page.locator(`#formation-${HALBERDIER_ID}`)).toHaveText(ROUTE_TITLES[1]);
  await expect(page.locator('.formation-weakness p')).toHaveText(TARGET_WEAKNESS);
  await expect(page.locator('.formation-action')).toHaveCount(2);
  await expectRouteState(page, 1);

  await tabs.nth(0).click();
  await expectRouteState(page, 0, false, true);

  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expectRouteState(page, 1, true, true);
  await page.keyboard.press('ArrowRight');
  await expectRouteState(page, 2, true, true);
  await page.keyboard.press('ArrowRight');
  await expectRouteState(page, 3, true, true);
  await page.keyboard.press('ArrowRight');
  await expectRouteState(page, 0, true, true);
  await page.keyboard.press('ArrowLeft');
  await expectRouteState(page, 3, true, true);
  await page.keyboard.press('Home');
  await expectRouteState(page, 0, true, true);
  await page.keyboard.press('End');
  await expectRouteState(page, 3, true, true);
  await page.keyboard.press('ArrowUp');
  await expectRouteState(page, 2, true, true);
  await page.keyboard.press('ArrowDown');
  await expectRouteState(page, 3, true, true);
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
});

test('越南两条藤弓路线单位资料独立回焦、混编 PK 与持续生产实点解码和产出（双宽双主题）', async ({ page, openHash }) => {
  test.setTimeout(600_000);
  for (const viewport of FUNCTION_MATRIX) {
    for (const theme of THEMES) {
      for (const route of ROUTES) {
        await openHash(directRoute(route.id), { ready: `#formation-${route.id}`, viewport, theme });
        await expect(page.locator('[role="alert"]')).toHaveCount(0);
        for (const unit of route.units) await expectEntityReturn(page, route, unit);

        const primary = page.locator('.formation-action-primary');
        const secondary = page.locator('.formation-action-secondary');
        const duelHref = await primary.getAttribute('href');
        const productionHref = await secondary.getAttribute('href');
        expect(duelHref).toBeTruthy();
        expect(productionHref).toBeTruthy();
        expectVietnameseDuelQuery(queryFromHref(duelHref!), route);
        expectVietnameseProductionQuery(queryFromHref(productionHref!), route);

        await primary.click();
        await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
        expectVietnameseDuelQuery(hashParams(page), route);
        await expectMixedOutput(page, route);
        await expect(page.locator('[role="alert"]')).toHaveCount(0);

        await page.goBack();
        await expect(page).toHaveURL(directUrlPattern(route.id));
        await expect(secondary).toBeVisible({ timeout: 10_000 });
        await secondary.click();
        await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
        expectVietnameseProductionQuery(hashParams(page), route);
        await expectProductionOutput(page, route);
        await expect(page.locator('[role="alert"]')).toHaveCount(0);
      }
    }
  }
});

test('越南四路在 7 个宽度双主题完整换行、无横滚无截断且热区达到 44×44', async ({ page, openHash }) => {
  test.setTimeout(420_000);
  for (const width of RESPONSIVE_WIDTHS) {
    for (const theme of THEMES) {
      const label = `${width}px ${theme}`;
      await openHash(DIRECT_TARGET_ROUTE, {
        ready: `#formation-${HALBERDIER_ID}`,
        viewport: { width, height: width <= 720 ? 844 : 900 },
        theme,
        waitFonts: true,
      });
      const result = page.getByTestId('formations-result');
      await expect(result.getByRole('tab')).toHaveCount(4);
      await expectRouteState(page, 1);
      await expect(page.locator(`#formation-tab-${HALBERDIER_ID} .formation-candidate-badge`)).toHaveText('候选路线');
      await expect(page.locator('.formation-weakness p')).toHaveText(TARGET_WEAKNESS);
      await expect(page.locator('.formation-action')).toHaveCount(2);
      expect(await visibleTextProblems(page), `${label} 文本完整无裁切`).toEqual([]);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      for (const routeId of ROUTE_IDS) await expect(page.locator(`#formation-tab-${routeId} .formation-tab-title`)).not.toHaveCSS('white-space', 'nowrap');
      const controls = page.locator(
        '[data-testid="formations-result"] :is(button.formation-route-tab, a.formation-entity, a.formation-action, button.formation-copy-btn)',
      );
      await expectUnobscured44Targets(controls, `${label} 阵容控件热区 ≥ 44×44`);
      await expect(page.locator('[role="alert"]')).toHaveCount(0);
    }
  }
});
