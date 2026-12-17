import AxeBuilder from '@axe-core/playwright';
import { clickJumpAndExpectLanding, dockButton, dockButtonMetrics, measureCalcDock, settleCalcDock } from './calcDock';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const PROD_DOCK_SELECTORS = {
  title: '#production-summary-title',
  critical: '.production-errors ul > li:first-child, .production-empty-box, .supply-pending-main, .production-hero-main',
  scope: '#production-summary',
};

async function expectSummaryAxeClean(page: Page, label: string) {
  expect(await page.locator('ul[role="status"], ol[role="status"]').count(), `${label} 无 ul/ol[role=status]`).toBe(0);
  const result = await new AxeBuilder({ page }).include('main .pane').withTags(AXE_TAGS).analyze();
  const violations = result.violations.flatMap((v) => v.nodes.map((n) => ({ id: v.id, target: n.target.join(' ') })));
  expect(violations, `${label} Axe 零违规`).toEqual([]);
}

async function activeCardKeys(page: Page): Promise<string[]> {
  return page
    .locator('.production-resources > [data-testid^="production-resource-"]')
    .evaluateAll((els) => els.map((el) => (el.getAttribute('data-testid') ?? '').replace('production-resource-', '')));
}

test('AC1：分民去重、条件分布条比例、全宽单卡与展开后新增需求自动移卡', async ({ page, openHash }) => {
  await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.getByTestId('production-total')).toHaveText('合计 5 人');
  await expect(page.locator('.production-dist-legend, .production-dist-bar')).toHaveCount(0);
  expect(await activeCardKeys(page)).toEqual(['Food']);

  const rates = page.getByTestId('production-rates');
  const summary = rates.locator('summary');
  const beforeUrl = page.url();
  await expect(summary).toContainText('无开销资源');
  await expect(summary).toContainText('木材、黄金、石料');
  await expect(summary).toContainText('查看单人速率');

  const summaryBox = await summary.boundingBox();
  expect(summaryBox?.height ?? 0, '折叠入口高度不低于 56px').toBeGreaterThanOrEqual(55.5);

  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(rates).toHaveAttribute('open', '');
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('收起单人速率');
  await expect(page.getByTestId('production-rate-Wood')).toContainText('每村民 18.1 / 分钟');
  await expect(page.getByTestId('production-rate-Gold')).toContainText('每村民 17.74 / 分钟');
  await expect(page.getByTestId('production-rate-Stone')).toContainText('每村民 17.01 / 分钟');
  expect(page.url()).toBe(beforeUrl);

  // 展开状态下新增骑士行：黄金立刻移入主卡，折叠区保持展开并仅剩木/石
  await page.getByRole('button', { name: '添加需求', exact: true }).click();
  await page.locator('#production-unit-1').click();
  const dialog = page.getByRole('dialog', { name: '需求 2 单位', exact: true });
  await dialog.locator('.cp-q').fill('骑士');
  await dialog.locator('[role="option"][data-unit="38"]').click();
  expect(await activeCardKeys(page)).toEqual(['Food', 'Gold']);
  await expect(rates).toHaveAttribute('open', '');
  await expect(summary).toContainText('木材、石料');
  await expect(page.getByTestId('production-rate-Gold')).toHaveCount(0);

  await summary.focus();
  await page.keyboard.press('Space');
  await expect(rates).not.toHaveAttribute('open', '');
  await expect(summary).toBeFocused();

  // 双资源（2 座靶场弩手：木 7 金 12）与三资源（1 TC + 1 靶场 + 1 马厩：食 9 木 4 金 15）
  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=24%3A87%3A2', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 19 人');
  expect(await activeCardKeys(page)).toEqual(['Wood', 'Gold']);
  const segWidths = await page.locator('.production-dist-bar > .production-dist-seg').evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().width),
  );
  expect(segWidths).toHaveLength(2);
  expect(segWidths[1]!).toBeGreaterThan(segWidths[0]!);
  expect(Math.abs(segWidths[0]! / (segWidths[0]! + segWidths[1]!) - 7 / 19)).toBeLessThan(0.03);

  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1%2C24%3A87%3A1%2C38%3A101%3A1', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 28 人');
  expect(await activeCardKeys(page)).toEqual(['Food', 'Wood', 'Gold']);
  const thirdCardWide = await page.evaluate(() => {
    const grid = document.querySelector('.production-resources')!.getBoundingClientRect();
    const gold = document.querySelector('[data-testid="production-resource-Gold"]')!.getBoundingClientRect();
    return Math.abs(gold.width - grid.width);
  });
  expect(thirdCardWide, '三卡时末卡跨满整行').toBeLessThanOrEqual(1);
});

test('AC2：外部供给抵扣必主显、分层排序、零毛需求补齐速率、光环速率与全活跃无空入口', async ({ page, openHash }) => {
  // 1. 圣物精确抵扣（1 马厩骑士 + 5 圣物：食 5 + 金被覆盖 0 人，单资分民无分布条）
  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A1&sup=1&relics=5', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 5 人');
  await expect(page.locator('.production-dist-bar')).toHaveCount(0);
  expect(await activeCardKeys(page)).toEqual(['Food', 'Gold']);
  await expect(page.getByTestId('production-resource-Gold')).toContainText('外部已覆盖');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('150 / 分钟');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('−150 / 分钟');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('净缺口');
  await expect(page.getByTestId('production-rates').locator('summary')).toContainText('木材、石料');

  // 2. 圣物超额抵扣（1 靶场弩手 + 4 圣物：木 4 + 金盈余 +20）
  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=24%3A87%3A1&sup=1&relics=4', {
    ready: '[data-testid="production-total"]',
  });
  expect(await activeCardKeys(page)).toEqual(['Wood', 'Gold']);
  await expect(page.getByTestId('production-resource-Gold')).toContainText('稳态盈余');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('+20 / 分钟');

  // 3. 渔船全额抵扣（1 TC 村民 + 6 渔船：在产合计 0 人，无停产提示，食物覆盖卡必显）
  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1&sup=1&ships=6', {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 0 人');
  await expect(page.locator('.production-hero-rows')).toContainText('1 行在产');
  await expect(page.getByTestId('production-paused-note')).toHaveCount(0);
  expect(await activeCardKeys(page)).toEqual(['Food']);
  await expect(page.getByTestId('production-resource-Food')).toContainText('外部已覆盖');
  await expect(page.getByTestId('production-resource-Food')).toContainText('+13.41 / 分钟');

  // 4. 勃艮第葡萄园副产金全抵扣
  await openHash('/production?civ=Burgundians&age=4&walk=3&farm=1&techs=754&rows=83%3A109%3A15%2C567%3A12%3A1&sup=1', {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 70 人');
  expect(await activeCardKeys(page)).toEqual(['Food', 'Gold']);
  await expect(page.getByTestId('production-resource-Food')).toContainText('触发葡萄园副产金');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('外部已覆盖');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('+16.17 / 分钟');

  // 5. 葡萄牙 2 座大商站：四资全活跃按 食/金 -> 木/石 分层，补齐零毛需求速率，且无空折叠入口
  await openHash('/production?civ=Portuguese&age=4&walk=3&farm=1&techs=&rows=38%3A101%3A1&sup=1&feit=2', {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 0 人');
  expect(await activeCardKeys(page)).toEqual(['Food', 'Gold', 'Wood', 'Stone']);
  await expect(page.getByTestId('production-rates')).toHaveCount(0);
  await expect(page.getByTestId('production-resource-Wood')).toContainText('每村民 18.1 / 分钟');
  await expect(page.getByTestId('production-resource-Wood')).toContainText('盈余单列不折算为村民');
  await expect(page.getByTestId('production-resource-Wood')).not.toContainText('所需伐木工');
  await expect(page.getByTestId('production-resource-Stone')).toContainText('每村民 17.01 / 分钟');

  // 6. 葡萄牙采果副产木
  await openHash('/production?civ=Portuguese&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1&sup=1&ftask=berries', {
    ready: '[data-testid="production-total"]',
  });
  expect(await activeCardKeys(page)).toEqual(['Food', 'Wood']);
  await expect(page.getByTestId('production-resource-Wood')).toContainText('+40 / 分钟');
  await expect(page.getByTestId('production-resource-Wood')).toContainText('每村民 18.1 / 分钟');

  // 7. 格鲁吉亚教堂光环速率标注（展开无开销区查食/石光环前后速率）
  await openHash('/production?civ=Georgians&age=3&walk=3&farm=1&techs=&rows=24%3A87%3A2&sup=1&fc=food%2Cstone', {
    ready: '[data-testid="production-total"]',
  });
  expect(await activeCardKeys(page)).toEqual(['Wood', 'Gold']);
  await expect(page.getByTestId('production-resource-Wood')).toContainText('未覆盖光环');
  await page.getByTestId('production-rates').locator('summary').click();
  await expect(page.getByTestId('production-rate-Food')).toContainText('农田');
  await expect(page.getByTestId('production-rate-Food')).toContainText('教堂光环 ×1.10');
  await expect(page.getByTestId('production-rate-Food')).toContainText('原 28.08 / 分钟');
  await expect(page.getByTestId('production-rate-Stone')).toContainText('教堂光环 ×1.10');
  await expect(page.getByTestId('production-rate-Stone')).toContainText('原 17.01 / 分钟');

  // 8. 契丹农田估算与牧场未定量替代标注（展开无开销区查食物标注）
  await openHash('/production?civ=Khitans&age=3&walk=3&farm=1&techs=&rows=24%3A87%3A2&sup=1', {
    ready: '[data-testid="production-total"]',
  });
  await page.getByTestId('production-rates').locator('summary').click();
  await expect(page.getByTestId('production-rate-Food')).toContainText('农田估算');
  await expect(page.getByTestId('production-rate-Food')).toContainText('牧场未定量替代');
});

test('AC3 与 AC4：三种零人态、停产外供及阵容补给双模式一致', async ({ page, openHash }) => {
  // 全部暂停无外供：明确提示、不画空主卡网格、折叠区可查全部四资速率
  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A0', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 0 人');
  await expect(page.getByTestId('production-paused-note')).toHaveText('全部产线已暂停，当前没有持续资源开销。');
  await expect(page.locator('.production-resources')).toHaveCount(0);
  const pausedRates = page.getByTestId('production-rates');
  await expect(pausedRates.locator('summary')).toContainText('食物、木材、黄金、石料');
  await pausedRates.locator('summary').click();
  for (const key of ['Food', 'Wood', 'Gold', 'Stone']) {
    await expect(page.getByTestId(`production-rate-${key}`)).toBeVisible();
  }

  // 全部暂停 + 3 圣物：保留停产提示与黄金盈余主卡，另三项收起
  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A0&sup=1&relics=3', {
    ready: '[data-testid="production-total"]',
  });
  await expect(page.getByTestId('production-paused-note')).toBeVisible();
  expect(await activeCardKeys(page)).toEqual(['Gold']);
  await expect(page.getByTestId('production-resource-Gold')).toContainText('+90 / 分钟');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('每村民 17.74 / 分钟');
  await expect(page.getByTestId('production-rates').locator('summary')).toContainText('食物、木材、石料');

  // 清空全部行：保留原空态，无停产提示与速率入口
  await openHash('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=', {
    ready: '[data-testid="production-empty"]',
  });
  await expect(page.getByTestId('production-paused-note')).toHaveCount(0);
  await expect(page.getByTestId('production-rates')).toHaveCount(0);

  // 阵容补给：法兰克 10 游侠 2 马厩同步收起木/石且无分布条
  await openHash('/production?mode=army-cost', { ready: '[data-testid="army-cost-page"]', viewport: { width: 1280, height: 900 } });
  await page.getByTestId('army-cost-example').click();
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  await page.getByRole('radio', { name: '仅按当前已完成研究' }).check();
  await page.getByRole('checkbox', { name: '第 1 行 确认形态' }).check();
  await page.getByRole('combobox', { name: '第 1 行 专用生产建筑' }).selectOption('101');
  const countInput = page.getByRole('textbox', { name: '第 1 行 建筑座数' });
  await countInput.fill('2');
  await countInput.press('Enter');
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await expect(page.locator('.production-dist-bar')).toHaveCount(0);
  expect(await activeCardKeys(page)).toEqual(['Food', 'Gold']);
  await expect(page.getByTestId('production-rates').locator('summary')).toContainText('木材、石料');
  await page.getByTestId('production-rates').locator('summary').click();
  await expect(page.getByTestId('production-rate-Wood')).toContainText('每村民 18.1 / 分钟');
  await expect(page.getByTestId('production-rate-Stone')).toContainText('每村民 17.01 / 分钟');
});

test('AC5：390 与 360 浅深双主题吸底栏落点、底部开合不误切与 Axe 零违规', async ({ page, openHash }) => {
  for (const vp of [
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const label = `默认单资源 ${vp.width} ${theme}`;
      await openHash('/production', { ready: '[data-testid="production-total"]', viewport: vp, theme, waitFonts: true });
      await expectNoHorizontalOverflow(page, label);
      await expectNoWrappedNums(page, '#production-summary', label);
      await expectSummaryAxeClean(page, label);

      await clickJumpAndExpectLanding(page, PROD_DOCK_SELECTORS, 'production-summary-title', label);
      const summary = page.getByTestId('production-rates').locator('summary');
      await summary.focus();
      await page.keyboard.press('Enter');
      await settleCalcDock(page);
      const openedMetrics = await measureCalcDock(page, PROD_DOCK_SELECTORS);
      expect(Boolean(dockButtonMetrics(openedMetrics, '返回编辑')), `${label} 展开后保持返回编辑`).toBe(true);
      expect(Boolean(dockButtonMetrics(openedMetrics, '看结果')), `${label} 展开后不闪现看结果`).toBe(false);
      await expectNoHorizontalOverflow(page, `${label} 展开后`);
      await expectSummaryAxeClean(page, `${label} 展开后`);

      await page.keyboard.press('Space');
      await settleCalcDock(page);
      const closedMetrics = await measureCalcDock(page, PROD_DOCK_SELECTORS);
      expect(Boolean(dockButtonMetrics(closedMetrics, '返回编辑')), `${label} 收起后保持返回编辑`).toBe(true);

      await dockButton(page, '返回编辑').click({ force: true });
      await expect(page.locator('#production-count-0')).toBeFocused();
    }
  }

  // 供给抵扣场景在 390 浅/深主题零横溢与 Axe 零违规
  await openHash('/production?civ=Portuguese&age=4&walk=3&farm=1&techs=&rows=38%3A101%3A1&sup=1&feit=2', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 390, height: 844 },
    theme: 'light',
    waitFonts: true,
  });
  await expectNoHorizontalOverflow(page, '葡萄牙大商站 390 light');
  await expectSummaryAxeClean(page, '葡萄牙大商站 390 light');
  await applyTheme(page, 'dark');
  await expectNoHorizontalOverflow(page, '葡萄牙大商站 390 dark');
  await expectSummaryAxeClean(page, '葡萄牙大商站 390 dark');
});
