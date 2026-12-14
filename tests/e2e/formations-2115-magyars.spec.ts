import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const ROUTE_ID = 'magyars-huszar-hca';
const DIRECT_ROUTE = `/formations?civ=Magyars&route=${ROUTE_ID}`;
const DIRECT_URL = new RegExp(`#\\/formations\\?civ=Magyars&route=${ROUTE_ID}$`);
const TITLE = '城堡＋精锐马扎尔骠骑＋重装骑射手＋巨投';
const WEAKNESS = '有退路用骠骑，研究科维尼安军队后才从35食45金改为80食。重骑压线补兵营长戟，巨投占城堡又要机动可先用马厩翼骑';
const MAGYARS_A_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '436', '437', '515'];
const FRANKS_A_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ENTITIES = [
  { kind: 'unit', id: 871, zh: '精锐马扎尔骠骑' },
  { kind: 'unit', id: 474, zh: '重装骑射手' },
  { kind: 'unit', id: 331, zh: '巨型投石机' },
  { kind: 'building', id: 82, zh: '城堡' },
  { kind: 'tech', id: 514, zh: '科维尼安军队' },
  { kind: 'tech', id: 515, zh: '反曲弓' },
] as const;

type EntityKind = (typeof ENTITIES)[number]['kind'];

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectMagyarsDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Magyars');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(MAGYARS_A_TECHS);
  expect(decoded.input.a.rows).toEqual([
    { uid: '871', qty: '10' },
    { uid: '474', qty: '10' },
  ]);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('331');
  expect(decoded.input.a.buildings).toBeUndefined();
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

function expectMagyarsProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Magyars',
    '4',
    '3',
    '1',
    '',
    '871:82:1,474:87:1,331:82:1',
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Magyars', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 871, building: 82, count: '1' },
    { unit: 474, building: 87, count: '1' },
    { unit: 331, building: 82, count: '1' },
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Magyars formation action href');
  return { duel, production };
}

async function expectMagyarsCard(page: Page): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(result.getByRole('tab')).toHaveCount(0);
  await expect(result.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel).not.toHaveAttribute('role', 'tabpanel');
  await expect(panel.locator(`#formation-${ROUTE_ID}`)).toHaveText(TITLE);
  await expect(panel.locator('.formation-age-badge')).toContainText('帝王时代');
  await expect(panel.locator('.formation-block > h4').nth(0)).toHaveText('现在出什么 · 主力兵种');
  await expect(panel.locator('.formation-block > h4').nth(1)).toHaveText('关键支点');
  await expect(panel.locator('.formation-choice')).toHaveCount(0);
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(ENTITIES.map(({ kind, id }) => `formation-${ROUTE_ID}-${kind}-${id}`));
  for (const entity of ENTITIES) {
    const link = page.locator(`#formation-${ROUTE_ID}-${entity.kind}-${entity.id}`);
    await expect(link).toHaveAttribute('href', `#/${entity.kind}/${entity.id}?civ=Magyars`);
    await expect(link).toContainText(entity.zh);
  }
  await expect(panel.locator('.formation-weakness p')).toHaveText(WEAKNESS);
  await expect(panel.locator('.formation-action')).toHaveCount(2);
  await expect(panel.locator('.formation-action-hint')).toContainText('巨型投石机只带入生产。');
  await expect(panel.locator('.formation-action-hint')).toContainText('按本文明与当前时代带入主力混编 PK 与持续生产。');
}

async function expectEntityRoundTrip(
  page: Page,
  entity: { kind: EntityKind; id: number; zh: string },
  initialActions: { duel: string; production: string },
): Promise<void> {
  const domId = `formation-${ROUTE_ID}-${entity.kind}-${entity.id}`;
  const link = page.locator(`#${domId}`);
  await expect(link).toHaveCount(1);
  await link.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await link.click();
  await expect(page.locator(`#${entity.kind} h1`)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(`#${entity.kind} h1`)).toContainText(entity.zh);
  expect(new URL(page.url()).hash).toBe(`#/${entity.kind}/${entity.id}?civ=Magyars`);
  await page.goBack();
  await expect(page).toHaveURL(DIRECT_URL, { timeout: 10_000 });
  await expect(link).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

test('马扎尔旧锚点直达单卡标题、无签结构、中性入口与 56 字短板', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  await page.goto(`./#/civ/Magyars#formation-${ROUTE_ID}`);
  await expect(page).toHaveURL(DIRECT_URL);
  await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeFocused({ timeout: 15_000 });
  await expectMagyarsCard(page);
  expect(WEAKNESS).toHaveLength(56);
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });

  await openHash('/civ/Magyars#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Magyars$/);
  await expect(page.locator('#formation-magyars-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Magyars&age=4$/);
  await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectMagyarsCard(page);
});

test('马扎尔三单位与城堡双独特科技详情往返均精准回焦且动作链接不变', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectMagyarsCard(page);
  const initialActions = await readActionHrefs(page);
  expectMagyarsDuelQuery(queryFromHref(initialActions.duel));
  expectMagyarsProductionQuery(queryFromHref(initialActions.production));
  for (const entity of ENTITIES) await expectEntityRoundTrip(page, entity, initialActions);
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('马扎尔双工具默认带入：PK 排除巨投、生产三行且 techs 为空', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectMagyarsDuelQuery(queryFromHref(initialActions.duel));
  expectMagyarsProductionQuery(queryFromHref(initialActions.production));

  await page.locator('.formation-action-primary').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectMagyarsDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '871');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '474');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
  expect(hashParams(page).get('ma') ?? '').not.toContain('331');
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(DIRECT_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await page.locator('.formation-action-secondary').click();
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectMagyarsProductionQuery(hashParams(page));
  await expect(page.getByTestId('production-row')).toHaveCount(3);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '871');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '474');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await expect(page.locator('#production-unit-2')).toHaveAttribute('data-value', '331');
  await expect(page.locator('#production-building-2')).toHaveValue('82');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
});

test('马扎尔单卡 1280 与 390 双宽浅深主题零横溢且数字零折行', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${viewport.width}px ${theme}`;
      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme, waitFonts: true });
      await expectMagyarsCard(page);
      await expectNoHorizontalOverflow(page, `${label} 阵容页零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字零折行`);
    }
  }
});
