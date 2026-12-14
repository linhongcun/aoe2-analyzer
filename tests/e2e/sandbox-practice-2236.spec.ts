import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, hashParams, pickCiv, test } from './fixtures';
import {
  advancePracticeMs,
  cancelClearAndExpectPreserved,
  confirmCurrentStep,
  confirmThrough,
  expectClearDialogAxeZero,
  expectCurrentPracticeRowHighlight,
  expectPracticeNextLineHealthy,
  expectPracticeStep20NumericParts,
  expectPracticeStep42GuidanceParts,
  expectResultAxeZero,
  installFrozenPracticeClock,
  jumpPracticeMsWithoutWatchdogReset,
  setPracticeTenth,
  setSimulatedVisibility,
  startPractice,
  TOTAL_STEPS,
} from './sandboxPracticeHelpers';

const FRANKS_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const FRANKS_25_STEP43 = `${FRANKS_25}&step=43`;
test.describe('Issue #2236 · 沙盘当前方案可选计时跟练', () => {
  test('自愿开启前保持静默阅读，开启后独立面板、计时与预览分离', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await installFrozenPracticeClock(page);
    await openHash(FRANKS_25_STEP43, {
      ready: '[data-testid="sbx-practice-start"]',
      viewport: { width: 1280, height: 900 },
      theme: 'light',
    });

    await expect(page.getByTestId('sbx-practice-entry')).toContainText('手动计时，不连接游戏。进度仅保留在本页，刷新或离开即清空。');
    await expect(page.getByTestId('sbx-practice-panel')).toHaveCount(0);
    await expect(page.getByTestId('sbx-practice-confirm')).toHaveCount(0);
    await expect(page.locator('[data-testid^="sbx-practice-row-record-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="sbx-practice-row-current-"]')).toHaveCount(0);
    expect(hashParams(page).get('step')).toBe('43');
    await expect(page.locator('.cbo-copy')).toBeEnabled();
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeEnabled();
    await expectResultAxeZero(page, '跟练未启用浅色桌面');

    await page.getByTestId('sbx-practice-start').click();
    await expect(page.getByTestId('sbx-practice-panel')).toBeVisible();
    await expect(page.locator('#sbx-practice-heading')).toBeFocused();
    await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-practice-clock')).toHaveText('0:00');
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 0 / 46 步');
    await setPracticeTenth(page, 250, 1);
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 0 / 46 步');
    await expect(page.locator('.sbx-practice-current')).toContainText('第 1 步');
    await expect(page.locator('.sbx-practice-current')).toContainText('现在做');
    await expect(page.locator('.sbx-practice-current')).toContainText('本步分民');
    await expect(page.getByTestId('sbx-practice-previewbar')).toContainText('预览时间');
    expect(hashParams(page).get('step')).toBe('43');
    await expectResultAxeZero(page, '跟练开启浅色桌面');

    await applyTheme(page, 'dark');
    await expectResultAxeZero(page, '跟练开启深色桌面');
    await expectNoHorizontalOverflow(page, '桌面跟练开启无横向溢出');
    await expectNoWrappedNums(page, '.cbo-result', '桌面跟练数字不折行');

    await page.getByTestId('sbx-filter-key').click();
    await expect(page.getByTestId('sbx-practice-filtered-current')).toContainText('当前任务 · 第 1 步已隐藏');
    await page.getByRole('button', { name: '找到这一步' }).click();
    await expect(page.getByTestId('sbx-filter-all')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-step="0"] .tl-step')).toBeFocused();
    expect(hashParams(page).get('step')).toBe('43');

    await page.locator('.sbx-practice-preview-toggle').click();
    await page.getByTestId('sbx-btn-play').click();
    await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');
    await expect(page.locator('.sbx-practice-pause-note')).toContainText('播放预览时已暂停跟练。继续跟练会停下预览。');
    await page.getByTestId('sbx-practice-resume').click();
    await expect(page.locator('.sbx-practice-status')).toContainText('计时中');
    await expect(page.getByTestId('sbx-btn-play')).toContainText('播放');
  });

  test('第 11/12 同刻独立确认，第 20 步按 601.1 开始而非 626.1 点封计偏差', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await installFrozenPracticeClock(page);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 12);

    await confirmThrough(page, 10);
    await page.evaluate(() => window.scrollTo({ top: 1200, behavior: 'instant' }));
    await page.waitForTimeout(50);
    const panelTop = await page.locator('.sbx-practice-panel').evaluate((el) => el.getBoundingClientRect().top);
    expect(panelTop, '桌面高屏跟练面板须真正吸顶').toBeGreaterThanOrEqual(76);
    expect(panelTop, '桌面高屏跟练面板须真正吸顶').toBeLessThanOrEqual(80);
    await page.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>('[data-testid="sbx-practice-confirm"]');
      button?.click();
      button?.click();
    });
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 11 / 46 步');
    await page.getByTestId('sbx-practice-undo-latest').click();
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 10 / 46 步');
    await setPracticeTenth(page, 4509, 12);
    await confirmCurrentStep(page, 11);
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('第 11 步 · 已记 7:30.9');
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('较步骤开始早记 0.2 秒');
    await setPracticeTenth(page, 4511, 12);
    await confirmCurrentStep(page, 12);
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('第 12 步 · 已记 7:31.1');
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('与计划同刻');
    await expect(page.locator('[data-testid="sbx-practice-row-record-10"]')).toContainText('早记 0.2 秒');
    await expect(page.locator('[data-testid="sbx-practice-row-record-11"]')).toContainText('与计划同刻');

    for (let step = 13; step <= 19; step += 1) await confirmCurrentStep(page, step);
    await expect(page.locator('.sbx-practice-current')).toContainText('第 20 步');
    await expect(page.locator('.sbx-practice-current')).toContainText('2 项扣费 10:01.1');
    await expect(page.locator('.sbx-practice-current')).toContainText('点封建');
    await expect(page.locator('.sbx-practice-current')).toContainText('10:26.1');
    await expectPracticeNextLineHealthy(page, '桌面第 20 步');
    await expectPracticeStep20NumericParts(page);
    await setPracticeTenth(page, 6261, 12);
    await confirmCurrentStep(page, 20);
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('第 20 步 · 已记 10:26.1');
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('较步骤开始晚记 25 秒');
  });

  test('第 34/35 同刻步骤分轮得到早 2 秒、同刻与晚 2 秒且事件不代记', async ({ page, openHash }) => {
    test.setTimeout(150_000);
    await installFrozenPracticeClock(page);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 12);

    await confirmThrough(page, 33);
    await setPracticeTenth(page, 9792, 12);
    await confirmCurrentStep(page, 34);
    await confirmCurrentStep(page, 35);
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('第 35 步 · 已记 16:19.2');
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('较步骤开始早记 2 秒');
    await page.getByTestId('sbx-practice-undo-latest').click();

    await setPracticeTenth(page, 9812, 12);
    await confirmCurrentStep(page, 35);
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('第 35 步 · 已记 16:21.2');
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('与计划同刻');
    await page.getByTestId('sbx-practice-undo-latest').click();

    await setPracticeTenth(page, 9832, 12);
    await confirmCurrentStep(page, 35);
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('第 35 步 · 已记 16:23.2');
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('较步骤开始晚记 2 秒');
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 35 / 46 步');
  });

  test('第 23 步按 601.3 开始而非 620.9 实付计偏差', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await installFrozenPracticeClock(page);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 12);

    await confirmThrough(page, 22);
    await expect(page.locator('.sbx-practice-current')).toContainText('第 23 步');
    await expect(page.locator('.sbx-practice-current')).toContainText('起始木材 25');
    await expect(page.locator('.sbx-practice-current')).toContainText('扣费前 65');
    await expect(page.locator('.sbx-practice-current')).toContainText('扣费后 5');
    await expect(page.locator('.sbx-practice-current')).toContainText('实付');
    await expect(page.locator('.sbx-practice-current')).toContainText('10:20.9');
    await setPracticeTenth(page, 6209, 12);
    await confirmCurrentStep(page, 23);
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('第 23 步 · 已记 10:20.9');
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('较步骤开始晚记 19.6 秒');
  });

  test('暂停不走时、暂停可撤、倍速只影响后续，重置与退出取消保态且确认后可无死锁重开', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await installFrozenPracticeClock(page);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 1);

    await advancePracticeMs(page, 10_000);
    await confirmCurrentStep(page, 1);
    await expect(page.getByTestId('sbx-practice-clock')).toHaveText('0:10');
    await page.getByTestId('sbx-practice-pause').click();
    await advancePracticeMs(page, 30_000);
    await expect(page.getByTestId('sbx-practice-clock')).toHaveText('0:10');
    await expect(page.getByTestId('sbx-practice-confirm')).toBeDisabled();
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 1 / 46 步');

    await page.getByTestId('sbx-practice-undo-latest').click();
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 0 / 46 步');
    await expect(page.getByTestId('sbx-practice-latest-record')).toHaveCount(0);
    await page.getByTestId('sbx-practice-rate-4').click();
    await page.getByTestId('sbx-practice-resume').click();
    await advancePracticeMs(page, 2_500);
    await expect(page.getByTestId('sbx-practice-clock')).toHaveText('0:20');
    await confirmCurrentStep(page, 1);
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('较步骤开始晚记 20 秒');

    await page.getByTestId('sbx-practice-reset').click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('重置本轮跟练？');
    await expect(page.getByTestId('sbx-practice-clear-dialog')).toContainText('用时 0:20，已确认 1 / 46 步');
    await cancelClearAndExpectPreserved(page, '已确认 1 / 46 步');
    await page.getByTestId('sbx-practice-reset').click();
    await page.getByTestId('sbx-practice-clear-confirm').click();
    await expect(page.locator('.sbx-practice-status')).toContainText('待开始');
    await expect(page.getByTestId('sbx-practice-clock')).toHaveText('0:00');
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 0 / 46 步');
    await expect(page.getByTestId('sbx-practice-rate-1')).toBeDisabled();
    await expect(page.getByTestId('sbx-practice-confirm')).toHaveCount(0);
    await expect(page.getByTestId('sbx-practice-rate-1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.sbx-practice-pause-note')).toContainText('已重置。开始后从 0:00、1× 重新计时。');

    await page.getByTestId('sbx-practice-panel-start').click();
    await expect(page.getByTestId('sbx-practice-rate-1')).toBeEnabled();
    await confirmCurrentStep(page, 1);
    await page.getByTestId('sbx-practice-exit').click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('退出跟练？');
    await expect(page.getByTestId('sbx-practice-clear-dialog')).toContainText('本轮用时、记录和偏差都会清空，无法恢复。当前方案保留。');
    await cancelClearAndExpectPreserved(page, '已确认 1 / 46 步');
    await page.getByTestId('sbx-practice-exit').click();
    await page.getByTestId('sbx-practice-clear-confirm').click();
    await expect(page.getByTestId('sbx-practice-panel')).toHaveCount(0);
    await expect(page.getByTestId('sbx-practice-start')).toBeVisible();
    await page.getByTestId('sbx-practice-start').click();
    await expect(page.getByTestId('sbx-practice-panel')).toBeVisible();
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 0 / 46 步');
  });

  test('第 42/43 相邻补田单撤补记，44–46 同刻逐一确认、完成停表且撤销末步回暂停', async ({ page, openHash }) => {
    test.setTimeout(150_000);
    await installFrozenPracticeClock(page);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 12);

    await confirmThrough(page, 41);
    await expect(page.locator('.sbx-practice-current')).toContainText('食 10');
    await expect(page.locator('.sbx-practice-current')).toContainText('木 9');
    await expect(page.locator('.sbx-practice-current')).toContainText('金 15');
    await expect(page.locator('.sbx-practice-current')).toContainText('起始木材 285');
    await expect(page.locator('.sbx-practice-current')).toContainText('扣费后 225');
    await expectPracticeNextLineHealthy(page, '桌面第 42 步');
    await expectPracticeStep42GuidanceParts(page);
    await expectCurrentPracticeRowHighlight(page, '桌面第 42 步');
    await setPracticeTenth(page, 11_485, 12);
    await confirmCurrentStep(page, 42);
    await expect(page.locator('[data-testid="sbx-practice-row-record-41"]')).toBeVisible();
    await expect(page.locator('[data-testid="sbx-practice-row-record-42"]')).toHaveCount(0);
    await expect(page.locator('.sbx-practice-current')).toContainText('食 11');
    await expect(page.locator('.sbx-practice-current')).toContainText('木 8');
    await expect(page.locator('.sbx-practice-current')).toContainText('金 14');
    await expect(page.locator('.sbx-practice-current')).toContainText('起始木材 225');
    await expect(page.locator('.sbx-practice-current')).toContainText('扣费后 165');
    await setPracticeTenth(page, 11_486, 12);
    await confirmCurrentStep(page, 43);
    await expect(page.locator('[data-testid="sbx-practice-row-record-42"]')).toBeVisible();

    await page.getByTestId('sbx-practice-row-undo-41').click();
    await expect(page.locator('[data-testid="sbx-practice-row-record-41"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="sbx-practice-row-record-42"]')).toBeVisible();
    await expect(page.locator('.sbx-practice-current')).toContainText('第 42 步');
    await confirmCurrentStep(page, 42, TOTAL_STEPS, 44);
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('第 42 步');
    await expect(page.locator('.sbx-practice-current')).toContainText('第 44 步');

    await setPracticeTenth(page, 11_734, 12);
    await confirmCurrentStep(page, 44);
    await confirmCurrentStep(page, 45);
    await page.getByTestId('sbx-practice-confirm').click();
    await expect(page.locator('.sbx-practice-status')).toContainText('本轮完成');
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 46 / 46 步');
    await expect(page.locator('.sbx-practice-current')).toContainText('本轮已全部确认');
    await expect(page.locator('.sbx-practice-current')).toContainText('早记');
    await expect(page.locator('.sbx-practice-next')).toHaveCount(0);

    await page.getByTestId('sbx-practice-reset').click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('重置本轮跟练？');
    await page.getByTestId('sbx-practice-clear-cancel').click();
    await expect(page.locator('.sbx-practice-status')).toContainText('本轮完成');
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 46 / 46 步');
    await expect(page.locator('.sbx-practice-pause-note')).toHaveCount(0);

    await page.getByTestId('sbx-practice-row-undo-45').click();
    await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 45 / 46 步');
    await expect(page.locator('.sbx-practice-pause-note')).toContainText('继续后才能补记');
    await page.getByTestId('sbx-practice-resume').click();
    await advancePracticeMs(page, 27_225);
    await confirmCurrentStep(page, 46);
    await expect(page.locator('.sbx-practice-status')).toContainText('本轮完成');
    await expect(page.getByTestId('sbx-practice-latest-record')).toContainText('第 46 步 · 已记 25:00.1');
  });

  test('全部视图隐藏即暂停且不补后台时长，连续性中断停在可信读数', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await installFrozenPracticeClock(page);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 12);

    await setSimulatedVisibility(page, true);
    await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');
    await expect(page.locator('.sbx-practice-pause-note')).toContainText('跟练页面均已隐藏。计时暂停，请手动继续。');
    await advancePracticeMs(page, 5_000);
    await expect(page.getByTestId('sbx-practice-clock')).toHaveText('0:00');
    await setSimulatedVisibility(page, false);
    await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');
    await page.getByTestId('sbx-practice-resume').click();
    await advancePracticeMs(page, 1_000);
    await expect(page.getByTestId('sbx-practice-clock')).toHaveText('0:12');

    await jumpPracticeMsWithoutWatchdogReset(page, 15_000);
    await expect(page.locator('.sbx-practice-pause-note')).toContainText('计时中断，已停在最后一次可信记录。请手动继续。', { timeout: 2_000 });
    await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');
  });

  test('返回编辑未改可保留；首次实际改参先拦截，取消不动草稿，确认后新方案零继承', async ({ page, openHash }) => {
    test.setTimeout(150_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 1);
    await confirmCurrentStep(page, 1);

    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('sbx-practice-clear-dialog')).toHaveCount(0);
    await expect(page.getByTestId('sbx-edit-return-bar')).toBeVisible();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('sbx-practice-panel')).toBeVisible();
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 1 / 46 步');
    await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');

    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radio', { name: '城堡时代' }).click();
    await expect(page.getByTestId('sbx-practice-clear-dialog')).toHaveCount(0);
    await page.getByTestId('cbo-preset-standard').click();
    await expect(page.getByTestId('sbx-practice-clear-dialog')).toHaveCount(0);
    await page.getByRole('radio', { name: '封建时代' }).click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('修改配置并结束跟练？');
    await expect(page.getByRole('radio', { name: '城堡时代' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('radio', { name: '封建时代' })).toHaveAttribute('aria-checked', 'false');
    await page.getByTestId('sbx-practice-clear-cancel').click();
    await expect(page.getByRole('radio', { name: '城堡时代' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('radio', { name: '封建时代' })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('sbx-edit-return-bar')).toContainText('未改动');

    await page.getByRole('radio', { name: '封建时代' }).click();
    await page.getByTestId('sbx-practice-clear-confirm').click();
    await expect(page.getByRole('radio', { name: '封建时代' })).toBeFocused();
    await expect(page.getByTestId('sbx-edit-return-bar')).toContainText('条件已变更');
    await page.getByTestId('sbx-edit-regenerate-btn').click();
    await expect(page.getByTestId('sbx-practice-start')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('sbx-practice-start').click();
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 0 / 21 步');
    await expect(page.locator('[data-testid^="sbx-practice-row-record-"]')).toHaveCount(0);
  });

  test('顶栏文明与观察终点拦截取消保态，确认后按原动作生效', async ({ page, openHash }) => {
    test.setTimeout(150_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 1);
    await confirmCurrentStep(page, 1);

    await page.getByTestId('sbx-edit-config-btn').click();
    await pickCiv(page, '#bociv', 'Britons', { assertValue: false });
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('修改配置并结束跟练？');
    expect(hashParams(page).get('civ')).toBe('Franks');
    await page.getByTestId('sbx-practice-clear-cancel').click();
    await expect(page.getByTestId('sbx-practice-clear-dialog')).toHaveCount(0);
    await expect(page.locator('#bociv')).toBeFocused();
    expect(hashParams(page).get('civ')).toBe('Franks');
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 1 / 46 步');
    await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');

    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('cbo-adv-toggle').click();
    await page.locator('[data-horizon-opt="20"]').click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('修改配置并结束跟练？');
    await page.getByTestId('sbx-practice-clear-cancel').click();
    await expect(page.locator('[data-horizon-opt="25"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-horizon-opt="20"]')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('sbx-edit-return-bar')).toContainText('未改动');

    await page.locator('[data-horizon-opt="20"]').click();
    await page.getByTestId('sbx-practice-clear-confirm').click();
    await expect(page.getByTestId('sbx-edit-return-bar')).toContainText('条件已变更');
    await expect(page.locator('[data-horizon-opt="20"]')).toHaveAttribute('aria-checked', 'true');
  });

  test('游牧切换与非法初始数值先经清空守卫，取消保态且确认归焦', async ({ page, openHash }) => {
    test.setTimeout(150_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 1);
    await confirmCurrentStep(page, 1);
    await page.getByTestId('sbx-edit-config-btn').click();

    const villagers = page.getByTestId('cbo-start-input-villagers');
    await villagers.fill('999');
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('修改配置并结束跟练？');
    await expect(villagers).toHaveValue('3');
    await page.getByTestId('sbx-practice-clear-cancel').click();
    await expect(villagers).toHaveValue('3');
    await expect(page.getByTestId('sbx-edit-return-bar')).toContainText('未改动');
    expect(hashParams(page).get('map')).toBeNull();
    await expect(page.locator('.sbx-practice-progress')).toHaveCount(0);

    await page.getByTestId('cbo-preset-nomad').click();
    await expect(page.getByTestId('cbo-start-switch-modal')).toBeVisible();
    await page.getByTestId('cbo-start-switch-confirm').click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('修改配置并结束跟练？');
    expect(hashParams(page).get('map')).toBeNull();
    await page.getByTestId('sbx-practice-clear-cancel').click();
    expect(hashParams(page).get('map')).toBeNull();
    await expect(page.getByTestId('sbx-edit-return-bar')).toContainText('未改动');

    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 1 / 46 步');
    await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('cbo-preset-nomad').click();
    await page.getByTestId('cbo-start-switch-confirm').click();
    await page.getByTestId('sbx-practice-clear-confirm').click();
    expect(hashParams(page).get('map')).toBe('nomad');
    await expect(page.getByTestId('cbo-preset-nomad')).toBeFocused();
  });

  test('工具/百科菜单、全局搜索与 PK 弹层离开守卫分层协作，Escape 只关闭最上层清空框', async ({ page, openHash }) => {
    test.setTimeout(150_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-practice-start"]', viewport: { width: 1280, height: 900 } });
    await startPractice(page, 1);
    await confirmCurrentStep(page, 1);

    await page.getByRole('button', { name: '工具' }).click();
    await page
      .locator('#tools-menu')
      .getByRole('link', { name: /生产与费用/ })
      .click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('离开沙盘并结束跟练？');
    await cancelClearAndExpectPreserved(page, '已确认 1 / 46 步');
    expect(hashParams(page).get('civ')).toBe('Franks');

    await page.getByRole('button', { name: '百科' }).click();
    await page.locator('#wiki-menu').getByRole('link', { name: /单位/ }).first().click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('离开沙盘并结束跟练？');
    await cancelClearAndExpectPreserved(page, '已确认 1 / 46 步');

    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
    await expect(page.locator('.cmdk input')).toBeVisible();
    await page.locator('.cmdk-list li[role="option"]', { hasText: '单位 PK' }).first().click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('离开沙盘并结束跟练？');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
    await expect(page.locator('.cmdk')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('sbx-practice-clear-dialog')).toHaveCount(0);
    await expect(page.locator('.cmdk')).toHaveCount(0);
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 1 / 46 步');
    expect(hashParams(page).get('civ')).toBe('Franks');

    await page.getByTestId('cbo-horizon-duel-btn').click();
    const modal = page.getByTestId('sde-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId('sde-source-pill')).toContainText('方案终点 · 25:00');
    await expect(modal.getByTestId('sde-row-a-38')).toContainText('11 人');
    await expect(modal.getByTestId('sde-omissions')).toContainText('僧侣');
    await expect(modal.getByTestId('sde-omissions')).toContainText('6');
    await expect(page.locator('.sbx-practice-status')).toContainText('已暂停');
    await page.getByTestId('sde-go-duel').click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('离开沙盘并结束跟练？');
    await expect(page.getByTestId('sde-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('sbx-practice-clear-dialog')).toHaveCount(0);
    await expect(page.getByTestId('sde-modal')).toBeVisible();
    await page.getByTestId('sde-cancel').click();
    await expect(page.getByTestId('sde-modal')).toHaveCount(0);
    await expect(page.locator('.sbx-practice-progress')).toContainText('已确认 1 / 46 步');

    await page.locator('header.topbar').getByRole('link', { name: '单位 PK' }).click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('离开沙盘并结束跟练？');
    await expectClearDialogAxeZero(page, '离开清空确认');
    await page.getByTestId('sbx-practice-clear-confirm').click();
    await expect(page).toHaveURL(/#\/duel/);
  });

  test('390px 摘要抽屉重算清空框按序关闭且不遗留 body 滚动锁', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await openHash(FRANKS_25, {
      ready: '[data-testid="sbx-practice-start"]',
      viewport: { width: 390, height: 844 },
      theme: 'light',
    });
    await startPractice(page, 1);
    await confirmCurrentStep(page, 1);
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('cbo-mobile-summary-open').click();
    const sheet = page.getByTestId('cbo-summary-sheet');
    await expect(sheet).toBeVisible();

    await sheet.getByTestId('cbo-generate').click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('重新生成并结束跟练？');
    await expect(sheet).toBeVisible();
    await page.getByTestId('sbx-practice-clear-cancel').click();
    await expect(sheet).toBeVisible();
    await expect(page.locator('.sbx-practice-panel')).toHaveCount(0);

    await sheet.getByTestId('cbo-generate').click();
    await page.getByTestId('sbx-practice-clear-confirm').click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId('sbx-practice-clear-dialog')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  });

  test('390px 手机底栏不遮挡末步与触控目标，移动抽屉离开取消保态，浅深主题无违规', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await openHash(FRANKS_25, {
      ready: '[data-testid="sbx-practice-start"]',
      viewport: { width: 390, height: 844 },
      theme: 'light',
    });
    await startPractice(page, 1);
    await expect(page.locator('.cbo-mobile-actions:visible')).toHaveCount(1);
    await expect(page.getByTestId('sbx-practice-mobile-bar')).toBeVisible();
    await expectUnobscured44Targets(page.locator('[data-testid="sbx-practice-mobile-bar"] button'), '手机跟练底栏触控目标');

    const row44 = page.locator('[data-step="43"] .tl-step');
    await row44.click();
    await expect(row44).toHaveAttribute('aria-expanded', 'true');
    await expectUnobscured44Targets(page.locator('[data-step="44"] .tl-step, [data-step="45"] .tl-step'), '展开第 44 步后第 45/46 步触控目标');

    await page.locator('[data-step="45"] .tl-step').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await page.waitForTimeout(80);
    const clearance = await page.evaluate(() => {
      const row = document.querySelector('[data-step="45"] .tl-step');
      const bar = document.querySelector('[data-testid="sbx-practice-mobile-bar"]');
      if (!row || !bar) return null;
      const rr = row.getBoundingClientRect();
      const br = bar.getBoundingClientRect();
      const hit = document.elementFromPoint(rr.left + rr.width / 2, rr.top + rr.height / 2);
      return { rowBottom: rr.bottom, barTop: br.top, hitInside: Boolean(hit && row.contains(hit)) };
    });
    expect(clearance, '第 46 步行必须完整露在手机跟练底栏上方').toMatchObject({ hitInside: true });
    expect(clearance!.rowBottom).toBeLessThanOrEqual(clearance!.barTop + 1);

    await page.getByRole('button', { name: '菜单' }).click();
    await expect(page.locator('#main-navigation.open')).toBeVisible();
    await page.locator('#main-navigation').getByRole('link', { name: '文明' }).first().click();
    await expect(page.locator('#sbx-practice-clear-title')).toHaveText('离开沙盘并结束跟练？');
    await expect(page.locator('#main-navigation.open')).toBeVisible();
    await page.getByTestId('sbx-practice-clear-cancel').click();
    await expect(page.locator('#main-navigation.open')).toBeVisible();
    expect(hashParams(page).get('civ')).toBe('Franks');
    await page.keyboard.press('Escape');

    await expectResultAxeZero(page, '390 浅色跟练');
    await expectNoHorizontalOverflow(page, '390 浅色无横向溢出');
    await expectNoWrappedNums(page, '.cbo-result', '390 浅色数字不折行');
    await applyTheme(page, 'dark');
    await expectResultAxeZero(page, '390 深色跟练');
    await expectNoHorizontalOverflow(page, '390 深色无横向溢出');
    await expectNoWrappedNums(page, '.cbo-result', '390 深色数字不折行');
  });
});
