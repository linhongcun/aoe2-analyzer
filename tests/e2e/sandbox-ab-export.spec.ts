import { expect, expectNoHorizontalOverflow, test, watchPageErrors, type Page } from './fixtures';

const customTab = (page: Page) => page.getByRole('tab', { name: /自由推演/ });
const compareTab = (page: Page) => page.getByRole('tab', { name: /方案对比/ });

const invertSigned = (s: string) => {
  const t = s.trim();
  if (t === '0' || t === '当刻实时' || t === '持平' || t === '—') return t;
  return t.replace(/^([+-])(?=\d)/, (_, m) => (m === '+' ? '-' : '+'));
};

test('本地收藏 CRUD、同名冲突二选一、7 组 A/B 对照、交换 A/B 与骚扰无扰基线对照', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox?mode=custom&v=1&civ=Saracens&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:1', {
    ready: '.cbo-result',
    viewport: { width: 1280, height: 900 },
  });

  // 自由推演结果页头精简为 3 动作（去对比 / 复制链接 / 送入单位 PK，无保存方案按钮）
  await expect(page.locator('.cbo-actions button')).toHaveCount(3);
  await expect(page.getByRole('button', { name: '保存方案' })).toHaveCount(0);
  await page.getByTestId('cbo-lock-ab').click();
  await expect(page).toHaveURL(/mode=ab/);
  await expect(compareTab(page)).toHaveAttribute('aria-selected', 'true');

  // 方案对比过渡工作台经「保存 B」验既有本地收藏 CRUD 与同名冲突二选一
  await page.getByTestId('sbx-save-b').click();
  await page.locator('#cbo-save-input').fill('萨拉森 卖石抢城');
  await page.getByRole('button', { name: '确认保存' }).click();
  await expect(page.locator('.cbo-saved-card')).toHaveCount(1);

  // 同名冲突 -> 另存为 (2)
  await page.getByTestId('sbx-save-b').click();
  await page.locator('#cbo-save-input').fill('萨拉森 卖石抢城');
  await page.getByRole('button', { name: '确认保存' }).click();
  await expect(page.locator('.cbo-conflict-bar')).toContainText('已存在同名方案');
  await page.getByRole('button', { name: '另存为「萨拉森 卖石抢城 (2)」' }).click();
  await expect(page.locator('.cbo-saved-card')).toHaveCount(2);

  await page.reload();
  await expect(page.locator('.cbo-saved-card')).toHaveCount(2);

  // 复制、改名、删除与 7 组对照 + 交换 A/B
  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '复制' }).click();
  await expect(page.locator('.cbo-saved-card')).toHaveCount(3);
  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '改名' }).click();
  await page.locator('.cbo-rename-box input').fill('萨拉森 对照副本');
  await page.getByRole('button', { name: '保存名称' }).click();
  await expect(page.locator('.cbo-saved-card').first()).toContainText('萨拉森 对照副本');
  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '删除' }).click();
  await expect(page.locator('.cbo-saved-card')).toHaveCount(2);

  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '设为 A' }).click();
  await expect(page.locator('.cbo-cmp-table')).toContainText('1. 各时代到达时间');
  await expect(page.locator('.cbo-cmp-table')).toContainText('7. 落地分民配比');
  const beforeHeaderA = await page.locator('.cbo-cmp-table thead th').nth(1).innerText();
  await page.getByTestId('sbx-swap').click();
  expect(await page.locator('.cbo-cmp-table thead th').nth(2).innerText()).toContain(beforeHeaderA.replace('方案 A · ', ''));

  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '载入' }).click();
  await expect(customTab(page)).toHaveAttribute('aria-selected', 'true');

  // 骚扰一键对照无骚扰基线
  await openHash('/sandbox?bo=fast-castle-boom&ev=rs:630:w:4:30', { ready: '[data-testid="harass-compare-baseline"]' });
  await page.getByTestId('harass-compare-baseline').click();
  await expect(page).toHaveURL(/mode=ab/);
  await expect(page.getByTestId('sbx-exp-badge')).toHaveAttribute('data-status', 'single');
  await expect(page.getByTestId('sbx-kpi-third')).toContainText('骚扰停工总工时');
});

test('宏观纵深（#1955）：双预设、双交叉卡片、3 视角 SVG、交换严格反对称、冷载回放与库曼封建 2TC', async ({ browser, page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/sandbox?mode=ab', { ready: '[data-testid="sbx-macro-presets"]', viewport: { width: 1280, height: 900 } });
  await page.locator('[data-macro-preset="castle-1tc-knights-vs-3tc-boom"]').click();
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  const grossStatus = await page.getByTestId('sbx-cross-gross').getAttribute('data-status');
  const netStatus = await page.getByTestId('sbx-cross-net').getAttribute('data-status');
  expect(grossStatus === 'crossed' || netStatus === 'crossed').toBe(true);

  for (const view of ['vils', 'netEco', 'gathered'] as const) {
    await page.locator(`[data-trend-view="${view}"]`).click();
    await expect(page.locator(`[data-trend-view="${view}"]`)).toHaveAttribute('aria-checked', 'true');
  }
  await page.locator('[data-window-sec="960"]').click();
  await expect(page.getByTestId('sbx-macro-ledger-table')).toContainText('16:00');
  await page.locator('[data-window-sec="1500"]').click();
  await expect(page.getByTestId('sbx-macro-ledger-table')).toContainText('25:00');

  // 交换 A/B：差值行严格反对称变号
  const diffsBefore = await page.locator('[data-testid="sbx-macro-ledger-table"] tbody tr td:last-child').allTextContents();
  await page.getByTestId('sbx-swap').click();
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  const diffsAfter = await page.locator('[data-testid="sbx-macro-ledger-table"] tbody tr td:last-child').allTextContents();
  expect(diffsAfter).toHaveLength(diffsBefore.length);
  for (let i = 0; i < diffsBefore.length; i++) expect(diffsAfter[i]!.trim()).toBe(invertSigned(diffsBefore[i]!));

  // 冷载分享 URL 复现一致
  const shareUrl = page.url();
  const freshCtx = await browser.newContext();
  const freshPage = await freshCtx.newPage();
  const assertFresh1 = watchPageErrors(freshPage);
  await freshPage.goto(shareUrl);
  await expect(freshPage.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });
  expect((await freshPage.locator('[data-testid="sbx-macro-ledger-table"] tbody tr td:last-child').allTextContents()).map((s) => s.trim())).toEqual(
    diffsAfter.map((s) => s.trim()),
  );
  assertFresh1();
  await freshCtx.close();

  // 截断 B 至 16:00 -> 双侧截齐披露；切库曼 2TC 预设；历史 #/builds 旧链还原
  await page.locator('[data-testid="sbx-b-horizon-group"] [data-horizon-opt="16"]').click();
  await expect(page.getByTestId('sbx-macro-mismatch')).toBeVisible();
  await page.locator('[data-macro-preset="cumans-feudal-2tc-vs-1tc-scouts"]').click();
  await expect(page.getByTestId('sbx-macro-ledger-table')).toContainText('2 TC');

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
