import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Page } from './fixtures';

const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;
const THEMES = ['light', 'dark'] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CHOICE_ACTION_HINT = '当前带入「方案 1」主力，进页后可自由换兵与调量。';
const MIXED_ACTION_HINT = '按本文明与当前时代带入主力混编 PK 与持续生产。';
const FRANKS_MIXED_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const WU_MIXED_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '602'];
const ROUTES = [
  {
    id: 'wu-ranged-by-opponent',
    title: '劲弩反步／掷矛反弓',
    ageLabel: '帝王时代',
    weakness: '吴缺射手锁甲和扳指，劲弩正面怕满配强弓，精锐掷矛又依赖敌弓成群',
    units: [
      { id: 492, zh: '劲弩手' },
      { id: 6, zh: '精锐掷矛手' },
    ],
    kind: 'single',
    singleA: '492.Wu.4.f',
    expectedCountA: '42',
    expectedCountB: '22',
    productionRows: [{ unit: 492, building: 87, count: '1' }],
  },
  {
    id: 'wu-jian-heiguang-frontline',
    title: '剑士／重装黑光铠骑兵',
    ageLabel: '帝王时代',
    weakness: '重装黑光铠骑兵耗金且怕长戟阵；剑士低血变身扣远甲畏强弓齐射，仅作低成本过渡前排',
    units: [
      { id: 1974, zh: '剑士' },
      { id: 1946, zh: '重装黑光铠骑兵' },
    ],
    kind: 'single',
    singleA: '1974.Wu.4.f',
    expectedCountA: '31',
    expectedCountB: '22',
    productionRows: [{ unit: 1974, building: 12, count: '1' }],
  },
  {
    id: 'wu-halberdier-arbalester',
    title: '长戟兵护劲弩手抗纯骑',
    ageLabel: '帝王时代',
    weakness: '已有劲弩遇纯骑，补长戟守线。敌骑有弓手掩护时别照搬，弓手成群再考虑精锐掷矛手。',
    units: [
      { id: 359, zh: '长戟兵' },
      { id: 492, zh: '劲弩手' },
    ],
    kind: 'mixed',
    singleA: null,
    expectedCountA: null,
    expectedCountB: null,
    productionRows: [
      { unit: 359, building: 12, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ],
  },
] as const;
const [RANGED_ROUTE, FRONTLINE_ROUTE, HALB_ARB_ROUTE] = ROUTES;
type WuRoute = (typeof ROUTES)[number];

function directRoute(route: WuRoute): string {
  return `/formations?civ=Wu&route=${route.id}`;
}

function directUrlPattern(route: WuRoute): RegExp {
  return new RegExp(`#\\/formations\\?civ=Wu&route=${route.id}$`);
}

function tabUrlPattern(route: WuRoute): RegExp {
  return new RegExp(`#\\/formations\\?civ=Wu&age=4&route=${route.id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectWuDuelQuery(params: URLSearchParams, route: WuRoute): void {
  if (route.kind === 'single') {
    expect(params.get('m')).toBe('r');
    expect(params.get('a')).toBe(route.singleA);
    expect(params.get('b')).toBe('569.Franks.4.f');
    expect(params.get('bud')).toBeNull();
    return;
  }
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Wu');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(WU_MIXED_TECHS);
  expect(decoded.input.a.rows).toEqual([
    { uid: '359', qty: '10' },
    { uid: '492', qty: '10' },
  ]);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_MIXED_TECHS);
  expect(decoded.input.b.rows).toEqual([
    { uid: '569', qty: '10' },
    { uid: '359', qty: '10' },
  ]);
  const rows = [...decoded.input.a.rows, ...decoded.input.b.rows];
  expect(rows.map((row) => row.qty)).toEqual(['10', '10', '10', '10']);
  expect(rows.filter((row) => ['33', '28', '29'].includes(row.qty) || ['33', '28', '29'].includes(row.uid))).toEqual([]);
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

function expectWuProductionQuery(params: URLSearchParams, route: WuRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs')]).toEqual(['Wu', '4', '3', '1', '']);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Wu', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
}

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Wu formation action href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(RANGED_ROUTE.title);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(FRONTLINE_ROUTE.title);
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText(HALB_ARB_ROUTE.title);
  await expect(tabs.nth(0).locator('.formation-tab-age')).toHaveText(RANGED_ROUTE.ageLabel);
  await expect(tabs.nth(1).locator('.formation-tab-age')).toHaveText(FRONTLINE_ROUTE.ageLabel);
  await expect(tabs.nth(2).locator('.formation-tab-age')).toHaveText(HALB_ARB_ROUTE.ageLabel);
}

async function expectSelectedTab(page: Page, route: WuRoute): Promise<void> {
  const result = page.getByTestId('formations-result');
  const tab = page.locator(`#formation-tab-${route.id}`);
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(tab).toHaveAttribute('tabindex', '0');
  await expect(tab).toHaveAttribute('aria-controls', `formation-panel-${route.id}`);
  for (const other of ROUTES) {
    if (other.id !== route.id) {
      await expect(page.locator(`#formation-tab-${other.id}`)).toHaveAttribute('aria-selected', 'false');
      await expect(page.locator(`#formation-tab-${other.id}`)).toHaveAttribute('tabindex', '-1');
    }
  }
}

async function expectRoutePanel(page: Page, route: WuRoute): Promise<void> {
  await expectTabOrder(page);
  await expectSelectedTab(page, route);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveCount(1);
  await expect(panel).toHaveAttribute('id', `formation-panel-${route.id}`);
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${route.id}`);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('.formation-age-badge')).toContainText(route.ageLabel);
  await expect(result.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel.locator('.formation-block > h4').first()).toHaveText(route.kind === 'single' ? '现在出什么 · 主力兵种（按局势择一，不同时必出）' : '现在出什么 · 主力兵种');
  await expect(panel.locator('.formation-choice')).toHaveCount(route.kind === 'single' ? 2 : 0);
  await expect(panel.locator('.formation-choice-head small')).toHaveCount(route.kind === 'single' ? 1 : 0);
  if (route.kind === 'single') {
    const choices = panel.locator('.formation-choice');
    await expect(choices.nth(0).locator('.formation-choice-head b')).toContainText('方案 1');
    await expect(choices.nth(0).locator('.formation-choice-head small')).toHaveCount(1);
    await expect(choices.nth(0).locator('.formation-choice-head small')).toHaveText('默认');
    await expect(choices.nth(1).locator('.formation-choice-head b')).toContainText('方案 2');
    await expect(choices.nth(1).locator('.formation-choice-head small')).toHaveCount(0);
  }
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(route.units.map(({ id }) => `formation-${route.id}-unit-${id}`));
  expect(new Set(entityIds).size).toBe(entityIds.length);
  for (const unit of route.units) {
    await expect(page.locator(`#formation-${route.id}-unit-${unit.id}`)).toHaveAttribute('href', `#/unit/${unit.id}?civ=Wu`);
    await expect(page.locator(`#formation-${route.id}-unit-${unit.id}`)).toContainText(unit.zh);
  }
  await expect(panel.locator('.formation-weakness p')).toHaveText(route.weakness);
  await expect(panel.locator('.formation-action')).toHaveCount(2);
  await expect(panel.locator('.formation-action-hint')).toContainText(route.kind === 'single' ? CHOICE_ACTION_HINT : MIXED_ACTION_HINT);
}

async function expectWeaknessComplete(page: Page, route: WuRoute, label: string): Promise<void> {
  const weakness = page.locator('.formation-weakness p');
  await expect(weakness).toHaveText(route.weakness);
  const metrics = await weakness.evaluate((el) => {
    const style = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
    const lines: { top: number; bottom: number }[] = [];
    for (const rect of rects) {
      if (!lines.some((line) => rect.top < line.bottom - 2 && rect.bottom > line.top + 2)) lines.push({ top: rect.top, bottom: rect.bottom });
    }
    return {
      lines: lines.length,
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      textOverflow: style.textOverflow,
      whiteSpace: style.whiteSpace,
    };
  });
  expect(metrics.scrollWidth, `${label} 短板无横向裁切`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollHeight, `${label} 短板无纵向裁切`).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.textOverflow, `${label} 短板无省略截断`).not.toBe('ellipsis');
  expect(metrics.whiteSpace, `${label} 短板允许换行`).not.toBe('nowrap');
}

async function expectNoClippedKeyText(page: Page, label: string): Promise<void> {
  const clipped = await page
    .locator('[role="tab"] .formation-tab-title, [role="tabpanel"] h3, .formation-weakness p, .formation-entity b, .formation-action span')
    .evaluateAll((els) =>
      els
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          if (!rect.width || !rect.height) return false;
          const style = getComputedStyle(el);
          return style.textOverflow === 'ellipsis' || el.scrollWidth > rect.width + 2;
        })
        .map((el) => (el.textContent ?? '').trim()),
    );
  expect(clipped, `${label} 关键文案无截断`).toEqual([]);
}

async function expectResponsiveFormation(page: Page, route: WuRoute, label: string): Promise<void> {
  await expectWeaknessComplete(page, route, label);
  await expectNoClippedKeyText(page, label);
  await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
  await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
  await expectUnobscured44Targets(
    page.locator('[data-testid="formations-page"] :is(button, a.formation-action, a.formation-entity)'),
    `${label} 按钮与链接热区`,
  );
}

async function expectFocusedSelectedTab(page: Page, route: WuRoute): Promise<void> {
  await expect(page).toHaveURL(tabUrlPattern(route));
  await expect(page.locator(`#formation-tab-${route.id}`)).toBeFocused();
  await expectSelectedTab(page, route);
  await expect(page.getByTestId('formation-route-panel').locator(`#formation-${route.id}`)).toHaveText(route.title);
}

async function exerciseKeyboardTabs(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expectFocusedSelectedTab(page, FRONTLINE_ROUTE);
  await page.keyboard.press('ArrowRight');
  await expectFocusedSelectedTab(page, HALB_ARB_ROUTE);
  await page.keyboard.press('ArrowRight');
  await expectFocusedSelectedTab(page, RANGED_ROUTE);
  await page.keyboard.press('ArrowLeft');
  await expectFocusedSelectedTab(page, HALB_ARB_ROUTE);
  await page.keyboard.press('Home');
  await expectFocusedSelectedTab(page, RANGED_ROUTE);
  await page.keyboard.press('End');
  await expectFocusedSelectedTab(page, HALB_ARB_ROUTE);
  await page.keyboard.press('ArrowUp');
  await expectFocusedSelectedTab(page, FRONTLINE_ROUTE);
  await page.keyboard.press('ArrowDown');
  await expectFocusedSelectedTab(page, HALB_ARB_ROUTE);
}

async function expectEntityRoundTrip(
  page: Page,
  route: WuRoute,
  unit: { id: number; zh: string },
  initialActions: { duel: string; production: string },
  useTabUrl = false,
): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Wu`);
  await expect(entity).toContainText(unit.zh);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(unit.zh);
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Wu`);
  await page.goBack();
  await expect(page).toHaveURL(useTabUrl ? tabUrlPattern(route) : directUrlPattern(route));
  await expect(entity).toBeFocused({ timeout: 10_000 });
  const centerHit = await entity.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
    const hit = document.elementFromPoint(x, y);
    return hit === el || el.contains(hit);
  });
  expect(centerHit, `${unit.zh} 回焦后中心可命中`).toBe(true);
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

test('吴三路线旧锚点单向落地、中性入口、标签键盘循环与劲弩跨卡独立回焦', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: 'main', viewport });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Wu#formation-${route.id}`);
    await expect(page).toHaveURL(directUrlPattern(route));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Wu#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Wu$/);
  await expect(page.locator('#formation-wu-feudal-archers')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Wu&age=4$/);
  await expect(page.getByTestId('formations-result')).toBeVisible();
  await expect(page.locator(`#formation-${RANGED_ROUTE.id}`)).toBeVisible();

  await openHash(directRoute(RANGED_ROUTE), { ready: `#formation-${RANGED_ROUTE.id}`, viewport });
  await expectRoutePanel(page, RANGED_ROUTE);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expectRoutePanel(page, FRONTLINE_ROUTE);
  await tabs.nth(2).click();
  await expectRoutePanel(page, HALB_ARB_ROUTE);
  await tabs.nth(0).click();
  await expectRoutePanel(page, RANGED_ROUTE);
  await exerciseKeyboardTabs(page);

  await openHash(directRoute(RANGED_ROUTE), { ready: `#formation-${RANGED_ROUTE.id}`, viewport });
  await expectRoutePanel(page, RANGED_ROUTE);
  expect(`formation-${RANGED_ROUTE.id}-unit-492`).not.toBe(`formation-${HALB_ARB_ROUTE.id}-unit-492`);
  const rangedActions = await readActionHrefs(page);
  await expectEntityRoundTrip(page, RANGED_ROUTE, { id: 492, zh: '劲弩手' }, rangedActions);

  await tabs.nth(2).click();
  await expectRoutePanel(page, HALB_ARB_ROUTE);
  await expect(page.locator(`#formation-${RANGED_ROUTE.id}-unit-492`)).toHaveCount(0);
  const halbArbActions = await readActionHrefs(page);
  await expectEntityRoundTrip(page, HALB_ARB_ROUTE, { id: 359, zh: '长戟兵' }, halbArbActions, true);
  await expectEntityRoundTrip(page, HALB_ARB_ROUTE, { id: 492, zh: '劲弩手' }, halbArbActions, true);
});

test('吴三路线单位 PK 与持续生产实点带入、参数解码和正常产出', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    const actions = await readActionHrefs(page);
    expectWuDuelQuery(queryFromHref(actions.duel), route);
    expectWuProductionQuery(queryFromHref(actions.production), route);

    await page.locator('.formation-action-primary').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    if (route.kind === 'single') {
      await expect.poll(() => hashParams(page).get('bud'), { timeout: 15_000 }).toBe('3000');
      await expect(page.locator('#duel-bud')).toHaveValue('3000');
      expect(hashParams(page).get('a')).toBe(route.singleA);
      expect(hashParams(page).get('b')).toBe('569.Franks.4.f');
      expect(hashParams(page).get('m')).toBe('r');
      const costA = page.locator('[data-t="pk-cost-a"]');
      const costB = page.locator('[data-t="pk-cost-b"]');
      await expect(costA).toBeVisible({ timeout: 15_000 });
      await expect(costA.locator('[data-t="pk-count"] b')).toHaveText(route.expectedCountA!);
      await expect(costB.locator('[data-t="pk-count"] b')).toHaveText(route.expectedCountB!);
    } else {
      await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
      expectWuDuelQuery(hashParams(page), route);
      await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Wu');
      await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
      await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
      await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
      await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '492');
      await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
      await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
      await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
      await expect(page.locator('#mix-b-civ')).toHaveAttribute('data-value', 'Franks');
      await expect(page.locator('#mix-b-age')).toHaveAttribute('data-value', '4');
      await expect(page.locator('[data-testid^="mix-b-row-"]')).toHaveCount(2);
      await expect(page.locator('#mix-b-unit-0')).toHaveAttribute('data-value', '569');
      await expect(page.locator('#mix-b-unit-1')).toHaveAttribute('data-value', '359');
      await expect(page.locator('#mix-b-qty-0')).toHaveValue('10');
      await expect(page.locator('#mix-b-qty-1')).toHaveValue('10');
      await expect(page.locator('#mix-b-unit-2')).toHaveCount(0);
      await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
    }
    await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(directUrlPattern(route));
    await expect(page.locator('.formation-action-secondary')).toBeVisible({ timeout: 10_000 });
    await page.locator('.formation-action-secondary').click();
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectWuProductionQuery(hashParams(page), route);
    await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Wu');
    await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
    await expect(page.getByTestId('production-row')).toHaveCount(route.productionRows.length);
    for (const [index, row] of route.productionRows.entries()) {
      await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', String(row.unit));
      await expect(page.locator(`#production-building-${index}`)).toHaveValue(String(row.building));
      await expect(page.locator(`#production-count-${index}`)).toHaveValue('1');
    }
    await expect(page.locator('.production-line-result')).toHaveCount(route.productionRows.length);
    await expect(page.getByTestId('production-total')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('production-total')).toContainText('合计');
    await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
  }
});

test.describe('吴阵容读取失败与重试恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('civFormations 分包失败后保留第三路线，重试恢复正式混编卡', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    let failModule = true;
    await page.route(/\/assets\/civFormations-[^/]+\.js(?:\?.*)?$/, (route) => {
      if (failModule) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash(directRoute(HALB_ARB_ROUTE), { ready: '[data-testid="formations-error"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('formations-error')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('formations-error')).toContainText('配兵建议加载失败');
    await expect(page.getByTestId('formations-error')).toContainText('已保留吴、封建时代和所选路线。');
    await expect(page.locator('.formation-action')).toHaveCount(0);
    await expect(page.getByRole('link', { name: '查看科技树', exact: true })).toHaveAttribute('href', '#/civ/Wu#techtree');

    failModule = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator(`#formation-${HALB_ARB_ROUTE.id}`)).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(directUrlPattern(HALB_ARB_ROUTE));
    await expectRoutePanel(page, HALB_ARB_ROUTE);
    await page.unrouteAll({ behavior: 'wait' });
  });
});

test('吴三路线七组断点浅深主题完整换行、零横溢、数字单行与 44×44 热区', async ({ page, openHash }) => {
  test.setTimeout(600_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of THEMES) {
      for (const route of ROUTES) {
        const label = `${width}px ${theme} ${route.id}`;
        await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
        await expect(page).toHaveURL(directUrlPattern(route));
        await expectRoutePanel(page, route);
        await expectResponsiveFormation(page, route, label);
      }
    }
  }
});
