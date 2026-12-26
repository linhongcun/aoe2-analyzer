import { expect, expectAxeClean, expectNoHorizontalOverflow, openHash as openHashOn, test, watchPageErrors } from './fixtures';

const DESKTOP = { width: 1280, height: 900 } as const;

test('帝王稳态精简结论、自动/手动 70 区分、特殊人口、展开精确明细、唯一入口与返回原阵容焦点', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 1. 法兰克默认（1280）：唯一结论、无参考农人口、无默认徽标在 70 上、自动（默认）激活、单一生产入口
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', { ready: '[data-testid="fm-steady-conclusion"]', viewport: DESKTOP, theme: 'light', waitFonts: true });
  await expect(page.getByTestId('fm-steady-conclusion')).toHaveCount(1);
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('112');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('88 人口');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('4 座马厩、5 座靶场');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('2 分 57 秒');
  await expect(page.getByTestId('fm-steady-conclusion')).not.toContainText('参考农人口');
  await expect(page.getByTestId('fm-steady-reseed')).toContainText('与持续生产一致，不含农田补种。');
  await expect(page.getByTestId('fm-steady-reseed')).toContainText('补种另需约 6 名伐木工，预留后余军少 6 人口。');
  await expect(page.getByTestId('fm-pop-auto')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-pop-preset-70')).not.toContainText('默认');
  await expect(page.getByTestId('fm-cost-status')).toHaveAttribute('data-mode', 'auto');
  await expect(page.getByTestId('fm-cost-status')).toContainText('自动同步稳态');
  await expect(page.getByTestId('fm-population-summary')).toHaveCount(0);
  await expect(page.getByTestId('fm-action-production')).toHaveCount(1);
  expect(await page.getByTestId('fm-action-production').evaluate((el) => el.tagName)).toBe('A');
  await expect(page.getByText('打开持续生产')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-row-569')).not.toContainText('44 只');
  await expect(page.getByTestId('fm-steady-rate-569')).toHaveText('产速 14.9 / 分');
  await expect(page.getByTestId('fm-steady-rate-6')).toHaveText('产速 18.1 / 分');
  await expect(page.getByTestId('fm-steady-resources')).toContainText('1,347 / 分 · 45 农');
  await expectNoHorizontalOverflow(page, 'Franks 1280 auto');

  // 展开明细核对精确值与基准文案分离
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-details-steady')).toContainText('稳态补兵 · 88 人口');
  await expect(page.getByTestId('fm-details-steady-row-569')).toContainText('理论 4.15 座 · 实际 4 座');
  await expect(page.getByTestId('fm-details-steady-row-569')).toContainText('产速 14.896 / 分');
  await expect(page.getByTestId('fm-details-steady-row-569')).toContainText('2.954 分补齐');
  await expect(page.getByTestId('fm-details-steady-row-6')).toContainText('理论 4.26 座 · 实际 5 座');
  await expect(page.getByTestId('fm-details-steady-row-6')).toContainText('2.426 分补齐');
  await expect(page.getByTestId('fm-details-steady-resources')).toContainText('1,347.169 / 分');
  await expect(page.getByTestId('fm-details-steady-reseed')).toContainText('5.159 名伐木工');
  await expect(page.getByTestId('fm-unit-price-breakdown')).toContainText('单价与配比 · 自动 88 人口');
  await expect(page.getByTestId('formation-cost-notes')).toContainText('每路 1 座的每分钟消耗');
  await page.getByTestId('fm-details-toggle').click();

  // 2. 手动 70 vs 同值固定 88 vs 激战自动 70 vs 恢复自动焦点
  await page.getByTestId('fm-pop-preset-70').click();
  await expect(page.getByTestId('fm-cost-status')).toHaveAttribute('data-mode', 'manual');
  await expect(page.getByTestId('fm-cost-status')).toContainText('手动 70 人口 · 仅试算编队与费用');
  await expect(page.getByTestId('fm-cost-status')).toContainText('稳态仍为 88 人口');
  await expect(page.getByTestId('fm-steady-row-569')).toContainText('稳态 44 只');
  await expect(page.getByTestId('fm-restore-auto')).toBeVisible();
  await page.getByTestId('fm-restore-auto').click();
  await expect(page.getByTestId('fm-pop-auto')).toBeFocused();
  await expect(page.getByTestId('fm-cost-status')).toHaveAttribute('data-mode', 'auto');

  await page.getByTestId('fm-total-input').fill('88');
  await expect(page.getByTestId('fm-cost-status')).toHaveAttribute('data-mode', 'manual-same');
  await expect(page.getByTestId('fm-cost-status')).toContainText('手动固定 88 人口 · 编队与费用');
  await expect(page.getByTestId('fm-cost-status')).toContainText('与稳态相同，切节奏恢复自动。');
  await expect(page.getByTestId('fm-pop-auto')).toHaveAttribute('aria-pressed', 'false');
  for (const p of [30, 70, 100]) await expect(page.getByTestId(`fm-pop-preset-${p}`)).toHaveAttribute('aria-pressed', 'false');

  await page.getByTestId('fm-steady-pace-2').click();
  await expect(page.getByTestId('fm-cost-status')).toHaveAttribute('data-mode', 'auto');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('130');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('70 人口');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('1 分 56 秒');

  // 下方应用稳态余军回焦当前模式按钮
  await page.getByTestId('fm-pop-preset-30').click();
  await expect(page.getByTestId('fm-apply-steady-army')).toBeVisible();
  await page.getByTestId('fm-apply-steady-army').click();
  await expect(page.getByTestId('fm-steady-mode-pace')).toBeFocused();

  // 3. 跨时代文案：城堡手动 40 切帝王 -> 自动跟随稳态余军提示
  await openHash('/formations?civ=Franks&age=3&n=40', { ready: '[data-testid="fm-total-input"]', viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.getByTestId('fm-tri-age-4').click();
  await expect(page.getByTestId('fm-lift-notice')).toHaveText('已切换到帝王时代，编队与费用自动跟随稳态余军。');
  await expect(page.getByTestId('fm-pop-auto')).toHaveAttribute('aria-pressed', 'true');

  // 4. 390 首屏农军 100/100 实际落地 104/96 + 360 宽 3+4 手动 70 往返持续生产与「返回原阵容」焦点
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&sm=split&sv=100', { ready: '[data-testid="fm-steady-split-compare"]', viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(page.getByTestId('fm-steady-split-compare')).toContainText('已选目标');
  await expect(page.getByTestId('fm-steady-split-compare')).toContainText('实际人口');
  await expect(page.getByTestId('fm-steady-split-compare')).toContainText('建筑按整座安排，实际分配与目标有差异。');
  await expectNoHorizontalOverflow(page, 'Franks 390 split');

  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&sm=bldg&queue=569:101:3,6:87:4&n=70', { ready: '[data-testid="fm-cost-status"]', viewport: { width: 360, height: 800 }, theme: 'light' });
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('86');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('114 人口');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('5 分 6 秒');
  await expect(page.getByTestId('fm-cost-status')).toContainText('手动 70 人口');
  await expectNoHorizontalOverflow(page, 'Franks 360 3+4 manual 70');
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*rows=569%3A101%3A3%2C6%3A87%3A4|rows=569:101:3,6:87:4/);
  await page.getByTestId('production-return-original').click();
  await expect(page).toHaveURL(/#\/formations\?.*n=70/);
  await expect(page.getByTestId('fm-steady-conclusion')).toBeFocused();
  await expect(page.getByTestId('fm-cost-status')).toContainText('手动 70 人口');

  // 5. 特殊人口、补种边界、暂停零食物与满产无解
  await openHash('/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier', { ready: '[data-testid="fm-steady-pop-diff"]', viewport: { width: 360, height: 800 }, theme: 'light' });
  await expect(page.getByTestId('fm-steady-pop-diff')).toContainText('实编 156 只');
  await expect(page.getByTestId('fm-roster-qty-2581')).toContainText('52 人口');
  await expectNoHorizontalOverflow(page, 'Tupi 360');

  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-light-cav-ratha', { ready: '[data-testid="fm-steady-villagers"]', viewport: { width: 360, height: 800 }, theme: 'dark' });
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('120');
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('占 108 人口');
  await expect(page.getByTestId('fm-steady-reseed')).toContainText('余军少 4.5 人口');
  await expectNoHorizontalOverflow(page, 'Bengalis 360 dark');

  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-elephant-elephant-archer', { ready: '[data-testid="fm-steady-pop-diff"]', viewport: { width: 360, height: 800 }, theme: 'light' });
  await expect(page.getByTestId('fm-steady-pop-diff')).toContainText('实占 65 人口');
  await expect(page.getByTestId('fm-steady-pop-diff')).toContainText('未用 0.9 人口');
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-unit-price-breakdown')).toContainText('单价与配比 · 自动 65.9 人口');
  await page.getByTestId('fm-details-toggle').click();

  await openHash('/formations?civ=Bengalis&age=4&route=bengalis-halberdier-trash-zero-gold', { ready: '[data-testid="fm-steady-pop-diff"]', viewport: { width: 360, height: 800 }, theme: 'light' });
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-unit-price-breakdown')).toContainText('单价与配比 · 自动 121.7 人口');
  await page.getByTestId('fm-details-toggle').click();

  await openHash('/formations?civ=Georgians&age=4&route=georgians-monaspa-field&pick=441.474&ctech=924', { ready: '[data-testid="fm-steady-pop-diff"]', viewport: { width: 390, height: 844 }, theme: 'dark' });
  await expect(page.getByTestId('fm-steady-pop-diff')).toContainText('实占 80.8 人口');
  await expect(page.getByTestId('fm-steady-pop-diff')).toContainText('实编 101 只');
  await expect(page.getByTestId('fm-steady-pop-diff')).toContainText('未用 0.2 人口');

  for (const [civ, expected] of [
    ['Khitans', '牧场取代农田，暂不估算农田补种木耗。'],
    ['Mayans', '持久农田实收待核，暂不估算补种木耗。'],
    ['Poles', '未计入大庄园即时收获。'],
  ] as const) {
    await openHash(`/formations?civ=${civ}&age=4`, { ready: '[data-testid="fm-steady-reseed"]', viewport: { width: 360, height: 800 }, theme: 'light' });
    await expect(page.getByTestId('fm-steady-reseed')).toContainText(expected);
  }

  await openHash('/formations?civ=Britons&age=4&route=britons-imperial-arbalester-halberdier&sm=bldg&queue=492:87:4,359:12:0', { ready: '[data-testid="fm-steady-conclusion"]', viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('补齐在产兵种（不含暂停兵种）');
  await expect(page.getByTestId('fm-steady-reseed')).toHaveCount(0);

  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&sm=bldg&queue=569:101:100,6:87:100&n=70', { ready: '[data-testid="fm-cost-status"]', viewport: { width: 360, height: 800 }, theme: 'dark' });
  await expect(page.getByTestId('fm-cost-status')).toHaveAttribute('data-mode', 'manual-blocked');
  await expect(page.getByTestId('fm-cost-status')).toContainText('稳态余军不足，请减少建筑座数。');
  await expect(page.getByTestId('fm-restore-auto')).toHaveCount(0);
});

test('R1 回归：逐键输入 88/114 不失焦不丢键、建筑/节奏播报、冷开直链恢复焦点与缩编 Esc 回焦', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 1. P1-1: 1280 / 390 / 360 宽逐键输入 88（间隔 180ms）保持聚焦、URL n=88、手动固定 88、食物 3,740
  for (const vp of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const) {
    await openHash('/formations?civ=Franks', { ready: '[data-testid="fm-total-input"]', viewport: vp, theme: 'light' });
    const input = page.getByTestId('fm-total-input');
    await input.click();
    await page.keyboard.press('8');
    await page.waitForTimeout(180);
    await expect(input).toBeFocused();
    await page.keyboard.press('8');
    await expect(input).toHaveValue('88');
    await expect(input).toBeFocused();
    await expect.poll(() => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '').get('n')).toBe('88');
    await expect(page.getByTestId('fm-cost-status')).toHaveAttribute('data-mode', 'manual-same');
    await expect(page.getByTestId('fm-total-food')).toHaveText('3,740');
  }

  // 360 宽逐键输入 114（经过无效单键 '1' -> '11' -> '114'）不失焦不丢键
  await openHash('/formations?civ=Franks', { ready: '[data-testid="fm-total-input"]', viewport: { width: 360, height: 800 }, theme: 'light' });
  const input114 = page.getByTestId('fm-total-input');
  await input114.click();
  await page.keyboard.press('1');
  await page.waitForTimeout(180);
  await expect(input114).toBeFocused();
  await expect(page.getByTestId('fm-total-error')).toBeVisible();
  await page.keyboard.press('1');
  await page.waitForTimeout(180);
  await expect(input114).toBeFocused();
  await page.keyboard.press('4');
  await expect(input114).toHaveValue('114');
  await expect(input114).toBeFocused();
  await expect.poll(() => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '').get('n')).toBe('114');

  // 2. P2-1: 建筑 4+5 改 3+5（余军 106）与激战切回常规（余军 88）统一播报结果
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', { ready: '[data-testid="fm-steady-count-569"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-batch-announcement')).toHaveText('');
  const count569 = page.getByTestId('fm-steady-count-569');
  await count569.click();
  await count569.selectText();
  await page.keyboard.press('3');
  await expect(page.getByTestId('fm-batch-announcement')).toContainText('按建筑座数');
  await expect(page.getByTestId('fm-batch-announcement')).toContainText('106 人口');

  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&pace=2', { ready: '[data-testid="fm-steady-pace-3"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-batch-announcement')).toHaveText('');
  await page.getByTestId('fm-steady-pace-3').click();
  await expect(page.getByTestId('fm-batch-announcement')).toContainText('常规 · 3 分目标');
  await expect(page.getByTestId('fm-batch-announcement')).toContainText('88 人口');

  // 3. P2-2a: 冷开直链 3+4 手动 70，Enter 激活原位恢复 / 自动档 / 下方应用 / 重置默认假设后焦点均不落 BODY
  for (const [trigger, expectedFocused] of [
    ['fm-restore-auto', 'fm-pop-auto'],
    ['fm-pop-auto', 'fm-pop-auto'],
    ['fm-apply-steady-army', 'fm-steady-mode-bldg'],
    ['fm-reset-default-imperial', 'fm-steady-pace-3'],
  ] as const) {
    await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&sm=bldg&queue=569:101:3,6:87:4&n=70', { ready: `[data-testid="${trigger}"]`, viewport: DESKTOP, theme: 'light' });
    await page.getByTestId(trigger).focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(850);
    await expect(page.getByTestId(expectedFocused), `${trigger} -> ${expectedFocused}`).toBeFocused();
  }

  // 4. P2-2b: 图皮打开 120 缩编预览 -> Tab 到确认按钮 -> Esc 关闭回焦触发按钮
  await openHash('/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier&n=150', { ready: '[data-testid="fm-duel-scale-120"]', viewport: DESKTOP, theme: 'light' });
  const scale120 = page.getByTestId('fm-duel-scale-120');
  await scale120.click();
  await expect(page.getByTestId('fm-duel-scale-preview')).toBeVisible();
  await page.getByTestId('fm-duel-scale-confirm').focus();
  await expect(page.getByTestId('fm-duel-scale-confirm')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-duel-scale-preview')).toHaveCount(0);
  await expect(scale120).toBeFocused();
  // issue 2615 P2-1: 120 档与 200 档缩编跳 PK 后 POP 精准回焦常驻缩编档按钮
  for (const cap of [120, 200] as const) {
    await openHash('/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier&n=200', { ready: `#fm-duel-scale-${cap}`, viewport: DESKTOP, theme: 'light' });
    await page.locator(`#fm-duel-scale-${cap}`).click();
    await page.getByTestId('fm-duel-scale-confirm').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 10_000 });
    await page.goBack();
    await expect(page.locator(`#fm-duel-scale-${cap}`)).toBeFocused({ timeout: 10_000 });
  }
});

test('formations invalid civ picker uses primary pill CTA without placeholder circle', async ({ page, openHash }) => {
  for (const vp of [{ width: 1280, height: 900 }, { width: 360, height: 800 }] as const) {
    await openHash('/formations?civ=UnknownCiv', { ready: '[data-testid="formations-invalid-civ"]', viewport: vp, theme: 'light' });
    const trigger = page.locator('.formation-empty-picker .cp-trigger');
    await expect(trigger.locator('.cp-noico')).toHaveCount(0);
    expect((await trigger.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const style = await trigger.evaluate((el) => ({ radius: getComputedStyle(el).borderRadius, justify: getComputedStyle(el).justifyContent }));
    expect([style.radius, style.justify]).toEqual(['999px', 'center']);
    await trigger.evaluate((el) => el.focus());
    await page.keyboard.press('Enter');
    await expect(page.locator('.cp-panel .cp-q')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  await openHash('/formations', { ready: '[data-testid="fm-default-example-banner"]', viewport: DESKTOP, theme: 'dark' });
  const topBtn = page.locator('.fm-top-civ-pair .cp-trigger');
  const iconBox = await topBtn.locator('.ico').boundingBox();
  expect([Math.round(iconBox?.width ?? 0), Math.round(iconBox?.height ?? 0)]).toEqual([24, 24]);
});

test('issue 2584: 三档阶梯预警换阵、补种闭环与明细直跳、圣物懒加载与失败隔离', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const relicHits: string[] = [];
  page.on('request', (req) => { if (req.url().includes('/assets/relicIncome-')) relicHits.push(req.url()); });

  // 1. 勃艮第游侠火枪炮（已确认化学）：冷开 0 relicIncome 请求，可见三档与提醒黄预警
  await openHash('/formations?civ=Burgundians&age=4&route=burgundians-paladin-handcannon-bbc&unlock=47', {
    ready: '[data-testid="fm-steady-pressure-warning"]', viewport: DESKTOP, theme: 'light',
  });
  expect(relicHits).toHaveLength(0);
  await expect(page.getByTestId('fm-steady-pace-4-5')).toContainText('90 军');
  await expect(page.getByTestId('fm-steady-pace-3')).toContainText('64 军');
  await expect(page.getByTestId('fm-steady-pace-2')).toContainText('51 军');
  await expect(page.getByTestId('fm-steady-pressure-warning')).toContainText('激战补兵压力');
  await expect(page.getByTestId('fm-steady-switch-alt')).toBeVisible();
  await expectNoHorizontalOverflow(page, 'Burgundians 1280 light');
  await expectAxeClean(page, 'Burgundians 1280 light', { include: '[data-testid="fm-steady-workspace"]' });

  // 2. 移动端 360 深色 & 390 浅色
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page, 'Burgundians 390 light');
  await openHash('/formations?civ=Burgundians&age=4&route=burgundians-paladin-handcannon-bbc&unlock=47', {
    ready: '[data-testid="fm-steady-pressure-warning"]', viewport: { width: 360, height: 800 }, theme: 'dark',
  });
  await expectNoHorizontalOverflow(page, 'Burgundians 360 dark');
  await expectAxeClean(page, 'Burgundians 360 dark', { include: '[data-testid="fm-steady-workspace"]' });

  // 3. 一键换阵 -> 保留 PUSH 历史
  await page.getByTestId('fm-steady-switch-alt').click();
  await expect(page).toHaveURL(/route=burgundians-halberdier-skirmisher|route=burgundians-.*trash/);
  await page.goBack();
  await expect(page).toHaveURL(/route=burgundians-paladin-handcannon-bbc/);

  // 4. 补种闭环切换与明细直跳
  await page.getByTestId('fm-steady-reseed-toggle').click();
  await expect(page).toHaveURL(/reseed=1/);
  await expect(page.getByTestId('fm-steady-reseed-details-link')).toBeVisible();
  await page.getByTestId('fm-steady-reseed-details-link').click();
  await expect(page.locator('#fm-details-steady')).toBeVisible();

  // 5. 契丹禁用补种
  await openHash('/formations?civ=Khitans&age=4', { ready: '[data-testid="fm-steady-reseed-toggle"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-steady-reseed-toggle')).toBeDisabled();
});

test.describe('issue 2584: 圣物收益加载失败隔离', () => {
  test.use({ allowConsoleErrors: true });
  test('relics>0 暂停读数并保留重试与改用 0 件圣物恢复入口', async ({ page, openHash }) => {
    await page.route('**/assets/relicIncome-*.js', (r) => r.abort());
    await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&relics=2', {
      ready: '[data-testid="fm-steady-relic-error"]', viewport: DESKTOP, theme: 'light',
    });
    await expect(page.getByTestId('fm-steady-relic-error')).toBeVisible();
    await expect(page.getByTestId('fm-steady-pace-control')).toHaveCount(0);
    await page.getByRole('button', { name: '改用 0 件圣物' }).click();
    await expect(page.getByTestId('fm-steady-pace-control')).toBeVisible();
  });
});

test('issue 2584: 换文明迁移不缺队列且保留通用假设、非法供给草稿不锁死、回填后连续键入 10 不截断', async ({ page, openHash }) => {
  test.setTimeout(120_000);

  // 1. 勃艮第按建筑座数切换法兰克 -> 不报缺队列错误，URL 回退节奏模式
  await openHash('/formations?civ=Burgundians&age=4&route=burgundians-paladin-handcannon-bbc&unlock=47', {
    ready: '[data-testid="fm-steady-mode-bldg"]', viewport: DESKTOP, theme: 'light',
  });
  await page.getByTestId('fm-steady-mode-bldg').click();
  await expect(page).toHaveURL(/sm=bldg/);
  await page.locator('.fm-top-civ-pair .cp-trigger').click();
  await page.locator('.cp-panel .cp-opt[data-civ="Franks"]').click();
  await expect(page).toHaveURL(/civ=Franks/);
  await expect(page).not.toHaveURL(/sm=bldg/);
  await expect(page.getByTestId('fm-steady-workspace')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('缺少生产建筑队列');

  // 2. 手动 n=70 下换文明保留通用供给参数，剥离文明专属 vin
  await openHash('/formations?civ=Burgundians&age=4&route=burgundians-halberdier-handcannon-bbc&unlock=47&n=70&reseed=1&relics=5&ath=1&vin=1', {
    ready: '[data-testid="fm-steady-workspace"]', viewport: DESKTOP, theme: 'light',
  });
  await expect(page.getByTestId('fm-total-input')).toHaveValue('70');
  await page.locator('.fm-top-civ-pair .cp-trigger').click();
  await page.locator('.cp-panel .cp-opt[data-civ="Franks"]').click();
  await expect(page).toHaveURL(/civ=Franks/);
  await expect(page).toHaveURL(/[?&]n=70(?:&|$)/);
  await expect(page).toHaveURL(/[?&]reseed=1(?:&|$)/);
  await expect(page).toHaveURL(/[?&]relics=5(?:&|$)/);
  await expect(page).toHaveURL(/[?&]ath=1(?:&|$)/);
  await expect(page).not.toHaveURL(/[?&]vin=/);

  // 3. 葡萄牙大商站非法草稿（11 与空值）不锁死输入框，折叠重开与换文明均解除禁用
  await openHash('/formations?civ=Portuguese&age=4&route=portuguese-arbalest-halberdier-bbc&unlock=47', {
    ready: '[data-testid="fm-steady-supply-toggle"]', viewport: DESKTOP, theme: 'light',
  });
  await page.getByTestId('fm-steady-supply-toggle').click();
  const feitInput = page.getByTestId('fm-steady-feit-input');
  await expect(feitInput).toBeVisible();
  await feitInput.fill('11');
  await expect(feitInput).toBeEnabled();
  await expect(page.locator('#fm-steady-feit-input-err')).toBeVisible();
  await expect(page.getByTestId('fm-steady-pace-4-5')).toBeDisabled();
  await feitInput.fill('');
  await expect(feitInput).toBeEnabled();
  await expect(page.locator('#fm-steady-feit-input-err')).toBeVisible();
  await page.getByTestId('fm-steady-supply-toggle').click();
  await page.getByTestId('fm-steady-supply-toggle').click();
  await expect(feitInput).toBeEnabled();
  await expect(page.locator('#fm-steady-feit-input-err')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-pace-4-5')).toBeEnabled();

  await feitInput.fill('11');
  await expect(page.getByTestId('fm-steady-pace-4-5')).toBeDisabled();
  await page.locator('.fm-top-civ-pair .cp-trigger').click();
  await page.locator('.cp-panel .cp-opt[data-civ="Franks"]').click();
  await expect(page).toHaveURL(/civ=Franks/);
  await expect(page.getByTestId('fm-steady-pace-4-5')).toBeEnabled();

  // 4. 葡萄牙 2 座大商站从生产带回 5 圣物后逐键输入 10，不截断、不折叠、不丢焦
  await openHash('/formations?civ=Portuguese&age=4&route=portuguese-arbalest-halberdier-bbc&unlock=47&feit=2', {
    ready: '[data-testid="fm-action-production"]', viewport: DESKTOP, theme: 'light',
  });
  await page.getByTestId('fm-action-production').click();
  await expect(page).toHaveURL(/#\/production\?.*fm=/);
  const prodSupplyToggle = page.locator('#production-supply-toggle');
  if ((await prodSupplyToggle.getAttribute('aria-expanded')) !== 'true') await prodSupplyToggle.click();
  await page.locator('#production-supply-relics').fill('5');
  await page.locator('#production-supply-relics').press('Enter');
  await page.getByTestId('production-apply-backfill').click();
  await expect(page).toHaveURL(/#\/formations\?.*relics=5/);
  const backFeit = page.getByTestId('fm-steady-feit-input');
  await expect(backFeit).toBeVisible();
  await backFeit.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('10');
  await expect(backFeit).toBeFocused();
  await expect(backFeit).toHaveValue('10');
  await expect(page).toHaveURL(/[?&]feit=10(?:&|$)/);
});

test('issue 2584: 同文明换搭配/分支/候选回退节奏模式且非法供给草稿禁用精调转出', async ({ page, openHash }) => {
  test.setTimeout(120_000);

  // 1. 法兰克按建筑座数点「换搭配」切重装骑马弩+轻骑 -> 不报缺队列，回退节奏模式
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', {
    ready: '[data-testid="fm-steady-mode-bldg"]', viewport: DESKTOP, theme: 'light',
  });
  await page.getByTestId('fm-steady-mode-bldg').click();
  await expect(page).toHaveURL(/[?&]sm=bldg(?:&|$)/);
  await page.getByTestId('fm-alt-trigger').click();
  await page.getByTestId('fm-alt-option-franks-heavy-mounted-crossbow-light-cav').click();
  await expect(page).toHaveURL(/route=franks-heavy-mounted-crossbow-light-cav/);
  await expect(page).not.toHaveURL(/[?&]sm=bldg(?:&|$)/);
  await expect(page.getByTestId('fm-steady-workspace')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('缺少生产建筑队列');

  // 2. 印加同路线按建筑座数切分支 pick=881.185.331 -> 不报缺队列，回退节奏模式
  await openHash('/formations?civ=Incas&age=4&route=incas-kamayuk-ranged-trebuchet', {
    ready: '[data-testid="fm-steady-mode-bldg"]', viewport: DESKTOP, theme: 'light',
  });
  await page.getByTestId('fm-steady-mode-bldg').click();
  await expect(page).toHaveURL(/[?&]sm=bldg(?:&|$)/);
  await page.getByTestId('fm-alt-trigger').click();
  await page.getByTestId('fm-alt-option-incas-kamayuk-ranged-trebuchet-881.185.331').click();
  await expect(page).toHaveURL(/pick=881\.185\.331/);
  await expect(page).not.toHaveURL(/[?&]sm=bldg(?:&|$)/);
  await expect(page.getByTestId('fm-steady-workspace')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('缺少生产建筑队列');

  // 3. 印加按建筑座数进入候选路线 -> 不报缺队列，回退节奏模式
  await page.getByTestId('fm-steady-mode-bldg').click();
  await expect(page).toHaveURL(/[?&]sm=bldg(?:&|$)/);
  await page.getByTestId('fm-open-candidate-incas-champi-candidate').click();
  await expect(page).toHaveURL(/route=incas-champi-candidate/);
  await expect(page).not.toHaveURL(/[?&]sm=bldg(?:&|$)/);
  await expect(page.getByTestId('fm-steady-workspace')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('缺少生产建筑队列');

  // 4. 非法供给草稿同步禁用「去持续生产精调」与页脚转出，纠错后恢复可用（葡萄牙/魏/瞿折罗）
  const draftCases = [
    {
      label: 'Portuguese feit',
      url: '/formations?civ=Portuguese&age=4&route=portuguese-arbalest-halberdier-bbc&unlock=47&feit=2',
      inputTestId: 'fm-steady-feit-input',
      badValues: ['11', ''],
      goodValue: '3',
    },
    {
      label: 'Wei tuntian',
      url: '/formations?civ=Wei&age=4&route=wei-heavy-cavalry-elite-skirmisher&tuntian=1&tunt=40',
      inputTestId: 'fm-steady-tunt-input',
      badValues: ['201'],
      goodValue: '40',
    },
    {
      label: 'Gurjaras msheep',
      url: '/formations?civ=Gurjaras&age=4&route=gurjaras-hussar-elephant-archer&msheep=3',
      inputTestId: 'fm-steady-msheep-input',
      badValues: ['31'],
      goodValue: '3',
    },
  ] as const;

  for (const c of draftCases) {
    await openHash(c.url, { ready: '[data-testid="fm-steady-supply-toggle"]', viewport: { width: 390, height: 844 }, theme: 'light' });
    await page.getByTestId('fm-steady-supply-toggle').click();
    const input = page.getByTestId(c.inputTestId);
    const fineTune = page.getByTestId('fm-steady-supply-production');
    const footerProd = page.getByTestId('fm-action-production');
    await expect(fineTune, `${c.label} initial link`).toHaveAttribute('href', /#\/production\?/);
    for (const bad of c.badValues) {
      await input.fill(bad);
      await expect(input, `${c.label} editable`).toBeEnabled();
      await expect(fineTune, `${c.label} fine-tune disabled for ${bad}`).toBeDisabled();
      await expect(footerProd, `${c.label} footer disabled for ${bad}`).toBeDisabled();
    }
    await input.fill(c.goodValue);
    await expect(fineTune, `${c.label} restored link`).toHaveAttribute('href', /#\/production\?/);
    await expect(footerProd, `${c.label} footer restored`).toBeEnabled();
  }
});

test('issue 2584: 空白阵容页与文明详情入口首次逐键输入 20/31 不折面板不截断并核对生产参数', async ({ page, browser, openHash }) => {
  test.setTimeout(120_000);

  // 1. 默认态法兰克选择瞿折罗 -> 展开供给 -> 逐键输入 20 完整落盘且精调转出 20
  await openHash('/formations', { ready: '[data-testid="fm-top-controls"]', viewport: DESKTOP, theme: 'light' });
  await page.locator('.fm-top-civ-pair .cp-trigger').click();
  await page.locator('.cp-panel .cp-opt[data-civ="Gurjaras"]').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Gurjaras&age=4&route=gurjaras-hussar-elephant-archer/);
  await page.getByTestId('fm-steady-supply-toggle').click();
  const sheepInput = page.getByTestId('fm-steady-msheep-input');
  await sheepInput.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('20', { delay: 60 });
  await expect(sheepInput).toBeFocused();
  await expect(sheepInput).toHaveValue('20');
  await expect(page).toHaveURL(/age=4/);
  await expect(page).toHaveURL(/route=gurjaras-hussar-elephant-archer/);
  await expect(page).toHaveURL(/[?&]msheep=20(?:&|$)/);
  await page.getByTestId('fm-steady-supply-production').click();
  await expect(page).toHaveURL(/#\/production\?.*msheep=20/);
  const prodHash = await page.evaluate(() => window.location.hash);
  const fmRaw = new URLSearchParams(prodHash.split('?')[1] ?? '').get('fm');
  expect(JSON.parse(fmRaw ?? '{}').prevSupply?.msheep).toBe('20');
  const baseOrigin = new URL(page.url()).origin + '/';

  // 2. 390 浅色独立冷开空白入口逐键输入越界 31 -> 不收起、不失焦、报越界错、双入口禁用；再逐键改 20 恢复
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: baseOrigin });
  try {
    const p2 = await ctx2.newPage();
    const checkErrors = watchPageErrors(p2);
    await openHashOn(p2, '/formations', { ready: '[data-testid="fm-top-controls"]', theme: 'light' });
    await p2.locator('.fm-top-civ-pair .cp-trigger').click();
    await p2.locator('.cp-panel .cp-opt[data-civ="Gurjaras"]').click();
    await p2.getByTestId('fm-steady-supply-toggle').click();
    const sheep2 = p2.getByTestId('fm-steady-msheep-input');
    await sheep2.click();
    await p2.keyboard.press('ControlOrMeta+a');
    await p2.keyboard.type('31', { delay: 60 });
    await expect(sheep2).toBeFocused();
    await expect(sheep2).toHaveValue('31');
    await expect(p2.locator('#fm-steady-msheep-input-err')).toBeVisible();
    await expect(p2.getByTestId('fm-steady-supply-production')).toBeDisabled();
    await expect(p2.getByTestId('fm-action-production')).toBeDisabled();
    await p2.keyboard.press('ControlOrMeta+a');
    await p2.keyboard.type('20', { delay: 60 });
    await expect(sheep2).toBeFocused();
    await expect(sheep2).toHaveValue('20');
    await expect(p2.locator('#fm-steady-msheep-input-err')).toHaveCount(0);
    await expect(p2.getByTestId('fm-steady-supply-production')).toHaveAttribute('href', /#\/production\?/);
    await expect(p2.getByTestId('fm-action-production')).toBeEnabled();
    await expect(p2).toHaveURL(/[?&]msheep=20(?:&|$)/);
    checkErrors();
  } finally {
    await ctx2.close();
  }

  // 3. 独立冷开文明详情 #/civ/Gurjaras 点击「阵容推荐」进入 -> 逐键输入 20 完整落盘
  const ctx3 = await browser.newContext({ viewport: DESKTOP, baseURL: baseOrigin });
  try {
    const p3 = await ctx3.newPage();
    const checkErrors = watchPageErrors(p3);
    await openHashOn(p3, '/civ/Gurjaras', { ready: 'main a[href="#/formations?civ=Gurjaras"]', theme: 'light' });
    await p3.locator('main a[href="#/formations?civ=Gurjaras"]').first().click();
    await expect(p3).toHaveURL(/#\/formations\?civ=Gurjaras$/);
    await p3.getByTestId('fm-steady-supply-toggle').click();
    const sheep3 = p3.getByTestId('fm-steady-msheep-input');
    await sheep3.click();
    await p3.keyboard.press('ControlOrMeta+a');
    await p3.keyboard.type('20', { delay: 60 });
    await expect(sheep3).toBeFocused();
    await expect(sheep3).toHaveValue('20');
    await expect(p3).toHaveURL(/[?&]msheep=20(?:&|$)/);
    checkErrors();
  } finally {
    await ctx3.close();
  }
});
