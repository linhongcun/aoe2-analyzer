import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, test, type Locator, type Page } from './fixtures';

const FIELD_ID = 'saxons-mounted-crossbow-field';
const GUARD_ID = 'saxons-arbalester-guard';
const RETAINER_ID = 'saxons-retainer-tower';
const TOWER_ID = 'saxons-arbalester-tower';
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

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Saxons formation action href');
  return { duel, production };
}

async function expectSelectedTabState(page: Page, routeId: string): Promise<void> {
  const result = page.getByTestId('formations-result');
  const selected = result.locator('[role="tab"][aria-selected="true"][tabindex="0"]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute('id', `formation-tab-${routeId}`);
  await expect(selected).toHaveAttribute('aria-controls', `formation-panel-${routeId}`);
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel).toHaveAttribute('id', `formation-panel-${routeId}`);
  await expect(panel).toHaveAttribute('aria-labelledby', `formation-tab-${routeId}`);
}

async function expectCandidateBadgeState(page: Page, candidateSelected: boolean): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for (const index of [0, 2, 3]) await expect(tabs.nth(index).locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(tabs.nth(1).locator('.formation-candidate-badge')).toHaveCount(1);
  await expect(page.locator('.formation-route-tabs .formation-candidate-badge')).toHaveCount(1);
  await expect(page.getByTestId('formation-route-panel').locator('.formation-candidate-badge')).toHaveCount(candidateSelected ? 1 : 0);
}

async function expectGuardPanel(page: Page): Promise<void> {
  const result = page.getByTestId('formations-result');
  const tabs = result.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  await expect(tabs.locator('.formation-tab-title')).toHaveText([...TITLES]);
  await expectSelectedTabState(page, GUARD_ID);
  await expectCandidateBadgeState(page, true);
  const panel = page.getByTestId('formation-route-panel');
  await expect(panel.locator(`#formation-${GUARD_ID}`)).toHaveText(GUARD_TITLE);
  await expect(panel.locator('.formation-age-badge')).toContainText('帝王时代');
  await expect(panel.locator('.formation-block').first().locator('> h4')).toHaveText('现在出什么 · 必配主力');
  await expect(panel.locator('.formation-choice-title')).toHaveText('择一搭档（按局势选一组，不同时必出）');
  const choices = panel.locator('.formation-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0).locator('.formation-choice-head b')).toContainText('方案 1');
  await expect(choices.nth(0).locator('.formation-choice-head small')).toHaveText('默认');
  await expect(choices.nth(1).locator('.formation-choice-head b')).toContainText('方案 2');
  await expect(choices.nth(1).locator('.formation-choice-head small')).toHaveCount(0);
  await expect(panel.locator('.formation-choice-head small')).toHaveCount(1);
  await expect(panel.locator('.formation-block').nth(1).locator('> h4')).toHaveText('关键支点');
  await expect(panel.locator(`#formation-${GUARD_ID}-tech-1464`)).toContainText('盾墙');
  await expect(panel.locator(`#formation-${GUARD_ID}-tech-1464`)).toContainText('科技');
  await expect(panel.locator('.formation-weakness p')).toHaveText(GUARD_WEAKNESS);
  await expect(panel.locator('.formation-action')).toHaveCount(2);
  await expect(panel.locator('.formation-action-primary')).toContainText('单位 PK 实算');
  await expect(panel.locator('.formation-action-secondary')).toContainText('持续生产测算');
  await expect(panel.locator('.formation-action-hint')).toContainText('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([
    `formation-${GUARD_ID}-unit-492`,
    `formation-${GUARD_ID}-unit-359`,
    `formation-${GUARD_ID}-unit-2704`,
    `formation-${GUARD_ID}-tech-1464`,
  ]);
}

async function clickEntityAndBack(page: Page, routeId: string, kind: 'unit' | 'building' | 'tech', id: number, zh: string): Promise<void> {
  const entity = page.locator(`#formation-${routeId}-${kind}-${id}`);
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
  await expect(page).toHaveURL(routeUrl(routeId), { timeout: 10_000 });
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
    { uid: '492', qty: '10' },
    { uid: secondUid, qty: '10' },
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
      '[role="tab"] .formation-tab-title, [role="tabpanel"] h3, .formation-choice-title, .formation-choice-head, .formation-weakness p, .formation-entity b, .formation-action span',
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

test('撒克逊四条锚点单向落地、中性入口默认首路与四签键盘循环候选徽标隔离', async ({ page, openHash }) => {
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
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Saxons&age=4$/);
  await expect(page.locator(`#formation-${FIELD_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectSelectedTabState(page, FIELD_ID);
  await expectCandidateBadgeState(page, false);

  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs.locator('.formation-tab-title')).toHaveText([...TITLES]);
  await tabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(GUARD_ID));
  await expect(tabs.nth(1)).toBeFocused();
  await expectCandidateBadgeState(page, true);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(RETAINER_ID));
  await expect(tabs.nth(2)).toBeFocused();
  await expectCandidateBadgeState(page, false);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(TOWER_ID));
  await expect(tabs.nth(3)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(tabRouteUrl(FIELD_ID));
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(tabRouteUrl(GUARD_ID));
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL(tabRouteUrl(FIELD_ID));
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(tabRouteUrl(TOWER_ID));
  await expect(tabs.nth(3)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(tabRouteUrl(FIELD_ID));
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(tabRouteUrl(TOWER_ID));
  await expect(tabs.nth(3)).toBeFocused();
  await expectSelectedTabState(page, TOWER_ID);
  await expectCandidateBadgeState(page, false);
});

test('撒克逊候选面板结构、全实体跨卡独立回焦与动作链接零污染', async ({ page, openHash }) => {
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
      ],
    },
    {
      id: GUARD_ID,
      entities: [
        ['unit', 492, '劲弩手'],
        ['unit', 359, '长戟兵'],
        ['unit', 2704, '精锐瓦兰吉卫队'],
        ['tech', 1464, '盾墙'],
      ],
    },
    {
      id: RETAINER_ID,
      entities: [
        ['unit', 2706, '精锐扈从部队'],
        ['unit', 331, '巨型投石机'],
        ['building', 235, '大型箭塔'],
      ],
    },
    {
      id: TOWER_ID,
      entities: [
        ['unit', 492, '劲弩手'],
        ['unit', 441, '翼骑兵'],
        ['building', 235, '大型箭塔'],
      ],
    },
  ] as const) {
    await openHash(`/formations?civ=Saxons&route=${route.id}`, { ready: `#formation-${route.id}`, viewport, theme: 'light' });
    const initialActions = await readActionHrefs(page);
    for (const [kind, id, zh] of route.entities) {
      await clickEntityAndBack(page, route.id, kind, id, zh);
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
      rows: '492:87:1,359:12:1',
      production: [
        ['492', '87'],
        ['359', '12'],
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
    await page.locator('.formation-action-primary').click();
    if (route.mixed) {
      await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
      const side = mixedSide(hashParams(page));
      const second = route.id === GUARD_ID ? '359' : '441';
      expect(side.rows).toEqual([
        { uid: '492', qty: '10' },
        { uid: second, qty: '10' },
      ]);
      expect(side.techs).not.toContain('1464');
    } else {
      await expect(page.locator('#duel-res')).toBeVisible({ timeout: 30_000 });
      await expect.poll(() => hashParams(page).get('bud')).toBe('3000');
      expect(hashParams(page).get('a')).toBe(`${route.uid}.Saxons.4.f`);
      expect(hashParams(page).get('b')).toBe('569.Franks.4.f');
      expect(hashParams(page).get('m')).toBe('r');
      if (route.id === FIELD_ID) {
        await expect(page.locator('[data-t="pk-budget-summary"]')).toContainText('A 重装骑马弩兵 × 28');
        await expect(page.locator('[data-t="pk-budget-summary"]')).toContainText('B 游侠 × 22');
      } else {
        expect(hashParams(page).get('a')).not.toContain('331');
      }
    }
    await page.goBack();
    await expect(page).toHaveURL(routeUrl(route.id), { timeout: 10_000 });

    await page.locator('.formation-action-secondary').click();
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
  }
});

test('撒克逊候选混编盾墙初入、手勾、当前时代科技与瓦兰吉手动换兵三态', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash(GUARD_ROUTE, { ready: `#formation-${GUARD_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectGuardDuelParams(queryFromHref(initialActions.duel));
  await page.locator('.formation-action-primary').click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  expectGuardDuelParams(hashParams(page));
  await expect(page.locator('#mix-a-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#mix-a-qty-0')).toHaveValue('10');
  await expect(page.locator('#mix-a-qty-1')).toHaveValue('10');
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
  await expect(modeled).toContainText('峰值 9 名');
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
  await expect(page).toHaveURL(routeUrl(GUARD_ID), { timeout: 10_000 });
  await page.locator('.formation-action-primary').click();
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 30_000 });
  expectGuardDuelParams(hashParams(page));
  await pickUnitInDialog(page, '#mix-a-unit-1', 'A 方第 2 行单位', '精锐瓦兰吉卫队', '2704');
  await expect(page.locator('#mix-a-unit-1')).toHaveAttribute('data-value', '2704');
  expect(mixedSide(hashParams(page)).rows).toEqual([
    { uid: '492', qty: '10' },
    { uid: '2704', qty: '10' },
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
  await expect(page).toHaveURL(routeUrl(GUARD_ID), { timeout: 10_000 });
  const restored = await readActionHrefs(page);
  expect(restored).toEqual(initialActions);
  expectGuardDuelParams(queryFromHref(restored.duel));
});

test('撒克逊候选持续生产手动换精锐瓦兰吉卫队且后退不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash(GUARD_ROUTE, { ready: `#formation-${GUARD_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectProductionParams(queryFromHref(initialActions.production), '492:87:1,359:12:1');
  await page.locator('.formation-action-secondary').click();
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectProductionParams(hashParams(page), '492:87:1,359:12:1');
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '492');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '359');
  await expect(page.locator('#production-building-0')).toHaveValue('87');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await pickUnitInDialog(page, '#production-unit-1', '需求 2 单位', '精锐瓦兰吉卫队', '2704');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '2704');
  await expect(page.locator('#production-building-1')).toHaveValue('12');
  await expect(page.locator('#production-count-1')).toHaveValue('1');
  await expect.poll(() => hashParams(page).get('rows')).toBe('492:87:1,2704:12:1');
  expect(hashParams(page).get('techs')).toBe('');
  await page.goBack();
  await expect(page).toHaveURL(routeUrl(GUARD_ID), { timeout: 10_000 });
  const restored = await readActionHrefs(page);
  expect(restored).toEqual(initialActions);
  expectProductionParams(queryFromHref(restored.production), '492:87:1,359:12:1');
});

test('撒克逊候选七档宽度双主题长文完整换行、零横溢、数字零折行与热区无遮挡', async ({ page, openHash }) => {
  test.setTimeout(360_000);
  for (const width of MATRIX_WIDTHS) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(GUARD_ROUTE, { ready: `#formation-${GUARD_ID}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
      await expectGuardPanel(page);
      const panel = page.getByTestId('formation-route-panel');
      await expectReadableText(page.locator('.formation-route-tab.is-active .formation-tab-title'), `${label} 签长标题`, width === 720 ? 1 : 2);
      await expectReadableText(panel.locator(`#formation-${GUARD_ID}`), `${label} 面板长标题`);
      await expectReadableText(panel.locator('.formation-weakness p'), `${label} 长短板`, width <= 720 || width > 900 ? 2 : 1);
      await expectNoClippedKeyText(page, label);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expectUnobscured44Targets(
        page.locator('[data-testid="formations-result"] :is(button, a.formation-action, a.formation-entity)'),
        `${label} 热区无遮挡且不小于 44×44`,
      );
    }
  }
});
