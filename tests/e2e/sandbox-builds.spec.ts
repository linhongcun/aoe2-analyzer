import { activateSandboxChart, ensureSandboxSummaryOpen, expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test } from './fixtures';

test('沙盘单一自由推演直达、零模式切换栏、顶部文明/地图环境条、页底折叠说明与文明详情直达', async ({ page, openHash }) => {
  await openHash('/sandbox', { ready: '.cbo-layout', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { name: '沙盘', exact: true })).toBeVisible();
  await expect(page.locator('.bo-catalog-lede')).toHaveText('选好文明与地图，按目标自由推演开局流程与经济曲线。');
  await expect(page.getByRole('tablist')).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(0);
  await expect(page.locator('.sbx-preset-row')).toHaveCount(0);
  await expect(page.getByTestId('build-map-env-bar')).toBeVisible();

  const footer = page.getByTestId('sandbox-science-footer');
  await expect(footer).not.toHaveAttribute('open', '');
  await footer.locator('summary').click();
  await expect(footer).toHaveAttribute('open', '');
  await expect(footer).toContainText('固定游戏数据：');
  await expect(footer).toContainText('模拟边界：');

  await pickCiv(page, '#bociv', 'Franks');
  await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Franks');
  await expect(page.locator('.bo-civ-summary')).toBeVisible();
  await expect(page.getByRole('link', { name: '查看法兰克详情' })).toHaveAttribute('href', '#/civ/Franks');
  await page.getByRole('button', { name: '清除当前文明，恢复通用预览' }).click();
  await expect.poll(() => hashParams(page.url()).get('civ')).toBeNull();

  // 文明详情「沙盘推演」直达自动携带 civ
  await openHash('/civ/Franks', { ready: '#detail h1' });
  await expect(page.getByTestId('civ-tool-builds')).toContainText('沙盘推演');
  await page.getByTestId('civ-tool-builds').click();
  await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Franks');
});

test('旧经典与 mode=ab 链接优雅降级：清洗 URL、唯一提示条、保留方案 A、跨 SPA 清零与 S8/S9 回归', async ({ page, openHash }) => {
  // 1. 旧 ?bo= + 合法 civ & map -> 保留环境并提示
  await openHash('/sandbox?bo=scouts-18&civ=Franks&map=arabia', { ready: '[data-testid="bo-legacy-notice"]', viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/#\/sandbox\?civ=Franks&map=arabia$/);
  await expect(page.getByTestId('bo-legacy-notice')).toContainText('经典开局预设已下线，已保留文明与地图环境并进入自由推演。');
  await expect(page.locator('.cbo-layout')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // 跨 SPA 路由跳转至正常自由推演分享链接后，旧降级提示立即消失不泄漏
  await page.evaluate(() => {
    window.location.hash = '#/sandbox?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1';
  });
  await expect(page.locator('.cbo-result')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('bo-legacy-notice')).toHaveCount(0);

  // 2. /builds?bo=...&view=practice -> 清洗至 #/sandbox + 默认降级提示
  await openHash('/builds?bo=fast-castle-boom&view=practice', { ready: '[data-testid="bo-legacy-notice"]', viewport: { width: 390, height: 844 } });
  await expect(page).toHaveURL(/#\/sandbox$/);
  await expect(page.getByTestId('bo-legacy-notice')).toContainText('经典开局预设已下线，已为您进入自由推演。');
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '#builds');

  // 3. ?mode=templates&bo=drush-fc -> 清洗 mode 与 bo 至 #/sandbox
  await openHash('/sandbox?mode=templates&bo=drush-fc', { ready: '[data-testid="bo-legacy-notice"]' });
  await expect(page).toHaveURL(/#\/sandbox$/);
  await expect(page.getByTestId('bo-legacy-notice')).toContainText('经典开局预设已下线，已为您进入自由推演。');

  // 4. 旧 mode=ab 携带有效方案 A（含默认 age=3 规范省略）-> 剥离 mode/b_*，自动求解且持久保留唯一提示条
  await openHash('/sandbox?mode=ab&v=1&civ=Franks&age=3&bld=101:2&prod=83:109:1,38:101:2&b_civ=Mayans&b_bld=109:2', {
    ready: '.cbo-result',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect
    .poll(() => [
      hashParams(page.url()).get('mode'),
      hashParams(page.url()).get('b_civ'),
      hashParams(page.url()).get('b_bld'),
      hashParams(page.url()).get('age'),
    ])
    .toEqual([null, null, null, null]);
  await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Franks');
  await expect(page.getByTestId('bo-legacy-notice')).toHaveText('方案对比功能已下线，已保留方案 A 配置并进入自由推演；如需对比多套方案，可打开两个标签页。');

  // 进入编辑态切换文明后旧降级提示立即消失
  await page.getByTestId('sbx-edit-config-btn').click();
  await pickCiv(page, '#bociv', 'Britons');
  await expect(page.getByTestId('bo-legacy-notice')).toHaveCount(0);

  // 5. 空目标 ?mode=ab&v=1&b_civ=Mayans 与混带经典 ?mode=ab&v=1&bo=drush-fc&b_civ=Mayans -> 清孤立 v 不误求解，单一提示零双横幅
  for (const dirtyRoute of ['/sandbox?mode=ab&v=1&b_civ=Mayans', '/sandbox?mode=ab&v=1&bo=drush-fc&b_civ=Mayans']) {
    await openHash(dirtyRoute, { ready: '[data-testid="bo-legacy-notice"]', viewport: { width: 1280, height: 900 } });
    await expect(page).toHaveURL(/#\/sandbox$/);
    await expect(page.getByTestId('bo-legacy-notice')).toHaveCount(1);
    await expect(page.getByTestId('bo-legacy-notice')).toHaveText('方案对比功能已下线，已为您进入自由推演；如需对比多套方案，可打开两个标签页。');
    await expect(page.locator('.cbo-result')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }

  // 6. S8 回归：未知 map 严格 Fail-Closed 阻断不自动求解，点击「改用通用」可恢复且保留可辨条件
  await openHash('/sandbox?map=unknown&v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2', {
    ready: '[data-testid="build-map-env-status"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('build-map-env-status')).toContainText('未找到这张地图');
  await expect(page.locator('.cbo-result')).toHaveCount(0);
  await page.getByTestId('build-map-env-status').getByRole('button', { name: '改用通用' }).click();
  await expect.poll(() => hashParams(page.url()).get('map')).toBeNull();

  // 7. S9 回归：空目标脏 herd 清洗后再手选 7 牛，合法 herd=cow 稳定保留不被回删
  await openHash('/sandbox?map=arena&herd=bad', { ready: '.cbo-layout', viewport: { width: 1280, height: 900 } });
  await expect.poll(() => hashParams(page.url()).get('herd')).toBeNull();
  await page.getByTestId('sbx-map-herd-cow').click();
  await expect.poll(() => hashParams(page.url()).get('herd')).toBe('cow');
});

test('自由推演代表文明机制实算无回归（魏 / 孟加拉 / 高棉 / 萨拉森 / 土耳其）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  const cases = [
    { query: 'v=1&civ=Wei&age=3&tech=202,14', assertText: '魏', civText: '魏' },
    { query: 'v=1&civ=Bengalis&age=3&bld=82:1&prod=83:109:1,1759:82:1', assertText: '时代赠村', civText: '孟加拉' },
    { query: 'v=1&civ=Khmer&age=3&bld=101:2&prod=83:109:1,38:101:2', assertText: '高棉', civText: '高棉' },
    { query: 'v=1&civ=Saracens&age=3&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:1', assertText: '费率 5%', civText: '萨拉森' },
    { query: 'v=1&civ=Turks&age=4&bld=87:1,49:1&tech=202,203&prod=83:109:1,5:87:1,36:49:1', assertText: '化学（土耳其到帝免费）', civText: '土耳其' },
  ] as const;

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const c of cases) {
    await openHash(`/sandbox?${c.query}`, { ready: '.cbo-result' });
    await expect(page.locator('#cbo-result-heading'), '等待本 case 新方案而非上一 hash 旧结果').toContainText(c.civText);
    await ensureSandboxSummaryOpen(page);
    await expect(page.locator('.cbo-result')).toContainText(c.assertText);
    await activateSandboxChart(page);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
});
