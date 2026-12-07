import { expect, expectNoHorizontalOverflow, expectUnitOptionValue, pickUnitOption, test, type Page } from './fixtures';

function armyCostHash({
  civ,
  age = '4',
  rows,
  done = [],
  targets = [],
}: {
  civ: string;
  age?: string;
  rows: { unit: number; qty: string }[];
  done?: string[];
  targets?: string[];
}) {
  return (
    '/production?' +
    new URLSearchParams({
      mode: 'army-cost',
      acv: '1',
      acdata: '188329',
      civ,
      age,
      acunits: JSON.stringify(rows),
      acdone: JSON.stringify(done),
      actargets: JSON.stringify(targets),
    }).toString()
  );
}

async function confirmSupplyRow(page: Page, index: number, building: string, count: string) {
  await page.getByRole('checkbox', { name: `第 ${index} 行 确认形态` }).check();
  await page.getByRole('combobox', { name: `第 ${index} 行 专用生产建筑` }).selectOption(building);
  await page.getByRole('textbox', { name: `第 ${index} 行 建筑座数` }).fill(count);
}

test('训练总价（#978）：默认帝王空态、增行计价、部分错误小计、坏链拦截与跨模式切换保留', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/production?mode=train-total', { ready: '[data-testid="train-total-empty"]', viewport: { width: 1280, height: 844 } });
  await expect(page.getByRole('heading', { level: 1, name: '训练总价' })).toBeVisible();
  await expect(page.locator('#train-total-age')).toHaveAttribute('data-value', '4');

  await page.getByRole('button', { name: '添加兵种', exact: true }).click();
  await expect(page.getByTestId('train-total-row')).toHaveCount(1);
  const food = page.getByTestId('train-total-resource-Food');
  const once = (await food.innerText()).replace(/\s/g, '');
  await page.getByLabel('兵种 1 训练数量').fill('2');
  await expect.poll(async () => (await food.innerText()).replace(/\s/g, '')).not.toBe(once);

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(decodeURIComponent(copied)).toContain(':2');

  // 混合非法行给出部分小计；坏链禁用复制并可恢复
  await openHash('/production?mode=train-total&civ=Franks&age=4&units=83:2,83:abc', { ready: '[data-testid="train-total-result"]' });
  await expect(page.getByTestId('train-total-result')).toContainText('已计入 1 / 2 行');

  await openHash('/production?mode=train-total&mode=train-total', { ready: '[data-testid="train-total-error"]' });
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('link', { name: '回到训练总价入口', exact: true }).click();
  await expect(page.getByTestId('train-total-empty')).toBeVisible();
});

test('跨文明训练对照（#459）：深链还原、切形态保留文明集合、清空文明持久与未知模式报错', async ({ page, openHash }) => {
  await openHash('/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns', {
    ready: '[data-testid="train-compare-row"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByRole('heading', { level: 1, name: '跨文明训练对照', exact: true })).toBeVisible();
  await expectUnitOptionValue(page.locator('#train-compare-unit'), '38');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(2);

  // 未传 civs 默认展开多文明；切形态实体化原文明集并显式标不可用文明
  await openHash('/production?mode=train-compare&v=1&unit=38&age=3&n=10', { ready: '[data-testid="train-compare-row"]' });
  await pickUnitOption(page, '#train-compare-unit', '283');
  await expect(page.locator('[data-testid="train-compare-row"][data-civ="Burgundians"]')).toBeVisible();
  await expect(page.locator('[data-testid="train-compare-unavailable"][data-civ="Franks"]')).toBeVisible();

  // 空文明集与未知模式均不回落默认
  await openHash('/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=', { ready: 'main' });
  await expect(page.locator('main')).toContainText('选择文明后对照');
  await expect(page.getByTestId('train-compare-row')).toHaveCount(0);

  await openHash('/production?mode=unknown&v=1&unit=38&age=3&n=10&civs=Franks', { ready: '[role="alert"]' });
  await expect(page.getByTestId('production-total')).toHaveCount(0);
});

test('阵容新增费用账本（#1402/#1459）与原阵容继续规划持续生产回程（#1195）', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // 1. 保加利亚鼓风炉 + 意大利弹道学小数折后价账本与零溢出
  await openHash(armyCostHash({ civ: 'Bulgarians', rows: [{ unit: 1227, qty: '10' }], targets: ['t:75'] }), {
    ready: '[data-t="army-decimal-note"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="army-decimal-note"]')).toContainText('有 1 项研究的折后价含小数');
  await openHash(
    armyCostHash({
      civ: 'Italians',
      rows: [
        { unit: 868, qty: '10' },
        { unit: 691, qty: '3' },
      ],
      targets: ['t:93'],
    }),
    { ready: '.army-primary', viewport: { width: 360, height: 800 } },
  );
  await expect(page.locator('.army-primary')).toContainText('1,548.75');
  await expectNoHorizontalOverflow(page);

  // 2. 哥特阵容 -> 用这些兵种规划持续生产 -> 显式纳入无政府+化学 -> 合计 76 人 -> 独立链接与回程无篡改
  const gothsLedger = armyCostHash({
    civ: 'Goths',
    rows: [
      { unit: 761, qty: '1' },
      { unit: 359, qty: '1' },
      { unit: 36, qty: '1' },
    ],
  });
  await openHash(gothsLedger, { ready: '[data-testid="army-cost-page"]', viewport: { width: 1280, height: 900 } });
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  await expect(page.getByTestId('production-total')).toHaveCount(0);

  await page.getByRole('radio', { name: '按所选计划研究完成后估算' }).check();
  await page.getByRole('checkbox', { name: '纳入无政府' }).check();
  await page.getByRole('checkbox', { name: '纳入化学' }).check();
  await confirmSupplyRow(page, 1, '12', '2');
  await confirmSupplyRow(page, 2, '12', '3');
  await confirmSupplyRow(page, 3, '49', '1');
  await expect(page.getByTestId('production-total')).toHaveText('合计 76 人');
  await expect(page.getByTestId('army-supply-rate')).toHaveText(['9 名 / 分钟', '9.82 名 / 分钟', '1.07 名 / 分钟']);

  await page.getByRole('link', { name: '返回原阵容账本', exact: true }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();
  await expect(page.getByText('原兵种、数量和研究状态未更改。')).toBeVisible();
});

test('PK 与生产模式双向透传（#1009）：PK A/B 带入训练总价、训练总价转持续生产与去重跳过提示', async ({ page, openHash }) => {
  await openHash('/duel?a=559.Chinese.4..&b=5.Hindustanis.4.47.&m=n&na=30&nb=17', {
    ready: '#duel-a',
    viewport: { width: 1280, height: 900 },
  });
  await page.locator('#duel-a').getByRole('link', { name: '算 A 方训练总价' }).click();
  await expect(page.getByTestId('train-total-row')).toHaveCount(1);
  await expect(page.getByLabel('兵种 1 训练数量')).toHaveValue('30');
  await expect(page.getByTestId('production-transfer')).toContainText('已带入单位 PK 的 A 方');

  // 训练总价 -> 持续生产：合并重复行、跳过不可用兵种并给出横幅说明
  await openHash('/production?mode=train-total&civ=Chinese&age=4&units=559:30,291:5,559:abc,83:', {
    ready: '[data-testid="train-total-row"]',
  });
  await page.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name: '持续生产', exact: true }).click();
  await expect(page.locator('#production-unit-0')).toHaveAttribute('data-value', '559');
  await expect(page.locator('#production-unit-1')).toHaveAttribute('data-value', '83');
  await expect(page.locator('#production-unit-2')).toHaveCount(0);
  await expect(page.getByTestId('production-transfer')).toContainText('已跳过日本武士：当前不可用');
});
