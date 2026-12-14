import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const TOWERS_ID = 'monaspa-towers';
const FIELD_ID = 'georgians-monaspa-field';
const FIELD_ROUTE = `/formations?civ=Georgians&route=${FIELD_ID}`;
const FIELD_URL = new RegExp(`#\\/formations\\?civ=Georgians&route=${FIELD_ID}$`);
const FIELD_TAB_URL = new RegExp(`#\\/formations\\?civ=Georgians&age=4&route=${FIELD_ID}$`);
const FIELD_TITLE = '野战莫纳斯帕／阿兹瑙里全骑乘骑射变体';
const FIELD_WEAKNESS = '骑射缺扳指、锁甲。莫纳斯帕成群或占高地仍忌长戟。平地遇密集枪弓，能安全展开并控火防误伤才补重型投石车，否则转场';
const FIELD_DUEL_QUERY = 'a=1805.Georgians.4.f&b=569.Franks.4.f&m=r';
const FIELD_PRODUCTION_ROWS = '1805:82:1';
const ROUTES = [
  { id: TOWERS_ID, title: '精锐莫纳斯帕＋箭塔', age: '帝王时代' },
  { id: FIELD_ID, title: FIELD_TITLE, age: '帝王时代' },
] as const;

function routePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Georgians&route=${routeId}$`);
}

function tabRoutePattern(routeId: string): RegExp {
  return new RegExp(`#\\/formations\\?civ=Georgians&age=4&route=${routeId}$`);
}

function queryFromHref(href: string): URLSearchParams {
  const hashIndex = href.indexOf('#/');
  const route = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  const queryIndex = route.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? route.slice(queryIndex + 1) : '');
}

function expectFieldDuelHrefQuery(params: URLSearchParams): void {
  expect(params.get('a')).toBe('1805.Georgians.4.f');
  expect(params.get('b')).toBe('569.Franks.4.f');
  expect(params.get('m')).toBe('r');
}

function expectFieldProductionQuery(params: URLSearchParams): void {
  expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
    'Georgians',
    '4',
    '3',
    '1',
    '',
    FIELD_PRODUCTION_ROWS,
  ]);
  expect(params.get('techs')).not.toContain('588');
}

async function readActionHrefs(page: Page): Promise<{ duel: string; production: string }> {
  const duel = await page.locator('.formation-action-primary').getAttribute('href');
  const production = await page.locator('.formation-action-secondary').getAttribute('href');
  if (!duel || !production) throw new Error('missing Georgians formation action href');
  return { duel, production };
}

async function expectTabOrder(page: Page): Promise<void> {
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await expect(tabs).toHaveCount(2);
  for (const [index, route] of ROUTES.entries()) {
    await expect(tabs.nth(index).locator('.formation-tab-title')).toHaveText(route.title);
    await expect(tabs.nth(index).locator('.formation-tab-age')).toHaveText(route.age);
  }
}

async function expectFieldCard(page: Page): Promise<void> {
  await expectTabOrder(page);
  const result = page.getByTestId('formations-result');
  const panel = page.getByTestId('formation-route-panel');
  await expect(result.locator('[role="tab"][aria-selected="true"][tabindex="0"]')).toHaveCount(1);
  await expect(page.locator(`#formation-tab-${FIELD_ID}`)).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toHaveAttribute('id', `formation-panel-${FIELD_ID}`);
  await expect(result.locator('.formation-candidate-badge')).toHaveCount(0);
  await expect(panel.locator(`#formation-${FIELD_ID}`)).toHaveText(FIELD_TITLE);
  await expect(panel.locator('.formation-age-badge')).toContainText('帝王时代');
  await expect(panel.locator('.formation-block > h4').first()).toHaveText('现在出什么 · 主力兵种（按局势择一，不同时必出）');
  const choices = panel.locator('.formation-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0).locator('.formation-choice-head b')).toHaveText(/^方案 1$/);
  await expect(choices.nth(1).locator('.formation-choice-head b')).toHaveText(/^方案 2$/);
  await expect(choices.nth(0).locator('.formation-choice-head small')).toHaveText('默认');
  await expect(choices.nth(1).locator('.formation-choice-head small')).toHaveCount(0);
  const entityIds = await panel.locator('.formation-entity').evaluateAll((els) => els.map((el) => el.id));
  expect(entityIds).toEqual([
    `formation-${FIELD_ID}-unit-1805`,
    `formation-${FIELD_ID}-unit-441`,
    `formation-${FIELD_ID}-unit-474`,
    `formation-${FIELD_ID}-building-1806`,
    `formation-${FIELD_ID}-tech-924`,
  ]);
  await expect(panel.locator(`#formation-${FIELD_ID}-unit-1805`)).toContainText('精锐莫纳斯帕');
  await expect(panel.locator(`#formation-${FIELD_ID}-unit-441`)).toContainText('翼骑兵');
  await expect(panel.locator(`#formation-${FIELD_ID}-unit-474`)).toContainText('重装骑射手');
  await expect(panel.locator(`#formation-${FIELD_ID}-building-1806`)).toContainText('强化教堂');
  await expect(panel.locator(`#formation-${FIELD_ID}-tech-924`)).toContainText('阿兹瑙里骑兵');
  await expect(panel.locator('.formation-weakness p')).toHaveText(FIELD_WEAKNESS);
  await expect(panel.locator('.formation-action')).toHaveCount(2);
}

async function expectEntityRoundTrip(page: Page, routeId: string, kind: 'unit' | 'building' | 'tech', id: string, text: string, pageSelector: string, useTabUrl = false): Promise<void> {
  const initialActions = await readActionHrefs(page);
  const entity = page.locator(`#formation-${routeId}-${kind}-${id}`);
  await expect(entity).toHaveCount(1);
  await expect(entity).toHaveAttribute('href', `#/${kind}/${id}?civ=Georgians`);
  await expect(entity).toContainText(text);
  await entity.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await entity.click();
  await expect(page.locator(pageSelector)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(pageSelector)).toContainText(text);
  expect(new URL(page.url()).hash).toBe(`#/${kind}/${id}?civ=Georgians`);
  await page.goBack();
  await expect(page).toHaveURL(useTabUrl ? tabRoutePattern(routeId) : routePattern(routeId), { timeout: 10_000 });
  await expect(entity).toBeFocused({ timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
}

test('格鲁吉亚双锚点单向落地、中性入口、双签顺序与第二卡精确结构', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const viewport = { width: 1280, height: 900 };
  await openHash('/about-data', { ready: '#about-data .src-table', viewport, theme: 'light' });
  for (const route of ROUTES) {
    await page.goto(`./#/civ/Georgians#formation-${route.id}`);
    await expect(page).toHaveURL(routePattern(route.id));
    await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/#\/about-data$/, { timeout: 10_000 });
  }

  await openHash('/civ/Georgians#more', { ready: '[data-testid="civ-tool-formations"]', viewport, theme: 'light' });
  await page.getByTestId('civ-tool-formations').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Georgians$/);
  await expect(page.locator('#formation-georgians-feudal-scouts')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Georgians&age=4$/);
  await expect(page.locator(`#formation-${TOWERS_ID}`)).toBeVisible({ timeout: 15_000 });
  await expectTabOrder(page);
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(FIELD_TAB_URL);
  await expectFieldCard(page);
  expect(FIELD_WEAKNESS).toHaveLength(55);
});

test('格鲁吉亚第一卡与第二卡原建筑科技支点资料往返均精准回焦', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash(`/formations?civ=Georgians&route=${TOWERS_ID}`, { ready: `#formation-${TOWERS_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectEntityRoundTrip(page, TOWERS_ID, 'building', '235', '大型箭塔', '#building h1');
  await expectEntityRoundTrip(page, TOWERS_ID, 'tech', '923', '斯万箭塔', '#tech h1');
  const tabs = page.getByTestId('formations-result').getByRole('tab');
  await tabs.nth(1).click();
  await expect(page).toHaveURL(FIELD_TAB_URL);
  await expectFieldCard(page);
  await expectEntityRoundTrip(page, FIELD_ID, 'building', '1806', '强化教堂', '#building h1', true);
  await expectEntityRoundTrip(page, FIELD_ID, 'tech', '924', '阿兹瑙里骑兵', '#tech h1', true);
});

test('格鲁吉亚第二卡单兵实算实点为满科技等资源且预算 3000 对价 28 比 22', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(FIELD_ROUTE, { ready: `#formation-${FIELD_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectFieldDuelHrefQuery(queryFromHref(initialActions.duel));
  expect(initialActions.duel).toBe(`#/duel?${FIELD_DUEL_QUERY}`);
  await page.locator('.formation-action-primary').click();
  await expect(page.locator('#duel')).toBeVisible({ timeout: 15_000 });
  expectFieldDuelHrefQuery(hashParams(page));
  await expect(page.locator('#duel-config-label')).toHaveText('等资源口径');
  await expect(page.locator('#duel-bud')).toHaveValue('3000');
  await expect(page.locator('#duel-a-unit')).toHaveAttribute('data-value', '1805');
  await expect(page.locator('#duel-a-civ')).toHaveAttribute('data-value', 'Georgians');
  await expect(page.locator('#duel-a-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('#duel-b-unit')).toHaveAttribute('data-value', '569');
  await expect(page.locator('#duel-b-civ')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#duel-b-age')).toHaveAttribute('data-value', '4');
  await expect(page.locator('[data-t="pk-cost-a"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-t="pk-cost-a"] [data-t="pk-count"] b')).toHaveText('28');
  await expect(page.locator('[data-t="pk-cost-b"] [data-t="pk-count"] b')).toHaveText('22');
  await expect(page.locator('[data-t="pk-cost-a"] [data-t="pk-budget"]')).toContainText('2940 / 3000');
  await expect(page.locator('[data-t="pk-cost-b"] [data-t="pk-budget"]')).toContainText('2970 / 3000');
  await expect(page.locator('[data-t="battle-replay"]')).toBeVisible({ timeout: 60_000 });
  await page.goBack();
  await expect(page).toHaveURL(FIELD_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
});

test('格鲁吉亚第二卡持续生产为单一城堡莫纳斯帕行、科技为空且返回不污染默认链接', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(FIELD_ROUTE, { ready: `#formation-${FIELD_ID}`, viewport: { width: 1280, height: 900 }, theme: 'light' });
  const initialActions = await readActionHrefs(page);
  expectFieldProductionQuery(queryFromHref(initialActions.production));
  await page.locator('.formation-action-secondary').click();
  await expect(page).toHaveURL(/#\/production\?/);
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectFieldProductionQuery(hashParams(page));
  await expect(page.getByTestId('production-row')).toHaveCount(1);
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '1805');
  await expect(page.locator('#production-building-0')).toHaveValue('82');
  await expect(page.locator('#production-count-0')).toHaveValue('1');
  expect(hashParams(page).get('techs')).toBe('');
  expect(hashParams(page).get('techs')).not.toContain('588');
  await expect(page.locator('[data-testid="production-page"] [role="alert"]')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(FIELD_URL, { timeout: 10_000 });
  expect(await readActionHrefs(page)).toEqual(initialActions);
  await page.locator('.formation-action-secondary').click();
  await expect(page.getByTestId('production-page')).toBeVisible({ timeout: 15_000 });
  expectFieldProductionQuery(hashParams(page));
});

test('格鲁吉亚第二卡双宽双主题零横溢、数字零折行与文本无裁切', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  for (const width of [1280, 390] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `${width}px ${theme}`;
      await openHash(FIELD_ROUTE, { ready: `#formation-${FIELD_ID}`, viewport: { width, height: width < 721 ? 844 : 900 }, theme, waitFonts: true });
      await expectFieldCard(page);
      await expectNoHorizontalOverflow(page, `${label} 阵容页无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      const weak = page.getByTestId('formation-route-panel').locator('.formation-weakness p');
      const metrics = await weak.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight }));
      expect(metrics.sw, `${label} 短板无横向裁切`).toBeLessThanOrEqual(metrics.cw + 1);
      expect(metrics.sh, `${label} 短板无纵向裁切`).toBeLessThanOrEqual(metrics.ch + 1);
    }
  }
});
