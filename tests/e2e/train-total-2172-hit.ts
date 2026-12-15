import type { Page } from './fixtures';

export type ElementDesc = { tag: string; id: string; className: string; aria: string | null; control?: ElementDesc | null };
export type ScanDirection = {
  error?: string;
  lastHit: number;
  firstMiss: number;
  adjacentRepresentable: boolean;
  rehitAfterMiss: boolean;
  firstMissTarget: ElementDesc | null;
  verifyLastHitHit: boolean;
  verifyFirstMissHit: boolean;
};
export type AxisMeasure = {
  negative: ScanDirection;
  positive: ScanDirection;
  widthLower?: number;
  widthUpper?: number;
  heightLower?: number;
  heightUpper?: number;
  thresholdCrossed: boolean;
};
export type RectMeasure = { x: number; y: number; width: number; height: number; left: number; right: number; top: number; bottom: number };
export type TargetMeasure = {
  key: string;
  accessibleName: string;
  rect: RectMeasure;
  horizontal: AxisMeasure;
  vertical: AxisMeasure;
  passLower44: boolean;
};
export type SeparatorMeasure = {
  key: 'left' | 'right';
  start: number;
  end: number;
  width: number;
  hitCount: number;
  badCount: number;
  badHits: { x: number; target: ElementDesc | null }[];
  endHitNext: boolean;
  endTarget: ElementDesc | null;
};
export type StepperMeasure = {
  inputId: string;
  viewport: { width: number; height: number };
  devicePixelRatio: number;
  visualViewportScale: number;
  scrollX: number;
  scrollY: number;
  groupRect: RectMeasure;
  styles: Record<string, string>;
  separators: SeparatorMeasure[];
  targets: TargetMeasure[];
};

export async function measureStepper(page: Page): Promise<StepperMeasure> {
  return page
    .locator('.train-total-page .train-total-row .qty-stepper')
    .first()
    .evaluate((group) => {
      const COARSE_STEP = 0.25;
      const FINE_STEP = 1 / 256;
      const SEPARATOR_STEP = 1 / 64;
      const bits = new ArrayBuffer(8);
      const f64 = new Float64Array(bits);
      const u64 = new BigUint64Array(bits);
      const nextAfter = (x: number, direction: number) => {
        if (Number.isNaN(x) || Number.isNaN(direction)) return NaN;
        if (x === direction) return direction;
        if (x === 0) return direction > 0 ? Number.MIN_VALUE : -Number.MIN_VALUE;
        f64[0] = x;
        if (direction > x === x > 0) u64[0] = u64[0]! + 1n;
        else u64[0] = u64[0]! - 1n;
        return f64[0];
      };
      const describe = (el: Element | null): ElementDesc | null => {
        if (!el) return null;
        const control = el.closest('.qty-stepper-btn,.qty-stepper-input,.qty-stepper');
        const one = (item: Element): ElementDesc => ({
          tag: item.tagName,
          id: item.id || '',
          className: typeof item.className === 'string' ? item.className : String(item.className ?? ''),
          aria: item.getAttribute('aria-label'),
        });
        return { ...one(el), control: control ? one(control) : null };
      };
      const elementAt = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
        return document.elementFromPoint(x, y);
      };
      const hitTarget = (el: Element, x: number, y: number) => {
        const hit = elementAt(x, y);
        return { hit: Boolean(hit && (hit === el || el.contains(hit))), target: hit };
      };
      const scanDirection = (el: Element, rect: DOMRect, horizontal: boolean, direction: -1 | 1): ScanDirection => {
        const cx = (rect.left + rect.right) / 2;
        const cy = (rect.top + rect.bottom) / 2;
        const fixed = horizontal ? cy : cx;
        const center = horizontal ? cx : cy;
        const at = (pos: number) => (horizontal ? hitTarget(el, pos, fixed) : hitTarget(el, fixed, pos));
        const errorResult = (error: string): ScanDirection => ({
          error,
          lastHit: NaN,
          firstMiss: NaN,
          adjacentRepresentable: false,
          rehitAfterMiss: false,
          firstMissTarget: null,
          verifyLastHitHit: false,
          verifyFirstMissHit: true,
        });
        if (!at(center).hit) return errorResult('center-not-hit');
        let coarseHit = center;
        let coarseMiss: number | null = null;
        const maxCoarseSteps = Math.ceil(260 / COARSE_STEP);
        for (let step = 1; step <= maxCoarseSteps; step += 1) {
          const pos = center + direction * step * COARSE_STEP;
          if (at(pos).hit) coarseHit = pos;
          else {
            coarseMiss = pos;
            break;
          }
        }
        if (coarseMiss === null) return errorResult('no-miss-within-260px');
        let sampledLastHit = coarseHit;
        let sampledFirstMiss: number | null = null;
        let firstMissTarget: Element | null = null;
        let rehitAfterMiss = false;
        const maxFineSteps = Math.ceil(Math.abs(coarseMiss - coarseHit) / FINE_STEP) + 2;
        for (let i = 0; i <= maxFineSteps; i += 1) {
          const pos = coarseHit + direction * i * FINE_STEP;
          if ((direction > 0 && pos > coarseMiss) || (direction < 0 && pos < coarseMiss)) break;
          const probe = at(pos);
          if (probe.hit) {
            if (sampledFirstMiss !== null) rehitAfterMiss = true;
            else sampledLastHit = pos;
          } else if (sampledFirstMiss === null) {
            sampledFirstMiss = pos;
            firstMissTarget = probe.target;
          }
        }
        if (sampledFirstMiss === null) {
          sampledFirstMiss = coarseMiss;
          firstMissTarget = at(coarseMiss).target;
        }
        let lastHit = sampledLastHit;
        let firstMiss = sampledFirstMiss;
        let iterations = 0;
        while (nextAfter(lastHit, direction > 0 ? Infinity : -Infinity) !== firstMiss && iterations < 256) {
          const mid = (lastHit + firstMiss) / 2;
          if (mid === lastHit || mid === firstMiss) break;
          if (at(mid).hit) lastHit = mid;
          else {
            firstMiss = mid;
            firstMissTarget = at(mid).target;
          }
          iterations += 1;
        }
        return {
          lastHit,
          firstMiss,
          adjacentRepresentable: nextAfter(lastHit, direction > 0 ? Infinity : -Infinity) === firstMiss,
          rehitAfterMiss,
          firstMissTarget: describe(firstMissTarget),
          verifyLastHitHit: at(lastHit).hit,
          verifyFirstMissHit: at(firstMiss).hit,
        };
      };
      const readRect = (el: Element): RectMeasure => {
        const rect = el.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      };
      const measureElement = (el: Element, key: string): TargetMeasure => {
        const rect = el.getBoundingClientRect();
        const hn = scanDirection(el, rect, true, -1);
        const hp = scanDirection(el, rect, true, 1);
        const vn = scanDirection(el, rect, false, -1);
        const vp = scanDirection(el, rect, false, 1);
        const widthLower = hp.lastHit - hn.lastHit;
        const widthUpper = hp.firstMiss - hn.firstMiss;
        const heightLower = vp.lastHit - vn.lastHit;
        const heightUpper = vp.firstMiss - vn.firstMiss;
        return {
          key,
          accessibleName: el.getAttribute('aria-label') ?? el.id ?? el.tagName,
          rect: readRect(el),
          horizontal: { negative: hn, positive: hp, widthLower, widthUpper, thresholdCrossed: widthLower < 44 && widthUpper >= 44 },
          vertical: { negative: vn, positive: vp, heightLower, heightUpper, thresholdCrossed: heightLower < 44 && heightUpper >= 44 },
          passLower44: widthLower >= 44 && heightLower >= 44,
        };
      };
      const measureSeparator = (key: 'left' | 'right', start: number, end: number, next: Element, y: number): SeparatorMeasure => {
        const badHits: { x: number; target: ElementDesc | null }[] = [];
        let badCount = 0;
        let hitCount = 0;
        const steps = Math.max(1, Math.ceil((end - start) / SEPARATOR_STEP));
        for (let i = 0; i < steps; i += 1) {
          const x = start + i * SEPARATOR_STEP;
          if (x >= end) continue;
          hitCount += 1;
          const hit = elementAt(x, y);
          const inGroup = Boolean(hit && (hit === group || group.contains(hit)));
          const childControl = hit?.closest('.qty-stepper-btn,.qty-stepper-input');
          if (!inGroup || childControl) {
            badCount += 1;
            if (badHits.length < 8) badHits.push({ x, target: describe(hit) });
          }
        }
        const endHit = elementAt(end, y);
        return {
          key,
          start,
          end,
          width: end - start,
          hitCount,
          badCount,
          badHits,
          endHitNext: Boolean(endHit && (endHit === next || next.contains(endHit))),
          endTarget: describe(endHit),
        };
      };
      const input = group.querySelector('input.qty-stepper-input');
      const firstButton = group.children[0];
      const inputChild = group.children[1];
      const lastButton = group.children[2];
      if (!input || !firstButton || !inputChild || !lastButton) throw new Error('missing train-total stepper segment');
      const styles = getComputedStyle(group);
      const firstButtonBefore = getComputedStyle(firstButton, '::before');
      const firstIcon = firstButton.querySelector('.ic');
      const groupRect = readRect(group);
      const decRect = readRect(firstButton);
      const inputRect = readRect(inputChild);
      const incRect = readRect(lastButton);
      const separatorY = (groupRect.top + groupRect.bottom) / 2;
      const groupBefore = getComputedStyle(group, '::before');
      const groupAfter = getComputedStyle(group, '::after');
      return {
        inputId: input.id,
        viewport: { width: innerWidth, height: innerHeight },
        devicePixelRatio,
        visualViewportScale: visualViewport?.scale ?? 1,
        scrollX,
        scrollY,
        groupRect,
        styles: {
          position: styles.position,
          overflow: styles.overflow,
          columnGap: styles.columnGap,
          minWidth: styles.minWidth,
          minHeight: styles.minHeight,
          borderRadius: styles.borderRadius,
          background: styles.backgroundColor,
          beforeContent: groupBefore.content,
          beforeLeft: groupBefore.left,
          beforeWidth: groupBefore.width,
          beforePointerEvents: groupBefore.pointerEvents,
          beforeZIndex: groupBefore.zIndex,
          afterContent: groupAfter.content,
          afterRight: groupAfter.right,
          afterWidth: groupAfter.width,
          afterPointerEvents: groupAfter.pointerEvents,
          afterZIndex: groupAfter.zIndex,
          decrementBorderRight: getComputedStyle(firstButton).borderRightWidth,
          incrementBorderLeft: getComputedStyle(lastButton).borderLeftWidth,
          buttonMinWidth: getComputedStyle(firstButton).minWidth,
          buttonBeforeWidth: firstButtonBefore.width,
          buttonBeforeHeight: firstButtonBefore.height,
          buttonBeforePointerEvents: firstButtonBefore.pointerEvents,
          buttonBeforeBorderRadius: firstButtonBefore.borderRadius,
          iconWidth: firstIcon ? getComputedStyle(firstIcon).width : '',
          iconHeight: firstIcon ? getComputedStyle(firstIcon).height : '',
          iconPointerEvents: firstIcon ? getComputedStyle(firstIcon).pointerEvents : '',
          inputMinWidth: getComputedStyle(input).minWidth,
          inputPosition: getComputedStyle(input).position,
          inputZIndex: getComputedStyle(input).zIndex,
          inputPaddingLeft: getComputedStyle(input).paddingLeft,
          inputPaddingRight: getComputedStyle(input).paddingRight,
          inputBoxShadow: getComputedStyle(input).boxShadow,
        },
        separators: [
          measureSeparator('left', decRect.right, inputRect.left, inputChild, separatorY),
          measureSeparator('right', inputRect.right, incRect.left, lastButton, separatorY),
        ],
        targets: [...group.children].map((el, index) => measureElement(el, ['decrement', 'input', 'increment'][index] ?? `child-${index}`)),
      };
    });
}
