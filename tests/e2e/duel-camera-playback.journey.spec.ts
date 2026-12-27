/**
 * 阶段 2 E2E 验收：60Hz 回放与 React 10Hz 解耦（AC-1/AC-2）、390 4×CPU 性能（AC-3）、
 * 同一 t 像素与镜头一致（AC-4）、暗色全页 B 方同色与 Axe 零违规（AC-8）、
 * 镜头三态/不劫持滚轮与单指/resize/reduced-motion/混编 3 编组行 6 形状/窄口零越壁（AC-9）。
 */
import { AXE_WCAG21, buildMixedDuelHash } from './helpers/duel';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, openRoute, test } from './helpers/journey';

const MIXED_3ROW_HASH = buildMixedDuelHash(
  { civ: 'Byzantines', age: '4', techs: [], rows: [{ uid: '359', qty: '40' }, { uid: '569', qty: '40' }, { uid: '567', qty: '40' }] },
  { civ: 'Khmer', age: '4', techs: [], rows: [{ uid: '492', qty: '40' }, { uid: '542', qty: '40' }, { uid: '550', qty: '40' }] },
);
const CHOKE_HASH = '/duel?a=492.Britons.4.f.&b=569.Franks.4.f.&m=n&na=120&nb=120&el=a&tf=c';

interface DebugSnap {
  draws: number;
  lastDrawMs: number;
  drawMsSamples: number[];
  lastTime: number;
  lastMode: 'focus' | 'overview' | 'manual';
  lastRect: { cx: number; cy: number; halfW: number; halfH: number };
  shapes: { meleeRow0: number; meleeRow1: number; meleeRow2: number; rangedRow0: number; rangedRow1: number; rangedRow2: number; icons: number; drawnUnits: number; drawnHpBars: number };
}

test('AC-1/AC-2/AC-4/AC-9: 60Hz 直绘、React 10Hz 解耦、全画布同一 t 一致、桌面镜头栏与不劫持滚轮', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __reactCommits?: number;
      __REACT_DEVTOOLS_GLOBAL_HOOK__?: {
        supportsFiber?: boolean;
        inject?: () => number;
        onCommitFiberRoot?: (...args: unknown[]) => void;
        onCommitFiberUnmount?: (...args: unknown[]) => void;
        onScheduleFiberRoot?: (...args: unknown[]) => void;
        renderers?: Map<number, unknown>;
      };
    };
    w.__reactCommits = 0;
    const existing = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    const prevCommit = existing?.onCommitFiberRoot;
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      renderers: existing?.renderers ?? new Map(),
      inject: existing?.inject ?? (() => 1),
      onCommitFiberUnmount: existing?.onCommitFiberUnmount ?? (() => undefined),
      onScheduleFiberRoot: existing?.onScheduleFiberRoot ?? (() => undefined),
      ...existing,
      onCommitFiberRoot: (...args: unknown[]) => {
        w.__reactCommits = (w.__reactCommits ?? 0) + 1;
        prevCommit?.(...args);
      },
    };
  });
  await openRoute(page, '/duel?a=492.Britons.4.f.&b=569.Franks.4.f.&m=n&na=40&nb=40', '[data-t="replay-cam-bar"]', {
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  const camBar = page.locator('[data-t="replay-cam-bar"]');
  await expect(camBar).toBeVisible();
  const barBox = (await camBar.boundingBox())!;
  expect(barBox.height).toBeCloseTo(44, 0);
  for (const sel of ['[data-t="replay-cam-focus"]', '[data-t="replay-cam-overview"]', '[data-t="replay-cam-zoom-out"]', '[data-t="replay-cam-zoom-in"]', '[data-t="replay-cam-reset"]']) {
    const b = (await page.locator(sel).boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.locator('.br-controls button')).toHaveCount(5);

  // AC-1 & AC-2: 1× play for ~1.5s — >= 50Hz canvas draws & <= 12/s real React commits
  const playBtn = page.locator('.br-btn-pri');
  const before = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!;
    const timeEl = document.querySelector('[data-t="replay-time"]')!;
    let mutations = 0;
    const obs = new MutationObserver(() => { mutations++; });
    obs.observe(timeEl, { childList: true, characterData: true, subtree: true });
    const w = window as unknown as { __obs?: MutationObserver; __getMut?: () => number; __reactCommits?: number };
    w.__obs = obs;
    w.__getMut = () => mutations;
    return { draws: c.__sim2dDebug?.draws ?? 0, commits: w.__reactCommits ?? 0, t0: performance.now() };
  });
  await playBtn.click();
  await page.waitForTimeout(1500);
  await playBtn.click();
  const after = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!;
    const w = window as unknown as { __obs?: MutationObserver; __getMut?: () => number; __reactCommits?: number };
    const mut = w.__getMut?.() ?? 0;
    w.__obs?.disconnect();
    return { draws: c.__sim2dDebug?.draws ?? 0, commits: w.__reactCommits ?? 0, t1: performance.now(), mut };
  });
  const elapsedSec = (after.t1 - before.t0) / 1000;
  expect((after.draws - before.draws) / elapsedSec).toBeGreaterThanOrEqual(50);
  expect((after.commits - before.commits) / elapsedSec).toBeLessThanOrEqual(12);
  expect(after.mut / elapsedSec).toBeLessThanOrEqual(12);

  // AC-4: same t produces full-canvas identical pixels (<= 1 channel tolerance) & exact camera rect
  const range = page.locator('.br-range');
  const jumpTo = async (val: string) => {
    await range.evaluate((el, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, val);
    await page.waitForTimeout(60);
  };
  await jumpTo('2.0');
  const snapA = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!;
    const ctx = c.getContext('2d')!;
    const img = ctx.getImageData(0, 0, c.width, c.height);
    (window as unknown as { __ac4Buf?: Uint8ClampedArray }).__ac4Buf = new Uint8ClampedArray(img.data);
    return { w: c.width, h: c.height, rect: c.__sim2dDebug?.lastRect };
  });
  await range.press('End');
  await page.waitForTimeout(40);
  await jumpTo('2.0');
  const ac4Diff = await page.evaluate((prev) => {
    const c = document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!;
    const a = (window as unknown as { __ac4Buf?: Uint8ClampedArray }).__ac4Buf!;
    const b = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    if (c.width !== prev.w || c.height !== prev.h || a.length !== b.length) return { maxDiff: 999, rect: c.__sim2dDebug?.lastRect };
    let maxDiff = 0;
    for (let i = 0; i < a.length; i++) {
      const d = Math.abs(a[i]! - b[i]!);
      if (d > maxDiff) maxDiff = d;
    }
    return { maxDiff, rect: c.__sim2dDebug?.lastRect };
  }, snapA);
  expect(ac4Diff.maxDiff).toBeLessThanOrEqual(1);
  expect(ac4Diff.rect).toEqual(snapA.rect);

  // Camera modes, Ctrl+wheel zoom enters manual, ordinary wheel does NOT preventDefault
  await page.locator('[data-t="replay-cam-overview"]').click();
  await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'overview');
  await page.locator('[data-t="replay-cam-focus"]').click();
  await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'focus');
  const wheelCanceled = await page.evaluate(() => {
    const c = document.querySelector('[data-t="replay-stage-canvas"]')!;
    const ev = new WheelEvent('wheel', { deltaY: 120, cancelable: true, bubbles: true });
    c.dispatchEvent(ev);
    const ctrlEv = new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, cancelable: true, bubbles: true });
    c.dispatchEvent(ctrlEv);
    return { normal: ev.defaultPrevented, ctrl: ctrlEv.defaultPrevented };
  });
  expect(wheelCanceled).toEqual({ normal: false, ctrl: true });
  await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'manual');
  await page.locator('[data-t="replay-cam-reset"]').click();
  await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'focus');

  // Resize rebuilds exact WxH trajectory without error
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.waitForTimeout(200);
  await expectNoHorizontalOverflow(page);
});

test('AC-8/AC-9: 混编 3 编组行 6 形状渲染、暗色 B 方全页同色与 Axe 零违规', async ({ page }) => {
  await openRoute(page, MIXED_3ROW_HASH, '[data-t="replay-stage-canvas"]', {
    viewport: { width: 1280, height: 900 },
    theme: 'dark',
  });
  // Assert all 6 mixed row shapes at initial focus (4.5 <= rPx < 9.0) before icon promotion on zoom
  const shapesFocus = await page.evaluate(() => document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!.__sim2dDebug?.shapes);
  expect(shapesFocus).toBeDefined();
  expect(shapesFocus!.drawnUnits).toBeGreaterThan(20);
  expect(shapesFocus!.meleeRow0).toBeGreaterThan(0);
  expect(shapesFocus!.meleeRow1).toBeGreaterThan(0);
  expect(shapesFocus!.meleeRow2).toBeGreaterThan(0);
  expect(shapesFocus!.rangedRow0).toBeGreaterThan(0);
  expect(shapesFocus!.rangedRow1).toBeGreaterThan(0);
  expect(shapesFocus!.rangedRow2).toBeGreaterThan(0);

  // Seek to combat phase and zoom in to verify promotion to 48×48 circular unit icons
  const range = page.locator('.br-range');
  await range.evaluate((el) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '4.0');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('[data-t="replay-cam-zoom-in"]').click();
  await page.locator('[data-t="replay-cam-zoom-in"]').click();
  await page.waitForTimeout(120);
  const shapesZoomed = await page.evaluate(() => document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!.__sim2dDebug?.shapes);
  expect(shapesZoomed!.icons).toBeGreaterThan(0);
  // Check melee row 2 (index 1) & row 3 (index 2) legend icons exist in sidebar & legend
  await expect(page.locator('[data-t="replay-legend-row-0"]')).toBeVisible();
  await expect(page.locator('[data-t="replay-legend-row-1"]')).toBeVisible();
  await expect(page.locator('[data-t="replay-legend-row-2"]')).toBeVisible();
  await expect(page.locator('.br-mix-row .br-row-shape').first()).toBeVisible();

  // Dark B-side color parity check (must resolve to --color-tree-unit-rg, NOT plain --color-link)
  const parity = await page.evaluate(() => {
    const duel = document.querySelector('#duel')!;
    const duelCs = getComputedStyle(duel);
    const rootCs = getComputedStyle(document.documentElement);
    const bSide = duelCs.getPropertyValue('--duel-side-b').trim();
    const treeRg = rootCs.getPropertyValue('--color-tree-unit-rg').trim();
    const cardBorder = getComputedStyle(document.querySelector('.br-side-card.is-b')!).borderTopColor;
    const barBg = getComputedStyle(document.querySelector('.br-bar-fill.is-b')!).backgroundColor;
    const dotBorder = getComputedStyle(document.querySelector('.br-dot.is-b-active')!).borderTopColor;
    return { bSide, treeRg, cardBorder, barBg, dotBorder };
  });
  expect(parity.bSide).toBe(parity.treeRg);
  expect(parity.barBg).toBe(parity.cardBorder);
  expect(parity.dotBorder).toBe(parity.cardBorder);

  await expectAxeClean(page, AXE_WCAG21);
});

test.describe('AC-3 DPR2', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

  test('AC-3/AC-9: 390px DPR2 单按钮零遮挡、reduced-motion 禁用聚焦与 4×CPU 90 间隔掉帧达标', async ({ page, context }) => {
    await openRoute(page, CHOKE_HASH, '[data-t="replay-cam-mobile-toggle"]', {
      viewport: { width: 390, height: 844 },
      theme: 'dark',
    });
    await expect(page.locator('[data-t="replay-cam-bar"]')).toBeHidden();
    const mobBtn = page.locator('[data-t="replay-cam-mobile-toggle"]');
    await expect(mobBtn).toBeVisible();
    const mobBox = (await mobBtn.boundingBox())!;
    const canvasBox = (await page.locator('[data-t="replay-stage-canvas"]').boundingBox())!;
    expect(mobBox.width).toBeGreaterThanOrEqual(44);
    expect(mobBox.height).toBeGreaterThanOrEqual(44);
    expect(mobBox.y + mobBox.height).toBeLessThanOrEqual(canvasBox.y + 1);
    await expect(page.locator('.br-controls button')).toHaveCount(5);
    await expect(page.locator('.br-actions button').last()).toContainText('重播');
    await expectNoHorizontalOverflow(page);

    await mobBtn.click();
    await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'overview');
    await mobBtn.click();
    await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'focus');

    // Seek to 38% combat phase, warmup 10 rAFs, measure full 90 rAF intervals at DPR2 & 4×CPU
    await page.evaluate(() => {
      const r = document.querySelector<HTMLInputElement>('.br-range')!;
      const target = String(Number(r.max) * 0.38);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(r, target);
      r.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.locator('.br-btn-pri').click();
    const perf = await page.evaluate(async () => {
      const c = document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!;
      const waitRaf = () => new Promise<number>((res) => requestAnimationFrame(res));
      for (let i = 0; i < 10; i++) await waitRaf();
      const startLen = c.__sim2dDebug?.drawMsSamples.length ?? 0;
      const startDraws = c.__sim2dDebug?.draws ?? 0;
      const dts: number[] = [];
      let prev = await waitRaf();
      for (let i = 0; i < 90; i++) {
        const cur = await waitRaf();
        dts.push(cur - prev);
        prev = cur;
      }
      const samples = (c.__sim2dDebug?.drawMsSamples.slice(startLen) ?? []).slice().sort((a, b) => a - b);
      const p95 = samples.length ? samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))]! : 0;
      const drops = dts.filter((d) => d > 33.3).length;
      return { count: dts.length, p95, drops, draws: (c.__sim2dDebug?.draws ?? 0) - startDraws };
    });
    await page.locator('.br-btn-pri').click();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    expect(perf.count).toBe(90);
    expect(perf.draws).toBeGreaterThanOrEqual(80);
    expect(perf.p95).toBeLessThanOrEqual(4.5);
    expect(perf.drops).toBeLessThanOrEqual(1);

    // P2-2: Reduced motion defaults to overview & disables focus/mobile toggle with clear title
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await applyTheme(page, 'light');
    await openRoute(page, '/duel?a=492.Britons.4.f.&b=569.Franks.4.f.&m=n&na=10&nb=10', '[data-t="replay-stage-canvas"]', {
      viewport: { width: 390, height: 844 },
    });
    await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'overview');
    await expect(page.locator('[data-t="replay-cam-mobile-toggle"]')).toBeDisabled();
    await expect(page.locator('[data-t="replay-cam-mobile-toggle"]')).toHaveAttribute('title', '已开启减少动态效果，固定全景显示');
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator('[data-t="replay-cam-focus"]')).toBeDisabled();
    await expect(page.locator('[data-t="replay-cam-focus"]')).toHaveAttribute('title', '已开启减少动态效果，固定全景显示');
  });
});
