import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, pickCiv, test, watchPageErrors, type Page } from './fixtures';

const customTab = (page: Page) => page.getByRole('tab', { name: /自由推演/ });
const compareTab = (page: Page) => page.getByRole('tab', { name: /方案对比/ });

const invertSigned = (s: string) => {
  const t = s.trim();
  if (t === '0' || t === '持平' || t === '—' || t === '目标时代不同' || t === '口径不同不硬减') return t;
  return t
    .replace(/B 早 /g, '__E__')
    .replace(/B 晚 /g, 'B 早 ')
    .replace(/__E__/g, 'B 晚 ')
    .replace(/B 多 /g, '__M__')
    .replace(/B 少 /g, 'B 多 ')
    .replace(/__M__/g, 'B 少 ')
    .replace(/B ([+-])(?=[\d,])/g, (_, m: string) => `B ${m === '+' ? '-' : '+'}`);
};

test('方案对比（#2005）：零本地收藏、对称 A/B 卡、跨口径保护、骚扰基线、旧链降级与无水体拦截', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox?mode=custom&v=1&civ=Saracens&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:1', {
    ready: '.cbo-result',
    viewport: { width: 1280, height: 900 },
  });

  // AC-1：自由推演页头 3 动作，进入方案对比无本地收藏与默认起始环境折叠条
  await expect(page.locator('.cbo-actions button')).toHaveCount(3);
  await expect(page.getByRole('button', { name: '保存方案' })).toHaveCount(0);
  await page.getByTestId('cbo-lock-ab').click();
  await expect(page).toHaveURL(/mode=ab/);
  await expect(compareTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('sbx-env-fold')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/本地方案收藏|保存 B 到本地收藏|第 1 层|第 3 层|三层宏观账本/);
  await expect(page.getByTestId('sbx-reset-b')).toBeDisabled();

  // AC-2：A 切经典开局、B 保持自由推演 -> 跨口径提示条 + 口径不同不硬减；B 切文明/地图/TC，重置 B = A，深编跳自由推演
  await page.getByTestId('sbx-a-kind-preset').click();
  await expect(page.getByTestId('sbx-basis-a')).toHaveText('经典步骤实算');
  await expect(page.getByTestId('sbx-basis-b')).toHaveText('自由推演求解');
  await expect(page.getByTestId('sbx-cmp-basis-bar')).toBeVisible();
  await expect(page.locator('[data-testid="sbx-compare-table"] [data-cmp-row="villagers-split"]')).toContainText('口径不同不硬减');
  await expect(page.getByTestId('sbx-reset-b')).toBeEnabled();

  await pickCiv(page, '#sbx-b-civ', 'Franks');
  await page.locator('[data-testid="sbx-b-tc-group"] [data-tc-opt="2"]').click();
  await expect(page.getByTestId('sbx-side-b')).toContainText('2TC');

  await page.getByTestId('sbx-deep-edit-b').click();
  await expect(customTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/mode=custom.*civ=Franks/);
  await page.goBack();
  await expect(page.getByTestId('sbx-side-a')).toBeVisible();

  await page.getByTestId('sbx-reset-b').click();
  await expect(page.getByTestId('sbx-reset-b')).toBeDisabled();

  // 骚扰一键对照无骚扰基线：B 自动落入骚扰预设态，精简表含「外部骚扰停工」行
  await openHash('/sandbox?bo=fast-castle-boom&ev=rs:630:w:4:30', { ready: '[data-testid="harass-compare-baseline"]' });
  await page.getByTestId('harass-compare-baseline').click();
  await expect(page).toHaveURL(/mode=ab/);
  await expect(page.locator('[data-testid="sbx-b-slot4"] [data-harass-preset="scout-wood-1030"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="sbx-compare-table"] [data-cmp-row="harassment"]')).toContainText('外部骚扰停工');

  // AC-5：旧 URL 冷开与 SPA 跳转优雅降级（剥离 mkt=c/ov=hb,ps/b_ev 非预设，保留 fv:23，清洗 URL 且提示持久不闪灭）
  const legacyUrl = '/sandbox?mode=ab&v=1&civ=Franks&mkt=c:fm.s.s.5&ov=fv:23,hb:4,ps:dark.12-6-2-0&b_ev=rs:600:w:2:30';
  await openHash(legacyUrl, { ready: '[data-testid="sbx-decode-notices"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('sbx-decode-notices')).toBeVisible();
  await expect.poll(() => page.url()).not.toMatch(/mkt=c|hb:|ps:|rs%3A600|rs:600/);
  expect(page.url()).toContain('fv%3A23');
  await expect(page.getByTestId('sbx-decode-notices')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // 手动操作后清锁提示 + 复制对比链接按钮可用 + SPA 内二次跳转旧链再次锁存提示
  await page.getByTestId('sbx-swap').click();
  await expect(page.getByTestId('sbx-decode-notices')).toHaveCount(0);
  await page.getByTestId('sbx-copy-ab').click();
  await expect(page.getByTestId('sbx-share-status')).toBeVisible();

  await page.evaluate((u) => {
    window.location.hash = `#${u}`;
  }, legacyUrl);
  await expect(page.getByTestId('sbx-decode-notices')).toBeVisible();
  await expect.poll(() => page.url()).not.toMatch(/mkt=c|hb:|ps:|rs%3A600|rs:600/);
  await expect(page.getByTestId('sbx-decode-notices')).toBeVisible();

  // 无水体地图冲突拦截与一键恢复
  await openHash('/sandbox?mode=ab&v=1&bo=hybrid-fish-18&map=arena', { ready: '[data-testid="build-map-conflict-card"]' });
  await expect(page.getByRole('alert')).toHaveCount(1);
  await page.getByRole('button', { name: '切回通用标准陆图并载入' }).click();
  await expect(page.getByTestId('sbx-compare-table')).toBeVisible();
});

test('方案对比纵深趋势（#1955 / #2005）：2 示例、消歧短标签、6-8 行表同步、交换反对称、冷载与 360px 移动卡', async ({ browser, page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/sandbox?mode=ab', { ready: '[data-testid="sbx-macro-presets"]', viewport: { width: 1280, height: 900 } });
  // 默认主屏 4 KPI 底边 <= 900px
  const kpiBottom = await page.getByTestId('sbx-kpi-grid').evaluate((el) => el.getBoundingClientRect().bottom);
  expect(kpiBottom).toBeLessThanOrEqual(900);

  await page.locator('[data-macro-preset="castle-1tc-knights-vs-3tc-boom"]').click();
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('sbx-side-a')).toContainText('法兰克 · 1TC 2骑士');
  await expect(page.getByTestId('sbx-side-b')).toContainText('法兰克 · 3TC 产民');
  const grossStatus = await page.getByTestId('sbx-cross-gross').getAttribute('data-status');
  const netStatus = await page.getByTestId('sbx-cross-net').getAttribute('data-status');
  expect(grossStatus === 'crossed' || netStatus === 'crossed').toBe(true);

  const cmpTable = page.getByTestId('sbx-compare-table');
  const rowCount = await cmpTable.locator('tbody tr').count();
  expect(rowCount).toBeGreaterThanOrEqual(6);
  expect(rowCount).toBeLessThanOrEqual(8);
  await expect(page.locator('main')).not.toContainText(/第 1 层|第 3 层|三层宏观账本/);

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

  // 截断 B 至 16:00 -> 双侧截齐披露；切库曼 2TC 预设；历史 #/builds 旧链还原
  await page.locator('[data-testid="sbx-b-horizon-group"] [data-horizon-opt="16"]').click();
  await expect(page.getByTestId('sbx-macro-mismatch')).toBeVisible();
  await page.locator('[data-macro-preset="cumans-feudal-2tc-vs-1tc-scouts"]').click();
  await expect(cmpTable).toContainText('2 TC');

  // 手机 360px：双示例无裁切、3 键单行不折字、方案卡折叠可展开、移动对照卡可见零溢出零 .num.nw 折行
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(page.getByTestId('sbx-compare-cards')).toBeVisible();
  await expect(page.getByTestId('sbx-a-mobile-toggle')).toBeVisible();
  await page.getByTestId('sbx-a-mobile-toggle').click();
  await expect(page.getByTestId('sbx-a-mobile-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expectNoHorizontalOverflow(page);
  await expectNoWrappedNums(page, '[data-testid="sandbox-ab-workbench"]');

  await openHash('/builds?mode=custom&v=1&civ=Cumans&age=2&bld=109%3A1&prod=83%3A109%3A2&hz=20', { ready: '[data-testid="cbo-horizon-snap"]' });
  await expect(page).toHaveURL(/#\/sandbox\?mode=custom/);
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

  // 经典 maa-archers-18：Generic 首帧阻断、侦察开关禁用且无 null
  await openHash('/sandbox?bo=maa-archers-18', { ready: '[data-testid="tl-launch-duel"]' });
  await page.getByTestId('tl-launch-duel').click();
  await expect(modal).toBeVisible({ timeout: 20_000 });
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('待补全后可验算');
  await expect(modal.getByTestId('sde-go-duel')).toBeDisabled();
  await expect(modal.locator('#sde-include-scout')).toBeDisabled();
  await expect(modal.locator('.sde-scout-toggle')).not.toContainText('null');
  await expectNoHorizontalOverflow(page);
});
