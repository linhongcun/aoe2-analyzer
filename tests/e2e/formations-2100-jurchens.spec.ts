import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Locator, type Page } from './fixtures';

const TARGET_ID = 'jurchens-steppe-siege-field';
const TOWER_ID = 'jurchens-fire-lancer-tower';
const CASTLE_ID = 'jurchens-castle-steppe-siege';
const TARGET_URL = `/formations?civ=Jurchens&route=${TARGET_ID}`;
const TARGET_ENEMY_URL = `${TARGET_URL}&kind=rush&eg=1`;
const TITLE = '野战前排选草原枪或铁浮屠，火药按需补';
const WEAKNESS = '开阔地可单用草原枪。先保前排数量，阵地压制再补掷弹兵或重型火箭推车。四种兵都耗金，铁浮屠的近战盾不挡远程攻击。';
const ROUTES = [
  { id: TARGET_ID, title: TITLE, age: '帝王时代' },
  { id: TOWER_ID, title: '前线大型箭塔＋精锐火矛兵＋翼骑＋攻城器', age: '帝王时代' },
  { id: CASTLE_ID, title: '城堡草原枪兵＋提前攻城技师火箭推车／弩炮', age: '城堡时代' },
] as const;
const IMPERIAL_ROUTES = ROUTES.slice(0, 2);
const HIGH_ID = 'jurchens-iron-pagoda-fire-lancer-steppe';
const LOW_ID = 'jurchens-halberdier-trash-zero-gold';
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;

function directUrlPattern(routeId = TARGET_ID): RegExp {
  return new RegExp(`#\\/formations\\?civ=Jurchens&route=${routeId}$`);
}

function enemyUrlPattern(routeId = TARGET_ID): RegExp {
  return new RegExp(`#\\/formations\\?civ=Jurchens&route=${routeId}&kind=rush&eg=1$`);
}

function tabUrlPattern(routeId = TARGET_ID): RegExp {
  return new RegExp(`#\\/formations\\?civ=Jurchens&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Jurchens formation production href');
  return { duel, production };
}

function expectTargetDuelParams(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a).toMatchObject({ civ: 'Jurchens', age: '4', techs: [], rows: [{ uid: '1372', qty: '30' }] });
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] });
}

function expectTargetProductionParams(params: URLSearchParams): void {
  expect(params.get('civ')).toBe('Jurchens');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  expect(params.get('rows')).toBe('1372:101:1');
}

async function expectReadableText(locator: Locator, label: string): Promise<void> {
  const metrics = await locator.evaluate((el) => {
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
  expect(metrics.lines, `${label} 已渲染文本`).toBeGreaterThanOrEqual(1);
  expect(metrics.scrollWidth, `${label} 无横向裁切`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollHeight, `${label} 无纵向裁切`).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.textOverflow, `${label} 无省略截断`).not.toBe('ellipsis');
  expect(metrics.whiteSpace, `${label} 允许自然换行`).not.toBe('nowrap');
}

async function expectSelectedTabState(page: Page, routeId: string, visibleCount = 4): Promise<void> {
  const result = page.getByTestId('formations-result');
  const selected = result.locator('[role="tab"][aria-selected="true"][tabindex="0"]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute('id', `formation-tab-${routeId}`);
  await expect(selected).toHaveAttribute('aria-controls', `formation-panel-${routeId}`);
  await expect(result.locator('[role="tab"][aria-selected="false"][tabindex="-1"]')).toHaveCount(visibleCount - 1);
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${routeId}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${routeId}`);
}

async function expectTargetRouteCard(page: Page): Promise<void> {
  const panel = page.getByTestId('formation-route-panel');
  await expectSelectedTabState(page, TARGET_ID);
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${TARGET_ID}`)).toHaveText(TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  await expect(panel.locator('.fm-choice-inline')).toHaveAttribute('aria-label', '主力方案');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(0)).toContainText('精锐草原枪兵');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(choices.nth(1)).toContainText('精锐铁浮屠');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${TARGET_ID}-roster-unit-1372`]);
}

async function expectNeighborRouteCard(page: Page, routeId: typeof TOWER_ID | typeof CASTLE_ID): Promise<void> {
  const route = ROUTES.find((item) => item.id === routeId)!;
  const panel = page.getByTestId('formation-route-panel');
  if (routeId === TOWER_ID) await expectSelectedTabState(page, routeId);
  else {
    await expect(page.getByTestId('formations-result').getByRole('tab')).toHaveCount(0);
    expect(await panel.getAttribute('id')).toBeNull();
    expect(await panel.getAttribute('aria-labelledby')).toBeNull();
  }
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${routeId}`)).toHaveText(route.title);
  await expect(panel.locator('[aria-current="step"]')).toContainText(route.age);
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual(
    routeId === TOWER_ID
      ? [`formation-${TOWER_ID}-roster-unit-1903`, `formation-${TOWER_ID}-roster-unit-441`]
      : [`formation-${CASTLE_ID}-roster-unit-1370`, `formation-${CASTLE_ID}-roster-unit-1904`],
  );
  if (routeId === TOWER_ID) {
    await expect(panel.locator(`#formation-${TOWER_ID}-support-building-235`)).toHaveAttribute('href', '#/building/235?civ=Jurchens');
    await expect(panel.locator(`#formation-${TOWER_ID}-support-tech-996`)).toHaveAttribute('href', '#/tech/996?civ=Jurchens');
    await expect(panel.locator(`#formation-${TOWER_ID}-support-tech-996`)).toContainText('强化堡垒');
  } else await expect(panel.locator(`#formation-${CASTLE_ID}-support-tech-377`)).toHaveAttribute('href', '#/tech/377?civ=Jurchens');
}

async function openUnitAndBack(page: Page, id: number, zh: string, mode: 'click' | 'enter', returnPattern: RegExp = directUrlPattern()): Promise<void> {
  const entity = page.locator(`#formation-${TARGET_ID}-roster-unit-${id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/unit/${id}?civ=Jurchens`);
  await expect(entity).toContainText(zh);
  if (mode === 'click') await entity.click();
  else {
    await entity.focus();
    await page.keyboard.press('Enter');
  }
  await expect(page).toHaveURL(new RegExp(`#\\/unit\\/${id}\\?civ=Jurchens$`));
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#unit h1')).toContainText(zh);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern, { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  const choices = page.getByTestId('formation-route-panel').locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
}

test('女真旧锚点单向落地、封建默认入口与帝王双签精确顺序键盘循环', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash('/about-data', { ready: '#about-data .src-table', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.goto(`./#/civ/Jurchens#formation-${TARGET_ID}`);
  await expect(page).toHaveURL(directUrlPattern());
  const heading = page.locator(`#formation-${TARGET_ID}`);
  await expect(heading).toBeVisible({ timeout: 15_000 });
  await expect(heading).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });

  await openHash('/civ/Jurchens#more', { ready: '[data-testid="civ-tool-formations"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const entry = page.getByTestId('civ-tool-formations');
  await entry.click();
  await expect(page).toHaveURL(/#\/formations\?civ=Jurchens$/);
  await expect(page.locator('#formation-jurchens-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Jurchens&age=4$/);
  await expect(page.locator(`#formation-${TARGET_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectTargetRouteCard(page);

  await openHash('/formations?civ=Jurchens&age=4', { ready: `#formation-${TARGET_ID}`, viewport: { width: 390, height: 844 }, theme: 'dark' });
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const [index, route] of IMPERIAL_ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
  }
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText('精锐铁浮屠＋精锐草原枪兵／精锐火矛兵＋精锐草原枪兵');
  await expect(tabs.nth(3).locator('.formation-tab-title')).toHaveText('长戟兵＋翼骑兵／精锐掷矛手');
  await expectSelectedTabState(page, TARGET_ID);
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);
  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern(TOWER_ID));
  await expect(tabs.nth(1)).toBeFocused();
  await expectSelectedTabState(page, TOWER_ID);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern(HIGH_ID));
  await expect(tabs.nth(2)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern(LOW_ID));
  await expect(tabs.nth(3)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern());
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(tabUrlPattern(LOW_ID));
  await expect(tabs.nth(3)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(tabUrlPattern());
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(tabUrlPattern(LOW_ID));
  await expect(tabs.nth(3)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL(tabUrlPattern(HIGH_ID));
  await expect(tabs.nth(2)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(tabUrlPattern(LOW_ID));
  await expect(tabs.nth(3)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(tabUrlPattern());
  await expect(tabs.nth(0)).toBeFocused();
  await expectSelectedTabState(page, TARGET_ID);
  await expect(page.getByTestId('formation-route-panel').locator(`#formation-${TARGET_ID}`)).toHaveText(TITLE);
});

test('女真首卡纯择一内容、单位资料 click/Enter 回焦且默认仍取方案一', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash(TARGET_URL, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectTargetRouteCard(page);
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  expectTargetProductionParams(queryFromHref(initialActions.production));
  await openUnitAndBack(page, 1372, '精锐草原枪兵', 'click');
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=1910/);
  await openUnitAndBack(page, 1910, '精锐铁浮屠', 'enter', new RegExp(`#\\/formations\\?civ=Jurchens&age=4&route=${TARGET_ID}&pick=1910$`));
  await page.getByTestId('fm-choice-0').click();
  await expect(page).not.toHaveURL(/pick=/);
  expect(await readActionHrefs(page)).toEqual(initialActions);
  expectTargetProductionParams(queryFromHref(initialActions.production));
});

test('女真单位 PK 混编定向与持续生产实点落页初值精确且无告警', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(TARGET_URL, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  expectTargetProductionParams(queryFromHref(initialActions.production));
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectTargetProductionParams(hashParams(page));
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Jurchens');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByTestId('production-row')).toHaveCount(1);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1372');
  await expect(page.locator('#production-building-0')).toHaveValue('101');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  expect(hashParams(page).get('rows') ?? '').not.toMatch(/1910|1911|1907/);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await openHash(TARGET_ENEMY_URL, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const enemyActions = await readActionHrefs(page);
  expect(enemyActions.duel).toBeTruthy();
  expectTargetDuelParams(queryFromHref(enemyActions.duel!));
  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectTargetDuelParams(hashParams(page));
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1372');
  await expect(page.locator('#mix-b-unit-0')).toHaveAttribute('data-value', '569');
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Jurchens');
  await expect(page.locator('#mix-b-civ')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#mix-b-age')).toHaveAttribute('data-value', '4');
  for (const key of ['a', 'b', 'ma', 'mb']) expect(hashParams(page).get(key) ?? '').not.toMatch(/1910|1911|1907/);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(enemyUrlPattern(), { timeout: 10_000 });
});

test('女真驻塔与城堡路线可切换并保留关键支点', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash(TARGET_URL, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(tabUrlPattern(TOWER_ID));
  await expectNeighborRouteCard(page, TOWER_ID);
  await expect(page.locator(`#formation-${TOWER_ID}-support-building-235`)).toHaveAttribute('href', '#/building/235?civ=Jurchens');
  await page.getByTestId('fm-tri-age-3').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Jurchens&age=3$/);
  await expectNeighborRouteCard(page, CASTLE_ID);
  await expect(page.locator(`#formation-${CASTLE_ID}-roster-unit-1370`)).toHaveAttribute('href', '#/unit/1370?civ=Jurchens');
  await expect(page.locator(`#formation-${CASTLE_ID}-roster-unit-1904`)).toHaveAttribute('href', '#/unit/1904?civ=Jurchens');
  await expect(page.locator(`#formation-${CASTLE_ID}-roster-unit-279`)).toHaveCount(0);
  await expect(page.getByTestId('fm-choice-1')).toContainText('弩炮');
  await expect(page.locator(`#formation-${CASTLE_ID}-support-tech-377`)).toHaveAttribute('href', '#/tech/377?civ=Jurchens');
});

test.describe('女真阵容读取失败恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('拦截阵容分包后显示真实共享错误态并重试恢复原路线', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    let failModule = true;
    await page.route(/\/assets\/civFormations-[^/]+\.js(?:\?.*)?$/, (route) => {
      if (failModule) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash(TARGET_URL, { ready: '[data-testid="formations-error"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expect(page.getByTestId('formations-error')).toContainText('配兵建议加载失败');
    await expect(page.getByTestId('formations-error')).toContainText('已保留女真、封建时代和所选路线。');
    await expect(page.locator('#fm-production-confirm')).toHaveCount(0);
    await expect(page.locator('#fm-duel')).toHaveCount(0);
    failModule = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator(`#formation-${TARGET_ID}`)).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(directUrlPattern());
    await expectTargetRouteCard(page);
  });
});

test('女真首卡七档宽度双主题完整排版、零横溢、数字零折行与热区无遮挡', async ({ page, openHash }) => {
  test.setTimeout(420_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(TARGET_URL, {
        ready: `#formation-${TARGET_ID}`,
        viewport: { width, height: width <= 480 ? 844 : 900 },
        theme,
        waitFonts: true,
      });
      await expectTargetRouteCard(page);
      const panel = page.getByTestId('formation-route-panel');
      await expectReadableText(panel.locator(`#formation-${TARGET_ID}`), `${label} 标题`);
      await expectReadableText(panel.locator('.fm-weakness-text'), `${label} 短板`);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectUnobscured44Targets(
        page.locator('[data-testid="formations-result"] :is(button, a.fm-btn, a.fm-roster-unit-link)'),
        `${label} 热区无遮挡且不小于 44×44`,
      );
    }
  }
});
