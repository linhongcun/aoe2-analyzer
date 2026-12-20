/** 单挑 1v1 页面缩放或视口变化后的获焦控件安全区校正纯逻辑。 */
export interface VerticalRange {
  readonly top: number;
  readonly bottom: number;
}

export interface SafeZone {
  readonly safeTop: number;
  readonly safeBottom: number;
}

export interface ViewportMetrics {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export type ZoomFocusTargetIdentity =
  | {
      readonly kind: 'timeline';
      readonly side: 'a' | 'b';
      readonly index: number;
      readonly element: HTMLButtonElement;
      readonly inList: boolean;
    }
  | {
      readonly kind: 'replay-range';
      readonly element: HTMLInputElement;
    };

const TIMELINE_CONTROL_SELECTOR =
  '.duel-hit-one .duel-hit-point:not(:disabled), .duel-hit-one .duel-hit-range:not(:disabled), .duel-hit-one .duel-hit-list-item:not(:disabled)';
const REPLAY_RANGE_SELECTOR = '.battle-replay.is-one input.br-range:not(:disabled)';
const MODIFIER_KEYS = new Set(['Alt', 'CapsLock', 'Control', 'Meta', 'NumLock', 'ScrollLock', 'Shift']);
const ZOOM_KEYS = new Set(['+', '=', '-', '_', '0', 'Add', 'Subtract', 'Equal', 'Minus']);
const ZOOM_CODES = new Set(['Equal', 'Minus', 'Digit0', 'NumpadAdd', 'NumpadSubtract', 'Numpad0']);

export function readViewportMetrics(): ViewportMetrics {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1,
  };
}

export function viewportMetricsChanged(prev: ViewportMetrics, next: ViewportMetrics): boolean {
  return Math.abs(prev.width - next.width) > 0.01 || Math.abs(prev.height - next.height) > 0.01 || Math.abs(prev.dpr - next.dpr) > 0.001;
}

export function focusOuterBox(rect: VerticalRange, outlineStyle: string, outlineWidthPx: number, outlineOffsetPx: number): VerticalRange {
  const hasOutline = outlineStyle !== 'none' && outlineStyle !== 'hidden' && Number.isFinite(outlineWidthPx) && outlineWidthPx > 0;
  if (!hasOutline) return { top: rect.top, bottom: rect.bottom };
  const offset = Number.isFinite(outlineOffsetPx) ? outlineOffsetPx : 0;
  const outset = Math.max(0, outlineWidthPx + offset);
  return { top: rect.top - outset, bottom: rect.bottom + outset };
}

export function readZoomFocusOuterBox(element: HTMLElement): VerticalRange {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return focusOuterBox(
    { top: rect.top, bottom: rect.bottom },
    style.outlineStyle,
    Number.parseFloat(style.outlineWidth),
    Number.parseFloat(style.outlineOffset),
  );
}

export function isBoxInsideSafeZone(box: VerticalRange, safe: SafeZone): boolean {
  return box.top >= safe.safeTop && box.bottom <= safe.safeBottom;
}

/** 仅按越界方向向外取整到设备像素，误差严格小于 1 个设备像素；恰好贴界不滚动。 */
export function computeZoomFocusScrollDelta(box: VerticalRange, safe: SafeZone, devicePixelRatio = 1): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (box.top < safe.safeTop) return Math.floor((box.top - safe.safeTop) * dpr) / dpr;
  if (box.bottom > safe.safeBottom) return Math.ceil((box.bottom - safe.safeBottom) * dpr) / dpr;
  return 0;
}

export function isZoomShortcutKey(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey'>): boolean {
  if (!event.ctrlKey && !event.metaKey) return false;
  return ZOOM_KEYS.has(event.key) || ZOOM_CODES.has(event.code);
}

export function isZoomFocusCancelKey(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey'>): boolean {
  if (MODIFIER_KEYS.has(event.key)) return false;
  if (isZoomShortcutKey(event)) return false;
  return true;
}

export function isZoomFocusCancelWheel(event: Pick<WheelEvent, 'ctrlKey' | 'metaKey'>): boolean {
  return !event.ctrlKey && !event.metaKey;
}

/** 缩放待处理期间区分浏览器自身滚动（DPR 取整、底端钳制、滚动锚定）与用户主动滚动。 */
export function isBrowserResizeScroll(input: {
  readonly prevScrollY: number;
  readonly nextScrollY: number;
  readonly prevTargetTop: number | null;
  readonly nextTargetTop: number | null;
  readonly dpr: number;
  readonly maxScrollY: number;
}): boolean {
  const dpr = Number.isFinite(input.dpr) && input.dpr > 0 ? input.dpr : 1;
  const tol = Math.max(1.5, 2 / dpr);
  const deltaY = input.nextScrollY - input.prevScrollY;
  if (Math.abs(deltaY) <= tol) return true;
  if (deltaY < 0 && Math.abs(input.nextScrollY - input.maxScrollY) <= Math.max(2, 2 / dpr)) return true;
  if (input.prevTargetTop !== null && input.nextTargetTop !== null) {
    const deltaTop = input.nextTargetTop - input.prevTargetTop;
    // 用户滚动（如拖动滚动条或脚本 scrollBy）时目标相对视口位移与 scrollY 增量等值反向；否则视为重排/缩放锚定。
    if (Math.abs(deltaTop + deltaY) > Math.max(2, 2 / dpr)) return true;
  }
  return false;
}

function parseTimelineDataset(button: HTMLButtonElement): { side: 'a' | 'b'; start: number; end: number; inList: boolean } | null {
  const { hitSide, hitIndex, hitEnd } = button.dataset;
  if (hitSide !== 'a' && hitSide !== 'b') return null;
  const start = Number(hitIndex);
  const end = hitEnd !== undefined ? Number(hitEnd) : start;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) return null;
  return { side: hitSide, start, end, inList: button.classList.contains('duel-hit-list-item') };
}

export function resolveZoomFocusTarget(resultRoot: HTMLElement, target: EventTarget | null): ZoomFocusTargetIdentity | null {
  if (!(target instanceof HTMLElement) || !resultRoot.contains(target)) return null;
  if (target instanceof HTMLButtonElement && target.matches(TIMELINE_CONTROL_SELECTOR)) {
    const parsed = parseTimelineDataset(target);
    if (!parsed) return null;
    return { kind: 'timeline', side: parsed.side, index: parsed.start, element: target, inList: parsed.inList };
  }
  if (target instanceof HTMLInputElement && target.matches(REPLAY_RANGE_SELECTOR)) {
    return { kind: 'replay-range', element: target };
  }
  return null;
}

export function matchesZoomFocusIdentity(identity: ZoomFocusTargetIdentity, candidate: EventTarget | null, resultRoot: HTMLElement): ZoomFocusTargetIdentity | null {
  if (!(candidate instanceof HTMLElement) || !resultRoot.contains(candidate)) return null;
  if (identity.kind === 'replay-range') {
    if (candidate === identity.element && candidate instanceof HTMLInputElement && candidate.matches(REPLAY_RANGE_SELECTOR)) {
      return identity;
    }
    return null;
  }
  if (!(candidate instanceof HTMLButtonElement) || !candidate.matches(TIMELINE_CONTROL_SELECTOR)) return null;
  const parsed = parseTimelineDataset(candidate);
  if (!parsed || parsed.side !== identity.side) return null;
  if (identity.index < parsed.start || identity.index > parsed.end) return null;
  if (candidate === identity.element) return identity;
  // 仅当原节点因分组变化或稀疏列表收起已脱离文档时，允许同一原采样下标的替代节点延续身份。
  if (identity.element.isConnected) return null;
  return { kind: 'timeline', side: identity.side, index: identity.index, element: candidate, inList: parsed.inList };
}
