/**
 * Secondary eco calculators journey: /eco-payoff (payback estimation, share roundtrip,
 * 0-villager boundary, validation & bad link) and /construction (multi-builder acceleration,
 * idle-gather opportunity cost, Sicilians/Cumans TC, Keep prerequisites & WCAG AA).
 */
import { waitForScrollSettled } from './calcDock';
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  openRoute,
  pickAge,
  test,
} from './helpers/journey';
import { expectCompoundShellStates, expectDisabledFieldStyle, expectDisabledShellStyle, expectEditableFormFields, expectStepBadges } from './helpers/toolForms';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('/eco-payoff: payback calculation, share roundtrip, 0-villager boundary & validation', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('eco-balance')).toContainText('从现在起约');
  await expect(page.locator('#eco-farm')).toHaveValue('1');
  await expect(page.locator('main')).not.toContainText('紧邻磨坊');

  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('17');
  await page.getByRole('textbox', { name: '观察时长', exact: true }).fill('8.5');
  await page.locator('#eco-farm').fill('1.25');
  await page.getByRole('button', { name: '农田单程距离加 0.5 格', exact: true }).click();
  await expect(page.locator('#eco-farm')).toHaveValue('1.75');
  await page.getByRole('checkbox', { name: '已有独轮推车', exact: true }).check();
  const gain = await page.getByTestId('eco-gain-Wood').textContent();

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('/eco-payoff?');
  expect(link).toContain('farm=1.75');
  await page.goto(link);
  await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toHaveValue('17');
  await expect(page.locator('#eco-farm')).toHaveValue('1.75');
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText(gain!);

  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('0');
  await expect(page.getByTestId('eco-balance')).toContainText('无有限平衡时间');
  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('-1');
  await expect(page.getByRole('alert')).toContainText('村民数须为');
  await expect(page.getByTestId('eco-balance')).toHaveCount(0);

  // 原位非法农田距离草稿保持可编辑并可恢复；非法草稿期间暂停整份方案 URL 回写（issue 2614 R1 P2-2）
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('#eco-farm').fill('1.25');
  await expect(page).toHaveURL(/farm=1\.25/);
  const frozenUrl = page.url();
  await page.locator('#eco-farm').fill('11');
  await expect(page.getByRole('alert')).toContainText('农田单程距离须');
  await expect(page.locator('#eco-farm')).toBeEnabled();
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('32');
  expect(page.url()).toBe(frozenUrl);
  await page.locator('#eco-farm').fill('1.');
  await expect(page.locator('#eco-farm')).toHaveValue('1.');
  await expect(page).toHaveURL(/farm=1(?:&|$)/);
  await expect(page).toHaveURL(/wood=32/);
  await page.locator('#eco-farm').fill('1.5');
  await expect(page.getByTestId('eco-balance')).toBeVisible();
  await expect(page).toHaveURL(/farm=1\.5/);
  await expect(page).toHaveURL(/wood=32/);

  await openRoute(page, '/eco-payoff?target=no&age=2&age=3&farm=11&food=201', '.eco-errors');
  await expect(page.getByRole('alert')).toContainText('链接参数');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();

  // 三态精度：高棉双刃斧 farm=1 已计入 complete（4:31）、farm=0 保留方向未定；马里采金已计入（7:19）；魏/波兰阻断
  await openRoute(page, '/eco-payoff?civ=Khmer&age=2&target=202&known=&distance=3&farm=1&minutes=10&food=0&wood=10&gold=0&stone=0', '[data-testid="eco-balance"]');
  await expect(page.getByTestId('eco-balance')).toContainText('4:31');
  await expect(page.getByTestId('eco-precision-badge')).toHaveCount(0);
  await expect(page.getByTestId('eco-omissions')).toHaveCount(0);
  await page.locator('#eco-farm').fill('0');
  await expect(page.getByTestId('eco-omissions')).toContainText('方向未定');
  await openRoute(page, '/eco-payoff?civ=Malians&age=2&target=55&known=&distance=3&farm=1&minutes=10&food=0&wood=0&gold=10&stone=0', '[data-testid="eco-balance"]');
  await expect(page.getByTestId('eco-balance')).toContainText('7:19');
  await openRoute(page, '/eco-payoff?civ=Wei&age=2&target=202&known=&distance=3&farm=1&minutes=10&food=0&wood=10&gold=0&stone=0', '[data-testid="eco-blocked-reasons"]');
  await expect(page.getByTestId('eco-blocked-reasons')).toContainText('赠送 1 名村民');
  await openRoute(page, '/eco-payoff?civ=Poles&age=2&target=278&known=&distance=3&farm=1&minutes=10&food=0&wood=0&gold=0&stone=10', '[data-testid="eco-blocked-reasons"]');
  await expect(page.getByTestId('eco-blocked-reasons')).toContainText('1/3');

  // 推车 TC 占用 + 农田 0 格提示、重犁即时/延后拆项、拜占庭轮作一键补勾聚焦标题
  await openRoute(page, '/eco-payoff?civ=Britons&age=2&target=213&known=&distance=3&farm=1&minutes=10&food=15&wood=8&gold=0&stone=0', '[data-testid="eco-tc-occupancy"]');
  await expect(page.getByTestId('eco-balance')).toContainText('9:41');
  await expect(page.getByTestId('eco-cost-equiv-food')).toContainText('150');
  await page.locator('#eco-farm').fill('0');
  await expect(page.getByTestId('eco-wheel-farm-zero')).toBeVisible();
  await openRoute(page, '/eco-payoff?civ=Britons&age=3&target=13&known=14&distance=3&farm=1&minutes=10&food=15&wood=0&gold=0&stone=0', '[data-testid="eco-farm-reseed"]');
  await expect(page.getByTestId('eco-farm-immediate')).toContainText('4.53');
  await expect(page.getByTestId('eco-farm-deferred')).toContainText('34.06');
  await expect(page.getByTestId('eco-farm-lifespan')).toHaveCount(1);
  await expect(page.getByTestId('eco-farm-lifespan')).toContainText('8:49');
  await expect(page.getByTestId('eco-farm-reseed').getByTestId('eco-farm-lifespan')).toHaveCount(0);
  await openRoute(page, '/eco-payoff?civ=Byzantines&age=4&target=12&known=&distance=3&farm=1&minutes=10&food=15&wood=0&gold=0&stone=0', '[data-testid="eco-apply-prereqs"]');
  await expect(page.getByTestId('eco-apply-prereqs')).toContainText('马轭、重犁');
  await page.getByTestId('eco-apply-prereqs').click();
  await expect(page.locator('#eco-result-title')).toBeFocused();
  await expect(page.getByTestId('eco-balance')).toContainText('20:03');

  // issue 2614 R1 P2-3：补齐前置后仍剩失效已有科技时焦点落位到清除失效项按钮
  await openRoute(page, '/eco-payoff?civ=Byzantines&age=4&target=12&known=202,65&distance=3&farm=1&minutes=10&food=15&wood=0&gold=0&stone=0', '[data-testid="eco-apply-prereqs"]');
  await page.getByTestId('eco-apply-prereqs').click();
  await expect(page.locator('#eco-clear-invalid-known-error')).toBeFocused();

  // issue 2614 R1 P1：7 分钟不列颠城堡重犁在 360x800 点「看结果」后，+94.76、6:13 与 8:49 同屏紧邻可读且 Axe 零违规
  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/eco-payoff?civ=Britons&age=3&target=13&known=14&distance=3&farm=1&minutes=7&food=15&wood=0&gold=0&stone=0', '[data-testid="eco-farm-lifespan"]', {
      viewport: { width: 360, height: 800 },
      theme,
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    await waitForScrollSettled(page);
    await page.getByRole('button', { name: '看结果', exact: true }).click();
    await waitForScrollSettled(page);
    await expect(page.getByTestId('eco-net')).toContainText('+94.76');
    await expect(page.getByTestId('eco-balance')).toContainText('6:13');
    await expect(page.getByTestId('eco-farm-lifespan')).toContainText('8:49');
    const geom = await page.evaluate(() => {
      const topbar = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      const dock = document.querySelector('.tool-head-actions')?.getBoundingClientRect().top ?? window.innerHeight;
      const hero = document.querySelector('.eco-kpi-hero')!.getBoundingClientRect();
      const net = document.querySelector('[data-testid="eco-net"]')!.getBoundingClientRect();
      const bal = document.querySelector('[data-testid="eco-balance"]')!.getBoundingClientRect();
      const life = document.querySelector('[data-testid="eco-farm-lifespan"]')!.getBoundingClientRect();
      return { topbar, dock, heroBottom: hero.bottom, netTop: net.top, balBottom: bal.bottom, lifeTop: life.top, lifeBottom: life.bottom };
    });
    expect(geom.netTop, `net below topbar@${theme}`).toBeGreaterThanOrEqual(geom.topbar - 1);
    expect(geom.balBottom, `bal above dock@${theme}`).toBeLessThanOrEqual(geom.dock + 1);
    expect(geom.lifeTop - geom.heroBottom, `lifespan adjacent to hero@${theme}`).toBeLessThanOrEqual(48);
    expect(geom.lifeBottom, `lifespan visible above dock@${theme}`).toBeLessThanOrEqual(geom.dock + 1);
    await expectNoHorizontalOverflow(page, `heavy-plow-7m@360-${theme}`);
    await expectAxeClean(page, { include: '#eco-result', tags: AXE_TAGS, label: `heavy-plow-7m@360-${theme}` });
  }

  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]');
  await expectStepBadges(page, ['1', '2', '3'], 'eco-payoff steps');
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390, 360] as const) {
      await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width, height: 844 }, theme });
      await expectEditableFormFields(page, '.eco-payoff :is(#eco-civ, #eco-age, #eco-target, #eco-minutes)', `eco-payoff@${width}-${theme}`);
      await expectNoHorizontalOverflow(page, `eco-payoff@${width}-${theme}`);
    }
  }
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const foodInput = page.getByRole('textbox', { name: '食物村民数', exact: true });
  const foodDec = page.getByRole('button', { name: '食物村民数减少一人', exact: true });
  const foodInc = page.getByRole('button', { name: '食物村民数增加一人', exact: true });
  await expect(foodInput).toHaveValue('0');
  await expect(foodDec).toBeDisabled();
  await foodInc.click();
  await expect(foodInput).toHaveValue('1');
  await expect(foodDec).toBeEnabled();
  await foodDec.click();
  await expect(foodInput).toHaveValue('0');
  await expect(foodDec).toBeDisabled();
  await expectCompoundShellStates(page, '#eco-worker-Food', '.eco-stepper:has(#eco-worker-Food)', '0', 'eco food shell');
  await openRoute(page, '/eco-payoff?target=no&age=2&age=3', '.eco-errors', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectDisabledFieldStyle(page, '#eco-civ', 'eco locked civ');
  await expectDisabledFieldStyle(page, '#eco-target', 'eco locked target');
  for (const res of ['Food', 'Wood', 'Gold', 'Stone']) {
    await expectDisabledShellStyle(page, `.eco-stepper:has(#eco-worker-${res})`, `eco locked ${res}`);
  }
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]');
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 1280], themes: ['light', 'dark'], label: 'eco-payoff' });
  for (const theme of ['light', 'dark'] as const) {
    await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width: 1280, height: 900 }, theme });
    await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
    await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: `eco-payoff axe ${theme}` });
  }
});

test('/construction: multi-builder speed, idle-gather loss, Sicilians/Cumans TC & Keep prereqs', async ({ page }) => {
  await openRoute(page, '/construction', '[data-testid="construction-seconds"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('construction-seconds')).toHaveText('12.5 秒');
  await expect(page.getByTestId('construction-work')).toHaveText('50 村民秒');
  await page.getByLabel('施工人数', { exact: true }).fill('1');
  await expect(page.getByTestId('construction-seconds')).toHaveText('25 秒');

  await page.getByLabel('施工人数', { exact: true }).fill('0');
  await expect(page.getByTestId('construction-seconds')).toHaveCount(0);
  await page.getByLabel('施工人数', { exact: true }).fill('4');
  await page.getByLabel('原采集任务', { exact: true }).selectOption('wood');
  await expect(page.getByText('原任务停采估算', { exact: true })).toBeVisible();

  // Sicilians Castle TC 75s vs Dark first TC 150s; Cumans Feudal 2nd TC 270s
  await openRoute(
    page,
    '/construction?cv=1&civ=Sicilians&age=3&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0&building=109',
    '[data-testid="construction-seconds"]',
  );
  await expect(page.getByTestId('construction-seconds')).toHaveText('75 秒');
  await page.getByLabel('已完成过首座城镇中心', { exact: true }).uncheck();
  await pickAge(page, '#construction-age', '1');
  await expect(page.getByTestId('construction-seconds')).toHaveText('150 秒');

  await openRoute(
    page,
    '/construction?cv=1&civ=Cumans&age=2&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0&building=109',
    '[data-testid="construction-seconds"]',
  );
  await expect(page.getByTestId('construction-seconds')).toHaveText('270 秒');

  // Keep (235) requires Guard Tower prerequisite auto-check
  await openRoute(
    page,
    '/construction?cv=1&civ=Britons&age=4&techs=&builders=4&baseline=1&tc=1&task=&walk=3&farm=0&building=235',
    '[role="alert"]',
  );
  await page.getByLabel('大型箭塔', { exact: true }).check();
  await expect(page.getByLabel('警戒箭塔', { exact: true })).toBeChecked();
  await expect(page.getByTestId('construction-seconds')).toBeVisible();

  await expectStepBadges(page, ['1', '2', '3'], 'construction steps');
  await expectEditableFormFields(page, '.construction-page :is(#construction-civ, #construction-age, #construction-building, #construction-task)', 'construction fields');
  await expectCompoundShellStates(page, '#construction-builders', '.con-stepper:has(#construction-builders)', '4', 'construction builders shell');
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 1280], themes: ['light', 'dark'], label: 'construction' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: 'construction axe' });
  await expectNoHorizontalOverflow(page);
});

test('工具页页尾统一：9 页单一相关工具地标、模拟器双场景与手机排数/命中核验', async ({ page }) => {
  test.setTimeout(120_000);
  const oldLabels = ['相关入口', '相关经济工具', '去算分民'];
  const routes: readonly { path: string; ready: string; maxRows360: number; relatedLabel: '相关工具' | '相关看板' }[] = [
    { path: '/siege', ready: '[data-testid="siege-page"] .tool-foot', maxRows360: 2, relatedLabel: '相关工具' },
    { path: '/garrison-healing', ready: '[data-testid="garrison-healing-page"] .tool-foot', maxRows360: 2, relatedLabel: '相关工具' },
    { path: '/production', ready: '[data-testid="production-page"] .tool-foot', maxRows360: 2, relatedLabel: '相关工具' },
    { path: '/production?mode=train-total', ready: '[data-testid="train-total-page"] .tool-foot', maxRows360: 1, relatedLabel: '相关工具' },
    { path: '/market', ready: '.market-page .tool-foot', maxRows360: 1, relatedLabel: '相关工具' },
    { path: '/dashboards/civ-model', ready: '#dashboard .tool-foot', maxRows360: 3, relatedLabel: '相关看板' },
    { path: '/dashboards/breakpoints', ready: '#dashboard .tool-foot', maxRows360: 3, relatedLabel: '相关看板' },
    { path: '/eco-payoff', ready: '[data-testid="eco-payoff-page"] .tool-foot', maxRows360: 1, relatedLabel: '相关工具' },
    { path: '/relic-income', ready: '[data-testid="relic-income-page"] .tool-foot', maxRows360: 2, relatedLabel: '相关工具' },
    { path: '/simulator?u=38&civ=Franks&age=3&techs=39,67,81,82&cmp=Mongols', ready: '[data-t="simw-related-tools"]', maxRows360: 3, relatedLabel: '相关工具' },
    { path: '/simulator?u=1260&civ=Cumans&age=4', ready: '[data-t="simw-related-tools"]', maxRows360: 3, relatedLabel: '相关工具' },
    { path: '/construction', ready: '[data-testid="construction-page"] .tool-foot', maxRows360: 1, relatedLabel: '相关工具' },
  ];

  await page.setViewportSize({ width: 360, height: 800 });
  for (const r of routes) {
    await openRoute(page, r.path, r.ready);
    await expectNoHorizontalOverflow(page, `${r.path} 360`);
    const foot = page.locator('.tool-foot').first();
    await expect(foot).toBeVisible();
    const bg = await foot.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg, `${r.path} transparent footer bg`).toMatch(/rgba\(0,\s*0,\s*0,\s*0\)|transparent/);
    const nav = foot.locator(`nav.tool-related[aria-label="${r.relatedLabel}"]`);
    await expect(nav, `${r.path} single ${r.relatedLabel} nav`).toHaveCount(1);
    const footText = (await foot.textContent()) ?? '';
    for (const old of oldLabels) expect(footText, `${r.path} removes ${old}`).not.toContain(old);
    const rowCount = await nav.locator('a.tool-related-link').evaluateAll((els) => {
      const tops = els.map((e) => Math.round(e.getBoundingClientRect().top / 6));
      return new Set(tops).size;
    });
    expect(rowCount, `${r.path} 360 link rows <= ${r.maxRows360}`).toBeLessThanOrEqual(r.maxRows360);
    const lastLink = nav.locator('a.tool-related-link').last();
    await lastLink.scrollIntoViewIfNeeded();
    const hitOk = await lastLink.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(topEl && (el === topEl || el.contains(topEl)));
    });
    expect(hitOk, `${r.path} last footer link unobstructed`).toBe(true);
  }

  // 模拟器法兰克骑士：页尾位于 #sim-full-result 之后，仅 1 处带方案 PK
  await page.setViewportSize({ width: 1280, height: 900 });
  await openRoute(page, '/simulator?u=38&civ=Franks&age=3&techs=39,67,81,82&cmp=Mongols', '[data-t="simw-related-tools"]');
  const isSiblingAfterResult = await page.evaluate(() => {
    const res = document.getElementById('sim-full-result');
    const foot = document.querySelector('[data-t="simw-related-tools"]');
    return Boolean(res && foot && !res.contains(foot) && (res.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(isSiblingAfterResult, 'simulator footer sits after #sim-full-result').toBe(true);
  const simFoot = page.locator('[data-t="simw-related-tools"]');
  await expect(simFoot.locator('[data-t="simw-goto-duel"]')).toHaveAttribute('href', /a=38\.Franks\.3\.39-67-81-82&m=1/);
  await expect(simFoot.locator('a', { hasText: '单位 PK' })).toHaveCount(1);
  await expect(simFoot).not.toContainText('单位详情只带单位形态和文明');
  await expect(simFoot.locator('.simw-group-nav')).toHaveCount(0);

  // 模拟器库曼精锐钦察：issue 2246 退路
  await openRoute(page, '/simulator?u=1260&civ=Cumans&age=4', '[data-t="simw-related-tools"]');
  await expect(page.locator('[data-t="simw-duel-unsupported"]')).toContainText('单位 PK 无法完整接收当前方案，请重新选择。');
  await expect(page.locator('[data-t="simw-goto-duel"]')).toHaveCount(0);
  await expect(page.locator('[data-t="simw-related-tools"] a', { hasText: '单位 PK（默认条件）' })).toHaveAttribute('href', /#\/duel$/);

  // 训练总价无效文明 & 多人施工无效建筑
  await openRoute(page, '/production?mode=train-total&civ=NoSuchCiv&age=3', '[data-testid="train-total-page"] .tool-foot');
  await expect(page.locator('.tool-foot')).toContainText('当前文明无效，不能打开文明详情。');
  await openRoute(page, '/construction?cv=1&civ=Britons&age=2&techs=&builders=2&baseline=1&tc=1&task=&walk=3&farm=0&building=99999', '[data-testid="construction-page"] .tool-foot');
  await expect(page.locator('.tool-foot nav.tool-related')).toHaveCount(0);
  const conSrc = page.locator('.tool-foot a', { hasText: '公开多人施工规则' });
  await expect(conSrc).toHaveAttribute('target', '_blank');
  await expect(conSrc).toHaveAttribute('aria-label', '公开多人施工规则（算法依据，外链）');
});

test('eco-payoff & construction eager above-the-fold icons stay bounded while dropdown options stay lazy (issue 2618)', async ({ page }) => {
  await openRoute(page, '/eco-payoff', '[data-testid="eco-lead"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const ecoStats = await page.evaluate(() => {
    const eagerImgs = [...document.querySelectorAll<HTMLImageElement>('img.uico[loading="eager"], img.ico[loading="eager"]')];
    const leadIcon = document.querySelector<HTMLImageElement>('.eco-identity-main img.uico');
    return {
      eagerCount: eagerImgs.length,
      allSquare: eagerImgs.every((img) => Number(img.getAttribute('width')) > 0 && img.getAttribute('width') === img.getAttribute('height')),
      leadLoading: leadIcon?.getAttribute('loading'),
      leadPriority: leadIcon?.getAttribute('fetchpriority'),
      triggerLoading: document.querySelector<HTMLImageElement>('#eco-civ img.ico')?.getAttribute('loading'),
    };
  });
  expect(ecoStats.eagerCount).toBeGreaterThan(0);
  expect(ecoStats.eagerCount).toBeLessThanOrEqual(14);
  expect(ecoStats.allSquare).toBe(true);
  expect(ecoStats.leadLoading).toBe('eager');
  expect(ecoStats.leadPriority).toBe('high');
  expect(ecoStats.triggerLoading).toBe('eager');
  await page.locator('#eco-civ').click();
  await expect(page.locator('.cp-opt img.ico').first()).toHaveAttribute('loading', 'lazy');
  await page.keyboard.press('Escape');

  await openRoute(page, '/construction', '#construction-result-title', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const conStats = await page.evaluate(() => {
    const eagerImgs = [...document.querySelectorAll<HTMLImageElement>('img.uico[loading="eager"], img.ico[loading="eager"]')];
    const leadIcon = document.querySelector<HTMLImageElement>('.con-identity-main img.uico');
    return {
      eagerCount: eagerImgs.length,
      allSquare: eagerImgs.every((img) => Number(img.getAttribute('width')) > 0 && img.getAttribute('width') === img.getAttribute('height')),
      leadLoading: leadIcon?.getAttribute('loading'),
      leadPriority: leadIcon?.getAttribute('fetchpriority'),
      triggerLoading: document.querySelector<HTMLImageElement>('#construction-civ img.ico')?.getAttribute('loading'),
    };
  });
  expect(conStats.eagerCount).toBeGreaterThan(0);
  expect(conStats.eagerCount).toBeLessThanOrEqual(9);
  expect(conStats.allSquare).toBe(true);
  expect(conStats.leadLoading).toBe('eager');
  expect(conStats.leadPriority).toBe('high');
  expect(conStats.triggerLoading).toBe('eager');
  await page.locator('#construction-civ').click();
  await expect(page.locator('.cp-opt img.ico').first()).toHaveAttribute('loading', 'lazy');
});
