import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test, watchPageErrors, type Page } from './fixtures';

const customTab = (page: Page) => page.getByRole('tab', { name: /自由推演/ });
const compareTab = (page: Page) => page.getByRole('tab', { name: /方案对比/ });

const invertSigned = (s: string) => {
  const t = s.trim();
  if (t === '0' || t === '持平' || t === '—' || t === '目标时代不同') return t;
  return t
    .replace(/B 早 /g, '__E__')
    .replace(/B 晚 /g, 'B 早 ')
    .replace(/__E__/g, 'B 晚 ')
    .replace(/B 多 /g, '__M__')
    .replace(/B 少 /g, 'B 多 ')
    .replace(/__M__/g, 'B 少 ')
    .replace(/B ([+-])(?=[\d,])/g, (_, m: string) => `B ${m === '+' ? '-' : '+'}`);
};

test('纯双侧自由推演方案对比：零预设条、卡头深度编辑、切回清孤立 v、骚扰基线与旧经典 A/B 降级', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox?v=1&civ=Saracens&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:1', {
    ready: '.cbo-result',
    viewport: { width: 1280, height: 900 },
  });

  // 自由推演页头 3 动作，进入方案对比无预设条、无口径提示、卡头合并深度编辑
  await expect(page.locator('.cbo-actions button')).toHaveCount(3);
  await page.getByTestId('cbo-lock-ab').click();
  await expect(page).toHaveURL(/mode=ab/);
  await expect(compareTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('sbx-macro-presets')).toHaveCount(0);
  await expect(page.getByTestId('sbx-a-kind-preset')).toHaveCount(0);
  await expect(page.getByTestId('sbx-cmp-basis-bar')).toHaveCount(0);
  await expect(page.getByTestId('sbx-deep-edit-a')).toBeVisible();
  await expect(page.getByTestId('sbx-deep-edit-b')).toBeVisible();
  await expect(page.getByTestId('sbx-reset-b')).toBeDisabled();

  // B 切文明/TC，卡头深编跳自由推演省略 mode=custom，重置 B = A
  await pickCiv(page, '#sbx-b-civ', 'Franks');
  await page.locator('[data-testid="sbx-b-tc-group"] [data-tc-opt="2"]').click();
  await expect(page.getByTestId('sbx-side-b')).toContainText('2TC');
  await expect(page.getByTestId('sbx-reset-b')).toBeEnabled();

  await page.getByTestId('sbx-deep-edit-b').click();
  await expect(customTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => [hashParams(page.url()).get('mode'), hashParams(page.url()).get('civ')]).toEqual([null, 'Franks']);
  await page.goBack();
  await expect(page.getByTestId('sbx-side-a')).toBeVisible();

  await page.getByTestId('sbx-reset-b').click();
  await expect(page.getByTestId('sbx-reset-b')).toBeDisabled();

  // 从空草稿 mode=ab 切回自由推演时同步剥离孤立 v=1，不误触空草稿自动求解
  await openHash('/sandbox?mode=ab&v=1&b_civ=Mayans', { ready: '[data-testid="sandbox-ab-workbench"]', viewport: { width: 1280, height: 900 } });
  await customTab(page).click();
  await expect.poll(() => [hashParams(page.url()).get('mode'), hashParams(page.url()).get('v'), hashParams(page.url()).get('b_civ')]).toEqual([null, null, null]);
  await expect(page.locator('.cbo-result')).toHaveCount(0);

  // 骚扰一键对照无骚扰基线：B 自动落入骚扰预设态，精简表含「外部骚扰停工」行
  await openHash('/sandbox?v=1&civ=Generic&bld=101:2&prod=83:109:1&ev=rs:630:w:4:30', { ready: '[data-testid="harass-compare-baseline"]' });
  await page.getByTestId('harass-compare-baseline').click();
  await expect(page).toHaveURL(/mode=ab/);
  await expect(page.locator('[data-testid="sbx-b-slot4"] [data-harass-preset="scout-wood-1030"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="sbx-compare-table"] [data-cmp-row="harassment"]')).toContainText('外部骚扰停工');

  // 旧经典 A/B URL 优雅降级：单条 sbx-decode-notices、零外层 bo-legacy-notice、清洗 bo/b_kind/b_bo 且保留双方环境
  await openHash('/sandbox?mode=ab&v=1&bo=drush-fc&b_civ=Mayans', { ready: '[data-testid="sbx-decode-notices"]', viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/#\/sandbox\?mode=ab&v=1&b_civ=Mayans$/);
  await expect(page.getByTestId('sbx-decode-notices')).toContainText('经典开局预设已下线，已保留双方环境参数并转为自由推演对比。');
  await expect(page.getByTestId('bo-legacy-notice')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await openHash('/sandbox?mode=ab&b_kind=preset&b_bo=scouts-18', { ready: '[data-testid="sbx-decode-notices"]' });
  await expect(page.getByTestId('sbx-decode-notices')).toContainText('经典开局预设已下线，已保留双方环境参数并转为自由推演对比。');
  await expect(page.getByTestId('bo-legacy-notice')).toHaveCount(0);

  // 旧自定义高级参数降级 + 手动操作清锁 + 复制对比链接 + SPA 二次跳转再次锁存
  const legacyUrl = '/sandbox?mode=ab&v=1&civ=Franks&mkt=c:fm.s.s.5&ov=fv:23,hb:4,ps:dark.12-6-2-0&b_ev=rs:600:w:2:30';
  await openHash(legacyUrl, { ready: '[data-testid="sbx-decode-notices"]', viewport: { width: 1280, height: 900 } });
  await expect.poll(() => page.url()).not.toMatch(/mkt=c|hb:|ps:|rs%3A600|rs:600/);
  expect(page.url()).toContain('fv%3A23');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByTestId('sbx-swap').click();
  await expect(page.getByTestId('sbx-decode-notices')).toHaveCount(0);
  await page.getByTestId('sbx-copy-ab').click();
  await expect(page.getByTestId('sbx-share-status')).toBeVisible();

  await page.evaluate((u) => {
    window.location.hash = `#${u}`;
  }, legacyUrl);
  await expect(page.getByTestId('sbx-decode-notices')).toBeVisible();
});

test('方案对比首屏 4 KPI、单侧延展同步、双线趋势图、6-8 行表交换反对称、冷载与 360px 移动卡', async ({ browser, page, openHash }) => {
  test.setTimeout(120_000);
  // 空参数 ?mode=ab 直入双侧默认自由推演，4 KPI 完整落于 1280x900 首屏内
  await openHash('/sandbox?mode=ab', { ready: '[data-testid="sbx-kpi-grid"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('sbx-macro-presets')).toHaveCount(0);
  const kpiBottom = await page.getByTestId('sbx-kpi-grid').evaluate((el) => el.getBoundingClientRect().bottom);
  expect(kpiBottom).toBeLessThanOrEqual(900);

  // 单侧开启 20:00 延展 -> 弹出单侧同步按钮（无经典来源提示）-> 一键同步双侧
  await page.locator('[data-testid="sbx-a-horizon-group"] [data-horizon-opt="20"]').click();
  await expect(page.getByTestId('sbx-macro-single-hint')).toBeVisible();
  await expect(page.getByTestId('sbx-macro-single-hint')).not.toContainText('仅自由推演方案支持延展推演');
  await page.getByTestId('sbx-macro-sync-both').click();
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });

  // 双侧自定义方案（法兰克 1TC 2骑士 vs 3TC 产民，至 25:00）
  await openHash(
    '/sandbox?mode=ab&v=1&civ=Franks&bld=101:2&tech=14,202&prod=83:109:1,38:101:2&hz=25&b_bld=109:2&b_prod=83:109:3',
    { ready: '[data-testid="sbx-macro-section"]', viewport: { width: 1280, height: 900 } },
  );
  await expect(page.getByTestId('sbx-side-a')).toContainText('法兰克 · 1TC 2骑士');
  await expect(page.getByTestId('sbx-side-b')).toContainText('法兰克 · 3TC 产民');
  const grossStatus = await page.getByTestId('sbx-cross-gross').getAttribute('data-status');
  const netStatus = await page.getByTestId('sbx-cross-net').getAttribute('data-status');
  expect(grossStatus === 'crossed' || netStatus === 'crossed').toBe(true);

  const cmpTable = page.getByTestId('sbx-compare-table');
  const rowCount = await cmpTable.locator('tbody tr').count();
  expect(rowCount).toBeGreaterThanOrEqual(6);
  expect(rowCount).toBeLessThanOrEqual(8);

  for (const view of ['vils', 'netEco', 'gathered'] as const) {
    await page.locator(`[data-trend-view="${view}"]`).click();
    await expect(page.locator(`[data-trend-view="${view}"]`)).toHaveAttribute('aria-checked', 'true');
  }
  await page.locator('[data-window-sec="960"]').click();
  await expect(page.getByTestId('sbx-cmp-sync-clock')).toContainText('16:00');
  await page.locator('[data-window-sec="1500"]').click();
  await expect(page.getByTestId('sbx-cmp-sync-clock')).toContainText('25:00');

  // 交换 A/B：精简对照表全行严格反对称变号
  const diffsBefore = await cmpTable.locator('tbody tr td:last-child').allTextContents();
  await page.getByTestId('sbx-swap').click();
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  const diffsAfter = await cmpTable.locator('tbody tr td:last-child').allTextContents();
  expect(diffsAfter).toHaveLength(diffsBefore.length);
  for (let i = 0; i < diffsBefore.length; i++) expect(diffsAfter[i]!.trim()).toBe(invertSigned(diffsBefore[i]!));

  // 冷载分享 URL 复现一致
  const shareUrl = page.url();
  const freshCtx = await browser.newContext();
  const freshPage = await freshCtx.newPage();
  const assertFresh1 = watchPageErrors(freshPage);
  await freshPage.goto(shareUrl);
  await expect(freshPage.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  expect((await freshPage.locator('[data-testid="sbx-compare-table"] tbody tr td:last-child').allTextContents()).map((s) => s.trim())).toEqual(
    diffsAfter.map((s) => s.trim()),
  );
  assertFresh1();
  await freshCtx.close();

  // 截断 B 至 16:00 -> 双侧截齐披露；手机 360px 移动对照卡零溢出、零重复深度编辑按钮
  await page.locator('[data-testid="sbx-b-horizon-group"] [data-horizon-opt="16"]').click();
  await expect(page.getByTestId('sbx-macro-mismatch')).toBeVisible();

  await page.setViewportSize({ width: 360, height: 800 });
  await expect(page.getByTestId('sbx-compare-cards')).toBeVisible();
  await expect(page.getByTestId('sbx-deep-edit-a')).toBeHidden();
  await expect(page.getByTestId('sbx-a-mobile-toggle')).toBeVisible();
  await page.getByTestId('sbx-a-mobile-toggle').click();
  await expect(page.getByTestId('sbx-a-mobile-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '[data-testid="sandbox-ab-workbench"]');

  await openHash('/builds?mode=custom&v=1&civ=Cumans&age=2&bld=109%3A1&prod=83%3A109%3A2&hz=20', { ready: '[data-testid="cbo-horizon-snap"]' });
  await expect(page).toHaveURL(/#\/sandbox\?v=1&civ=Cumans/);
  await expect(page.getByTestId('cbo-horizon-snap')).toContainText('20:00');
});

test('沙盘送入单位 PK（#1959）：僧侣剥离、混编调序、直达 #/duel 战果、冷载复现与 Generic 阻断补选', async ({ browser, page, openHash }) => {
  test.setTimeout(120_000);
  const abUrl =
    '/sandbox?mode=ab&v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25' +
    '&b_civ=Britons&b_bld=87:2,12:1&b_prod=83:109:1,24:87:2,358:12:1&b_hz=25';
  await openHash(abUrl, { ready: '[data-testid="sbx-macro-section"]', viewport: { width: 1280, height: 900 } });

  await page.locator('[data-slot="macro-timebar-actions"] [data-testid="sbx-macro-duel-btn"]').click();
  const modal = page.getByTestId('sde-modal');
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('混编实战（m=mix）');
  await expect(modal.getByTestId('sde-rows-a')).not.toContainText('僧侣');
  await expect(modal.getByTestId('sde-omissions')).toContainText('僧侣');

  // 交换 B 方前后排行序（358 -> 24）
  const rowsB = modal.locator('[data-testid="sde-rows-b"] > li');
  await expect(rowsB.nth(0)).toHaveAttribute('data-unit-id', '358');
  await modal.getByTestId('sde-move-up-b-24').click();
  await expect(rowsB.nth(0)).toHaveAttribute('data-unit-id', '24');

  const goLink = modal.getByTestId('sde-go-duel');
  await goLink.click();
  await expect(page).toHaveURL(/#\/duel\?m=mix&/);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="mixed-data-mismatch"]')).toHaveCount(0);
  const mb = JSON.parse(new URLSearchParams(page.url().split('?')[1]).get('mb')!) as { rows: { uid: string }[] };
  expect(mb.rows.map((r) => r.uid)).toEqual(['24', '358']);

  // 冷载复现 + 后退返回沙盘
  const freshCtx = await browser.newContext();
  const freshPage = await freshCtx.newPage();
  const assertFresh2 = watchPageErrors(freshPage);
  await freshPage.goto(page.url());
  await expect(freshPage.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  assertFresh2();
  await freshCtx.close();

  await page.goBack();
  await expect(page).toHaveURL(/#\/sandbox\?mode=ab/);

  // 自由推演通用文明：首帧阻断待补选文明、侦察开关禁用且无 null
  await openHash('/sandbox?v=1&age=2&bld=87:1&prod=83:109:1,4:87:1', { ready: '[data-testid="cbo-steady-duel-btn"]' });
  await page.getByTestId('cbo-steady-duel-btn').click();
  await expect(modal).toBeVisible({ timeout: 20_000 });
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('待补全后可验算');
  await expect(modal.getByTestId('sde-go-duel')).toBeDisabled();
  await expect(modal.locator('#sde-include-scout')).toBeDisabled();
  await expect(modal.locator('.sde-scout-toggle')).not.toContainText('null');
  await expectNoHorizontalOverflow(page);
});
