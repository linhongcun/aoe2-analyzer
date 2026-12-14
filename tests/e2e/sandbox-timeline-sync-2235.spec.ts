import AxeBuilder from '@axe-core/playwright';
import {
  applyTheme,
  expect,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  test,
  type Page,
} from './fixtures';

const FRANKS_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function seekClock(page: Page, clock: string) {
  const input = page.getByTestId('sbx-clock-input');
  await input.click();
  await input.fill(clock);
  await input.press('Enter');
  await expect(input).toHaveValue(clock);
}

async function expectResultAxeZero(page: Page, label: string) {
  const axe = await new AxeBuilder({ page }).include('.cbo-result').withTags(AXE_TAGS).analyze();
  expect(axe.violations, `${label} Axe WCAG 2A/2AA/2.1A/2.1AA 必须 0 违规`).toEqual([]);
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

test.describe('Issue #2235 · 沙盘方案同刻对齐阅读视图、滚动账本与全链路验收', () => {
  test('链路 1：法兰克 25 分钟主卡点联动第 23 步 10:01.3 待付缺口 -> 10:20.9 实付 -> 近 1 分钟木账零残差', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });

    await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
    // 跟练未自愿开启前必须保持零状态：只有轻量入口，无面板、行记录或确认控件
    await expect(page.getByRole('button', { name: '开始跟练' })).toHaveCount(1);
    await expect(page.getByTestId('sbx-practice-panel')).toHaveCount(0);
    await expect(page.getByTestId('sbx-practice-confirm')).toHaveCount(0);
    await expect(page.locator('[data-testid^="sbx-practice-row-record-"]')).toHaveCount(0);

    // 先锁定 19:37，再点主卡点一键切至第 23 步（index 22）起点 10:01.3
    await seekClock(page, '19:37');
    await page.getByTestId('sbx-top-bottleneck-btn').click();
    await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('10:01.3');
    const step23 = page.locator('[data-step="22"]');
    await expect(step23).toHaveAttribute('data-selected', 'true');
    await expect(step23.getByTestId('sbx-fin-start')).toContainText('木材 25');
    await expect(step23.getByTestId('sbx-fin-pending')).toContainText('木材 35（不足）');

    // 点击「待付 · 定位实付」直达 10:20.9（入库 +10、农田实付 -60、余 5 木），严禁泄露原始实体 ID
    await step23.getByTestId('sbx-jump-paid-btn').first().click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('10:20.9');
    const step23Paid = step23.getByTestId('sbx-fin-paid');
    await expect(step23Paid).toBeVisible();
    await expect(step23Paid).toContainText('农田');
    const step23PaidText = (await step23Paid.textContent()) ?? '';
    expect(step23PaidText).not.toContain('建筑 50');
    expect(step23PaidText).not.toMatch(/(?:建筑|单位|科技|升级)\s+\d+/);
    await expect(step23.getByTestId('sbx-fin-current')).toContainText('木材 5');

    // 切回沙盘动画，核验 10:20.9 近 1 分钟木材滚动账本严格闭合无缺记录
    await page.getByTestId('sbx-tab-animation').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('10:20.9');
    await page.getByTestId('sbx-res-tile-wood').click();
    const detail = page.getByTestId('sbx-res-detail-wood');
    await expect(detail).toBeVisible();
    await expect(detail.getByTestId('sbx-res-incomplete')).toHaveCount(0);
    await expect(detail).toContainText('9:20.9–10:20.9');
    await expect(page.getByTestId('tl-readout')).toContainText('10:20.9');
  });

  test('链路 2：同刻逐行不重扣、第 41 步回溯零缺口待付、0.1s 骑士首末兵跃迁与 25:00 PK 11 骑士排除 6 僧侣', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });

    // 切到步骤清单，验证第 41 步（index 40）在 19:08.3 回溯零缺口待付文案
    await page.getByTestId('sbx-tab-steps').click();
    await page.locator('[data-step="40"] .tl-step').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('19:08.3');
    await expect(page.locator('[data-step="40"]').getByTestId('sbx-fin-pending')).toContainText('待付（资源已足，将于 19:08.4 放地基）');

    // 第 42/43 步（19:08.5 / 19:08.6）切换不重复扣款
    await page.locator('[data-step="41"] .tl-step').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('19:08.5');
    await expect(page.locator('[data-step="41"]').getByTestId('sbx-fin-current')).toContainText('木材 225');
    await page.locator('[data-step="42"] .tl-step').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('19:08.6');
    await expect(page.locator('[data-step="42"]').getByTestId('sbx-fin-current')).toContainText('木材 165');

    // 同刻 3 步组 44→45→46→45（19:33.4）逐行推进与回退不改时钟
    await page.locator('[data-step="43"] .tl-step').click();
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('19:33.4');
    await expect(page.locator('[data-step="43"]')).toContainText('同刻 1/3');
    await page.getByTestId('sbx-btn-next').click();
    await expect(page.locator('[data-step="44"]')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('19:33.4');
    await page.getByTestId('sbx-btn-next').click();
    await expect(page.locator('[data-step="45"]')).toHaveAttribute('data-selected', 'true');
    await page.getByTestId('sbx-btn-prev').click();
    await expect(page.locator('[data-step="44"]')).toHaveAttribute('data-selected', 'true');

    // 切回沙盘动画，验证 0.1s 精度：19:38.3 -> 19:38.4 骑士 0 -> 1，24:38.3 -> 24:38.4 骑士 10 -> 11
    await page.getByTestId('sbx-tab-animation').click();
    await seekClock(page, '19:38.3');
    await expect(page.getByTestId('sbx-base-army')).toContainText('已成军 0');
    await seekClock(page, '19:38.4');
    await expect(page.getByTestId('sbx-base-army')).toContainText('已成军 1');

    await seekClock(page, '24:38.3');
    await expect(page.getByTestId('sbx-base-army')).toContainText('已成军 10');
    await seekClock(page, '24:38.4');
    await expect(page.getByTestId('sbx-base-army')).toContainText('已成军 11');

    // 25:00 展开黄金与食物近 1 分钟滚动核账：严格显示中文兵种且无裸 ID、无 ×1 ×2 / ×1 ×3 重复乘数
    await seekClock(page, '25:00');
    await page.getByTestId('sbx-res-tile-gold').click();
    const goldDetail = page.getByTestId('sbx-res-detail-gold');
    await expect(goldDetail).toBeVisible();
    const goldText = (await goldDetail.textContent()) ?? '';
    expect(goldText).toContain('僧侣');
    expect(goldText).toContain('骑士');
    expect(goldText).not.toContain('单位 125');
    expect(goldText).not.toContain('单位 38');
    expect(goldText).not.toContain('×1 ×2');
    expect(goldText).not.toContain('×1 ×3');
    expect(goldText).not.toMatch(/(?:建筑|单位|科技|升级)\s+\d+/);

    await page.getByTestId('sbx-res-tile-food').click();
    const foodDetail = page.getByTestId('sbx-res-detail-food');
    await expect(foodDetail).toBeVisible();
    const foodText = (await foodDetail.textContent()) ?? '';
    expect(foodText).toContain('村民');
    expect(foodText).toContain('骑士');
    expect(foodText).not.toContain('单位 38');
    expect(foodText).not.toContain('×1 ×2');
    expect(foodText).not.toContain('×1 ×3');
    expect(foodText).not.toMatch(/(?:建筑|单位|科技|升级)\s+\d+/);

    // 25:00 显式终点送入 PK：A 方 11 骑士、排除 6 僧侣
    await page.getByTestId('cbo-horizon-duel-btn').click();
    const modal = page.getByTestId('sde-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId('sde-source-pill')).toContainText('方案终点 · 25:00');
    await expect(modal.getByTestId('sde-row-a-38')).toContainText('11 人');
    await expect(modal.getByTestId('sde-omissions')).toContainText('僧侣');
    await expect(modal.getByTestId('sde-omissions')).toContainText('6');
    await modal.getByTestId('sde-cancel').click();
  });

  test('链路 3：hz=16 严格截断无越界首兵、无 hz 常规账本、骚扰补营 751.2/751.3/811.2 闭合与纯经济/仅僧侣禁送 PK', async ({ page, openHash }) => {
    test.setTimeout(90_000);

    // 1. hz=16 截断至 16:00，无越界首兵
    await openHash('/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=16', {
      ready: '[data-testid="sbx-time-player"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('sbx-ms-end')).toContainText('16:00');
    await expect(page.getByTestId('sbx-ms-first_unit')).toContainText('未成可战兵');
    await expect(page.getByTestId('cbo-horizon-snap')).toContainText('16:00');

    // 2. 常规无 hz 方案近 1 分钟账本正常闭合
    await openHash('/sandbox?v=1&civ=Franks&age=3&bld=101:1&prod=83:109:1,38:101:1', {
      ready: '[data-testid="sbx-resource-ledger"]',
      viewport: { width: 1280, height: 900 },
    });
    await page.getByTestId('sbx-res-tile-wood').click();
    await expect(page.getByTestId('sbx-res-incomplete')).toHaveCount(0);

    // 3. 骚扰次金补营 751.2 (12:31.2) / 751.3 (12:31.3) / 811.2 (13:31.2) 木账无缺记录，且基地此刻结算保留细分语义
    await openHash('/sandbox?v=1&civ=Franks&bld=101:2&prod=83:109:1,38:101:2&ev=gr:720:c,rs:630:w:4:30', {
      ready: '[data-testid="sbx-resource-ledger"]',
      viewport: { width: 1280, height: 900 },
    });
    await page.getByTestId('sbx-res-tile-wood').click();
    for (const clock of ['12:31.2', '12:31.3', '13:31.2']) {
      await seekClock(page, clock);
      await expect(page.getByTestId('sbx-res-incomplete'), `@${clock} 绝不误报缺记录`).toHaveCount(0);
      if (clock === '12:31.3') {
        const instant = page.getByTestId('sbx-base-instant-events');
        await expect(instant).toBeVisible();
        await expect(instant).toContainText('次金采矿营地');
      }
    }

    // 4. 仅僧侣方案送入 PK 禁用出发按钮
    await openHash('/sandbox?v=1&civ=Franks&age=3&bld=104:1&prod=83:109:1,125:104:1&hz=25', {
      ready: '[data-testid="cbo-horizon-duel-btn"]',
      viewport: { width: 1280, height: 900 },
    });
    await page.getByTestId('cbo-horizon-duel-btn').click();
    await expect(page.getByTestId('sde-go-duel')).toBeDisabled();
    await page.getByTestId('sde-cancel').click();
  });

  test('链路 4：倍速播放/重播、时钟非法拦截、进度条键盘步进与 prefers-reduced-motion 默认关追滚', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });

    // 时钟非法输入拦截与 Esc 恢复
    const clockInput = page.getByTestId('sbx-clock-input');
    const prevClock = await clockInput.inputValue();
    await clockInput.click();
    await clockInput.fill('19:38.39');
    await clockInput.press('Enter');
    await expect(page.getByTestId('sbx-clock-err')).toBeVisible();
    await clockInput.fill('25:00.1');
    await clockInput.press('Enter');
    await expect(page.getByTestId('sbx-clock-err')).toBeVisible();
    await clockInput.press('Escape');
    await expect(page.getByTestId('sbx-clock-err')).toHaveCount(0);
    await expect(clockInput).toHaveValue(prevClock);

    // 滑轨键盘 ±0.1s / ±10s / Home / End
    const slider = page.getByTestId('sbx-timeline-slider');
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(clockInput).toHaveValue('0:00');
    await page.keyboard.press('ArrowRight');
    await expect(clockInput).toHaveValue('0:00.1');
    await page.keyboard.press('PageUp');
    await expect(clockInput).toHaveValue('0:10.1');
    await page.keyboard.press('PageDown');
    await expect(clockInput).toHaveValue('0:00.1');
    await page.keyboard.press('End');
    await expect(clockInput).toHaveValue('25:00');
    await expect(page.getByTestId('sbx-btn-play')).toContainText('重播');

    // 12× 播放至终点自动停表并切换为「重播」
    await seekClock(page, '24:59');
    await page.getByRole('radiogroup', { name: '播放速度' }).getByRole('radio', { name: '12×' }).click();
    await page.getByTestId('sbx-btn-play').click();
    await expect(page.getByTestId('sbx-btn-play')).toContainText('重播', { timeout: 5_000 });
    await expect(clockInput).toHaveValue('25:00');

    // 减动效下步骤清单默认关闭自动跟随（冷重载验证初始态）
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await expect(page.getByTestId('sbx-tab-steps')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('sbx-tab-steps').click();
    await expect(page.getByTestId('sbx-autofollow-switch')).toHaveAttribute('aria-checked', 'false');
  });

  test('链路 5：冷开 step=43、修改未改无损返回、脏过期禁用导出与撤回恢复、剪贴板失败降级与过期撤回', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('blocked')) },
      });
    });

    // 冷开合法 ?step=43 直达清单并展开第 43 步（index 42）
    await openHash(`${FRANKS_25}&step=43`, { ready: '[data-testid="sbx-tab-steps"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-step="42"]')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('19:08.6');

    // 复制失败退回手动复制文本框
    await page.locator('.cbo-result-head .cbo-copy').click();
    await expect(page.getByRole('textbox', { name: '手动复制开局链接' })).toBeVisible();

    // 修改配置未改动点击「返回方案」：100% 恢复页签、步号与时刻
    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('sbx-edit-return-bar')).toBeVisible();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('sbx-tab-steps')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-step="42"]')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('sbx-clock-input')).toHaveValue('19:08.6');

    // 改目标时代标脏 -> 查看旧方案禁用全部导出且撤回手动复制框 -> 回改撤回自动消脏
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-stale-badge')).toBeVisible();
    await expect(page.locator('.cbo-result-head .cbo-copy')).toBeDisabled();
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();
    await expect(page.getByTestId('cbo-horizon-duel-btn')).toBeDisabled();
    await expect(page.getByRole('textbox', { name: '手动复制开局链接' })).toHaveCount(0);
    expect(hashParams(page.url()).get('age')).not.toBe('4');

    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '城堡时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-stale-badge')).toHaveCount(0);
    await expect(page.locator('.cbo-result-head .cbo-copy')).toBeEnabled();
  });

  test('链路 6：1280×900 / 390×844 / 360×800 浅深双主题零溢出、数字单行、44×44 触区与 Axe WCAG 2A/2AA/2.1A/2.1AA 0 违规', async ({
    page,
    openHash,
  }) => {
    test.setTimeout(120_000);

    for (const [width, height, theme] of [
      [1280, 900, 'light'],
      [1280, 900, 'dark'],
      [390, 844, 'light'],
      [390, 844, 'dark'],
      [360, 800, 'dark'],
    ] as const) {
      await openHash(FRANKS_25, {
        ready: '[data-testid="sbx-time-player"]',
        viewport: { width, height },
        theme,
        waitFonts: true,
      });
      await applyTheme(page, theme);
      await expectNoHorizontalOverflow(page, `${width}x${height} ${theme} 动画页签无横溢`);
      await expectNoWrappedNums(page, '.cbo-result', `${width}x${height} ${theme} 动画页签数字不折行`);
      await expectResultTouchTargets(page, `${width}x${height} ${theme} 动画页签`);
      await expectResultAxeZero(page, `${width}x${height} ${theme} 动画页签`);

      await page.getByTestId('sbx-tab-steps').click();
      await expect(page.locator('.tl-steps li').first()).toBeVisible();
      await expectNoHorizontalOverflow(page, `${width}x${height} ${theme} 步骤页签无横溢`);
      await expectNoWrappedNums(page, '.cbo-result', `${width}x${height} ${theme} 步骤页签数字不折行`);
      await expectResultTouchTargets(page, `${width}x${height} ${theme} 步骤页签`);
      await expectResultAxeZero(page, `${width}x${height} ${theme} 步骤页签`);

      // 移动端确认单底栏存在且不溢出
      if (width <= 390) {
        const bar = page.locator('.cbo-mobile-actions');
        await expect(bar).toBeVisible();
        await expect(bar.locator('button')).toHaveCount(2);
      }
    }
  });
});
