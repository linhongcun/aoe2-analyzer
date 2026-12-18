import {
  activateSandboxAnimation,
  activateSandboxChart,
  ensureSandboxSummaryOpen,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  normalizeHashUrl,
  test,
  watchPageErrors,
  type Page,
} from './fixtures';

const FRANKS_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const FRANKS_16 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=16';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function seekClock(page: Page, clock: string) {
  const input = page.getByTestId('sbx-clock-input');
  await input.click();
  await input.fill(clock);
  await input.press('Enter');
  await expect(input).toHaveValue(clock);
}

async function expectFinCurrent(page: Page, stepIndex: number, clock: string) {
  await expect(page.locator(`[data-step="${stepIndex}"] [data-testid="sbx-fin-current"]`)).toContainText(`当前可用（${clock} 结算后）`);
}

async function selectStepsTab(page: Page) {
  const tab = page.getByTestId('sbx-tab-steps');
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function expectNoPracticeResidue(page: Page, label: string) {
  const state = await page.evaluate(() => {
    const text = document.body.innerText;
    return {
      playerCols: document.querySelectorAll('.sbx-player-col').length,
      practiceNodes: document.querySelectorAll('[data-testid^="sbx-practice"], [data-testid="sbx-autofollow-switch"]').length,
      nowDo: text.includes('现在做'),
      planTime: text.includes('计划时间'),
      follow: text.includes('跟练') || text.includes('自动跟随'),
    };
  });
  expect(state, `${label} 跟练/执行辅助零残留`).toEqual({ playerCols: 0, practiceNodes: 0, nowDo: false, planTime: false, follow: false });
}

async function expectSingleColumnWidth(page: Page, label: string) {
  const m = await page.evaluate(() => {
    const main = document.querySelector('.sbx-read-main')?.getBoundingClientRect();
    const activePanel = document.querySelector('[role="tabpanel"]:not([hidden])')?.getBoundingClientRect();
    return {
      main: main ? { left: main.left, width: main.width } : null,
      panel: activePanel ? { left: activePanel.left, width: activePanel.width } : null,
      playerCols: document.querySelectorAll('.sbx-player-col').length,
    };
  });
  expect(m.playerCols, `${label} 无右栏`).toBe(0);
  expect(m.main, `${label} 阅读主栏存在`).not.toBeNull();
  const panel = m.panel;
  expect(panel, `${label} 当前面板存在`).not.toBeNull();
  expect(Math.abs(panel!.width - m.main!.width), `${label} 面板与主栏同宽`).toBeLessThanOrEqual(1.1);
  expect(Math.abs(panel!.left - m.main!.left), `${label} 面板与主栏左缘对齐`).toBeLessThanOrEqual(1.1);
}

async function expectResultAxeZero(page: Page, label: string) {
  await expectAxeClean(page, { include: '.cbo-result', tags: AXE_TAGS, label: `${label} Axe WCAG 2A/2AA/2.1A/2.1AA 必须 0 违规` });
  await expect(page.locator('ul[role="status"], ol[role="status"]'), `${label} 严禁 ul/ol role=status`).toHaveCount(0);
}

async function expectResultTouchTargets(page: Page, label: string) {
  const bad = await page.locator('.cbo-result button:visible, .cbo-result [role="tab"]:visible, .cbo-result [role="radio"]:visible').evaluateAll((els) =>
    els
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        return `${(el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 32)} ${Math.round(r.width)}x${Math.round(r.height)}`;
      })
      .slice(0, 12),
  );
  expect(bad, `${label} 所有按钮与触控控件需 >= 44x44`).toEqual([]);
}

test.describe('Issue #2235/#2284 · 沙盘方案同刻对齐阅读视图、滚动账本与全链路验收', () => {
  test('链路 1：法兰克 25 分钟主卡点联动第 23 步 10:01.3 待付缺口 -> 10:20.9 实付 -> 近 1 分钟木账零残差', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });

    await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-rate-12')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-testid="sbx-time-player"]')).toHaveCount(1);
    await expectSingleColumnWidth(page, '1280 初始动画');
    await expectNoPracticeResidue(page, '1280 初始动画');

    await seekClock(page, '19:37');
    await page.getByTestId('sbx-top-bottleneck-btn').click();
    await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', '9:35.4');
    await expect(page.locator('[data-step="22"]')).toHaveAttribute('data-selected', 'true');

    await selectStepsTab(page);
    await expect(page.locator('[data-testid="sbx-time-player"]')).toHaveCount(0);
    await expectFinCurrent(page, 22, '9:35.4');
    await expect(page.locator('[data-step="22"]')).toHaveAttribute('data-selected', 'true');

    const beforeY = await page.evaluate(() => scrollY);
    await page.locator('[data-step="22"] [data-testid="sbx-jump-paid-btn"]').first().click();
    await page.waitForTimeout(80);
    await expectFinCurrent(page, 22, '9:45.3');
    expect(await page.evaluate(() => scrollY), '收支定位不得滚动页面').toBe(beforeY);
    const focus = await page.evaluate(() => ({
      kind: document.activeElement?.getAttribute('data-subev-kind'),
      step: document.activeElement?.closest('[data-step]')?.getAttribute('data-step'),
    }));
    expect(focus).toEqual({ kind: 'pay', step: '22' });

    await page.getByTestId('sbx-tab-animation').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('9:45.3');
    await page.getByTestId('sbx-res-tile-wood').click();
    const num = async (testId: string) => Number((await page.getByTestId(testId).innerText()).replace(/[^0-9-]/gu, ''));
    const opening = await num('sbx-recon-opening');
    const gathered = await num('sbx-recon-in');
    const paid = Math.abs(await num('sbx-recon-paid'));
    const closing = await num('sbx-recon-closing');
    expect(opening + gathered - paid, '木材近 1 分钟期初+入库-支出必须零残差闭合').toBe(closing);
    expect(closing, '9:45.3 实付后木材当前可用').toBeGreaterThanOrEqual(0);
  });

  test('链路 2：步骤行同刻同语义、同刻子步顺序切换、18:25.1 多芯片精准显隐与只读清单零播放器', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    await selectStepsTab(page);

    for (const [idx, clock] of [
      [19, '9:35.2'],
      [20, '9:35.2'],
      [21, '9:35.3'],
      [22, '9:35.4'],
    ] as const) {
      await page.locator(`[data-step="${idx}"] .tl-step`).click();
      await expectFinCurrent(page, idx, clock);
      await expect(page.locator(`[data-step="${idx}"]`)).toHaveAttribute('data-selected', 'true');
    }

    await page.locator('[data-step="37"] .tl-step').click();
    await expectFinCurrent(page, 37, '18:25.1');
    const siblingButtons = page.locator('[data-step="37"] .sbx-detail-sametick button');
    await expect(siblingButtons).toHaveCount(3);
    const scrollBefore = await page.evaluate(() => scrollY);
    await siblingButtons.nth(1).click();
    await page.waitForTimeout(80);
    await expect(page.locator('[data-step="38"]')).toHaveAttribute('data-selected', 'true');
    await expectFinCurrent(page, 38, '18:25.1');
    expect(await page.evaluate(() => scrollY), '同刻切步不得滚动').toBe(scrollBefore);
    await expect(page.evaluate(() => document.activeElement?.closest('[data-step]')?.getAttribute('data-step'))).resolves.toBe('38');

    await page.getByTestId('sbx-tab-animation').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('18:25.1');
    await expect(page.locator('[data-testid="sbx-base-same-tick"]')).toBeVisible();
    await expect(page.locator('[data-testid="sbx-base-same-tick"] button')).toHaveCount(3);
    await expect(page.getByTestId('sbx-base-sib-38')).toHaveClass(/is-on/);
    await page.getByTestId('sbx-base-sib-39').click();
    await expect(page.locator('.sbx-base-step-tag')).toContainText('第 40 步');
    await page.getByTestId('sbx-btn-prev').click();
    await expect(page.locator('.sbx-base-step-tag')).toContainText('第 39 步');
    await page.getByTestId('sbx-btn-next').click();
    await expect(page.locator('.sbx-base-step-tag')).toContainText('第 40 步');

    await seekClock(page, '18:25.2');
    await expect(page.locator('[data-testid="sbx-base-same-tick"]')).toHaveCount(0);
    await seekClock(page, '18:25.1');
    await expect(page.locator('[data-testid="sbx-base-same-tick"]')).toBeVisible();

    const modalBtn = page.getByTestId('cbo-steady-duel-btn');
    await modalBtn.click();
    await expect(page.getByTestId('sde-source-pill')).toContainText('当前时刻 · 18:25.1');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('sde-modal')).toHaveCount(0);
  });

  test('链路 3：短观察期里程碑夹紧、折叠一行摘要与展开四卡详情', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    for (const [label, route] of [
      ['25 分钟', FRANKS_25],
      ['16 分钟', FRANKS_16],
    ] as const) {
      await openHash(route, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
      await expect(page.getByTestId('sbx-ms-click_age')).toBeVisible();
      await expect(page.getByTestId('sbx-ms-reach_age')).toBeVisible();
      await expect(page.getByTestId('sbx-ms-first_unit')).toBeVisible();
      await expect(page.getByTestId('sbx-ms-end')).toBeVisible();

      await expect(page.getByTestId('sbx-ms-last_unit')).toHaveCount(0);
      await expect(page.getByTestId('sbx-marker-feudal')).toContainText('点封建');
      await expect(page.getByTestId('sbx-marker-feudal')).toContainText(label === '25 分钟' ? '10:00.1' : '10:25.1');
      if (label === '25 分钟') {
        await expect(page.getByTestId('sbx-marker-castle')).toContainText('点城堡');
        await expect(page.getByTestId('sbx-marker-castle')).toContainText('15:20');
        await expect(page.getByTestId('sbx-marker-first_unit')).toContainText('首兵');
        await expect(page.getByTestId('sbx-marker-first_unit')).toContainText('18:30.1');
      } else {
        await expect(page.getByTestId('sbx-marker-castle')).toHaveCount(0);
        await expect(page.getByTestId('sbx-marker-first_unit')).toHaveCount(0);
      }

      await expect(page.getByTestId('sbx-kpi-grid')).toBeVisible();
      await expect(page.getByTestId('sbx-ms-reach_age')).toContainText(label === '25 分钟' ? '18:00' : '未到达');
      if (label === '16 分钟') {
        await expect(page.getByTestId('sbx-ms-first_unit')).toContainText('未成可战兵');
        await expect(page.getByTestId('sbx-ms-end')).toContainText('16:00');
      }

      await expect(page.getByTestId('sbx-summary-toggle')).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('sbx-plan-audit')).toHaveCount(0);
      await page.getByTestId('sbx-summary-toggle').click();
      await expect(page.getByTestId('sbx-summary-toggle')).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByTestId('sbx-plan-audit')).toBeVisible();
      await expect(page.getByTestId('sbx-ms-last_unit')).toBeVisible();
      await expect(page.locator('.cbo-summary-grid')).toBeVisible();
      if (label === '16 分钟') {
        await expect(page.locator('.cbo-summary-grid')).toContainText('观察期内未到达城堡');
        await expect(page.locator('.cbo-summary-grid')).toContainText('到达时 未取得');
      } else await expect(page.locator('.cbo-summary-grid')).toContainText('到达时');
      await page.getByTestId('sbx-summary-toggle').click();
      await expect(page.getByTestId('sbx-plan-audit')).toHaveCount(0);
    }
  });

  test('链路 4：默认 12×、内联 0.1s 输入/非法回退、组级失焦取消、键盘与播至终态', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    const clockInput = page.getByTestId('sbx-clock-input');
    const err = page.getByTestId('sbx-clock-err');
    const submit = page.getByTestId('sbx-clock-submit');

    await expect(page.getByTestId('sbx-rate-12')).toHaveAttribute('aria-checked', 'true');
    const initialClock = await clockInput.inputValue();
    expect(initialClock, '初始默认时刻为方案关键时刻').toBe('18:00');

    await clockInput.click();
    await clockInput.fill('19:38.39');
    await expect(submit).toBeVisible();
    await clockInput.press('Enter');
    await expect(err).toContainText('请输入');
    await expect(clockInput).toHaveAttribute('aria-invalid', 'true');
    await expect(clockInput).toHaveValue('19:38.39');

    await clockInput.fill('25:00.1');
    await expect(err).toHaveCount(0);
    await clockInput.press('Enter');
    await expect(err).toContainText('请输入');
    await expect(clockInput).toHaveValue('25:00.1');

    await clockInput.press('Escape');
    await expect(err).toHaveCount(0);
    await expect(clockInput).toHaveValue(initialClock);

    await clockInput.click();
    await clockInput.fill('');
    await clockInput.press('Enter');
    await expect(err).toContainText('请输入');
    await clockInput.press('Escape');

    await clockInput.click();
    await clockInput.fill('19:38.39');
    await submit.click();
    await expect(err).toContainText('请输入');
    await expect(clockInput).toBeFocused();
    await expect(clockInput).toHaveValue('19:38.39');
    await clockInput.evaluate((el: HTMLInputElement) => el.blur());
    await page.waitForTimeout(60);
    await expect(err).toHaveCount(0);
    await expect(clockInput).toHaveValue(initialClock);

    await seekClock(page, '9:45.3');
    await page.getByTestId('sbx-marker-castle').click();
    await expect(clockInput).toHaveValue('15:20');
    await page.getByTestId('sbx-marker-first_unit').click();
    await expect(clockInput).toHaveValue('18:30.1');

    await page.getByTestId('sbx-timeline-slider').focus();
    await page.keyboard.press('End');
    await expect(clockInput).toHaveValue('25:00');
    await page.keyboard.press('ArrowRight');
    await expect(clockInput).toHaveValue('25:00');
    await page.keyboard.press('Home');
    await expect(clockInput).toHaveValue('0:00');

    await seekClock(page, '24:59');
    await page.getByTestId('sbx-btn-play').click();
    await expect(page.getByTestId('sbx-play-status')).toContainText('已到终点', { timeout: 3_000 });
    await expect(clockInput).toHaveValue('25:00');
    await expect(page.getByTestId('sbx-btn-play')).toContainText('重播');
    await page.getByTestId('sbx-btn-play').click();
    await expect(page.getByTestId('sbx-play-status')).toContainText('播放中');
    await expect(page.getByTestId('sbx-btn-play')).toContainText('暂停');
    await page.getByTestId('sbx-btn-play').click();

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await expect(page.getByTestId('sbx-time-player')).toBeVisible({ timeout: 15_000 });
    await selectStepsTab(page);
    await expect(page.getByTestId('sbx-autofollow-switch')).toHaveCount(0);
    await expect(page.locator('.sbx-steps-readonly-note')).toContainText('确定性推演结果，仅供方案分析与比较');
    await expect(page.locator('.sbx-steps-readonly-note')).not.toContainText('。');
    expect(await page.evaluate(() => document.body.innerText.includes('回到第'))).toBe(false);
  });

  test('链路 5：冷开 step=43、修改未改无损返回、同代倍速/时刻恢复、脏过期禁用导出与重算恢复 12×', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('blocked')) },
      });
    });

    await openHash(`${FRANKS_25}&step=40`, { ready: '[data-testid="sbx-tab-steps"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-step="39"]')).toHaveAttribute('data-selected', 'true');
    await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', '18:25.1');
    await expectFinCurrent(page, 39, '18:25.1');

    await page.locator('.cbo-result-head .cbo-copy').click();
    await expect(page.getByRole('textbox', { name: '手动复制开局链接' })).toBeVisible();

    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('sbx-edit-return-bar')).toBeVisible();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-step="39"]')).toHaveAttribute('data-selected', 'true');
    await expect(page.locator('#sbx-panel-steps')).toHaveAttribute('data-current-clock', '18:25.1');

    await page.getByTestId('sbx-tab-animation').click();
    await page.getByTestId('sbx-rate-4').click();
    await seekClock(page, '12:34.5');
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-rate-4')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('12:34.5');

    await activateSandboxChart(page);
    await page.locator('[data-dim="stock"]').click();
    await expect(page.locator('[data-dim="stock"]')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('sbx-tab-chart'), '同代编辑返回恢复经济曲线页签').toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('timeline-chart')).toBeVisible();
    await expect(page.locator('[data-dim="stock"]'), '同代编辑返回保留曲线维度偏好').toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#sbx-panel-chart')).toHaveAttribute('data-current-clock', '12:34.5');

    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-stale-badge')).toBeVisible();
    await expect(page.locator('.cbo-result-head .cbo-copy')).toBeDisabled();
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();
    await expect(page.getByTestId('cbo-horizon-duel-btn')).toBeDisabled();
    await expect(page.getByRole('textbox', { name: '手动复制开局链接' })).toHaveCount(0);
    expect(hashParams(page.url()).get('age')).not.toBe('4');

    await activateSandboxAnimation(page);
    await seekClock(page, '0:00');
    await seekClock(page, '1:15.1');
    await expect(page.locator('[data-testid^="sbx-growth-"]'), '过期快照严格向前也不弹生长反馈').toHaveCount(0);

    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '城堡时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-stale-badge')).toHaveCount(0);
    await expect(page.locator('.cbo-result-head .cbo-copy')).toBeEnabled();
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeEnabled();
    await expect(page.getByTestId('cbo-horizon-duel-btn')).toBeEnabled();

    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-stale-banner')).toBeVisible();
    await page.getByTestId('cbo-stale-regenerate').click();
    await expect(page.getByTestId('cbo-stale-banner')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-rate-12')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('sbx-rate-4')).toHaveAttribute('aria-checked', 'false');
    await activateSandboxChart(page);
    await expect(page.locator('[data-dim="stock"]'), '新一代方案沿用曲线显示偏好但重置阅读位置').toHaveAttribute('aria-checked', 'true');
  });

  test('链路 6：360/390/1280/1440 浅深双主题全宽布局、摘要展开、触控目标、数字不换行与 Axe 零违规', async ({ page, openHash }) => {
    test.setTimeout(300_000);
    for (const width of [360, 390, 1280, 1440]) {
      for (const theme of ['light', 'dark'] as const) {
        const height = width < 500 ? 780 : 900;
        const label = `${width}x${height} ${theme}`;
        await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width, height }, theme, waitFonts: true });
        await ensureSandboxSummaryOpen(page);
        await expectSingleColumnWidth(page, `${label} 动画页`);
        await expectNoPracticeResidue(page, `${label} 动画页`);
        await expectNoHorizontalOverflow(page, `${label} 动画页横向滚动`);
        await expectNoWrappedNums(page, '.sbx-read-main', `${label} 动画页数字折行`);
        await expectResultTouchTargets(page, `${label} 动画页`);
        await expectResultAxeZero(page, `${label} 动画页`);

        const tabColors = await page.evaluate(() => {
          const sel = document.querySelector('[data-testid="sbx-tab-animation"]')!;
          const other = document.querySelector('[data-testid="sbx-tab-steps"]')!;
          return [getComputedStyle(sel).backgroundColor, getComputedStyle(other).backgroundColor, getComputedStyle(sel).color, getComputedStyle(other).color];
        });
        expect(tabColors[0] === tabColors[1] && tabColors[2] === tabColors[3], `${label} 选中页签需有可见视觉态`).toBe(false);

        await selectStepsTab(page);
        await expect(page.locator('[data-testid="sbx-time-player"]')).toHaveCount(0);
        await expectSingleColumnWidth(page, `${label} 步骤页`);
        await expectNoHorizontalOverflow(page, `${label} 步骤页横向滚动`);
        await expectNoWrappedNums(page, '.sbx-read-main', `${label} 步骤页数字折行`);
        await expectResultTouchTargets(page, `${label} 步骤页`);
        await expectResultAxeZero(page, `${label} 步骤页`);
      }
    }
  });

  test('2284 回归：关键筛选隐藏选中步、一键恢复全部、同刻/实付焦点与零自动滚屏', async ({ page, openHash }) => {
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
    await selectStepsTab(page);

    await page.locator('[data-step="38"] .tl-step').click();
    await expect(page.locator('[data-step="38"]')).toHaveAttribute('data-selected', 'true');
    await page.getByTestId('sbx-filter-key').click();
    await expect(page.locator('[data-step="38"]')).toBeHidden();
    await expect(page.getByTestId('sbx-hidden-step-bar')).toBeVisible();
    await expect(page.getByTestId('sbx-hidden-step-bar')).toContainText('第 39 步已隐藏');

    await page.getByTestId('sbx-reveal-hidden-btn').click();
    await expect(page.getByTestId('sbx-filter-all')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-step="38"]')).toBeVisible();
    await expect(page.locator('[data-step="38"]')).toHaveAttribute('data-selected', 'true');
    await expect(page.locator('[data-step="38"] .tl-step')).toHaveAttribute('aria-expanded', 'true');

    await page.locator('[data-step="22"] .tl-step').click();
    await page.waitForTimeout(60);
    await page.evaluate(() => window.scrollBy(0, 120));
    const beforeY = await page.evaluate(() => scrollY);
    await page
      .locator('[data-step="22"] [data-testid="sbx-jump-paid-btn"]')
      .first()
      .evaluate((el: HTMLButtonElement) => el.click());
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => scrollY), '实付定位不得自动拉动页面').toBe(beforeY);
    await expectFinCurrent(page, 22, '9:45.3');
    const active = await page.evaluate(() => ({
      kind: document.activeElement?.getAttribute('data-subev-kind'),
      step: document.activeElement?.closest('[data-step]')?.getAttribute('data-step'),
    }));
    expect(active).toEqual({ kind: 'pay', step: '22' });
  });

  test('2284 回归：390 触屏 12:30 至 18:45 横扫轨道纵向偏移 <1px，纵滑滚页且不改时刻', async ({ browser }) => {
    test.setTimeout(90_000);
    const baseURL = process.env.BASE_URL ?? 'http://localhost:4173/';
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const assertErrors = watchPageErrors(page);
    await page.goto(normalizeHashUrl(FRANKS_25));
    await expect(page.getByTestId('sbx-time-player')).toBeVisible({ timeout: 15_000 });
    const cdp = await context.newCDPSession(page);
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', x = 0, y = 0) => {
      await cdp.send(
        'Input.dispatchTouchEvent',
        type === 'touchEnd' || type === 'touchCancel' ? { type, touchPoints: [] } : { type, touchPoints: [{ x, y, id: 1 }] },
      );
    };
    const slider = page.getByTestId('sbx-timeline-slider');
    await slider.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(100);
    const geom = async () =>
      slider.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const track = el.querySelector('.sbx-slider-track')!.getBoundingClientRect();
        return {
          top: r.top,
          x: track.left,
          width: track.width,
          scrollY: window.scrollY,
          clock: document.querySelector<HTMLInputElement>('[data-testid="sbx-clock-input"]')?.value ?? '',
        };
      });

    await seekClock(page, '12:30');
    let g = await geom();
    const startTop = g.top;
    const y = g.top + 24;
    const x0 = g.x + g.width * 0.5;
    const x1 = g.x + g.width * 0.75;
    await touch('touchStart', x0, y);
    for (let i = 1; i <= 12; i += 1) {
      await touch('touchMove', x0 + ((x1 - x0) * i) / 12, y);
      await page.waitForTimeout(20);
      g = await geom();
      expect(Math.abs(g.top - startTop), `触屏横扫第 ${i} 帧轨道纵向偏移`).toBeLessThan(1);
    }
    await touch('touchEnd');
    await page.waitForTimeout(100);
    g = await geom();
    expect(Math.abs(g.top - startTop), '触屏横扫松手轨道纵向偏移').toBeLessThan(1);
    expect(g.clock, '横扫终点时刻').toBe('18:45');

    const scrollBefore = g.scrollY;
    const clockBefore = g.clock;
    await touch('touchStart', x1, y);
    for (let i = 1; i <= 8; i += 1) await touch('touchMove', x1, y - 18 * i);
    await touch('touchEnd');
    await page.waitForTimeout(180);
    g = await geom();
    expect(g.scrollY - scrollBefore, '纵滑应原生滚动页面').toBeGreaterThan(40);
    expect(g.clock, '纵滑不得改变时刻').toBe(clockBefore);
    assertErrors();
    await context.close();
  });
});
