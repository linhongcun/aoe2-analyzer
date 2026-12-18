import {
  activateSandboxChart,
  ensureSandboxSummaryOpen,
  expect,
  expectNoHorizontalOverflow,
  hashParams,
  pickCiv,
  pickUnitOption,
  readUnitOptionTexts,
  readUnitOptionValues,
  test,
  watchPageErrors,
  type Page,
} from './fixtures';

async function ensureAdvExpanded(page: Page) {
  const toggle = page.getByTestId('cbo-adv-toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
}

test('自由推演默认直达、零精选示例、Canonical 省略 mode=custom 与旧 mode=custom 无损复现', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const assertClean = watchPageErrors(page);

  await page.goto('./#/sandbox');
  await expect(page.locator('.cbo-layout')).toBeVisible();
  await expect(page.getByRole('tablist')).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '精选示例' })).toHaveCount(0);
  await expect(page.locator('.sbx-preset-row')).toHaveCount(0);
  await expect(page.locator('[data-macro-preset]')).toHaveCount(0);
  await expect(page.getByTestId('cbo-adv-toggle')).toHaveAttribute('aria-expanded', 'false');

  // 旧 ?mode=custom&v=1&... 无损复现且零提示，求解写回的规范链接省略 mode=custom
  await page.goto('./#/sandbox?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1');
  await expect(page.locator('.cbo-result')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('cbo-decode-notices')).toHaveCount(0);
  await expect(page.getByTestId('bo-legacy-notice')).toHaveCount(0);
  await expect.poll(() => hashParams(page.url()).get('mode')).toBeNull();
  await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Bengalis');

  assertClean();
  await ctx.close();
});

test('自由推演孟加拉标杆全路径、核心 3 项首屏、高级设置维护开关与匈奴/高棉校验', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox', { ready: '.cbo-layout', viewport: { width: 1280, height: 900 } });
  await pickCiv(page, '#bociv', 'Bengalis');
  await expect(page.locator('.cbo-result')).toHaveCount(0);
  await expect(page.getByTestId('cbo-adv-toggle')).toHaveAttribute('aria-expanded', 'false');

  await page.getByRole('button', { name: '城堡数量增加' }).click();
  await page.getByRole('button', { name: /添加产兵目标/ }).click();
  const trigger = page.locator('#cbo-prod-unit-0');
  expect((await readUnitOptionValues(page, trigger)).some((v) => v.startsWith('38:'))).toBe(false);
  await pickUnitOption(page, trigger, '1759:82');

  await ensureAdvExpanded(page);
  await page.getByRole('button', { name: /双刃斧/ }).click();
  await page.getByRole('switch', { name: /计入扩人口房屋与农田续种木耗/ }).click();
  await expect(page.getByTestId('cbo-allocation-food').locator('> strong')).toHaveText('6 人');
  await expect(page.getByTestId('cbo-allocation-wood').locator('> strong')).toHaveText('8 人');
  await expect(page.getByTestId('cbo-allocation-gold').locator('> strong')).toHaveText('8 人');
  await expect(page.getByTestId('cbo-allocation-stone').locator('> strong')).toHaveText('0 人');

  await page.getByRole('button', { name: /双刃斧/ }).click();
  await page.getByRole('switch', { name: /计入扩人口房屋与农田续种木耗/ }).click();
  await page.getByRole('button', { name: '生成开局方案' }).click();
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-result .cbo-status.is-good').first()).toHaveText('实算可行');
  await expect(page.locator('.cbo-actions button')).toHaveCount(3);
  await expect(page.getByTestId('cbo-lock-ab')).toHaveCount(0);
  await activateSandboxChart(page);
  await expect(page.locator('[data-series="stone"]')).toHaveCount(1);
  await ensureSandboxSummaryOpen(page);
  await expect(page.locator('.cbo-summary-grid')).toContainText('时代赠村');

  // 切目标时代至封建：先进入编辑态，自动移除城堡与战车并提示脏状态
  await page.getByTestId('sbx-edit-config-btn').click();
  await page.getByRole('radio', { name: /封建时代/ }).click();
  await expect(page.locator('.cbo-status-line')).toContainText('已从落地建筑移除');
  await page.getByTestId('sbx-return-plan-btn').click();
  await expect(page.getByTestId('cbo-stale-badge')).toBeVisible();

  // 匈奴封建斥候免房与高棉免前置提示
  await openHash('/sandbox?v=1&civ=Huns&age=2&bld=101:1&prod=83:109:1,448:101:1', { ready: '.cbo-result', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { name: /匈奴 · 封建 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-result-head')).toContainText('匈奴无需造房');
  await activateSandboxChart(page);
  await expect(page.locator('[data-series="stone"]')).toHaveCount(0);

  await page.getByTestId('sbx-edit-config-btn').click();
  await pickCiv(page, '#bociv', 'Khmer');
  await expect(page.locator('.cbo-form')).toContainText('高棉升时代免前置建筑');
});

test('自由推演推鹿摘要胶囊、默认折叠标量微调（无四维分民矩阵）与恢复引擎推荐', async ({ page, openHash }) => {
  await openHash('/sandbox?v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1', {
    ready: '.cbo-result',
    viewport: { width: 1280, height: 900 },
  });
  await page.getByTestId('sbx-edit-config-btn').click();
  await ensureAdvExpanded(page);
  await page.getByRole('radio', { name: '3 鹿' }).click();
  await page.getByTestId('sbx-return-plan-btn').click();
  await expect(page.getByTestId('cbo-stale-badge')).toBeVisible();
  await expect(page.locator('.cbo-result-head')).toContainText('推鹿 0');
  await page.getByTestId('cbo-stale-regenerate').click();
  await expect.poll(() => hashParams(page.url()).get('deer')).toBe('3');
  await expect(page.locator('.cbo-result-head')).toContainText('推鹿 3');

  const ovToggle = page.getByTestId('cbo-overrides-toggle');
  await expect(ovToggle).toHaveAttribute('aria-expanded', 'false');
  await ovToggle.click();
  await expect(page.locator('.cbo-split')).toHaveCount(0);
  await page.getByRole('button', { name: '点封建村民增加' }).click();
  await expect.poll(() => hashParams(page.url()).get('ov')).toMatch(/^fv:\d+$/);
  await expect(ovToggle).toContainText('已微调 1 项');
  await page.getByRole('button', { name: '恢复引擎推荐值' }).click();
  await expect.poll(() => hashParams(page.url()).get('ov')).toBeNull();
  await expect(ovToggle).toContainText('引擎推荐值');
});

test('市场 3 选预设、观察终点折叠清零、封建过渡与波希米亚城堡火枪手', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox', { ready: '[data-testid="cbo-adv-toggle"]', viewport: { width: 1280, height: 900 } });
  await pickCiv(page, '#bociv', 'Saracens');
  await ensureAdvExpanded(page);
  await expect(page.locator('.cbo-mkt-card')).toContainText('萨拉森手续费 5%');
  const mktGroup = page.getByRole('radiogroup', { name: '市场策略' });
  await expect(mktGroup.getByRole('radio')).toHaveCount(3);
  await expect(mktGroup).not.toContainText('自定义买卖批次');

  await mktGroup.getByRole('radio', { name: /卖石抢升城/ }).click();
  await page.getByRole('button', { name: '补买食物手数增加' }).click();
  await expect(page.getByRole('button', { name: '补买食物手数增加' })).toBeDisabled();
  await page.getByRole('button', { name: '生成开局方案' }).click();
  await expect(page.getByRole('heading', { name: /萨拉森 · 城堡 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('费率 5%');
  await expect.poll(() => hashParams(page.url()).get('mkt')).toBe('sell-stone:2:1');

  // 孟加拉买石拍堡 + 观察终点非法输入折叠清零不死锁
  await openHash('/sandbox?v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1&mkt=buy-stone:2', {
    ready: '.cbo-mkt-ledger',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('市场交易：买入');

  await page.getByTestId('sbx-edit-config-btn').click();
  await ensureAdvExpanded(page);
  await page.locator('[data-horizon-opt="custom"]').click();
  await page.locator('#cbo-horizon-input').fill('99');
  await expect(page.getByTestId('cbo-horizon-alert')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(1);
  // 收起高级设置立即清零并解锁主按钮与返回结果后的复制链接
  await page.getByTestId('cbo-adv-toggle').click();
  await expect(page.getByTestId('cbo-horizon-alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /重新生成方案|生成开局方案/ }).first()).toBeEnabled();
  await page.getByTestId('sbx-return-plan-btn').click();
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeEnabled();

  // 法兰克 4 斥候转城、阿兹特克无斥候与波希米亚城堡火枪手
  await openHash('/sandbox?v=1&civ=Franks&bld=101:2&tech=14,202&prod=83:109:1,38:101:2&ft=448:101:1:4', {
    ready: '.cbo-adv-nodes',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByRole('heading', { name: '封建军事过渡四节点' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-adv-nodes')).toContainText('4 新 + 1 开局侦察');

  await page.getByTestId('sbx-edit-config-btn').click();
  await pickCiv(page, '#bociv', 'Aztecs');
  await ensureAdvExpanded(page);
  await page.getByRole('switch', { name: /先出封建兵压制，再转城堡/ }).click();
  const ftOpts = await readUnitOptionTexts(page, '#cbo-ft-unit');
  expect(ftOpts.some((x) => x.includes('斥候骑兵'))).toBe(false);
  expect(ftOpts.some((x) => x.includes('鹰斥候'))).toBe(true);

  await pickCiv(page, '#bociv', 'Bohemians');
  await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: /城堡/ }).click();
  await page.getByRole('button', { name: /添加产兵目标/ }).click();
  const castleUnits = await readUnitOptionTexts(page, '#cbo-prod-unit-0');
  expect(castleUnits.some((x) => x.includes('火枪手'))).toBe(true);
  expect(castleUnits.some((x) => x.includes('手推炮'))).toBe(false);
});

test('外部骚扰 3 选预设、互斥清空、多文明补营与旧自由推演分享链接优雅降级', async ({ page, openHash }) => {
  await openHash('/sandbox?v=1&civ=Generic&bld=101:2&prod=83:109:1,38:101:2', {
    ready: '.cbo-result',
    viewport: { width: 1280, height: 900 },
  });
  await page.getByTestId('sbx-edit-config-btn').click();
  await ensureAdvExpanded(page);

  const raidBtn = page.locator('[data-harass-preset="scout-wood-1030"]');
  const campBtn = page.locator('[data-harass-preset="gold-relocate-camp-1200"]');
  const tcBtn = page.locator('[data-harass-preset="gold-relocate-tc-1200"]');
  await raidBtn.click();
  await campBtn.click();
  await expect(raidBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(campBtn).toHaveAttribute('aria-pressed', 'true');

  // 两种转次金互斥二选一，斥候冲林保持独立开启
  await tcBtn.click();
  await expect(tcBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(campBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(raidBtn).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('sbx-return-plan-btn').click();
  await expect(page.getByTestId('harass-receipt-strip')).toBeVisible();
  await expect(page.getByTestId('harass-compare-baseline')).toHaveCount(0);
  await page.getByTestId('sbx-edit-config-btn').click();
  await ensureAdvExpanded(page);
  await page.getByTestId('harass-clear-all').click();
  await expect(raidBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(tcBtn).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => hashParams(page.url()).get('ev')).toBeNull();

  // 230.4 村民秒实算回执与多文明补营提示（日本 50 木 / 亚美尼亚骡车 / 马普切聚落）
  await openHash('/sandbox?v=1&civ=Generic&bld=101:2&prod=83:109:1&ev=rs:630:w:4:30', { ready: '[data-testid="harass-receipt-strip"]' });
  await expect(page.getByTestId('harass-total-vil-sec')).toContainText('230.4 村民秒');

  await openHash('/sandbox?v=1&civ=Japanese&map=arena&bld=101:2&prod=83:109:1&ev=gr:720:c', { ready: '.cbo-result' });
  await page.getByTestId('sbx-edit-config-btn').click();
  await ensureAdvExpanded(page);
  await expect(page.getByTestId('harass-camp-hint')).toContainText('50 木');
  await pickCiv(page, '#bociv', 'Armenians');
  await expect(page.getByTestId('harass-camp-hint')).toContainText('骡车');
  await pickCiv(page, '#bociv', 'Mapuche');
  await expect(page.getByTestId('harass-camp-hint')).toContainText('聚落');

  // 旧自由推演 URL（mkt=c + ov=fv,hb,ps + 混合 ev）静默剥离降级、保留合法参数、持久显示容错条且全页 alert <= 1
  await openHash(
    '/sandbox?mode=custom&v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2&mkt=c:fm.s.s.2&ov=fv:23,hb:4,ps:castle.10-10-8-0&ev=rs:600:w:2:30,rs:630:w:4:30',
    { ready: '.cbo-result', viewport: { width: 1280, height: 900 } },
  );
  await expect.poll(() => hashParams(page.url()).get('mkt')).toBeNull();
  await expect.poll(() => hashParams(page.url()).get('ov')).toBe('fv:23');
  await expect.poll(() => hashParams(page.url()).get('ev')).toBe('rs:630:w:4:30');
  const decodeBanner = page.getByTestId('cbo-decode-notices');
  await expect(decodeBanner).toBeVisible();
  await expect(decodeBanner).toContainText('自定义市场批次已下线');
  await expect(decodeBanner).toContainText('高级施工人数或阶段分民微调已下线');
  await expect(decodeBanner).toContainText('自定义骚扰参数已下线');
  expect(await page.getByRole('alert').count()).toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page);
});

test('自由推演结果操作栏、不可行回焦锚点、库曼延展与单方案送入单位 PK', async ({ browser, page, openHash }) => {
  test.setTimeout(120_000);

  // 1. /builds 旧路径透传 + 库曼封建双 TC 延展 20:00 快照 + 390px 文档流结果尾操作
  await openHash('/builds?mode=custom&v=1&civ=Cumans&age=2&bld=109%3A1&prod=83%3A109%3A2&hz=20', {
    ready: '[data-testid="cbo-horizon-snap"]',
    viewport: { width: 390, height: 844 },
  });
  await expect(page).toHaveURL(/#\/sandbox\?v=1&civ=Cumans/);
  await expect(page.getByTestId('cbo-horizon-snap')).toContainText('20:00');
  await expect(page.locator('.cbo-mobile-actions')).toHaveCount(0);
  await expect(page.getByTestId('sbx-result-actions')).toBeVisible();
  await expect(page.getByTestId('sbx-tail-copy')).toBeEnabled();
  await expect(page.getByTestId('sbx-tail-duel')).toBeEnabled();
  await expect(page.getByTestId('cbo-lock-ab')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  // 2. 方案不可行失败横幅：唯一 role="alert"、双键禁用、点击「返回修改目标」可靠聚焦 #cbo-age-title
  await openHash('/sandbox?v=1&age=2&bld=101:2&prod=83:109:1,448:101:2&ov=fv:14', {
    ready: '.cbo-banner.is-alert',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.locator('.cbo-actions button')).toHaveCount(3);
  await expect(page.locator('.cbo-actions .cbo-copy')).toBeDisabled();
  await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();
  await page.getByRole('button', { name: '返回修改目标' }).click();
  await expect(page.locator('#cbo-age-title')).toBeFocused();

  // 3. 单方案延展 25:00 送入单位 PK：僧侣剥离、直达 #/duel 战果、冷载复现与后退返回沙盘
  const singleUrl = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
  await openHash(singleUrl, { ready: '[data-testid="cbo-horizon-duel-btn"]', viewport: { width: 1280, height: 900 } });
  await page.getByTestId('cbo-horizon-duel-btn').click();
  const modal = page.getByTestId('sde-modal');
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId('sde-rows-a')).not.toContainText('僧侣');
  await expect(modal.getByTestId('sde-omissions')).toContainText('僧侣');
  const goLink = modal.getByTestId('sde-go-duel');
  await expect(goLink).toHaveAttribute('href', /^#\/duel\?/);
  await goLink.click();
  await expect(page).toHaveURL(/#\/duel\?/);
  await expect(page.locator('#duel-res, [data-testid="mixed-result"]').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="mixed-data-mismatch"]')).toHaveCount(0);

  const freshCtx = await browser.newContext();
  const freshPage = await freshCtx.newPage();
  const assertFresh = watchPageErrors(freshPage);
  await freshPage.goto(page.url());
  await expect(freshPage.locator('#duel-res, [data-testid="mixed-result"]').first()).toBeVisible({ timeout: 20_000 });
  assertFresh();
  await freshCtx.close();

  await page.goBack();
  await expect(page).toHaveURL(/#\/sandbox\?v=1&civ=Franks/);
  await expect(page.locator('.cbo')).toHaveAttribute('data-sandbox-replay-state', 'ready', { timeout: 20_000 });
  await expect(page.locator('.cbo-result')).toBeVisible();

  // 4. 自由推演通用文明：首帧阻断待补选文明、侦察开关禁用且无 null 文案
  await openHash('/sandbox?v=1&age=2&bld=87:1&prod=83:109:1,4:87:1', { ready: '[data-testid="cbo-steady-duel-btn"]', viewport: { width: 1280, height: 900 } });
  await page.getByTestId('cbo-steady-duel-btn').click();
  await expect(modal).toBeVisible({ timeout: 20_000 });
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('待补全后可验算');
  await expect(modal.getByTestId('sde-go-duel')).toBeDisabled();
  await expect(modal.locator('#sde-include-scout')).toBeDisabled();
  await expect(modal.locator('.sde-scout-toggle')).not.toContainText('null');
  await expectNoHorizontalOverflow(page);
});
