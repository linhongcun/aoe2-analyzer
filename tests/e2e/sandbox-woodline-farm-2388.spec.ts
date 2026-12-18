/**
 * Issue 2388 沙盘二期端到端测试：
 * 覆盖日本局部刷新 vs 自动增营、亚美尼亚骡车零木前移（0 非 -0、中性行、仅前移展开）、
 * 穆伊斯卡聚落木区刷新与农田锚点、高棉无误报稳态/结果页、配置页走距说明与 8 段底部模型说明、
 * 桌面 1280 与手机 390/360 浅深双主题、Axe WCAG A/AA 0 违规、零横向溢出、零 .num.nw 折行，
 * 以及 #/production 与 #/eco-payoff 共享引擎零回归冒烟。
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const JAPANESE_25 = '/sandbox?v=1&civ=Japanese&age=3&bld=109:2&tech=13,14,202,203,213&prod=83:109:3&hz=25';
const ARMENIANS_MULE_25 = '/sandbox?v=1&civ=Armenians&map=arabia&age=3&bld=109:1,87:2&tech=14,202,203,213&prod=83:109:2,24:87:2&hz=25';
const MUISCA_25 = '/sandbox?v=1&civ=Muisca&age=3&bld=109:2&tech=13,14,202,203,213&prod=83:109:3&hz=25';
const KHMER_25 = '/sandbox?v=1&civ=Khmer&age=3&bld=101:2&tech=14,202,203,213&prod=83:109:1,38:101:2&hz=25';

async function seekClock(page: Page, clock: string) {
  const input = page.getByTestId('sbx-clock-input');
  await input.click();
  await input.fill(clock);
  await input.press('Enter');
  await expect(input).toHaveValue(clock);
}

test.describe('Issue 2388 · 林线退化、局部刷新／骡车前移、多圈农田与高棉无误报', () => {
  test('1) 日本 25 分钟：局部刷新与延展清单跳时、木材核账零残差与终点快照三行口径', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(JAPANESE_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });

    // 终点快照含自动增营与刷新伐木场
    await page.getByTestId('sbx-summary-toggle').click();
    await page.getByTestId('sbx-horizon-snap-toggle').click();
    const snapCard = page.getByTestId('cbo-horizon-snap');
    await expect(snapCard).toBeVisible();
    await expect(page.getByTestId('cbo-horizon-auto-camps')).toContainText(/自动增营\s+\d+/);
    const snapText = await snapCard.innerText();
    expect(snapText).toMatch(/刷新伐木场\s+[1-9]\d*/);
    await page.getByTestId('sbx-summary-toggle').click();

    // 步骤页延展清单存在刷新记录并可跳时聚焦
    await page.getByTestId('sbx-tab-steps').click();
    const extList = page.getByTestId('sbx-ext-camp-list');
    await expect(extList).toBeVisible();
    await expect(extList).toContainText('刷新贴林');
    const firstBtn = extList.getByTestId('sbx-ext-camp-time-btn').first();
    const jumpClock = (await firstBtn.innerText()).trim();
    await firstBtn.click();
    await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', jumpClock);

    // 动画页木材核账闭合且支出摘要零异常
    await page.getByTestId('sbx-tab-animation').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue(jumpClock);
    await page.getByTestId('sbx-res-tile-wood').click();
    await expect(page.getByTestId('sbx-res-detail-wood')).toBeVisible();
    const num = async (id: string) => Number((await page.getByTestId(id).innerText()).replace(/[^0-9-]/gu, ''));
    expect((await num('sbx-recon-opening')) + (await num('sbx-recon-in')) - Math.abs(await num('sbx-recon-paid'))).toBe(await num('sbx-recon-closing'));

    await expectNoHorizontalOverflow(page, '日本 1280 浅色无横向溢出');
    await expectNoWrappedNums(page, '[data-testid="sbx-resource-ledger"]', '日本 1280 浅色账本不折行');
    await expectAxeClean(page, { include: '[data-testid="sbx-resource-ledger"]', tags: AXE_TAGS, label: '日本 1280 浅色账本 Axe' });
  });

  test('2) 亚美尼亚 25 分钟：骡车零木前移（中性行、0 非 -0、复工态与终点统计）', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(ARMENIANS_MULE_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, theme: 'dark', waitFonts: true });

    // 终点快照展示骡车前移计数
    await page.getByTestId('sbx-summary-toggle').click();
    await page.getByTestId('sbx-horizon-snap-toggle').click();
    await expect(page.getByTestId('cbo-horizon-snap')).toContainText(/骡车前移\s+[1-9]\d*\s*次/);
    await page.getByTestId('sbx-summary-toggle').click();

    // 步骤页延展清单展示「伐木骡车贴林前移」「0 木 · 0 食」并可跳时
    await page.getByTestId('sbx-tab-steps').click();
    const extList = page.getByTestId('sbx-ext-camp-list');
    await expect(extList).toBeVisible();
    await expect(extList).toContainText('伐木骡车贴林前移');
    await expect(extList).toContainText('0 木 · 0 食');
    const muleRow = extList.locator('li', { hasText: '伐木骡车贴林前移' }).first();
    const muleBtn = muleRow.getByTestId('sbx-ext-camp-time-btn');
    const muleClock = (await muleBtn.innerText()).trim();
    await muleBtn.click();

    // 切回动画页打开木材明细：验证展开前移记录、零支出绝不显示 -0、且支出摘要不含前移
    await page.getByTestId('sbx-tab-animation').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue(muleClock);
    await expect(page.getByTestId('sbx-spend-summary')).not.toContainText('前移');
    await page.getByTestId('sbx-res-tile-wood').click();
    const woodDetail = page.getByTestId('sbx-res-detail-wood');
    await expect(woodDetail).toBeVisible();
    await expect(page.getByTestId('sbx-recon-paid')).not.toContainText('-0');
    await expect(woodDetail).toContainText('前移');

    await expectNoHorizontalOverflow(page, '亚美尼亚 1280 深色无横向溢出');
    await expectNoWrappedNums(page, '[data-testid="sbx-resource-ledger"]', '亚美尼亚 1280 深色账本不折行');
    await expectAxeClean(page, { include: '[data-testid="sbx-resource-ledger"]', tags: AXE_TAGS, label: '亚美尼亚 1280 深色账本 Axe' });
  });

  test('3) 穆伊斯卡 25 分钟 & 高棉 25 分钟：聚落口径与高棉零误报（无空警告列表）', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    // 穆伊斯卡：终点快照始终保留「自动增营 0」或正数，且不出现骡车前移缺记录
    await openHash(MUISCA_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
    await page.getByTestId('sbx-summary-toggle').click();
    await page.getByTestId('sbx-horizon-snap-toggle').click();
    const muiscaSnap = page.getByTestId('cbo-horizon-snap');
    await expect(muiscaSnap).toBeVisible();
    await expect(page.getByTestId('cbo-horizon-auto-camps')).toContainText(/自动增营\s+\d+/);
    await expect(muiscaSnap).not.toContainText('骡车前移');

    // 高棉：结果页与稳态卡彻底消除 realCost 农田免回仓误报，且不出现「补农田交存点 缺记录」或空警告列表
    await openHash(KHMER_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });
    await page.getByTestId('sbx-summary-toggle').click();
    await page.getByTestId('sbx-horizon-snap-toggle').click();
    await expect(page.getByTestId('cbo-horizon-snap')).not.toContainText('补农田交存点');
    const resultText = await page.locator('.cbo-result').innerText();
    expect(resultText).not.toContain('农田免回仓未计入');
    expect(resultText).not.toContain('未计入');
    const emptyLists = await page.locator('.cbo-result ol:empty, .cbo-result ul:empty').count();
    expect(emptyLists).toBe(0);
    await expectNoHorizontalOverflow(page, '高棉 1280 浅色无横向溢出');

    // 切回配置页核对高棉稳态卡说明与零误报
    await page.getByTestId('sbx-edit-config-btn').click();
    const steadyCard = page.getByTestId('cbo-goal-summary');
    await expect(steadyCard).toBeVisible();
    await expect(steadyCard).toContainText('高棉农田直接入库，外圈也不用回仓');
    await expect(steadyCard).not.toContainText('未计入');
    await expectAxeClean(page, { include: '[data-testid="cbo-goal-summary"]', tags: AXE_TAGS, label: '高棉稳态卡 Axe' });
  });

  test('4) 配置页走距与 8 段底部模型说明 + 手机 390/360 浅深双主题 + 共享页面冒烟', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox', { ready: '[data-testid="cbo-goal-summary"]', viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });

    // 高级设置走距说明新增末句
    const advBtn = page.getByRole('button', { name: /高级设置/ });
    if (await advBtn.count()) {
      await advBtn.first().click();
      await expect(page.locator('.tl-setnote')).toContainText('林线后退和外圈农田的额外走距不随滑块变化');
    }

    // 底部 8 段模型说明逐字校验
    const footer = page.getByTestId('sandbox-science-footer');
    await footer.locator('summary').click();
    for (const phrase of [
      '固定游戏数据',
      '地图距离',
      '分流估算',
      '林线估算',
      '每消耗 600 木，单程多走 1 格，最多增加 6 格',
      '农田估算',
      '首圈 8 块田，二圈 12 块田单程多走 3 格，其余归三圈，多走 6 格',
      '自动建造与前移',
      '文明差异',
      '高棉农田直接入库，外圈也不用回仓',
      '模拟边界',
    ]) {
      await expect(footer).toContainText(phrase);
    }
    await expectAxeClean(page, { include: '[data-testid="sandbox-science-footer"]', tags: AXE_TAGS, label: '底部 8 段模型说明 Axe' });

    // 手机 390 浅/深 & 360 浅：零横向溢出与零数字折行
    for (const cfg of [
      { url: JAPANESE_25, viewport: { width: 390, height: 844 }, theme: 'light' as const, label: '日本 390 浅' },
      { url: ARMENIANS_MULE_25, viewport: { width: 390, height: 844 }, theme: 'dark' as const, label: '亚美尼亚 390 深' },
      { url: KHMER_25, viewport: { width: 360, height: 844 }, theme: 'light' as const, label: '高棉 360 浅' },
    ]) {
      await openHash(cfg.url, { ready: '[data-testid="sbx-time-player"]', viewport: cfg.viewport, theme: cfg.theme, waitFonts: true });
      await seekClock(page, '25:00');
      await expectNoHorizontalOverflow(page, `${cfg.label} 无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="sbx-resource-ledger"]', `${cfg.label} 账本数字不折行`);
      await expectNoWrappedNums(page, '[data-testid="sbx-base-stage"]', `${cfg.label} 基地数字不折行`);
    }

    // 共享经济工具页（#/production 与 #/eco-payoff）零回归冒烟
    await openHash('/production', { ready: 'main', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expectNoHorizontalOverflow(page, '持续生产页无横向溢出');
    await openHash('/eco-payoff', { ready: 'main', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expectNoHorizontalOverflow(page, '经济科技回本页无横向溢出');
  });
});
