import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test } from './fixtures';

const TARGET_ROUTE_ID = 'poles-obuch-arbalest';
const SECOND_ROUTE_ID = 'poles-arbalest-winged-hussar';
const DIRECT_TARGET_ROUTE = `/formations?civ=Poles&route=${TARGET_ROUTE_ID}`;
const TARGET_WEAKNESS = '奥布奇须接敌破甲，劲弩手要及时跟进。城堡排队、双金续兵压力大，需机动时选翼骑。';
const ROUTE_TITLES = ['精锐奥布奇＋波兰翼骑', '劲弩手＋波兰翼骑', '贵族特权骑士/重装骑士海＋支援', '精锐奥布奇战锤兵＋劲弩手'] as const;
const ROUTE_IDS = ['poles-obuch-winged-hussar', SECOND_ROUTE_ID, 'poles-discount-knights', TARGET_ROUTE_ID] as const;
const IMPERIAL_ROUTE_IDS = ['poles-obuch-winged-hussar', SECOND_ROUTE_ID, TARGET_ROUTE_ID] as const;
const IMPERIAL_ROUTE_TITLES = [ROUTE_TITLES[0], ROUTE_TITLES[1], ROUTE_TITLES[3]] as const;
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const ROUTES = [
  {
    id: TARGET_ROUTE_ID,
    title: '精锐奥布奇战锤兵＋劲弩手',
    units: [
      { id: 1703, zh: '精锐奥布奇战锤兵' },
      { id: 492, zh: '劲弩手' },
    ],
    duelTechs: ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '437', '602'],
    productionRows: [
      { unit: 1703, building: 82, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ],
    productionTotal: 26,
    lineOutput: [
      ['12 秒 / 个', '5 个 / 分钟'],
      ['27 秒 / 个', '2.22 个 / 分钟'],
    ],
  },
  {
    id: SECOND_ROUTE_ID,
    title: '劲弩手＋波兰翼骑',
    units: [
      { id: 492, zh: '劲弩手' },
      { id: 1707, zh: '波兰翼骑兵' },
    ],
    duelTechs: ['39', '47', '67', '68', '75', '81', '82', '199', '200', '201', '211', '212', '435', '437'],
    productionRows: [
      { unit: 492, building: 87, count: '1' },
      { unit: 1707, building: 101, count: '1' },
    ],
    productionTotal: 16,
    lineOutput: [
      ['27 秒 / 个', '2.22 个 / 分钟'],
      ['30 秒 / 个', '2 个 / 分钟'],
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

type PolesRoute = (typeof ROUTES)[number];

function directRoute(routeId: string): string {
  return `/formations?civ=Poles&route=${routeId}`;
}

function directUrlPattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Poles&route=${routeId}$`);
}

function tabUrlPattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Poles&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectPolesDuelQuery(params: URLSearchParams, route: PolesRoute): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Poles');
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

function expectPolesProductionQuery(params: URLSearchParams, route: PolesRoute): void {
  expect(params.get('civ')).toBe('Poles');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Poles');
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
  for (const [other, routeId] of IMPERIAL_ROUTE_IDS.entries()) {
    if (other !== index) await expect(tabs.nth(other)).toHaveAttribute('tabindex', '-1');
    const controls = await tabs.nth(other).getAttribute('aria-controls');
    expect(controls).toBe(`formation-panel-${routeId}`);
  }
  const panel = result.locator('[data-testid="formation-route-panel"]');
  await expect(panel).toHaveCount(1);
  await expect(panel).toHaveAttribute('id', `formation-panel-${IMPERIAL_ROUTE_IDS[index]}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${IMPERIAL_ROUTE_IDS[index]}`);
  await expect(selected).toHaveAttribute('aria-controls', `formation-panel-${IMPERIAL_ROUTE_IDS[index]}`);
}

async function expectCandidateBadgeState(page: Page, selectedIndex: number): Promise<void> {
  const result = page.getByTestId('formations-result');
  const targetTab = page.locator(`#formation-tab-${TARGET_ROUTE_ID}`);
  await expect(targetTab.locator('.formation-candidate-badge')).toHaveCount(1);
  await expect(targetTab.locator('.formation-candidate-badge')).toHaveText('候选路线');
  for (const routeId of IMPERIAL_ROUTE_IDS.slice(0, 2)) await expect(page.locator(`#formation-tab-${routeId} .formation-candidate-badge`)).toHaveCount(0);
  const panelBadge = result.locator('[data-testid="formation-route-panel"] .formation-head-meta .formation-candidate-badge');
  await expect(panelBadge).toHaveCount(selectedIndex === 2 ? 1 : 0);
  if (selectedIndex === 2) {
    await expect(result.locator('[data-testid="formation-route-panel"] .formation-head-meta .formation-age-badge')).toContainText('帝王时代');
    await expect(result.locator('[data-testid="formation-route-panel"] .formation-head-meta .formation-age-badge + .formation-candidate-badge')).toHaveText(
      '候选路线',
    );
  }
}

async function expectEntityReturn(page: Page, route: PolesRoute, unit: { id: number; zh: string }): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-unit-${unit.id}`);
  await expect(entity).toHaveText(unit.zh);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Poles`);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Poles`);
  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern(route.id));
  await expect(entity).toBeFocused({ timeout: 10_000 });
}

async function expectMixedOutput(page: Page, route: PolesRoute): Promise<void> {
  await expect(page.locator('[data-testid="mixed-result"]')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('#mix-result-title')).toContainText(/方在此规则下获胜|双方同刻全部阵亡/);
  const armies = page.locator('.mix-army-result');
  await expect(armies).toHaveCount(2);
  await expect(armies.nth(0)).toContainText('A 方 · 波兰');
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

async function expectProductionOutput(page: Page, route: PolesRoute): Promise<void> {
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

async function textLineCount(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
    const lines: { top: number; bottom: number }[] = [];
    for (const rect of rects) {
      if (!lines.some((line) => rect.top < line.bottom - 2 && rect.bottom > line.top + 2)) lines.push({ top: rect.top, bottom: rect.bottom });
    }
    return lines.length;
  });
}

test('波兰第 4 条候选直达、两个旧锚点单向 replace、键盘循环与候选标记状态', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 900 }, theme: 'light' });
  for (const routeId of [TARGET_ROUTE_ID, SECOND_ROUTE_ID] as const) {
    await openHash(`/civ/Poles#formation-${routeId}`, { ready: `#formation-${routeId}` });
    await expect(page).toHaveURL(directUrlPattern(routeId));
    await expect(page.locator(`#formation-${routeId}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });
  }

  await openHash(DIRECT_TARGET_ROUTE, { ready: `#formation-${TARGET_ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, title] of IMPERIAL_ROUTE_TITLES.entries()) await expect(tabs.nth(index)).toContainText(title);
  await expect(page.locator(`#formation-${TARGET_ROUTE_ID}`)).toHaveText(ROUTE_TITLES[3]);
  await expect(page.locator('.formation-weakness p')).toHaveText(TARGET_WEAKNESS);
  await expect(page.locator('.formation-action')).toHaveCount(2);
  await expectSelectedTab(page, 2);
  await expectCandidateBadgeState(page, 2);

  await tabs.nth(0).click();
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[0]));
  await expectSelectedTab(page, 0);
  await expectCandidateBadgeState(page, 0);

  await tabs.nth(0).focus();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(tabUrlPattern(TARGET_ROUTE_ID));
  await expect(tabs.nth(2)).toBeFocused();
  await expectSelectedTab(page, 2);
  await expectCandidateBadgeState(page, 2);

  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[0]));
  await expect(tabs.nth(0)).toBeFocused();
  await expectSelectedTab(page, 0);
  await expectCandidateBadgeState(page, 0);

  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(tabUrlPattern(TARGET_ROUTE_ID));
  await expect(tabs.nth(2)).toBeFocused();
  await expectSelectedTab(page, 2);

  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[1]));
  await expect(tabs.nth(1)).toBeFocused();
  await expectSelectedTab(page, 1);
  await expectCandidateBadgeState(page, 1);

  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(tabUrlPattern(TARGET_ROUTE_ID));
  await expect(tabs.nth(2)).toBeFocused();
  await expectSelectedTab(page, 2);
  await expectCandidateBadgeState(page, 2);

  await page.keyboard.press('Home');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[0]));
  await expect(tabs.nth(0)).toBeFocused();
  await expectSelectedTab(page, 0);
  await expectCandidateBadgeState(page, 0);

  await openHash(directRoute(ROUTE_IDS[2]), { ready: `#formation-${ROUTE_IDS[2]}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.getByTestId('formations-result').getByRole('tab')).toHaveCount(0);
  await expect(page.locator(`#formation-${ROUTE_IDS[2]}`)).toHaveText(ROUTE_TITLES[2]);
  await expect(page.locator('.formation-age-badge')).toContainText('城堡时代');
});

test('波兰候选与原劲弩路线单位资料回焦、混编 PK 与持续生产实点解码和产出（双宽双主题）', async ({ page, openHash }) => {
  test.setTimeout(600_000);
  for (const viewport of FUNCTION_MATRIX) {
    for (const theme of THEMES) {
      for (const route of ROUTES) {
        await openHash(directRoute(route.id), { ready: `#formation-${route.id}`, viewport, theme });
        for (const unit of route.units) await expectEntityReturn(page, route, unit);

        const primary = page.locator('.formation-action-primary');
        const secondary = page.locator('.formation-action-secondary');
        const duelHref = await primary.getAttribute('href');
        const productionHref = await secondary.getAttribute('href');
        expect(duelHref).toBeTruthy();
        expect(productionHref).toBeTruthy();
        expectPolesDuelQuery(queryFromHref(duelHref!), route);
        expectPolesProductionQuery(queryFromHref(productionHref!), route);

        await primary.click();
        await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
        expectPolesDuelQuery(hashParams(page), route);
        await expectMixedOutput(page, route);

        await page.goBack();
        await expect(page).toHaveURL(directUrlPattern(route.id));
        await expect(secondary).toBeVisible({ timeout: 10_000 });
        await secondary.click();
        await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
        expectPolesProductionQuery(hashParams(page), route);
        await expectProductionOutput(page, route);
      }
    }
  }
});

test('波兰帝王三签长名在 7 个宽度双主题完整换行、无横滚无截断且热区达到 44×44', async ({ page, openHash }) => {
  test.setTimeout(420_000);
  for (const width of RESPONSIVE_WIDTHS) {
    for (const theme of THEMES) {
      const label = `${width}px ${theme}`;
      await openHash(DIRECT_TARGET_ROUTE, {
        ready: `#formation-${TARGET_ROUTE_ID}`,
        viewport: { width, height: width <= 720 ? 844 : 900 },
        theme,
        waitFonts: true,
      });
      const result = page.getByTestId('formations-result');
      await expect(result.getByRole('tab')).toHaveCount(3);
      await expectSelectedTab(page, 2);
      await expectCandidateBadgeState(page, 2);
      await expect(page.locator(`#formation-tab-${TARGET_ROUTE_ID} .formation-candidate-badge`)).toHaveText('候选路线');
      await expect(page.locator('.formation-weakness p')).toHaveText(TARGET_WEAKNESS);
      expect(await visibleTextProblems(page), `${label} 文本完整无裁切`).toEqual([]);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expect(page.locator(`#formation-tab-${TARGET_ROUTE_ID} .formation-tab-title`)).not.toHaveCSS('white-space', 'nowrap');
      if (width <= 390) {
        expect(await textLineCount(page, `#formation-tab-${TARGET_ROUTE_ID} .formation-tab-title`), `${label} 候选长名实际换行`).toBeGreaterThan(1);
      }
      const controls = page.locator(
        '[data-testid="formations-result"] :is(button.formation-route-tab, a.formation-entity, a.formation-action, button.formation-copy-btn)',
      );
      await expectUnobscured44Targets(controls, `${label} 阵容控件热区 ≥ 44×44`);
      if (width === 360) {
        await openHash(directRoute(ROUTE_IDS[2]), {
          ready: `#formation-${ROUTE_IDS[2]}`,
          viewport: { width, height: 844 },
          theme,
          waitFonts: true,
        });
        expect(await textLineCount(page, `#formation-${ROUTE_IDS[2]}`), `${label} 城堡长名单卡标题实际换行`).toBeGreaterThan(1);
      }
    }
  }
});
