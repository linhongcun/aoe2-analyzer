import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { pickAge } from './helpers/agePicker';

const BURGUNDY = './#/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1';
const BENGALIS = './#/production?civ=Bengalis&age=4&walk=3&farm=1&techs=&rows=83%3A109%3A1%2C1134%3A101%3A1&sup=1&ships=8&ftech=65%2C906&maha=1';
const VARANGIANS = './#/production?civ=Varangians&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1&sup=1&ships=8&ftech=65%2C906';
const SHU = './#/production?civ=Shu&age=3&walk=3&farm=1&techs=&rows=24%3A87%3A2%2C83%3A109%3A1';
const KHMER_IMP = './#/production?civ=Khmer&age=4&walk=3&farm=1&techs=13%2C14%2C213%2C249&rows=93%3A12%3A3&sup=1';
const MAYANS_IMP = './#/production?civ=Mayans&age=4&walk=3&farm=1&techs=13%2C14%2C213%2C249&rows=93%3A12%3A3&sup=1';
const HINDU_GTR = './#/production?civ=Hindustanis&age=4&walk=3&farm=1&techs=13%2C14%2C47%2C55%2C182%2C213%2C249%2C315&rows=207%3A101%3A1&sup=1&relics=3&gtr=1';
const VARANGIANS_TRAP =
  './#/production?civ=Varangians&age=4&walk=3&farm=1&techs=13%2C14%2C55%2C202%2C203%2C213%2C221%2C249%2C278%2C279%2C315&rows=2709%3A82%3A1%2C441%3A101%3A2&sup=1&relics=3&ships=41&fsrc=trap&fwalk=1&ftech=65%2C906';
const MALAY_TRAP = './#/production?civ=Malay&age=4&walk=3&farm=1&techs=&rows=83%3A109%3A1&sup=1&ships=8&fsrc=trap&fwalk=1&ftech=65%2C906';

function armySupplyUrl(source: Record<string, string>, plan: Record<string, unknown>, asv = '1') {
  const asSource = new URLSearchParams({ mode: 'army-cost', acv: '1', acdata: '188329', ...source }).toString();
  return './#/production?' + new URLSearchParams({ mode: 'army-supply', asv, asSource, asPlan: JSON.stringify(plan) }).toString();
}

async function assertNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function assertNowrap(locator: Locator) {
  expect(await locator.count()).toBeGreaterThan(0);
  const wrapped = await locator.evaluateAll((nodes) =>
    nodes.flatMap((node) => {
      const rect = node.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return [];
      const range = document.createRange();
      range.selectNodeContents(node);
      const tops = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top));
      return new Set(tops).size > 1 ? [node.textContent?.trim() ?? ''] : [];
    }),
  );
  expect(wrapped).toEqual([]);
}

test('issue 1848 legacy zero regression, Burgundian relics/atheism/ships, and sup=1 round-trip', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const relicRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/assets\/relicIncome-[^/]+\.js/.test(request.url())) relicRequests.push(request.url());
  });

  await page.goto(BURGUNDY);
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.getByTestId('supply-kpi-strip')).toHaveCount(0);
  await expect(page.getByTestId('supply-head-badge')).toHaveText('未启用 · 基础基线');
  expect(relicRequests).toEqual([]);

  await page.locator('#production-supply-toggle').click();
  await expect.poll(() => relicRequests.length).toBe(1);
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  await expect(page.getByTestId('supply-entities')).toContainText('21 名村民 · 4 件圣物');
  await expect(page.getByTestId('supply-population')).toContainText('21 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 9 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 9 名村民');
  await expect(page.getByTestId('supply-saved')).toContainText('纯村民基线 30 人口');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);

  await page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true }).selectOption('one');
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true }).selectOption('none');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');

  await page.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('8');
  await page.getByRole('checkbox', { name: /刺网/ }).check();
  await expect(page.getByRole('checkbox', { name: /钓线/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '箭羽', exact: true })).toHaveCount(0);

  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');
  await expect(page.getByTestId('supply-entities')).toContainText('14 名村民 · 8 艘渔船 · 4 件圣物');
  await expect(page.getByTestId('supply-population')).toContainText('22 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 8 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 16 名村民');
  await expect(page.getByTestId('supply-saved')).toContainText('纯村民基线 30 人口');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);
  await expect(page.getByTestId('supply-pure-banner')).toContainText('11 艘');
  await expect(page.getByTestId('production-resource-Food')).toContainText('扣除圣物后纯船需 11 艘');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('圣物抵扣');

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('sup=1');
  expect(copied).toContain('relics=4');
  expect(copied).toContain('ships=8');
  expect(copied).toContain('ftech=65%2C906');

  await page.goto(copied);
  await page.reload();
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');
  await expect(page.getByTestId('supply-population')).toContainText('22 人口');

  await page.getByRole('button', { name: '恢复基础基线', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.getByTestId('supply-kpi-strip')).toHaveCount(0);
});

test('issue 1848 army-supply asv=1 zero regression, asv=2 round-trip, 506 sync, and P2-1 error guard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const burgundyArmy = armySupplyUrl(
    {
      civ: 'Burgundians',
      age: '3',
      acunits: JSON.stringify([
        { unit: 38, qty: '10' },
        { unit: 4, qty: '12' },
      ]),
      acdone: '[]',
      actargets: '[]',
    },
    {
      stance: 'current',
      planned: [],
      walk: 3,
      farm: 1,
      rows: [
        { building: 101, count: '2', confirmed: true },
        { building: 87, count: '1', confirmed: true },
      ],
    },
  );
  await page.goto(burgundyArmy);
  await expect(page.getByTestId('production-total')).toHaveText('合计 34 人');
  await expect(page.getByTestId('supply-kpi-strip')).toHaveCount(0);

  await page.locator('#production-supply-toggle').click();
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 24 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 10 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 10 名村民');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('asv=2');

  const fresh = await context.newPage();
  await fresh.goto(copied);
  await expect(fresh.getByTestId('production-total')).toHaveText('合计 24 人');
  await fresh.getByRole('link', { name: '返回原阵容账本', exact: true }).click();
  await expect(fresh.getByTestId('army-cost-page')).toBeVisible();
  await expect(fresh.getByText('原兵种、数量和研究状态未更改。')).toBeVisible();
  await fresh.close();

  // P2-1: even when projected.config === null (stance unselected), supply field error disables copy & shows single role="alert"
  const hinduArmy = armySupplyUrl(
    { civ: 'Hindustanis', age: '3', acunits: JSON.stringify([{ unit: 83, qty: '10' }]), acdone: '["t:506"]', actargets: '[]' },
    { stance: '', planned: [], walk: 3, farm: 1, rows: [{ building: 0, count: '', confirmed: false }] },
  );
  await page.goto(hinduArmy);
  await page.locator('#production-supply-toggle').click();
  await page.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('120');
  await expect(page.locator('#production-supply-ships-error')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '恢复供给默认值', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();

  // Hindustani 506 sync badge from acdone when stance chosen
  await page.getByRole('radio', { name: '仅按当前已完成研究' }).check();
  await expect(page.getByRole('checkbox', { name: /大干道/ })).toBeChecked();
  await expect(page.locator('.supply-grand-trunk .supply-synced')).toHaveText('同步自原账本');
});

test('issue 1848 Bengalis 22.4 pop, P2-2 age cleanup, Varangians double surplus, and Shu warning dedup', async ({ page }) => {
  await page.goto(BENGALIS);
  await expect(page.getByTestId('production-total')).toHaveText('合计 16 人');
  await expect(page.getByTestId('supply-entities')).toContainText('16 名村民 · 8 艘渔船');
  await expect(page.getByTestId('supply-population')).toContainText('22.4 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 1.6 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 8 名村民');
  await expect(page.getByTestId('supply-saved')).toContainText('纯村民基线 24 人口');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);
  await expect(page.getByTestId('production-resource-Food')).toContainText('14 艘');
  // P1-2 at desktop width too: nested .num.nw inside Mahayana checkbox must remain inline
  expect(await page.locator('.supply-mahayana .num.nw').evaluate((el) => getComputedStyle(el).display)).not.toBe('flex');

  // P2-2: lowering age from Imperial to Castle clears Mahayana automatically
  await pickAge(page, '#production-age', '3');
  expect(page.url()).not.toContain('maha=1');
  await expect(page.getByRole('alert')).not.toContainText('大乘佛教');

  // Varangians double surplus & single gold accounting
  await page.goto(VARANGIANS);
  await expect(page.getByTestId('production-total')).toHaveText('合计 0 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('外部已覆盖');
  await expect(page.getByTestId('production-resource-Food')).toContainText('+102.41 / 分钟');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('外部已覆盖');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('+22.26 / 分钟');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('+10.01%');

  // Shu 0-external byproduct reduces 24 -> 23 and clears old warning + .is-warn
  await page.goto(SHU);
  await expect(page.getByTestId('production-total')).toHaveText('合计 24 人');
  await expect(page.locator('.production-summary')).toHaveClass(/is-warn/);
  await page.locator('#production-supply-toggle').click();
  await page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).check();
  await expect(page.getByTestId('production-total')).toHaveText('合计 23 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 1 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 1 名村民');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);
  await expect(page.locator('.production-warnings')).toHaveCount(0);
  await expect(page.locator('.production-summary')).not.toHaveClass(/is-warn/);
});

test('issue 1848 relic chunk retry focus, empty/out-of-range field errors, and URL notice', async ({ page }) => {
  let attempts = 0;
  await page.route(/\/assets\/relicIncome-[^/]+\.js(?:\?.*)?$/, async (route) => {
    attempts++;
    if (attempts <= 2) await route.abort('failed');
    else await route.continue();
  });

  await page.goto(BURGUNDY + '&sup=1&relics=4&ships=8&ftech=65%2C906');
  await expect(page.getByTestId('supply-relic-error')).toBeVisible();
  // P1-3: loading failure must NOT show contradictory hardcoded offset hints
  const relicSection = page.locator('[aria-labelledby="supply-relic-title"]');
  await expect(relicSection).not.toContainText('共抵扣');
  await expect(relicSection).not.toContainText('已自动套用勃艮第');
  // Fishing ships still offset Food while relics degraded to 0
  await expect(page.getByTestId('production-resource-Food')).toContainText('222.41 / 分钟');

  const retryBtn = page.getByRole('button', { name: '重新加载圣物数据', exact: true });
  await retryBtn.click();
  await expect(page.getByTestId('supply-relic-error')).toBeVisible();
  await expect(relicSection).not.toContainText('共抵扣');
  await expect(retryBtn).toBeFocused();

  await retryBtn.click();
  await expect(page.getByTestId('supply-relic-error')).toHaveCount(0);
  await expect(relicSection).toContainText('共抵扣');
  await expect(page.locator('#production-supply-relics')).toBeFocused();
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');
  await page.unrouteAll({ behavior: 'wait' });

  // P2-3 empty input fidelity & out-of-range field error
  await page.goto(BURGUNDY + '&sup=1&relics=&ships=120');
  await expect(page.locator('#production-supply-relics-error')).toBeVisible();
  await expect(page.locator('#production-supply-ships-error')).toBeVisible();
  await expect(page.locator('#production-supply-ships')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#production-supply-ships')).toHaveAttribute('aria-describedby', 'production-supply-ships-error');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await expect(page.locator('.calc-dock-note')).toHaveText('请先修正多元供给设置中的错误，再复制方案。');

  await page.getByRole('button', { name: '恢复供给默认值', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();

  // Incompatible URL parameter notice + clear & focus return
  await page.goto('./#/production?civ=Burgundians&age=3&sup=1&maha=1');
  await expect(page.getByTestId('supply-url-notice')).toContainText('链接中部分不适用于当前文明或时代的供给参数');
  await page.getByRole('button', { name: '清除提示', exact: true }).click();
  await expect(page.getByTestId('supply-url-notice')).toHaveCount(0);
  expect(page.url()).not.toContain('maha=1');
  await expect(page.locator('#production-supply-toggle')).toBeFocused();
});

test('steady-state fixes: Khmer 30.21, Mayan note, Hindustani gtr=1 sync, and fish-trap warnings', async ({ page }) => {
  await page.goto(KHMER_IMP);
  await expect(page.getByTestId('production-resource-Food')).toContainText('10 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('30.21 / 分钟');
  await expect(page.getByTestId('supply-saved')).toContainText('人口持平');
  await expect(page.getByTestId('supply-saved')).toContainText('村民数不变');
  await expect(page.getByTestId('supply-saved')).not.toHaveClass(/is-positive|is-warn/);
  const foodSelect = page.getByRole('combobox', { name: '村民食物采集方式', exact: true });
  await expect(foodSelect.locator('option[value="farm"]')).toHaveText('农田（高棉免回仓）');
  await expect(page.locator('.supply-note-list')).toContainText('0.95 倍率');
  await expect(page.locator('.supply-note-list')).not.toContainText('24 食/分');

  await page.goto(MAYANS_IMP);
  await expect(page.getByTestId('production-resource-Food')).toContainText('11 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('28.19 / 分钟');
  await expect(page.locator('.supply-note-list')).toContainText('0.81 × 1.15 = 0.9315');
  await expect(page.locator('.supply-note-list')).toContainText('未启用多元供给时的基础基线');
  await expect(page.locator('.supply-note-list')).toContainText('15%');

  await page.goto(HINDU_GTR);
  const gtrBox = page.getByRole('checkbox', { name: '大干道', exact: true });
  await expect(gtrBox).toBeChecked();
  await expect(gtrBox.locator('..')).toContainText('由供给链接同步');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('−99 / 分钟');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('5 人');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('28.11 / 分钟');
  await gtrBox.uncheck();
  expect(page.url()).not.toContain('gtr=1');
  await expect(gtrBox).not.toBeChecked();
  await expect(gtrBox.locator('..')).not.toContainText('由供给链接同步');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('−90 / 分钟');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('6 人');

  await page.goto(HINDU_GTR);
  await page.getByRole('button', { name: '清空手动选择', exact: true }).click();
  expect(page.url()).not.toContain('gtr=1');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('−90 / 分钟');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('6 人');

  await page.goto(HINDU_GTR);
  await page.getByRole('button', { name: '经济科技全研究', exact: true }).click();
  expect(page.url()).not.toContain('gtr=1');
  await expect(gtrBox).toBeChecked();
  await expect(gtrBox.locator('..')).not.toContainText('由供给链接同步');

  await page.goto('./#/production?civ=Franks&age=4&sup=1&gtr=1');
  await expect(page.getByTestId('supply-url-notice')).toBeVisible();
  await page.getByRole('button', { name: '清除提示', exact: true }).click();
  await expect(page.getByTestId('supply-url-notice')).toHaveCount(0);
  expect(page.url()).not.toContain('gtr=1');
  await expect(page.locator('#production-supply-toggle')).toBeFocused();

  await page.goto(VARANGIANS_TRAP);
  await expect(page.getByTestId('supply-saved')).toContainText('净增 +9 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 32 名村民');
  await expect(page.getByTestId('supply-saved')).toContainText('纯村民基线 32 人口');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-warn/);
  await expect(page.getByTestId('supply-saved')).not.toHaveClass(/is-positive/);
  const trapWarnText = await page.locator('.production-warnings').innerText();
  expect(trapWarnText).toContain('100 木');
  expect(trapWarnText).toContain('养鱼场的建造与续建木材消耗未计入');
  expect(/[A-Za-z]/.test(trapWarnText)).toBe(false);

  const fishSource = page.getByRole('combobox', { name: '鱼源类型', exact: true });
  await fishSource.selectOption('deep');
  await expect(page.locator('.production-warnings')).not.toContainText('养鱼场');
  await fishSource.selectOption('shore');
  await expect(page.locator('.production-warnings')).not.toContainText('养鱼场');
  await fishSource.selectOption('trap');
  await expect(page.locator('.production-warnings')).toContainText('养鱼场');
  await page.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('0');
  await expect(page.locator('.production-warnings')).not.toContainText('养鱼场');
  await page.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('120');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.locator('.production-warnings')).not.toContainText('养鱼场');

  const varangianArmy = armySupplyUrl(
    {
      civ: 'Varangians',
      age: '4',
      acunits: JSON.stringify([
        { unit: 2709, qty: '10' },
        { unit: 441, qty: '10' },
      ]),
      acdone: JSON.stringify(['t:13', 't:14', 't:55', 't:202', 't:203', 't:213', 't:221', 't:249', 't:278', 't:279', 't:315'].sort()),
      actargets: '[]',
    },
    {
      stance: 'current',
      planned: [],
      walk: 3,
      farm: 1,
      rows: [
        { building: 82, count: '1', confirmed: true },
        { building: 101, count: '2', confirmed: true },
      ],
      supply: {
        enabled: true,
        relics: '3',
        atheism: false,
        ships: '41',
        fishSource: 'trap',
        fishWalk: 1,
        fishTechs: [65, 906],
        foodTask: 'farm',
        mahayana: false,
      },
    },
    '2',
  );
  await page.goto(varangianArmy);
  await expect(page.getByTestId('supply-saved')).toContainText('净增 +9 人口');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-warn/);
  await expect(page.locator('.production-warnings')).toContainText('通用单座基础造价 100 木');

  await page.goto(MALAY_TRAP);
  const malayWarnText = await page.locator('.production-warnings').innerText();
  expect(malayWarnText).toContain('2130 食物');
  expect(malayWarnText).not.toContain('66.5');
  expect(malayWarnText).not.toContain('710');
  expect(/[A-Za-z]/.test(malayWarnText)).toBe(false);
});

for (const theme of ['light', 'dark'] as const) {
  test(`issue 1848 (${theme}) 360/390/1280 layout, nowrap numbers, 44px hit targets, and Axe WCAG AA`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);

    for (const [width, height, url] of [
      [360, 800, VARANGIANS],
      [360, 800, BENGALIS],
      [360, 800, VARANGIANS_TRAP],
      [360, 800, MAYANS_IMP],
      [360, 800, HINDU_GTR],
      [390, 844, BURGUNDY + '&sup=1&relics=4&ships=8&ftech=65%2C906'],
      [1280, 800, BURGUNDY + '&sup=1&relics=4&ships=8&ftech=65%2C906'],
      [1280, 800, HINDU_GTR],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(url);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByTestId('production-supply-ledger')).toBeVisible();
      await assertNoOverflow(page);
      await assertNowrap(page.locator('main .num, main .nw, main .production-number'));

      // P1-1: narrow accordion chevron stays on row 1 to the right of title
      if (width <= 520) {
        const titleBox = (await page.locator('.supply-accordion-title').boundingBox())!;
        const chevronBox = (await page.locator('.supply-accordion-head > .ic').boundingBox())!;
        expect(Math.abs(chevronBox.y - titleBox.y), `${theme}@${width} chevron row`).toBeLessThan(titleBox.height);
        expect(chevronBox.x, `${theme}@${width} chevron right`).toBeGreaterThanOrEqual(titleBox.x + titleBox.width - 2);
      }

      // P1-2: nested .num.nw inside checkbox is inline (not flex) and leaves no orphan closing paren line
      if (url === BENGALIS) {
        const inner = page.locator('.supply-mahayana .num.nw');
        expect(await inner.evaluate((el) => getComputedStyle(el).display), `${theme}@${width}`).not.toBe('flex');
        const lineWidths = await page.locator('.supply-mahayana > span').evaluate((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const byTop = new Map<number, number>();
          for (const rect of range.getClientRects()) {
            if (rect.width <= 0 || rect.height <= 0) continue;
            const top = Math.round(rect.top);
            byTop.set(top, (byTop.get(top) ?? 0) + rect.width);
          }
          return [...byTop.values()];
        });
        expect(Math.min(...lineWidths), `${theme}@${width} mahayana orphan wrap`).toBeGreaterThan(24);
      }

      const controls = page.locator('.production-supply-panel button, .production-supply-panel select, .production-supply-panel .production-checkbox');
      const boxes = await controls.evaluateAll((nodes) =>
        nodes
          .map((node) => ({ text: node.textContent?.trim() ?? '', rect: node.getBoundingClientRect() }))
          .filter((item) => item.rect.width > 0 && item.rect.height > 0),
      );
      expect(boxes.length).toBeGreaterThan(0);
      for (const box of boxes) {
        expect(box.rect.height, `${theme}@${width} ${box.text}`).toBeGreaterThanOrEqual(43.5);
        expect(box.rect.width, `${theme}@${width} ${box.text}`).toBeGreaterThanOrEqual(43.5);
      }

      const axe = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `${theme}@${width} ${url}`).toEqual([]);
    }
    expect(errors).toEqual([]);
  });
}
