import { expect, expectNoHorizontalOverflow, pickCiv, test } from './fixtures';

test('建筑目录：38 座卡片、类型/时代/首发筛选、拼音检索与会话保持（#881）', async ({ page, openHash }) => {
  await openHash('/buildings', { ready: '#bgrid .b-card', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#buildings h1')).toHaveText('建筑');
  await expect(page.locator('#bcnt')).toHaveText('38 / 38 座建筑');
  const help = page.locator('#buildings .cat-result-help');
  await expect(help).not.toHaveAttribute('open', '');
  await help.locator('> summary').click();
  await expect(page.getByRole('navigation', { name: '时代升级说明' }).getByRole('link', { name: '封建时代说明', exact: true })).toHaveAttribute(
    'href',
    '#/tech/101',
  );
  await expect(page.locator('#bgrid .b-card[data-building-id="12"] .b-cost')).toContainText('175');

  // 类型筛选与清空
  await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '军事', exact: true }).click();
  await expect(page.locator('#bcnt')).toHaveText('9 / 38 座建筑');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#bcnt')).toHaveText('38 / 38 座建筑');

  // 拼音检索 -> 进详情 -> 返回保留搜索词
  for (const query of ['兵营', 'bingying', 'by']) {
    await page.locator('#bq').fill(query);
    await expect(page.locator('#bgrid .b-card')).toHaveCount(1);
    await expect(page.locator('#bgrid .b-card')).toHaveAttribute('data-building-id', '12');
  }
  await page.locator('#bgrid .b-card').click();
  await expect(page).toHaveURL(/#\/building\/12$/);
  await page.locator('nav.crumbs a', { hasText: '建筑' }).click();
  await expect(page.locator('#bq')).toHaveValue('by');

  // 空结果提示与清空
  await page.locator('#bq').fill('');
  await page.locator('#bdlc').selectOption('none');
  await expect(page.locator('#bcnt')).toHaveText('0 / 38 座建筑');
  await expect(page.locator('.b-empty[role="status"]')).toContainText('没有符合条件的建筑');
});

test('建筑详情、文明目录筛选、骡车文案与施工/回血入口（#899/#1911/#921）', async ({ page, openHash }) => {
  // 默认概览、无效文明不回退、独特建筑标记
  await openHash('/building/82', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('4800');
  await expect(page.locator('[data-t="panel-time"]')).toContainText('200秒');
  await expect(page.locator('[data-t="construction-needs-civ"]')).toHaveText('先选择文明。');
  await expect(page.getByTestId('building-siege-entry')).toBeVisible();

  // 选文明后默认只列可用，按节独立切换全部/可用，换文明复位范围
  await openHash('/building/82?civ=Franks', { ready: '#building-prod [data-t="catalog-row"]' });
  const prod = page.locator('#building-prod');
  const tech = page.locator('#building-tech');
  await expect(prod).toHaveAttribute('data-scope', 'civ');
  await expect(prod.locator('[data-t="catalog-row"]')).toHaveCount(3);
  await expect(tech.locator('[data-t="catalog-row"]')).toHaveCount(6);
  await prod.locator('[data-t="catalog-scope-toggle"]').click();
  await expect(prod).toHaveAttribute('data-scope', 'all');
  await expect(prod.locator('[data-t="catalog-row"]')).toHaveCount(61);
  await expect(tech.locator('[data-t="catalog-row"]')).toHaveCount(6);
  await pickCiv(page, '#building-civ', 'Britons');
  await expect(prod).toHaveAttribute('data-scope', 'civ');
  await expect(prod).toContainText('长弓兵');
  await expect(page.getByTestId('building-healing-entry')).toHaveAttribute('href', '#/garrison-healing?from=building&b=82&civ=Britons');

  // 无效文明保留原 URL 且提示无此建筑
  await openHash('/building/1251?civ=Franks', { ready: '#building h1' });
  await expect(page.locator('#building h1')).toContainText('营垒');
  await expect(page.locator('[data-t="building-mark"]')).toHaveText('独特建筑');
  await expect(page.locator('[data-t="civ-scope"]')).toContainText('法兰克没有这座建筑');

  // 骡车（1808）整数生命、切换亚美尼亚停在概览不误开工具
  await openHash('/building/1808', { ready: '#building h1' });
  await expect(page.locator('#building h1')).toContainText('骡车');
  await expect(page.locator('[data-stat="hp"] [data-t="stat-value"]')).toHaveText('300');
  await pickCiv(page, '#building-civ', 'Armenians');
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.locator('#building-sim')).toHaveCount(0);
  await expect(page.locator('[data-t="construction-entry-block"] [data-t="construction-note"]')).toHaveText('施工预填目录时代，非解锁条件。');
});

test('各文明建筑排行（#1393）：大型箭塔长城生命、城堡斯拉夫石料、TC 工期与搜索', async ({ page, openHash }) => {
  await openHash('/building/235', { ready: '#building-civ-rank tbody tr[data-civ]', viewport: { width: 1280, height: 900 } });
  const section = page.locator('#building-civ-rank');
  await expect(section.locator('.ucr-age-static')).toHaveText('帝王时代满科技');
  await expect(section.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Chinese');
  await expect(section.locator('tr[data-civ="Chinese"]')).toContainText('3539.25');
  await expect(section.locator('tr[data-civ="Chinese"]')).toContainText('长城（已计入）');

  // 折叠展开与搜索空态
  await expect(section.locator('tbody tr[data-civ]')).toHaveCount(12);
  await section.getByRole('button', { name: /显示其余 25 个文明/ }).click();
  await expect(section.locator('tbody tr[data-civ]')).toHaveCount(37);
  await section.locator('#bcr-search').fill('日本');
  await expect(section.locator('tbody tr[data-civ]')).toHaveCount(1);
  await expect(section.locator('tr[data-civ="Japanese"]')).toContainText('射箭孔');
  await section.locator('#bcr-search').fill('法兰克');
  await expect(section.locator('[data-t="bcr-empty"]')).toContainText('法兰克不能建造大型箭塔。');

  // 城堡（82）按石料排序：斯拉夫 390 第一 + 罗斯堡垒；TC（109）工期最短西西里
  await openHash('/building/82', { ready: '#building-civ-rank .ucr-champs' });
  await section
    .locator('.ucr-champs')
    .getByRole('button', { name: /石料最省/ })
    .click();
  await expect(section.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Slavs');
  await expect(section.locator('tr[data-civ="Slavs"]')).toContainText('390');

  await openHash('/building/109', { ready: '#building-civ-rank .ucr-champs' });
  await section
    .locator('.ucr-champs')
    .getByRole('button', { name: /工期最短/ })
    .click();
  await expect(section.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Sicilians');
});

test('建筑驻军火力预览（#218）：TC/箭塔/防御塔边界、条顿/日本/土耳其特例、模拟器带入与坏链锁定', async ({ page, openHash }) => {
  // TC 空驻 0 箭 -> 1 村民 -> 15 人封顶 10 箭
  await openHash('/building/109?tab=garrison&civ=Franks&age=4', { ready: '[data-testid="garrison-preview"]', viewport: { width: 1280, height: 900 } });
  const total = page.getByTestId('garrison-total');
  await expect(total).toHaveText('0');
  await page.getByRole('spinbutton', { name: '驻军人数' }).fill('1');
  await expect(total).toHaveText('1');
  await page.getByRole('spinbutton', { name: '驻军人数' }).fill('15');
  await expect(total).toHaveText('10');

  // 箭塔可独立开火 + 阈值表；防御塔 5 人容量内 4 箭上限
  await openHash('/building/79?tab=garrison&civ=Franks&age=4', { ready: '[data-testid="garrison-preview"]' });
  await expect(total).toHaveText('1');
  await page.getByRole('spinbutton', { name: '驻军人数' }).fill('4');
  await expect(total).toHaveText('5');
  await page.getByText('查看人数阈值表').click();
  await expect(page.getByTestId('garrison-preview').getByRole('table')).toContainText('5 人');

  await openHash('/building/234?tab=garrison&civ=Franks&age=4&garrison=5', { ready: '[data-testid="garrison-preview"]' });
  await expect(total).toHaveText('4');

  // 科技前置联动、条顿 25 人 15 箭、日本射箭孔基础 3 箭、土耳其免费化学锁定
  await openHash('/building/109?tab=garrison&civ=Britons&age=4&garrison=5', { ready: '[data-testid="garrison-preview"]' });
  await page.getByRole('checkbox', { name: '护腕', exact: true }).check();
  await expect(page.getByRole('checkbox', { name: '箭羽', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '锥子箭', exact: true })).toBeChecked();

  await openHash('/building/109?tab=garrison&civ=Teutons&age=4&garrison=25', { ready: '[data-testid="garrison-preview"]' });
  await expect(total).toHaveText('15');
  await openHash('/building/79?tab=garrison&civ=Japanese&age=3&gtechs=484&garrison=0', { ready: '[data-testid="garrison-preview"]' });
  await expect(page.getByTestId('garrison-base')).toHaveText('3');
  await openHash('/building/109?tab=garrison&civ=Turks&age=4', { ready: '[data-testid="garrison-preview"]' });
  const chem = page.getByRole('checkbox', { name: '化学（免费）' });
  await expect(chem).toBeChecked();
  await expect(chem).toBeDisabled();

  // 从模拟器带入斯万箭塔 + 非法 URL 参数锁定直至重置
  await openHash('/building/234?tab=sim&civ=Georgians&age=3&techs=923', { ready: '#building-sim' });
  await page.getByRole('link', { name: '查看驻军配置与弹丸预览' }).click();
  await expect(page.getByRole('checkbox', { name: '斯万箭塔', exact: true })).toBeChecked();

  await openHash('/building/109?tab=garrison&civ=Britons&gtechs=199,,200', { ready: '[data-testid="garrison-preview"]' });
  await expect(page.getByTestId('garrison-preview').getByRole('alert')).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: '驻军人数' })).toBeDisabled();
  await page.getByRole('button', { name: '重置驻军方案' }).click();
  await expect(page.getByTestId('garrison-result')).toBeVisible();
});

test('建筑专项数值事实：农田食物总量（#736）、市场交易与进贡费率（#745）、修复费用跨页互链（#744）', async ({ page, openHash }) => {
  // 农田（50）：通用 175/250/375/550、中国 192.5/275/412.5、西西里 175/343.75/625/1018.75
  await openHash('/building/50', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  const farm = page.getByRole('region', { name: '食物总量', exact: true });
  await expect(farm.locator('[data-t="farm-food-generic"] [data-step="4"] [data-field="total"]')).toHaveText('550');
  await farm.getByRole('radio', { name: '中国', exact: true }).click();
  await expect(farm.locator('[data-t="farm-food-Chinese"] [data-step="3"] [data-field="total"]')).toHaveText('412.5');
  await expect(farm.locator('[data-t="farm-food-Chinese"] [data-step="4"]')).toContainText('缺轮作');
  await farm.getByRole('radio', { name: '西西里', exact: true }).click();
  await expect(farm.locator('[data-t="farm-food-Sicilians"] [data-step="4"] [data-field="total"]')).toHaveText('1018.75');

  // 市场（84）：30%/15%/5% 交易费与 30%/20%/0% 进贡税 + 市场工具入口
  await openHash('/building/84', { ready: '#building h1' });
  const market = page.getByRole('region', { name: '交易费与进贡税', exact: true });
  await expect(market.locator('[data-t="market-fee-trade"] [data-step="saracens"] [data-field="rate"]')).toHaveText('5%');
  await expect(market.locator('[data-t="market-fee-tribute"] [data-step="banking"] [data-field="rate"]')).toHaveText('0%');
  await expect(market.getByTestId('market-fees-budget-entry')).toHaveAttribute('href', '#/market');

  // 修复费用（109）与村民页跨页锚点跳转
  await openHash('/building/109', { ready: '#building h1', viewport: { width: 390, height: 844 } });
  const repair = page.getByRole('region', { name: '修复费用', exact: true });
  await expect(repair.locator('[data-step="georgians"] [data-field="mul"]')).toHaveText('×0.75');
  await expectNoHorizontalOverflow(page);

  await openHash('/unit/83', { ready: '#unit h1' });
  await page.getByRole('link', { name: '查看修复费用', exact: true }).click();
  await expect(page).toHaveURL(/#\/building\/109#repair-cost$/);
});
