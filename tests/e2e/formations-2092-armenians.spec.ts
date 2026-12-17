import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Locator, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const TARGET_ID = 'armenians-composite-bowman-infantry';
const SECOND_ID = 'armenians-fereters-champion-skirmisher';
const TARGET_TITLE = '精锐复合弓箭手＋长戟兵／费雷特斯冠军剑士';
const SECOND_TITLE = '费雷特斯冠军剑士＋精锐掷矛手';
const LOW_TITLE = '长戟兵＋精锐掷矛手';
const WEAKNESS = '复合弓射程仅7，怕强弓，难打高抗攻城器。金紧或抗重骑用长戟，金足可换冠军。城堡研究费雷特斯给冠军加血，长戟不受益';
const TARGET_ROUTE = `/formations?civ=Armenians&route=${TARGET_ID}`;
const TARGET_ENEMY_ROUTE = `${TARGET_ROUTE}&kind=rush&eg=1`;
const TARGET_URL = new RegExp(`#\\/formations\\?civ=Armenians&route=${TARGET_ID}$`);
const TARGET_TAB_URL = new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${TARGET_ID}$`);
const SECOND_TAB_URL = new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${SECOND_ID}$`);
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;
const THEMES = ['light', 'dark'] as const;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectArmeniansDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Armenians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '1802', qty: '15' },
    { uid: '359', qty: '15' },
  ]);
  expect(decoded.input.a.techs).not.toContain('921');
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('567');
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] });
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

function expectArmeniansProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('techs'), params.get('rows')]).toEqual(['Armenians', '4', '', '1802:82:1,359:12:1']);
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Armenians', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual([
    { unit: 1802, building: 82, count: '1' },
    { unit: 359, building: 12, count: '1' },
  ]);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(567);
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

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

function mixedRowHp(page: Page, index: number): Locator {
  return page.locator(`[data-testid="mix-a-row-${index}"] .mix-stats`).first().locator('div').first().locator('dd');
}

async function expectEntityRoundTrip(page: Page, entity: Locator, uid: number, routeUrl: RegExp, method: 'click' | 'enter'): Promise<void> {
  await expect(entity).toHaveCount(1);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  const beforeY = await page.evaluate(() => window.scrollY);
  if (method === 'click') await entity.click();
  else {
    await entity.focus();
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe(`#/unit/${uid}?civ=Armenians`);
  await page.goBack();
  await expect(page).toHaveURL(routeUrl);
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - beforeY), { message: '返回后滚位恢复' }).toBeLessThanOrEqual(1);
}

async function expectTabPanelSameTitle(page: Page, title: string): Promise<void> {
  const selectedTitle = page.locator('[role="tab"][aria-selected="true"] .formation-tab-title');
  const panelTitle = page.locator('[role="tabpanel"] h3');
  await expect(selectedTitle).toHaveText(title);
  await expect(panelTitle).toHaveText(title);
  expect(await selectedTitle.textContent()).toBe(await panelTitle.textContent());
  await expect(page.locator('[role="tabpanel"]')).toHaveCount(1);
}

test('亚美尼亚旧锚点与中性入口落地、路线键盘循环、分组层级和资料链接独立回焦', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const viewport = { width: 1280, height: 700 };
  await openHash('/about-data', { ready: 'main', viewport });
  await page.goto(`./#/civ/Armenians#formation-${TARGET_ID}`);
  await expect(page).toHaveURL(TARGET_URL);
  await expect(page.locator(`#formation-${TARGET_ID}`)).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });

  await openHash('/civ/Armenians#more', { ready: '[data-testid="civ-tool-formations"]', viewport });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Armenians$/);
  await expect(page.locator('#formation-armenians-feudal-men-at-arms')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Armenians&age=4$/);
  await expect(page.getByTestId('formations-result')).toBeVisible();

  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(TARGET_TITLE);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(SECOND_TITLE);
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText(LOW_TITLE);
  await expect(result.locator('.fm-pill-candidate')).toHaveCount(0);
  await expectTabPanelSameTitle(page, TARGET_TITLE);

  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expectTabPanelSameTitle(page, SECOND_TITLE);
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
  await expectTabPanelSameTitle(page, LOW_TITLE);
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
  await expectTabPanelSameTitle(page, LOW_TITLE);

  await tabs.nth(0).click();
  await expect(page).toHaveURL(TARGET_TAB_URL);
  await expectTabPanelSameTitle(page, TARGET_TITLE);
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(0)).toContainText('长戟兵');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(choices.nth(1)).toContainText('冠军剑士');
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  await expectWeaknessComplete(page, '1280 首条结构');

  for (const [uid, zh, method] of [
    [1802, '精锐复合弓箭手', 'click'],
    [359, '长戟兵', 'enter'],
  ] as const) {
    const entity = page.locator(`#formation-${TARGET_ID}-roster-unit-${uid}`);
    await expect(entity).toContainText(zh);
    await expect(entity).toHaveAttribute('href', `#/unit/${uid}?civ=Armenians`);
    await expectEntityRoundTrip(page, entity, uid, TARGET_TAB_URL, method);
  }

  await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-567`)).toHaveCount(0);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=567/);
  const champion = page.locator(`#formation-${TARGET_ID}-roster-unit-567`);
  await expect(champion).toContainText('冠军剑士');
  await expect(champion).toHaveAttribute('href', '#/unit/567?civ=Armenians');
  await expectEntityRoundTrip(page, champion, 567, new RegExp(`#\\/formations\\?civ=Armenians&age=4&route=${TARGET_ID}&pick=567$`), 'click');

  await tabs.nth(1).click();
  await expect(page).toHaveURL(SECOND_TAB_URL);
  for (const [uid, method] of [
    [567, 'click'],
    [6, 'enter'],
  ] as const) {
    const entity = page.locator(`#formation-${SECOND_ID}-roster-unit-${uid}`);
    await expect(entity).toHaveCount(1);
    await expectEntityRoundTrip(page, entity, uid, SECOND_TAB_URL, method);
    await expect(page.locator(`#formation-${TARGET_ID}-roster-unit-${uid}`)).toHaveCount(0);
  }
});

test('亚美尼亚默认双工具带入与手动换冠军、费雷特斯作用对象核验', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
  const productionHref = await readConfirmedProductionHref(page);
  expect(productionHref).toBeTruthy();
  expectArmeniansProductionQuery(queryFromHref(productionHref!));

  await openHash(TARGET_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 } });
  const duelHref = await page.locator('#fm-duel').getAttribute('href');
  expect(duelHref).toBeTruthy();
  expectArmeniansDuelQuery(queryFromHref(duelHref!));

  await page.locator('#fm-duel').click();
  await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible({ timeout: 15_000 });
  expectArmeniansDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1802');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');

  await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '冠军剑士', '567');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1802');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '567');
  await expect(mixedRowHp(page, 0)).toHaveText('50', { timeout: 10_000 });
  await expect(mixedRowHp(page, 1)).toHaveText('70', { timeout: 10_000 });

  const techDetails = page.locator('.mix-side.side-a details.mix-techs');
  if (!(await techDetails.evaluate((el) => (el as HTMLDetailsElement).open))) await techDetails.locator('summary').click();
  const fereters = page.locator('#mix-a-tech-921');
  await expect(fereters).toBeVisible({ timeout: 10_000 });
  await expect(fereters).not.toBeChecked();
  await fereters.check();
  await expect(fereters).toBeChecked();
  await expect(mixedRowHp(page, 1)).toHaveText('100', { timeout: 10_000 });
  await expect(mixedRowHp(page, 0)).toHaveText('50');

  await page.locator('#mix-a-add').click();
  await pickUnitInDialog(page, '#mix-a-unit-2', 'A 方第 3 行单位', '长戟兵', '359');
  await expect(page.locator('#mix-a-unit-2')).toHaveAttribute('data-value', '359');
  await expect(mixedRowHp(page, 2)).toHaveText('60', { timeout: 10_000 });
  await expect(mixedRowHp(page, 1)).toHaveText('100');
  await expect(mixedRowHp(page, 0)).toHaveText('50');

  await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width: 1280, height: 900 } });
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectArmeniansProductionQuery(hashParams(page));
  for (const [index, unit, building] of [
    [0, '1802', '82'],
    [1, '359', '12'],
  ] as const) {
    await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', unit);
    await expect(page.locator(`#production-building-${index}`)).toHaveValue(building);
    await expect(page.locator(`#production-count-${index}`)).toHaveValue('1');
  }
  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '冠军剑士', '567');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1802');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
});

test('亚美尼亚首条七组断点浅深主题完整换行、零横溢、数字单行与 44×44 热区', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of THEMES) {
      const label = `${width}px ${theme}`;
      await openHash(TARGET_ROUTE, { ready: `#formation-${TARGET_ID}`, viewport: { width, height: width < 500 ? 844 : 900 }, theme, waitFonts: true });
      await expect(page).toHaveURL(TARGET_URL);
      await expectWeaknessComplete(page, label);
      await expectNoClippedKeyText(page, label);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectUnobscured44Targets(page.locator('[data-testid="formations-page"] :is(button, a.fm-btn, a.fm-roster-unit-link)'), `${label} 按钮与链接热区`);
    }
  }
});

test.describe('亚美尼亚阵容数据失败恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('拦截阵容数据后错误态重试并恢复原路线', async ({ page, openHash }) => {
    let failMod = true;
    await page.route(/\/assets\/civFormations-[^/]+\.js(?:\?.*)?$/, (route) => {
      if (failMod) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash(TARGET_ROUTE, { ready: '[data-testid="formations-error"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('formations-error')).toContainText('配兵建议加载失败');
    await expect(page.getByRole('button', { name: '重试', exact: true })).toBeEnabled();
    failMod = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator(`#formation-${TARGET_ID}`)).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(TARGET_URL);
    await page.unrouteAll({ behavior: 'wait' });
  });
});
