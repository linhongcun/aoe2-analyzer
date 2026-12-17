import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const ROUTE_ID = 'magyars-huszar-hca';
const HIGH_ID = 'magyars-paladin-hca-trebuchet';
const LOW_ID = 'magyars-huszar-trash-zero-gold';
const DIRECT_ROUTE = `/formations?civ=Magyars&route=${ROUTE_ID}`;
const ENEMY_ROUTE = `/formations?civ=Magyars&route=${ROUTE_ID}&kind=rush&eg=1`;
const DIRECT_URL = new RegExp(`#\\/formations\\?civ=Magyars&route=${ROUTE_ID}$`);
const TITLE = '城堡＋精锐马扎尔骠骑＋重装骑射手＋巨投';
const HIGH_TITLE = '游侠＋反曲弓重装骑射手＋巨型投石机';
const LOW_TITLE = '免金骠骑＋精锐掷矛／长戟前置';
const WEAKNESS = '有退路用骠骑，研究科维尼安军队后才从35食45金改为80食。重骑压线补兵营长戟，巨投占城堡又要机动可先用马厩翼骑';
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

function entityDomId(kind: EntityKind, id: number): string {
  return `formation-${ROUTE_ID}-${kind === 'unit' ? 'roster-unit' : `support-${kind}`}-${id}`;
}

function tabUrlPattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Magyars&age=4&route=${routeId}$`);
}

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
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '871', qty: '14' },
    { uid: '474', qty: '14' },
  ]);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('331');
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

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Magyars formation production href');
  return { duel, production };
}

async function expectMagyarsCard(page: Page): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, title] of [TITLE, HIGH_TITLE, LOW_TITLE].entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(title);
  }
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel).toHaveAttribute('id', `formation-panel-${ROUTE_ID}`);
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${ROUTE_ID}`);
  await expect(panel.locator(`#formation-${ROUTE_ID}`)).toHaveText(TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  await expect(panel.getByTestId('fm-support-pills')).toContainText('升级前置与关键支点');
  await expect(panel.locator('.fm-choice-inline .ux-choice')).toHaveCount(0);
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(ENTITIES.filter(({ kind }) => kind === 'unit').map(({ kind, id }) => entityDomId(kind, id)));
  for (const entity of ENTITIES) {
    const link = page.locator(`#${entityDomId(entity.kind, entity.id)}`);
    await expect(link).toHaveAttribute('href', `#/${entity.kind}/${entity.id}?civ=Magyars`);
    await expect(link).toContainText(entity.zh);
  }
  await expect(panel.locator('.fm-weakness-text')).toHaveText(WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
}

async function expectEntityRoundTrip(
  page: Page,
  entity: { kind: EntityKind; id: number; zh: string },
  initialActions: { duel: string | null; production: string },
): Promise<void> {
  const domId = entityDomId(entity.kind, entity.id);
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

test('马扎尔旧锚点直达首卡标题、三签结构、三档入口与 56 字短板', async ({ page, openHash }) => {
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
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Magyars&age=4$/);
  await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectMagyarsCard(page);
  await expect(page.getByTestId('fm-tier-card-high')).toContainText(HIGH_TITLE);
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('精锐马扎尔骠骑＋精锐掷矛手');

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabUrlPattern(HIGH_ID));
  await expect(page.locator(`#formation-${HIGH_ID}`)).toHaveText(HIGH_TITLE);
  await expect(page.locator(`#formation-${HIGH_ID}-support-tech-515`)).toContainText('反曲弓');
  await expect(page.locator(`#formation-${HIGH_ID}-support-tech-514`)).toHaveCount(0);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');

  await tabs.nth(2).click();
  await expect(page).toHaveURL(tabUrlPattern(LOW_ID));
  await expect(page.locator(`#formation-${LOW_ID}`)).toHaveText(LOW_TITLE);
  await expect(page.getByTestId('formation-route-panel').locator('.fm-choice-inline .ux-choice')).toHaveCount(2);
  await expect(page.locator(`#formation-${LOW_ID}-support-tech-514`)).toContainText('科维尼安军队');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('675 金');
  await page.getByTestId('fm-cost-tech-514').click();
  await expect(page).toHaveURL(/ctech=514/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');

  await tabs.nth(0).click();
  await expect(page).toHaveURL(tabUrlPattern(ROUTE_ID));
  await expectMagyarsCard(page);
});

test('马扎尔三单位与城堡双独特科技详情往返均精准回焦且动作链接不变', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectMagyarsCard(page);
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  expectMagyarsProductionQuery(queryFromHref(initialActions.production));
  for (const entity of ENTITIES) await expectEntityRoundTrip(page, entity, initialActions);
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('马扎尔双工具默认带入：PK 排除巨投、生产三行且 techs 为空', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash(ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('巨型投石机');
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectMagyarsDuelQuery(queryFromHref(initialActions.duel!));
  expectMagyarsProductionQuery(queryFromHref(initialActions.production));

  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectMagyarsDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '871');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '474');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('14');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('14');
  await expect(page.locator('#mix-a-unit-2')).toHaveCount(0);
  expect(hashParams(page).get('ma') ?? '').not.toContain('331');
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page.locator('#fm-duel')).toBeVisible({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await openProductionViaConfirm(page);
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
