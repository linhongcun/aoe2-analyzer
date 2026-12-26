/**
 * 沙盘人数语义、直白等待文案、异常状态边界与 1280/390/360 双主题零裁切回归。
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, openRoute, test } from './helpers/journey';
import { activateSandboxAnimation, activateSandboxChart, ensureSandboxSummaryOpen, SANDBOX_AXE_TAGS, seekSandboxClock } from './helpers/sandbox';
import { expectSandboxStartSteppersUnclipped, expectStepBadges } from './helpers/toolForms';

const DEFAULT_PLAN = '/sandbox?v=1&step=36';
const STABLE_SCOUT = '/sandbox?v=1&prod=83%3A109%3A1%2C448%3A101%3A1&step=21';
const CHINESE_PLAN = '/sandbox?v=1&civ=Chinese&age=3';

test('desktop 1280 config sidebar & dark default result audit split (36 = 32 + 1 + 3)', async ({ page }) => {
  await openRoute(page, '/sandbox', '[data-testid="sbx-reading-tabs"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.getByTestId('sbx-edit-config-btn').click();
  await expect(page.getByTestId('cbo-goal-summary')).toBeVisible();
  const summary = page.getByTestId('cbo-goal-summary');
  await expect(summary).toContainText('开局与生产');
  await expect(summary).toContainText('重新生成方案');
  await expect(summary.getByTestId('cbo-pop-pair')).toContainText('开局村民');
  await expect(summary.getByTestId('cbo-pop-pair')).toContainText('3 人');
  await expect(summary.getByTestId('cbo-pop-pair')).toContainText('维持生产所需');
  await expect(summary.getByTestId('cbo-pop-pair')).toContainText('9 人');
  await expect(summary.getByTestId('cbo-maint-note')).toContainText('含住房与续田木耗');
  await expect(summary.getByTestId('sbx-production-split')).toContainText('120/分');
  await expect(summary.getByTestId('sbx-production-split')).toContainText('53.14/分');
  await expect(summary.getByTestId('sbx-production-split')).toContainText('0/分');
  await expect(summary.getByTestId('cbo-wood-split')).toContainText('训练 0/分');
  await expect(summary.getByTestId('cbo-wood-split')).toContainText('住房 12/分');
  await expect(summary.getByTestId('cbo-wood-split')).toContainText('续田 41.14/分');
  expect(await summary.innerText()).not.toContain(String.fromCharCode(0x2192));
  await expect(summary).not.toContainText('33 村民');
  await expect(summary).not.toContainText('36 人');
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '[data-testid="cbo-goal-summary"]');
  await expectAxeClean(page, { include: '[data-testid="cbo-goal-summary"]', tags: SANDBOX_AXE_TAGS });

  // 切换维护开关独立于自动造房开关，木耗降为 0/分，维持 6 人
  await page.getByTestId('cbo-adv-toggle').click();
  await page.getByRole('switch', { name: '计入扩人口房屋与农田续种木耗' }).click();
  await expect(summary.getByTestId('cbo-maint-note')).toContainText('不含住房与续田木耗');
  await expect(summary.getByTestId('cbo-pop-pair')).toContainText('6 人');
  await expect(summary.getByTestId('sbx-split-row-wood')).toContainText('0/分');

  // 1280 深色默认结果页核对四格 KPI、主卡点与末步 36 = 32 + 1 + 3
  await openRoute(page, DEFAULT_PLAN, '.cbo-result', { viewport: { width: 1280, height: 900 }, theme: 'dark' });
  await expect(page.getByTestId('sbx-ms-click_age')).toContainText('15:11.5');
  await expect(page.getByTestId('sbx-ms-click_age')).toContainText('33 村民');
  await expect(page.getByTestId('sbx-ms-reach_age')).toContainText('17:51.5');
  await expect(page.getByTestId('sbx-ms-reach_age')).toContainText('33 村民');
  await expect(page.getByTestId('sbx-ms-end_vils')).toContainText('36 人');
  const bnBtn = page.getByTestId('sbx-top-bottleneck-btn');
  await expect(bnBtn).toContainText('主卡点 · 等木材用时最多');
  await expect(bnBtn).toContainText('全程累计约 2:02');
  await expect(bnBtn).toContainText('首次 · 第 36 步');

  await ensureSandboxSummaryOpen(page);
  const audit = page.getByTestId('sbx-plan-audit');
  await expect(audit).toContainText('升级时的村民');
  await expect(audit).toContainText('全程多步累计约 2:02');
  await expect(audit).toContainText('城镇中心总闲置');
  await expect(audit).toContainText('维持生产所需 9 人');
  await expect(audit).toContainText('到达时 33 人');
  await expect(audit).toContainText('方案末村民 36 人');
  await expect(audit).toContainText('采集 32 人');
  await expect(audit.getByTestId('sbx-audit-end-nongather')).toContainText('施工 1 人');
  await expect(audit.getByTestId('sbx-audit-end-nongather')).toContainText('验证期新出未分配 3 人');
  await expect(audit.getByTestId('sbx-audit-end-nongather')).not.toContainText('其余闲置');
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '.cbo-result-head');
  await expectAxeClean(page, { include: '.cbo-result-head', tags: SANDBOX_AXE_TAGS });
});

test('mobile 390/360 summary sheet scrolling, focus loop, Esc & restore', async ({ browser }) => {
  for (const cfg of [
    { width: 390, height: 844, theme: 'light' as const },
    { width: 360, height: 800, theme: 'dark' as const },
  ]) {
    const context = await browser.newContext({ viewport: { width: cfg.width, height: cfg.height } });
    const page = await context.newPage();
    try {
      await openRoute(page, '/sandbox', '[data-testid="sbx-reading-tabs"]', { viewport: { width: cfg.width, height: cfg.height }, theme: cfg.theme });
      await page.getByTestId('sbx-edit-config-btn').click();
      await expect(page.getByTestId('cbo-mobile-summary-open')).toBeVisible();
      const trigger = page.getByTestId('cbo-mobile-summary-open');
      await expect(trigger).toContainText('维持生产所需 9 人');
      await trigger.click();

      const sheet = page.getByTestId('cbo-summary-sheet');
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole('button', { name: '关闭摘要' })).toBeFocused();
      const flowBtn = sheet.getByTestId('cbo-flow-focus-btn');
      await expect(flowBtn).toBeVisible();
      await expect(flowBtn).toContainText('下滑看收支');

      const layout = await sheet.evaluate((el) => {
        const scroller = el.querySelector('.cbo-steady-scroll')!.getBoundingClientRect();
        const foot = el.querySelector('.cbo-steady-foot')!.getBoundingClientRect();
        const alloc = el.querySelector('[data-testid="cbo-steady-allocation"]')!.getBoundingClientRect();
        return { footGap: foot.top - scroller.bottom, allocStartsAfterFold: alloc.top >= scroller.bottom - 1 };
      });
      expect(layout.footGap).toBeGreaterThanOrEqual(0);
      expect(layout.allocStartsAfterFold).toBe(true);

      await flowBtn.click();
      await expect(sheet.getByTestId('cbo-allocation-food')).toBeInViewport();
      await expect(flowBtn).toContainText('返回分工');

      // Shift+Tab from close button wraps to last focusable control inside dialog
      await sheet.getByRole('button', { name: '关闭摘要' }).focus();
      await page.keyboard.press('Shift+Tab');
      expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);

      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await expectNoHorizontalOverflow(page);
    } finally {
      await context.close();
    }
  }
});

test('mobile 390 default & 360 stable scout: zero clipping, waits, clock 7-char input & paid jump', async ({ page }) => {
  test.setTimeout(60_000);
  // 390 浅色默认方案第 36 步
  await openRoute(page, DEFAULT_PLAN, '.cbo-result', { viewport: { width: 390, height: 844 }, theme: 'light' });
  const bn390 = page.getByTestId('sbx-top-bottleneck-btn');
  await expect(bn390).toContainText('全程累计约 2:02');
  await expect(bn390).toContainText('首次 · 第 36 步');
  const bn390Clip = await bn390.evaluate((el) => {
    const outer = el.getBoundingClientRect();
    const stepWrap = el.querySelector('.sbx-bn-step-wrap')!.getBoundingClientRect();
    const dur = el.querySelector('.sbx-bn-duration')!.getBoundingClientRect();
    return { durVisible: dur.width > 0 && dur.height > 0, stepRightOk: stepWrap.right <= outer.right + 1 };
  });
  expect(bn390Clip).toEqual({ durVisible: true, stepRightOk: true });

  await bn390.click();
  await expect(page.locator('[data-step="35"] .tl-step')).toBeFocused();
  await expect(page.getByTestId('sbx-step-wait-banner')).toContainText('本步木材差 40');
  await expect(page.getByTestId('sbx-fin-pending')).toContainText('此刻尚差');
  await page.getByTestId('sbx-jump-paid-btn').click();
  await expect(page.getByTestId('sbx-fin-paid')).toContainText('已支付，完成时不再扣费');

  // 动画时钟输入 15:11.6 与越界 59:59.9
  await activateSandboxAnimation(page);
  await seekSandboxClock(page, '15:11.6');
  const clockOverflow = await page.getByTestId('sbx-clock-input').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(clockOverflow).toBeLessThanOrEqual(1);
  const waitHint = page.getByTestId('sbx-wait-hint');
  await expect(waitHint).toContainText('此刻等待：木材差 40');
  await expect(waitHint).toContainText('（第 36 步）');

  const input = page.getByTestId('sbx-clock-input');
  await input.click();
  await input.fill('59:59.9');
  await input.press('Enter');
  await expect(page.getByTestId('sbx-clock-err')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sbx-clock-err')).toHaveCount(0);

  // 动画与曲线四时刻逐字同口径（默认：15:11.3 开始前第 34 步 / 15:11.6 开始 / 15:21.6 差 20 木 / 15:29.9 实付清退）
  for (const pt of [
    { clock: '15:11.3', animMust: /第 34 步/, chartMust: /第 34 步/, chartMustNot: /第 36 步/ },
    { clock: '15:11.6', animMust: /木材差 40.*第 36 步/s, chartMust: /木材差 40.*约再等 18 秒.*第 36 步/s },
    { clock: '15:21.6', animMust: /木材差 20.*约再等 8 秒.*第 36 步/s, chartMust: /木材差 20.*约再等 8 秒.*第 36 步/s },
    { clock: '15:29.9', animMust: null, chartMust: /此刻无卡点/ },
  ]) {
    await activateSandboxAnimation(page);
    await seekSandboxClock(page, pt.clock);
    if (pt.animMust) await expect(page.getByTestId('sbx-wait-hint')).toContainText(pt.animMust);
    else await expect(page.getByTestId('sbx-wait-hint')).toHaveCount(0);
    await activateSandboxChart(page);
    await expect(page.locator('.tlc-context-current')).toContainText(pt.chartMust);
    if (pt.chartMustNot) await expect(page.locator('.tlc-context-current')).not.toContainText(pt.chartMustNot);
  }
  await expectNoHorizontalOverflow(page);

  // 360 深色马厩方案第 21 步（含 9:10.3 / 9:14.3 / 9:18.5 动画与曲线同口径）
  await openRoute(page, STABLE_SCOUT, '.cbo-result', { viewport: { width: 360, height: 800 }, theme: 'dark' });
  const bn360 = page.getByTestId('sbx-top-bottleneck-btn');
  await expect(bn360).toContainText('全程累计约 5:55');
  await expect(bn360).toContainText('首次 · 第 21 步');
  const bn360Clip = await bn360.evaluate((el) => {
    const outer = el.getBoundingClientRect();
    const stepWrap = el.querySelector('.sbx-bn-step-wrap')!.getBoundingClientRect();
    return stepWrap.right <= outer.right + 1 && el.getBoundingClientRect().width <= outer.width + 1;
  });
  expect(bn360Clip).toBe(true);
  await expect(page.getByTestId('sbx-ms-first_unit')).toContainText('18:54');
  await expect(page.getByTestId('sbx-ms-end')).toContainText('方案末村民 37 人');
  await ensureSandboxSummaryOpen(page);
  await expect(page.getByTestId('sbx-plan-audit')).toContainText('采集 33 人');
  await expect(page.getByTestId('sbx-plan-audit')).toContainText('验证期新出未分配 3 人');
  for (const pt of [
    { clock: '9:10.3', animMust: /木材差 40.*第 21 步/s, chartMust: /木材差 40.*第 21 步/s, chartMustNot: undefined },
    { clock: '9:14.3', animMust: /木材差 10.*约再等 4 秒.*第 21 步/s, chartMust: /木材差 10.*约再等 4 秒.*第 21 步/s, chartMustNot: undefined },
    { clock: '9:18.5', animMust: null, chartMust: undefined, chartMustNot: /木材差|第 21 步/ },
  ]) {
    await activateSandboxAnimation(page);
    await seekSandboxClock(page, pt.clock);
    if (pt.animMust) await expect(page.getByTestId('sbx-wait-hint')).toContainText(pt.animMust);
    else await expect(page.getByTestId('sbx-wait-hint')).toHaveCount(0);
    await activateSandboxChart(page);
    if (pt.chartMust) await expect(page.locator('.tlc-context-current')).toContainText(pt.chartMust);
    if (pt.chartMustNot) await expect(page.locator('.tlc-context-current')).not.toContainText(pt.chartMustNot);
  }
  await expectNoHorizontalOverflow(page);
});

test('stale edit, infeasible never green no-wait, no_legal_action focus & nomad trial', async ({ page }) => {
  test.setTimeout(90_000);
  // 修改配置未改返回 vs 改食物 300 过期只读
  await openRoute(page, DEFAULT_PLAN, '.cbo-result', { viewport: { width: 390, height: 844 }, theme: 'dark' });
  await page.getByTestId('sbx-edit-config-btn').click();
  await expect(page.getByTestId('sbx-edit-return-bar')).toContainText('未改动可直接返回原方案阅读位置');
  await page.getByTestId('cbo-mobile-summary-open').click();
  await expect(page.getByTestId('cbo-summary-sheet').getByTestId('cbo-time-card')).toContainText('上次已生成方案');
  await page.keyboard.press('Escape');

  await page.getByTestId('cbo-start-input-food').fill('300');
  await page.getByTestId('cbo-start-input-food').blur();
  await expect(page.getByTestId('sbx-edit-return-bar')).toContainText('条件已变更，旧结果已过期');
  await page.getByTestId('cbo-mobile-summary-open').click();
  const staleCard = page.getByTestId('cbo-summary-sheet').getByTestId('cbo-time-card');
  await expect(staleCard).toContainText('等待重算');
  await expect(staleCard).not.toContainText('误差带');
  await page.keyboard.press('Escape');

  await page.getByTestId('sbx-return-plan-btn').click();
  await expect(page.getByTestId('cbo-stale-badge')).toContainText('方案已过期 · 只读');
  await expect(page.getByTestId('sbx-copy-text')).toBeDisabled();
  await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();
  await expect(page.getByTestId('sbx-top-bottleneck-btn')).toContainText('旧方案 · 等木材用时最多');
  await page.getByTestId('cbo-stale-regenerate').click();
  await expect(page.getByTestId('sbx-ms-reach_age')).toContainText('17:08.5');
  await expect(page.getByTestId('sbx-ms-reach_age')).toContainText('31 村民');

  // 中国未通过门槛：绝不显绿色无卡点，排查诊断中文资源与秒单位
  await openRoute(page, CHINESE_PLAN, '.cbo-result', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await expect(page.locator('.sbx-plan-conditions')).toContainText('未通过可行性门槛 · 仅供排查');
  await expect(page.getByTestId('sbx-bn-none')).toHaveCount(0);
  await expect(page.locator('.cbo-result')).not.toContainText('全程无等待卡点');
  const alertText = await page.getByRole('alert').innerText();
  expect(alertText).not.toMatch(/\b(food|wood|gold|stone)\b/i);
  expect(alertText).not.toMatch(/\d+\.\d+s\b/);

  // 无可行第一步：调整木材/石料切回配置并聚焦输入框
  await openRoute(page, '/sandbox?civ=Generic', '[data-testid="cbo-start-editor"]', { viewport: { width: 360, height: 800 }, theme: 'light' });
  await page.getByTestId('cbo-preset-zero').click();
  await page.getByTestId('cbo-start-tc-0').click();
  await page.getByTestId('cbo-mobile-generate').click();
  await expect(page.getByTestId('cbo-no-legal-action')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('cbo-nla-adjust-wood').click();
  await expect(page.getByTestId('cbo-start-input-wood')).toBeFocused();
  await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('0');
  await page.getByTestId('cbo-start-input-wood').blur();

  // 游牧试算限定首民，不含升城 KPI 或常规卡点条
  await openRoute(page, '/sandbox?map=nomad', '[data-testid="cbo-mobile-generate"]', { viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.getByTestId('cbo-mobile-generate').click();
  await expect(page.getByTestId('nomad-trial-result')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('nomad-trial-basis')).toContainText('仅算至首名新训村民完成，不含升城卡点分析');
  await expect(page.getByTestId('sbx-bn-strip')).toHaveCount(0);
  await expect(page.getByTestId('sbx-kpi-grid')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

test('sandbox 360px start steppers unclipped, step badges, start/horizon/arena error icons & conditional describedby', async ({ page }) => {
  await openRoute(page, '/sandbox', '[data-testid="sbx-reading-tabs"]', { viewport: { width: 360, height: 800 }, theme: 'light' });
  await page.getByTestId('sbx-edit-config-btn').click();
  await expect(page.getByTestId('cbo-start-editor')).toBeVisible();
  await expectStepBadges(page, ['1', '2'], 'sandbox steps');
  await expectSandboxStartSteppersUnclipped(page);

  const foodInput = page.getByTestId('cbo-start-input-food');
  await foodInput.fill('-1');
  await expect(page.locator('#cbo-start-err-food .ic')).toBeVisible();
  await foodInput.fill('200');
  await expect(page.locator('#cbo-start-err-food')).toHaveCount(0);

  await page.getByTestId('cbo-adv-toggle').click();
  await page.locator('[data-horizon-opt="custom"]').click();
  const horizonInput = page.locator('#cbo-horizon-input');
  await horizonInput.fill('99');
  await expect(page.locator('#cbo-horizon-err .ic')).toBeVisible();
  await horizonInput.fill('20');
  await expect(page.locator('#cbo-horizon-err')).toHaveCount(0);

  await openRoute(page, '/sandbox?map=arena', '[data-testid="cbo-generate"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.getByTestId('cbo-generate').click();
  await expect(page.getByTestId('arena-tab-castle').or(page.locator('[data-testid="sandbox-map-strategy"]'))).toBeVisible({ timeout: 15_000 });
  const strategyToggle = page.locator('[data-testid="sandbox-map-strategy"] .sbx-ms-toggle');
  if (await strategyToggle.isVisible()) {
    const expanded = await strategyToggle.getAttribute('aria-expanded');
    if (expanded !== 'true') await strategyToggle.click();
  }
  const castleTab = page.getByRole('tab', { name: /前置拍堡/ });
  if (await castleTab.isVisible()) await castleTab.click();
  const buildersInput = page.getByTestId('arena-builders-input');
  await expect(buildersInput).toBeVisible();
  await buildersInput.fill('201');
  await expect(buildersInput).toHaveAttribute('aria-invalid', 'true');
  await expect(buildersInput).toHaveAttribute('aria-describedby', 'arena-builders-error');
  await expect(page.locator('#arena-builders-error .ic')).toBeVisible();
  await buildersInput.fill('6');
  await expect(buildersInput).toHaveAttribute('aria-invalid', 'false');
  await expect(buildersInput).not.toHaveAttribute('aria-describedby');
  await expect(page.locator('#arena-builders-error')).toHaveCount(0);
});

test('sandbox status line clears after generate, regenerate & history sync while keeping dirty warning (issue 2618)', async ({ page }) => {
  for (const vp of [
    { width: 1280, height: 900, genBtn: 'cbo-generate' },
    { width: 390, height: 844, genBtn: 'cbo-mobile-generate' },
  ] as const) {
    await openRoute(page, '/sandbox', '[data-testid="sbx-reading-tabs"]', { viewport: { width: vp.width, height: vp.height }, theme: 'light' });
    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId(vp.genBtn)).toBeVisible();
    await page.getByTestId('sbx-map-opt-arena').click();
    await expect(page.locator('.cbo-status-line')).toContainText('已更新计算条件，请确认后生成。');
    await page.getByTestId(vp.genBtn).click();
    await expect(page.locator('#cbo-result-heading')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.cbo-status-line')).toHaveCount(0);

    // 已有结果后切图未重算：保留旧结果过期提示；重算后清除过期提示与蓝条
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('sbx-map-opt-arabia').click();
    await expect(page.locator('.cbo-summary-stale-note')).toContainText('条件已变更，旧结果已过期');
    await page.getByTestId(vp.genBtn).click();
    await expect(page.locator('#cbo-result-heading')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.cbo-summary-stale-note')).toHaveCount(0);
    await expect(page.locator('.cbo-status-line')).toHaveCount(0);
  }

  // 深链直开与浏览器历史跳转均无滞留蓝条
  await openRoute(page, '/sandbox?v=1&civ=Khmer&map=arena', '#cbo-result-heading', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('.cbo-status-line')).toHaveCount(0);
  await openRoute(page, '/sandbox?v=1&civ=Khmer&map=arabia', '#cbo-result-heading', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expect(page.locator('.cbo-status-line')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('#cbo-result-heading')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.cbo-status-line')).toHaveCount(0);
  await page.goForward();
  await expect(page.locator('#cbo-result-heading')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.cbo-status-line')).toHaveCount(0);
});
