import { expect, expectNoHorizontalOverflow, pickAge, pickCiv, test } from './fixtures';

test('经济科技收益（#214）：回本估算、分享往返、0 村民边界、字段报错校验与坏链拦截', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/eco-payoff', { ready: '[data-testid="eco-balance"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('eco-balance')).toContainText('从现在起约');

  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('17');
  await page.getByRole('textbox', { name: '观察时长', exact: true }).fill('8.5');
  await page.getByRole('checkbox', { name: '已有独轮推车', exact: true }).check();
  const gain = await page.getByTestId('eco-gain-Wood').textContent();

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('/eco-payoff?');
  await page.goto(link);
  await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toHaveValue('17');
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText(gain!);

  // 边界值与非法输入校验
  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('0');
  await expect(page.getByTestId('eco-balance')).toContainText('无有限平衡时间');
  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('-1');
  await expect(page.getByRole('alert')).toContainText('村民数须为');
  await expect(page.getByTestId('eco-balance')).toHaveCount(0);

  await openHash('/eco-payoff?target=no&age=2&age=3', { ready: '.eco-errors' });
  await expect(page.getByRole('alert')).toContainText('链接参数');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
});

test('市场买卖预算（#215）：顺序失败提示、A/B 双方案萨拉森 5% 税率、分享往返、行会与坏链重置', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/market', { ready: '[data-testid="market-summary-0"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('market-summary-0')).toContainText('全部交易可执行');

  // 上移导致库存不足报错 -> 恢复 -> 复制到 B 切萨拉森（5% 锁定行会）-> 分享还原
  await page.getByRole('button', { name: '上移第 2 项', exact: true }).click();
  await expect(page.getByTestId('market-failure')).toContainText('第 1 项的第 1 笔无法成交');
  await page.getByRole('button', { name: '下移第 1 项', exact: true }).click();
  await expect(page.getByTestId('market-failure')).toHaveCount(0);

  await page.getByRole('button', { name: '复制当前方案到 B', exact: true }).click();
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  await pickCiv(page, '#market-civ-b', 'Saracens');
  await expect(page.getByRole('checkbox', { name: /已研究行会/ })).toBeDisabled();
  await expect(page.getByTestId('market-summary-1')).toContainText('5%');
  await page.getByRole('spinbutton', { name: '黄金库存', exact: true }).fill('200');
  await page.getByRole('button', { name: '复制两份方案链接' }).click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto(url);
  await page.getByRole('button', { name: '编辑方案 B', exact: true }).click();
  await expect(page.locator('#market-civ-b')).toHaveAttribute('data-value', 'Saracens');
  await expect(page.getByRole('spinbutton', { name: '黄金库存', exact: true })).toHaveValue('200');

  // 坏链拦截与重置
  await openHash('/market?v=2&state=bad', { ready: '[role="alert"]' });
  await expect(page.getByRole('alert')).toContainText('方案链接无效');
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page.getByTestId('market-result')).toBeVisible();
});

test('施工时间估算（#227）：非线性多人加速、停采估算、西西里首座/库曼二 TC 与鱼笼/箭塔前置校验', async ({ page, openHash }) => {
  await openHash('/construction', { ready: '[data-testid="construction-seconds"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('construction-seconds')).toHaveText('12.5 秒');
  await expect(page.getByTestId('construction-work')).toHaveText('50 村民秒');
  await page.getByLabel('施工人数', { exact: true }).fill('1');
  await expect(page.getByTestId('construction-seconds')).toHaveText('25 秒');

  // 非法输入暂停结果；选原采集任务显示停采估算并持久化
  await page.getByLabel('施工人数', { exact: true }).fill('0');
  await expect(page.getByTestId('construction-seconds')).toHaveCount(0);
  await page.getByLabel('施工人数', { exact: true }).fill('4');
  await page.getByLabel('原采集任务', { exact: true }).selectOption('wood');
  await expect(page.getByText('原任务停采估算', { exact: true })).toBeVisible();

  // 西西里 TC 75s / 黑暗首座 150s；库曼封建二 TC 270s；养鱼场 199 报错；大型箭塔需先勾前置
  const base = '/construction?cv=1&civ=Sicilians&age=3&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0&building=109';
  await openHash(base, { ready: '[data-testid="construction-seconds"]' });
  await expect(page.getByTestId('construction-seconds')).toHaveText('75 秒');
  await page.getByLabel('已完成过首座城镇中心', { exact: true }).uncheck();
  await pickAge(page, '#construction-age', '1');
  await expect(page.getByTestId('construction-seconds')).toHaveText('150 秒');

  await openHash('/construction?cv=1&civ=Cumans&age=2&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0&building=109', {
    ready: '[data-testid="construction-seconds"]',
  });
  await expect(page.getByTestId('construction-seconds')).toHaveText('270 秒');

  await openHash('/construction?cv=1&civ=Britons&age=4&techs=&builders=4&baseline=1&tc=1&task=&walk=3&farm=0&building=235', {
    ready: '[role="alert"]',
  });
  await page.getByLabel('大型箭塔', { exact: true }).check();
  await expect(page.getByLabel('警戒箭塔', { exact: true })).toBeChecked();
  await expect(page.getByTestId('construction-seconds')).toBeVisible();
});

test('圣物收益估算（#238）：1v1 阿兹特克 79.8 金/分、勃艮第产食、印度斯坦大干道、无神论减半与分享往返', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/relic-income', { ready: '[data-testid="relic-rate-Gold"]', viewport: { width: 390, height: 844 } });
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('30 金／游戏分钟');
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('2');
  await page.getByRole('textbox', { name: '目标黄金／游戏分钟', exact: true }).fill('100');

  await pickCiv(page, '#relic-civ', 'Aztecs');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('79.8 金／游戏分钟');
  await pickCiv(page, '#relic-civ', 'Burgundians');
  await expect(page.getByTestId('relic-rate-Food')).toHaveText('40 食物／游戏分钟');

  await pickCiv(page, '#relic-civ', 'Hindustanis');
  await page.getByRole('checkbox', { name: '本方已研究大干道（仅印度斯坦）', exact: true }).check();
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('66 金／游戏分钟');
  await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('one');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('33 金／游戏分钟');
  await expect(page.getByTestId('relic-gap')).toHaveText('67 金');
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  expect(shared).toContain('#/relic-income?');
  await page.goto(shared);
  await expect(page.getByTestId('relic-total-Gold')).toHaveText('330 金');
});
