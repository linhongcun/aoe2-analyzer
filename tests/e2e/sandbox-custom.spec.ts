import {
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

const customTab = (page: Page) => page.getByRole('tab', { name: /自由推演/ });
const templateTab = (page: Page) => page.getByRole('tab', { name: /经典开局/ });
const compareTab = (page: Page) => page.getByRole('tab', { name: /方案对比/ });

async function ensureAdvExpanded(page: Page) {
  const toggle = page.getByTestId('cbo-adv-toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
}

test('自由推演冷载分包隔离、双模式切换保 civ、非法 ?bo= 回落、5 精选示例与后退恢复', async ({ browser }) => {
  const ctx1 = await browser.newContext();
  const page1 = await ctx1.newPage();
  const assertClean1 = watchPageErrors(page1);
  const reqs1: string[] = [];
  page1.on('request', (req) => reqs1.push(req.url()));
  await page1.goto('./#/sandbox');
  await expect(page1.locator('[data-t="build-order"]')).toHaveCount(8);
  expect(reqs1.filter((u) => /CustomBuildPlanner|customBuild/i.test(u))).toEqual([]);

  // 非法 bo + mode=custom 清理 bo 并停在自由推演，切回经典开局保留 civ，后退恢复 custom
  await page1.goto('./#/sandbox?bo=not-a-build&mode=custom&civ=Bengalis');
  await expect(page1.getByText('链接中的预置场景无效，已为您保留自由推演模式。')).toBeVisible();
  await expect
    .poll(() => [hashParams(page1.url()).get('bo'), hashParams(page1.url()).get('mode'), hashParams(page1.url()).get('civ')])
    .toEqual([null, 'custom', 'Bengalis']);
  await templateTab(page1).click();
  await expect.poll(() => [hashParams(page1.url()).get('mode'), hashParams(page1.url()).get('civ')]).toEqual([null, 'Bengalis']);
  await page1.goBack();
  await expect.poll(() => hashParams(page1.url()).get('mode')).toBe('custom');
  assertClean1();
  await ctx1.close();

  // 直接进自由推演不下载 listMeta；顶部仅 1 行 5 精选示例，点击停留在自由推演不跳 mode=ab
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page2 = await ctx2.newPage();
  const assertClean2 = watchPageErrors(page2);
  const reqs2: string[] = [];
  page2.on('request', (req) => reqs2.push(req.url()));
  await page2.goto('./#/sandbox?mode=custom');
  await expect(page2.getByRole('heading', { name: '精选示例' })).toBeVisible();
  await expect(page2.locator('.sbx-preset-row button')).toHaveCount(5);
  await expect(page2.locator('[data-macro-preset]')).toHaveCount(0);
  expect(reqs2.filter((u) => /listMeta/i.test(u))).toEqual([]);
  await page2.locator('[data-preset="franks-scouts-castle"]').click();
  await expect(page2.locator('.cbo-result')).toBeVisible({ timeout: 20_000 });
  expect(hashParams(page2.url()).get('mode')).toBe('custom');
  assertClean2();
  await ctx2.close();
});

test('自由推演孟加拉标杆全路径、核心 3 项首屏、高级设置维护开关与匈奴/高棉校验', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox', { ready: '[data-t="build-order"]', viewport: { width: 1280, height: 900 } });
  await pickCiv(page, '#bociv', 'Bengalis');
  await customTab(page).click();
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
  await expect(page.locator('.cbo-res-grid .cbo-res.is-food strong')).toHaveText('6 人');
  await expect(page.locator('.cbo-res-grid .cbo-res.is-wood strong')).toHaveText('9 人');
  await expect(page.locator('.cbo-res-grid .cbo-res.is-gold strong')).toHaveText('10 人');
  await expect(page.locator('.cbo-res-grid .cbo-res.is-stone strong')).toHaveText('0 人');

  await page.getByRole('button', { name: /双刃斧/ }).click();
  await page.getByRole('switch', { name: /计入扩人口房屋与农田续种木耗/ }).click();
  await page.getByRole('button', { name: '生成开局方案' }).click();
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-result .cbo-status.is-good').first()).toHaveText('实算可行');
  await expect(page.locator('[data-series="stone"]')).toHaveCount(1);
  await expect(page.locator('.cbo-summary-grid')).toContainText('时代赠村');

  // 切目标时代至封建：自动移除城堡与战车并提示脏状态
  await page.getByRole('radio', { name: /封建时代/ }).click();
  await expect(page.locator('.cbo-status-line')).toContainText('已从落地建筑移除');
  await expect(page.locator('.cbo-dirty')).toBeVisible();

  // 匈奴精选示例与高棉免前置提示
  await page.getByRole('button', { name: /匈奴 · 封建斥候/ }).click();
  await expect(page.getByRole('heading', { name: /匈奴 · 封建自定义开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-result-head')).toContainText('匈奴不需要');
  await expect(page.locator('[data-series="stone"]')).toHaveCount(0);

  await pickCiv(page, '#bociv', 'Khmer');
  await expect(page.locator('.cbo-form')).toContainText('高棉升时代免前置建筑');
});

test('自由推演推鹿摘要胶囊、默认折叠标量微调（无四维分民矩阵）与恢复引擎推荐', async ({ page, openHash }) => {
  await openHash('/sandbox?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1', {
    ready: '.cbo-result',
    viewport: { width: 1280, height: 900 },
  });
  await ensureAdvExpanded(page);
  await page.getByRole('radio', { name: '3 鹿' }).click();
  await page.getByRole('button', { name: '重新生成方案' }).click();
  await expect.poll(() => hashParams(page.url()).get('deer')).toBe('3');
  await expect(page.getByTestId('cbo-adv-toggle')).toContainText('推 3 鹿');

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

test('市场 3 选预设、观察终点折叠/切示例/切 Tab 清零（P1-2 & R2-P1-1）、封建过渡与土耳其直帝', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox?mode=custom', { ready: '[data-testid="cbo-adv-toggle"]', viewport: { width: 1280, height: 900 } });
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
  await expect(page.getByRole('heading', { name: /萨拉森 · 城堡自定义开局/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('费率 5%');
  await expect.poll(() => hashParams(page.url()).get('mkt')).toBe('sell-stone:2:1');

  // 孟加拉买石拍堡
  await openHash('/sandbox?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1&mkt=buy-stone:2', {
    ready: '.cbo-mkt-ledger',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('.cbo-mkt-ledger')).toContainText('市场交易：买入');

  // P1-2 & R2-P1-1：① 折叠清零 cbo-horizon-alert；② 展开输 99 点 turks-fast-imp（targetAge 3->4）不回弹；③ 跨 custom<->ab 切换清零不死锁
  await ensureAdvExpanded(page);
  await page.locator('[data-horizon-opt="custom"]').click();
  await page.locator('#cbo-horizon-input').fill('99');
  await expect(page.getByTestId('cbo-horizon-alert')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(1);
  // ① 收起高级设置立即清零并解锁主按钮
  await page.getByTestId('cbo-adv-toggle').click();
  await expect(page.getByTestId('cbo-horizon-alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeEnabled();

  // ② 展开态输 99 后直接点 turks-fast-imp（targetAge 3 -> 4）同步清零 alert 与行内红错
  await ensureAdvExpanded(page);
  await page.locator('[data-horizon-opt="custom"]').click();
  await page.locator('#cbo-horizon-input').fill('99');
  await expect(page.getByTestId('cbo-horizon-alert')).toBeVisible();
  await expect(page.locator('#cbo-horizon-err')).toBeVisible();
  await page.locator('[data-preset="turks-fast-imp"]').click();
  await expect(page.getByRole('heading', { name: /土耳其 · 帝王自定义开局/ })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('cbo-horizon-alert')).toHaveCount(0);
  await expect(page.locator('#cbo-horizon-err')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制链接' }).first()).toBeEnabled();
  await expect(page.locator('.cbo-adv-nodes')).toContainText('化学（土耳其到帝免费）');

  // ③ 展开态输 99 后切方案对比 Tab 再切回自由推演，alert 已清零且 CTA 可用
  await ensureAdvExpanded(page);
  await page.locator('[data-horizon-opt="custom"]').click();
  await page.locator('#cbo-horizon-input').fill('99');
  await expect(page.getByTestId('cbo-horizon-alert')).toBeVisible();
  await compareTab(page).click();
  await expect(page.getByTestId('sandbox-ab-workbench')).toBeVisible();
  await customTab(page).click();
  await expect(page.getByTestId('cbo-horizon-alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /重新生成方案|生成开局方案/ })).toBeEnabled();

  // 法兰克 4 斥候转城、阿兹特克无斥候与波希米亚城堡火枪手
  await openHash('/sandbox?mode=custom', { ready: '[data-preset="franks-scouts-castle"]', viewport: { width: 1280, height: 900 } });
  await page.locator('[data-preset="franks-scouts-castle"]').click();
  await expect(page.getByRole('heading', { name: '封建军事过渡四节点' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cbo-adv-nodes')).toContainText('4 新 + 1 开局斥候');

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

test('外部骚扰 3 选预设、互斥清空、提醒胶囊、多文明补营与旧分享链接优雅降级（AC-4 / AC-6）', async ({ page, openHash }) => {
  await openHash('/sandbox?bo=fast-castle-boom', { ready: '[data-testid="tl-desk-settings-btn"]', viewport: { width: 1280, height: 900 } });
  await page.getByTestId('tl-desk-settings-btn').click();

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

  // 收起设置后出现已启骚扰提醒胶囊；点胶囊重开并一键清空
  await page.getByTestId('tl-desk-settings-btn').click();
  const activeChip = page.getByTestId('tl-harass-active-chip');
  await expect(activeChip).toContainText('已启骚扰');
  await activeChip.click();
  await page.getByTestId('harass-clear-all').click();
  await expect(raidBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(tcBtn).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => hashParams(page.url()).get('ev')).toBeNull();

  // 230.4 村民秒实算回执与多文明补营提示（日本 50 木 / 亚美尼亚骡车 / 马普切聚落）
  await openHash('/sandbox?bo=fast-castle-boom&ev=rs:630:w:4:30', { ready: '[data-testid="harass-receipt-strip"]' });
  await expect(page.getByTestId('harass-total-vil-sec')).toContainText('230.4 村民秒');

  await openHash('/sandbox?bo=fast-castle-boom&map=arena&ev=gr:720:c', { ready: '[data-testid="tl-desk-settings-btn"]' });
  const deskBtn = page.getByTestId('tl-desk-settings-btn');
  if ((await deskBtn.getAttribute('aria-expanded')) !== 'true') {
    await deskBtn.click();
  }
  await pickCiv(page, '#tlciv', 'Japanese');
  await expect(page.getByTestId('harass-camp-hint')).toContainText('50 木');
  await pickCiv(page, '#tlciv', 'Armenians');
  await expect(page.getByTestId('harass-camp-hint')).toContainText('骡车');
  await pickCiv(page, '#tlciv', 'Mapuche');
  await expect(page.getByTestId('harass-camp-hint')).toContainText('聚落');

  // AC-6：旧自由推演 URL（mkt=c + ov=fv,hb,ps + 混合 ev）静默剥离降级、保留合法参数、持久显示容错条且全页 alert <= 1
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
