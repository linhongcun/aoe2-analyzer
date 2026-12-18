import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, hashParams, pickCiv, test } from './fixtures';

test('建筑目录：38 座卡片、类型/时代/首发筛选、拼音检索与会话保持（#881）', async ({ page, openHash }) => {
  await openHash('/buildings', { ready: '#bgrid .b-card', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#buildings h1')).toHaveText('建筑');
  await expect(page.locator('#bcnt')).toHaveText('共 38 座建筑');
  const help = page.locator('#buildings .cat-result-help');
  await expect(help).not.toHaveAttribute('open', '');
  await help.locator('> summary').click();
  await expect(help).toContainText('基于静态游戏数据。基础造价不含折扣。');
  await expect(page.getByRole('navigation', { name: '时代升级说明' }).getByRole('link', { name: '封建时代说明', exact: true })).toHaveAttribute(
    'href',
    '#/tech/101',
  );
  await expect(page.locator('#bgrid .b-card[data-building-id="12"] .b-cost')).toContainText('175');

  // 类别筛选与清空
  await page.getByRole('group', { name: '类别' }).getByRole('button', { name: '军事', exact: true }).click();
  await expect(page.locator('#bcnt')).toHaveText('9 / 38 座建筑');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#bcnt')).toHaveText('共 38 座建筑');

  // 拼音检索 -> 卡面速览不导航、名称进详情 -> 返回保留搜索词
  for (const query of ['兵营', 'bingying', 'by']) {
    await page.locator('#bq').fill(query);
    await expect(page.locator('#bgrid .b-card')).toHaveCount(1);
    await expect(page.locator('#bgrid .b-card')).toHaveAttribute('data-building-id', '12');
  }
  await page.locator('#bgrid .b-card .b-preview-btn').click();
  await expect(page).toHaveURL(/#\/buildings/);
  await expect(page.locator('#building-preview')).toBeVisible();
  await page.locator('#bgrid .b-card .b-name-link').click();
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
  await expect(page.locator('[data-t="tools-ready-group"]')).toContainText('立即可用');
  await expect(page.locator('[data-t="construction-needs-civ"]')).toHaveText('点击任一入口打开文明选择，选完回到此处解锁。');
  await expect(page.getByTestId('building-siege-entry')).toBeVisible();
  await expect(page.getByTestId('building-construction-guide')).toBeVisible();
  await expect(page.getByTestId('building-healing-guide')).toBeVisible();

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
  await expect(page.getByTestId('building-healing-entry')).toHaveAttribute('href', /^#\/garrison-healing\?hv=1&b=82&civ=Britons&age=3/);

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
  await expect(page.locator('[data-t="construction-entry-block"] [data-t="construction-note"]')).toHaveText('4 人对 1 人 · 未选科技');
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

test('建筑详情未选文明工具分组、就地选文明回焦与唯一文明一步解锁（#2058）', async ({ page, openHash }) => {
  // 1. 三工具（城堡 82 / 城镇中心 109 / 瞭望箭塔 79）：立即可用区 + 需文明双入口
  for (const id of [82, 109, 79] as const) {
    await openHash(`/building/${id}`, { ready: '#building h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="tools-ready-group"]')).toBeVisible();
    await expect(page.locator('[data-t="tools-ready-group"]')).toContainText('立即可用');
    await expect(page.locator('[data-t="tools-ready-group"]')).toContainText('无需选择文明');
    await expect(page.getByTestId('building-siege-entry')).toHaveAttribute('href', `#/siege?bldg=${id}`);
    const guide = page.locator('[data-t="tools-civ-guide-group"]');
    await expect(guide).toHaveAttribute('data-guide-mode', 'multi-civ');
    await expect(guide).toContainText('需先选择文明');
    await expect(guide.locator('[data-t="construction-needs-civ"]')).toHaveText('点击任一入口打开文明选择，选完回到此处解锁。');
    await expect(page.getByTestId('building-construction-guide')).toContainText('比较多人施工');
    await expect(page.getByTestId('building-construction-guide')).toContainText('去选文明');
    await expect(page.getByTestId('building-healing-guide')).toContainText('算驻军回血');
    await expect(page.getByTestId('building-healing-guide')).toContainText('去选文明');
  }

  // 2. 二工具（兵营 12 / 强化教堂 1806）：零立即可用区 + 双入口
  for (const id of [12, 1806] as const) {
    await openHash(`/building/${id}`, { ready: '#building h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="tools-ready-group"]')).toHaveCount(0);
    await expect(page.locator('[data-t="tools-civ-guide-group"]')).toHaveAttribute('data-guide-mode', 'multi-civ');
    await expect(page.locator('[data-t="construction-needs-civ"]')).toHaveText('点击任一入口打开文明选择，选完回到此处解锁。');
    await expect(page.getByTestId('building-construction-guide')).toBeVisible();
    await expect(page.getByTestId('building-healing-guide')).toBeVisible();
  }

  // 3. 单工具（磨坊 68 / 铁匠铺 103）：零立即可用区 + 单入口
  for (const id of [68, 103] as const) {
    await openHash(`/building/${id}`, { ready: '#building h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="tools-ready-group"]')).toHaveCount(0);
    await expect(page.locator('[data-t="tools-civ-guide-group"]')).toHaveAttribute('data-guide-mode', 'multi-civ');
    await expect(page.locator('[data-t="construction-needs-civ"]')).toHaveText('点击入口打开文明选择，选完回到此处解锁。');
    await expect(page.getByTestId('building-construction-guide')).toBeVisible();
    await expect(page.getByTestId('building-healing-guide')).toHaveCount(0);
  }

  // 4. 桌面滚屏吸顶态：点击引导打开 #building-civ 聚焦 .cp-q；Esc 取消回焦原按钮并还原 scrollY；选定不列颠停留概览并落焦已解锁链接
  await openHash('/building/82', { ready: '#building h1', viewport: { width: 1440, height: 900 } });
  await page.evaluate(() => window.scrollTo(0, 720));
  const beforeDesktopY = await page.evaluate(() => window.scrollY);
  await page.getByTestId('building-healing-guide').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await expect(page.locator('.cp-panel .cp-q')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(page.getByTestId('building-healing-guide')).toBeFocused();
  await expect.poll(() => page.evaluate(() => Math.abs(window.scrollY - 720))).toBeLessThan(80);
  expect(beforeDesktopY).toBeGreaterThan(400);

  await page.getByTestId('building-healing-guide').click();
  await page.locator('.cp-panel .cp-q').fill('不列颠');
  await page.locator('.cp-panel [role="option"][data-civ="Britons"]').click();
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.getByTestId('building-healing-entry')).toBeFocused();
  await expect(page.getByTestId('building-healing-entry')).toHaveAttribute('href', /^#\/garrison-healing\?hv=1&b=82&civ=Britons&age=3/);
  await expect(page.getByTestId('building-construction-entry')).toHaveAttribute('href', /#\/construction\?.*building=82.*civ=Britons/);
  await expect(page.getByTestId('building-siege-entry')).toHaveAttribute('href', '#/siege?bldg=82');
  await expect(page.locator('[data-t="civ-unlock-status"]')).toHaveCount(0);

  // 5. 手机 390×844：点击引导直接弹底部抽屉且不滚页顶，关闭按钮恢复原位与焦点，选法兰克（折后卡展开）停留概览并落焦施工链接
  await openHash('/building/82', { ready: '#building h1', viewport: { width: 390, height: 844 } });
  await page.getByTestId('building-construction-guide').scrollIntoViewIfNeeded();
  const mobileY = await page.evaluate(() => window.scrollY);
  await page.getByTestId('building-construction-guide').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await expect(page.locator('.cp-panel .cp-q')).toBeFocused();
  await page.locator('.cp-sheet-close').click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(page.getByTestId('building-construction-guide')).toBeFocused();
  await expect.poll(() => page.evaluate((y) => Math.abs(window.scrollY - y), mobileY)).toBeLessThan(80);

  await page.getByTestId('building-construction-guide').click();
  await page.locator('.cp-panel .cp-q').fill('法兰克');
  await page.locator('.cp-panel [role="option"][data-civ="Franks"]').click();
  await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
  await expect(page.locator('[data-t="building-discount-price"]')).toBeVisible();
  await expect(page.getByTestId('building-construction-entry')).toBeFocused();

  // 6. 唯一文明建筑（城楼 1665 双入口、大商站 1021 单入口）：冷载未选文明 -> 一步解锁不弹选择器 -> 状态条 -> 清空再手动重选不复活旧条
  await openHash('/building/1665', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#building-civ')).toHaveAttribute('data-value', '');
  await expect(page.locator('[data-t="tools-civ-guide-group"]')).toHaveAttribute('data-guide-mode', 'single-civ');
  await expect(page.locator('[data-t="tools-civ-guide-group"]')).toContainText('需先选定西西里');
  await expect(page.locator('[data-t="construction-needs-civ"]')).toHaveText('仅西西里可建造，点击任一入口一步选定并解锁。');
  await page.getByTestId('building-healing-guide').click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  expect(hashParams(page).get('civ')).toBe('Sicilians');
  await expect(page.getByTestId('building-healing-entry')).toBeFocused();
  const status1665 = page.locator('[data-t="civ-unlock-status"]');
  await expect(status1665).toHaveAttribute('role', 'status');
  await expect(status1665).toHaveText('已选定西西里，点「算驻军回血」进入。');

  // 清空再手动重选同一文明，不得复活旧解锁状态条
  await pickCiv(page, '#building-civ', '');
  await expect(page.locator('[data-t="civ-unlock-status"]')).toHaveCount(0);
  await pickCiv(page, '#building-civ', 'Sicilians');
  await expect(page.locator('[data-t="civ-unlock-status"]')).toHaveCount(0);

  await openHash('/building/1021', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#building-civ')).toHaveAttribute('data-value', '');
  await expect(page.locator('[data-t="construction-needs-civ"]')).toHaveText('仅葡萄牙可建造，点击入口一步选定并解锁。');
  await page.getByTestId('building-construction-guide').click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  expect(hashParams(page).get('civ')).toBe('Portuguese');
  await expect(page.getByTestId('building-construction-entry')).toBeFocused();
  await expect(page.locator('[data-t="civ-unlock-status"]')).toHaveText('已选定葡萄牙，点「比较多人施工」进入。');

  // 7. 不可建深链（营垒 1251?civ=Franks 唯一文明；炮塔 236?civ=Britons 多文明）
  await openHash('/building/1251?civ=Franks', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  expect(hashParams(page).get('civ')).toBe('Franks');
  const unavailSingle = page.locator('[data-t="tools-civ-guide-group"]');
  await expect(unavailSingle).toHaveClass(/is-unavailable/);
  await expect(unavailSingle).toHaveAttribute('data-guide-mode', 'single-civ');
  await expect(unavailSingle).toContainText('需切换为保加利亚');
  await expect(unavailSingle.locator('[data-t="construction-needs-civ"]')).toHaveText('法兰克无法建造，仅保加利亚拥有；点击任一入口一步切回并解锁。');
  await page.getByTestId('building-construction-guide').click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  expect(hashParams(page).get('civ')).toBe('Bulgarians');
  await expect(page.getByTestId('building-construction-entry')).toBeFocused();
  await expect(page.locator('[data-t="civ-unlock-status"]')).toHaveText('已切换为保加利亚，点「比较多人施工」进入。');

  await openHash('/building/236?civ=Britons', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  expect(hashParams(page).get('civ')).toBe('Britons');
  const unavailMulti = page.locator('[data-t="tools-civ-guide-group"]');
  await expect(unavailMulti).toHaveClass(/is-unavailable/);
  await expect(unavailMulti).toHaveAttribute('data-guide-mode', 'multi-civ');
  await expect(unavailMulti).toContainText('需切换可用文明');
  await expect(unavailMulti.locator('[data-t="construction-needs-civ"]')).toHaveText('不列颠无法建造，点击任一入口改选可用文明。');
  await page.getByTestId('building-construction-guide').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await page.locator('.cp-panel .cp-q').fill('土耳其');
  await page.locator('.cp-panel [role="option"][data-civ="Turks"]').click();
  expect(hashParams(page).get('civ')).toBe('Turks');
  await expect(page.getByTestId('building-construction-entry')).toBeFocused();

  // 8. 跨建筑路由切换不残留旧抽屉
  await openHash('/building/82', { ready: '#building h1', viewport: { width: 390, height: 844 } });
  await page.getByTestId('building-construction-guide').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await openHash('/building/68', { ready: '#building h1' });
  await expect(page.locator('.cp-panel')).toHaveCount(0);
});

test('建筑详情未选文明工具区 360/390/1440 × 浅深双主题零溢出、触控高度与 WCAG AA（#2058）', async ({ page, openHash }) => {
  for (const width of [360, 390, 1440] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/building/82', { ready: '#building h1', viewport: { width, height: 900 }, theme });
      await applyTheme(page, theme);
      await expectNoHorizontalOverflow(page, `building-82-${width}-${theme}`);
      for (const testId of ['building-siege-entry', 'building-construction-guide', 'building-healing-guide'] as const) {
        const box = await page.getByTestId(testId).boundingBox();
        expect(box?.height ?? 0, `${testId}-${width}-${theme}`).toBeGreaterThanOrEqual(44);
      }
      await expectAxeClean(page, {
        include: '.bd-cost-col',
        tags: ['wcag2a', 'wcag2aa', 'wcag21aa'],
        label: `building-82-tools-${width}-${theme}`,
      });
    }
  }
});
