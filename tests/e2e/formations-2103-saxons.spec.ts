import { openProductionViaConfirm, readConfirmedProductionHref } from './helpers/formationActions';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Locator, type Page } from './fixtures';

const FIELD_ID = 'saxons-mounted-crossbow-field';
const GUARD_ID = 'saxons-arbalester-guard';
const RETAINER_ID = 'saxons-retainer-tower';
const TOWER_ID = 'saxons-arbalester-tower';
const HIGH_ID = 'saxons-halberdier-onager-arbalester';
const LOW_ID = 'saxons-halberdier-skirmisher-zero-gold';
const HIGH_TITLE = '长戟兵＋中置中型投石车＋劲弩手';
const LOW_TITLE = '盾墙长戟兵＋精锐掷矛手';
const ROUTE_IDS = [FIELD_ID, GUARD_ID, RETAINER_ID, TOWER_ID] as const;
const TITLES = [
  '满配重装骑马弩兵／精锐瓦兰吉卫队或劲弩手',
  '劲弩手配长戟兵挡重骑，遇长戟护弓且有金改配精锐瓦兰吉卫队',
  '前线箭塔（后期大型箭塔）＋精锐扈从＋巨投',
  '大型箭塔＋劲弩手＋翼骑兵',
] as const;
const GUARD_TITLE = TITLES[1];
const GUARD_WEAKNESS = '卫队耗金。研究盾墙后步兵成群才加甲。步兵按实控城镇中心和城堡总数每座减 5%，上限 20%';
const GUARD_ROUTE = `/formations?civ=Saxons&route=${GUARD_ID}`;
const GUARD_ENEMY_ROUTE = `${GUARD_ROUTE}&kind=rush&eg=1`;
const enemyRouteUrl = (id: string) => new RegExp(`#\\/formations\\?civ=Saxons&route=${id}&kind=rush&eg=1$`);
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1280] as const;

const routeUrl = (id: string) => new RegExp(`#\\/formations\\?civ=Saxons&route=${id}$`);
const tabRouteUrl = (id: string) => new RegExp(`#\\/formations\\?civ=Saxons&age=4&route=${id}$`);

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function mixedSide(params: URLSearchParams): { civ: string; age: string; techs: string[]; rows: { uid: string; qty: string }[]; buildings?: unknown } {
  const raw = params.get('ma');
  if (!raw) throw new Error('missing Saxons mixed side');
  return JSON.parse(raw) as { civ: string; age: string; techs: string[]; rows: { uid: string; qty: string }[]; buildings?: unknown };
}

async function readActionHrefs(page: Page): Promise<{ duel: string | null; production: string }> {
  const duelEl = page.locator('#fm-duel');
  const duel = (await duelEl.count()) > 0 ? await duelEl.getAttribute('href') : null;
  const production = await readConfirmedProductionHref(page);
  if (!production) throw new Error('missing Saxons formation production href');
  return { duel, production };
}

async function expectSelectedTabState(page: Page, routeId: string): Promise<void> {
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  const selected = result.locator('[role="tab"][aria-selected="true"][tabindex="0"]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute('id', `formation-tab-${routeId}`);
  await expect(selected).toHaveAttribute('aria-controls', `formation-panel-${routeId}`);
  await expect(panel).toHaveAttribute('id', `formation-panel-${routeId}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${routeId}`);
}

async function expectGuardPanel(page: Page): Promise<void> {
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(6);
  await expect(tabs.locator('.formation-tab-title')).toHaveText([TITLES[0], HIGH_TITLE, TITLES[1], TITLES[2], TITLES[3], LOW_TITLE]);
  await expectSelectedTabState(page, GUARD_ID);
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(panel.locator(`#formation-${GUARD_ID}`)).toHaveText(GUARD_TITLE);
  await expect(panel.locator('[aria-current="step"]')).toContainText('帝王时代');
  await expect(panel.locator('#fm-roster-heading')).toContainText('本批配兵');
  const choices = panel.locator('.fm-choice-inline .ux-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.getByTestId('fm-support-pills')).toContainText('升级前置与关键支点');
  await expect(panel.locator(`#formation-${GUARD_ID}-support-tech-1464`)).toContainText('盾墙');
  await expect(panel.locator(`#formation-${GUARD_ID}-support-tech-1464`)).toHaveAttribute('href', '#/tech/1464?civ=Saxons');
  await expect(panel.locator('.fm-weakness-text')).toHaveText(GUARD_WEAKNESS);
  await expect(panel.locator('#fm-duel')).toBeDisabled();
  expect(await panel.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(panel.locator('#fm-production-confirm')).toContainText('持续生产');
  await expect(panel.locator('#fm-empty-duel-hint')).toContainText('尚未确认对手主力');
  const entityIds = await panel.locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([`formation-${GUARD_ID}-roster-unit-359`, `formation-${GUARD_ID}-roster-unit-492`]);
  await expect(panel.locator(`#formation-${GUARD_ID}-roster-unit-2704`)).toHaveCount(0);
}

async function clickEntityAndBack(
  page: Page,
  routeId: string,
  kind: 'unit' | 'building' | 'tech',
  id: number,
  zh: string,
  returnPattern: RegExp = routeUrl(routeId),
): Promise<void> {
  const scopedKind = kind === 'unit' ? 'roster-unit' : `support-${kind}`;
  const entity = page.locator(`#formation-${routeId}-${scopedKind}-${id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/${kind}/${id}?civ=Saxons`);
  await expect(entity).toContainText(zh);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
  const beforeY = await page.evaluate(() => window.scrollY);
  await entity.click();
  await expect(page).toHaveURL(new RegExp(`#\\/${kind}\\/${id}\\?civ=Saxons$`), { timeout: 10_000 });
  await expect(page.locator(`#${kind} h1`)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(`#${kind} h1`)).toContainText(zh);
  await page.goBack();
  await expect(page).toHaveURL(returnPattern, { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - beforeY), { message: '返回后滚位恢复' }).toBeLessThanOrEqual(1);
}

async function openSideATechs(page: Page): Promise<void> {
  const details = page.locator('.mix-side.side-a details.mix-techs');
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
}

async function pickUnitInDialog(page: Page, trigger: string, label: string, query: string, unitId: string): Promise<void> {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: label, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

function expectGuardDuelParams(params: URLSearchParams, secondUid: '359' | '2704' = '359'): void {
  expect(params.get('m')).toBe('mix');
  const side = mixedSide(params);
  expect(side.civ).toBe('Saxons');
  expect(side.age).toBe('4');
  expect(side.rows).toEqual([
    { uid: secondUid, qty: '15' },
    { uid: '492', qty: '15' },
  ]);
  expect(side.techs).not.toContain('1464');
  expect(side.buildings).toBeUndefined();
}

function expectProductionParams(params: URLSearchParams, rows: string): void {
  expect([params.get('civ'), params.get('age'), params.get('techs'), params.get('rows')]).toEqual(['Saxons', '4', '', rows]);
}

async function expectReadableText(locator: Locator, label: string, minLines = 1): Promise<void> {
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
  expect(metrics.lines, `${label} 文本完整换行`).toBeGreaterThanOrEqual(minLines);
  expect(metrics.scrollWidth, `${label} 无横向裁切`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollHeight, `${label} 无纵向裁切`).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.textOverflow, `${label} 无省略截断`).not.toBe('ellipsis');
  expect(metrics.whiteSpace, `${label} 允许换行`).not.toBe('nowrap');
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
          return getComputedStyle(el).textOverflow === 'ellipsis' || el.scrollWidth > rect.width + 2;
        })
        .map((el) => (el.textContent ?? '').trim()),
    );
  expect(clipped, `${label} 关键文案无截断`).toEqual([]);
}

test('撒克逊四条锚点单向落地、中性入口默认首路与正式六签键盘循环', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const viewport = { width: 1280, height: 900 };
  for (const id of ROUTE_IDS) {
    await openHash('/about-data', { ready: 'main', viewport, theme: 'light' });
    await page.goto(`./#/civ/Saxons#formation-${id}`);
    await expect(page).toHaveURL(routeUrl(id));
    await expect(page.locator(`#formation-${id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Saxons#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Saxons$/);
  await expect(page.locator('#formation-saxons-feudal-archers')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Saxons&age=4$/);
  await expect(page.locator(`#formation-${FIELD_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectSelectedTabState(page, FIELD_ID);
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs.locator('.formation-tab-title')).toHaveText([TITLES[0], HIGH_TITLE, TITLES[1], TITLES[2], TITLES[3], LOW_TITLE]);
  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(HIGH_ID));
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(GUARD_ID));
  await expect(tabs.nth(2)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(RETAINER_ID));
  await expect(tabs.nth(3)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(TOWER_ID));
  await expect(tabs.nth(4)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(LOW_ID));
  await expect(tabs.nth(5)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(FIELD_ID));
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(tabRouteUrl(LOW_ID));
  await expect(tabs.nth(5)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(tabRouteUrl(FIELD_ID));
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(tabRouteUrl(LOW_ID));
  await expect(tabs.nth(5)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL(tabRouteUrl(TOWER_ID));
  await expect(tabs.nth(4)).toBeFocused();
  await expectSelectedTabState(page, TOWER_ID);
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);

  await page.locator(`#formation-tab-${GUARD_ID}`).click();
  await expect(page).toHaveURL(tabRouteUrl(GUARD_ID));
  await expectSelectedTabState(page, GUARD_ID);
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);
  await tabs.nth(0).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(tabRouteUrl(FIELD_ID));
  await expectSelectedTabState(page, FIELD_ID);
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);
});

test('撒克逊转正卫队面板结构、全实体跨卡独立回焦与动作链接零污染', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  const viewport = { width: 1280, height: 900 };
  await openHash(GUARD_ROUTE, { ready: `#formation-${GUARD_ID}`, viewport, theme: 'light' });
  await expectGuardPanel(page);

  for (const route of [
    {
      id: FIELD_ID,
      entities: [
        ['unit', 2701, '重装骑马弩兵'],
        ['unit', 2704, '精锐瓦兰吉卫队'],
        ['unit', 492, '劲弩手'],
      ] as const,
      choiceAlternates: [
        [1, 2704, '精锐瓦兰吉卫队', '2704'],
        [2, 492, '劲弩手', '492'],
      ] as const,
    },
    {
      id: GUARD_ID,
      entities: [
        ['unit', 359, '长戟兵'],
        ['unit', 492, '劲弩手'],
        ['tech', 1464, '盾墙'],
      ] as const,
      choiceAlternates: [[1, 2704, '精锐瓦兰吉卫队', '2704.492']] as const,
    },
    {
      id: RETAINER_ID,
      entities: [
        ['unit', 2706, '精锐扈从部队'],
        ['unit', 331, '巨型投石机'],
        ['building', 235, '大型箭塔'],
      ] as const,
      choiceAlternates: [] as const,
    },
    {
      id: TOWER_ID,
      entities: [
        ['unit', 492, '劲弩手'],
        ['unit', 441, '翼骑兵'],
        ['building', 235, '大型箭塔'],
      ] as const,
      choiceAlternates: [] as const,
    },
  ]) {
    await openHash(`/formations?civ=Saxons&route=${route.id}`, { ready: `#formation-${route.id}`, viewport, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    const activeEntity = (kind: 'unit' | 'building' | 'tech', id: number) =>
      page.locator(`#formation-${route.id}-${kind === 'unit' ? 'roster-unit' : `support-${kind}`}-${id}`);
    const activeEntities = route.entities.filter(([, id]) => !route.choiceAlternates.some(([, altId]) => altId === id));
    for (const [kind, id, zh] of activeEntities) {
      await expect(activeEntity(kind, id)).toContainText(zh);
      await clickEntityAndBack(page, route.id, kind, id, zh);
      expect(await readActionHrefs(page)).toEqual(initialActions);
    }
    for (const [choiceIndex, id, zh, pick] of route.choiceAlternates) {
      await expect(activeEntity('unit', id)).toHaveCount(0);
      await page.getByTestId(`fm-choice-${choiceIndex}`).click();
      await expect(page).toHaveURL(new RegExp(`pick=${pick.replace('.', '\\.')}`));
      const altPattern = new RegExp(`#\\/formations\\?civ=Saxons&age=4&route=${route.id}&pick=${pick.replace('.', '\\.')}$`);
      await expect(activeEntity('unit', id)).toContainText(zh);
      await clickEntityAndBack(page, route.id, 'unit', id, zh, altPattern);
      await page.getByTestId('fm-choice-0').click();
      await expect(page).not.toHaveURL(/pick=/);
      expect(await readActionHrefs(page)).toEqual(initialActions);
    }
  }
});

test('撒克逊四路线双工具实点带入、首卡预算数量与守塔巨投边界', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  const viewport = { width: 1280, height: 900 };
  for (const route of [
    { id: FIELD_ID, mixed: false, uid: '2701', rows: '2701:87:1', production: [['2701', '87']] },
    {
      id: GUARD_ID,
      mixed: true,
      rows: '359:12:1,492:87:1',
      production: [
        ['359', '12'],
        ['492', '87'],
      ],
    },
    {
      id: RETAINER_ID,
      mixed: false,
      uid: '2706',
      rows: '2706:82:1,331:82:1',
      production: [
        ['2706', '82'],
        ['331', '82'],
      ],
    },
    {
      id: TOWER_ID,
      mixed: true,
      rows: '492:87:1,441:101:1',
      production: [
        ['492', '87'],
        ['441', '101'],
      ],
    },
  ] as const) {
    await openHash(`/formations?civ=Saxons&route=${route.id}`, { ready: `#formation-${route.id}`, viewport, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    expect(initialActions.duel).toBeNull();
    await openProductionViaConfirm(page);
    await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
    expectProductionParams(hashParams(page), route.rows);
    await expect(page.locator('#production-civ')).toHaveAttribute('data-value', 'Saxons');
    await expect(page.locator('#production-age')).toHaveAttribute('data-value', '4');
    await expect(page.getByTestId('production-row')).toHaveCount(route.production.length);
    for (const [index, [unit, building]] of route.production.entries()) {
      await expect(page.locator(`#production-unit-${index}`)).toHaveAttribute('data-value', unit);
      await expect(page.locator(`#production-building-${index}`)).toHaveValue(building);
      await expect(page.locator(`#production-count-${index}`)).toHaveValue('1');
    }
    await page.goBack();
    await expect(page).toHaveURL(routeUrl(route.id), { timeout: 10_000 });
    expect(await readActionHrefs(page)).toEqual(initialActions);

    await openHash(`/formations?civ=Saxons&route=${route.id}&kind=rush&eg=1`, { ready: '#fm-duel', viewport, theme: 'light' });
    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
    const side = mixedSide(hashParams(page));
    if (route.mixed) {
      expect(side.rows).toEqual(
        route.id === GUARD_ID
          ? [
              { uid: '359', qty: '15' },
              { uid: '492', qty: '15' },
            ]
          : [
              { uid: '492', qty: '15' },
              { uid: '441', qty: '15' },
            ],
      );
      expect(side.techs).not.toContain('1464');
    } else {
      const qty = route.production.length === 1 ? '30' : '28';
      expect(side.rows).toEqual([{ uid: route.uid, qty }]);
      expect(side.rows.map((r) => r.uid)).not.toContain('331');
    }
    await page.goBack();
    await expect(page).toHaveURL(enemyRouteUrl(route.id), { timeout: 10_000 });
  }
});

test('撒克逊卫队混编盾墙初入、手勾、当前时代科技与瓦兰吉手动换兵三态', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(GUARD_ENEMY_ROUTE, { ready: '#fm-duel', viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expect(initialActions.duel).toBeTruthy();
  expectGuardDuelParams(queryFromHref(initialActions.duel!));
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  expectGuardDuelParams(hashParams(page));
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('15');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('15');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toHaveCount(0);
  await openSideATechs(page);
  const shieldWall = page.locator('#mix-a-tech-1464');
  await expect(shieldWall).toBeVisible();
  await expect(shieldWall).not.toBeChecked();

  await shieldWall.check();
  await expect.poll(() => mixedSide(hashParams(page)).techs).toContain('1464');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  const modeled = page.getByTestId('mixed-result').locator('[data-t="pk-modeled-card"]');
  await expect(modeled).toContainText('成群额外护甲 · 盾墙 · 未触发');
  await expect(modeled).toContainText('峰值 14 名');
  await expect(modeled).toContainText('不足首档 15 名');
  await expect(modeled).toContainText('触发 0 次');
  await expect(modeled).toContainText('+0/+0 护甲');

  await shieldWall.uncheck();
  await expect.poll(() => mixedSide(hashParams(page)).techs).not.toContain('1464');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await page.locator('.mix-side.side-a').getByRole('button', { name: '当前时代科技', exact: true }).click();
  await expect.poll(() => mixedSide(hashParams(page)).techs).toContain('1464');
  expect(mixedSide(hashParams(page)).techs).toContain('93');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('mixed-result').locator('[data-t="pk-modeled-card"]')).toContainText('成群额外护甲 · 盾墙 · 未触发');

  await page.goBack();
  await expect(page).toHaveURL(enemyRouteUrl(GUARD_ID), { timeout: 10_000 });
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  expectGuardDuelParams(hashParams(page));
  await pickUnitInDialog(page, '#mix-a-unit-0', 'A 方第 1 行单位', '精锐瓦兰吉卫队', '2704');
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '2704');
  expect(mixedSide(hashParams(page)).rows).toEqual([
    { uid: '2704', qty: '15' },
    { uid: '492', qty: '15' },
  ]);
  await expect.poll(() => mixedSide(hashParams(page)).techs).not.toContain('1464');
  await openSideATechs(page);
  await expect(shieldWall).not.toBeChecked();
  await shieldWall.check();
  await expect.poll(() => mixedSide(hashParams(page)).techs).toContain('1464');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('mixed-result').locator('[data-t="pk-modeled-card"]')).toContainText('成群额外护甲 · 盾墙 · 未触发');

  await page.goBack();
  await expect(page).toHaveURL(enemyRouteUrl(GUARD_ID), { timeout: 10_000 });
  const restored = await readActionHrefs(page);
  expect(restored).toEqual(initialActions);
  expect(restored.duel).toBeTruthy();
  expectGuardDuelParams(queryFromHref(restored.duel!));
});

test('撒克逊卫队持续生产手动换精锐瓦兰吉卫队且后退不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash(GUARD_ROUTE, { ready: `#formation-${GUARD_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectProductionParams(queryFromHref(initialActions.production), '359:12:1,492:87:1');
  await openProductionViaConfirm(page);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectProductionParams(hashParams(page), '359:12:1,492:87:1');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-building-1')).toHaveValue('87');
  await pickUnitInDialog(page, '#production-unit-0', '需求 1 单位', '精锐瓦兰吉卫队', '2704');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '2704');
  await expect(page.locator('#production-building-0')).toHaveValue('12');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  await expect.poll(() => hashParams(page).get('rows')).toBe('2704:12:1,492:87:1');
  expect(hashParams(page).get('techs')).toBe('');
  await page.goBack();
  await expect(page).toHaveURL(routeUrl(GUARD_ID), { timeout: 10_000 });
  const restored = await readActionHrefs(page);
  expect(restored).toEqual(initialActions);
  expectProductionParams(queryFromHref(restored.production), '359:12:1,492:87:1');
});

test('撒克逊卫队七档宽度双主题长文完整换行、零横溢、数字零折行与热区无遮挡', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(GUARD_ROUTE, { ready: `#formation-${GUARD_ID}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
      await expectGuardPanel(page);
      const panel = page.getByTestId('formation-route-panel');
      await expectReadableText(panel.locator(`#formation-${GUARD_ID}`), `${label} 面板长标题`);
      await expectReadableText(panel.locator('.fm-weakness-text'), `${label} 长短板`, width <= 390 ? 2 : 1);
      await expectNoClippedKeyText(page, label);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectUnobscured44Targets(
        page.locator('[data-testid="formations-result"] :is(button, a.fm-btn, a.fm-roster-unit-link)'),
        `${label} 热区无遮挡且不小于 44×44`,
      );
    }
  }
});
