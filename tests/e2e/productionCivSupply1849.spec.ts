import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { pickAge } from './helpers/agePicker';

const PORTUGUESE = './#/production?civ=Portuguese&age=4&walk=3&farm=1&techs=47&rows=83%3A109%3A1%2C5%3A87%3A2%2C1001%3A82%3A1';
const PORTUGUESE_RELICS =
  './#/production?civ=Portuguese&age=4&walk=3&farm=1&techs=13%2C14%2C47%2C55%2C202%2C203%2C213%2C221%2C249%2C278%2C279%2C315&rows=1003%3A82%3A1%2C359%3A12%3A2&sup=1&relics=3&feit=2';
const PORTUGUESE_ONE_CASTLE =
  './#/production?civ=Portuguese&age=4&walk=3&farm=1&techs=13%2C14%2C47%2C55%2C202%2C203%2C213%2C221%2C249%2C278%2C279%2C315&rows=1003%3A82%3A1&sup=1&relics=3&feit=2';
const BURGUNDIANS = './#/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1%2C38%3A101%3A2';
const VIETNAMESE = './#/production?civ=Vietnamese&age=4&walk=3&farm=1&techs=202%2C203%2C221&rows=83%3A109%3A1%2C492%3A87%3A3%2C442%3A45%3A2';
const GEORGIANS = './#/production?civ=Georgians&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1%2C38%3A101%3A2';
const GURJARAS = './#/production?civ=Gurjaras&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1%2C1751%3A101%3A2';
const WEI = './#/production?civ=Wei&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1%2C1944%3A101%3A2';
const KHITANS = './#/production?civ=Khitans&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1';
const FRANKS = './#/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1';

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

test('issue 1849 Portuguese Feitoria 0/1/2, stone surplus, age/civ cleanup, and out-of-range error guard', async ({ page }) => {
  await page.goto(PORTUGUESE);
  await expect(page.getByTestId('production-total')).toHaveText('合计 35 人');
  await page.locator('#production-supply-toggle').click();
  await expect(page.getByTestId('supply-civ-section')).toContainText('葡萄牙专属 · 大商站供给');

  const input = page.getByRole('textbox', { name: '大商站座数', exact: true });
  await input.fill('2');
  await expect(page.getByTestId('production-total')).toHaveText('合计 17 人');
  await expect(page.getByTestId('supply-entities')).toContainText('17 名村民 · 2 座大商站');
  await expect(page.getByTestId('supply-population')).toContainText('57 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('净增 +22 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 18 名村民');
  await expect(page.getByTestId('supply-saved')).toContainText('纯村民基线 35 人口');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-warn/);
  await expect(page.getByTestId('supply-saved')).not.toHaveClass(/is-positive/);
  await expect(page.getByTestId('production-resource-Stone')).toContainText('0 人');
  await expect(page.getByTestId('production-resource-Stone')).toContainText('+36 / 分钟');

  // Out-of-range 15 triggers field error, conditional aria-describedby, single role="alert", and disabled copy
  await input.fill('15');
  await expect(page.locator('#production-supply-feitoria-error')).toBeVisible();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveAttribute('aria-describedby', 'production-supply-feitoria-error');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();

  await input.fill('2');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();

  // Lowering age to Castle clears feitoria and unmounts civ section
  await pickAge(page, '#production-age', '3');
  await expect(page.getByTestId('supply-civ-section')).toHaveCount(0);
  expect(page.url()).not.toContain('feit=');

  // Portuguese 2 Feitorias + 3 relics (35->58, +23) and 1 Castle only (20->49, +29) show is-warn without is-positive
  await page.goto(PORTUGUESE_RELICS);
  await expect(page.getByTestId('supply-saved')).toContainText('净增 +23 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 17 名村民');
  await expect(page.getByTestId('supply-saved')).toContainText('纯村民基线 35 人口');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-warn/);
  await expect(page.getByTestId('supply-saved')).not.toHaveClass(/is-positive/);

  await page.goto(PORTUGUESE_ONE_CASTLE);
  await expect(page.getByTestId('supply-saved')).toContainText('净增 +29 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 11 名村民');
  await expect(page.getByTestId('supply-saved')).toContainText('纯村民基线 20 人口');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-warn/);
  await expect(page.getByTestId('supply-saved')).not.toHaveClass(/is-positive/);
});

test('issue 1849 Burgundian Vineyards and Vietnamese Paper Money DAG offsets and tech isolation', async ({ page }) => {
  await page.goto(BURGUNDIANS);
  // "经济科技全研究" must NOT check Burgundian Vineyards (754)
  await page.getByRole('button', { name: '经济科技全研究', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '勃艮第葡萄园', exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: '清空手动选择', exact: true }).click();

  await page.locator('#production-supply-toggle').click();
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');

  // Checking Vineyards from tech group syncs and drops 21 -> 20
  await page.getByRole('checkbox', { name: '勃艮第葡萄园', exact: true }).check();
  await expect(page.getByTestId('production-total')).toHaveText('合计 20 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 10 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 10 名村民');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);
  await expect(page.getByTestId('production-resource-Gold')).toContainText('勃艮第葡萄园副产');

  // Switching food task to berries zeroes vineyards contribution
  await page.getByRole('combobox', { name: '村民食物采集方式', exact: true }).selectOption('berries');
  await expect(page.getByTestId('supply-vineyards-banner')).toContainText('暂不产生副产黄金');

  // Vietnamese Paper Money with 202/203/221 -> 61 -> 59
  await page.goto(VIETNAMESE);
  await expect(page.getByTestId('production-total')).toHaveText('合计 61 人');
  await page.locator('#production-supply-toggle').click();
  await expect(page.locator('.papermoney-tier.is-current')).toContainText('2.376');
  await page.getByRole('checkbox', { name: '纸币', exact: true }).check();
  await expect(page.getByTestId('production-total')).toHaveText('合计 59 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 2 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 2 名村民');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);
  await expect(page.getByTestId('production-resource-Gold')).toContainText('纸币副产');
});

test('issue 1849 Georgian Church Aura (legacy + army-supply), Armenian dirty URL notice, and Franks zero pollution', async ({ page }) => {
  await page.goto(GEORGIANS);
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await page.locator('#production-supply-toggle').click();

  await page.getByRole('checkbox', { name: /食物村民/ }).check();
  await page.getByRole('checkbox', { name: /黄金村民/ }).check();
  await expect(page.getByTestId('production-total')).toHaveText('合计 28 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 2 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 2 名村民');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);
  await expect(page.getByTestId('production-resource-Food')).toContainText('教堂光环 ×1.10');
  await expect(page.getByTestId('production-resource-Food')).toContainText('原 28.08');

  const selectAllBtn = page.getByRole('button', { name: '全选 4 项', exact: true });
  await selectAllBtn.click();
  await expect(selectAllBtn).toBeFocused();
  await expect(page.getByTestId('supply-civ-badge')).toContainText('已覆盖 4 项');

  const clearBtn = page.getByRole('button', { name: '清空覆盖', exact: true });
  await clearBtn.click();
  await expect(clearBtn).toBeFocused();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');

  // Army supply mode: Georgians + 2 Relics + Food/Gold aura -> 34 -> 28
  const geoArmy = armySupplyUrl(
    {
      civ: 'Georgians',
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
  await page.goto(geoArmy);
  await expect(page.getByTestId('production-total')).toHaveText('合计 34 人');
  await page.locator('#production-supply-toggle').click();
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('2');
  await page.getByRole('checkbox', { name: /食物村民/ }).check();
  await page.getByRole('checkbox', { name: /黄金村民/ }).check();
  await expect(page.getByTestId('production-total')).toHaveText('合计 28 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 6 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 6 名村民');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);

  // Armenians dirty URL -> zero church controls + dismissible notice writing back clean URL
  await page.goto('./#/production?civ=Armenians&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1%2C38%3A101%3A2&sup=1&fc=food,gold&feit=2');
  await expect(page.getByTestId('supply-civ-section')).toHaveCount(0);
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.getByTestId('supply-url-notice')).toContainText('强化教堂光环、大商站');
  await page.getByRole('button', { name: '清除提示', exact: true }).click();
  await expect(page.getByTestId('supply-url-notice')).toHaveCount(0);
  expect(page.url()).not.toContain('fc=');
  expect(page.url()).not.toContain('feit=');
  await expect(page.locator('#production-supply-toggle')).toBeFocused();

  // Franks zero pollution
  await page.goto(FRANKS);
  await page.locator('#production-supply-toggle').click();
  await expect(page.getByTestId('supply-civ-section')).toHaveCount(0);
});

test('issue 1849 Gurjaras Mill, Wei Tuntian progressive disclosure/focus, and Khitan Pasture', async ({ page }) => {
  await page.goto(GURJARAS);
  await expect(page.getByTestId('production-total')).toHaveText('合计 31 人');
  await page.locator('#production-supply-toggle').click();
  await page.getByRole('textbox', { name: '绵羊类数量', exact: true }).fill('8');
  await page.getByRole('textbox', { name: '牛类数量', exact: true }).fill('4');
  await expect(page.getByTestId('supply-civ-badge')).toContainText('+31.19 食/分');
  await expect(page.getByTestId('supply-gurjara-cap-hint')).toContainText('2 座磨坊');
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 1 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 1 名村民');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);

  await page.goto(WEI);
  await expect(page.getByTestId('production-total')).toHaveText('合计 31 人');
  await page.locator('#production-supply-toggle').click();
  await expect(page.locator('#production-supply-tuntian-soldiers')).toHaveCount(0);
  const tuntianToggle = page.locator('#production-supply-tuntian-toggle');
  await tuntianToggle.check();
  await expect(page.locator('#production-supply-tuntian-soldiers')).toBeVisible();
  await expect(page.getByTestId('production-total')).toHaveText('合计 31 人');

  await page.locator('#production-supply-tuntian-soldiers').fill('30');
  await expect(page.getByTestId('production-total')).toHaveText('合计 29 人');
  await expect(page.getByTestId('supply-population')).toContainText('29 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 2 人口');
  await expect(page.getByTestId('supply-saved')).toContainText('少派 2 名村民');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-positive/);

  // Unchecking Tuntian collapses input, zeroes contribution, and keeps focus on the checkbox
  await tuntianToggle.uncheck();
  await expect(page.locator('#production-supply-tuntian-soldiers')).toHaveCount(0);
  await expect(tuntianToggle).toBeFocused();
  expect(page.url()).not.toContain('tunt=');

  // Khitans: baseline 5 farmers, neutral 0-saved, two-layer pasture card
  await page.goto(KHITANS);
  await page.locator('#production-supply-toggle').click();
  await page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' }).check();
  await expect(page.getByTestId('production-total')).toHaveText('合计 5 人');
  await expect(page.getByTestId('supply-saved')).toContainText('人口持平');
  await expect(page.getByTestId('supply-saved')).toContainText('村民数不变');
  await expect(page.getByTestId('supply-saved')).not.toHaveClass(/is-positive|is-warn/);
  await expect(page.getByTestId('supply-pasture-facts')).toContainText('110 木');
  await expect(page.getByTestId('supply-pasture-facts')).toContainText('0.4759 / 秒');
});

for (const theme of ['light', 'dark'] as const) {
  test(`issue 1849 (${theme}) 360/390/1280 layout, nowrap, 44px hit targets, and Axe WCAG AA`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);

    const cases = [
      [1280, 800, PORTUGUESE + '&sup=1&feit=2'],
      [1280, 800, PORTUGUESE_RELICS],
      [360, 800, PORTUGUESE_RELICS],
      [360, 800, GEORGIANS + '&sup=1&fc=food,gold'],
      [360, 800, WEI + '&techs=1061&sup=1&tunt=30'],
      [390, 844, KHITANS + '&sup=1'],
    ] as const;

    for (const [width, height, url] of cases) {
      await page.setViewportSize({ width, height });
      await page.goto(url);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByTestId('production-supply-ledger')).toBeVisible();
      await assertNoOverflow(page);
      await assertNowrap(page.locator('main .num, main .nw, main .production-number'));

      // 360px Georgian church tiles collapse to single column with horizontal row body
      if (width <= 440 && url.includes('Georgians')) {
        const cols = await page.locator('.church-aura-grid').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
        expect(cols).toBe(1);
      }
      // 360px Wei checkbox embedded .num.nw stays inline (not flex)
      if (url.includes('Wei')) {
        const display = await page
          .locator('.supply-civ-tech .num.nw')
          .first()
          .evaluate((el) => getComputedStyle(el).display);
        expect(display).not.toBe('flex');
      }

      const controls = page.locator(
        '.production-supply-panel button, .production-supply-panel select, .production-supply-panel .production-checkbox, .production-supply-panel .church-aura-tile',
      );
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
