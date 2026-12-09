import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test } from './fixtures';

test('沙盘默认直达自由推演、二模式切换、顶部文明/地图环境条、页底折叠说明与文明详情直达', async ({ page, openHash }) => {
  await openHash('/sandbox', { ready: '.cbo-layout', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { name: '沙盘', exact: true })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: /自由推演/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: /方案对比/ })).toHaveAttribute('aria-selected', 'false');
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(0);
  await expect(page.locator('.sbx-preset-row')).toHaveCount(0);
  await expect(page.getByTestId('build-map-env-bar')).toBeVisible();

  const footer = page.getByTestId('sandbox-science-footer');
  await expect(footer).not.toHaveAttribute('open', '');
  await footer.locator('summary').click();
  await expect(footer).toHaveAttribute('open', '');
  await expect(footer).toContainText('计算依据：');
  await expect(footer).toContainText('未包含内容：');

  await pickCiv(page, '#bociv', 'Franks');
  await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Franks');
  await expect(page.locator('.bo-civ-summary')).toBeVisible();
  await expect(page.getByRole('link', { name: '查看法兰克详情' })).toHaveAttribute('href', '#/civ/Franks');
  await page.getByRole('button', { name: '清除当前文明，恢复通用预览' }).click();
  await expect.poll(() => hashParams(page.url()).get('civ')).toBeNull();

  // 键盘漫游二模式栏（ArrowRight / ArrowLeft）
  const customTab = page.getByRole('tab', { name: /自由推演/ });
  const compareTab = page.getByRole('tab', { name: /方案对比/ });
  await customTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(compareTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('sandbox-ab-workbench')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(customTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.cbo-layout')).toBeVisible();

  // 文明详情「沙盘推演」直达自动携带 civ
  await openHash('/civ/Franks', { ready: '#detail h1' });
  await expect(page.getByTestId('civ-tool-builds')).toContainText('沙盘推演');
  await page.getByTestId('civ-tool-builds').click();
  await expect.poll(() => hashParams(page.url()).get('civ')).toBe('Franks');
});

test('旧经典开局链接优雅降级：清洗 URL、唯一提示条、保留文明/地图且跨 SPA 跳转不残留', async ({ page, openHash }) => {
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
});

test('自由推演代表文明机制实算无回归（魏 / 孟加拉 / 高棉 / 萨拉森 / 土耳其）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  const cases = [
    { query: 'v=1&civ=Wei&age=3&tech=202,14', assertText: '魏' },
    { query: 'v=1&civ=Bengalis&age=3&bld=82:1&prod=83:109:1,1759:82:1', assertText: '时代赠村' },
    { query: 'v=1&civ=Khmer&age=3&bld=101:2&prod=83:109:1,38:101:2', assertText: '高棉' },
    { query: 'v=1&civ=Saracens&age=3&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:1', assertText: '费率 5%' },
    { query: 'v=1&civ=Turks&age=4&bld=87:1,49:1&tech=202,203&prod=83:109:1,5:87:1,36:49:1', assertText: '化学（土耳其到帝免费）' },
  ] as const;

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const c of cases) {
    await openHash(`/sandbox?${c.query}`, { ready: '.cbo-result' });
    await expect(page.locator('.cbo-result')).toContainText(c.assertText);
    await expect(page.getByTestId('timeline-chart')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
});
