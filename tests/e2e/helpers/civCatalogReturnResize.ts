import { expect, nextFrames, type Page } from './journey';
import {
  expectCatalogDestination,
  expectFirstEvidenceAfterTab,
  expectFormationsAfterShiftTab,
  readCatalogEntryGeometry,
  readStableCatalogEntryGeometry,
} from './civCatalogReturn';

export interface CatalogResizeCiv {
  en: string;
  zh: string;
  results: number;
  firstEvidence: string;
}

export type CatalogResizeMode = 'immediate' | 'frame1' | 'frame2';
export type CatalogFirstKey = 'tab' | 'shift';

interface CatalogResizeProbeFrame {
  frame: number;
  width: number;
  scrollY: number;
  active: string;
  top: number | null;
  bars: number[];
}

interface CatalogResizeProbe {
  focusCount: number;
  resizeRequestFrame: number | null;
  firstWideFrame: number | null;
  frames: CatalogResizeProbeFrame[];
}

type CatalogProbeWindow = Window & {
  __catalogResizeProbe?: CatalogResizeProbe;
  catalogResizeWideControl?: () => Promise<void>;
};

type CatalogHoldWindow = Window & { __catalogHeldFocus?: boolean };

export async function exposeCatalogResizeControl(page: Page) {
  await page.exposeFunction('catalogResizeWideControl', async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
  });
}

async function focusFirstEvidenceNaturally(page: Page, civ: CatalogResizeCiv) {
  const button = page.getByLabel(civ.firstEvidence, { exact: true }).first();
  for (let count = 0; count < 80; count++) {
    if (await button.evaluate((el) => document.activeElement === el)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`自然 Tab 未到达首个依据：${civ.en}`);
}

export async function prepareNarrowCatalogEntry(page: Page, civ: CatalogResizeCiv, natural: boolean) {
  await page.setViewportSize({ width: 390, height: 844 });
  await nextFrames(page, 2);
  await page.evaluate(() => window.scrollTo(0, 347));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(347);
  if (natural) {
    await focusFirstEvidenceNaturally(page, civ);
    await page.evaluate(() => window.scrollTo(0, 347));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(347);
  } else {
    await page.locator('#bonuses .brow-action').first().focus();
  }
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('civ-bonuses-catalog-link')).toBeFocused();
}

export async function installCatalogResizeProbe(page: Page, mode: CatalogResizeMode) {
  await page.evaluate((kind) => {
    const win = window as unknown as CatalogProbeWindow;
    const probe: CatalogResizeProbe = {
      focusCount: 0,
      resizeRequestFrame: kind === 'immediate' ? 0 : null,
      firstWideFrame: null,
      frames: [],
    };
    win.__catalogResizeProbe = probe;
    document.addEventListener(
      'focusin',
      (event) => {
        if (event.target instanceof HTMLElement && event.target.matches('.civ-bonus-catalog-link')) probe.focusCount += 1;
      },
      { capture: true },
    );
    window.addEventListener(
      'popstate',
      () => {
        let frame = 0;
        const step = () => {
          frame += 1;
          if ((kind === 'frame1' && frame === 1) || (kind === 'frame2' && frame === 2)) {
            probe.resizeRequestFrame = frame;
            void win.catalogResizeWideControl?.();
          }
          const active = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.testid || document.activeElement.id || document.activeElement.tagName : '';
          const rect = document.querySelector('[data-testid="civ-bonuses-catalog-link"]')?.getBoundingClientRect();
          probe.frames.push({
            frame,
            width: window.innerWidth,
            scrollY: window.scrollY,
            active,
            top: rect?.top ?? null,
            bars: [...document.querySelectorAll('header.topbar,nav.civ-chapters')].map((bar) => bar.getBoundingClientRect().bottom),
          });
          if (probe.firstWideFrame === null && window.innerWidth === 1280) probe.firstWideFrame = frame;
          if (frame < 14) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      },
      { capture: true, once: true },
    );
  }, mode);
}

export async function readCatalogResizeProbe(page: Page): Promise<CatalogResizeProbe | null> {
  return page.evaluate(() => {
    const probe = (window as unknown as CatalogProbeWindow).__catalogResizeProbe;
    if (!probe) return null;
    return {
      focusCount: probe.focusCount,
      resizeRequestFrame: probe.resizeRequestFrame,
      firstWideFrame: probe.firstWideFrame,
      frames: probe.frames.map((frame) => ({ ...frame, bars: [...frame.bars] })),
    };
  });
}

export async function expectCatalogEntryFullyExposed(page: Page) {
  const metrics = await page.getByTestId('civ-bonuses-catalog-link').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const pad = Math.max(4, Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset));
    const bars = [...document.querySelectorAll('header.topbar, nav.civ-chapters')].map((bar) => bar.getBoundingClientRect());
    const safeTop = Math.max(0, ...bars.map((bar) => (bar.height > 0 && bar.bottom > 0 ? bar.bottom : 0)));
    const centerX = (rect.left + rect.right) / 2;
    const centerY = (rect.top + rect.bottom) / 2;
    const points: Array<[number, number]> = [
      [centerX, centerY],
      [rect.left + 1, centerY],
      [rect.right - 1, centerY],
      [centerX, rect.top + 1],
      [centerX, rect.bottom - 1],
    ];
    return {
      hits: points.map(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return hit !== null && el.contains(hit);
      }),
      outerTopGap: rect.top - pad - safeTop,
      bottom: rect.bottom + pad,
      viewportBottom: window.innerHeight,
    };
  });
  expect(metrics.hits).toEqual([true, true, true, true, true]);
  expect(metrics.outerTopGap).toBeGreaterThanOrEqual(0);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportBottom);
  return metrics;
}

export async function expectCatalogFirstKeyRoundTrip(page: Page, civ: CatalogResizeCiv, firstKey: CatalogFirstKey) {
  const link = page.getByTestId('civ-bonuses-catalog-link');
  if (firstKey === 'tab') {
    await expectFirstEvidenceAfterTab(page, civ.firstEvidence);
    await page.keyboard.press('Shift+Tab');
    await expect(link).toBeFocused();
    return;
  }
  await expectFormationsAfterShiftTab(page);
  await page.keyboard.press('Tab');
  await expect(link).toBeFocused();
}

function hadThreeIdenticalNarrowFramesBeforeWide(probe: CatalogResizeProbe): boolean {
  const limit = probe.firstWideFrame ?? probe.frames.length + 1;
  let runKey = '';
  let run = 0;
  for (const frame of probe.frames) {
    if (frame.frame >= limit) break;
    if (frame.width !== 390 || frame.active !== 'civ-bonuses-catalog-link' || frame.top === null) {
      runKey = '';
      run = 0;
      continue;
    }
    const key = `${frame.width}|${frame.scrollY}|${frame.top}|${frame.bars.join(',')}`;
    if (key === runKey) run += 1;
    else {
      runKey = key;
      run = 1;
    }
    if (run >= 3) return true;
  }
  return false;
}

export async function runCatalogResizeRound(page: Page, civ: CatalogResizeCiv, mode: CatalogResizeMode, firstKey: CatalogFirstKey, natural: boolean) {
  await prepareNarrowCatalogEntry(page, civ, natural);
  const before = await readCatalogEntryGeometry(page);
  await page.keyboard.press('Enter');
  await expectCatalogDestination(page, civ);
  await page.waitForTimeout(150);
  await installCatalogResizeProbe(page, mode);
  if (mode === 'immediate') await page.setViewportSize({ width: 1280, height: 900 });
  await page.goBack();
  await expect.poll(async () => (await readCatalogResizeProbe(page))?.firstWideFrame ?? null).not.toBeNull();
  const link = page.getByTestId('civ-bonuses-catalog-link');
  await expect(link).toBeFocused({ timeout: 3000 });
  const stable = await readStableCatalogEntryGeometry(page);
  await nextFrames(page, 4);
  expect(await readCatalogEntryGeometry(page)).toEqual(stable);
  const probe = await readCatalogResizeProbe(page);
  if (!probe) throw new Error('缺少回程时序探针');
  expect(probe.focusCount).toBe(1);
  expect(probe.resizeRequestFrame).toBe(mode === 'immediate' ? 0 : mode === 'frame1' ? 1 : 2);
  expect(probe.firstWideFrame).not.toBeNull();
  if (mode === 'immediate') expect(probe.firstWideFrame).toBe(1);
  else expect(probe.firstWideFrame!).toBeGreaterThan(probe.resizeRequestFrame!);
  expect(await page.evaluate(() => window.innerWidth)).toBe(1280);
  expect(stable.width).toBeGreaterThan(before.width);
  const settledNarrowBeforeWide = mode === 'frame2' && hadThreeIdenticalNarrowFramesBeforeWide(probe);
  if (settledNarrowBeforeWide) {
    // 外部放宽 IPC 晚于 3 次连续相同窄屏绘制才到达时，不得重启或追滚。
    expect(stable.scrollY, `${civ.en} ${mode} late-wide firstWide=${probe.firstWideFrame}`).toBe(347);
  } else {
    expect(stable.scrollY, `${civ.en} ${mode} req=${probe.resizeRequestFrame} firstWide=${probe.firstWideFrame} frames=${JSON.stringify(probe.frames)}`).toBeLessThan(347);
    const metrics = await expectCatalogEntryFullyExposed(page);
    expect(metrics.outerTopGap).toBeLessThan(1);
  }
  await expectCatalogFirstKeyRoundTrip(page, civ, firstKey);
}

export async function enterCatalogThenHoldPendingReturn(page: Page, civ: CatalogResizeCiv) {
  await prepareNarrowCatalogEntry(page, civ, false);
  await page.keyboard.press('Enter');
  await expectCatalogDestination(page, civ);
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const section = document.querySelector('[data-testid="civ-bonuses"]');
      if (!section) return;
      section.ariaBusy = 'true';
      observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
  await page.goBack();
  await expect(page.getByTestId('civ-bonuses')).toHaveAttribute('aria-busy', 'true');
}

export async function moveCatalogHoldAfterEntryFocus(page: Page) {
  await page.evaluate(() => {
    const win = window as unknown as CatalogHoldWindow & { __catalogFocusCount?: number };
    win.__catalogHeldFocus = false;
    win.__catalogFocusCount = 0;
    document.addEventListener(
      'focusin',
      (event) => {
        if (!(event.target instanceof HTMLElement) || event.target.dataset.testid !== 'civ-bonuses-catalog-link') return;
        win.__catalogFocusCount = (win.__catalogFocusCount ?? 0) + 1;
        if (win.__catalogHeldFocus) return;
        const section = document.querySelector('[data-testid="civ-bonuses"]');
        if (section) section.ariaBusy = 'true';
        win.__catalogHeldFocus = true;
      },
      { capture: true },
    );
    const section = document.querySelector('[data-testid="civ-bonuses"]');
    if (section) section.ariaBusy = 'false';
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as CatalogHoldWindow).__catalogHeldFocus)).toBe(true);
  await expect(page.getByTestId('civ-bonuses-catalog-link')).toBeFocused();
  await expect(page.getByTestId('civ-bonuses')).toHaveAttribute('aria-busy', 'true');
}

export async function prepareHeldFocusedWideReturn(page: Page, civ: CatalogResizeCiv) {
  await enterCatalogThenHoldPendingReturn(page, civ);
  await moveCatalogHoldAfterEntryFocus(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1280);
  await nextFrames(page, 2);
}

export async function releaseCatalogHold(page: Page) {
  if ((await page.getByTestId('civ-bonuses').count()) > 0) {
    await page.getByTestId('civ-bonuses').evaluate((section) => {
      section.ariaBusy = 'false';
    });
  }
  await nextFrames(page, 12);
}

export async function insertMainTopSpacer(page: Page, height = 4) {
  await page.evaluate((px) => {
    const spacer = document.createElement('div');
    spacer.style.height = `${px}px`;
    spacer.dataset.catalogReturnSpacer = 'true';
    document.querySelector('main')?.prepend(spacer);
  }, height);
}

export async function clickCatalogSectionBlank(page: Page) {
  const point = await page.evaluate(() => {
    const head = document.querySelector('.civ-section-head');
    if (!head) return null;
    const rect = head.getBoundingClientRect();
    const bars = [...document.querySelectorAll('header.topbar, nav.civ-chapters')].map((bar) => bar.getBoundingClientRect().bottom);
    const safeTop = Math.max(0, ...bars);
    const minY = Math.ceil(Math.max(rect.top + 2, safeTop + 6));
    for (let y = Math.floor(rect.bottom - 2); y >= minY; y -= 3) {
      for (let x = Math.ceil(rect.left + 2); x < Math.floor(rect.right - 1); x += 3) {
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
        if (document.elementFromPoint(x, y) === head) return { x, y };
      }
    }
    return null;
  });
  if (!point) throw new Error('未找到章节头空白命中点');
  await page.mouse.click(point.x, point.y);
}
