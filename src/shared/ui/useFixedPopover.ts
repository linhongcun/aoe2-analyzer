/**
 * 桌面视口固定弹层定位（Issue 1280 / Issue 2721）：
 * >= 900px 时首帧同步计算坐标避免 (0,0) 闪烁，随后动态 import('./floatingPopoverEngine')
 * 交由 @floating-ui/dom 接管测量、上下翻转、顶栏安全区避让、视口钳位与外部滚动跟随/离屏关闭；
 * < 900px 交由 CSS 底部抽屉接管，不下载 Floating UI 分块。
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const MOBILE_BREAKPOINT = 900;
const HEADER_SAFE_TOP = 64;
const EDGE_GAP = 16;
const TRIGGER_GAP = 6;
const DESKTOP_MIN_W = 240;
const DESKTOP_MAX_W = 448;
const DESKTOP_MAX_H = 440;
const FLIP_THRESHOLD = 320;
// 覆盖搜索头 + 文明过滤条 + 角色芯片 + 组标题 + 至少 1 条完整 44px 选项；两侧均不足时走安全视口回退
const MIN_COMFORTABLE_H = 240;

export type PopoverPlacement = 'bottom' | 'top' | 'sheet';

export interface FixedPopoverOptions {
  minWidth?: number;
  maxWidth?: number;
  matchTriggerWidth?: boolean;
  maxHeight?: number;
  flipThreshold?: number;
  minComfortableHeight?: number;
}

export interface PopoverLayout {
  mobile: boolean;
  offscreen: boolean;
  placement: PopoverPlacement;
  style?: CSSProperties;
}

type EngineModule = typeof import('./floatingPopoverEngine');
let enginePromise: Promise<EngineModule> | null = null;
const loadEngine = () => (enginePromise ??= import('./floatingPopoverEngine').catch((e) => { enginePromise = null; throw e; }));

const sameLayout = (a: PopoverLayout, b: PopoverLayout) =>
  a.mobile === b.mobile &&
  a.offscreen === b.offscreen &&
  a.placement === b.placement &&
  a.style?.left === b.style?.left &&
  a.style?.top === b.style?.top &&
  a.style?.bottom === b.style?.bottom &&
  a.style?.width === b.style?.width &&
  a.style?.maxHeight === b.style?.maxHeight;

export function resolveFixedPopoverSide(
  rect: Pick<DOMRect, 'top' | 'bottom'>,
  vh: number,
  options?: FixedPopoverOptions,
): 'top' | 'bottom' {
  const flipThreshold = options?.flipThreshold ?? FLIP_THRESHOLD;
  const minComfortableHeight = options?.minComfortableHeight ?? MIN_COMFORTABLE_H;
  const rawBelow = Math.max(0, vh - rect.bottom - TRIGGER_GAP - EDGE_GAP);
  const availAbove = Math.max(0, rect.top - HEADER_SAFE_TOP - TRIGGER_GAP);
  return rawBelow < flipThreshold && availAbove > rawBelow && availAbove >= minComfortableHeight ? 'top' : 'bottom';
}

export function computeFixedPopoverLayout(
  rect: Pick<DOMRect, 'left' | 'top' | 'bottom'> & { width?: number },
  vw: number,
  vh: number,
  options?: FixedPopoverOptions,
): PopoverLayout {
  if (vw < MOBILE_BREAKPOINT) {
    return { mobile: true, offscreen: false, placement: 'sheet' };
  }
  if (rect.top > vh || rect.bottom < 0) {
    return { mobile: false, offscreen: true, placement: 'bottom' };
  }

  const minWidth = options?.minWidth ?? DESKTOP_MIN_W;
  const maxWidth = options?.maxWidth ?? DESKTOP_MAX_W;
  const matchTriggerWidth = options?.matchTriggerWidth ?? false;
  const maxHeightLimit = options?.maxHeight ?? DESKTOP_MAX_H;
  const minComfortableHeight = options?.minComfortableHeight ?? MIN_COMFORTABLE_H;

  const availW = Math.max(160, vw - EDGE_GAP * 2);
  const width =
    matchTriggerWidth && typeof rect.width === 'number'
      ? Math.min(availW, Math.max(minWidth, Math.min(maxWidth, rect.width)))
      : Math.min(maxWidth, Math.max(minWidth, vw - EDGE_GAP * 2));
  const left = Math.max(EDGE_GAP, Math.min(rect.left, vw - EDGE_GAP - width));

  if (resolveFixedPopoverSide(rect, vh, options) === 'top') {
    const bottom = Math.max(EDGE_GAP, vh - rect.top + TRIGGER_GAP);
    const maxHeight = Math.min(maxHeightLimit, Math.max(0, vh - bottom - HEADER_SAFE_TOP));
    return {
      mobile: false,
      offscreen: false,
      placement: 'top',
      style: { position: 'fixed', left, bottom, top: 'auto', width, maxHeight },
    };
  }

  const top = Math.max(HEADER_SAFE_TOP, rect.bottom + TRIGGER_GAP);
  const availBelow = Math.max(0, vh - top - EDGE_GAP);
  if (availBelow >= minComfortableHeight) {
    return {
      mobile: false,
      offscreen: false,
      placement: 'bottom',
      style: { position: 'fixed', left, top, bottom: 'auto', width, maxHeight: Math.min(maxHeightLimit, availBelow) },
    };
  }

  const safeTop = Math.min(HEADER_SAFE_TOP, Math.max(0, vh - EDGE_GAP));
  const maxHeight = Math.min(maxHeightLimit, Math.max(0, vh - safeTop - EDGE_GAP));
  return {
    mobile: false,
    offscreen: false,
    placement: 'bottom',
    style: { position: 'fixed', left, top: safeTop, bottom: 'auto', width, maxHeight },
  };
}

export function useFixedPopover(
  open: boolean,
  triggerRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
  onOffscreenClose: () => void,
  options?: FixedPopoverOptions,
): PopoverLayout {
  const [layout, setLayout] = useState<PopoverLayout>({ mobile: false, offscreen: false, placement: 'bottom' });
  const closeRef = useRef(onOffscreenClose);
  useIsomorphicLayoutEffect(() => { closeRef.current = onOffscreenClose; }, [onOffscreenClose]);
  const minWidth = options?.minWidth;
  const maxWidth = options?.maxWidth;
  const matchTriggerWidth = options?.matchTriggerWidth;
  const maxHeight = options?.maxHeight;
  const flipThreshold = options?.flipThreshold;
  const minComfortableHeight = options?.minComfortableHeight;

  useIsomorphicLayoutEffect(() => {
    if (!open) return;
    const opts: FixedPopoverOptions | undefined =
      minWidth !== undefined || maxWidth !== undefined || matchTriggerWidth !== undefined ||
      maxHeight !== undefined || flipThreshold !== undefined || minComfortableHeight !== undefined
        ? { minWidth, maxWidth, matchTriggerWidth, maxHeight, flipThreshold, minComfortableHeight }
        : undefined;
    let dead = false, session = 0, attached = false, stopEngine: (() => void) | null = null, scrollOn = false;
    const set = (next: PopoverLayout) => { if (!dead) setLayout((prev) => (sameLayout(prev, next) ? prev : next)); };
    const sync = () => {
      const trigger = triggerRef.current;
      if (!trigger || dead) return false;
      const next = computeFixedPopoverLayout(trigger.getBoundingClientRect(), window.innerWidth, window.innerHeight, opts);
      if (next.offscreen) { closeRef.current(); return false; }
      set(next);
      return !next.mobile;
    };
    const onScroll = (e: Event) => { if (!(e.target instanceof Node && panelRef.current?.contains(e.target))) sync(); };
    const setScroll = (on: boolean) => {
      if (on === scrollOn) return;
      scrollOn = on;
      if (on) window.addEventListener('scroll', onScroll, true);
      else window.removeEventListener('scroll', onScroll, true);
    };
    const stop = () => { session += 1; attached = false; stopEngine?.(); stopEngine = null; };
    const attach = () => {
      if (dead || attached || window.innerWidth < MOBILE_BREAKPOINT) return;
      const trigger = triggerRef.current, panel = panelRef.current;
      if (!trigger || !panel) return;
      attached = true;
      const id = ++session;
      void loadEngine().then((m) => {
        if (dead || id !== session) return;
        const t = triggerRef.current, p = panelRef.current;
        if (!t || !p || window.innerWidth < MOBILE_BREAKPOINT) { attached = false; return; }
        setScroll(false);
        stopEngine = m.attachFloatingPopover(t, p, opts, {
          isActive: () => !dead && id === session,
          onMobile: () => { stop(); sync(); },
          onOffscreen: () => closeRef.current(),
          onLayout: set,
        });
      }).catch(() => {
        if (dead || id !== session) return;
        attached = false;
        if (window.innerWidth >= MOBILE_BREAKPOINT) setScroll(true);
      });
    };
    const onResize = () => {
      if (window.innerWidth < MOBILE_BREAKPOINT) { stop(); setScroll(false); sync(); }
      else if (!attached && sync()) { setScroll(true); attach(); }
    };
    if (sync()) { setScroll(true); attach(); }
    window.addEventListener('resize', onResize);
    return () => { dead = true; stop(); setScroll(false); window.removeEventListener('resize', onResize); };
  }, [open, triggerRef, panelRef, minWidth, maxWidth, matchTriggerWidth, maxHeight, flipThreshold, minComfortableHeight]);

  return layout;
}
