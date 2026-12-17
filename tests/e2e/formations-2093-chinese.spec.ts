import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const TARGET_ID = 'china-chu-ko-nu';
const SECOND_ID = 'china-fire-lancer-tower';
const THIRD_ID = 'china-arbalest-zero-castle';
const HIGH_ID = 'china-cavalier-chu-ko-nu';
const LOW_ID = 'china-halberdier-skirmisher-zero-gold';
const TARGET_TITLE = '精锐诸葛弩＋轻骑兵＋巨型投石机';
const SECOND_TITLE = '前线大型箭塔＋驻扎精锐火矛兵＋轻型骑兵＋巨投';
const THIRD_TITLE = '靶场满配劲弩';
const HIGH_TITLE = '重装骑士＋精锐诸葛弩＋巨型投石机';
const LOW_TITLE = '长戟兵＋精锐掷矛手';
const WEAKNESS = '遇长戟护弓，留轻骑侧袭，补长戟守线，金足可换冠军。野战精锐火矛兵争木金。巨投少量拆防，PK 不带，生产另占一座城堡。';
const SECOND_WEAKNESS = '中国没有手推炮和攻城技师，反制敌方火炮需要轻骑接近，受护卫与接敌条件限制';
const THIRD_WEAKNESS = '劲弩手单轮对高远甲重骑输出弱于精锐诸葛弩，且缺少手推炮与攻城技师';
const HIGH_WEAKNESS = '双金高耗，缺游侠、软甲与攻城技师；火箭术不强化诸葛弩';
const LOW_WEAKNESS = '纯步兵缺机动切攻城器；免金仅指训练 0 金，升级费另计';
const TARGET_ROUTE = `/formations?civ=Chinese&route=${TARGET_ID}`;
const TARGET_ENEMY_ROUTE = `${TARGET_ROUTE}&kind=rush&eg=1`;
const TARGET_URL = new RegExp(`#\\/formations\\?civ=Chinese&route=${TARGET_ID}$`);
const TARGET_TAB_URL = new RegExp(`#\\/formations\\?civ=Chinese&age=4&route=${TARGET_ID}$`);
const SECOND_TAB_URL = new RegExp(`#\\/formations\\?civ=Chinese&age=4&route=${SECOND_ID}$`);
const THIRD_TAB_URL = new RegExp(`#\\/formations\\?civ=Chinese&age=4&route=${THIRD_ID}$`);
const HIGH_TAB_URL = new RegExp(`#\\/formations\\?civ=Chinese&age=4&route=${HIGH_ID}$`);
const LOW_TAB_URL = new RegExp(`#\\/formations\\?civ=Chinese&age=4&route=${LOW_ID}$`);
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;
const THEMES = ['light', 'dark'] as const;
const INFANTRY_IDS = ['359', '567', '1903'];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const ROUTE_PANELS = [
  {
    id: TARGET_ID,
    title: TARGET_TITLE,
    weakness: WEAKNESS,
    blockTitle: '现在出什么 · 主力兵种',
    choices: 0,
    entityIds: [`formation-${TARGET_ID}-roster-unit-559`, `formation-${TARGET_ID}-roster-unit-546`, `formation-${TARGET_ID}-roster-unit-331`],
  },
  {
    id: SECOND_ID,
    title: SECOND_TITLE,
    weakness: SECOND_WEAKNESS,
    blockTitle: '现在出什么 · 主力兵种',
    choices: 0,
    entityIds: [`formation-${SECOND_ID}-roster-unit-1903`, `formation-${SECOND_ID}-roster-unit-546`, `formation-${SECOND_ID}-roster-unit-331`],
  },
  {
    id: THIRD_ID,
    title: THIRD_TITLE,
    weakness: THIRD_WEAKNESS,
    blockTitle: '现在出什么 · 必配主力',
    choices: 2,
    entityIds: [`formation-${THIRD_ID}-roster-unit-492`, `formation-${THIRD_ID}-roster-unit-546`],
  },
  {
    id: HIGH_ID,
    title: HIGH_TITLE,
    weakness: HIGH_WEAKNESS,
    blockTitle: '现在出什么 · 主力兵种',
    choices: 0,
    entityIds: [`formation-${HIGH_ID}-roster-unit-283`, `formation-${HIGH_ID}-roster-unit-559`, `formation-${HIGH_ID}-roster-unit-331`],
  },
  {
    id: LOW_ID,
    title: LOW_TITLE,
    weakness: LOW_WEAKNESS,
    blockTitle: '现在出什么 · 主力兵种',
    choices: 0,
    entityIds: [`formation-${LOW_ID}-roster-unit-359`, `formation-${LOW_ID}-roster-unit-6`],
  },
] as const;
const [TARGET_PANEL] = ROUTE_PANELS;
type RoutePanel = (typeof ROUTE_PANELS)[number];

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectChineseDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Chinese');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '559', qty: '14' },
    { uid: '546', qty: '14' },
  ]);
  const rowIds = decoded.input.a.rows.map((row) => row.uid);
  expect(rowIds).not.toContain('331');
  for (const id of INFANTRY_IDS) expect(rowIds).not.toContain(id);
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

function expectChineseProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('techs'), params.get('rows')]).toEqual(['Chinese', '4', '', '559:82:1,546:101:1,331:82:1']);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Chinese', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 559, building: 82, count: '1' },
    { unit: 546, building: 101, count: '1' },
    { unit: 331, building: 82, count: '1' },
  ]);
  const rowUnits = decoded.config.rows.map((row) => String(row.unit));
  for (const id of INFANTRY_IDS) expect(rowUnits).not.toContain(id);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Chinese formation production href');
  return { duel, production };
}

async function expectWeaknessComplete(page: Page, label: string): Promise<void> {
  const weakness = page.locator('.fm-weakness-text');
  await expect(weakness).toHaveText(WEAKNESS);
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
  expect(metrics.lines, `${label} 短板完整换行`).toBeGreaterThan(1);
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

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(5);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(TARGET_TITLE);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(SECOND_TITLE);
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText(THIRD_TITLE);
  await expect(tabs.nth(3).locator('.formation-tab-title')).toHaveText(HIGH_TITLE);
  await expect(tabs.nth(4).locator('.formation-tab-title')).toHaveText(LOW_TITLE);
}

async function expectRoutePanel(page: Page, route: RoutePanel): Promise<void> {
  await expectTabOrder(page);
  await expect(page.locator(`#formation-tab-${route.id}`)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('formations-result').locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);

  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${route.id}`);
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${route.id}`);
  await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(route.choices);
  if (route.choices) {
    await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  }
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([...route.entityIds]);
  expect(new Set(entityIds).size).toBe(entityIds.length);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  if (route.id !== TARGET_ID) {
    for (const id of TARGET_PANEL.entityIds) await expect(page.locator(`#${id}`)).toHaveCount(0);
    await expect(page.locator(`#formation-${TARGET_ID}-support-building-235`)).toHaveCount(0);
  }
}

async function expectFirstCardStructure(page: Page): Promise<void> {
  await expectRoutePanel(page, TARGET_PANEL);
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  await expect(panel.locator(`#formation-${TARGET_ID}-support-building-235`)).toHaveAttribute('href', '#/building/235?civ=Chinese');
}

async function expectEntityRoundTrip(page: Page, uid: number, zh: string, initialActions: { duel: string | null; production: string }): Promise<void> {
  const entity = page.locator(`#formation-${TARGET_ID}-roster-unit-${uid}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${uid}?civ=Chinese`);
  await expect(entity).toContainText(zh);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(zh);
  expect(new URL(page.url()).hash).toBe(`#/unit/${uid}?civ=Chinese`);
  await page.goBack();
  await expect(page).toHaveURL(TARGET_TAB_URL);
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

test('中国诸葛弩旧锚点与中性入口落地、三路线独立结构与单位资料精准回焦', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const viewport = { width: 1280, height: 700 };
  await openHash('/about-data', { ready: 'main', viewport });
  await page.goto(`./#/civ/Chinese#formation-${TARGET_ID}`);
  await expect(page).toHaveURL(TARGET_URL);
  await expect(page.locator(`#formation-${TARGET_ID}`)).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });

  await openHash('/civ/Chinese#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Chinese$/);
  await expect(page.locator('#formation-chinese-feudal-archers')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Chinese&age=4$/);
  await expect(page.getByTestId('formations-result')).toBeVisible();
  await expect(page.locator(`#formation-${TARGET_ID}`)).toBeVisible();

  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport });
  await expectFirstCardStructure(page);
  await expectWeaknessComplete(page, '1280 首条结构');

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(SECOND_TAB_URL);
  await expectRoutePanel(page, ROUTE_PANELS[1]);

  await tabs.nth(2).click();
  await expect(page).toHaveURL(THIRD_TAB_URL);
  await expectRoutePanel(page, ROUTE_PANELS[2]);

  await tabs.nth(3).click();
  await expect(page).toHaveURL(HIGH_TAB_URL);
  await expectRoutePanel(page, ROUTE_PANELS[3]);

  await tabs.nth(4).click();
  await expect(page).toHaveURL(LOW_TAB_URL);
  await expectRoutePanel(page, ROUTE_PANELS[4]);

  await tabs.nth(0).click();
  await expect(page).toHaveURL(TARGET_TAB_URL);
  await expectFirstCardStructure(page);

  const initialActions = await readActionHrefs(page);
  for (const [uid, zh] of [
    [559, '精锐诸葛弩'],
    [546, '轻型骑兵'],
    [331, '巨型投石机'],
  ] as const) {
    await expectEntityRoundTrip(page, uid, zh, initialActions);
  }
});

test('中国诸葛弩混编 PK 与持续生产实点带入、行配置和正常产出', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const actions = await readActionHrefs(page);
  expect(actions.duel).toBeNull();
  expectChineseProductionQuery(queryFromHref(actions.production));

  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectChineseProductionQuery(hashParams(page));

  await openHash(TARGET_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const enemyActions = await readActionHrefs(page);
  expect(enemyActions.duel).toBeTruthy();
  expectChineseDuelQuery(queryFromHref(enemyActions.duel!));
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('巨型投石机');

  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectChineseDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Chinese');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '559');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '546');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('14');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('14');
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectChineseProductionQuery(hashParams(page));
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Chinese');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByTestId('production-row')).toHaveCount(3);
  for (const [index, unit, building] of [
    [0, '559', '82'],
    [1, '546', '101'],
    [2, '331', '82'],
  ] as const) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', unit);
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(building);
    await expect(page.locator(`#production-count-${index}`)).toHaveValue('1');
  }
  await expect(page.getByTestId('production-total')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
});

test('中国诸葛弩七组断点浅深主题完整换行、零横溢、数字单行与 44×44 热区', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of THEMES) {
      const label = `${width}px ${theme}`;
      await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
      await expect(page).toHaveURL(TARGET_URL);
      await expectFirstCardStructure(page);
      await expectWeaknessComplete(page, label);
      await expectNoClippedKeyText(page, label);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectUnobscured44Targets(page.locator('[data-testid="formations-page"] :is(button, a.fm-btn, a.fm-roster-unit-link)'), `${label} 按钮与链接热区`);
    }
  }
});
