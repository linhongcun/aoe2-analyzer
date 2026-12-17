import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Locator, type Page } from './fixtures';
import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';

const ROUTE_ID = 'malians-light-cavalry-gbeto';
const SECOND_ROUTE_ID = 'malians-farimba-cav-champ-field';
const LOW_ROUTE_ID = 'malians-pikeman-light-cavalry-zero-gold';
const DIRECT_ROUTE = `/formations?civ=Malians&route=${ROUTE_ID}`;
const TITLE = '精锐飞刀女兵配轻型骑兵或冠军剑士';
const SECOND_TITLE = '死士骑兵／冠军剑士';
const LOW_TITLE = '高远甲长枪兵＋死士轻型骑兵';
const WEAKNESS = '轻骑怕长戟，适合侧袭。遇长戟护弓，步兵升级齐、有余金可换冠军守线，别追骑射。攻城器按需另补。';
const SECOND_WEAKNESS = '死士马厩线需城堡研究且持续耗金，冠军线腿慢怕机动拉扯';
const MATRIX = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
] as const;
const THEMES = ['light', 'dark'] as const;
const SIEGE_UNIT_IDS = ['36', '331', '542', '588'];
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ENEMY_ROUTE = `${DIRECT_ROUTE}&kind=rush&eg=1`;

function directUrlPattern(routeId = ROUTE_ID): RegExp {
  return new RegExp(`#\\/formations\\?civ=Malians&route=${routeId}$`);
}

function tabUrlPattern(routeId = ROUTE_ID): RegExp {
  return new RegExp(`#\\/formations\\?civ=Malians&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectMaliansDuelQuery(params: URLSearchParams): void {
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Malians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual([]);
  expect(decoded.input.a.rows).toEqual([
    { uid: '1015', qty: '15' },
    { uid: '546', qty: '15' },
  ]);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('567');
  expect(decoded.input.a.rows.map((row) => row.uid).filter((uid) => SIEGE_UNIT_IDS.includes(uid))).toEqual([]);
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

function expectMaliansProductionQuery(params: URLSearchParams): void {
  expect(params.get('civ')).toBe('Malians');
  expect(params.get('age')).toBe('4');
  expect(params.get('techs')).toBe('');
  const decoded = decodeProductionWithDomain(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Malians');
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual([
    { unit: 1015, building: 82, count: '1' },
    { unit: 546, building: 101, count: '1' },
  ]);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(567);
  expect(decoded.config.rows.map((row) => row.unit).filter((uid) => SIEGE_UNIT_IDS.includes(String(uid)))).toEqual([]);
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Malians formation production href');
  return { duel, production };
}

async function expectReadableText(locator: Locator, label: string, minimumLines: number): Promise<void> {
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
  expect(metrics.lines, `${label} 完整换行`).toBeGreaterThanOrEqual(minimumLines);
  expect(metrics.scrollWidth, `${label} 无横向裁切`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollHeight, `${label} 无纵向裁切`).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.textOverflow, `${label} 无省略截断`).not.toBe('ellipsis');
  expect(metrics.whiteSpace, `${label} 允许换行`).not.toBe('nowrap');
}

async function expectFormationHitTargets(page: Page, label: string): Promise<void> {
  const tooSmall = await page.locator('[data-testid="formations-page"] :is(button, a.fm-btn, a.fm-roster-unit-link)').evaluateAll((els) =>
    els
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
      })
      .map((el) => (el.textContent ?? '').trim()),
  );
  expect(tooSmall, `${label} 热区 ≥ 44×44`).toEqual([]);
}

async function expectFirstCardStructure(page: Page): Promise<void> {
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(0).locator('.formation-tab-title')).toHaveText(TITLE);
  await expect(tabs.nth(1).locator('.formation-tab-title')).toHaveText(SECOND_TITLE);
  await expect(tabs.nth(2).locator('.formation-tab-title')).toHaveText(LOW_TITLE);
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'false');
  await expect(result.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);

  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${ROUTE_ID}`);
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${ROUTE_ID}`);
  await expect(panel.locator(`#formation-${ROUTE_ID}`)).toHaveText(TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(0)).toContainText('轻型骑兵');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(choices.nth(1)).toContainText('冠军剑士');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  await expect(panel.locator('.fm-roster-unit-link')).toHaveCount(2);
}

test('马里飞刀阵容新旧入口单向落地、择一结构与 46 字短板三宽双主题排版', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const viewport of MATRIX) {
    for (const theme of THEMES) {
      const label = `${viewport.width}px ${theme}`;
      await openHash('/civs', { ready: '#grid .card', viewport, theme, waitFonts: true });
      await page.goto(`./#/civ/Malians#formation-${ROUTE_ID}`);
      await expect(page).toHaveURL(directUrlPattern());
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeVisible();
      await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeFocused();
      await page.goBack();
      await expect(page).toHaveURL(/#\/civs$/, { timeout: 10_000 });

      await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport, theme, waitFonts: true });
      await expect(page).toHaveURL(directUrlPattern());
      await expectFirstCardStructure(page);
      const panel = page.getByTestId('formation-route-panel');
      const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
      expect(entityIds).toEqual([`formation-${ROUTE_ID}-roster-unit-1015`, `formation-${ROUTE_ID}-roster-unit-546`]);
      expect(new Set(entityIds).size).toBe(entityIds.length);
      expect(entityIds.filter((id) => id === `formation-${ROUTE_ID}-roster-unit-1015`)).toHaveLength(1);
      await expectReadableText(panel.locator(`#formation-${ROUTE_ID}`), `${label} 卡标题`, 1);
      await expectReadableText(panel.locator('.fm-weakness-text'), `${label} 核心短板`, 2);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectFormationHitTargets(page, label);
    }
  }
});

test('马里飞刀阵容三项单位资料 Enter 回焦、唯一实体 ID 与方案 2 不改默认测算', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectFirstCardStructure(page);
  const initialActions = await readActionHrefs(page);
  for (const [unitId, zh] of [
    [1015, '精锐飞刀女兵'],
    [546, '轻型骑兵'],
  ] as const) {
    const entity = page.locator(`#formation-${ROUTE_ID}-roster-unit-${unitId}`);
    await expect(entity).toHaveCount(1);
    await expect(entity).toHaveAttribute('href', `#/unit/${unitId}?civ=Malians`);
    await expect(entity).toContainText(zh);
    await entity.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#\\/unit\\/${unitId}\\?civ=Malians$`));
    await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#unit h1')).toContainText(zh);
    await page.goBack();
    await expect(page).toHaveURL(directUrlPattern());
    await expect(entity).toBeFocused({ timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);
  }
});

test('马里三路线键盘循环切换、断金独科支点与次路线冠军独立回焦', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 390, height: 844 }, theme: 'dark' });
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  await tabs.nth(0).focus();

  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern(SECOND_ROUTE_ID));
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toBeFocused();

  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabUrlPattern(LOW_ROUTE_ID));
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(2)).toBeFocused();
  await expect(page.locator(`#formation-${LOW_ROUTE_ID}-support-tech-577`)).toHaveAttribute('href', '#/tech/577?civ=Malians');
  await expect(page.locator(`#formation-${LOW_ROUTE_ID}-support-tech-577`)).toContainText('死士');

  await page.keyboard.press('End');
  await expect(page).toHaveURL(tabUrlPattern(LOW_ROUTE_ID));
  await expect(tabs.nth(2)).toBeFocused();

  await page.keyboard.press('Home');
  await expect(page).toHaveURL(tabUrlPattern());
  await expect(tabs.nth(0)).toBeFocused();

  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(tabUrlPattern(LOW_ROUTE_ID));
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(2)).toBeFocused();

  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(tabUrlPattern(SECOND_ROUTE_ID));
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toBeFocused();

  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${SECOND_ROUTE_ID}`);
  await expect(panel.locator(`#formation-${SECOND_ROUTE_ID}`)).toHaveText(SECOND_TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  await expect(panel.locator('.fm-choice-inline [aria-label], .fm-choice-inline')).toHaveCount(1);
  await expect(panel.locator('.fm-choice-inline-label')).toHaveText('主力方案');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(SECOND_WEAKNESS);
  const secondEntityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(secondEntityIds).toEqual([`formation-${SECOND_ROUTE_ID}-roster-unit-283`, `formation-${SECOND_ROUTE_ID}-roster-unit-330`]);
  expect(new Set(secondEntityIds).size).toBe(secondEntityIds.length);
  await expect(page.locator(`#formation-${ROUTE_ID}-roster-unit-567`)).toHaveCount(0);

  await expect(page.locator(`#formation-${SECOND_ROUTE_ID}-roster-unit-567`)).toHaveCount(0);
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/pick=567/);
  const champion = page.locator(`#formation-${SECOND_ROUTE_ID}-roster-unit-567`);
  await expect(champion).toHaveCount(1);
  await expect(champion).toHaveAttribute('href', '#/unit/567?civ=Malians');
  await champion.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/unit\/567\?civ=Malians$/);
  await expect(page.locator('#unit h1')).toBeVisible({ timeout: 15_000 });
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=Malians&age=4&route=${SECOND_ROUTE_ID}&pick=567$`));
  await expect(champion).toBeFocused({ timeout: 10_000 });
});

test('马里飞刀阵容混编 PK 与持续生产行序反转、实控件值和手动换冠军后返回默认不变', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeNull();
  expectMaliansProductionQuery(queryFromHref(initialActions.production));

  await openHash(ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const enemyActions = await readActionHrefs(page);
  expect(enemyActions.duel).toBeTruthy();
  expectMaliansDuelQuery(queryFromHref(enemyActions.duel!));

  await page.locator('#fm-duel').click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  expectMaliansDuelQuery(hashParams(page));
  await expect(page.locator('#mix-a-civ')).toHaveAttribute('data-value', 'Malians');
  await expect(page.locator('#mix-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(2);
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '1015');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '546');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');

  await openHash(DIRECT_ROUTE, { ready: `#formation-${ROUTE_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('#fm-production-confirm')).toBeVisible({ timeout: 10_000 });
  await openProductionViaConfirm(page);
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectMaliansProductionQuery(hashParams(page));
  await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Malians');
  await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1015');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '546');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-building-1')).toHaveValue('101');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect(page.locator('#production-count-1')).toHaveValue('1');

  await page.locator('#production-unit-1').click();
  const picker = page.getByRole('dialog', { name: '需求 2 单位', exact: true });
  await picker.locator('.cp-q').fill('冠军剑士');
  await picker.locator('[role="option"][data-unit="567"]').click();
  await expect(picker).toHaveCount(0);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1015');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '567');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await expect.poll(() => hashParams(page).get('rows')).toBe('1015:82:1,567:12:1');
  expect(hashParams(page).get('techs')).toBe('');

  await page.goBack();
  await expect(page).toHaveURL(directUrlPattern());
  await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeVisible({ timeout: 10_000 });
  const restoredActions = await readActionHrefs(page);
  expect(restoredActions).toEqual(initialActions);
  expect(restoredActions.duel).toBeNull();
  expectMaliansProductionQuery(queryFromHref(restoredActions.production));
});

test.describe('马里飞刀阵容加载失败与重试恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('civFormations 分包失败后保留路线，重试恢复首条阵容', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    let failModule = true;
    await page.route(/\/assets\/civFormations-[^/]+\.js(?:\?.*)?$/, (route) => {
      if (failModule) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
      return route.continue();
    });
    await openHash(DIRECT_ROUTE, { ready: '[data-testid="formations-error"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('formations-error')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('formations-error')).toContainText('配兵建议加载失败');
    await expect(page.getByTestId('formations-error')).toContainText('已保留马里、封建时代和所选路线。');
    await expect(page.locator('#fm-production-confirm')).toHaveCount(0);
    await expect(page.locator('#fm-duel')).toHaveCount(0);
    await expect(page.getByRole('link', { name: '查看科技树', exact: true })).toHaveAttribute('href', '#/civ/Malians#techtree');

    failModule = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator(`#formation-${ROUTE_ID}`)).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(directUrlPattern());
    await expect(page.locator('.fm-weakness-text')).toHaveText(WEAKNESS);
    await page.unrouteAll({ behavior: 'wait' });
  });
});
