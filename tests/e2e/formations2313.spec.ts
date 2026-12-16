import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectTouchTargets,
  pickCiv,
  pickInlineAge,
  test,
  type Page,
} from './fixtures';

const REFERENCE_VIEWPORTS = [
  { width: 390, height: 844, startY: 325 },
  { width: 360, height: 800, startY: 347 },
  { width: 1280, height: 900, startY: 260 },
] as const;

interface StepperMeasurement {
  readonly scrollY: number;
  readonly top: number;
  readonly bottom: number;
  readonly firstTop: number;
  readonly firstBottom: number;
  readonly topbarBottom: number;
  readonly viewportHeight: number;
  readonly activeTestId: string | null;
}

async function measureStepper(page: Page): Promise<StepperMeasurement> {
  return page.evaluate(() => {
    const stepper = document.querySelector('.fm-age-stepper')?.getBoundingClientRect();
    const first = document.querySelector('.fm-roster-row')?.getBoundingClientRect();
    if (!stepper || !first) throw new Error('missing age stepper or first roster row');
    return {
      scrollY: window.scrollY,
      top: stepper.top,
      bottom: stepper.bottom,
      firstTop: first.top,
      firstBottom: first.bottom,
      topbarBottom: document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0,
      viewportHeight: window.innerHeight,
      activeTestId: document.activeElement?.getAttribute('data-testid') ?? null,
    };
  });
}

async function waitSwitchedRoster(page: Page) {
  await expect(page.locator('.fm-roster-row').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(80);
}

function expectSafeGeometry(after: StepperMeasurement, label: string) {
  expect(after.top, `${label} 步骤条顶安全线`).toBeGreaterThanOrEqual(after.topbarBottom + 11.5);
  expect(after.firstBottom, `${label} 首行完整留底`).toBeLessThanOrEqual(after.viewportHeight - 15.5);
  expect(after.firstTop, `${label} 首行已进入视口`).toBeLessThan(after.viewportHeight);
}

test('三档参考宽度切代锚定、提示就近与重复往返稳定', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const viewport of REFERENCE_VIEWPORTS) {
    await openHash('/formations?civ=Franks', { ready: '.fm-roster-row', viewport, theme: 'light' });
    await page.evaluate((y) => window.scrollTo(0, y), viewport.startY);
    await page.waitForTimeout(40);
    const before = await measureStepper(page);
    await page.getByTestId('fm-tri-age-4').click();
    await waitSwitchedRoster(page);
    const after = await measureStepper(page);
    const delta = after.top - before.top;
    expect(after.scrollY, `${viewport.width}px 切代不得回顶`).toBeGreaterThan(0);
    expect(after.activeTestId, `${viewport.width}px 焦点停留目标时代`).toBe('fm-tri-age-4');
    if (viewport.width === 360) {
      expect(delta, '360px 仅在首行触底时执行最小安全夹紧').toBeLessThan(-2);
      expect(Math.abs(after.viewportHeight - 16 - after.firstBottom), '360px 夹紧必须贴住底边安全线').toBeLessThanOrEqual(1.5);
    } else {
      expect(Math.abs(delta), `${viewport.width}px 步骤条原位锚定`).toBeLessThanOrEqual(2);
    }
    expectSafeGeometry(after, `${viewport.width}px`);

    const notice = page.getByTestId('fm-switch-notice');
    await expect(notice).toHaveText(/已切换到帝王时代。已重置路线、对手、调整、研究、人数和生产建筑。/);
    await expect(notice).toHaveAttribute('role', 'status');
    const noticeGeometry = await page.evaluate(() => {
      const stepper = document.querySelector('.fm-age-stepper');
      const noticeEl = document.querySelector('[data-testid="fm-switch-notice"]');
      const button = document.querySelector('.fm-age-notice-dismiss');
      if (!stepper || !noticeEl || !button) return null;
      const noticeBox = noticeEl.parentElement?.getBoundingClientRect();
      const buttonBox = button.getBoundingClientRect();
      const fontSizes = [...(noticeEl.parentElement?.querySelectorAll('*') ?? [])].map((el) => Number.parseFloat(getComputedStyle(el).fontSize));
      return {
        directAfterStepper: stepper.nextElementSibling === noticeEl.parentElement,
        insideResult: Boolean(noticeEl.closest('[data-testid="formations-result"]')),
        beforeTabs: Boolean(noticeEl.parentElement?.nextElementSibling?.classList.contains('formation-route-tabs')),
        height: noticeBox?.height ?? 0,
        buttonWidth: buttonBox.width,
        buttonHeight: buttonBox.height,
        minFont: Math.min(...fontSizes),
      };
    });
    expect(noticeGeometry, `${viewport.width}px 提示条几何`).toMatchObject({ directAfterStepper: true, insideResult: true });
    expect(noticeGeometry?.buttonWidth).toBeGreaterThanOrEqual(44);
    expect(noticeGeometry?.buttonHeight).toBeGreaterThanOrEqual(44);
    expect(noticeGeometry?.minFont).toBeGreaterThanOrEqual(12);
    if (viewport.width !== 1280) expect(noticeGeometry?.height, `${viewport.width}px 提示条保持紧凑`).toBeLessThanOrEqual(82);

    for (const age of [2, 3, 4, 2] as const) {
      await page.getByTestId(`fm-tri-age-${age}`).click();
      await waitSwitchedRoster(page);
      const roundtrip = await measureStepper(page);
      expect(roundtrip.activeTestId, `${viewport.width}px 往返切到 ${age}`).toBe(`fm-tri-age-${age}`);
      expect(roundtrip.scrollY, `${viewport.width}px 往返不得回顶`).toBeGreaterThan(0);
    }
  }
});

test('页顶触发时底边安全夹紧保证首行完整可见', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const viewport of REFERENCE_VIEWPORTS) {
    await openHash('/formations?civ=Franks', { ready: '.fm-roster-row', viewport, theme: 'light' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(30);
    const before = await measureStepper(page);
    await page.getByTestId('fm-tri-age-4').click();
    await waitSwitchedRoster(page);
    const after = await measureStepper(page);
    expectSafeGeometry(after, `${viewport.width}px 页顶触发`);
    if (viewport.width === 1280) {
      expect(after.scrollY, '桌面页顶无需无意义滚动').toBe(0);
      expect(Math.abs(after.top - before.top), '桌面页顶步骤条保持原位').toBeLessThanOrEqual(2);
    } else {
      expect(after.scrollY, `${viewport.width}px 页顶需要向下夹紧`).toBeGreaterThan(0);
    }
  }
});

test('顶栏遮挡时切代提升到安全线内侧', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks', { ready: '.fm-roster-row', viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.evaluate(() => {
    const stepper = document.querySelector('.fm-age-stepper')?.getBoundingClientRect();
    const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    if (stepper) window.scrollTo(0, Math.max(0, window.scrollY + stepper.top - (topbarBottom + 12 - 20)));
  });
  const before = await measureStepper(page);
  expect(before.top).toBeLessThan(before.topbarBottom + 12);
  await page.getByTestId('fm-tri-age-4').click();
  await waitSwitchedRoster(page);
  const after = await measureStepper(page);
  expect(Math.abs(after.top - (after.topbarBottom + 12.5)), '遮挡后落到顶栏安全线内侧').toBeLessThanOrEqual(1.5);
  expect(after.activeTestId).toBe('fm-tri-age-4');
});

test('键盘确认、Tab 次序、收起零位跳与焦点回格', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks', { ready: '.fm-roster-row', viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.evaluate(() => window.scrollTo(0, 325));
  await page.getByTestId('fm-tri-age-2').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fm-tri-age-3')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fm-tri-age-4')).toBeFocused();
  await page.keyboard.press('Enter');
  await waitSwitchedRoster(page);
  await expect(page.getByTestId('fm-tri-age-4')).toBeFocused();
  const beforeDismiss = await measureStepper(page);

  await page.keyboard.press('Tab');
  const dismiss = page.locator('.fm-age-notice-dismiss');
  await expect(dismiss).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('fm-switch-notice')).toHaveCount(0);
  await expect(page.getByTestId('fm-tri-age-4')).toBeFocused();
  const afterDismiss = await measureStepper(page);
  expect(Math.abs(afterDismiss.top - beforeDismiss.top), '收起提示步骤条零位跳').toBeLessThanOrEqual(0.5);

  await page.keyboard.press('Tab');
  await expect(page.locator('[role="tab"][aria-selected="true"]')).toBeFocused();

  await page.getByTestId('fm-tri-age-2').focus();
  await page.keyboard.press(' ');
  await waitSwitchedRoster(page);
  await expect(page.getByTestId('fm-tri-age-2')).toBeFocused();
  expect((await measureStepper(page)).activeTestId).toBe('fm-tri-age-2');
});

test('首次未缓存与快速连续切代保持步骤条节点、选中态和最终焦点', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks', { ready: '.fm-roster-row', viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.evaluate(() => {
    window.scrollTo(0, 325);
    Object.defineProperty(window, '__formationStepperNode', { configurable: true, value: document.querySelector('.fm-age-stepper') });
  });
  await page.getByTestId('fm-tri-age-4').click();
  const immediate = await page.evaluate(() => ({
    sameNode: document.querySelector('.fm-age-stepper') === (window as unknown as { __formationStepperNode?: Element }).__formationStepperNode,
    active: document.activeElement?.getAttribute('data-testid') ?? '',
    loading: Boolean(document.querySelector('.fm-age-transition-loading')),
  }));
  expect(immediate.sameNode, '首次未缓存切换不得重建步骤条节点').toBe(true);
  expect(immediate.active).toBe('fm-tri-age-4');

  await page.getByTestId('fm-tri-age-3').click();
  await waitSwitchedRoster(page);
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=3$/);
  await expect(page.getByTestId('fm-tri-age-3')).toBeFocused();
  await expect(page.getByTestId('fm-switch-notice')).toContainText('已切换到城堡时代');
  expect((await measureStepper(page)).scrollY).toBeGreaterThan(0);
});

test('同路线带敌情缓存不冒充重置结果，等待中滚轮移动后不再拉回', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/formations?civ=Franks&age=4&ec=Franks&ea=4&enemy=6&partner=unknown', {
    ready: '.fm-roster-row',
    viewport: { width: 390, height: 844 },
    theme: 'light',
  });
  await page.getByTestId('fm-tri-age-2').click();
  await waitSwitchedRoster(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 50 });
  await page.evaluate(() => window.scrollTo(0, 325));
  await page.getByTestId('fm-tri-age-4').click();
  const transitional = await page.evaluate(() => ({
    loading: Boolean(document.querySelector('.fm-age-transition-loading')),
    rosterRows: document.querySelectorAll('.fm-roster-row').length,
    quickDisabled: document.querySelector('[data-testid="fm-quick-kind-rush"]')?.hasAttribute('disabled') ?? false,
    enemyText: document.querySelector('[data-testid="fm-enemy-bar"]')?.textContent ?? '',
  }));
  expect(transitional, '未缓存重置目标必须显示无敌情占位且不沿旧敌情结果').toMatchObject({ loading: true, rosterRows: 0, quickDisabled: true });
  expect(transitional.enemyText).toContain('可选');
  expect(transitional.enemyText).not.toContain('已侦察');

  await page.mouse.wheel(0, 180);
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 10_000 }).toBeGreaterThan(400);
  const afterWheel = await page.evaluate(() => window.scrollY);
  await page.locator('.fm-age-notice-dismiss').focus();
  await waitSwitchedRoster(page);
  await page.waitForTimeout(120);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - afterWheel), '用户滚动后不再被切代锚点拉回').toBeLessThanOrEqual(2);
  await expect(page.locator('.fm-age-notice-dismiss')).toBeFocused();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
});

test('路线恢复入口往返切代不再恢复隐藏标题焦点', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&route=invalid-route', {
    ready: '[data-testid="formations-invalid-route"]',
    viewport: { width: 390, height: 844 },
    theme: 'light',
  });
  await page.locator('.formation-recovery-btn[data-route-id="franks-paladin-skirmisher"]').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&route=franks-paladin-skirmisher$/);
  await expect(page.locator('#formation-franks-paladin-skirmisher')).toBeFocused();

  await page.evaluate(() => window.scrollTo(0, 325));
  await page.getByTestId('fm-tri-age-2').click();
  await waitSwitchedRoster(page);
  await page.getByTestId('fm-tri-age-4').click();
  await waitSwitchedRoster(page);

  await expect(page.getByTestId('fm-tri-age-4')).toBeFocused();
  await expect(page.locator('#formation-franks-paladin-skirmisher')).not.toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.fm-age-notice-dismiss')).toBeFocused();
});

test('未缓存切代尊重加载期移到另一时代格的键盘焦点', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/formations?civ=Franks&age=2', { ready: '.fm-roster-row', viewport: { width: 390, height: 844 }, theme: 'light' });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 50 });
  await page.evaluate(() => window.scrollTo(0, 325));
  await page.getByTestId('fm-tri-age-4').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.fm-age-transition-loading')).toBeVisible({ timeout: 5_000 });

  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('fm-tri-age-3')).toBeFocused();
  await waitSwitchedRoster(page);
  await expect(page.getByTestId('fm-tri-age-3'), '加载期主动移到城堡格后不得被拉回帝王格').toBeFocused();

  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=3$/, { timeout: 15_000 });
  await waitSwitchedRoster(page);
  await expect(page.getByTestId('fm-tri-age-3')).toBeFocused();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
});

test('未缓存切代尊重加载期 PageDown 翻页滚动', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/formations?civ=Franks&age=2', { ready: '.fm-roster-row', viewport: { width: 390, height: 844 }, theme: 'light' });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 50 });
  await page.evaluate(() => window.scrollTo(0, 325));
  await page.getByTestId('fm-tri-age-4').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.fm-age-transition-loading')).toBeVisible({ timeout: 5_000 });

  await page.keyboard.press('PageDown');
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 10_000 }).toBeGreaterThan(700);
  const userScrolledY = await page.evaluate(() => window.scrollY);
  await waitSwitchedRoster(page);
  await page.waitForTimeout(120);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - userScrolledY), 'PageDown 后不得被切代锚点拉回').toBeLessThanOrEqual(2);
  await expect(page.getByTestId('fm-tri-age-4')).toBeFocused();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
});

test('减少动态效果下撒克逊移动切代几何稳定且首行留足底部安全区', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    for (const startY of [0, 347] as const) {
      await openHash('/formations?civ=Saxons&age=2', { ready: '.fm-roster-row', viewport: { width: 360, height: 800 }, theme: 'light' });
      await page.emulateMedia({ reducedMotion });
      await page.evaluate((y) => window.scrollTo(0, y), startY);
      await page.waitForTimeout(40);
      await page.getByTestId('fm-tri-age-4').click();
      await waitSwitchedRoster(page);
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const after = await measureStepper(page);
      expect(after.firstBottom, `${reducedMotion} / scrollY=${startY} 稳定帧首行不得越过 784px 安全线`).toBeLessThanOrEqual(784);
      expectSafeGeometry(after, `${reducedMotion} / scrollY=${startY}`);

      const stepGeometry = await page.evaluate(() => {
        const styles = [...document.querySelectorAll<HTMLElement>('.fm-age-step')].map((el) => {
          const cs = getComputedStyle(el);
          const vertical = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
          const horizontal = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
          return { current: el.classList.contains('is-current'), vertical, horizontal, transitionProperty: cs.transitionProperty };
        });
        const current = styles.find((item) => item.current);
        const rest = styles.filter((item) => !item.current);
        return {
          current,
          rest,
          verticalDelta: current ? Math.max(...rest.map((item) => Math.abs(item.vertical - current.vertical))) : 999,
          horizontalDelta: current ? Math.max(...rest.map((item) => Math.abs(item.horizontal - current.horizontal))) : 999,
        };
      });
      expect(stepGeometry.verticalDelta, '选中与未选中格垂直几何总量一致').toBeLessThanOrEqual(0.01);
      expect(stepGeometry.horizontalDelta, '选中与未选中格内容宽度一致').toBeLessThanOrEqual(0.01);
      expect(stepGeometry.current?.transitionProperty ?? '').not.toContain('all');
      expect(stepGeometry.current?.transitionProperty ?? '').not.toContain('padding');
      expect(stepGeometry.current?.transitionProperty ?? '').not.toContain('border-width');
    }
  }
});

test('真切代 PUSH 一次，后退恢复条件和滚位，前进不强制回顶', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=2&kind=rush&n=36', { ready: '.fm-roster-row', viewport: { width: 390, height: 844 }, theme: 'light' });
  const originalHash = await page.evaluate(() => location.hash);
  await page.evaluate(() => window.scrollTo(0, 325));
  await page.waitForTimeout(40);
  await page.getByTestId('fm-tri-age-4').click();
  await waitSwitchedRoster(page);
  const switchedHash = await page.evaluate(() => location.hash);
  const switchedY = (await measureStepper(page)).scrollY;
  expect(switchedHash).toBe('#/formations?civ=Franks&age=4');
  expect(switchedY).toBeGreaterThan(0);

  await page.goBack();
  await expect(page.locator('.fm-roster-row').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(80);
  expect(await page.evaluate(() => location.hash), '后退恢复原始查询串').toBe(originalHash);
  expect((await measureStepper(page)).scrollY, '后退恢复原滚位').toBe(325);

  await page.goForward();
  await expect(page.locator('.fm-roster-row').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(80);
  expect(await page.evaluate(() => location.hash)).toBe(switchedHash);
  expect((await measureStepper(page)).scrollY, '前进不得重置到页顶').toBe(switchedY);
});

test('提示在场时提交具体敌情只补偿原位差并保留建议焦点', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks', { ready: '.fm-roster-row', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await page.evaluate(() => window.scrollTo(0, 260));
  await page.getByTestId('fm-tri-age-4').click();
  await waitSwitchedRoster(page);
  await expect(page.getByTestId('fm-switch-notice')).toBeVisible();
  const anchored = await measureStepper(page);

  await page.getByTestId('fm-open-enemy-editor').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await page.locator('.cp-panel .cp-q').fill('Franks');
  await page.locator('.cp-panel [role="option"][data-civ="Franks"]').click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(page.getByTestId('fm-enemy-editor')).toBeVisible();
  await pickInlineAge(page.getByTestId('fm-enemy-age'), '帝王');
  await page.locator('#fm-enemy-main').click();
  const unitPanel = page.locator('.up-panel');
  await expect(unitPanel).toBeVisible();
  await unitPanel.locator('.up-opt[data-unit="6"]').first().click();
  await page.getByTestId('fm-partner-unknown').click();
  await page.getByTestId('fm-submit-enemy').click();
  await expect(page.locator('#fm-advice-heading')).toBeFocused({ timeout: 15_000 });
  await page.waitForTimeout(80);

  const after = await measureStepper(page);
  expect(Math.abs(after.top - anchored.top), '编辑器收起后步骤条回到切代锚定点').toBeLessThanOrEqual(2);
  expect(after.scrollY, '同页 REPLACE 不得被截到页顶').toBeGreaterThan(0);
  await expect(page.getByTestId('fm-switch-notice')).toHaveCount(0);
});

test('直接入口与文明详情入口切代仍锚定；换文明提示与恢复入口保持页首语义', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/formations', { ready: '[data-testid="formations-empty"]', viewport: { width: 390, height: 844 }, theme: 'light' });
  await pickCiv(page, '#formations-civ-picker', 'Franks');
  await expect(page.locator('.fm-roster-row').first()).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => {
    const rect = document.querySelector('.fm-age-stepper')?.getBoundingClientRect();
    if (rect) window.scrollTo(0, Math.max(0, window.scrollY + rect.top - 375));
  });
  const directBefore = await measureStepper(page);
  await page.getByTestId('fm-tri-age-4').click();
  await waitSwitchedRoster(page);
  const directAfter = await measureStepper(page);
  expect(directAfter.scrollY).toBeGreaterThan(0);
  expect(Math.abs(directAfter.top - directBefore.top), '直接入口原位或最小安全夹紧').toBeLessThanOrEqual(26);

  await openHash('/civ/Franks#more', { ready: '[data-testid="civ-tool-formations"]', viewport: { width: 390, height: 844 }, theme: 'light' });
  const entry = page.getByTestId('civ-tool-formations');
  await entry.scrollIntoViewIfNeeded();
  await entry.click();
  await expect(page.locator('.fm-roster-row').first()).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => window.scrollY), '文明详情首次进入仍停页顶').toBe(0);
  await page.evaluate(() => window.scrollTo(0, 325));
  const civBefore = await measureStepper(page);
  await page.getByTestId('fm-tri-age-4').click();
  await waitSwitchedRoster(page);
  const civAfter = await measureStepper(page);
  if (Math.abs(civAfter.viewportHeight - 16 - civAfter.firstBottom) <= 1.5) {
    expect(civAfter.top, '文明详情入口仅在首行触底时安全夹紧').toBeLessThan(civBefore.top);
  } else {
    expect(Math.abs(civAfter.top - civBefore.top), '文明详情入口切代原位锚定').toBeLessThanOrEqual(2);
  }
  expectSafeGeometry(civAfter, '文明详情入口切代');

  await pickCiv(page, '#formations-civ-picker', 'Britons');
  await expect(page.locator('.fm-roster-row').first()).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => window.scrollY), '更换我方文明保留原回顶语义').toBe(0);
  const notice = page.getByTestId('fm-switch-notice');
  await expect(notice).toContainText('已更换我方文明。已重置路线、对手、调整、研究、人数和生产建筑。');
  expect(await notice.evaluate((el) => Boolean(el.closest('[data-testid="formations-result"]'))), '换文明提示仍在页首而非卡内').toBe(false);
  expect(await page.getByTestId('fm-restore-origin').count(), '卡内不得复制恢复带入入口').toBeLessThanOrEqual(1);
});

test('提示展开与收起在三宽双主题下零溢出零折行且 Axe 合规', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const viewport of REFERENCE_VIEWPORTS) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/formations?civ=Franks', { ready: '.fm-roster-row', viewport, theme });
      await page.evaluate((y) => window.scrollTo(0, y), viewport.startY);
      await page.getByTestId('fm-tri-age-4').click();
      await waitSwitchedRoster(page);
      await expect(page.getByTestId('fm-switch-notice')).toBeVisible();
      await expectNoHorizontalOverflow(page, `${viewport.width}px ${theme} 提示展开零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-result"]', `${viewport.width}px ${theme} 数字零折行`);
      await expectTouchTargets(page, '[data-testid="formations-result"]', `${viewport.width}px ${theme} 44px 热区`);
      expect(await page.locator('ul[role="status"], ol[role="status"]').count()).toBe(0);
      await expectAxeClean(page, {
        include: 'main',
        tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        label: `${viewport.width}px ${theme} 提示展开 Axe`,
      });
      await page.locator('.fm-age-notice-dismiss').click();
      await expect(page.getByTestId('fm-switch-notice')).toHaveCount(0);
      await expectAxeClean(page, {
        include: 'main',
        tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        label: `${viewport.width}px ${theme} 提示收起 Axe`,
      });
    }
  }
});
