/**
 * R1 独立复核专项回归 E2E：
 * - P1-1: 慢加载图标释放后不引发同步重绘风暴或长冻结
 * - P1-3: 360×640 / 390×667 / 390×844 带长自定义种子（1234567890）时头栏零重叠且按钮 >=44×44 可点
 * - P1-4: 真触摸双指非对称捏合（一指固定另一指移动）锚点精确跟随
 */
import { buildMixedDuelHash } from './helpers/duel';
import { expect, expectNoHorizontalOverflow, openRoute, test } from './helpers/journey';

const MIXED_3ROW_HASH = buildMixedDuelHash(
  { civ: 'Byzantines', age: '4', techs: [], rows: [{ uid: '359', qty: '40' }, { uid: '569', qty: '40' }, { uid: '567', qty: '40' }] },
  { civ: 'Khmer', age: '4', techs: [], rows: [{ uid: '492', qty: '40' }, { uid: '542', qty: '40' }, { uid: '550', qty: '40' }] },
);

interface DebugSnap {
  draws: number;
  trajBuilds: number;
  lastRect: { cx: number; cy: number; halfW: number; halfH: number };
}

test('P1-1: 6 张慢加载单位图标同时就绪时不产生重绘风暴或页面冻结', async ({ page }) => {
  const held: Array<() => void> = [];
  await page.route('**/img/units/*.webp', async (route) => {
    await new Promise<void>((resolve) => held.push(resolve));
    await route.continue();
  });

  await openRoute(page, MIXED_3ROW_HASH, '[data-t="replay-stage-canvas"]', {
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  // Zoom in so unit icons are requested (rPx >= 9)
  await page.locator('[data-t="replay-cam-zoom-in"]').click();
  await page.locator('[data-t="replay-cam-zoom-in"]').click();
  await page.waitForTimeout(150);

  // Paused release: coalesced to at most 1 rAF redraw (never 6+ or exponential)
  const pausedBefore = await page.evaluate(() =>
    document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!.__sim2dDebug?.draws ?? 0,
  );
  // Capture playing window with simultaneous release after 500ms delay
  await page.locator('.br-btn-pri').click();
  await page.waitForTimeout(500);
  const playStats = await page.evaluate(async () => {
    const c = document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!;
    const before = c.__sim2dDebug?.draws ?? 0;
    let prev = performance.now();
    let maxGap = 0;
    let maxDrawStep = 0;
    let prevDraws = before;
    for (let i = 0; i < 30; i++) {
      await new Promise<number>((r) => requestAnimationFrame(r));
      const now = performance.now();
      const curDraws = c.__sim2dDebug?.draws ?? 0;
      maxGap = Math.max(maxGap, now - prev);
      maxDrawStep = Math.max(maxDrawStep, curDraws - prevDraws);
      prev = now;
      prevDraws = curDraws;
    }
    return { totalDelta: (c.__sim2dDebug?.draws ?? 0) - before, maxGap, maxDrawStep };
  });
  // Release all held unit icons right before checking another burst window while playing
  const heldCount = held.length;
  for (const rel of held.splice(0)) rel();
  const burstAfter = await page.evaluate(async () => {
    const c = document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!;
    const before = c.__sim2dDebug?.draws ?? 0;
    let prev = performance.now();
    let maxGap = 0;
    let maxDrawStep = 0;
    let prevDraws = before;
    for (let i = 0; i < 25; i++) {
      await new Promise<number>((r) => requestAnimationFrame(r));
      const now = performance.now();
      const curDraws = c.__sim2dDebug?.draws ?? 0;
      maxGap = Math.max(maxGap, now - prev);
      maxDrawStep = Math.max(maxDrawStep, curDraws - prevDraws);
      prev = now;
      prevDraws = curDraws;
    }
    return { totalDelta: (c.__sim2dDebug?.draws ?? 0) - before, maxGap, maxDrawStep };
  });
  await page.locator('.br-btn-pri').click();

  expect(pausedBefore).toBeGreaterThan(0);
  expect(heldCount).toBeGreaterThanOrEqual(4);
  expect(playStats.maxGap).toBeLessThan(100);
  expect(burstAfter.maxGap).toBeLessThan(100);
  expect(burstAfter.maxDrawStep).toBeLessThanOrEqual(2);
  expect(burstAfter.totalDelta).toBeLessThanOrEqual(40);
});

test('P1-3: 矮屏与 390px 在自定义长种子 1234567890 下零重叠且按钮 >=44×44 可点击', async ({ page }) => {
  const cases = [
    { width: 360, height: 640, theme: 'light' as const, seed: '1234567890' },
    { width: 360, height: 640, theme: 'dark' as const, seed: '573671' },
    { width: 390, height: 667, theme: 'light' as const, seed: '573671' },
    { width: 390, height: 667, theme: 'dark' as const, seed: '1234567890' },
    { width: 390, height: 844, theme: 'light' as const, seed: '1234567890' },
  ];
  for (const c of cases) {
    await openRoute(page, `/duel?a=492.Britons.4.f.&b=569.Franks.4.f.&m=1&seed=${c.seed}`, '[data-t="replay-cam-mobile-toggle"]', {
      viewport: { width: c.width, height: c.height },
      theme: c.theme,
    });
    // Jump to active ranged volley phase where phase label is longest ("远程先手齐射 · 第 1 轮")
    await page.evaluate(() => {
      const r = document.querySelector<HTMLInputElement>('.br-range')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(r, '2.5');
      r.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(40);

    const check = await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('[data-t="replay-cam-mobile-toggle"]')!;
      btn.scrollIntoView({ block: 'center' });
      const btnRect = btn.getBoundingClientRect();
      const intersectArea = (a: DOMRect, b: DOMRect) => {
        const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
        const h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        return w * h;
      };
      const meta = document.querySelector<HTMLElement>('.br-meta')!.getBoundingClientRect();
      const timePill = document.querySelector<HTMLElement>('.br-time-pill')!;
      const timeRect = timePill.getBoundingClientRect();
      const seedRect = document.querySelector<HTMLElement>('[data-t="replay-seed-pill"]')!.getBoundingClientRect();
      const hitsCenter = btn.contains(document.elementFromPoint(btnRect.left + btnRect.width / 2, btnRect.top + btnRect.height / 2));
      let hitCount = 0;
      let totalPoints = 0;
      for (const fx of [0.15, 0.5, 0.85]) {
        for (const fy of [0.15, 0.5, 0.85]) {
          totalPoints++;
          const x = btnRect.left + btnRect.width * fx;
          const y = btnRect.top + btnRect.height * fy;
          if (btn.contains(document.elementFromPoint(x, y))) hitCount++;
        }
      }
      return {
        btnW: btnRect.width,
        btnH: btnRect.height,
        ovMeta: intersectArea(btnRect, meta),
        ovTime: intersectArea(btnRect, timeRect),
        ovSeed: intersectArea(btnRect, seedRect),
        timeTruncated: timePill.scrollWidth > timePill.clientWidth + 1,
        hitsCenter,
        hitCount,
        totalPoints,
      };
    });
    expect(check.btnW).toBeGreaterThanOrEqual(44);
    expect(check.btnH).toBeGreaterThanOrEqual(44);
    expect(check.ovMeta).toBe(0);
    expect(check.ovTime).toBe(0);
    expect(check.ovSeed).toBe(0);
    expect(check.timeTruncated).toBe(false);
    expect(check.hitsCenter).toBe(true);
    expect(check.hitCount).toBe(check.totalPoints);
    await expectNoHorizontalOverflow(page);
  }
});

test.describe('P1-4 CDP touch', () => {
  test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

  test('P1-4: 真触摸双指非对称捏合保持原中点世界锚点跟随新中点', async ({ page, context }) => {
    await openRoute(page, MIXED_3ROW_HASH, '[data-t="replay-stage-canvas"]', {
      viewport: { width: 390, height: 844 },
      theme: 'dark',
    });
    // Switch to overview first, then pinch from zoom 1.0 -> 2.0 by keeping finger 1 fixed & moving finger 2 +80px
    await page.locator('[data-t="replay-cam-mobile-toggle"]').click();
    await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'overview');

    const stageCanvas = page.locator('[data-t="replay-stage-canvas"]');
    await stageCanvas.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const box = (await stageCanvas.boundingBox())!;
    const rectBefore = await page.evaluate(() =>
      document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!.__sim2dDebug!.lastRect,
    );
    const fx1 = box.x + box.width * 0.25;
    const fy = box.y + box.height * 0.5;
    const fx2Start = box.x + box.width * 0.5; // dist = 0.25 * width (~83px)
    const fx2End = fx2Start + 80; // dist grows by +80px, midpoint shifts right +40px
    const midStartNormX = ((fx1 + fx2Start) * 0.5 - box.x) / box.width;
    const midEndNormX = ((fx1 + fx2End) * 0.5 - box.x) / box.width;
    const anchorWx = rectBefore.cx + (midStartNormX - 0.5) * 2 * rectBefore.halfW;

    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: fx1, y: fy, id: 1 },
        { x: fx2Start, y: fy, id: 2 },
      ],
    });
    for (let i = 1; i <= 8; i++) {
      const x2 = fx2Start + ((fx2End - fx2Start) * i) / 8;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          { x: fx1, y: fy, id: 1 },
          { x: x2, y: fy, id: 2 },
        ],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);

    const rectAfter = await page.evaluate(() =>
      document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!.__sim2dDebug!.lastRect,
    );
    const resolvedWx = rectAfter.cx + (midEndNormX - 0.5) * 2 * rectAfter.halfW;
    const pxErr = Math.abs((resolvedWx - anchorWx) / (2 * rectAfter.halfW)) * box.width;
    expect(rectAfter.halfW).toBeLessThan(rectBefore.halfW * 0.7);
    expect(pxErr).toBeLessThan(1.0);
  });

  test('R2 P1/P2-2/P2-3: 跨路径与跨主题整画布零像素差、冷启动单次轨迹构建与减少动态手动回全景', async ({ page, context }) => {
    await openRoute(page, MIXED_3ROW_HASH, '[data-t="replay-stage-canvas"]', {
      viewport: { width: 390, height: 844 },
      theme: 'light',
    });
    // P2-3: cold mount must build camera trajectory exactly ONCE (no wasted 640x340 placeholder build)
    const coldBuilds = await page.evaluate(() =>
      document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!.__sim2dDebug?.trajBuilds ?? -1,
    );
    expect(coldBuilds).toBe(1);

    // R2 P1: 0s->4s vs 0s->2.5s->4s vs 0s->7s->4s across light/dark cache clears -> 0 diff pixels
    const jumpAndWait = async (t: string) => {
      await page.locator('.br-range').evaluate((el, v) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, t);
      await page.waitForTimeout(180);
    };
    const flipTheme = async (to: 'dark' | 'light') => {
      await page.evaluate((theme) => {
        localStorage.setItem('aoe2-theme', theme);
        document.documentElement.dataset.theme = theme;
      }, to);
      await page.waitForTimeout(120);
    };
    const diffAgainstBaseline = async (saveBase: boolean) =>
      page.evaluate((save) => {
        const c = document.querySelector<HTMLCanvasElement & { __sim2dDebug?: DebugSnap }>('[data-t="replay-stage-canvas"]')!;
        const data = new Uint32Array(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.buffer);
        const w = window as unknown as { __r2Base?: Uint32Array };
        if (save) {
          w.__r2Base = data;
          return { diffPixels: 0, rect: c.__sim2dDebug!.lastRect };
        }
        const base = w.__r2Base!;
        let diffPixels = 0;
        for (let i = 0; i < data.length; i++) if (data[i] !== base[i]) diffPixels++;
        return { diffPixels, rect: c.__sim2dDebug!.lastRect };
      }, saveBase);

    await jumpAndWait('4');
    const base = await diffAgainstBaseline(true);
    await flipTheme('dark');
    await jumpAndWait('2.5');
    await flipTheme('light');
    await jumpAndWait('4');
    const via25 = await diffAgainstBaseline(false);
    await flipTheme('dark');
    await jumpAndWait('7');
    await flipTheme('light');
    await jumpAndWait('4');
    const via7 = await diffAgainstBaseline(false);
    expect(via25.rect).toEqual(base.rect);
    expect(via7.rect).toEqual(base.rect);
    expect(via25.diffPixels).toBe(0);
    expect(via7.diffPixels).toBe(0);

    // P2-2: prefers-reduced-motion disables toggle only in overview; after manual pinch it enables one-tap return to overview
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRoute(page, MIXED_3ROW_HASH, '[data-t="replay-cam-mobile-toggle"]', {
      viewport: { width: 390, height: 844 },
      theme: 'dark',
    });
    const mobToggle = page.locator('[data-t="replay-cam-mobile-toggle"]');
    await expect(mobToggle).toBeDisabled();
    await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'overview');

    const stageCanvas = page.locator('[data-t="replay-stage-canvas"]');
    await stageCanvas.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const box = (await stageCanvas.boundingBox())!;
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: box.x + box.width * 0.35, y: box.y + box.height * 0.5, id: 1 },
        { x: box.x + box.width * 0.65, y: box.y + box.height * 0.5, id: 2 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: box.x + box.width * 0.2, y: box.y + box.height * 0.5, id: 1 },
        { x: box.x + box.width * 0.8, y: box.y + box.height * 0.5, id: 2 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'manual');
    await expect(mobToggle).toBeEnabled();
    await mobToggle.click();
    await expect(page.locator('.br-stage-wrap')).toHaveAttribute('data-cam-mode', 'overview');
    await expect(mobToggle).toBeDisabled();
  });
});
