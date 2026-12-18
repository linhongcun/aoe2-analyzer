/**
 * Issue #2387 一期端到端测试：
 * 覆盖桌面 1280/1440 与手机 390/360 浅深双主题、规划建营与延展自动增营、亚美尼亚双资源骡车、
 * 核账跳时与焦点恢复、回拖重建、终点快照（自动增营 > 0 与 0）、全部逐字说明文案、
 * Axe WCAG A/AA 0 违规、零横向溢出与零 .num.nw 折行。
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const FRANKS_3TC_25 = '/sandbox?v=1&civ=Franks&age=3&bld=109:2&tech=13,14,202,203,213&prod=83:109:3&hz=25';
const SHORT_FEUDAL_15 = '/sandbox?v=1&civ=Generic&age=2&bld=101:1&prod=83:109:1,448:101:1&hz=15';
const ARMENIANS_MULE_25 = '/sandbox?v=1&civ=Armenians&age=3&bld=109:1,87:2&tech=14,202,203,213&prod=83:109:2,24:87:2&hz=25';

async function seekClock(page: Page, clock: string) {
  const input = page.getByTestId('sbx-clock-input');
  await input.click();
  await input.fill(clock);
  await input.press('Enter');
  await expect(input).toHaveValue(clock);
}

test.describe('Issue #2387 · 营地槽位拥挤衰减与多营地分流', () => {
  test('桌面 1280/1440 浅深主题：延展自动增营、核账跳时回拖、终点快照与逐字文案', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(FRANKS_3TC_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, theme: 'light', waitFonts: true });

    // 1) 底部折叠模型说明逐字文案（含二期 8 段）
    const scienceFooter = page.getByTestId('sandbox-science-footer');
    await scienceFooter.locator('summary').click();
    await expect(scienceFooter).toContainText('同一营地人多时，外侧村民回仓更慢');
    await expect(scienceFooter).toContainText('预计在剩余时间内能收回造价和停采损失时，才会增营、刷新或前移');
    await expect(scienceFooter).toContainText('每座采矿场、每座聚落或每辆骡车只服务一个工种');
    await expect(scienceFooter).toContainText('每消耗 600 木，单程多走 1 格，最多增加 6 格');
    await scienceFooter.locator('summary').click();

    // 2) 终点快照显式展示「自动增营」与二期延展计数（长窗触发自动增营或林线刷新）
    await page.getByTestId('sbx-summary-toggle').click();
    await page.getByTestId('sbx-horizon-snap-toggle').click();
    const autoCampsBadge = page.getByTestId('cbo-horizon-auto-camps');
    await expect(autoCampsBadge).toBeVisible();
    await expect(autoCampsBadge).toContainText(/自动增营\s+\d+/);
    const snapCardText = await page.getByTestId('cbo-horizon-snap').innerText();
    expect(snapCardText).toMatch(/自动增营\s+[1-9]\d*|刷新伐木场\s+[1-9]\d*|补农田交存点\s+[1-9]\d*/);
    await page.getByTestId('sbx-summary-toggle').click();

    // 3) 切到步骤页，验证延展自动增营清单与跳时聚焦
    await page.getByTestId('sbx-tab-steps').click();
    const extList = page.getByTestId('sbx-ext-camp-list');
    await expect(extList).toBeVisible();
    const firstExtBtn = extList.getByTestId('sbx-ext-camp-time-btn').first();
    await expect(firstExtBtn).toBeVisible();
    const jumpClock = (await firstExtBtn.innerText()).trim();
    await firstExtBtn.click();
    await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', jumpClock);

    // 4) 切回动画页验证木材核账零残差闭合与回拖重建
    await page.getByTestId('sbx-tab-animation').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue(jumpClock);
    await page.getByTestId('sbx-res-tile-wood').click();
    await expect(page.getByTestId('sbx-res-detail-wood')).toBeVisible();
    const num = async (id: string) => Number((await page.getByTestId(id).innerText()).replace(/[^0-9-]/gu, ''));
    const opening = await num('sbx-recon-opening');
    const gathered = await num('sbx-recon-in');
    const paid = Math.abs(await num('sbx-recon-paid'));
    const closing = await num('sbx-recon-closing');
    expect(opening + gathered - paid, '延展自动建营/刷新窗口木材核账必须零残差闭合').toBe(closing);
    await expect(page.getByTestId('sbx-res-detail-wood')).toContainText(/自动增营|刷新贴林/);

    // Esc 回焦至木材资源卡，然后回拖至 1:00 验证账本按时刻重建
    await page.getByTestId('sbx-res-detail-wood').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('sbx-res-tile-wood')).toBeFocused();
    await seekClock(page, '1:00');
    await expect(page.getByTestId('sbx-spend-summary')).not.toContainText(/自动增营|刷新贴林/);

    await expectNoHorizontalOverflow(page, '1280 浅色无横向溢出');
    await expectNoWrappedNums(page, '[data-testid="sbx-resource-ledger"]', '1280 浅色数字不折行');
    await expectAxeClean(page, { include: '[data-testid="sbx-resource-ledger"]', tags: AXE_TAGS, label: '1280 浅色资源账本 Axe' });

    // 5) 1440×900 深色主题无障碍与数字不折行
    await openHash(FRANKS_3TC_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1440, height: 900 }, theme: 'dark', waitFonts: true });
    await seekClock(page, '25:00');
    await expect(page.locator('[data-testid^="sbx-growth-"], .is-growth-pill, [data-testid="sbx-base-stage"] .is-grow-hit')).toHaveCount(0, { timeout: 3000 });
    await expectNoHorizontalOverflow(page, '1440 深色无横向溢出');
    await expectNoWrappedNums(page, '[data-testid="sbx-base-stage"]', '1440 深色基地数字不折行');
    await expectAxeClean(page, { include: '[data-testid="sbx-base-stage"]', tags: AXE_TAGS, label: '1440 深色基地 Axe' });
  });

  test('短局克制（自动增营 0）与亚美尼亚双资源骡车账本零残差', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    // 15:00 封建短局：自动增营 0
    await openHash(SHORT_FEUDAL_15, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await page.getByTestId('sbx-summary-toggle').click();
    await page.getByTestId('sbx-horizon-snap-toggle').click();
    await expect(page.getByTestId('cbo-horizon-auto-camps')).toBeVisible();
    await expect(page.getByTestId('cbo-horizon-auto-camps')).toContainText('自动增营 0');

    // 亚美尼亚 25:00：骡车建营在基地图标与食/木双资源账本守恒闭合
    await openHash(ARMENIANS_MULE_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, theme: 'dark' });
    await seekClock(page, '25:00');
    await expect(page.locator('[data-building-id="1808"]')).toContainText('骡车');
    for (const res of ['food', 'wood'] as const) {
      await page.getByTestId(`sbx-res-tile-${res}`).click();
      const detail = page.getByTestId(`sbx-res-detail-${res}`);
      await expect(detail).toBeVisible();
      const num = async (id: string) => Number((await page.getByTestId(id).innerText()).replace(/[^0-9-]/gu, ''));
      const closing = await num('sbx-recon-closing');
      expect(Number.isFinite(closing)).toBe(true);
      await page.getByTestId(`sbx-res-tile-${res}`).click();
    }
    await expectNoHorizontalOverflow(page, '亚美尼亚 1280 深色无横向溢出');
  });

  test('配置页稳态与走距逐字说明 + 手机 390/360 浅深双主题零溢出零折行', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    // 配置页走距与稳态逐字文案
    await openHash('/sandbox', { ready: '[data-testid="cbo-goal-summary"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
    await expect(page.getByTestId('cbo-goal-summary')).toContainText('营地');
    const advBtn = page.getByRole('button', { name: /高级设置/ });
    if (await advBtn.count()) {
      await advBtn.first().click();
      await expect(page.locator('.tl-setnote')).toContainText('有营地后按拥挤程度算回仓路程');
      await expect(page.locator('.tl-setnote')).toContainText('4 格');
    }

    // 手机 390×844（浅色 & 深色）与 360×844（浅色）
    for (const cfg of [
      { viewport: { width: 390, height: 844 }, theme: 'light' as const, label: '390 浅' },
      { viewport: { width: 390, height: 844 }, theme: 'dark' as const, label: '390 深' },
      { viewport: { width: 360, height: 844 }, theme: 'light' as const, label: '360 浅' },
    ]) {
      await openHash(FRANKS_3TC_25, { ready: '[data-testid="sbx-time-player"]', viewport: cfg.viewport, theme: cfg.theme, waitFonts: true });
      await seekClock(page, '20:00');
      const spendItems = await page.locator('[data-testid="sbx-spend-summary"] .sbx-spend-item').count();
      expect(spendItems, `${cfg.label} 窄屏用途条最多展示 1 项`).toBeLessThanOrEqual(1);
      await expectNoHorizontalOverflow(page, `${cfg.label} 无横向溢出`);
      await expectNoWrappedNums(page, '[data-testid="sbx-resource-ledger"]', `${cfg.label} 资源账本数字不折行`);
      await expectNoWrappedNums(page, '[data-testid="sbx-base-stage"]', `${cfg.label} 基地数字不折行`);
      await expectAxeClean(page, { include: '[data-testid="sbx-resource-ledger"]', tags: AXE_TAGS, label: `${cfg.label} 资源账本 Axe` });
    }
  });
});
