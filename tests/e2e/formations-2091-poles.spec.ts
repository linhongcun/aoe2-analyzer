import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test } from './fixtures';
import { expectCandidateSwitchState, expectedBaselineQtys, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const TARGET_ROUTE_ID = 'poles-obuch-arbalest';
const SECOND_ROUTE_ID = 'poles-arbalest-winged-hussar';
const DIRECT_TARGET_ROUTE = `/formations?civ=Poles&route=${TARGET_ROUTE_ID}`;
const TARGET_WEAKNESS = '奥布奇须接敌破甲，劲弩手要及时跟进。城堡排队、双金续兵压力大，需机动时选翼骑。';
const ROUTE_TITLES = ['精锐奥布奇＋波兰翼骑', '劲弩手＋波兰翼骑', '贵族特权骑士/重装骑士海＋支援', '精锐奥布奇战锤兵＋劲弩手'] as const;
const ROUTE_IDS = ['poles-obuch-winged-hussar', SECOND_ROUTE_ID, 'poles-discount-knights', TARGET_ROUTE_ID] as const;
const IMPERIAL_ROUTE_IDS = ['poles-obuch-winged-hussar', SECOND_ROUTE_ID, TARGET_ROUTE_ID] as const;
const IMPERIAL_ROUTE_TITLES = [ROUTE_TITLES[0], ROUTE_TITLES[1], ROUTE_TITLES[3]] as const;
const ROUTES = [
  {
    id: TARGET_ROUTE_ID,
    title: '精锐奥布奇战锤兵＋劲弩手',
    units: [
      { id: 1703, zh: '精锐奥布奇战锤兵' },
      { id: 492, zh: '劲弩手' },
    ],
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

function enemyRoute(routeId: string): string {
  return `/formations?civ=Poles&route=${routeId}&kind=rush&eg=1`;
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
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(
    route.units.map(({ id }, idx) => ({ uid: String(id), qty: expectedBaselineQtys(route.units.map(({ id }) => id))[idx]! })),
  );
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
  await expect(tabs).toHaveCount(2);
  const panel = result.locator('[data-testid="formation-route-panel"]');
  await expect(panel).toHaveCount(1);
  if (index === 2) {
    await expect(result.locator('[role="tab"][aria-selected="true"]')).toHaveCount(0);
    expect(await panel.getAttribute('role')).toBeNull();
    expect(await panel.getAttribute('aria-labelledby')).toBeNull();
    return;
  }
  const selected = result.locator('[role="tab"][aria-selected="true"][tabindex="0"]');
  await expect(selected).toHaveCount(1);
  await expect(tabs.nth(index)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(index)).toHaveAttribute('tabindex', '0');
  for (const [other, routeId] of IMPERIAL_ROUTE_IDS.slice(0, 2).entries()) {
    if (other !== index) await expect(tabs.nth(other)).toHaveAttribute('tabindex', '-1');
    const controls = await tabs.nth(other).getAttribute('aria-controls');
    expect(controls).toBe(`formation-panel-${routeId}`);
  }
  await expect(panel).toHaveAttribute('id', `formation-panel-${IMPERIAL_ROUTE_IDS[index]}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${IMPERIAL_ROUTE_IDS[index]}`);
  await expect(selected).toHaveAttribute('aria-controls', `formation-panel-${IMPERIAL_ROUTE_IDS[index]}`);
}

async function expectCandidateBadgeState(page: Page, selectedIndex: number): Promise<void> {
  await expectCandidateSwitchState(page, TARGET_ROUTE_ID, selectedIndex === 2);
}

async function expectEntityReturn(page: Page, route: PolesRoute, unit: { id: number; zh: string }): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-roster-unit-${unit.id}`);
  await expect(entity).toContainText(unit.zh);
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
  await expect(page.locator('#mix-result-title')).toContainText(/获胜|双方同刻全部阵亡/);
  const armies = page.locator('.mix-army-result');
  await expect(armies).toHaveCount(2);
  await expect(armies.nth(0)).toContainText('A 方 · 波兰');
  await expect(armies.nth(1)).toContainText('B 方 · 法兰克');
  const rowsA = armies.nth(0).locator('tbody tr');
  const rowsB = armies.nth(1).locator('tbody tr');
  await expect(rowsA).toHaveCount(2);
  await expect(rowsB).toHaveCount(1);
  for (const [index, unit] of route.units.entries()) {
    await expect(rowsA.nth(index)).toContainText(unit.zh);
    await expect(rowsA.nth(index).locator('td').first()).toHaveText('15');
  }
  await expect(rowsB.nth(0)).toContainText('游侠');
  await expect(rowsB.nth(0).locator('td').first()).toHaveText('10');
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
    .locator('[data-testid="formations-result"] :is(.formation-tab-title, h3, .fm-weakness-text, .fm-roster-unit-link b, .fm-btn span)')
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

test('波兰第 4 条候选直达、两个旧锚点单向 replace、正式双签键盘循环与候选往返', async ({ page, openHash }) => {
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
  await expect(tabs).toHaveCount(2);
  for (const [index, title] of IMPERIAL_ROUTE_TITLES.slice(0, 2).entries()) await expect(tabs.nth(index)).toContainText(title);
  await expect(page.locator(`#formation-${TARGET_ROUTE_ID}`)).toHaveText(ROUTE_TITLES[3]);
  await expect(page.locator('.fm-weakness-text')).toHaveText(TARGET_WEAKNESS);
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(page.locator('#fm-production-confirm')).toHaveCount(1);
  await expectSelectedTab(page, 2);
  await expectCandidateBadgeState(page, 2);

  await tabs.nth(0).click();
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[0]));
  await expectSelectedTab(page, 0);
  await expectCandidateBadgeState(page, 0);

  await tabs.nth(0).focus();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[1]));
  await expect(tabs.nth(1)).toBeFocused();
  await expectSelectedTab(page, 1);
  await expectCandidateBadgeState(page, 1);

  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[0]));
  await expect(tabs.nth(0)).toBeFocused();
  await expectSelectedTab(page, 0);
  await expectCandidateBadgeState(page, 0);

  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[1]));
  await expect(tabs.nth(1)).toBeFocused();
  await expectSelectedTab(page, 1);

  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[0]));
  await expect(tabs.nth(0)).toBeFocused();
  await expectSelectedTab(page, 0);
  await expectCandidateBadgeState(page, 0);

  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[1]));
  await expect(tabs.nth(1)).toBeFocused();
  await expectSelectedTab(page, 1);
  await expectCandidateBadgeState(page, 1);

  await page.keyboard.press('Home');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[0]));
  await expect(tabs.nth(0)).toBeFocused();
  await expectSelectedTab(page, 0);
  await expectCandidateBadgeState(page, 0);

  const openCandidate = page.getByTestId(`fm-open-candidate-${TARGET_ROUTE_ID}`);
  await openCandidate.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(tabUrlPattern(TARGET_ROUTE_ID));
  await expectCandidateBadgeState(page, 2);
  await expect(page.locator(`#formation-${TARGET_ROUTE_ID}`)).toBeFocused({ timeout: 10_000 });
  await tabs.nth(0).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(tabUrlPattern(IMPERIAL_ROUTE_IDS[0]));
  await expectCandidateBadgeState(page, 0);
  await expect(tabs.nth(0)).toBeFocused({ timeout: 10_000 });

  await openHash(directRoute(ROUTE_IDS[2]), { ready: `#formation-${ROUTE_IDS[2]}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.getByTestId('formations-result').getByRole('tab')).toHaveCount(0);
  await expect(page.locator(`#formation-${ROUTE_IDS[2]}`)).toHaveText(ROUTE_TITLES[2]);
  await expect(page.locator('[aria-current="step"]')).toContainText('城堡时代');
});

test('波兰候选与原劲弩路线单位资料回焦、混编 PK 与持续生产实点解码和产出（双宽双主题）', async ({ page, openHash }) => {
  test.setTimeout(600_000);
  for (const viewport of FUNCTION_MATRIX) {
    for (const theme of THEMES) {
      for (const route of ROUTES) {
        await openHash(directRoute(route.id), { ready: `#formation-${route.id}`, viewport, theme });
        for (const unit of route.units) await expectEntityReturn(page, route, unit);

        await expect(page.locator('#fm-duel')).toBeDisabled();
        expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
        const productionHref = await readConfirmedProductionHref(page);
        expect(productionHref).toBeTruthy();
        expectPolesProductionQuery(queryFromHref(productionHref!), route);
        await openProductionViaConfirm(page);
        await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
        expectPolesProductionQuery(hashParams(page), route);
        await expectProductionOutput(page, route);

        await openHash(enemyRoute(route.id), { ready: '#fm-duel', viewport, theme });
        const primary = page.locator('#fm-duel');
        const duelHref = await primary.getAttribute('href');
        expect(duelHref).toBeTruthy();
        expectPolesDuelQuery(queryFromHref(duelHref!), route);
        await primary.click();
        await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
        expectPolesDuelQuery(hashParams(page), route);
        await expectMixedOutput(page, route);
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
      await expect(result.getByRole('tab')).toHaveCount(2);
      await expectSelectedTab(page, 2);
      await expectCandidateBadgeState(page, 2);
      await expect(page.getByTestId('formation-route-panel').locator('.fm-pill-candidate')).toHaveText('候选路线');
      await expect(page.locator('.fm-weakness-text')).toHaveText(TARGET_WEAKNESS);
      expect(await visibleTextProblems(page), `${label} 文本完整无裁切`).toEqual([]);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expect(page.locator(`#formation-${TARGET_ROUTE_ID}`)).not.toHaveCSS('white-space', 'nowrap');
      const controls = page.locator(
        '[data-testid="formations-result"] :is(button.formation-route-tab, a.fm-roster-unit-link, a.fm-btn, button.formation-copy-btn)',
      );
      await expectUnobscured44Targets(controls, `${label} 阵容控件热区 ≥ 44×44`);
      if (width === 360) {
        await openHash(directRoute(ROUTE_IDS[2]), {
          ready: `#formation-${ROUTE_IDS[2]}`,
          viewport: { width, height: 844 },
          theme,
          waitFonts: true,
        });
        await expect(page.locator(`#formation-${ROUTE_IDS[2]}`)).not.toHaveCSS('white-space', 'nowrap');
      }
    }
  }
});
