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
export type TargetMeasure = {
  key: string;
  accessibleName: string;
  rect: { x: number; y: number; width: number; height: number; left: number; right: number; top: number; bottom: number };
  horizontal: AxisMeasure;
  vertical: AxisMeasure;
  passLower44: boolean;
};
export type StepperMeasure = {
  inputId: string;
  viewport: { width: number; height: number };
  devicePixelRatio: number;
  visualViewportScale: number;
  scrollX: number;
  scrollY: number;
  styles: Record<string, string>;
  targets: TargetMeasure[];
};

export async function measureStepper(page: Page): Promise<StepperMeasure> {
  return page
    .locator('.train-total-page .train-total-row .qty-stepper')
    .first()
    .evaluate((group) => {
      const STEP = 1 / 65536;
      const bits = new ArrayBuffer(8);
      const f64 = new Float64Array(bits);
      const u64 = new BigUint64Array(bits);
      const nextAfter = (x: number, direction: number) => {
        if (Number.isNaN(x) || Number.isNaN(direction)) return NaN;
        if (x === direction) return direction;
        if (x === 0) return direction > 0 ? Number.MIN_VALUE : -Number.MIN_VALUE;
        f64[0] = x;
        if (direction > x === x > 0) u64[0] += 1n;
        else u64[0] -= 1n;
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
      const hitTarget = (el: Element, x: number, y: number) => {
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return { hit: false, target: null as Element | null };
        const hit = document.elementFromPoint(x, y);
        return { hit: Boolean(hit && (hit === el || el.contains(hit))), target: hit };
      };
      const scanDirection = (el: Element, rect: DOMRect, horizontal: boolean, direction: -1 | 1): ScanDirection => {
        const cx = (rect.left + rect.right) / 2;
        const cy = (rect.top + rect.bottom) / 2;
        const fixed = horizontal ? cy : cx;
        const center = horizontal ? cx : cy;
        const at = (pos: number) => (horizontal ? hitTarget(el, pos, fixed) : hitTarget(el, fixed, pos));
        if (!at(center).hit)
          return {
            error: 'center-not-hit',
            lastHit: NaN,
            firstMiss: NaN,
            adjacentRepresentable: false,
            rehitAfterMiss: false,
            firstMissTarget: null,
            verifyLastHitHit: false,
            verifyFirstMissHit: true,
          };
        let coarseHit = center;
        let coarseMiss: number | null = null;
        for (let step = 1; step <= 260; step += 1) {
          const pos = center + direction * step;
          if (at(pos).hit) coarseHit = pos;
          else {
            coarseMiss = pos;
            break;
          }
        }
        if (coarseMiss === null)
          return {
            error: 'no-miss-within-260px',
            lastHit: NaN,
            firstMiss: NaN,
            adjacentRepresentable: false,
            rehitAfterMiss: false,
            firstMissTarget: null,
            verifyLastHitHit: false,
            verifyFirstMissHit: true,
          };
        let sampledLastHit = coarseHit;
        let sampledFirstMiss: number | null = null;
        let firstMissTarget: Element | null = null;
        let rehitAfterMiss = false;
        const maxSteps = Math.ceil(Math.abs(coarseMiss - coarseHit) / STEP) + 2;
        for (let i = 0; i <= maxSteps; i += 1) {
          const pos = coarseHit + direction * i * STEP;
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
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
          horizontal: { negative: hn, positive: hp, widthLower, widthUpper, thresholdCrossed: widthLower < 44 && widthUpper >= 44 },
          vertical: { negative: vn, positive: vp, heightLower, heightUpper, thresholdCrossed: heightLower < 44 && heightUpper >= 44 },
          passLower44: widthLower >= 44 && heightLower >= 44,
        };
      };
      const input = group.querySelector('input.qty-stepper-input');
      if (!input) throw new Error('missing train-total stepper input');
      const styles = getComputedStyle(group);
      const firstButton = group.children[0];
      const lastButton = group.children[2];
      return {
        inputId: input.id,
        viewport: { width: innerWidth, height: innerHeight },
        devicePixelRatio,
        visualViewportScale: visualViewport.scale,
        scrollX,
        scrollY,
        styles: {
          overflow: styles.overflow,
          columnGap: styles.columnGap,
          borderRadius: styles.borderRadius,
          background: styles.backgroundColor,
          decrementBorderRight: firstButton ? getComputedStyle(firstButton).borderRightWidth : '',
          incrementBorderLeft: lastButton ? getComputedStyle(lastButton).borderLeftWidth : '',
          inputBoxShadow: getComputedStyle(input).boxShadow,
        },
        targets: [...group.children].map((el, index) => measureElement(el, ['decrement', 'input', 'increment'][index] ?? `child-${index}`)),
      };
    });
}
