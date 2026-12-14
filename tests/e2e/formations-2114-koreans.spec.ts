import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const TARGET_ID = 'koreans-war-wagon-halberdier';
const SECOND_ID = 'koreans-fire-lancer-garrison';
const TARGET_ROUTE = `/formations?civ=Koreans&route=${TARGET_ID}`;
const TARGET_URL = new RegExp(`#\\/formations\\?civ=Koreans&route=${TARGET_ID}$`);
const TARGET_TAB_URL = new RegExp(`#\\/formations\\?civ=Koreans&age=4&route=${TARGET_ID}$`);
const TARGET_TITLE = '精锐高丽战车／折扣劲弩手＋长戟兵';
const SECOND_TITLE = '前线箭塔＋驻扎精锐火矛兵＋攻城器';
const TARGET_WEAKNESS = '战车出手慢，须靠长戟掩护。遇步兵护弓且城堡忙，靶场可补劲弩，省木但成群更费金。推进按需另补攻城器。';
const SECOND_WEAKNESS = '驻军占人口且箭塔耗石，前线施工被骚扰时投入难以回收';
const KOREANS_A_TECHS = ['39', '47', '67', '68', '74', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602'];
const FRANKS_A_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const UNITS = [
  { id: 359, zh: '长戟兵' },
  { id: 829, zh: '精锐高丽战车' },
  { id: 492, zh: '劲弩手' },
] as const;

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectKoreansDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Koreans');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(KOREANS_A_TECHS);
  expect(decoded.input.a.rows).toEqual([
    { uid: '359', qty: '10' },
    { uid: '829', qty: '10' },
  ]);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('492');
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_A_TECHS);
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

function expectKoreansProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Koreans',
    '4',
    '3',
    '1',
    '',
    '359:12:1,829:82:1',
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Koreans', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 359, building: 12, count: '1' },
    { unit: 829, building: 82, count: '1' },
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Koreans formation action href');
  return { duel, production };
}

async function expectTargetCard(page: Page): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(TARGET_TITLE);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(SECOND_TITLE);
  await expect(page.locator(`#formation-tab-${TARGET_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${TARGET_ID}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${TARGET_ID}`);
  await expect(result.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel.locator(`#formation-${TARGET_ID}`)).toHaveText(TARGET_TITLE);
  await expect(panel.locator('.formation-age-badge')).toContainText('帝王时代');
  await expect(panel.locator('.formation-block > h4').first()).toHaveText('现在出什么 · 必配主力');
  await expect(panel.locator('.formation-choice-title')).toHaveText('择一搭档（按局势选一组，不同时必出）');
  const choices = panel.locator('.formation-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0).locator('.formation-choice-head small')).toHaveText('默认');
  await expect(choices.nth(1).locator('.formation-choice-head small')).toHaveCount(0);
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(UNITS.map(({ id }) => `formation-${TARGET_ID}-unit-${id}`));
  for (const unit of UNITS) {
    await expect(page.locator(`#formation-${TARGET_ID}-unit-${unit.id}`)).toHaveAttribute('href', `#/unit/${unit.id}?civ=Koreans`);
    await expect(page.locator(`#formation-${TARGET_ID}-unit-${unit.id}`)).toContainText(unit.zh);
  }
  await expect(panel.locator('.formation-weakness p')).toHaveText(TARGET_WEAKNESS);
  await expect(panel.locator('.formation-action')).toHaveCount(2);
  await expect(panel.locator('.formation-action-hint')).toContainText('当前带入「方案 1」主力，进页后可自由换兵与调量。');
}

async function expectEntityRoundTrip(page: Page, unit: { id: number; zh: string }, initialActions: { duel: string; production: string }): Promise<void> {
  const entity = page.locator(`#formation-${TARGET_ID}-unit-${unit.id}`);
  await expect(entity).toHaveCount(1);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(unit.zh);
  expect(new URL(page.url()).hash).toBe(`#/unit/${unit.id}?civ=Koreans`);
  await page.goBack();
  await expect(page).toHaveURL(TARGET_URL, { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

test('高丽战车旧锚点单向落地、中性入口、两签切换与 49 字短板', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  await page.goto(`./#/civ/Koreans#formation-${TARGET_ID}`);
  await expect(page).toHaveURL(TARGET_URL);
  await expect(page.locator(`#formation-${TARGET_ID}`)).toBeFocused({ timeout: 15_000 });
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });

  await openHash('/civ/Koreans#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Koreans$/);
  await expect(page.locator('#formation-koreans-feudal-archers')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Koreans&age=4$/);
  await expect(page.locator(`#formation-${TARGET_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectTargetCard(page);
  expect(TARGET_WEAKNESS).toHaveLength(49);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Koreans&age=4&route=${SECOND_ID}$`));
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(`#formation-${SECOND_ID}`)).toHaveText(SECOND_TITLE);
  await expect(page.locator('.formation-weakness p')).toHaveText(SECOND_WEAKNESS);
  await expect(page.locator(`#formation-${SECOND_ID}-building-235`)).toHaveAttribute('href', '#/building/235?civ=Koreans');
  await tabs.nth(0).click();
  await expect(page).toHaveURL(TARGET_TAB_URL);
  await expectTargetCard(page);
});

test('高丽查看劲弩手资料返回不改默认动作链接并精确回焦', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectTargetCard(page);
  const initialActions = await readActionHrefs(page);
  expectKoreansDuelQuery(queryFromHref(initialActions.duel));
  expectKoreansProductionQuery(queryFromHref(initialActions.production));
  for (const unit of UNITS) await expectEntityRoundTrip(page, unit, initialActions);
  const arbalester = page.locator(`#formation-${TARGET_ID}-unit-492`);
  await expect(arbalester).toBeFocused();
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('高丽混编 PK 与持续生产默认带入长戟战车且排除劲弩', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectKoreansDuelQuery(queryFromHref(initialActions.duel));
  expectKoreansProductionQuery(queryFromHref(initialActions.production));

  await page.locator('.formation-action-primary').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectKoreansDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '829');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(TARGET_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await page.locator('.formation-action-secondary').click();
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectKoreansProductionQuery(hashParams(page));
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '829');
  await expect(page.locator('#production-building-1')).toHaveValue('82');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
});

test('高丽战车卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}px ${theme}`;
      await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport, theme, waitFonts: true });
      await expectTargetCard(page);
      await expectNoHorizontalOverflow(page, `${label} 阵容页零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
    }
  }
});
