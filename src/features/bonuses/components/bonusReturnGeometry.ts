export interface BonusVisibilityItem {
  top: number;
  bottom: number;
  safeTop: number;
  safeBottom: number;
}

export interface BonusViewportBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface BonusStickyLayerState {
  kind: 'fixed' | 'sticky';
  top: number;
  bottom: number;
  left: number;
  right: number;
  height: number;
  stuckTop: number;
  naturalTop: number;
  containerBottom: number;
}

export interface BonusPredictedLayerRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  stuck: boolean;
}

export interface BonusPredictableTarget {
  top: number;
  bottom: number;
  left: number;
  right: number;
  focusFrame: boolean;
  carrierIndex: number | null;
  occluderIndices: readonly number[];
}

export interface BonusScrollTarget {
  element: HTMLElement;
  focusFrame: boolean;
}

export const BONUS_RETURN_SAFE_GAP = 8;
const MIN_FOCUS_GAP = 4;

const parsePx = (value: string): number => {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
};

const horizontallyOverlaps = (a: { left: number; right: number }, b: { left: number; right: number }): boolean =>
  a.left < b.right && a.right > b.left;

export function chooseBonusVisibilityDelta(items: readonly BonusVisibilityItem[]): number | null {
  let lower = -Infinity;
  let upper = Infinity;
  for (const item of items) {
    lower = Math.max(lower, item.bottom - item.safeBottom);
    upper = Math.min(upper, item.top - item.safeTop);
  }
  if (!(lower <= upper)) return null;
  if (0 < lower) return lower;
  if (0 > upper) return upper;
  return 0;
}

export function predictStickyLayerRect(layer: BonusStickyLayerState, deltaY: number): BonusPredictedLayerRect {
  if (layer.kind === 'fixed') {
    return { top: layer.top, bottom: layer.bottom, left: layer.left, right: layer.right, stuck: true };
  }
  const natTop = layer.naturalTop - deltaY;
  const maxTop = layer.containerBottom - deltaY - layer.height;
  const predTop = Math.min(maxTop, Math.max(layer.stuckTop, natTop));
  const stuck = predTop <= layer.stuckTop + 0.5 && natTop <= layer.stuckTop + 0.5;
  return { top: predTop, bottom: predTop + layer.height, left: layer.left, right: layer.right, stuck };
}

function linearCoeffForSticky(
  layer: BonusStickyLayerState,
  midDelta: number,
): { offset: number; slope: number; stuck: boolean } {
  if (layer.kind === 'fixed') return { offset: layer.top, slope: 0, stuck: true };
  const natTop = layer.naturalTop - midDelta;
  const maxTop = layer.containerBottom - midDelta - layer.height;
  if (maxTop < layer.stuckTop) return { offset: layer.containerBottom - layer.height, slope: -1, stuck: false };
  if (natTop <= layer.stuckTop) return { offset: layer.stuckTop, slope: 0, stuck: true };
  return { offset: layer.naturalTop, slope: -1, stuck: false };
}

function applyLinearBound(
  bounds: { lo: number; hi: number },
  a: number,
  b: number,
): boolean {
  // Inequality: a * d + b >= 0
  if (a === 0) return b >= -0.01;
  const root = -b / a;
  if (a > 0) bounds.lo = Math.max(bounds.lo, root);
  else bounds.hi = Math.min(bounds.hi, root);
  return bounds.lo <= bounds.hi + 0.01;
}

export function solveMinimumVisibleScrollDelta(
  targets: readonly BonusPredictableTarget[],
  layers: readonly BonusStickyLayerState[],
  viewport: BonusViewportBox,
  minDelta: number,
  maxDelta: number,
  safeGap: number,
): number | null {
  if (targets.length === 0 || minDelta > maxDelta) return null;
  const breaks = new Set<number>([minDelta, maxDelta]);
  if (minDelta <= 0 && maxDelta >= 0) breaks.add(0);
  for (const layer of layers) {
    if (layer.kind !== 'sticky') continue;
    const enterStick = layer.naturalTop - layer.stuckTop;
    const exitStick = layer.containerBottom - layer.height - layer.stuckTop;
    if (enterStick > minDelta && enterStick < maxDelta) breaks.add(enterStick);
    if (exitStick > minDelta && exitStick < maxDelta) breaks.add(exitStick);
  }
  const sorted = [...breaks].sort((a, b) => a - b);
  let best: number | null = null;

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const segLo = sorted[i]!;
    const segHi = sorted[i + 1]!;
    const mid = (segLo + segHi) / 2;
    const bounds = { lo: segLo, hi: segHi };
    const layerCoeffs = layers.map((layer) => linearCoeffForSticky(layer, mid));
    let ok = true;

    for (const target of targets) {
      const pad = target.focusFrame ? safeGap : 0;
      let topOffset = target.top;
      let bottomOffset = target.bottom;
      let slope = -1;
      if (target.carrierIndex !== null) {
        const carrierLayer = layers[target.carrierIndex]!;
        const carrierCoeff = layerCoeffs[target.carrierIndex]!;
        const shiftOffset = carrierCoeff.offset - carrierLayer.top;
        topOffset = target.top + shiftOffset;
        bottomOffset = target.bottom + shiftOffset;
        slope = carrierCoeff.slope;
      }

      // target.top + slope * d - pad >= viewport.top
      if (!applyLinearBound(bounds, slope, topOffset - pad - viewport.top)) {
        ok = false;
        break;
      }
      // viewport.bottom >= target.bottom + slope * d + pad
      if (!applyLinearBound(bounds, -slope, viewport.bottom - bottomOffset - pad)) {
        ok = false;
        break;
      }
      for (const layerIdx of target.occluderIndices) {
        const layer = layers[layerIdx]!;
        const coeff = layerCoeffs[layerIdx]!;
        if (!coeff.stuck) continue;
        const layerBottomOffset = coeff.offset + layer.height;
        const layerBottomSlope = coeff.slope;
        // Skip layers completely above the viewport throughout this segment.
        if (layerBottomOffset + layerBottomSlope * mid <= viewport.top) continue;
        // target.top + slope * d - pad >= layerBottomOffset + layerBottomSlope * d
        if (!applyLinearBound(bounds, slope - layerBottomSlope, topOffset - pad - layerBottomOffset)) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
    }

    if (!ok) continue;
    const clampedLo = Math.max(segLo, bounds.lo);
    const clampedHi = Math.min(segHi, bounds.hi);
    if (clampedLo > clampedHi + 0.01) continue;
    const candidate = Math.min(clampedHi, Math.max(clampedLo, 0));
    if (best === null || Math.abs(candidate) < Math.abs(best)) best = candidate;
  }

  return best;
}

export function bonusViewportBox(): BonusViewportBox {
  const visual = window.visualViewport;
  const top = visual?.offsetTop ?? 0;
  const left = visual?.offsetLeft ?? 0;
  const width = visual?.width ?? window.innerWidth;
  const height = visual?.height ?? window.innerHeight;
  return { top, bottom: top + height, left, right: left + width };
}

function nearestLayoutParent(el: HTMLElement): HTMLElement | null {
  let parent = el.parentElement;
  while (parent && window.getComputedStyle(parent).display === 'contents') parent = parent.parentElement;
  return parent;
}

function previousLayoutSibling(el: HTMLElement): HTMLElement | null {
  let node: Element | null = el;
  while (node) {
    let prev = node.previousElementSibling;
    while (prev) {
      if (prev instanceof HTMLElement) {
        const style = window.getComputedStyle(prev);
        if (style.display !== 'none' && style.position !== 'fixed' && style.position !== 'absolute') {
          if (style.display === 'contents') {
            const last = prev.lastElementChild;
            if (last instanceof HTMLElement) return last;
          } else {
            return prev;
          }
        }
      }
      prev = prev.previousElementSibling;
    }
    const parent: HTMLElement | null = node.parentElement;
    if (parent && window.getComputedStyle(parent).display === 'contents') node = parent;
    else break;
  }
  return null;
}

function measureStickyNaturalTop(el: HTMLElement, elStyle: CSSStyleDeclaration, fallback: number): number {
  const prev = previousLayoutSibling(el);
  if (prev) {
    const prevStyle = window.getComputedStyle(prev);
    if (prevStyle.position !== 'sticky') {
      return prev.getBoundingClientRect().bottom + Math.max(parsePx(prevStyle.marginBottom), parsePx(elStyle.marginTop));
    }
  }
  const parent = nearestLayoutParent(el);
  if (!parent) return fallback;
  const pStyle = window.getComputedStyle(parent);
  return parent.getBoundingClientRect().top + parsePx(pStyle.borderTopWidth) + parsePx(pStyle.paddingTop) + parsePx(elStyle.marginTop);
}

function collectStickyLayers(root: HTMLElement, viewport: BonusViewportBox): { elements: HTMLElement[]; states: BonusStickyLayerState[] } {
  const candidates = [
    document.querySelector<HTMLElement>('header.topbar'),
    ...root.querySelectorAll<HTMLElement>('.bon-filter, .bon-filter-main'),
  ];
  const elements: HTMLElement[] = [];
  const states: BonusStickyLayerState[] = [];
  for (const el of candidates) {
    if (!el || elements.includes(el)) continue;
    const style = window.getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'sticky') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    elements.push(el);
    if (style.position === 'fixed') {
      states.push({
        kind: 'fixed',
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        height: rect.height,
        stuckTop: rect.top,
        naturalTop: rect.top,
        containerBottom: Infinity,
      });
      continue;
    }
    const cssTop = Number.parseFloat(style.top);
    const stuckTop = Number.isFinite(cssTop) ? cssTop : viewport.top;
    const parent = nearestLayoutParent(el);
    const pStyle = parent ? window.getComputedStyle(parent) : null;
    const containerBottom =
      parent && pStyle
        ? parent.getBoundingClientRect().bottom - parsePx(pStyle.borderBottomWidth) - parsePx(pStyle.paddingBottom) - parsePx(style.marginBottom)
        : Infinity;
    states.push({
      kind: 'sticky',
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      height: rect.height,
      stuckTop,
      naturalTop: measureStickyNaturalTop(el, style, rect.top),
      containerBottom,
    });
  }
  return { elements, states };
}

export function measureBonusStickyBottom(root: HTMLElement | null): number {
  const headerBottom = document.querySelector<HTMLElement>('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  if (!root) return headerBottom;
  const stickyEl = root.querySelector<HTMLElement>(window.matchMedia('(max-width: 720px)').matches ? '.bon-filter-main' : '.bon-filter');
  return Math.max(headerBottom, stickyEl?.getBoundingClientRect().bottom ?? 0);
}

export function missingBonusVisibilityElements(root: HTMLElement, focused: HTMLElement): BonusScrollTarget[] {
  const firstAction = root.querySelector<HTMLElement>('#blist .bg-head a') ?? root.querySelector<HTMLElement>('#blist.bon-empty button');
  const notice = root.querySelector<HTMLElement>('[data-bon-return="true"]');
  const list: BonusScrollTarget[] = [{ element: focused, focusFrame: true }];
  if (notice) list.push({ element: notice, focusFrame: false });
  if (firstAction) list.push({ element: firstAction, focusFrame: false });
  return list;
}

export function correctBonusScrollForElements(root: HTMLElement, targets: readonly BonusScrollTarget[]): void {
  const present = targets.filter((target) => target.element.isConnected);
  if (present.length === 0) return;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const viewport = bonusViewportBox();
    const { elements: layerEls, states: layerStates } = collectStickyLayers(root, viewport);
    const predictable: BonusPredictableTarget[] = present.map((target) => {
      const rect = target.element.getBoundingClientRect();
      const horizontal = { left: rect.left - MIN_FOCUS_GAP, right: rect.right + MIN_FOCUS_GAP };
      let carrierIndex: number | null = null;
      const occluderIndices: number[] = [];
      for (let i = 0; i < layerEls.length; i += 1) {
        const layerEl = layerEls[i]!;
        if (layerEl === target.element || layerEl.contains(target.element)) {
          if (layerEl.contains(target.element)) carrierIndex = i;
          continue;
        }
        if (horizontallyOverlaps(horizontal, layerStates[i]!)) occluderIndices.push(i);
      }
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, focusFrame: target.focusFrame, carrierIndex, occluderIndices };
    });

    const documentEl = document.documentElement;
    const layoutHeight = documentEl.clientHeight || window.innerHeight;
    const maxScroll = Math.max(0, documentEl.scrollHeight - layoutHeight);
    const current = window.scrollY;
    const minDelta = -current;
    const maxDelta = maxScroll - current;

    let delta: number | null = null;
    for (let count = predictable.length; count > 0; count -= 1) {
      const slice = predictable.slice(0, count);
      for (const safeGap of [BONUS_RETURN_SAFE_GAP, MIN_FOCUS_GAP]) {
        delta = solveMinimumVisibleScrollDelta(slice, layerStates, viewport, minDelta, maxDelta, safeGap);
        if (delta !== null) break;
      }
      if (delta !== null) break;
    }

    if (delta === null || Math.abs(delta) < 0.75) return;
    const next = Math.min(maxScroll, Math.max(0, current + delta));
    if (Math.abs(next - current) < 0.75) return;
    window.scrollTo({ top: next, behavior: 'auto' });
  }
}
