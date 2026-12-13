import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Page } from './fixtures';

const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;
const THEMES = ['light', 'dark'] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  {
    id: 'britons-archer-progression',
    title: '步弓系延续',
    age: 2,
    ageLabel: '封建时代',
    weakness: '封建无射程优势，成群近战逼近时依赖阵地与拉扯操作',
    units: [{ id: 4, zh: '步弓手' }],
    duelTechs: [] as string[],
    productionRows: [{ unit: 4, building: 87, count: '1' }],
  },
  {
    id: 'britons-castle-crossbow-pikeman',
    title: '弩手＋长枪兵',
    age: 3,
    ageLabel: '城堡时代',
    weakness: '骑兵能绕到弩手身边时再补长枪兵。城堡能持续出兵、战线固定且需要射程时再考虑长弓兵',
    units: [
      { id: 24, zh: '弩手' },
      { id: 358, zh: '长枪兵' },
    ],
    duelTechs: ['3', '67', '68', '74', '76', '199', '200', '211', '212', '215', '602'],
    productionRows: [
      { unit: 24, building: 87, count: '1' },
      { unit: 358, building: 12, count: '1' },
    ],
  },
  {
    id: 'britons-imperial-arbalester-halberdier',
    title: '劲弩手＋长戟兵',
    age: 4,
    ageLabel: '帝王时代',
    weakness: '弓群有余、经济够再升劲弩手。骑兵压力大时升长戟兵，拆固定防御可留城堡出巨投',
    units: [
      { id: 492, zh: '劲弩手' },
      { id: 359, zh: '长戟兵' },
    ],
    duelTechs: ['3', '47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '602'],
    productionRows: [
      { unit: 492, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ],
  },
] as const;
const [FEUDAL_ROUTE, CASTLE_ROUTE, IMPERIAL_ROUTE] = ROUTES;
type BritonsRoute = (typeof ROUTES)[number];

function directRoute(route: BritonsRoute): string {
  return `/formations?civ=Britons&route=${route.id}`;
}

function directUrlPattern(route: BritonsRoute): RegExp {
  return new RegExp(`#\\/formations\\?civ=Britons&route=${route.id}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectBritonsDuelQuery(params: URLSearchParams, route: BritonsRoute): void {
  if (route.id === FEUDAL_ROUTE.id) {
    expect(params.get('m')).toBe('r');
    expect(params.get('a')).toBe('4.Britons.2.c');
    expect(params.get('b')).toBe('4.Franks.2.c');
    expect(params.get('bud')).toBeNull();
    return;
  }
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Britons');
  expect(decoded.input.a.age).toBe(String(route.age));
  expect(decoded.input.a.techs).toEqual([...route.duelTechs]);
  expect(decoded.input.a.rows).toEqual(route.units.map(({ id }) => ({ uid: String(id), qty: '10' })));
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('41');
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('331');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe(String(route.age));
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

function expectBritonsProductionQuery(params: URLSearchParams, route: BritonsRoute): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs')]).toEqual(['Britons', String(route.age), '3', '1', '']);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Britons', age: route.age, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(41);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(331);
}

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Britons formation action href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(FEUDAL_ROUTE.title);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(CASTLE_ROUTE.title);
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText(IMPERIAL_ROUTE.title);
  await expect(tabs.nth(0).locator('.formation-tab-age')).toHaveText(FEUDAL_ROUTE.ageLabel);
  await expect(tabs.nth(1).locator('.formation-tab-age')).toHaveText(CASTLE_ROUTE.ageLabel);
  await expect(tabs.nth(2).locator('.formation-tab-age')).toHaveText(IMPERIAL_ROUTE.ageLabel);
}

async function expectSelectedTab(page: Page, route: BritonsRoute): Promise<void> {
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

async function expectRoutePanel(page: Page, route: BritonsRoute): Promise<void> {
  await expectTabOrder(page);
  await expectSelectedTab(page, route);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${route.id}`);
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${route.id}`);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('.formation-age-badge')).toContainText(route.ageLabel);
  await expect(result.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel.locator('.formation-block > h4').first()).toHaveText('主力兵种');
  await expect(panel.locator('.formation-choice')).toHaveCount(0);
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(route.units.map(({ id }) => `formation-${route.id}-unit-${id}`));
  expect(new Set(entityIds).size).toBe(entityIds.length);
  for (const unit of route.units) {
    await expect(page.locator(`#formation-${route.id}-unit-${unit.id}`)).toHaveAttribute('href', `#/unit/${unit.id}?civ=Britons`);
    await expect(page.locator(`#formation-${route.id}-unit-${unit.id}`)).toContainText(unit.zh);
  }
  await expect(panel.locator('.formation-weakness p')).toHaveText(route.weakness);
  await expect(panel.locator('.formation-action')).toHaveCount(2);
  await expect(panel.locator('.formation-action-hint')).toContainText(
    route.id === FEUDAL_ROUTE.id ? '按本文明与当前时代带入主力单兵等资源 PK 与持续生产。' : '按本文明与当前时代带入主力混编 PK 与持续生产。',
  );
}

async function expectWeaknessComplete(page: Page, route: BritonsRoute, label: string): Promise<void> {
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

async function expectResponsiveFormation(page: Page, route: BritonsRoute, label: string): Promise<void> {
  await expectWeaknessComplete(page, route, label);
  await expectNoClippedKeyText(page, label);
  await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
  await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
  await expectUnobscured44Targets(
    page.locator('[data-testid="formations-page"] :is(button, a.formation-action, a.formation-entity)'),
    `${label} 按钮与链接热区`,
  );
}

async function expectFocusedSelectedTab(page: Page, route: BritonsRoute): Promise<void> {
  await expect(page).toHaveURL(directUrlPattern(route));
  await expect(page.locator(`#formation-tab-${route.id}`)).toBeFocused();
  await expectSelectedTab(page, route);
  await expect(page.getByTestId('formation-route-panel').locator(`#formation-${route.id}`)).toHaveText(route.title);
}

async function exerciseKeyboardTabs(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expectFocusedSelectedTab(page, CASTLE_ROUTE);
  await page.keyboard.press('ArrowRight');
  await expectFocusedSelectedTab(page, IMPERIAL_ROUTE);
  await page.keyboard.press('ArrowRight');
  await expectFocusedSelectedTab(page, FEUDAL_ROUTE);
  await page.keyboard.press('ArrowLeft');
  await expectFocusedSelectedTab(page, IMPERIAL_ROUTE);
  await page.keyboard.press('Home');
  await expectFocusedSelectedTab(page, FEUDAL_ROUTE);
  await page.keyboard.press('End');
  await expectFocusedSelectedTab(page, IMPERIAL_ROUTE);
  await page.keyboard.press('ArrowUp');
  await expectFocusedSelectedTab(page, CASTLE_ROUTE);
  await page.keyboard.press('ArrowDown');
  await expectFocusedSelectedTab(page, IMPERIAL_ROUTE);
}

async function expectEntityRoundTrip(page: Page, route: BritonsRoute, unit: { id: number; zh: string }, initialActions: { duel: string; production: string }): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${unit.id}?civ=Britons`);
  await expect(entity).toContainText(unit.zh);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(unit.zh);
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Britons`);
  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern(route));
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

test('不列颠三路线旧锚点单向落地、中性入口、标签键盘循环与单位资料精准回焦', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: 'main', viewport });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Britons#formation-${route.id}`);
    await expect(page).toHaveURL(directUrlPattern(route));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Britons#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Britons$/);
  await expect(page.getByTestId('formations-result')).toBeVisible();
  await expect(page.locator(`#formation-${FEUDAL_ROUTE.id}`)).toBeVisible();

  await openHash(directRoute(FEUDAL_ROUTE), { ready: `#formation-${FEUDAL_ROUTE.id}`, viewport });
  await expectRoutePanel(page, FEUDAL_ROUTE);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expectRoutePanel(page, CASTLE_ROUTE);
  await tabs.nth(2).click();
  await expectRoutePanel(page, IMPERIAL_ROUTE);
  await tabs.nth(0).click();
  await expectRoutePanel(page, FEUDAL_ROUTE);
  await exerciseKeyboardTabs(page);

  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport });
    await expectRoutePanel(page, route);
    const initialActions = await readActionHrefs(page);
    for (const unit of route.units) await expectEntityRoundTrip(page, route, unit, initialActions);
  }
});

test('不列颠三路线单位 PK 与持续生产实点带入、参数解码和正常产出', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    const actions = await readActionHrefs(page);
    expectBritonsDuelQuery(queryFromHref(actions.duel), route);
    expectBritonsProductionQuery(queryFromHref(actions.production), route);

    await page.locator('.formation-action-primary').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    if (route.id === FEUDAL_ROUTE.id) {
      await expect.poll(() => hashParams(page).get('bud'), { timeout: 15_000 }).toBe('3000');
      expect(hashParams(page).get('a')).toBe('4.Britons.2.c');
      expect(hashParams(page).get('b')).toBe('4.Franks.2.c');
      expect(hashParams(page).get('m')).toBe('r');
      const costA = page.locator('[data-t="pk-cost-a"]');
      await expect(costA).toBeVisible({ timeout: 15_000 });
      await expect(costA.locator('[data-t="pk-count"] b')).toHaveText('42');
      await expect(costA.locator('[data-t="pk-spent"]')).toContainText('2940 / 3000');
    } else {
      await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
      expectBritonsDuelQuery(hashParams(page), route);
      await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Britons');
      await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', String(route.age));
      await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
      await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', String(route.units[0]!.id));
      await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', String(route.units[1]!.id));
      await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
      await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
      await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
      await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
    }
    await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(directUrlPattern(route));
    await expect(page.locator('.formation-action-secondary')).toBeVisible({ timeout: 10_000 });
    await page.locator('.formation-action-secondary').click();
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectBritonsProductionQuery(hashParams(page), route);
    await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Britons');
    await expect(page.locator('#production-age')).toHaveAttribute('data-value', String(route.age));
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

test('不列颠三路线七组断点浅深主题完整换行、零横溢、数字单行与 44×44 热区', async ({ page, openHash }) => {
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
