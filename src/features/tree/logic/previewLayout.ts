/** 科技树就地预览的视口几何；纯函数，不读 DOM。 */

export interface PreviewRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right?: number;
  bottom?: number;
}

export interface PreviewViewport {
  width: number;
  height: number;
}

export interface TreePreviewLayoutInput {
  trigger: PreviewRect;
  scroller?: PreviewRect | null;
  viewport: PreviewViewport;
  card: { width: number; height: number };
  safeTop?: number;
  margin?: number;
  gap?: number;
  targetWidth?: number;
  minWidth?: number;
}

export interface TreePreviewLayout {
  placement: 'left' | 'right' | 'bottom' | 'top';
  x: number;
  y: number;
  width: number;
  maxHeight: number;
  visible: boolean;
}

type NormalRect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

const DEFAULT_MARGIN = 12;
const DEFAULT_GAP = 10;
const DEFAULT_TARGET_WIDTH = 320;
const DEFAULT_MIN_WIDTH = 240;
const MIN_READABLE_HEIGHT = 120;

function norm(rect: PreviewRect): NormalRect {
  const right = rect.right ?? rect.left + rect.width;
  const bottom = rect.bottom ?? rect.top + rect.height;
  return { left: rect.left, top: rect.top, right, bottom, width: right - rect.left, height: bottom - rect.top };
}

function intersection(a: NormalRect, b: NormalRect): NormalRect | null {
  const left = Math.max(a.left, b.left);
  const right = Math.min(a.right, b.right);
  const top = Math.max(a.top, b.top);
  const bottom = Math.min(a.bottom, b.bottom);
  if (right <= left || bottom <= top) return null;
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

export function rectsIntersect(a: PreviewRect, b: PreviewRect): boolean {
  return intersection(norm(a), norm(b)) !== null;
}

/** 触发器必须与 viewport（树内触发器还要求与横向滚动容器可视矩形）有实际正面积交集。 */
export function isAnchorVisible(trigger: PreviewRect, viewport: PreviewViewport, scroller?: PreviewRect | null): boolean {
  const anchor = norm(trigger);
  if (anchor.width <= 0 || anchor.height <= 0) return false;
  const view: NormalRect = { left: 0, top: 0, right: viewport.width, bottom: viewport.height, width: viewport.width, height: viewport.height };
  const inViewport = intersection(anchor, view);
  if (!inViewport || inViewport.width * inViewport.height < 1) return false;
  if (!scroller) return true;
  const inScroller = intersection(anchor, norm(scroller));
  return !!inScroller && inScroller.width * inScroller.height >= 1;
}

export function treePreviewShell(input: 'mouse' | 'keyboard' | 'touch'): 'anchored' | 'bottom-sheet' {
  return input === 'touch' ? 'bottom-sheet' : 'anchored';
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));
const invisible = (): TreePreviewLayout => ({ placement: 'right', x: 0, y: 0, width: 0, maxHeight: 0, visible: false });

/** 桌面锚定卡：优先右侧，其次左侧，两侧都不足最小可读宽度才退回上/下方；永不覆盖触发器。 */
export function computeTreePreviewLayout(input: TreePreviewLayoutInput): TreePreviewLayout {
  const margin = input.margin ?? DEFAULT_MARGIN;
  const gap = input.gap ?? DEFAULT_GAP;
  const minWidth = input.minWidth ?? DEFAULT_MIN_WIDTH;
  const viewport = input.viewport;
  if (!isAnchorVisible(input.trigger, viewport, input.scroller)) return invisible();
  if (viewport.width < margin * 2 + 160 || viewport.height < MIN_READABLE_HEIGHT + margin * 2) return invisible();

  const trigger = norm(input.trigger);
  const safeTop = clamp(input.safeTop ?? 8, 0, Math.max(0, viewport.height - MIN_READABLE_HEIGHT));
  const topBound = Math.min(safeTop + 8, Math.max(0, viewport.height - margin - MIN_READABLE_HEIGHT));
  const targetWidth = Math.max(0, Math.min(input.targetWidth ?? DEFAULT_TARGET_WIDTH, viewport.width - margin * 2));
  const cardHeight = Math.max(1, input.card.height);
  const centerX = trigger.left + trigger.width / 2;
  const centerY = trigger.top + trigger.height / 2;

  const sideHeightCapacity = viewport.height - topBound - margin;
  const sideHeight = Math.max(1, Math.min(cardHeight, sideHeightCapacity));
  const sideY = clamp(centerY - sideHeight * 0.38, topBound, viewport.height - margin - sideHeight);
  const triggerBox = { left: trigger.left, top: trigger.top, width: trigger.width, height: trigger.height };
  const sideCandidate = (placement: 'left' | 'right', width: number): TreePreviewLayout | null => {
    if (width < Math.min(minWidth, targetWidth) || sideHeightCapacity < MIN_READABLE_HEIGHT) return null;
    const x = placement === 'right' ? trigger.right + gap : trigger.left - gap - width;
    const clampedX = clamp(x, margin, viewport.width - margin - width);
    const box = { left: clampedX, top: sideY, width, height: sideHeight };
    if (rectsIntersect(box, triggerBox)) return null;
    return { placement, x: clampedX, y: sideY, width, maxHeight: sideHeightCapacity, visible: true };
  };

  const availRight = viewport.width - margin - (trigger.right + gap);
  const availLeft = trigger.left - gap - margin;
  const candidates: TreePreviewLayout[] = [];
  if (availRight >= targetWidth) {
    const right = sideCandidate('right', targetWidth);
    if (right) candidates.push(right);
  }
  if (availLeft >= targetWidth) {
    const left = sideCandidate('left', targetWidth);
    if (left) candidates.push(left);
  }
  if (!candidates.length) {
    const bestSide = availRight >= availLeft ? 'right' : 'left';
    const bestWidth = Math.floor(Math.max(availRight, availLeft));
    if (bestWidth >= minWidth) {
      const shrunk = sideCandidate(bestSide, Math.min(targetWidth, bestWidth));
      if (shrunk) candidates.push(shrunk);
    }
  }
  if (candidates.length) return candidates[0]!;

  const width = targetWidth;
  const x = clamp(centerX - width / 2, margin, viewport.width - margin - width);
  const availBelow = viewport.height - margin - (trigger.bottom + gap);
  const availAbove = trigger.top - gap - topBound;
  const vertical = (placement: 'bottom' | 'top', available: number): TreePreviewLayout | null => {
    if (available < MIN_READABLE_HEIGHT || width <= 0) return null;
    const height = Math.max(1, Math.min(cardHeight, available));
    const y = placement === 'bottom' ? trigger.bottom + gap : trigger.top - gap - height;
    const box = { left: x, top: y, width, height };
    if (rectsIntersect(box, triggerBox)) return null;
    return { placement, x, y, width, maxHeight: available, visible: true };
  };
  const order: ['bottom' | 'top', number][] =
    availBelow >= availAbove
      ? [
          ['bottom', availBelow],
          ['top', availAbove],
        ]
      : [
          ['top', availAbove],
          ['bottom', availBelow],
        ];
  for (const [placement, available] of order) {
    const laidOut = vertical(placement, available);
    if (laidOut) return laidOut;
  }
  return invisible();
}
