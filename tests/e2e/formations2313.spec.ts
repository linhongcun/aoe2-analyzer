import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectTouchTargets,
  pickCiv,
  test,
  type Page,
} from './fixtures';

const REFERENCE_VIEWPORTS = [
  { width: 390, height: 844, startY: 160 },
  { width: 360, height: 800, startY: 160 },
  { width: 1280, height: 900, startY: 140 },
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
    const stepper = document.querySelector('.fm-age-radiogroup')?.getBoundingClientRect();
    const first = document.querySelector('.fm-roster-row')?.getBoundingClientRect();
    if (!stepper || !first) throw new Error('missing age radiogroup or first roster row');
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
  expect(after.top, `${label} 单选组顶安全线`).toBeGreaterThanOrEqual(after.topbarBottom + 8);
  expect(after.firstBottom, `${label} 首行完整留底`).toBeLessThanOrEqual(after.viewportHeight - 15.5);
  expect(after.firstTop, `${label} 首行已进入视口`).toBeLessThan(after.viewportHeight);
}

test('三档参考宽度切代锚定与重复往返稳定', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const viewport of REFERENCE_VIEWPORTS) {
    await openHash('/formations?civ=Franks&age=2', { ready: '.fm-roster-row', viewport, theme: 'light' });
    await page.getByTestId('fm-tri-age-4').click();
    await waitSwitchedRoster(page);
    const after = await measureStepper(page);
    expect(after.activeTestId, `${viewport.width}px 焦点停留目标时代`).toBe('fm-tri-age-4');
    expectSafeGeometry(after, `${viewport.width}px`);

    for (const age of [2, 3, 4, 2] as const) {
      await page.getByTestId(`fm-tri-age-${age}`).click();
      await waitSwitchedRoster(page);
      const roundtrip = await measureStepper(page);
      expect(roundtrip.activeTestId, `${viewport.width}px 往返切到 ${age}`).toBe(`fm-tri-age-${age}`);
    }
  }
});

test('键盘单选组方向键切换并保持焦点', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=2', { ready: '.fm-roster-row', viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.getByTestId('fm-tri-age-2').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fm-tri-age-3')).toBeFocused();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=3$/);
  await waitSwitchedRoster(page);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fm-tri-age-4')).toBeFocused();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=4$/);
  await waitSwitchedRoster(page);
  await page.keyboard.press('Home');
  await expect(page.getByTestId('fm-tri-age-2')).toBeFocused();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=2$/);
});

test('首次未缓存与快速连续切代保持单选组节点、选中态和最终焦点', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=2', { ready: '.fm-roster-row', viewport: { width: 390, height: 844 }, theme: 'light' });
  await page.evaluate(() => {
    Object.defineProperty(window, '__formationAgeGroupNode', { configurable: true, value: document.querySelector('.fm-age-radiogroup') });
  });
  await page.getByTestId('fm-tri-age-4').click();
  const immediate = await page.evaluate(() => ({
    sameNode: document.querySelector('.fm-age-radiogroup') === (window as unknown as { __formationAgeGroupNode?: Element }).__formationAgeGroupNode,
    active: document.activeElement?.getAttribute('data-testid') ?? '',
  }));
  expect(immediate.sameNode, '首次未缓存切换不得重建单选组节点').toBe(true);
  expect(immediate.active).toBe('fm-tri-age-4');

  await page.getByTestId('fm-tri-age-3').click();
  await waitSwitchedRoster(page);
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=3$/);
  await expect(page.getByTestId('fm-tri-age-3')).toBeFocused();
});

test('减少动态效果下撒克逊移动切代几何稳定且按钮垂直尺寸一致', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    await openHash('/formations?civ=Saxons&age=2', { ready: '.fm-roster-row', viewport: { width: 360, height: 800 }, theme: 'light' });
    await page.emulateMedia({ reducedMotion });
    await page.getByTestId('fm-tri-age-4').click();
    await waitSwitchedRoster(page);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const after = await measureStepper(page);
    expectSafeGeometry(after, reducedMotion);

    const stepGeometry = await page.evaluate(() => {
      const styles = [...document.querySelectorAll<HTMLElement>('.fm-age-step')].map((el) => {
        const cs = getComputedStyle(el);
        const vertical = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
        const horizontal = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
        return { active: el.classList.contains('is-active'), vertical, horizontal, transitionProperty: cs.transitionProperty };
      });
      const active = styles.find((item) => item.active);
      const rest = styles.filter((item) => !item.active);
      return {
        active,
        verticalDelta: active ? Math.max(...rest.map((item) => Math.abs(item.vertical - active.vertical))) : 999,
        horizontalDelta: active ? Math.max(...rest.map((item) => Math.abs(item.horizontal - active.horizontal))) : 999,
      };
    });
    expect(stepGeometry.verticalDelta, '选中与未选中格垂直几何总量一致').toBeLessThanOrEqual(0.01);
    expect(stepGeometry.horizontalDelta, '选中与未选中格内容宽度一致').toBeLessThanOrEqual(0.01);
    expect(stepGeometry.active?.transitionProperty ?? '').not.toContain('all');
  }
});

test('真切代 PUSH 一次，后退恢复原始条件，换文明回顶', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=2&n=36', { ready: '.fm-roster-row', viewport: { width: 390, height: 844 }, theme: 'light' });
  const originalHash = await page.evaluate(() => location.hash);
  await page.getByTestId('fm-tri-age-4').click();
  await waitSwitchedRoster(page);
  const switchedHash = await page.evaluate(() => location.hash);
  expect(switchedHash).toBe('#/formations?civ=Franks&age=4&n=36');

  await page.goBack();
  await waitSwitchedRoster(page);
  expect(await page.evaluate(() => location.hash)).toBe(originalHash);

  await page.goForward();
  await waitSwitchedRoster(page);
  expect(await page.evaluate(() => location.hash)).toBe(switchedHash);

  await pickCiv(page, '#formations-civ-picker', 'Britons');
  await waitSwitchedRoster(page);
  expect(await page.evaluate(() => window.scrollY), '更换我方文明回到页顶').toBe(0);
});

test('三宽双主题切代后零溢出零折行且 Axe 合规', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const viewport of REFERENCE_VIEWPORTS) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/formations?civ=Franks&age=2', { ready: '.fm-roster-row', viewport, theme });
      await page.getByTestId('fm-tri-age-4').click();
      await waitSwitchedRoster(page);
      await expectNoHorizontalOverflow(page, `${viewport.width}px ${theme} 零横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-result"]', `${viewport.width}px ${theme} 数字零折行`);
      await expectTouchTargets(page, '[data-testid="formations-result"]', `${viewport.width}px ${theme} 44px 热区`);
      expect(await page.locator('ul[role="status"], ol[role="status"]').count()).toBe(0);
      await expectAxeClean(page, {
        include: 'main',
        tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        label: `${viewport.width}px ${theme} Axe`,
      });
    }
  }
});
