import type { Page } from './journey';

type HeldRafWindow = Window & {
  __heldRafQueue?: (((time: number) => void) | undefined)[];
  __heldRafPatched?: boolean;
};

export interface ActiveElementSnapshot {
  readonly testId: string;
  readonly tag: string;
  readonly text: string;
  readonly scrollY: number;
}

export interface RangeFocusProbeSample {
  readonly className: string;
  readonly outlineColor: string;
  readonly outlineOffset: string;
  readonly outlineStyle: string;
  readonly outlineWidth: string;
}

export interface RangePresentation {
  readonly className: string;
  readonly focused: boolean;
  readonly focusVisible: boolean;
  readonly outlineColor: string;
  readonly outlineOffset: string;
  readonly outlineStyle: string;
  readonly outlineWidth: string;
  readonly rectBottom: number;
  readonly rectTop: number;
}

export interface ScrollCall {
  readonly behavior: string;
  readonly scrollY: number;
  readonly top: number;
}

/** Park requestAnimationFrame callbacks so tests can perform a player takeover before review work runs. */
export async function holdAnimationFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as HeldRafWindow;
    win.__heldRafQueue = [];
    if (win.__heldRafPatched) return;
    win.__heldRafPatched = true;
    window.requestAnimationFrame = (callback) => {
      win.__heldRafQueue!.push(callback);
      return win.__heldRafQueue!.length;
    };
    window.cancelAnimationFrame = (id) => {
      win.__heldRafQueue![id - 1] = undefined;
    };
  });
}

export async function releaseHeldAnimationFrames(page: Page, rounds = 6): Promise<void> {
  await page.evaluate((count) => {
    const win = window as HeldRafWindow;
    for (let round = 0; round < count; round++) {
      const queue = win.__heldRafQueue?.splice(0) ?? [];
      for (const callback of queue) callback?.(performance.now());
    }
  }, rounds);
}

export async function heldAnimationFrameCount(page: Page): Promise<number> {
  return page.evaluate(() => ((window as HeldRafWindow).__heldRafQueue ?? []).filter(Boolean).length);
}

export async function activeElementSnapshot(page: Page): Promise<ActiveElementSnapshot> {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    return {
      testId: active?.getAttribute('data-t') ?? '',
      tag: active?.tagName ?? '',
      text: (active?.textContent ?? '').trim().replace(/\s+/g, ' '),
      scrollY: window.scrollY,
    };
  });
}

/** Record the computed outline at the focus event itself, before any following key or scroll-settled assertion. */
export async function installRangeFocusProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as Window & { __rangeFocusSamples?: RangeFocusProbeSample[] };
    win.__rangeFocusSamples = [];
    if ((win as Window & { __rangeFocusProbeInstalled?: boolean }).__rangeFocusProbeInstalled) return;
    (win as Window & { __rangeFocusProbeInstalled?: boolean }).__rangeFocusProbeInstalled = true;
    document.addEventListener('focusin', (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.getAttribute('data-t') !== 'replay-range') return;
      const style = getComputedStyle(target);
      win.__rangeFocusSamples?.push({
        className: target.className,
        outlineColor: style.outlineColor,
        outlineOffset: style.outlineOffset,
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      });
    }, true);
  });
}

export async function rangeFocusProbeSamples(page: Page): Promise<readonly RangeFocusProbeSample[]> {
  return page.evaluate(() => ((window as Window & { __rangeFocusSamples?: RangeFocusProbeSample[] }).__rangeFocusSamples ?? []) as readonly RangeFocusProbeSample[]);
}

export async function readRangePresentation(page: Page): Promise<RangePresentation> {
  return page.evaluate(() => {
    const range = document.querySelector<HTMLElement>('[data-t="replay-range"]');
    if (!range) throw new Error('missing replay range');
    const style = getComputedStyle(range);
    const rect = range.getBoundingClientRect();
    return {
      className: range.className,
      focused: document.activeElement === range,
      focusVisible: range.matches(':focus-visible'),
      outlineColor: style.outlineColor,
      outlineOffset: style.outlineOffset,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      rectBottom: rect.bottom,
      rectTop: rect.top,
    };
  });
}

export async function installScrollBehaviorRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as Window & { __reviewScrollCalls?: ScrollCall[]; __reviewScrollRecorderInstalled?: boolean };
    win.__reviewScrollCalls = [];
    if (win.__reviewScrollRecorderInstalled) return;
    win.__reviewScrollRecorderInstalled = true;
    const nativeScrollTo = window.scrollTo.bind(window);
    window.scrollTo = ((x?: number | ScrollToOptions, y?: number) => {
      if (typeof x === 'object' && x) {
        win.__reviewScrollCalls?.push({ behavior: String(x.behavior ?? 'auto'), scrollY: window.scrollY, top: Number(x.top ?? window.scrollY) });
        return nativeScrollTo(x);
      }
      return nativeScrollTo(x as number, y as number);
    }) as typeof window.scrollTo;
  });
}

export async function readScrollBehaviorCalls(page: Page): Promise<readonly ScrollCall[]> {
  return page.evaluate(() => ((window as Window & { __reviewScrollCalls?: ScrollCall[] }).__reviewScrollCalls ?? []) as readonly ScrollCall[]);
}

/** Replace only smooth scrolling with a deterministic cancellable animation; auto scrollTo still wins, as in the browser. */
export async function installControlledSmoothScroll(page: Page, durationMs = 700): Promise<void> {
  await page.evaluate((duration) => {
    const win = window as Window & { __reviewControlledScrollCalls?: ScrollCall[] };
    const nativeScrollTo = window.scrollTo.bind(window);
    let generation = 0;
    win.__reviewControlledScrollCalls = [];
    window.scrollTo = ((x?: number | ScrollToOptions, y?: number) => {
      if (!(typeof x === 'object' && x)) return nativeScrollTo(x as number, y as number);
      const top = Number(x.top ?? window.scrollY);
      const behavior = String(x.behavior ?? 'auto');
      win.__reviewControlledScrollCalls?.push({ behavior, scrollY: window.scrollY, top });
      generation += 1;
      const ticket = generation;
      if (behavior !== 'smooth') {
        nativeScrollTo({ top, behavior: 'auto' });
        return;
      }
      const startY = window.scrollY;
      const startedAt = performance.now();
      const step = (now: number) => {
        if (ticket !== generation) return;
        const progress = Math.max(0, Math.min(1, (now - startedAt) / duration));
        nativeScrollTo({ top: startY + (top - startY) * progress, behavior: 'auto' });
        if (progress < 1) window.requestAnimationFrame(step);
      };
      window.requestAnimationFrame(step);
    }) as typeof window.scrollTo;
  }, durationMs);
}

export async function readControlledScrollCalls(page: Page): Promise<readonly ScrollCall[]> {
  return page.evaluate(() => ((window as Window & { __reviewControlledScrollCalls?: ScrollCall[] }).__reviewControlledScrollCalls ?? []) as readonly ScrollCall[]);
}

export async function readRangeSafetyGeometry(page: Page) {
  return page.evaluate(() => {
    const section = document.querySelector<HTMLElement>('[data-t="battle-replay"]');
    const range = document.querySelector<HTMLInputElement>('[data-t="replay-range"]');
    const canvas = document.querySelector<HTMLElement>('[data-t="replay-stage-canvas"]');
    const play = document.querySelector<HTMLElement>('.br-btn-pri');
    const topbar = document.querySelector<HTMLElement>('header.topbar');
    if (!section || !range || !canvas || !play) throw new Error('missing replay geometry');
    const rect = (el: Element) => el.getBoundingClientRect();
    const active = document.activeElement as HTMLElement | null;
    const style = getComputedStyle(range);
    return {
      activeTestId: active?.getAttribute('data-t') ?? '',
      canvasBottom: rect(canvas).bottom,
      detailsOpen: Boolean(document.querySelector<HTMLDetailsElement>('[data-t="duel-hit-list-details"]')?.open),
      outlineOffset: style.outlineOffset,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      playBottom: rect(play).bottom,
      rangeBottom: rect(range).bottom,
      rangeTop: rect(range).top,
      safeBottom: window.innerHeight - 8,
      safeTop: rect(topbar ?? section).bottom + 8,
      scrollY: window.scrollY,
      sectionTop: rect(section).top,
      timeText: section.querySelector('[data-t="replay-time"]')?.textContent?.trim() ?? '',
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
    };
  });
}
