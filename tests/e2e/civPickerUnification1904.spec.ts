import { expect, test, type Page } from '@playwright/test';
import { pickCiv } from './helpers/civPicker';

async function assertNoCivSelects(page: Page, routeLabel: string) {
  const civSelectCount = await page.locator('select:has(option[value="Franks"])').count();
  expect(civSelectCount, `${routeLabel} 不应残留文明 <select>`).toBe(0);
}

test('AC1：地图工作台双方 CivPicker 1280 弹层中英拼音与键盘回焦、900 右对齐、390 抽屉滚达末项与 360 零溢出', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=arena');
  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb).toBeVisible({ timeout: 15000 });

  const selfBtn = page.locator('#map-wb-civ');
  const oppBtn = page.locator('#map-wb-opp');
  await expect(selfBtn).toHaveAttribute('aria-label', /^我方文明：/);
  await expect(oppBtn).toHaveAttribute('aria-label', /^对手文明：/);

  // 与右侧时代分段控件 52px 等高对齐
  const heights = await page.evaluate(() => ({
    selfH: Math.round(document.querySelector('#map-wb-civ')!.getBoundingClientRect().height),
    oppH: Math.round(document.querySelector('#map-wb-opp')!.getBoundingClientRect().height),
    segH: Math.round(document.querySelector('.map-wb-age-picker')!.getBoundingClientRect().height),
  }));
  expect(heights.selfH).toBeGreaterThanOrEqual(52);
  expect(heights.oppH).toBeGreaterThanOrEqual(52);
  expect(Math.abs(heights.selfH - heights.segH)).toBeLessThanOrEqual(1);

  // 中文 / 英文 / 拼音（gaomian）查找 + Enter 确认回焦原触发器
  await selfBtn.click();
  const panel = page.locator('.cp-panel');
  await expect(panel).toBeVisible();
  const search = panel.locator('.cp-q');
  await expect(search).toBeFocused();
  await search.fill('高棉');
  await expect(panel.locator('[role="option"][data-civ="Khmer"]')).toBeVisible();
  await search.fill('Khmer');
  await expect(panel.locator('[role="option"][data-civ="Khmer"]')).toBeVisible();
  await search.fill('gaomian');
  await expect(panel.locator('[role="option"][data-civ="Khmer"]')).toBeVisible();
  await search.press('Enter');
  await expect(panel).toHaveCount(0);
  await expect(selfBtn).toHaveAttribute('data-value', 'Khmer');
  await expect(selfBtn).toBeFocused();

  // Esc 取消保持原值并回焦原触发器
  const prevOpp = await oppBtn.getAttribute('data-value');
  await oppBtn.click();
  await expect(panel).toBeVisible();
  await panel.locator('.cp-q').fill('西班牙');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(oppBtn).toHaveAttribute('data-value', prevOpp!);
  await expect(oppBtn).toBeFocused();

  // 900px 窄桌面：对手文明弹层右对齐防右溢
  await page.setViewportSize({ width: 900, height: 900 });
  await oppBtn.click();
  await expect(panel).toBeVisible();
  const oppPanelBox = await panel.boundingBox();
  expect(oppPanelBox!.x).toBeGreaterThanOrEqual(0);
  expect(oppPanelBox!.x + oppPanelBox!.width).toBeLessThanOrEqual(900.5);
  await page.keyboard.press('Escape');

  // 390px 手机端：底部抽屉展开，可滚至第 56 项（瓦兰吉人）且零横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await selfBtn.click();
  await expect(panel).toBeVisible();
  const lastOpt = panel.locator('[role="option"][data-civ="Varangians"]');
  await lastOpt.scrollIntoViewIfNeeded();
  await expect(lastOpt).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');

  // 360px 深色极窄屏长文明名压测：隐藏副名、零横向溢出
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addInitScript(() => localStorage.setItem('aoe2-theme', 'dark'));
  await page.goto('./#/maps?map=arena&civ=Hindustanis&opp=Burgundians');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect(page.locator('#map-wb-civ small')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await assertNoCivSelects(page, '#/maps');
  expect(errors).toEqual([]);
});

test('AC2：竞技场固定时代/档位独立更新双方文明、复制链接跨页还原与切文明回退/同图重选清提示共同回归', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=arena');
  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb).toBeVisible({ timeout: 15000 });

  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '城堡' }).click();
  await wb.getByRole('group', { name: '随机生成档位' }).getByRole('button', { name: '偏近' }).click();

  // 先改我方高棉，对手保持法兰克
  await pickCiv(page, '#map-wb-civ', 'Khmer');
  await expect(page.locator('#map-wb-civ')).toHaveAttribute('data-value', 'Khmer');
  await expect(page.locator('#map-wb-opp')).toHaveAttribute('data-value', 'Franks');

  // 再改对手西班牙，我方保持高棉
  await pickCiv(page, '#map-wb-opp', 'Spanish');
  await expect(page.locator('#map-wb-civ')).toHaveAttribute('data-value', 'Khmer');
  await expect(page.locator('#map-wb-opp')).toHaveAttribute('data-value', 'Spanish');

  // 对手切回法兰克，复制链接并在新页面打开完整还原 civ/opp/age/seed
  await pickCiv(page, '#map-wb-opp', 'Franks');
  await page.evaluate(() => {
    const win = window as unknown as { __copied?: string };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          win.__copied = text;
        },
      },
    });
  });
  await page.getByRole('button', { name: /复制分析链接/ }).click();
  await expect(page.locator('.share-link-status')).toContainText('已复制分析链接');
  const copied = await page.evaluate(() => (window as unknown as { __copied?: string }).__copied ?? '');
  expect(copied).toContain('civ=Khmer');
  expect(copied).toContain('seed=min');

  const reopened = await context.newPage();
  await reopened.setViewportSize({ width: 1280, height: 900 });
  await reopened.goto(copied.replace(/^https?:\/\/[^/]+\//, './'));
  await expect(reopened.getByTestId('map-physical-workbench')).toBeVisible({ timeout: 15000 });
  await expect(reopened.locator('#map-wb-civ')).toHaveAttribute('data-value', 'Khmer');
  await expect(reopened.locator('#map-wb-opp')).toHaveAttribute('data-value', 'Franks');
  await expect(reopened.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '城堡' })).toHaveAttribute('aria-checked', 'true');
  await expect(reopened.getByRole('group', { name: '随机生成档位' }).getByRole('button', { name: '偏近' })).toHaveAttribute('aria-pressed', 'true');
  await reopened.close();

  // 与前序切文明回退提示及同图重选清提示共同回归
  await page.goto('./#/maps?map=arena&civ=Sicilians&overlay=1665');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await pickCiv(page, '#map-wb-civ', 'Franks');
  await expect(page.getByTestId('map-wb-status-notice')).toContainText('叠加建筑已从城楼切换为城堡');
  await page.locator('#map-list').getByRole('button', { name: '竞技场 Arena', exact: true }).click();
  await expect(page.getByTestId('map-wb-status-notice')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('AC3：攻城不限文明重选、开局双模板通用文明往返与右对齐、收益/圣物无效旧值恢复与加成瞬态跳转', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. #/siege 攻方/守方选具体文明后再重选置顶不限项，回退通用计算结果
  await page.goto('./#/siege?unit=36&n=4&bldg=82');
  const baseHits = await page.getByTestId('siege-hits').innerText();
  const baseGame = await page.getByTestId('siege-game-seconds').innerText();
  await pickCiv(page, '#siege-civ', 'Burgundians');
  await expect(page.getByTestId('siege-hits')).toHaveText('5');
  await pickCiv(page, '#siege-civ', '');
  await expect(page.locator('#siege-civ')).toContainText('不限文明（无文明加成）');
  await expect(page.getByTestId('siege-hits')).toHaveText(baseHits);
  await expect(page.getByTestId('siege-game-seconds')).toHaveText(baseGame);

  await pickCiv(page, '#siege-defender-civ', 'Persians');
  await expect(page.locator('#siege-defender-civ')).toHaveAttribute('data-value', 'Persians');
  await pickCiv(page, '#siege-defender-civ', '');
  await expect(page.locator('#siege-defender-civ')).toContainText('不限文明（通用）');
  await expect(page.getByTestId('siege-hits')).toHaveText(baseHits);
  await assertNoCivSelects(page, '#/siege');

  // 2. #/builds 收藏对照：双模板槽「通用文明」↔ 具体文明往返 + 右栏防右溢
  await page.goto('./#/builds?mode=custom');
  await page.getByRole('tab', { name: /收藏对照/ }).click();
  await page.locator('#cbo-cmp-slot-a').selectOption('template:scouts-18');
  await page.locator('#cbo-cmp-slot-b').selectOption('template:fast-castle-knights');
  const slotACiv = page.locator('#cbo-cmp-slot-a-civ');
  const slotBCiv = page.locator('#cbo-cmp-slot-b-civ');
  await expect(slotACiv).toHaveAttribute('aria-label', /^A 基准方案模板文明：/);
  await expect(slotBCiv).toHaveAttribute('aria-label', /^B 对照方案模板文明：/);

  await slotBCiv.click();
  const bPanel = page.locator('.cp-panel');
  await expect(bPanel).toBeVisible();
  const bBox = await bPanel.boundingBox();
  expect(bBox!.x + bBox!.width).toBeLessThanOrEqual(1280.5);
  await page.keyboard.press('Escape');

  await pickCiv(page, '#cbo-cmp-slot-b-civ', '');
  await expect(slotBCiv).toContainText('通用文明');
  await expect(page.locator('.cbo-cmp-cond')).toContainText('B：通用文明');
  await pickCiv(page, '#cbo-cmp-slot-b-civ', 'Franks');
  await expect(page.locator('.cbo-cmp-cond')).toContainText('B：法兰克');
  await pickCiv(page, '#cbo-cmp-slot-b-civ', '');
  await expect(page.locator('.cbo-cmp-cond')).toContainText('B：通用文明');
  await assertNoCivSelects(page, '#/builds 收藏对照');

  // 3. #/eco-payoff 无效旧值：保留原错与 aria-invalid，点击改选合法文明恢复计算
  await page.goto('./#/eco-payoff?civ=Nope&age=3&target=203&minutes=10&distance=3&wood=10&food=0&gold=0&stone=0');
  const ecoCiv = page.locator('#eco-civ');
  await expect(ecoCiv).toHaveAttribute('aria-invalid', 'true');
  await expect(ecoCiv).toContainText('无效文明：Nope');
  await expect(page.getByRole('alert')).toContainText('文明不存在，请重新选择。');
  await pickCiv(page, '#eco-civ', 'Franks');
  await expect(ecoCiv).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#eco-result [data-testid="eco-lead"]')).toBeVisible();
  await assertNoCivSelects(page, '#/eco-payoff');

  // 4. #/relic-income 无效旧值：保留原错与 aria-invalid，点击改选合法文明恢复计算
  await page.goto('./#/relic-income?v=1&civ=Nope&count=2&minutes=10&target=100&gtr=0&atheism=none');
  const relicCiv = page.locator('#relic-civ');
  await expect(relicCiv).toHaveAttribute('aria-invalid', 'true');
  await expect(relicCiv).toContainText('无效文明：Nope');
  await expect(page.getByRole('alert')).toContainText('文明不存在，请重新选择。');
  await expect(page.getByRole('alert')).toContainText('输入已保留，请直接修正；当前结果已暂停。');
  await pickCiv(page, '#relic-civ', 'Aztecs');
  await expect(relicCiv).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('79.8 金／游戏分钟');
  await assertNoCivSelects(page, '#/relic-income');

  // 5. #/bonuses 瞬态跳转：右对齐防右溢、跳转聚焦卡片、二次可跳同一/另一文明、Esc 回焦、空筛禁用
  await page.goto('./#/bonuses');
  const bonJump = page.locator('#bon-jump');
  await expect(bonJump).toContainText('跳到文明…');
  await bonJump.click();
  const bonPanel = page.locator('.cp-panel');
  await expect(bonPanel).toBeVisible();
  const bonBox = await bonPanel.boundingBox();
  expect(bonBox!.x + bonBox!.width).toBeLessThanOrEqual(1280.5);
  await page.keyboard.press('Escape');
  await expect(bonJump).toBeFocused();

  await pickCiv(page, '#bon-jump', 'Franks', { assertValue: false });
  await expect(page.locator('#bg-Franks .bg-head a')).toBeFocused();
  await expect(bonJump).toContainText('跳到文明…');
  // 再次跳转同一文明与另一文明
  await pickCiv(page, '#bon-jump', 'Franks', { assertValue: false });
  await expect(page.locator('#bg-Franks .bg-head a')).toBeFocused();
  await pickCiv(page, '#bon-jump', 'Aztecs', { assertValue: false });
  await expect(page.locator('#bg-Aztecs .bg-head a')).toBeFocused();

  // 空结果时按钮禁用
  await page.locator('#bq').fill('不存在的文明加成关键字zz');
  await expect(bonJump).toBeDisabled();
  await assertNoCivSelects(page, '#/bonuses');
  expect(errors).toEqual([]);
});

test('AC4：施工、市场、驻军回血、经济收益切换文明计算口径一致且全站零残留文明 <select>', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 多人施工：切西班牙后完工时间缩短
  await page.goto('./#/construction');
  const baseSec = parseFloat((await page.getByTestId('construction-seconds').innerText()).replace(/[^\d.]/g, ''));
  await pickCiv(page, '#construction-civ', 'Spanish');
  const spainSec = parseFloat((await page.getByTestId('construction-seconds').innerText()).replace(/[^\d.]/g, ''));
  expect(spainSec).toBeLessThan(baseSec);
  await assertNoCivSelects(page, '#/construction');

  // 2. 市场买卖预算：方案 A 切萨拉森，手续费 5%
  await page.goto('./#/market');
  await pickCiv(page, '#market-civ-a', 'Saracens');
  await expect(page.getByTestId('market-summary-0')).toContainText('5%');
  await assertNoCivSelects(page, '#/market');

  // 3. 驻军回血：切条顿后草药自动免费生效
  await page.goto('./#/garrison-healing');
  await pickCiv(page, '#healing-civ', 'Teutons');
  await expect(page.getByRole('checkbox', { name: /^草药/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^草药/ })).toBeDisabled();
  await assertNoCivSelects(page, '#/garrison-healing');

  // 4. 经济科技收益：切凯尔特，正文与结果无错且切文明成功
  await page.goto('./#/eco-payoff');
  await pickCiv(page, '#eco-civ', 'Celts');
  await expect(page.locator('#eco-result [data-testid="eco-lead"]')).toBeVisible();
  await assertNoCivSelects(page, '#/eco-payoff');

  expect(errors).toEqual([]);
});
