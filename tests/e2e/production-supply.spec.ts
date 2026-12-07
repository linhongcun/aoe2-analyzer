import { expect, expectNoHorizontalOverflow, pickAge, test, type Page } from './fixtures';

async function pickProdCiv(page: Page, civ: string) {
  await page.locator('#production-civ').click();
  await page.getByRole('dialog', { name: '生产文明', exact: true }).locator(`[role="option"][data-civ="${civ}"]`).click();
}

async function pickProdUnit(page: Page, index: number, query: string, unitId: string) {
  await page.locator(`#production-unit-${index}`).click();
  const dialog = page.getByRole('dialog', { name: `需求 ${index + 1} 单位`, exact: true });
  await dialog.locator('.cp-q').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
}

test('持续生产核心流：增删需求、科技联动、分享往返、错误校验与坏链重置（#204/#1455）', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/production', { ready: '[data-testid="production-page"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { name: '村民配置摘要' })).toBeVisible();

  await page.getByRole('button', { name: '添加需求' }).click();
  await expect(page.getByTestId('production-row')).toHaveCount(2);
  await pickProdUnit(page, 1, '骑士', '38');
  await page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true }).fill('2');
  await page.getByRole('checkbox', { name: '双刃斧', exact: true }).check();
  await expect(page.getByTestId('production-resource-Gold')).not.toContainText('开销 0 / 分钟');
  const before = await page.getByTestId('production-total').textContent();

  // 分享链接往返还原
  await page.getByRole('button', { name: '复制方案链接' }).click();
  await expect(page.getByRole('status')).toContainText('链接已复制');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('/production?');
  await page.goto(link);
  await expect(page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true })).toHaveValue('2');
  await expect(page.getByTestId('production-total')).toHaveText(before!);

  // 负数报错、0 暂停、全删空态与坏链重置
  await page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true }).fill('-1');
  await expect(page.getByRole('alert')).toContainText('建筑数量须为');
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  await page.getByRole('textbox', { name: '需求 2 建筑数量', exact: true }).fill('0');
  await expect(page.getByTestId('production-row').nth(1)).toContainText('已暂停');
  await page.getByRole('button', { name: '删除需求 2', exact: true }).click();
  await page.getByRole('button', { name: '删除需求 1', exact: true }).click();
  await expect(page.getByTestId('production-empty')).toBeVisible();

  await openHash('/production?civ=not-real&age=NaN&rows=83:109:1', { ready: '[role="alert"]' });
  await expect(page.getByRole('button', { name: '复制方案链接' })).toBeDisabled();
  await page.getByRole('button', { name: '重置方案' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('持续生产时代解锁、免费经济科技与弗拉芒民兵全时代直训（#204/#1459/#1325）', async ({ page, openHash }) => {
  await openHash('/production', { ready: '[data-testid="production-page"]', viewport: { width: 1280, height: 900 } });
  // 波希米亚城堡时代火枪手需先勾化学；降封建触发不可用告警；维京自动锁定免费独轮推车
  await pickProdCiv(page, 'Bohemians');
  await page.getByRole('checkbox', { name: '化学', exact: true }).check();
  await pickProdUnit(page, 0, '火枪手', '5');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await pickAge(page, '#production-age', '2');
  await expect(page.getByRole('alert')).toContainText('不可用');
  await page.getByRole('button', { name: '重置方案' }).click();
  await pickProdCiv(page, 'Vikings');
  await expect(page.getByRole('checkbox', { name: '独轮推车', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '独轮推车', exact: true })).toBeDisabled();

  // 弗拉芒民兵（1699）封建 16s / 城堡 14s，旧 techs=755 仍告警
  await openHash('/production?civ=Burgundians&age=2&walk=3&farm=1&rows=1699%3A12%3A2', { ready: '[data-testid="production-row"]' });
  await expect(page.getByTestId('production-row').first()).toContainText('16 秒 / 个');
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&rows=1699%3A12%3A2', { ready: '[data-testid="production-row"]' });
  await expect(page.getByTestId('production-row').first()).toContainText('14 秒 / 个');
  await openHash('/production?civ=Burgundians&age=4&techs=755&rows=1699%3A12%3A2', { ready: '[role="alert"]' });
  await expect(page.getByRole('alert')).toContainText('不可用的科技');
});

test('持续生产多元供给（#1848）：圣物懒加载、无神论、渔船刺网联动、sup=1 分享与恢复基线', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const relicChunks: string[] = [];
  page.on('request', (req) => {
    if (/\/assets\/relicIncome-[^/]+\.js/.test(req.url())) relicChunks.push(req.url());
  });

  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  expect(relicChunks).toEqual([]);

  await page.locator('#production-supply-toggle').click();
  await expect.poll(() => relicChunks.length).toBe(1);
  await page.getByRole('textbox', { name: '圣物数量', exact: true }).fill('4');
  await expect(page.getByTestId('production-total')).toHaveText('合计 21 人');
  await expect(page.getByTestId('supply-saved')).toContainText('净省 9 人口');

  await page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true }).selectOption('one');
  await expect(page.getByTestId('production-total')).toHaveText('合计 26 人');
  await page.getByRole('combobox', { name: '敌方匈奴无神论', exact: true }).selectOption('none');

  await page.getByRole('textbox', { name: '捕鱼船数量', exact: true }).fill('8');
  await page.getByRole('checkbox', { name: /刺网/ }).check();
  await expect(page.getByRole('checkbox', { name: /钓线/ })).toBeChecked();
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');
  await expect(page.getByTestId('supply-population')).toContainText('22 人口');

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('sup=1');
  expect(copied).toContain('relics=4');
  expect(copied).toContain('ships=8');
  await page.goto(copied);
  await expect(page.getByTestId('production-total')).toHaveText('合计 14 人');

  await page.getByRole('button', { name: '恢复基础基线', exact: true }).click();
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
});

test('文明专属多元供给（#1849）：葡萄牙大商站越界拦截与切时代清理、勃艮第葡萄园不随全经济误选', async ({ page, openHash }) => {
  await openHash('/production?civ=Portuguese&age=4&walk=3&farm=1&techs=47&rows=83%3A109%3A1%2C5%3A87%3A2%2C1001%3A82%3A1', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 35 人');
  await page.locator('#production-supply-toggle').click();
  const input = page.getByRole('textbox', { name: '大商站座数', exact: true });
  await input.fill('2');
  await expect(page.getByTestId('production-total')).toHaveText('合计 17 人');
  await expect(page.getByTestId('supply-population')).toContainText('57 人口');
  await expect(page.getByTestId('supply-saved')).toHaveClass(/is-warn/);

  // 越界校验 -> 恢复 -> 降城堡清理大商站
  await input.fill('15');
  await expect(page.locator('#production-supply-feitoria-error')).toBeVisible();
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await input.fill('2');
  await pickAge(page, '#production-age', '3');
  await expect(page.getByTestId('supply-civ-section')).toHaveCount(0);
  expect(page.url()).not.toContain('feit=');

  // 勃艮第：全选经济科技不得勾上勃艮第葡萄园
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1%2C38%3A101%3A2', {
    ready: '[data-testid="production-page"]',
    viewport: { width: 390, height: 844 },
  });
  await page.getByRole('button', { name: '经济科技全研究', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '勃艮第葡萄园', exact: true })).not.toBeChecked();
  await expectNoHorizontalOverflow(page);
});
