import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const TARGET_ID = 'bulgarians-bagains-ths-siege';
const KREPOST_ID = 'bulgarians-krepost-konnik';
const STIRRUPS_ID = 'bulgarians-stirrups-cav-hca-siege';
const TARGET_ROUTE = `/formations?civ=Bulgarians&route=${TARGET_ID}`;
const TARGET_ENEMY_ROUTE = `${TARGET_ROUTE}&kind=rush&eg=1`;
const TARGET_URL = new RegExp(`#\\/formations\\?civ=Bulgarians&route=${TARGET_ID}$`);
const TARGET_ENEMY_URL = new RegExp(`#\\/formations\\?civ=Bulgarians&route=${TARGET_ID}&kind=rush&eg=1$`);
const TARGET_TAB_URL = new RegExp(`#\\/formations\\?civ=Bulgarians&age=4&route=${TARGET_ID}$`);
const TITLE = '协议双手剑＋攻城';
const WEAKNESS = '步兵腿短、远甲低，怕强弓。重投清密集兵要控火防误伤，难控可换重弩炮。拆防选重冲。协议须在城堡研究，营垒也不能出巨投';
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;
const THEMES = ['light', 'dark'] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = [
  { id: KREPOST_ID, title: '前线营垒＋保加利亚骑兵＋攻城器', age: '城堡时代' },
  { id: STIRRUPS_ID, title: '马镫骑兵＋重骑射', age: '帝王时代' },
  { id: TARGET_ID, title: TITLE, age: '帝王时代' },
] as const;
const IMPERIAL_ROUTES = ROUTES.filter((route) => route.age === '帝王时代');
const UNITS = [
  { id: 473, zh: '双手剑士' },
  { id: 588, zh: '重型投石车' },
  { id: 548, zh: '重型冲车' },
  { id: 542, zh: '重型弩炮' },
] as const;

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectBulgariansDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Bulgarians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '473', qty: '24' },
    { uid: '588', qty: '6' },
  ]);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('548');
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('542');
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

function expectBulgariansProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Bulgarians',
    '4',
    '3',
    '1',
    '',
    '473:12:1,588:49:1',
  ]);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Bulgarians', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 473, building: 12, count: '1' },
    { unit: 588, building: 49, count: '1' },
  ]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Bulgarians formation production href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(3);
  for (const [index, route] of IMPERIAL_ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
  }
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText('长戟兵＋马镫翼骑兵／精锐掷矛手');
}

async function expectSelectedTab(page: Page, routeId: string): Promise<void> {
  const result = page.getByTestId('formations-result');
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(page.locator(`#formation-tab-${routeId}`)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator(`#formation-tab-${routeId}`)).toHaveAttribute('tabindex', '0');
  await expect(page.locator(`#formation-tab-${routeId}`)).toHaveAttribute('aria-controls', `formation-panel-${routeId}`);
  await expect(page.getByTestId('formation-route-panel')).toHaveAttribute('id', `formation-panel-${routeId}`);
}

async function expectTargetCard(page: Page): Promise<void> {
  await expectTabOrder(page);
  await expectSelectedTab(page, TARGET_ID);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${TARGET_ID}`)).toHaveText(TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  await expect(panel.getByTestId('fm-support-pills')).toContainText('升级前置与关键支点');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(3);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(choices.nth(2)).toHaveAttribute('aria-pressed', 'false');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${TARGET_ID}-roster-unit-473`, `formation-${TARGET_ID}-roster-unit-588`]);
  await expect(panel.locator(`#formation-${TARGET_ID}-support-tech-686`)).toHaveAttribute('href', '#/tech/686?civ=Bulgarians');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
}

async function expectTextReadable(page: Page, label: string): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  for (const locator of [panel.locator(`#formation-${TARGET_ID}`), panel.locator('.fm-weakness-text')]) {
    const metrics = await locator.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        textOverflow: style.textOverflow,
      };
    });
    expect(metrics.scrollWidth, `${label} 文本无横向裁切`).toBeLessThanOrEqual(metrics.clientWidth + 1);
    expect(metrics.scrollHeight, `${label} 文本无纵向裁切`).toBeLessThanOrEqual(metrics.clientHeight + 1);
    expect(metrics.textOverflow, `${label} 文本无省略`).not.toBe('ellipsis');
  }
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function expectEntityRoundTrip(page: Page, entityId: string, href: string, ready: 'unit' | 'tech', returnPattern: RegExp = TARGET_URL): Promise<void> {
  const actionsBefore = await readActionHrefs(page);
  const entity = page.locator(`#${entityId}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', href);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  if (ready === 'unit') {
    await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  } else {
    await expect(page.locator('#tech h1')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#tech h1')).toContainText('协议');
    await expect(page.locator('#tech .td-tag').filter({ hasText: '城堡' }).first()).toBeVisible();
    const cost = page.locator('[data-t="catalog-cost"]');
    await expect(cost).toContainText('900');
    await expect(cost).toContainText('450');
  }
  expect(new URL(page.url()).hash).toBe(href);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern, { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(actionsBefore);
}

test('保加利亚旧锚点单向落地、封建默认入口、帝王双签顺序与目标卡精确结构', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  await page.goto(`./#/civ/Bulgarians#formation-${TARGET_ID}`);
  await expect(page).toHaveURL(TARGET_URL);
  await expect(page.locator(`#formation-${TARGET_ID}`)).toBeFocused({ timeout: 15_000 });
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });

  await openHash('/civ/Bulgarians#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Bulgarians$/);
  await expect(page.locator('#formation-bulgarians-feudal-men-at-arms')).toBeVisible({ timeout: 15_000 });

  await openHash(`/formations?civ=Bulgarians&route=${KREPOST_ID}`, { ready: `#formation-${KREPOST_ID}`, viewport, theme: 'light' });
  await expect(page.getByTestId('formations-result').getByRole('tab')).toHaveCount(0);
  await expect(page.locator(`#formation-${KREPOST_ID}`)).toHaveText(ROUTES[0]!.title);
  await expect(page.locator('[aria-current="step"]')).toContainText('城堡时代');

  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport, theme: 'light' });
  await expectTargetCard(page);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Bulgarians&age=4&route=${STIRRUPS_ID}$`));
  await expect(tabs.nth(0)).toBeFocused({ timeout: 10_000 });
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(TARGET_TAB_URL);
  await expectTargetCard(page);
});

test('保加利亚第三卡单位与协议资料逐个实点后退精准回焦且不污染动作链接', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectTargetCard(page);
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  expectBulgariansProductionQuery(queryFromHref(initialActions.production));
  for (const unit of UNITS.slice(0, 2)) {
    const entity = page.locator(`#formation-${TARGET_ID}-roster-unit-${unit.id}`);
    await expect(entity).toContainText(unit.zh);
    await expectEntityRoundTrip(page, `formation-${TARGET_ID}-roster-unit-${unit.id}`, `#/unit/${unit.id}?civ=Bulgarians`, 'unit');
  }
  for (const [unit, choiceIndex] of [
    [UNITS[2], 1],
    [UNITS[3], 2],
  ] as const) {
    await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-${unit.id}`)).toHaveCount(0);
    await page.getByTestId(`fm-choice-${choiceIndex}`).click();
    await expect(page).toHaveURL(new RegExp(`pick=${unit.id}`));
    const entity = page.locator(`#formation-${TARGET_ID}-roster-unit-${unit.id}`);
    await expect(entity).toContainText(unit.zh);
    await expectEntityRoundTrip(
      page,
      `formation-${TARGET_ID}-roster-unit-${unit.id}`,
      `#/unit/${unit.id}?civ=Bulgarians`,
      'unit',
      new RegExp(`#\\/formations\\?civ=Bulgarians&age=4&route=${TARGET_ID}&pick=${unit.id}$`),
    );
    await page.getByTestId('fm-choice-0').click();
    await expect(page).not.toHaveURL(/pick=/);
  }
  const tech = page.locator(`#formation-${TARGET_ID}-support-tech-686`);
  await expect(tech).toContainText('协议');
  await expectEntityRoundTrip(page, `formation-${TARGET_ID}-support-tech-686`, '#/tech/686?civ=Bulgarians', 'tech', TARGET_TAB_URL);
  expectBulgariansProductionQuery(queryFromHref(initialActions.production));
});

test('保加利亚混编 PK 实点带入、默认空科技与协议勾选、手动替换两组攻城器且回退不污染', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(TARGET_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectBulgariansDuelQuery(queryFromHref(initialActions.duel!));
  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectBulgariansDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '473');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '588');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('24');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('6');
  await expect(page.locator('#mix-a-tech-686')).not.toBeChecked();

  for (const replacement of [
    { id: '548', zh: '重型冲车' },
    { id: '542', zh: '重型弩炮' },
  ] as const) {
    await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', replacement.zh, replacement.id);
    await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '473');
    await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', replacement.id);
    await expect(page.locator('#mix-a-qty-0')).toHaveValue('24');
    await expect(page.locator('#mix-a-qty-1')).toHaveValue('6');
    await expect
      .poll(() => JSON.parse(hashParams(page).get('ma')!).rows)
      .toEqual([
        { uid: '473', qty: '24' },
        { uid: replacement.id, qty: '6' },
      ]);
  }
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(TARGET_ENEMY_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectBulgariansDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '588');
  await expect(page.locator('#mix-a-tech-686')).not.toBeChecked();
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
});

test('保加利亚持续生产实点带入、手动替换两组攻城器且回退不污染', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectBulgariansProductionQuery(queryFromHref(initialActions.production));
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectBulgariansProductionQuery(hashParams(page));
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '473');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '588');
  await expect(page.locator('#production-building-1')).toHaveValue('49');
  await expect(page.locator('#production-count-1')).toHaveValue('1');

  for (const replacement of [
    { id: '548', zh: '重型冲车' },
    { id: '542', zh: '重型弩炮' },
  ] as const) {
    await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', replacement.zh, replacement.id);
    await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '473');
    await expect(page.locator('#production-building-0')).toHaveValue('12');
    await expect(page.locator('#production-count-0')).toHaveValue('1');
    await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', replacement.id);
    await expect(page.locator('#production-building-1')).toHaveValue('49');
    await expect(page.locator('#production-count-1')).toHaveValue('1');
    await expect.poll(() => hashParams(page).get('rows')).toBe(`473:12:1,${replacement.id}:49:1`);
    await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
  }

  await page.goBack();
  await expect(page).toHaveURL(TARGET_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectBulgariansProductionQuery(hashParams(page));
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '588');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
});

test.describe('保加利亚阵容读取失败恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('拦截阵容分包后显示真实共享错误态并重试恢复第三卡', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    let failModule = true;
    await page.route(/\/assets\/civFormations-[^/]+\.js(?:\?.*)?$/, (route) => {
      if (failModule) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash(TARGET_ROUTE, { ready: '[data-testid="formations-error"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expect(page.getByTestId('formations-error')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('formations-error')).toContainText('配兵建议加载失败');
    await expect(page.getByTestId('formations-error')).toContainText('已保留保加利亚、封建时代和所选路线。');
    await expect(page.locator('#fm-production-confirm')).toHaveCount(0);
    await expect(page.locator('#fm-duel')).toHaveCount(0);
    failModule = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator(`#formation-${TARGET_ID}`)).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(TARGET_URL);
    await expectTargetCard(page);
    await page.unrouteAll({ behavior: 'wait' });
  });
});

test('保加利亚第三卡七组断点浅深主题完整排版、零横溢、数字零折行与热区无遮挡', async ({ page, openHash }) => {
  test.setTimeout(420_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of THEMES) {
      const label = `${width}px ${theme}`;
      await openHash(TARGET_ROUTE, {
        ready: `#formation-${TARGET_ID}`,
        viewport: { width, height: width <= 480 ? 844 : 900 },
        theme,
        waitFonts: true,
      });
      await expectTargetCard(page);
      await expectTextReadable(page, label);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectUnobscured44Targets(
        page.locator('[data-testid="formations-result"] :is(button, a.fm-btn, a.fm-roster-unit-link)'),
        `${label} 热区无遮挡且不小于 44×44`,
      );
    }
  }
});
