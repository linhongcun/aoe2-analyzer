import { expect, expectNoHorizontalOverflow, expectUnitOptionValue, hashParams, pickAge, pickCiv, pickUnitOption, test, type Page } from './fixtures';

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

test('经跨文明训练对照切回保留三子页草稿、多跳闭环、面包屑一致与零 age=3 泄露（#2051）', async ({ page, openHash }) => {
  const modeNav = () => page.getByRole('navigation', { name: '生产模式' });
  const crumbs = () => page.getByRole('navigation', { name: '面包屑' });

  // 1. 新会话首次直达跨文明训练对照与报错页：顶栏切往三子页精准落回真实默认时代（3 / 4 / 4），不泄露 age=3
  await openHash('/production?mode=train-compare&v=1&unit=38&age=3&n=10', {
    ready: '[data-testid="train-compare-row"]',
    viewport: { width: 1280, height: 800 },
  });
  await expectNoHorizontalOverflow(page);
  await expect(modeNav().getByRole('link', { name: '持续生产', exact: true })).toHaveAttribute('href', '#/production');
  await expect(modeNav().getByRole('link', { name: '训练总价', exact: true })).toHaveAttribute('href', '#/production?mode=train-total');
  await expect(modeNav().getByRole('link', { name: '阵容新增费用', exact: true })).toHaveAttribute('href', '#/production?mode=army-cost');

  await modeNav().getByRole('link', { name: '训练总价', exact: true }).click();
  await expect(page.getByTestId('train-total-empty')).toBeVisible();
  await expect(page.locator('#train-total-age')).toHaveAttribute('data-value', '4');

  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await modeNav().getByRole('link', { name: '阵容新增费用', exact: true }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();
  await expect(page.locator('#army-age')).toHaveAttribute('data-value', '4');
  await expect(page.getByTestId('production-transfer')).toHaveCount(0);

  // 非法对照链接报错页同样不泄露 age=2/3
  await openHash('/production?mode=train-compare&v=1&unit=4&age=2&n=20', { ready: '[role="alert"]' });
  await expect(modeNav().getByRole('link', { name: '训练总价', exact: true })).toHaveAttribute('href', '#/production?mode=train-total');
  await expect(modeNav().getByRole('link', { name: '阵容新增费用', exact: true })).toHaveAttribute('href', '#/production?mode=army-cost');

  // 2. P2 + P8：持续生产（不列颠 · 封建 · 步弓手 2 座靶场 · walk=5 · farm=2 · techs=202）经对照页切回完整保留；进入对照页保持固定入口零报错
  await openHash('/production?civ=Britons&age=2&walk=5&farm=2&techs=202&rows=4:87:2', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 800 },
  });
  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-row').first()).toBeVisible();
  await expectUnitOptionValue(page.locator('#train-compare-unit'), '38');
  await expect(page.getByTestId('production-transfer')).toHaveCount(0);

  await modeNav().getByRole('link', { name: '持续生产', exact: true }).click();
  await expect(page.getByTestId('production-total')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('age')).toBe('2');
  expect(hashParams(page).get('walk')).toBe('5');
  expect(hashParams(page).get('farm')).toBe('2');
  expect(hashParams(page).get('techs')).toBe('202');
  expect(hashParams(page).get('rows')).toBe('4:87:2');
  await expect(page.getByTestId('production-transfer')).toHaveCount(0);

  // 3. 面包屑「生产与费用」在对照页正常态、报错态与阵容新增费用页均与顶栏「持续生产」一致恢复
  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await crumbs().getByRole('link', { name: '生产与费用', exact: true }).click();
  await expect(page.getByTestId('production-page')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('rows')).toBe('4:87:2');
  expect(hashParams(page).get('techs')).toBe('202');

  await openHash('/production?mode=train-compare&v=1&unit=4&age=2&n=20', { ready: '[role="alert"]' });
  await crumbs().getByRole('link', { name: '生产与费用', exact: true }).click();
  await expect(page.getByTestId('production-page')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('techs')).toBe('202');

  // 4. P4 多跳闭环：持续生产(202) -> 训练总价(×15) -> 跨文明训练对照 -> 训练总价 -> 持续生产（全程保真含 202 双刃斧）
  await modeNav().getByRole('link', { name: '训练总价', exact: true }).click();
  await expect(page.getByTestId('train-total-row')).toHaveCount(1);
  await page.getByLabel('兵种 1 训练数量').fill('15');
  await expect.poll(() => hashParams(page).get('units')).toBe('4:15');

  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await modeNav().getByRole('link', { name: '训练总价', exact: true }).click();
  await expect(page.getByTestId('train-total-row')).toHaveCount(1);
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('age')).toBe('2');
  expect(hashParams(page).get('units')).toBe('4:15');

  await modeNav().getByRole('link', { name: '持续生产', exact: true }).click();
  await expect(page.getByTestId('production-total')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('age')).toBe('2');
  expect(hashParams(page).get('walk')).toBe('5');
  expect(hashParams(page).get('farm')).toBe('2');
  expect(hashParams(page).get('techs')).toBe('202');
  expect(hashParams(page).get('rows')).toBe('4:87:2');

  // 5. P3（0 行非默认上下文 + #1637 删空不复活）
  await modeNav().getByRole('link', { name: '训练总价', exact: true }).click();
  await expect(page.getByTestId('train-total-row')).toHaveCount(1);
  await page.getByRole('button', { name: '删除兵种 1' }).click();
  await expect(page.getByTestId('train-total-empty')).toBeVisible();

  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await modeNav().getByRole('link', { name: '训练总价', exact: true }).click();
  await expect(page.getByTestId('train-total-empty')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('age')).toBe('2');
  await expect(page.getByTestId('train-total-row')).toHaveCount(0);

  // 6. P5 + P6：阵容新增费用 0 行空账本经对照页保留且无伪横幅；已填账本保留原横幅；阵容页面包屑恢复持续生产
  await openHash('/production?mode=army-cost&civ=Britons&age=2', { ready: '[data-testid="army-cost-page"]' });
  await crumbs().getByRole('link', { name: '生产与费用', exact: true }).click();
  await expect(page.getByTestId('production-page')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('rows')).toBe('4:87:2');

  await openHash('/production?mode=army-cost&civ=Britons&age=2', { ready: '[data-testid="army-cost-page"]' });
  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await modeNav().getByRole('link', { name: '阵容新增费用', exact: true }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('age')).toBe('2');
  await expect(page.getByTestId('production-transfer')).toHaveCount(0);

  await openHash(armyCostHash({ civ: 'Britons', age: '2', rows: [{ unit: 4, qty: '10' }] }), { ready: '[data-testid="army-cost-page"]' });
  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await modeNav().getByRole('link', { name: '阵容新增费用', exact: true }).click();
  await expect(page.getByTestId('production-transfer')).toContainText('已恢复不列颠封建时代账本');

  // 7. P7 + P8（游侠帝王进对照页不报错；对照页自定义反向往返保留）
  await openHash('/production?mode=train-compare&v=1&unit=283&age=3&n=25&civs=Armenians,Aztecs', {
    ready: '[data-testid="train-compare-page"]',
  });
  await modeNav().getByRole('link', { name: '持续生产', exact: true }).click();
  await expect(page.getByTestId('production-page')).toBeVisible();
  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expectUnitOptionValue(page.locator('#train-compare-unit'), '283');
  expect(hashParams(page).get('n')).toBe('25');
  await expect(page.getByTestId('production-transfer')).toContainText('已恢复重装骑士的对照');
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expectUnitOptionValue(page.locator('#train-compare-unit'), '38');

  // 8. P8（游侠帝王进对照页不报错且打开固定骑士·城堡·10 个）+ 分享链接优先且随后往返保留 + 显式重置回默认态不复活旧草稿
  await openHash('/production?civ=Franks&age=4&walk=3&farm=1&techs=&rows=569:101:2', {
    ready: '[data-testid="production-total"]',
  });
  expect(hashParams(page).get('civ')).toBe('Franks');
  expect(hashParams(page).get('rows')).toBe('569:101:2');
  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-row').first()).toBeVisible();
  await expectUnitOptionValue(page.locator('#train-compare-unit'), '38');
  expect(hashParams(page).get('age')).toBe('3');
  expect(hashParams(page).get('n')).toBe('10');
  await modeNav().getByRole('link', { name: '持续生产', exact: true }).click();
  expect(hashParams(page).get('civ')).toBe('Franks');
  expect(hashParams(page).get('age')).toBe('4');
  expect(hashParams(page).get('rows')).toBe('569:101:2');

  // 触发错误态后点「重置方案」，再经对照页往返停留在默认态不复活旧方案
  await openHash('/production?civ=Britons&age=2&walk=5&farm=2&techs=99999&rows=4:87:2', { ready: '[role="alert"]' });
  await page.getByRole('button', { name: '重置方案', exact: true }).click();
  await expect(page.getByTestId('production-total')).toBeVisible();
  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await modeNav().getByRole('link', { name: '持续生产', exact: true }).click();
  await expect(page.getByTestId('production-page')).toBeVisible();
  expect(hashParams(page).get('civ')).toBeNull();

  // 9. 390×844 窄屏核心往返与零横向溢出
  await openHash('/production?civ=Britons&age=2&walk=5&farm=2&techs=202&rows=4:87:2', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 390, height: 844 },
  });
  await expectNoHorizontalOverflow(page);
  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await modeNav().getByRole('link', { name: '持续生产', exact: true }).click();
  await expect(page.getByTestId('production-total')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('age')).toBe('2');
  expect(hashParams(page).get('techs')).toBe('202');
  await expectNoHorizontalOverflow(page);

  // 训练总价选回默认法兰克帝王空态后往返不复活旧文明
  await openHash('/production?mode=train-total&civ=Britons&age=2', { ready: '[data-testid="train-total-empty"]' });
  await pickCiv(page, '#train-total-civ', 'Franks');
  await pickAge(page, '#train-total-age', '4');
  await modeNav().getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-page')).toBeVisible();
  await modeNav().getByRole('link', { name: '训练总价', exact: true }).click();
  await expect(page.getByTestId('train-total-empty')).toBeVisible();
  await expect(page.locator('#train-total-civ')).toHaveAttribute('data-value', 'Franks');
  await expect(page.locator('#train-total-age')).toHaveAttribute('data-value', '4');
});
