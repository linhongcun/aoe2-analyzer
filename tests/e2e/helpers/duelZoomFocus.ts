import { expect, openRoute, type Page } from './journey';
import { installScrollBehaviorRecorder, readScrollBehaviorCalls } from './duelReview';

const PAL_HALB_1V1 = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1';
const ELEPHANT_MIRROR = '/duel?a=558.Persians.4.f&b=558.Persians.4.f&m=1';
const GROUP_PAL_HALB = '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&na=4&nb=4&m=n';

async function waitZoomSettled(page: Page, ms = 260) {
  await page.waitForTimeout(ms);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function readFocusSafeSnapshot(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) throw new Error('missing activeElement');
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const hasOutline = style.outlineStyle !== 'none' && style.outlineStyle !== 'hidden' && parseFloat(style.outlineWidth) > 0;
    const outset = hasOutline ? Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset || '0')) : 0;
    const topbar = document.querySelector<HTMLElement>('header.topbar');
    const navH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h'));
    const topbarBottom = topbar && topbar.getBoundingClientRect().height > 0 ? Math.max(0, topbar.getBoundingClientRect().bottom) : undefined;
    const fallbackNav = Number.isFinite(navH) && navH > 0 ? navH : window.innerWidth > 900 ? 64 : 60;
    const stickyTops = [...document.querySelectorAll<HTMLElement>('aside.duel-sticky')]
      .filter((node) => {
        const r = node.getBoundingClientRect();
        const pos = getComputedStyle(node).position;
        return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && (pos === 'fixed' || pos === 'sticky');
      })
      .map((node) => node.getBoundingClientRect().top);
    const safeTop = (topbarBottom ?? fallbackNav) + 8;
    const safeBottom = Math.max(safeTop, (stickyTops.length ? Math.min(...stickyTops) : window.innerHeight) - 8);
    const text = (id: string) => document.querySelector(`[data-t="${id}"]`)?.textContent?.trim() ?? '';
    return {
      testId: el.getAttribute('data-t') ?? '',
      hitSide: el.dataset.hitSide ?? '',
      hitIndex: el.dataset.hitIndex ?? '',
      hitEnd: el.dataset.hitEnd ?? '',
      rectTop: rect.top,
      rectBottom: rect.bottom,
      outerTop: rect.top - outset,
      outerBottom: rect.bottom + outset,
      safeTop,
      safeBottom,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      time: text('replay-time'),
      selected: text('duel-hit-selected'),
      play: document.querySelector('.br-btn-pri')?.textContent?.trim() ?? '',
      detailsOpen: Boolean(document.querySelector<HTMLDetailsElement>('.duel-hit-list-details')?.open),
      progress: Number(document.querySelector<HTMLInputElement>('.br-range')?.value ?? '0'),
      focusVisible: el.matches(':focus-visible'),
    };
  });
}

async function tabToTarget(page: Page, testId: string, maxTabs = 80) {
  for (let i = 0; i < maxTabs; i++) {
    const active = await page.evaluate(() => document.activeElement?.getAttribute('data-t') ?? '');
    if (active === testId) return i;
    await page.keyboard.press('Tab');
  }
  throw new Error(`could not tab to ${testId} within ${maxTabs} presses`);
}

export async function verifyZoomFocusControlledCases(page: Page) {
  // 1. 默认局 490×850 键盘自然到达 A 2.4s → 245×425 合并成范围按钮（单次 instant 向下校正）→ 滚至居中 → 恢复 490×850（单次 instant 向上校正）
  await openRoute(page, PAL_HALB_1V1, '.duel-hit-point', { viewport: { width: 490, height: 850 } });
  await installScrollBehaviorRecorder(page);
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').click();
  await page.waitForTimeout(80);
  await tabToTarget(page, 'duel-hit-point-ab-a-1');
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 245, height: 425 });
  await waitZoomSettled(page);
  const zoomed = await readFocusSafeSnapshot(page);
  const zoomedCalls = await readScrollBehaviorCalls(page);
  expect(zoomed.testId).toBe('duel-hit-range-ab-0');
  expect(zoomed.outerTop).toBeGreaterThanOrEqual(zoomed.safeTop - 0.5);
  expect(zoomed.outerBottom).toBeLessThanOrEqual(zoomed.safeBottom + 0.5);
  expect(zoomed).toMatchObject({ time: '2.4 秒', selected: '已选 2.4 秒', play: '播放', detailsOpen: false, scrollX: 0 });
  expect(zoomedCalls.length).toBe(1);
  expect(zoomedCalls[0]!.behavior).toBe('instant');

  // 200% 下滚至居中后再恢复 100%：单点曾移至顶栏上方，须单次 instant 向上拉回安全区内。
  await page.locator('[data-t="duel-hit-range-ab-0"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await waitZoomSettled(page, 60);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 490, height: 850 });
  await waitZoomSettled(page);
  const restored = await readFocusSafeSnapshot(page);
  const restoredCalls = await readScrollBehaviorCalls(page);
  expect(restored.testId).toBe('duel-hit-point-ab-a-1');
  expect(restored.outerTop).toBeGreaterThanOrEqual(restored.safeTop - 0.5);
  expect(restored.outerBottom).toBeLessThanOrEqual(restored.safeBottom + 0.5);
  expect(restored).toMatchObject({ time: '2.4 秒', selected: '已选 2.4 秒', play: '播放', detailsOpen: false, scrollX: 0 });
  // 压平布局后恢复 100% 时若已落入安全区内则 0 次滚动，否则须单次 instant 拉回安全区内。
  expect(restoredCalls.length).toBeLessThanOrEqual(1);
  if (restoredCalls.length === 1) expect(restoredCalls[0]!.behavior).toBe('instant');

  // 2. 快速连续变化 125% → 150% → 200% 只合并校正一次
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await waitZoomSettled(page, 60);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 392, height: 680 });
  await page.waitForTimeout(30);
  await page.setViewportSize({ width: 327, height: 567 });
  await page.waitForTimeout(30);
  await page.setViewportSize({ width: 245, height: 425 });
  await waitZoomSettled(page, 300);
  const rapid = await readFocusSafeSnapshot(page);
  const rapidCalls = await readScrollBehaviorCalls(page);
  expect(rapid.testId).toBe('duel-hit-range-ab-0');
  expect(rapid.outerTop).toBeGreaterThanOrEqual(rapid.safeTop - 0.5);
  expect(rapid.outerBottom).toBeLessThanOrEqual(rapid.safeBottom + 0.5);
  expect(rapidCalls.length).toBe(1);
  expect(rapidCalls[0]!.behavior).toBe('instant');

  // 3. 无需校正时应用不主动滚动（允许浏览器自身滚动锚定）
  await page.setViewportSize({ width: 490, height: 850 });
  await waitZoomSettled(page);
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await waitZoomSettled(page, 60);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 392, height: 680 });
  await waitZoomSettled(page);
  const afterNoop = await readFocusSafeSnapshot(page);
  expect(await readScrollBehaviorCalls(page)).toHaveLength(0);
  expect(afterNoop.outerTop).toBeGreaterThanOrEqual(afterNoop.safeTop - 0.5);
  expect(afterNoop.outerBottom).toBeLessThanOrEqual(afterNoop.safeBottom + 0.5);

  // 4. 桌面 1280 宽不分组单点放大至 150%（853×567）仍为单点并校正一次
  await page.setViewportSize({ width: 1280, height: 850 });
  await waitZoomSettled(page);
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
  await page.evaluate(() => window.scrollBy({ top: 40, behavior: 'instant' }));
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').focus();
  await waitZoomSettled(page, 120);
  const preDesktop = await readFocusSafeSnapshot(page);
  expect(preDesktop.outerTop).toBeGreaterThanOrEqual(preDesktop.safeTop - 0.5);
  expect(preDesktop.outerBottom).toBeLessThanOrEqual(preDesktop.safeBottom + 0.5);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 853, height: 567 });
  await waitZoomSettled(page, 380);
  const desktop = await readFocusSafeSnapshot(page);
  const desktopCalls = await readScrollBehaviorCalls(page);
  expect(desktop.testId).toBe('duel-hit-point-ab-a-1');
  expect(desktop.outerTop).toBeGreaterThanOrEqual(desktop.safeTop - 0.5);
  expect(desktop.outerBottom).toBeLessThanOrEqual(desktop.safeBottom + 0.5);
  expect(desktopCalls.length).toBeLessThanOrEqual(1);

  // 5. 进度条外框（outline 2px + offset 2px）计入安全区，含底条出现的 1280 → 640×425
  await page.setViewportSize({ width: 1280, height: 850 });
  await waitZoomSettled(page);
  await page.locator('[data-t="replay-range"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.locator('[data-t="replay-range"]').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await waitZoomSettled(page, 60);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 640, height: 425 });
  await waitZoomSettled(page);
  const rangeSnap = await readFocusSafeSnapshot(page);
  expect(rangeSnap.testId).toBe('replay-range');
  expect(rangeSnap.outerTop).toBeGreaterThanOrEqual(rangeSnap.safeTop - 0.5);
  expect(rangeSnap.outerBottom).toBeLessThanOrEqual(rangeSnap.safeBottom + 0.5);
}

export async function verifyZoomFocusCancelsAndIsolation(page: Page) {
  // 1. 先滚离焦点再缩放：不拉回
  await openRoute(page, PAL_HALB_1V1, '.duel-hit-point', { viewport: { width: 490, height: 850 } });
  await installScrollBehaviorRecorder(page);
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').focus();
  await waitZoomSettled(page, 60);
  await page.evaluate(() => window.scrollTo({ top: Math.max(0, window.scrollY - 1200), behavior: 'instant' }));
  await waitZoomSettled(page, 60);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 245, height: 425 });
  await waitZoomSettled(page);
  expect(await readScrollBehaviorCalls(page)).toHaveLength(0);

  // 2. 等待期间取消条件：普通滚轮 / touchmove / PageDown / 普通滚动 / Tab / 提前 Enter / 主动移焦再移回 / 明细开关；以及 Ctrl+wheel / Ctrl+= 不取消
  const resetVisiblePoint = async () => {
    await page.setViewportSize({ width: 490, height: 850 });
    await waitZoomSettled(page);
    await page.locator('[data-t="duel-hit-point-ab-a-1"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.locator('[data-t="duel-hit-point-ab-a-1"]').focus();
    await waitZoomSettled(page, 60);
    await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  };
  const cancelCases: [string, () => Promise<void>][] = [
    ['wheel', () => page.evaluate(() => { window.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, cancelable: true })); })],
    ['touchmove', () => page.evaluate(() => { window.dispatchEvent(new Event('touchmove', { bubbles: true })); })],
    ['PageDown', () => page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', code: 'PageDown', bubbles: true })); })],
    ['scroll', () => page.evaluate(() => { window.scrollBy({ top: 12, behavior: 'instant' }); })],
    ['Tab', () => page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true })); })],
    ['Enter', () => page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true })); })],
    [
      'focus-away-and-back',
      () =>
        page.evaluate(() => {
          const orig = document.activeElement as HTMLElement | null;
          const other = document.querySelector<HTMLElement>('.br-btn-pri');
          if (!orig || !other) throw new Error('missing focus targets');
          other.focus({ preventScroll: true });
          orig.focus({ preventScroll: true });
        }),
    ],
  ];
  for (const [label, trigger] of cancelCases) {
    await resetVisiblePoint();
    await page.evaluate(() => {
      (window as Window & { __gotResize?: boolean }).__gotResize = false;
      window.addEventListener('resize', () => { (window as Window & { __gotResize?: boolean }).__gotResize = true; }, { once: true });
    });
    await page.setViewportSize({ width: 245, height: 425 });
    await page.waitForFunction(() => Boolean((window as Window & { __gotResize?: boolean }).__gotResize));
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    await trigger();
    await waitZoomSettled(page, 260);
    expect((await readScrollBehaviorCalls(page)).filter((c) => c.behavior === 'instant'), `cancel:${label}`).toHaveLength(0);
  }

  // Ctrl+wheel 与 Ctrl+= 不取消校正
  for (const [label, trigger] of [
    ['ctrl-wheel', () => page.evaluate(() => { window.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, ctrlKey: true })); })],
    ['ctrl-equal', () => page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', code: 'Equal', ctrlKey: true, bubbles: true })); })],
  ] as const) {
    await resetVisiblePoint();
    await page.evaluate(() => {
      (window as Window & { __gotResize?: boolean }).__gotResize = false;
      window.addEventListener('resize', () => { (window as Window & { __gotResize?: boolean }).__gotResize = true; }, { once: true });
    });
    await page.setViewportSize({ width: 245, height: 425 });
    await page.waitForFunction(() => Boolean((window as Window & { __gotResize?: boolean }).__gotResize));
    await page.waitForTimeout(20);
    await trigger();
    await waitZoomSettled(page, 260);
    const snap = await readFocusSafeSnapshot(page);
    expect(snap.outerTop, `exempt:${label}`).toBeGreaterThanOrEqual(snap.safeTop - 0.5);
    expect(snap.outerBottom, `exempt:${label}`).toBeLessThanOrEqual(snap.safeBottom + 0.5);
    expect((await readScrollBehaviorCalls(page)).filter((c) => c.behavior === 'instant'), `exempt-count:${label}`).toHaveLength(1);
  }

  // 3. 战象镜像：1280 宽 B 第 16 项下沿已越过安全下界 842 不拉回；播放中缩放继续播放且仅校正一次；details 开关取消
  await openRoute(page, ELEPHANT_MIRROR, '.duel-hit-range', { viewport: { width: 1280, height: 850 } });
  await installScrollBehaviorRecorder(page);
  await page.locator('.duel-hit-range').first().press('Enter');
  await page.locator('[data-t="duel-hit-list-b-15"]').evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
  // 留出 8px 以下的微小越界模拟 1280 自然到达场景
  await page.evaluate(() => window.scrollBy({ top: -2, behavior: 'instant' }));
  await page.locator('[data-t="duel-hit-list-b-15"]').focus();
  await waitZoomSettled(page, 60);
  const preEle = await readFocusSafeSnapshot(page);
  if (preEle.outerBottom > preEle.safeBottom) {
    await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
    await page.setViewportSize({ width: 853, height: 567 });
    await waitZoomSettled(page);
    expect(await readScrollBehaviorCalls(page)).toHaveLength(0);
  }

  // 精确列表开关取消待处理校正
  await page.setViewportSize({ width: 490, height: 850 });
  await waitZoomSettled(page);
  await page.locator('[data-t="duel-hit-list-b-15"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.locator('[data-t="duel-hit-list-b-15"]').focus();
  await waitZoomSettled(page, 60);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 327, height: 567 });
  await page.waitForTimeout(30);
  await page.evaluate(() => {
    const details = document.querySelector<HTMLDetailsElement>('.duel-hit-list-details');
    if (details) details.open = false;
  });
  await waitZoomSettled(page, 260);
  expect(await readScrollBehaviorCalls(page)).toHaveLength(0);

  // 播放中缩放：保持播放且只校正一次
  await page.setViewportSize({ width: 490, height: 850 });
  await waitZoomSettled(page);
  await page.locator('.br-btn-pri').click();
  await page.locator('.duel-hit-range').first().evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
  await page.evaluate(() => window.scrollBy({ top: 100, behavior: 'instant' }));
  await page.locator('.duel-hit-range').first().focus();
  await waitZoomSettled(page, 60);
  const playBefore = await readFocusSafeSnapshot(page);
  expect(playBefore.play).toBe('暂停');
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 327, height: 567 });
  await waitZoomSettled(page, 280);
  const playAfter = await readFocusSafeSnapshot(page);
  expect(playAfter.play).toBe('暂停');
  expect(playAfter.progress).toBeGreaterThan(playBefore.progress);
  expect(playAfter.outerTop).toBeGreaterThanOrEqual(playAfter.safeTop - 0.5);
  expect(playAfter.outerBottom).toBeLessThanOrEqual(playAfter.safeBottom + 0.5);
  expect((await readScrollBehaviorCalls(page)).filter((c) => c.behavior === 'instant').length).toBeLessThanOrEqual(1);

  // 4. 群战/混编隔离：焦点在群战 br-range 上缩放不触发校正
  await openRoute(page, GROUP_PAL_HALB, '[data-t="replay-range"]', { viewport: { width: 490, height: 850 } });
  await installScrollBehaviorRecorder(page);
  await page.locator('[data-t="replay-range"]').evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
  await page.evaluate(() => window.scrollBy({ top: 100, behavior: 'instant' }));
  await page.locator('[data-t="replay-range"]').focus();
  await waitZoomSettled(page, 60);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 245, height: 425 });
  await waitZoomSettled(page);
  expect(await readScrollBehaviorCalls(page)).toHaveLength(0);

  // 5. P1 路径 A：出屏后放大不拉回，滚回安全区后恢复 100% 须延续原采样下标 1 并单次校正入屏
  await openRoute(page, PAL_HALB_1V1, '.duel-hit-point', { viewport: { width: 490, height: 850 } });
  await installScrollBehaviorRecorder(page);
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').click();
  await waitZoomSettled(page, 80);
  await tabToTarget(page, 'duel-hit-point-ab-a-1');
  await page.evaluate(() => window.scrollTo({ top: Math.max(0, window.scrollY - 1200), behavior: 'instant' }));
  await waitZoomSettled(page, 80);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 245, height: 425 });
  await waitZoomSettled(page, 340);
  expect(await readScrollBehaviorCalls(page)).toHaveLength(0);
  expect((await readFocusSafeSnapshot(page)).testId).toBe('duel-hit-range-ab-0');
  // 不移焦，将范围按钮滚入安全区后再恢复 100%
  await page.locator('[data-t="duel-hit-range-ab-0"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await waitZoomSettled(page, 100);
  const p1aPreRestore = await readFocusSafeSnapshot(page);
  expect(p1aPreRestore.outerTop).toBeGreaterThanOrEqual(p1aPreRestore.safeTop - 0.5);
  expect(p1aPreRestore.outerBottom).toBeLessThanOrEqual(p1aPreRestore.safeBottom + 0.5);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 490, height: 850 });
  await waitZoomSettled(page, 340);
  const p1aRestored = await readFocusSafeSnapshot(page);
  const p1aCalls = await readScrollBehaviorCalls(page);
  expect(p1aRestored.testId).toBe('duel-hit-point-ab-a-1');
  expect(p1aRestored.outerTop).toBeGreaterThanOrEqual(p1aRestored.safeTop - 0.5);
  expect(p1aRestored.outerBottom).toBeLessThanOrEqual(p1aRestored.safeBottom + 0.5);
  expect(p1aCalls.length).toBeLessThanOrEqual(1);
  if (p1aCalls.length === 1) expect(p1aCalls[0]!.behavior).toBe('instant');

  // 6. P1 路径 B：纯高度连续变化（底边半截出屏 -> 增高变可见不滚动 -> 再降低须校正一次入屏）
  await page.setViewportSize({ width: 1280, height: 850 });
  await waitZoomSettled(page, 260);
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
  await page.evaluate(() => window.scrollBy({ top: -38, behavior: 'instant' }));
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').focus();
  await waitZoomSettled(page, 80);
  const p1bInit = await readFocusSafeSnapshot(page);
  expect(p1bInit.outerBottom).toBeGreaterThan(p1bInit.safeBottom);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 1280, height: 980 });
  await waitZoomSettled(page, 480);
  expect(await readScrollBehaviorCalls(page)).toHaveLength(0);
  const p1bTall = await readFocusSafeSnapshot(page);
  expect(p1bTall.outerBottom).toBeLessThanOrEqual(p1bTall.safeBottom);
  await page.evaluate(() => (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = []);
  await page.setViewportSize({ width: 1280, height: 600 });
  await waitZoomSettled(page, 340);
  const p1bShort = await readFocusSafeSnapshot(page);
  const p1bCalls = await readScrollBehaviorCalls(page);
  expect(p1bShort.outerTop).toBeGreaterThanOrEqual(p1bShort.safeTop - 0.5);
  expect(p1bShort.outerBottom).toBeLessThanOrEqual(p1bShort.safeBottom + 0.5);
  expect(p1bCalls).toHaveLength(1);
  expect(p1bCalls[0]!.behavior).toBe('instant');

  // 7. P2：缩高首帧出现明确等量反向脚本滚动（scrollBy -120）时立即取消，不拉回
  await page.setViewportSize({ width: 1280, height: 850 });
  await waitZoomSettled(page, 260);
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.locator('[data-t="duel-hit-point-ab-a-1"]').focus();
  await waitZoomSettled(page, 80);
  const p2Start = await readFocusSafeSnapshot(page);
  await page.evaluate(() => {
    (window as Window & { __reviewScrollCalls?: unknown[] }).__reviewScrollCalls = [];
    window.addEventListener(
      'resize',
      () => {
        requestAnimationFrame(() => window.scrollBy({ top: -120, behavior: 'instant' }));
      },
      { once: true },
    );
  });
  await page.setViewportSize({ width: 1280, height: 400 });
  await waitZoomSettled(page, 340);
  const p2After = await readFocusSafeSnapshot(page);
  expect((await readScrollBehaviorCalls(page)).filter((c) => c.behavior === 'instant')).toHaveLength(0);
  expect(p2After.scrollY).toBeCloseTo(p2Start.scrollY - 120, 1);
}
