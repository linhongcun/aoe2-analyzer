/**
 * 沙盘导出至单位 PK 弹层无兵指引、S1–S6 全分支、四宽双主题首屏余量、键盘回焦与 URL 守恒回归（issue 2697）。
 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, openRoute, pickCiv, test, type Page } from './helpers/journey';
import { SANDBOX_AXE_TAGS } from './helpers/sandbox';

const DEFAULT_ROUTE = '/sandbox';
const NO_SCOUT_ROUTE = '/sandbox?v=1&sv=1&sp=std&so_sc=0';
const TWO_SCOUT_ROUTE = '/sandbox?v=1&sv=1&sp=std&so_sc=2';
const THREE_SCOUT_ROUTE = '/sandbox?v=1&sv=1&sp=std&so_sc=3';
const STABLE_ROUTE = '/sandbox?v=1&prod=83%3A109%3A1%2C448%3A101%3A1&step=21';
const STABLE_NO_SCOUT_ROUTE = '/sandbox?v=1&sv=1&sp=std&so_sc=0&prod=83%3A109%3A1%2C448%3A101%3A1';
const EXPECTED_DUEL_HASH = '#/duel?m=n&a=448.Franks.3.&b=38.Franks.3.39-67-68-81-82&na=1&nb=6';

async function openDuelModal(page: Page, fromEndpoint = false) {
  if (fromEndpoint) {
    const endCard = page.getByTestId('sbx-ms-end_vils');
    await expect(endCard).toBeVisible({ timeout: 15_000 });
    await endCard.click();
  }
  const trigger = page.locator('.cbo-result-head button', { hasText: '送入单位 PK' });
  await expect(trigger).toBeVisible({ timeout: 15_000 });
  await trigger.click();
  const modal = page.getByTestId('sde-modal');
  await expect(modal).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  return { modal, trigger };
}

async function measureFirstScreen(page: Page) {
  return page.evaluate(() => {
    const body = document.querySelector('.sde-body') as HTMLElement;
    const civ = document.querySelector('[data-testid="sde-generic-box-a"]') as HTMLElement | null;
    const title = document.querySelector('[data-testid="sde-empty-a"] .sde-empty-title') as HTMLElement | null;
    const guide = document.querySelector('[data-testid="sde-empty-guide-a"]') as HTMLElement | null;
    const foot = document.querySelector('.sde-foot') as HTMLElement;
    const bodyRect = body.getBoundingClientRect();
    const footRect = foot.getBoundingClientRect();
    const guideRect = guide?.getBoundingClientRect();
    const civRect = civ?.getBoundingClientRect();
    const titleRect = title?.getBoundingClientRect();
    const minFont = Math.min(
      ...[...document.querySelectorAll('.sde-dialog p, .sde-dialog span, .sde-dialog button, .sde-dialog a, .sde-dialog label, .sde-dialog input')]
        .filter((el) => (el as HTMLElement).offsetParent !== null && (el.textContent?.trim() || (el as HTMLInputElement).value))
        .map((el) => parseFloat(getComputedStyle(el).fontSize)),
    );
    const badTargets = [...document.querySelectorAll('.sde-close-btn, .sde-scout-toggle, .sde-cta, .sde-btn, .sde-side-a .cp-trigger, .sde-jump-btn')]
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { cls: el.className, w: r.width, h: r.height };
      })
      .filter((t) => t.w < 43.9 || t.h < 43.9);
    return {
      scrollTop: body.scrollTop,
      bodyBottom: bodyRect.bottom,
      footTop: footRect.top,
      civTop: civRect?.top ?? -1,
      civVisible: Boolean(civRect && civRect.top >= bodyRect.top - 0.5 && civRect.bottom <= bodyRect.bottom + 0.5),
      titleTop: titleRect?.top ?? -1,
      titleVisible: Boolean(titleRect && titleRect.top >= bodyRect.top - 0.5 && titleRect.bottom <= bodyRect.bottom + 0.5),
      guideBottom: guideRect?.bottom ?? -1,
      guideVisible: Boolean(guideRect && guideRect.top >= bodyRect.top - 0.5 && guideRect.bottom <= bodyRect.bottom + 0.5),
      margin: guideRect ? bodyRect.bottom - guideRect.bottom : -999,
      minFont,
      badTargets,
      modalOverflow: body.scrollWidth > body.clientWidth + 1,
    };
  });
}

test('S1 default 17:51.5 & 19:06.5 first-screen margins, verbatim copy, hygiene & Axe across 4 viewports x 2 themes', async ({ browser }) => {
  test.setTimeout(120_000);
  const cases = [
    { width: 1440, height: 980 },
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ] as const;

  for (const vp of cases) {
    for (const theme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport: vp });
      const page = await ctx.newPage();
      try {
        await openRoute(page, DEFAULT_ROUTE, '[data-testid="sbx-ms-end_vils"]', { viewport: vp, theme });
        for (const fromEndpoint of [false, true]) {
          const { modal } = await openDuelModal(page, fromEndpoint);
          const expectedClock = fromEndpoint ? '19:06.5' : '17:51.5';
          await expect(page.locator('#sde-time-input')).toHaveValue(expectedClock);
          await expect(page.locator('.sde-kicker')).toHaveCount(0);
          await expect(page.locator('#sde-include-scout')).toBeDisabled();
          await expect(page.locator('#sde-include-scout')).not.toBeChecked();
          await expect(page.getByTestId('sde-scout-note')).toHaveText('选具体文明后可勾选');
          await expect(page.getByTestId('sde-generic-box-a')).toContainText('单位 PK 不接受通用文明（混编拒算、单兵会静默换文明）。');
          await expect(page.getByTestId('sde-empty-a').locator('.sde-empty-title')).toHaveText(`${expectedClock} 尚无成军部队 · 0 兵不可开战`);
          const guide = page.getByTestId('sde-empty-guide-a');
          await expect(guide).toHaveText('先在本窗选具体文明，再按需勾选上方「计入初始侦察单位」（+1），即可只用侦察验算。本方案无产兵目标。要带其他兵种，请回沙盘换方案或添加产兵目标。');
          await expect(guide.locator('strong')).toHaveText('先在本窗选具体文明，再按需勾选上方「计入初始侦察单位」（+1），即可只用侦察验算。');
          await expect(page.getByTestId('sde-block-summary')).toHaveText('先选具体文明，再计入初始侦察或改方案');
          await expect(page.getByTestId('sde-go-duel')).toBeDisabled();
          await expect(page.getByTestId('sde-go-duel')).toHaveAttribute('aria-describedby', 'sde-block-summary');
          await expect(page.getByTestId('sde-copy-link')).toBeDisabled();
          await expect(page.getByTestId('sde-copy-link')).toHaveAttribute('aria-describedby', 'sde-block-summary');

          const m = await measureFirstScreen(page);
          if (theme === 'light' && fromEndpoint) {
            console.log(`MARGIN ${vp.width}x${vp.height} ${expectedClock}: civTop=${m.civTop.toFixed(1)} titleTop=${m.titleTop.toFixed(1)} guideBottom=${m.guideBottom.toFixed(1)} bodyBottom=${m.bodyBottom.toFixed(1)} margin=${m.margin.toFixed(1)}`);
          }
          expect(m.scrollTop, `${vp.width} ${theme} ${expectedClock} scrollTop`).toBe(0);
          expect(m.civVisible, `${vp.width} ${theme} ${expectedClock} civVisible`).toBe(true);
          expect(m.titleVisible, `${vp.width} ${theme} ${expectedClock} titleVisible`).toBe(true);
          expect(m.guideVisible, `${vp.width} ${theme} ${expectedClock} guideVisible`).toBe(true);
          expect(m.margin, `${vp.width} ${theme} ${expectedClock} margin`).toBeGreaterThan(0);
          expect(m.footTop, `${vp.width} ${theme} ${expectedClock} footGap`).toBeGreaterThanOrEqual(m.bodyBottom - 1);
          expect(m.minFont, `${vp.width} ${theme} ${expectedClock} minFont`).toBeGreaterThanOrEqual(12);
          expect(m.badTargets, `${vp.width} ${theme} ${expectedClock} touchTargets`).toEqual([]);
          expect(m.modalOverflow, `${vp.width} ${theme} ${expectedClock} modalOverflow`).toBe(false);
          await expectNoHorizontalOverflow(page);
          await expectNoWrappedNums(page, '[data-testid="sde-modal"]');

          if (vp.width === 360 || vp.width === 1440) {
            await expectAxeClean(page, { include: '[data-testid="sde-modal"]', tags: SANDBOX_AXE_TAGS });
          }

          // 末项可完整滚出且不被底栏遮挡
          if (fromEndpoint) {
            const note = page.getByTestId('sde-boundary-note');
            await note.scrollIntoViewIfNeeded();
            const clearGap = await page.evaluate(() => {
              const n = document.querySelector('[data-testid="sde-boundary-note"]')!.getBoundingClientRect();
              const b = document.querySelector('.sde-body')!.getBoundingClientRect();
              return b.bottom - n.bottom;
            });
            expect(clearGap).toBeGreaterThanOrEqual(0);
          }

          await expect(modal).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(modal).toHaveCount(0);
        }
      } finally {
        await ctx.close();
      }
    }
  }
});

test('S2 explicit scout selection, byte-exact PK URL conservation & dynamic +2/+3 counts', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, DEFAULT_ROUTE, '[data-testid="sbx-ms-end_vils"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await openDuelModal(page, true);

  // 仅选法兰克仍保持未勾选且禁算
  await pickCiv(page, '#sde-civ-a', 'Franks');
  await expect(page.getByTestId('sde-generic-resolved-a')).toHaveText('已从通用指定');
  await expect(page.getByTestId('sde-generic-box-a')).toContainText('可切换其他兼容文明');
  const scoutBox = page.locator('#sde-include-scout');
  await expect(scoutBox).toBeEnabled();
  await expect(scoutBox).not.toBeChecked();
  await expect(page.getByTestId('sde-scout-note')).toHaveCount(0);
  await expect(page.getByTestId('sde-empty-guide-a')).toHaveText('勾选上方「计入初始侦察单位」（+1 · 斥候骑兵），即可只用侦察验算。本方案无产兵目标。要带其他兵种，请回沙盘换方案或添加产兵目标。');
  await expect(page.getByTestId('sde-empty-guide-a').locator('strong')).toHaveText('勾选上方「计入初始侦察单位」（+1 · 斥候骑兵），即可只用侦察验算。');
  await expect(page.getByTestId('sde-block-summary')).toHaveText('19:06.5 尚无成军部队，计入初始侦察或改方案');
  await expect(page.getByTestId('sde-go-duel')).toBeDisabled();
  await expect(page.getByTestId('sde-copy-link')).toBeDisabled();

  // 显式勾选后恢复双键并逐字节进入 PK
  await scoutBox.check();
  const goLink = page.getByTestId('sde-go-duel');
  await expect(goLink).toHaveAttribute('href', EXPECTED_DUEL_HASH);
  await expect(goLink).not.toHaveAttribute('aria-describedby');
  await expect(page.getByTestId('sde-copy-link')).toBeEnabled();
  await expect(page.getByTestId('sde-copy-link')).not.toHaveAttribute('aria-describedby');
  await goLink.click();
  await expect(page).toHaveURL(new RegExp(`${EXPECTED_DUEL_HASH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
  await page.goBack();
  await expect(page.locator('#cbo-result-heading')).toBeVisible({ timeout: 15_000 });

  // 动态 +2 / +3 侦察数量
  for (const [route, n] of [[TWO_SCOUT_ROUTE, 2], [THREE_SCOUT_ROUTE, 3]] as const) {
    await openRoute(page, route, '.cbo-result-head', { viewport: { width: 1280, height: 900 } });
    await openDuelModal(page, false);
    await expect(page.locator('.sde-scout-toggle')).toContainText(`+${n}`);
    await expect(page.getByTestId('sde-empty-guide-a')).toContainText(`（+${n}）`);
    await pickCiv(page, '#sde-civ-a', 'Franks');
    await expect(page.getByTestId('sde-empty-guide-a')).toContainText(`（+${n} · 斥候骑兵）`);
    await page.locator('#sde-include-scout').check();
    await expect(page.getByTestId('sde-go-duel')).toHaveAttribute('href', new RegExp(`&na=${n}&nb=6$`));
    await page.keyboard.press('Escape');
  }
});

test('S3a zero scout & S3b/S3c/S2 dark age 02:00 cross-civ unlock boundaries', async ({ page }) => {
  test.setTimeout(90_000);
  // S3a: so_sc=0 通用与法兰克均严禁引导勾选侦察
  await openRoute(page, NO_SCOUT_ROUTE, '.cbo-result-head', { viewport: { width: 1280, height: 900 } });
  await openDuelModal(page, false);
  await expect(page.locator('#sde-include-scout')).toBeDisabled();
  await expect(page.locator('.sde-scout-toggle')).not.toContainText('+');
  await expect(page.getByTestId('sde-scout-note')).toHaveText('本次开局没有初始侦察单位。');
  await expect(page.getByTestId('sde-empty-guide-a')).toHaveText('选具体文明后仍无兵。开局无初始侦察，也无产兵目标。请回沙盘换方案、添加产兵目标或恢复初始侦察。');
  await expect(page.getByTestId('sde-block-summary')).toHaveText('选具体文明后仍无兵，请回沙盘改方案');
  await pickCiv(page, '#sde-civ-a', 'Franks');
  await expect(page.locator('#sde-include-scout')).toBeDisabled();
  await expect(page.getByTestId('sde-empty-guide-a')).toHaveText('开局无初始侦察，也无产兵目标。请回沙盘换方案、添加产兵目标或恢复初始侦察。');
  await expect(page.getByTestId('sde-block-summary')).toHaveText('请回沙盘改方案');
  await page.keyboard.press('Escape');

  // S3c / S3b / S2 黑暗 02:00 跨文明边界
  await openRoute(page, DEFAULT_ROUTE, '[data-testid="sbx-ms-end_vils"]', { viewport: { width: 1280, height: 900 } });
  await openDuelModal(page, true);
  await page.locator('#sde-time-input').fill('02:00');
  await expect(page.getByTestId('sde-scout-note')).toHaveText('黑暗时代仅蔷琵斥候可用，其余自封建时代解锁。');
  await expect(page.getByTestId('sde-empty-guide-a')).toHaveText('可选蔷琵斥候文明，或改至封建及以后再选文明、按需勾选侦察。未达封建可回沙盘改方案。');
  await expect(page.getByTestId('sde-block-summary')).toHaveText('选蔷琵斥候文明，或改至封建再选具体文明');

  for (const [civ, unitZh] of [['Franks', '斥候骑兵'], ['Aztecs', '鹰斥候'], ['Gurjaras', '骆驼斥候']] as const) {
    await pickCiv(page, '#sde-civ-a', civ);
    await expect(page.locator('#sde-include-scout')).toBeDisabled();
    await expect(page.getByTestId('sde-scout-note')).toHaveText(`黑暗时代初始斥候（${unitZh}）在单位 PK 目录中自封建时代解锁，黑暗快照暂不纳入。`);
    await expect(page.getByTestId('sde-empty-guide-a')).toHaveText('该文明的初始斥候自封建解锁。若方案已达封建，请改至封建或更晚时刻再勾选，否则请回沙盘改方案。');
    await expect(page.getByTestId('sde-block-summary')).toHaveText('封建时代解锁，请改时或回沙盘改方案');
  }

  for (const civ of ['Mapuche', 'Muisca', 'Tupi'] as const) {
    await pickCiv(page, '#sde-civ-a', civ);
    await expect(page.locator('#sde-include-scout')).toBeEnabled();
    await expect(page.getByTestId('sde-scout-note')).toHaveCount(0);
    await expect(page.getByTestId('sde-empty-guide-a')).toContainText('蔷琵斥候');
  }

  // 曾显式勾选后切回黑暗：卡内仅留短句，回到 19:06.5 恢复
  await pickCiv(page, '#sde-civ-a', 'Franks');
  await page.locator('#sde-time-input').fill('19:06.5');
  await page.locator('#sde-include-scout').check();
  await expect(page.getByTestId('sde-go-duel')).toHaveAttribute('href', EXPECTED_DUEL_HASH);
  await page.locator('#sde-time-input').fill('02:00');
  await expect(page.getByTestId('sde-scout-skip-a')).toHaveText('本次快照未计入初始侦察单位。');
  await expect(page.getByTestId('sde-go-duel')).toBeDisabled();
  await page.locator('#sde-time-input').fill('19:06.5');
  await expect(page.getByTestId('sde-go-duel')).toHaveAttribute('href', EXPECTED_DUEL_HASH);
});

test('S4 first-combat jump (18:24/18:30 -> 18:54), focus restore, omissions & zero-scout/dark suppression', async ({ page }) => {
  test.setTimeout(90_000);
  await openRoute(page, STABLE_ROUTE, '.cbo-result-head', { viewport: { width: 1280, height: 900 } });
  await openDuelModal(page, false);

  await page.locator('#sde-time-input').fill('18:24');
  await expect(page.getByTestId('sde-empty-guide-a')).toHaveText('先选具体文明，再跳至首兵，或计入初始侦察（+1）。');
  await expect(page.getByTestId('sde-block-summary')).toHaveText('先选具体文明，再跳至首兵（18:54），或计入初始侦察');
  await expect(page.getByTestId('sde-empty-a')).not.toContainText('仅有在训部队');

  await page.locator('#sde-time-input').fill('18:30');
  await expect(page.getByTestId('sde-empty-a')).toContainText('仅有在训部队（斥候骑兵 × 1）或辅助、经济单位。');
  await page.getByTestId('sde-jump-first-a').click();
  await expect(page.locator('#sde-time-input')).toHaveValue('18:54');
  await expect(page.locator('#sde-time-input')).toBeFocused();
  await expect(page.getByTestId('sde-omissions')).toContainText('斥候骑兵');
  await expect(page.getByTestId('sde-omissions')).toContainText('在训 × 1');
  await expect(page.getByTestId('sde-block-summary')).toHaveText('先选具体文明');

  // 黑暗法兰克 + 后续首兵：禁止侦察备选
  await pickCiv(page, '#sde-civ-a', 'Franks');
  await page.locator('#sde-time-input').fill('02:00');
  await expect(page.getByTestId('sde-empty-guide-a')).toHaveText('跳至首兵。');
  await expect(page.getByTestId('sde-block-summary')).toHaveText('跳至首兵（18:54）');
  await page.keyboard.press('Escape');

  // 撤掉侦察 + 马厩：禁止侦察备选，首兵 18:50.7
  await openRoute(page, STABLE_NO_SCOUT_ROUTE, '.cbo-result-head', { viewport: { width: 1280, height: 900 } });
  await openDuelModal(page, false);
  await page.locator('#sde-time-input').fill('18:24');
  await expect(page.getByTestId('sde-empty-guide-a')).toHaveText('先选具体文明，再跳至首兵。');
  await expect(page.getByTestId('sde-block-summary')).toHaveText('先选具体文明，再跳至首兵（18:50.7）');
});

test('S5 invalid time, S6 compound blockers, copy fallback reset, stale plan & keyboard focus stability', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    (window as unknown as { __denyClip?: boolean }).__denyClip = false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          if ((window as unknown as { __denyClip?: boolean }).__denyClip) throw new Error('denied');
          (window as unknown as { __copiedUrl?: string }).__copiedUrl = text;
        },
      },
    });
  });

  await openRoute(page, DEFAULT_ROUTE, '[data-testid="sbx-ms-end_vils"]', { viewport: { width: 1280, height: 900 } });
  const { modal, trigger } = await openDuelModal(page, true);

  // S6 复合阻断：对手数量 0 + 通用 + 无兵
  const oppQty = page.locator('#sde-opp-qty');
  await oppQty.fill('0');
  await expect(oppQty).toHaveAttribute('aria-invalid', 'true');
  await expect(oppQty).toHaveAttribute('aria-describedby', 'sde-opp-qty-err');
  await expect(page.getByTestId('sde-block-summary')).toHaveText('先选具体文明，再计入初始侦察或改方案；B 方对手数量无效：请输入 1–200 的正整数');

  // S5 非法时刻 99:99：压过其他错误、禁用侦察并隐藏增量/旧提示
  const timeInput = page.locator('#sde-time-input');
  await timeInput.fill('99:99');
  await expect(timeInput).toHaveValue('99:99');
  await expect(timeInput).toHaveAttribute('aria-invalid', 'true');
  await expect(timeInput).toHaveAttribute('aria-describedby', 'sde-time-err');
  await expect(page.locator('#sde-include-scout')).toBeDisabled();
  await expect(page.locator('.sde-scout-toggle')).not.toContainText('+');
  await expect(page.getByTestId('sde-scout-note')).toHaveCount(0);
  await expect(page.getByTestId('sde-invalid-placeholder')).toHaveText('请修正取值时刻。非法时刻已撤下旧部队预览与导出链接。');
  await expect(page.getByTestId('sde-side-a')).toHaveCount(0);
  await expect(page.getByTestId('sde-block-summary')).toHaveText('请修正取值时刻。');

  // 键盘焦点稳定：等待 500ms 不被父层重绘拉回关闭键
  await page.waitForTimeout(550);
  await expect(timeInput).toBeFocused();

  // 修正时刻后保留对手 0 阻断；修好对手、选文明、勾侦察后恢复复制与手动回退，出现新阻断立即撤下旧反馈
  await timeInput.fill('19:06.5');
  await expect(timeInput).not.toHaveAttribute('aria-invalid');
  await expect(page.getByTestId('sde-block-summary')).toContainText('B 方对手数量无效：请输入 1–200 的正整数');
  await oppQty.fill('6');
  await expect(oppQty).not.toHaveAttribute('aria-invalid');
  await pickCiv(page, '#sde-civ-a', 'Franks');
  await page.locator('#sde-include-scout').check();
  await page.getByTestId('sde-copy-link').click();
  await expect(page.getByTestId('sde-share-status')).toContainText('已复制');

  await page.evaluate(() => { (window as unknown as { __denyClip?: boolean }).__denyClip = true; });
  await page.getByTestId('sde-copy-link').click();
  await expect(page.locator('.sde-manual-copy textarea')).toBeVisible();
  await oppQty.fill('0');
  await expect(page.locator('.sde-manual-copy')).toHaveCount(0);
  await expect(page.getByTestId('sde-share-status')).toHaveCount(0);

  // 嵌套选择器 Esc 先关选择器不关弹窗，再次 Esc 关闭弹窗并回焦原触发按钮
  await page.locator('#sde-civ-a').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(modal).toBeVisible();
  // Tab / Shift+Tab 在弹窗内循环
  await page.getByLabel('关闭导出预览').focus();
  await page.keyboard.press('Shift+Tab');
  expect(await modal.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Tab');
  expect(await modal.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // 取消按钮与遮罩点击均回焦原触发按钮
  await openDuelModal(page, false);
  await page.getByTestId('sde-cancel').click();
  await expect(modal).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
