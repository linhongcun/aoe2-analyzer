import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, normalizeHashUrl, test, watchPageErrors, type Page } from './fixtures';

const FRANKS_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const BF_TRIAL = '/sandbox?v=1&civ=Franks&map=black-forest&size=1v1&trial=bf_1v1&hz=20';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

type RectSnapshot = {
  docTop: number;
  docBottom: number;
  viewportTop: number;
  viewportBottom: number;
  height: number;
  width: number;
};

async function rect(page: Page, selector: string): Promise<RectSnapshot> {
  return page.locator(selector).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      docTop: r.top + window.scrollY,
      docBottom: r.bottom + window.scrollY,
      viewportTop: r.top,
      viewportBottom: r.bottom,
      height: r.height,
      width: r.width,
    };
  });
}

async function measureReviewSpans(page: Page) {
  const [player, base, villagers, resources] = await Promise.all([
    rect(page, '[data-testid="sbx-time-player"]'),
    rect(page, '[data-testid="sbx-base-stage"]'),
    rect(page, '[data-testid="sbx-base-villagers"]'),
    rect(page, '[data-testid="sbx-resource-ledger"]'),
  ]);
  return {
    player,
    base,
    villagers,
    resources,
    playerToBase: base.docBottom - player.docTop,
    playerToVillagers: villagers.docBottom - player.docTop,
    playerToResources: resources.docBottom - player.docTop,
  };
}

function expectZeroUpperDrift(before: RectSnapshot, after: RectSnapshot, label: string) {
  expect(after.docTop - before.docTop, `${label} 文档顶边漂移`).toBe(0);
  expect(after.docBottom - before.docBottom, `${label} 文档底边漂移`).toBe(0);
  expect(after.viewportTop - before.viewportTop, `${label} 视口顶边漂移`).toBe(0);
  expect(after.height - before.height, `${label} 高度漂移`).toBe(0);
}

async function miniThreshold(page: Page) {
  return page.evaluate(() => {
    const player = document.querySelector('[data-testid="sbx-time-player"]')!;
    const panel = document.querySelector('#sbx-panel-animation')!;
    const mid = document.querySelector('.sbx-base-mid-grid')!;
    const topbar = document.querySelector('header.topbar')!;
    const docTop = (el: Element) => el.getBoundingClientRect().top + window.scrollY;
    const docBottom = (el: Element) => el.getBoundingClientRect().bottom + window.scrollY;
    const playerLimit = docBottom(player) - topbar.getBoundingClientRect().bottom;
    const midLimit = docTop(mid) - (window.innerHeight - 60);
    const panelLimit = docBottom(panel) - window.innerHeight;
    return {
      target: Math.max(playerLimit, midLimit) + 0.01,
      playerLimit,
      midLimit,
      panelLimit,
      innerHeight: window.innerHeight,
      midWidth: mid.getBoundingClientRect().width,
      midHeight: mid.getBoundingClientRect().height,
    };
  });
}

async function scrollAndSettle(page: Page, y: number) {
  await page.evaluate((top) => window.scrollTo(0, top), y);
  await page.waitForTimeout(120);
}

async function visibleBottomBarCount(page: Page) {
  return page.evaluate(() => {
    const visible = (el: Element) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    };
    return [...document.querySelectorAll('[data-testid="sbx-mini-player"], .cbo-mobile-actions')].filter(visible).length;
  });
}

async function expectMiniButtonGeometry(page: Page, label: string) {
  const rows = await page.getByTestId('sbx-mini-player').evaluate((el) => {
    const bar = el.getBoundingClientRect();
    return {
      barHeight: bar.height,
      bottom: bar.bottom,
      innerHeight: window.innerHeight,
      zIndex: getComputedStyle(el).zIndex,
      controls: [...el.querySelectorAll('button')].map((button) => {
        const r = button.getBoundingClientRect();
        return { text: (button.textContent ?? '').trim(), width: r.width, height: r.height };
      }),
    };
  });
  expect(rows.barHeight, `${label} 迷你条高度`).toBeLessThanOrEqual(60);
  expect(rows.bottom, `${label} 迷你条贴底`).toBeLessThanOrEqual(rows.innerHeight + 0.5);
  expect(rows.zIndex, `${label} 迷你条层级`).toBe('10');
  expect(rows.controls, `${label} 迷你条五格`).toHaveLength(4);
  for (const row of rows.controls) {
    expect(row.width, `${label} ${row.text} 宽`).toBeGreaterThanOrEqual(44);
    expect(row.height, `${label} ${row.text} 高`).toBeGreaterThanOrEqual(44);
  }
}

async function seekClock(page: Page, clock: string) {
  const input = page.getByTestId('sbx-clock-input');
  await input.click();
  await input.fill(clock);
  await input.press('Enter');
  await expect(input).toHaveValue(clock);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}

test.describe('沙盘播放器前置、迷你回看条与结果尾操作', () => {
  test('AC-1 桌面 DOM 顺序、双宽度量预算与资源展开上方零漂移', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 1440, height: 900 },
    ]) {
      for (const [planLabel, route] of [
        ['默认方案', '/sandbox?v=1'],
        ['法兰克 25 分钟军事产线', FRANKS_25],
      ] as const) {
        await openHash(route, { ready: '[data-testid="sbx-time-player"]', viewport });
        await expect(page.getByTestId('sbx-time-player')).toHaveCount(1);
        await expect(page.getByTestId('sbx-mini-player')).toHaveCount(0);
        await expect(page.getByTestId('sbx-result-actions'), `${viewport.width} 桌面不显示结果尾导出`).toBeHidden();
        const order = await page
          .locator('#sbx-panel-animation')
          .evaluate((el) => [...el.children].map((child) => child.getAttribute('data-testid')).slice(0, 3));
        expect(order, `${viewport.width} ${planLabel} 动画卡前三项`).toEqual(['sbx-time-player', 'sbx-base-stage', 'sbx-resource-ledger']);
        const first = await measureReviewSpans(page);
        expect(first.playerToBase, `${viewport.width} ${planLabel} 主播放器至基地底`).toBeLessThanOrEqual(700);
        expect(first.playerToResources, `${viewport.width} ${planLabel} 主播放器至收起资源底`).toBeLessThanOrEqual(836);

        if (route !== FRANKS_25) continue;
        const beforePlayer = first.player;
        const beforeBase = first.base;
        await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="sbx-res-tile-food"]')?.click());
        await expect(page.locator('.sbx-res-detail')).toBeVisible();
        let now = await measureReviewSpans(page);
        expectZeroUpperDrift(beforePlayer, now.player, `${viewport.width} 展开食物摘要播放器`);
        expectZeroUpperDrift(beforeBase, now.base, `${viewport.width} 展开食物摘要基地`);

        await page.evaluate(() => document.querySelector<HTMLElement>('.sbx-expand-evs-btn')?.click());
        await expect(page.locator('.sbx-res-detail.is-events-open')).toBeVisible();
        now = await measureReviewSpans(page);
        expectZeroUpperDrift(beforePlayer, now.player, `${viewport.width} 展开全部流水播放器`);
        expectZeroUpperDrift(beforeBase, now.base, `${viewport.width} 展开全部流水基地`);

        await seekClock(page, '18:50');
        await expect(page.locator('.sbx-res-detail.is-events-open'), `${viewport.width} 切时刻不收起明细`).toBeVisible();
        await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="sbx-res-tile-food"]')?.click());
        await expect(page.locator('.sbx-res-detail')).toHaveCount(0);
      }
    }
  });

  test('AC-2 手机核心跨度、768 与 390 精确门槛、共享控制、互斥与回主时间轴', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    for (const viewport of [
      { width: 390, height: 844, budget: 740 },
      { width: 360, height: 800, budget: 720 },
    ]) {
      await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport });
      const spans = await measureReviewSpans(page);
      expect(spans.playerToVillagers, `${viewport.width} 主播放器至七桶村民底`).toBeLessThanOrEqual(viewport.budget);
      await expect(page.getByTestId('sbx-mini-player')).toHaveCount(0);
      await expectNoHorizontalOverflow(page, `${viewport.width} 结果首屏横向溢出`);
    }

    for (const viewport of [
      { width: 768, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport });
      await expect(page.getByTestId('sbx-result-actions'), `${viewport.width} 窄屏显示结果尾导出`).toBeVisible();
      const threshold = await miniThreshold(page);
      expect(threshold.midWidth, `${viewport.width} 迷你条锚点宽度为正`).toBeGreaterThan(0);
      expect(threshold.midHeight, `${viewport.width} 迷你条锚点高度为正`).toBeGreaterThan(0);
      expect(threshold.target, `${viewport.width} 门槛在动画卡内`).toBeLessThan(threshold.panelLimit);
      await scrollAndSettle(page, threshold.target - 2);
      await expect(page.getByTestId('sbx-mini-player'), `${viewport.width} 门槛前 2px 隐藏`).toHaveCount(0);
      await scrollAndSettle(page, threshold.target + 2);
      await expect(page.getByTestId('sbx-mini-player'), `${viewport.width} 门槛后 2px 显示`).toBeVisible();
      await expect(page.getByTestId('sbx-mini-player')).toHaveAttribute('aria-label', '方案回看');
      await expect(page.getByTestId('sbx-mini-player').locator('input')).toHaveCount(0);
      await expectMiniButtonGeometry(page, `${viewport.width}`);
      expect(await visibleBottomBarCount(page), `${viewport.width} 可见底栏至多一条`).toBeLessThanOrEqual(1);
      await scrollAndSettle(page, threshold.panelLimit + 4);
      await expect(page.getByTestId('sbx-mini-player'), `${viewport.width} 离开动画卡隐藏`).toHaveCount(0);
    }

    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 } });
    await seekClock(page, '18:50');
    const threshold = await miniThreshold(page);
    await scrollAndSettle(page, threshold.target + 12);
    await expect(page.getByTestId('sbx-mini-player')).toBeVisible();
    const beforeStep = await page.evaluate(() => ({
      scrollY: window.scrollY,
      clock: document.querySelector<HTMLInputElement>('[data-testid="sbx-clock-input"]')?.value,
      step: document.querySelector('.sbx-base-step-bar')?.textContent,
      resources: document.querySelector('[data-testid="sbx-resource-ledger"]')?.textContent,
    }));
    await page.getByTestId('sbx-mini-prev').click();
    await page.waitForTimeout(80);
    await page.getByTestId('sbx-mini-prev').click();
    await page.waitForTimeout(100);
    const afterPrev = await page.evaluate(() => ({
      scrollY: window.scrollY,
      clock: document.querySelector<HTMLInputElement>('[data-testid="sbx-clock-input"]')?.value,
      step: document.querySelector('.sbx-base-step-bar')?.textContent,
      resources: document.querySelector('[data-testid="sbx-resource-ledger"]')?.textContent,
    }));
    expect(afterPrev.clock, '迷你上一步同步主时钟').not.toBe(beforeStep.clock);
    expect(afterPrev.step, '迷你上一步同步步骤').not.toBe(beforeStep.step);
    expect(afterPrev.scrollY, '迷你上一步不拉动页面').toBe(beforeStep.scrollY);

    await page.getByTestId('sbx-mini-next').click();
    await page.waitForTimeout(100);
    const afterNext = await page.evaluate(() => ({
      scrollY: window.scrollY,
      clock: document.querySelector<HTMLInputElement>('[data-testid="sbx-clock-input"]')?.value,
      step: document.querySelector('.sbx-base-step-bar')?.textContent,
    }));
    expect(afterNext.step !== afterPrev.step || afterNext.clock !== afterPrev.clock, '迷你下一步同步主步骤或主时钟').toBe(true);
    expect(afterNext.scrollY, '迷你下一步不拉动页面').toBe(beforeStep.scrollY);

    await page.getByTestId('sbx-mini-play').click();
    await expect(page.getByTestId('sbx-play-status')).toContainText('播放中');
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => window.scrollY), '迷你播放不拉动页面').toBe(beforeStep.scrollY);
    expect(await page.getByTestId('sbx-clock-input').inputValue(), '共享播放时钟确实前进').not.toBe(beforeStep.clock);
    await page.getByTestId('sbx-mini-play').click();
    await expect(page.getByTestId('sbx-play-status')).not.toContainText('播放中');

    await page.getByTestId('sbx-mini-return').click();
    await expect(page.getByTestId('sbx-timeline-slider')).toBeFocused({ timeout: 2_000 });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const top = document.querySelector('[data-testid="sbx-time-player"]')!.getBoundingClientRect().top;
            const topbar = document.querySelector('header.topbar')!.getBoundingClientRect().bottom;
            return Math.abs(top - topbar - 8);
          }),
        '回主时间轴停留在顶栏下 8px',
      )
      .toBeLessThanOrEqual(2);
    await expect(page.getByTestId('sbx-mini-player'), '回到主播放器后迷你条隐藏').toHaveCount(0);

    await scrollAndSettle(page, threshold.target + 12);
    await expect(page.getByTestId('sbx-mini-player')).toBeVisible();
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="sbx-clock-input"]')?.focus({ preventScroll: true }));
    await expect(page.getByTestId('sbx-mini-player'), '输入聚焦时隐藏').toHaveCount(0);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="sbx-clock-input"]')?.blur());
    await expect(page.getByTestId('sbx-mini-player'), '输入失焦后按几何恢复').toBeVisible();

    await page.getByRole('button', { name: '菜单', exact: true }).click();
    await expect(page.getByTestId('sbx-mini-player'), '主导航抽屉打开时隐藏').toHaveCount(0);
    await page.locator('.nav-backdrop').click({ position: { x: 10, y: 200 } });
    await expect(page.getByTestId('sbx-mini-player'), '主导航关闭后按几何恢复').toBeVisible();

    await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="cbo-steady-duel-btn"]')?.click());
    await expect(page.getByTestId('sde-modal')).toBeVisible();
    await expect(page.getByTestId('sbx-mini-player'), '导出对话框打开时隐藏').toHaveCount(0);
    await page.getByRole('button', { name: '关闭导出预览', exact: true }).click();
    await expect(page.getByTestId('sbx-mini-player'), '导出对话框关闭后按几何恢复').toBeVisible();

    await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="sbx-tab-steps"]')?.click());
    await expect(page.getByRole('tab', { name: '步骤清单', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-time-player'), '步骤清单没有主播放器').toHaveCount(0);
    await expect(page.getByTestId('sbx-mini-player'), '步骤清单没有迷你条').toHaveCount(0);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="sbx-tab-animation"]')?.click());
    await expect(page.getByRole('tab', { name: '沙盘动画', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sbx-mini-player'), '回到动画页按几何恢复').toBeVisible();

    await page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="sbx-tab-chart"]')?.click());
    await expect(page.getByRole('tab', { name: '经济曲线', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('timeline-chart')).toBeVisible();
    await expect(page.getByTestId('sbx-mini-player'), '切到经济曲线立即隐藏').toHaveCount(0);
    expect(await visibleBottomBarCount(page), '曲线区可见底栏至多一条').toBeLessThanOrEqual(1);
  });

  test('AC-3 窄屏导出去重、触发组复制反馈、黑森林零 PK 与过期互斥恢复', async ({ page, openHash }) => {
    test.setTimeout(110_000);
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 } });
    await expect(page.locator('.cbo-mobile-actions')).toHaveCount(0);
    await expect(page.getByTestId('sbx-result-actions')).toBeVisible();
    await expect(page.getByTestId('sbx-result-actions')).toHaveAttribute('aria-label', '方案操作');
    await expect(page.getByTestId('sbx-tail-edit')).toBeVisible();
    await expect(page.getByTestId('sbx-tail-copy')).toBeEnabled();
    await expect(page.getByTestId('sbx-tail-duel')).toBeEnabled();
    const positions = await page.evaluate(() => {
      const tail = document.querySelector('[data-testid="sbx-result-actions"]')!;
      const provenance = document.querySelector('.cbo-provenance')!;
      const actions = document.querySelector('.cbo-result-head .cbo-actions')!;
      return {
        tailPosition: getComputedStyle(tail).position,
        beforeProvenance: Boolean(tail.compareDocumentPosition(provenance) & Node.DOCUMENT_POSITION_FOLLOWING),
        headerActionsHeight: actions.getBoundingClientRect().height,
        headerActionsGap: getComputedStyle(actions).columnGap,
        headerActionWidths: [...actions.querySelectorAll('button')].map((button) => button.getBoundingClientRect().width),
        tailActionsGap: getComputedStyle(tail.querySelector('.sbx-result-actions-row')!).columnGap,
      };
    });
    expect(positions.tailPosition, '结果尾操作在文档流').not.toBe('fixed');
    expect(positions.beforeProvenance, '结果尾操作位于溯源上方').toBe(true);
    expect(positions.headerActionsHeight, '手机头卡操作单行 44px').toBe(44);
    expect(positions.headerActionsGap, '390 头卡操作间距').toBe('6px');
    expect(Math.max(...positions.headerActionWidths) - Math.min(...positions.headerActionWidths), '390 头卡三操作等宽').toBeLessThanOrEqual(0.5);
    expect(positions.tailActionsGap, '390 结果尾操作间距').toBe('6px');
    expect(await page.locator('.sbx-result-actions-row > button').count(), '常规结果尾保留原三键且不重复文字导出').toBe(3);
    expect(await page.locator('.cbo-result-head > button, .cbo-result-head .cbo-actions > button').count(), '常规页头含修改配置共四键').toBe(4);
    await expect(page.getByTestId('sbx-copy-text')).toBeVisible();
    await expect(page.locator('.sbx-result-actions')).not.toContainText('复制为文字');

    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: () => Promise.reject(new Error('denied')),
      });
    });
    await page.getByTestId('sbx-tail-copy').click();
    await expect(page.locator('.sbx-result-actions textarea[aria-label="手动复制开局链接"]')).toBeVisible();
    await expect(page.locator('.cbo-head-share-feedback textarea')).toHaveCount(0);
    await expect(page.locator('textarea[aria-label="手动复制开局链接"]'), '复制失败文本框全页唯一').toHaveCount(1);
    await expect(page.locator('.sbx-result-actions .sbx-share-inline-status')).toHaveText('未能自动复制。请从下方文本框复制完整链接。');

    await page.locator('.cbo-result-head .cbo-copy').click();
    await expect(page.locator('.cbo-head-share-feedback textarea')).toBeVisible();
    await expect(page.locator('.sbx-result-actions textarea')).toHaveCount(0);
    await expect(page.locator('textarea[aria-label="手动复制开局链接"]'), '头卡触发后文本框仍唯一').toHaveCount(1);

    await openHash(BF_TRIAL, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 } });
    await expect(page.getByRole('button', { name: /送入单位 PK/ })).toHaveCount(0);
    await expect(page.getByTestId('sbx-tail-duel')).toHaveCount(0);
    await expect(page.getByTestId('sbx-tail-copy')).toContainText('复制试算链接');
    expect(await page.locator('.sbx-result-actions-row > button').count(), '黑森林结果尾只有两键').toBe(2);
    expect(await page.locator('.cbo-result-head .cbo-actions > button').count(), '黑森林头卡操作组只有复制文字与复制链接').toBe(2);
    expect(await page.locator('.cbo-result-head > button, .cbo-result-head .cbo-actions > button').count(), '黑森林页头含修改配置共三键').toBe(3);

    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 } });
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-mobile-stale-bar')).toBeVisible();
    await expect(page.getByTestId('sbx-tail-copy')).toBeDisabled();
    await expect(page.getByTestId('sbx-tail-copy')).toHaveAttribute('aria-describedby', 'cbo-share-disabled-note');
    await expect(page.getByTestId('sbx-tail-duel')).toBeDisabled();
    await expect(page.getByTestId('sbx-tail-duel')).toHaveAttribute('aria-describedby', 'cbo-share-disabled-note');
    const staleThreshold = await miniThreshold(page);
    await scrollAndSettle(page, staleThreshold.target + 20);
    await expect(page.getByTestId('sbx-mini-player'), '过期态迷你条互斥隐藏').toHaveCount(0);
    expect(await visibleBottomBarCount(page), '过期态可见底栏唯一').toBe(1);
    expect(await page.getByTestId('cbo-mobile-stale-bar').locator('button').count(), '过期底栏仅摘要与重算').toBe(2);

    await page.getByTestId('cbo-mobile-regenerate').click();
    await expect(page.getByTestId('cbo-stale-banner')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('cbo-mobile-stale-bar')).toHaveCount(0);
    await expect(page.locator('.cbo-mobile-actions'), '恢复新鲜态后无旧双键导出底栏').toHaveCount(0);
    await expect(page.getByTestId('sbx-tail-copy')).toBeEnabled({ timeout: 20_000 });
  });

  test('AC-5 触屏滑轨方向隔离、无全局快捷键、双主题溢出与 Axe', async ({ browser, page, openHash }) => {
    test.setTimeout(120_000);
    const baseURL = process.env.BASE_URL ?? 'http://localhost:4173/';
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const touchPage = await context.newPage();
    const assertErrors = watchPageErrors(touchPage);
    await touchPage.goto(normalizeHashUrl(FRANKS_25));
    await expect(touchPage.locator('[data-testid="sbx-time-player"]')).toBeVisible({ timeout: 15_000 });
    await touchPage.locator('[data-testid="sbx-time-player"]').scrollIntoViewIfNeeded();
    const cdp = await context.newCDPSession(touchPage);
    const dispatchTouch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => {
      await cdp.send('Input.dispatchTouchEvent', type === 'touchEnd' ? { type, touchPoints: [] } : { type, touchPoints: [{ x, y, id: 1 }] });
    };
    const sliderBox = await touchPage.getByTestId('sbx-timeline-slider').boundingBox();
    expect(sliderBox).not.toBeNull();
    const sx0 = sliderBox!.x + sliderBox!.width * 0.24;
    const sx1 = sliderBox!.x + sliderBox!.width * 0.78;
    const sy = sliderBox!.y + sliderBox!.height / 2;
    const beforeHorizontal = await touchPage.evaluate(() => ({
      scrollY: window.scrollY,
      clock: document.querySelector<HTMLInputElement>('[data-testid="sbx-clock-input"]')?.value,
    }));
    await dispatchTouch('touchStart', sx0, sy);
    for (let i = 1; i <= 8; i += 1) await dispatchTouch('touchMove', sx0 + ((sx1 - sx0) * i) / 8, sy);
    await dispatchTouch('touchEnd');
    await touchPage.waitForTimeout(120);
    const afterHorizontal = await touchPage.evaluate(() => ({
      scrollY: window.scrollY,
      clock: document.querySelector<HTMLInputElement>('[data-testid="sbx-clock-input"]')?.value,
    }));
    expect(Math.abs(afterHorizontal.scrollY - beforeHorizontal.scrollY), '横扫滑轨页面纵向偏移').toBeLessThan(1);
    expect(afterHorizontal.clock, '横扫滑轨确实改时刻').not.toBe(beforeHorizontal.clock);

    const beforeVertical = afterHorizontal;
    const vx = sliderBox!.x + sliderBox!.width / 2;
    await dispatchTouch('touchStart', vx, sy);
    for (let i = 1; i <= 8; i += 1) await dispatchTouch('touchMove', vx, sy - 18 * i);
    await dispatchTouch('touchEnd');
    await touchPage.waitForTimeout(220);
    const afterVertical = await touchPage.evaluate(() => ({
      scrollY: window.scrollY,
      clock: document.querySelector<HTMLInputElement>('[data-testid="sbx-clock-input"]')?.value,
    }));
    expect(afterVertical.scrollY - beforeVertical.scrollY, '纵滑滑轨交页面滚动').toBeGreaterThan(40);
    expect(afterVertical.clock, '纵滑滑轨不改时刻').toBe(beforeVertical.clock);
    assertErrors();
    await context.close();

    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 } });
    const beforeKeys = await page.getByTestId('sbx-clock-input').inputValue();
    await page.evaluate(() => document.body.focus());
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    expect(await page.getByTestId('sbx-clock-input').inputValue(), '页面级方向键与空格不改时刻').toBe(beforeKeys);
    await expect(page.getByTestId('sbx-play-status')).toContainText('已暂停');

    for (const viewport of [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 768, height: 900 },
      { width: 1280, height: 900 },
      { width: 1440, height: 900 },
    ]) {
      for (const theme of ['light', 'dark'] as const) {
        await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport, theme, waitFonts: true });
        await expectNoHorizontalOverflow(page, `${viewport.width} ${theme} 横向溢出`);
        await expectNoWrappedNums(page, '.cbo-result', `${viewport.width} ${theme} 数字折行`);
      }
    }
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 }, theme: 'dark', waitFonts: true });
    await page.waitForTimeout(600);
    await expectAxeClean(page, { include: '.cbo-result', tags: AXE_TAGS, label: '1280 深色结果区 Axe' });
    await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 390, height: 844 }, theme: 'light', waitFonts: true });
    await page.waitForTimeout(600);
    await expectAxeClean(page, { include: '.cbo-result', tags: AXE_TAGS, label: '390 浅色结果区 Axe' });
  });
});
