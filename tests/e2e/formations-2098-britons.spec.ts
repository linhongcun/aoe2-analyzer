import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Page } from './fixtures';
import { expectedBaselineQtys, openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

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
    enemyUid: '448',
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
    enemyUid: '38',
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
    enemyUid: '569',
    productionRows: [
      { unit: 492, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ],
  },
] as const;
const [FEUDAL_ROUTE, CASTLE_ROUTE, IMPERIAL_ROUTE] = ROUTES;
const IMPERIAL_ALTERNATES = [
  { id: 'britons-champion-arbalester', title: '冠军剑士＋劲弩手' },
  { id: 'britons-halberdier-skirmisher-zero-gold', title: '长戟兵＋精锐掷矛手' },
] as const;

type BritonsRoute = (typeof ROUTES)[number];

function directRoute(route: BritonsRoute): string {
  return `/formations?civ=Britons&route=${route.id}`;
}

function enemyRoute(route: BritonsRoute): string {
  return `/formations?civ=Britons&route=${route.id}&kind=rush&eg=1`;
}

function enemyUrlPattern(route: BritonsRoute): RegExp {
  return new RegExp(`#\\/formations\\?civ=Britons&route=${route.id}&kind=rush&eg=1$`);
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
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Britons');
  expect(decoded.input.a.age).toBe(String(route.age));
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual(
    route.units.map(({ id }, idx) => ({ uid: String(id), qty: expectedBaselineQtys(route.units.map(({ id }) => id))[idx]! })),
  );
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('41');
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('331');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe(String(route.age));
  expect(decoded.input.b.techs).toEqual([]);
  expect(decoded.input.b.rows).toEqual([{ uid: route.enemyUid, qty: '10' }]);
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
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs')]).toEqual([
    'Britons',
    String(route.age),
    '3',
    '1',
    '',
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Britons', age: route.age, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(route.productionRows.map((row) => ({ ...row })));
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(41);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(331);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Britons formation production href');
  return { duel, production };
}

async function expectRouteTabs(page: Page, route: BritonsRoute): Promise<void> {
  const result = page.getByTestId('formations-result');
  if (route.age !== 4) {
    await expect(result.getByRole('tab')).toHaveCount(0);
    await expect(page.locator('[role="tabpanel"]')).toHaveCount(0);
    return;
  }
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(IMPERIAL_ROUTE.title);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(IMPERIAL_ALTERNATES[0].title);
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText(IMPERIAL_ALTERNATES[1].title);
  await expect(page.locator(`#formation-tab-${IMPERIAL_ROUTE.id}`)).toHaveAttribute('aria-selected', 'true');
}

function ageRadio(page: Page, age: 2 | 3 | 4) {
  return page.getByTestId(`fm-tri-age-${age}`);
}

async function expectSelectedAge(page: Page, route: BritonsRoute): Promise<void> {
  await expectRouteTabs(page, route);
  await expect(ageRadio(page, route.age)).toHaveAttribute('aria-current', 'step');
  for (const other of ROUTES) if (other.age !== route.age) await expect(ageRadio(page, other.age)).not.toHaveAttribute('aria-current', /./);
}

async function expectRoutePanel(page: Page, route: BritonsRoute): Promise<void> {
  await expectSelectedAge(page, route);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  if (route.age === 4) {
    await expect(panel).toHaveAttribute('id', `formation-panel-${IMPERIAL_ROUTE.id}`);
    await expect(panel).toHaveAttribute('role', 'tabpanel');
    await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${IMPERIAL_ROUTE.id}`);
  } else {
    expect(await panel.getAttribute('id')).toBeNull();
    expect(await panel.getAttribute('role')).toBeNull();
    expect(await panel.getAttribute('aria-labelledby')).toBeNull();
  }
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText(route.ageLabel);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(route.units.map(({ id }) => `formation-${route.id}-roster-unit-${id}`));
  expect(new Set(entityIds).size).toBe(entityIds.length);
  for (const unit of route.units) {
    await expect(page.locator(`#formation-${route.id}-roster-unit-${unit.id}`)).toHaveAttribute('href', `#/unit/${unit.id}?civ=Britons`);
    await expect(page.locator(`#formation-${route.id}-roster-unit-${unit.id}`)).toContainText(unit.zh);
  }
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
}

async function expectWeaknessComplete(page: Page, route: BritonsRoute, label: string): Promise<void> {
  const weakness = page.locator('.fm-weakness-text');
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
    .locator('[role="tab"] .formation-tab-title, [role="tabpanel"] h3, .fm-weakness-text, .fm-roster-unit-link b, .fm-btn span')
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
  await expectUnobscured44Targets(page.locator('[data-testid="formations-page"] :is(button, a.fm-btn, a.fm-roster-unit-link)'), `${label} 按钮与链接热区`);
}

async function expectFocusedAge(page: Page, route: BritonsRoute): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Britons&age=${route.age}$`));
  await expect(ageRadio(page, route.age)).toBeFocused();
  await expectSelectedAge(page, route);
  await expect(page.getByTestId('formation-route-panel').locator(`#formation-${route.id}`)).toHaveText(route.title);
}

async function exerciseKeyboardAges(page: Page): Promise<void> {
  for (const [age, route] of [
    [3, CASTLE_ROUTE],
    [4, IMPERIAL_ROUTE],
    [2, FEUDAL_ROUTE],
  ] as const) {
    await ageRadio(page, age).focus();
    await page.keyboard.press('Enter');
    await expectFocusedAge(page, route);
  }
}

async function expectEntityRoundTrip(
  page: Page,
  route: BritonsRoute,
  unit: { id: number; zh: string },
  initialActions: { duel: string | null; production: string },
): Promise<void> {
  const entity = page.locator(`#formation-${route.id}-roster-unit-${unit.id}`);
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

test('不列颠三时代旧锚点单向落地、中性入口、时代键盘激活与单位资料精准回焦', async ({ page, openHash }) => {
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
  await ageRadio(page, 3).click();
  await expectRoutePanel(page, CASTLE_ROUTE);
  await ageRadio(page, 4).click();
  await expectRoutePanel(page, IMPERIAL_ROUTE);
  await ageRadio(page, 2).click();
  await expectRoutePanel(page, FEUDAL_ROUTE);
  await exerciseKeyboardAges(page);

  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport });
    await expectRoutePanel(page, route);
    const initialActions = await readActionHrefs(page);
    for (const unit of route.units) await expectEntityRoundTrip(page, route, unit, initialActions);
  }
});

test('不列颠帝王三档签切换、备选锚点与零金低档结构', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  const viewport = { width: 1280, height: 900 };
  for (const route of IMPERIAL_ALTERNATES) {
    await openHash('/about-data', { ready: 'main', viewport });
    await page.goto(`./#/civ/Britons#formation-${route.id}`);
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Britons&route=${route.id}$`));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/formations?civ=Britons&age=4', { ready: `[data-testid="fm-tier-card-high"]`, viewport, theme: 'light' });
  await expectRouteTabs(page, IMPERIAL_ROUTE);
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-high')).toContainText(IMPERIAL_ALTERNATES[0].title);
  await expect(page.getByTestId('fm-tier-card-low')).toContainText(IMPERIAL_ALTERNATES[1].title);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Britons&age=4&route=${IMPERIAL_ALTERNATES[0].id}$`));
  await expect(page.locator(`#formation-${IMPERIAL_ALTERNATES[0].id}`)).toHaveText(IMPERIAL_ALTERNATES[0].title);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-567')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('15 名');

  await tabs.nth(2).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Britons&age=4&route=${IMPERIAL_ALTERNATES[1].id}$`));
  await expect(page.locator(`#formation-${IMPERIAL_ALTERNATES[1].id}`)).toHaveText(IMPERIAL_ALTERNATES[1].title);
  await expect(page.locator(`#formation-${IMPERIAL_ALTERNATES[1].id}-support-tech-3`)).toContainText('英皇侍卫');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');

  await tabs.nth(0).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Britons&age=4&route=${IMPERIAL_ROUTE.id}$`));
  await expectRoutePanel(page, IMPERIAL_ROUTE);
});

test('不列颠三路线单位 PK 与持续生产实点带入、参数解码和正常产出', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const route of ROUTES) {
    await openHash(directRoute(route), { ready: `#formation-${route.id}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expect(page.locator('#fm-duel')).toBeDisabled();
    expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
    const prodHref = await readConfirmedProductionHref(page);
    expect(prodHref).toBeTruthy();
    expectBritonsProductionQuery(queryFromHref(prodHref!), route);
    await openProductionViaConfirm(page);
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

    await openHash(enemyRoute(route), { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
    const actions = await readActionHrefs(page);
    expect(actions.duel).toBeTruthy();
    expectBritonsDuelQuery(queryFromHref(actions.duel!), route);
    await page.locator('#fm-duel').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    expectBritonsDuelQuery(hashParams(page), route);
    await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Britons');
    await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', String(route.age));
    await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(route.units.length);
    const expectedQtys = expectedBaselineQtys(route.units.map(({ id }) => id));
    for (const [index, unit] of route.units.entries()) {
      await expect(page.locator(`#mix-a-unit-${index}`)).toHaveAttribute('data-value', String(unit.id));
      await expect(page.locator(`#mix-a-qty-${index}`)).toHaveValue(expectedQtys[index]!);
    }
    await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(enemyUrlPattern(route));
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
