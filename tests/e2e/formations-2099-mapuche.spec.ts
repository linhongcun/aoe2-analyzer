import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Locator, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const BOLAS_ID = 'mapuche-kona-bolas';
const SLINGER_ID = 'mapuche-kona-slinger';
const TARGET_ID = 'mapuche-imperial-bolas-hold';
const BOLAS_TITLE = '科那＋掷石绳骑兵';
const SLINGER_TITLE = '科那＋投石手';
const TARGET_TITLE = '精锐掷石绳骑兵配长戟兵或精锐科那';
const BOLAS_WEAKNESS = '科那缺血统与全部骑甲，开伤员增伤仍忌正面硬拼长矛、重骑与冠军，须靠掷石绳骑拉扯';
const SLINGER_WEAKNESS = '科那缺血统与全部骑甲，开伤员增伤仍忌正面硬拼长矛、重骑与冠军，须靠投石手掩护拉扯';
const TARGET_WEAKNESS = '长戟守点省金。科那缺骑甲，要留拉扯空间。布图马普另花食金研究，未研别算折扣。步兵压线可补投石手。';
const TARGET_ROUTE = `/formations?civ=Mapuche&route=${TARGET_ID}`;
const TARGET_ENEMY_ROUTE = `${TARGET_ROUTE}&kind=rush&eg=1`;
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;
const THEMES = ['light', 'dark'] as const;
const FULL_PRESET_EXTRA = ['93', '1379', '1380'];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const routeUrl = (id: string) => new RegExp(`#\\/formations\\?civ=Mapuche&route=${id}$`);
const tabUrl = (id: string, age: 3 | 4) => new RegExp(`#\\/formations\\?civ=Mapuche&age=${age}&route=${id}$`);

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectImperialDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Mapuche');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.techs).not.toContain('1379');
  expect(decoded.input.a.techs).not.toContain('1380');
  expect(decoded.input.a.rows).toEqual([
    { uid: '2571', qty: '15' },
    { uid: '359', qty: '15' },
  ]);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('2568');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] });
}

function expectCastleDuelQuery(params: URLSearchParams, secondUid: string): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Mapuche');
  expect(decoded.input.a.age).toBe('3');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '2566', qty: '15' },
    { uid: secondUid, qty: '15' },
  ]);
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '10' }] });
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

function expectImperialProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('techs'), params.get('rows')]).toEqual(['Mapuche', '4', '', '2571:87:1,359:12:1']);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Mapuche', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 2571, building: 87, count: '1' },
    { unit: 359, building: 12, count: '1' },
  ]);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(2568);
  expect(decoded.config.rows.map((row) => row.building)).not.toContain(109);
}

function expectCastleProductionQuery(params: URLSearchParams, secondUid: number): void {
  expect([params.get('civ'), params.get('age'), params.get('techs')]).toEqual(['Mapuche', '3', '']);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Mapuche', age: 3, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 2566, building: 82, count: '1' },
    { unit: secondUid, building: 87, count: '1' },
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Mapuche formation production href');
  return { duel, production };
}

async function expectWeaknessComplete(page: Page, text: string, label: string): Promise<void> {
  const weakness = page.locator('.fm-weakness-text');
  await expect(weakness).toHaveText(text);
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
  const width = Number(label.split('px')[0]);
  expect(metrics.lines, `${label} 短板完整呈现`).toBeGreaterThanOrEqual(width <= 390 ? 2 : 1);
  expect(metrics.scrollWidth, `${label} 短板无横向裁切`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollHeight, `${label} 短板无纵向裁切`).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.textOverflow, `${label} 短板无省略截断`).not.toBe('ellipsis');
  expect(metrics.whiteSpace, `${label} 短板允许换行`).not.toBe('nowrap');
}

async function expectNoClippedKeyText(page: Page, label: string): Promise<void> {
  const clipped = await page
    .locator(
      '[role="tab"] .formation-tab-title, [data-testid="formation-route-panel"] h3, .fm-choice-inline .ux-choice, .fm-weakness-text, .fm-roster-unit-link b, .fm-action-row .fm-btn',
    )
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

async function expectImperialPanel(page: Page): Promise<void> {
  const result = page.getByTestId('formations-result');
  await expect(result.getByRole('tab')).toHaveCount(2);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);

  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${TARGET_ID}`);
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${TARGET_ID}`);
  await expect(page.locator('[role="tabpanel"]')).toHaveCount(1);
  await expect(panel.locator(`#formation-${TARGET_ID}`)).toHaveText(TARGET_TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  const activeIds = await panel.locator('.fm-roster-list .fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(activeIds).toEqual([`formation-${TARGET_ID}-roster-unit-2571`, `formation-${TARGET_ID}-roster-unit-359`]);
  await expect(choices.nth(0)).toContainText('长戟兵');
  await expect(choices.nth(1)).toContainText('精锐科那');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${TARGET_ID}-roster-unit-2571`, `formation-${TARGET_ID}-roster-unit-359`]);
  expect(new Set(entityIds).size).toBe(entityIds.length);
  await expect(panel.locator('.fm-weakness-text')).toHaveText(TARGET_WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toContainText('持续生产');
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
}

async function expectEntityRoundTrip(page: Page, entity: Locator, uid: number, zh: string, routePattern: RegExp): Promise<void> {
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${uid}?civ=Mapuche`);
  await expect(entity).toContainText(zh);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
  const beforeY = await page.evaluate(() => window.scrollY);
  await entity.click();
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(zh);
  expect(new URL(page.url()).hash).toBe(`#/unit/${uid}?civ=Mapuche`);
  await page.goBack();
  await expect(page).toHaveURL(routePattern);
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - beforeY), { message: '返回后滚位恢复' }).toBeLessThanOrEqual(1);
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function rowCost(page: Page, index: number): Promise<Record<string, string>> {
  const entries = await page
    .getByTestId('production-row')
    .nth(index)
    .locator('.production-line-result > div')
    .first()
    .locator('.res')
    .evaluateAll((els) => els.map((el) => ({ name: el.querySelector('img')?.getAttribute('title') ?? '', value: (el.textContent ?? '').trim() })));
  return Object.fromEntries(entries.map((entry) => [entry.name, entry.value]));
}

async function mixedCombatSnapshot(page: Page): Promise<string[]> {
  return page
    .locator('[data-testid^="mix-a-row-"]')
    .evaluateAll((rows) =>
      rows.map((row) => [...row.querySelectorAll('.mix-stats')].map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()).join('|')),
    );
}

const mixedATechs = (page: Page) => decodeMixedDuel(hashParams(page)).input.a.techs;

test('马普切三条旧锚点单向落地、封建默认入口、城堡双签键盘循环与帝王单卡回焦', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const viewport = { width: 1280, height: 900 };
  for (const id of [TARGET_ID, BOLAS_ID, SLINGER_ID]) {
    await openHash('/about-data', { ready: 'main', viewport });
    await page.goto(`./#/civ/Mapuche#formation-${id}`);
    await expect(page).toHaveURL(routeUrl(id));
    await expect(page.locator(`#formation-${id}`)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Mapuche#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Mapuche$/);
  await expect(page.getByTestId('formations-result')).toBeVisible();
  await expect(page.locator('#formation-mapuche-feudal-archers')).toBeVisible();

  await openHash(`/formations?civ=Mapuche&route=${BOLAS_ID}`, { ready: `#formation-${BOLAS_ID}`, viewport });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(BOLAS_TITLE);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(SLINGER_TITLE);
  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrl(SLINGER_ID, 3));
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrl(BOLAS_ID, 3));
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(tabUrl(SLINGER_ID, 3));
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(tabUrl(BOLAS_ID, 3));
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(tabUrl(SLINGER_ID, 3));
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport });
  await expectImperialPanel(page);
  const initialActions = await readActionHrefs(page);
  for (const [uid, zh] of [
    [2571, '精锐掷石绳骑兵'],
    [359, '长戟兵'],
  ] as const) {
    await expectEntityRoundTrip(page, page.locator(`#formation-${TARGET_ID}-roster-unit-${uid}`), uid, zh, routeUrl(TARGET_ID));
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }

  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=2568/);
  await expect(page.getByTestId('fm-choice-1')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-359`)).toHaveCount(0);
  const altActions = await readActionHrefs(page);
  const altPattern = new RegExp(`#\\/formations\\?civ=Mapuche&age=4&route=${TARGET_ID}&pick=2568$`);
  await expectEntityRoundTrip(page, page.locator(`#formation-${TARGET_ID}-roster-unit-2568`), 2568, '精锐科那', altPattern);
  expect(await readActionHrefs(page)).toEqual(altActions);
});

test('马普切两条旧城堡线双宽冷开、等价带入与单位往返独立回焦', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const width of [390, 1280] as const) {
    for (const route of [
      { id: BOLAS_ID, title: BOLAS_TITLE, weakness: BOLAS_WEAKNESS, second: 2569, secondZh: '掷石绳骑兵', other: SLINGER_ID },
      { id: SLINGER_ID, title: SLINGER_TITLE, weakness: SLINGER_WEAKNESS, second: 185, secondZh: '投石手', other: BOLAS_ID },
    ] as const) {
      const viewport = { width, height: width < 500 ? 844 : 900 };
      await openHash(`/civ/Mapuche#formation-${route.id}`, { ready: `#formation-${route.id}`, viewport });
      await expect(page).toHaveURL(routeUrl(route.id));
      const panel = page.getByTestId('formation-route-panel');
      await expect(panel.locator(`#formation-${route.id}`)).toHaveText(route.title);
      await expect(panel.locator('[aria-current="step"]')).toContainText('城堡时代');
      await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
      await expect(panel.locator('.fm-weakness-text')).toHaveText(route.weakness);
      const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
      expect(entityIds).toEqual([`formation-${route.id}-roster-unit-2566`, `formation-${route.id}-roster-unit-${route.second}`]);
      const actions = await readActionHrefs(page);
      expect(actions.duel).toBeNull();
      expectCastleProductionQuery(queryFromHref(actions.production), route.second);
      if (width === 1280) {
        for (const [uid, zh] of [
          [2566, '科那'],
          [route.second, route.secondZh],
        ] as const) {
          await expectEntityRoundTrip(page, page.locator(`#formation-${route.id}-roster-unit-${uid}`), uid, zh, routeUrl(route.id));
          await expect(page.locator(`#formation-${route.other}-roster-unit-${uid}`)).toHaveCount(0);
        }
        await openHash(`/formations?civ=Mapuche&route=${route.id}&kind=rush&eg=1`, { ready: '#fm-duel', viewport });
        const enemyActions = await readActionHrefs(page);
        expect(enemyActions.duel).toBeTruthy();
        expectCastleDuelQuery(queryFromHref(enemyActions.duel!), String(route.second));
      }
    }
  }
});

test('马普切帝王路线单位 PK 实点带入、布图马普独立勾选与三档科技预设', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(TARGET_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const actions = await readActionHrefs(page);
  expect(actions.duel).toBeTruthy();
  expectImperialDuelQuery(queryFromHref(actions.duel!));
  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectImperialDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Mapuche');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '2571');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 60_000 });

  const beforeCostOnly = await mixedCombatSnapshot(page);
  const sideA = page.locator('.mix-side.side-a');
  const techDetails = sideA.locator('details.mix-techs');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  const malon = page.locator('#mix-a-tech-1379');
  const butalmapu = page.locator('#mix-a-tech-1380');
  const ballistics = page.locator('#mix-a-tech-93');
  await expect(malon).not.toBeChecked();
  await expect(butalmapu).not.toBeChecked();
  await expect(ballistics).not.toBeChecked();

  await butalmapu.check();
  await expect.poll(() => mixedATechs(page)).toEqual(['1380']);
  expect(await mixedCombatSnapshot(page)).toEqual(beforeCostOnly);
  await butalmapu.uncheck();
  await expect.poll(() => mixedATechs(page)).toEqual([]);

  await sideA.getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => mixedATechs(page)).toHaveLength(16);
  expect(mixedATechs(page)).toEqual(expect.arrayContaining(FULL_PRESET_EXTRA));
  await sideA.getByRole('button', { name: '无科技', exact: true }).click();
  await expect.poll(() => mixedATechs(page)).toHaveLength(0);
  await sideA.getByRole('button', { name: '满科技', exact: true }).click();
  await expect.poll(() => mixedATechs(page)).toHaveLength(16);
  expect(mixedATechs(page)).toEqual(expect.arrayContaining(FULL_PRESET_EXTRA));
  await expect(ballistics).toBeChecked();
  await expect(malon).toBeChecked();
  await expect(butalmapu).toBeChecked();
  await sideA.getByRole('button', { name: '无科技', exact: true }).click();
  await expect.poll(() => mixedATechs(page)).toHaveLength(0);
  await expect(ballistics).not.toBeChecked();
  await expect(malon).not.toBeChecked();
  await expect(butalmapu).not.toBeChecked();
});

test('马普切帝王路线持续生产实点带入、布图马普价格边界与精锐科那手动替换', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectImperialProductionQuery(queryFromHref(initialActions.production));
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectImperialProductionQuery(hashParams(page));
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Mapuche');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '2571');
  await expect(page.locator('#production-building-0')).toHaveValue('87');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  expect(await rowCost(page, 0)).toEqual({ 黄金: '55', 木材: '50' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '35', 木材: '25' });

  const butalmapu = page.getByRole('checkbox', { name: /布图马普/ });
  await expect(butalmapu).toHaveCount(1);
  await butalmapu.check();
  await expect.poll(() => hashParams(page).get('techs')).toBe('1380');
  expect(await rowCost(page, 0)).toEqual({ 黄金: '47', 木材: '42.5' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '35', 木材: '25' });
  await butalmapu.uncheck();
  await expect.poll(() => hashParams(page).get('techs')).toBe('');
  expect(await rowCost(page, 0)).toEqual({ 黄金: '55', 木材: '50' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '35', 木材: '25' });

  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '精锐科那', '2568');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '2568');
  await expect(page.locator('#production-building-1')).toHaveValue('82');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await expect.poll(() => hashParams(page).get('rows')).toBe('2571:87:1,2568:82:1');
  expect(await rowCost(page, 1)).toEqual({ 食物: '65', 黄金: '40' });
  await butalmapu.check();
  await expect.poll(() => hashParams(page).get('techs')).toBe('1380');
  expect(await rowCost(page, 0)).toEqual({ 黄金: '47', 木材: '42.5' });
  expect(await rowCost(page, 1)).toEqual({ 食物: '55', 黄金: '34' });

  await page.goBack();
  await expect(page).toHaveURL(routeUrl(TARGET_ID));
  const restoredActions = await readActionHrefs(page);
  expect(restoredActions).toEqual(initialActions);
  expectImperialProductionQuery(queryFromHref(restoredActions.production));
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectImperialProductionQuery(hashParams(page));
});

test('马普切帝王路线七组断点浅深主题完整换行、零横溢、数字单行与 44×44 热区', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of THEMES) {
      const label = `${width}px ${theme}`;
      await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
      await expect(page).toHaveURL(routeUrl(TARGET_ID));
      await expectImperialPanel(page);
      await expectWeaknessComplete(page, TARGET_WEAKNESS, label);
      await expectNoClippedKeyText(page, label);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectUnobscured44Targets(page.locator('[data-testid="formations-page"] :is(button, a.fm-btn, a.fm-roster-unit-link)'), `${label} 按钮与链接热区`);
    }
  }
});

test.describe('马普切阵容分包失败与重试恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('拦截阵容数据后显示既有错误文案，重试恢复帝王路线', async ({ page, openHash }) => {
    let failMod = true;
    await page.route(/\/assets\/civFormations-[^/]+\.js(?:\?.*)?$/, (route) => {
      if (failMod) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash(TARGET_ROUTE, { ready: '[data-testid="formations-error"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('formations-error')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('formations-error')).toContainText('配兵建议加载失败');
    await expect(page.getByTestId('formations-error')).toContainText('已保留马普切、封建时代和所选路线。');
    await expect(page.getByRole('button', { name: '重试', exact: true })).toBeEnabled();
    failMod = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator(`#formation-${TARGET_ID}`)).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(routeUrl(TARGET_ID));
    await page.unrouteAll({ behavior: 'wait' });
  });
});
