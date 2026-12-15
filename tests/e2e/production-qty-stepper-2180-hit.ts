import { expect, type Page } from './fixtures';

export type QtyElementDesc = { tag: string; id: string; className: string; aria: string | null; control?: QtyElementDesc | null };
export type QtyScanDirection = {
  error?: string;
  lastHit: number;
  firstMiss: number;
  adjacentRepresentable: boolean;
  rehitAfterMiss: boolean;
  firstMissTarget: QtyElementDesc | null;
  verifyLastHitHit: boolean;
  verifyFirstMissHit: boolean;
};
export type QtyAxisMeasure = {
  negative: QtyScanDirection;
  positive: QtyScanDirection;
  widthLower?: number;
  widthUpper?: number;
  heightLower?: number;
  heightUpper?: number;
  thresholdCrossed: boolean;
};
export type QtyTargetMeasure = {
  key: string;
  accessibleName: string;
  rect: { x: number; y: number; width: number; height: number; left: number; right: number; top: number; bottom: number };
  horizontal: QtyAxisMeasure;
  vertical: QtyAxisMeasure;
  passLower44: boolean;
};
export type QtyStepperMeasure = {
  inputId: string;
  viewport: { width: number; height: number };
  devicePixelRatio: number;
  visualViewportScale: number;
  scrollX: number;
  scrollY: number;
  styles: Record<string, string>;
  targets: QtyTargetMeasure[];
};

export type QtyRect = { left: number; right: number; top: number; bottom: number; width: number; height: number };
export type QtyStepperRects = { group: QtyRect; dec: QtyRect; input: QtyRect; inc: QtyRect };

export function qtyStepperInput(page: Page, pageTestId: 'production-page' | 'army-supply-page', inputId: string) {
  return page.getByTestId(pageTestId).locator(`#${inputId}`);
}

export async function scrollQtyStepperIntoView(page: Page, pageTestId: 'production-page' | 'army-supply-page', inputId: string): Promise<void> {
  const input = qtyStepperInput(page, pageTestId, inputId);
  await input.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

export async function readQtyStepperRects(page: Page, pageTestId: 'production-page' | 'army-supply-page', inputId: string): Promise<QtyStepperRects> {
  return qtyStepperInput(page, pageTestId, inputId).evaluate((input) => {
    const group = input.closest('.qty-stepper');
    if (!group || group.children.length !== 3) throw new Error('missing scoped quantity stepper group');
    const read = (el: Element): QtyRect => {
      const rect = el.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    return { group: read(group), dec: read(group.children[0]!), input: read(group.children[1]!), inc: read(group.children[2]!) };
  });
}

export async function measureQtyStepper(page: Page, pageTestId: 'production-page' | 'army-supply-page', inputId: string): Promise<QtyStepperMeasure> {
  return qtyStepperInput(page, pageTestId, inputId).evaluate((inputElement) => {
    const group = inputElement.closest('.qty-stepper');
    if (!group || group.children.length !== 3) throw new Error('missing scoped quantity stepper group');
    const COARSE_STEP = 0.25;
    const FINE_STEP = 1 / 256;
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
    const describe = (el: Element | null): QtyElementDesc | null => {
      if (!el) return null;
      const control = el.closest('.qty-stepper-btn,.qty-stepper-input,.qty-stepper');
      const one = (item: Element): QtyElementDesc => ({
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
    const scanDirection = (el: Element, rect: DOMRect, horizontal: boolean, direction: -1 | 1): QtyScanDirection => {
      const cx = (rect.left + rect.right) / 2;
      const cy = (rect.top + rect.bottom) / 2;
      const fixed = horizontal ? cy : cx;
      const center = horizontal ? cx : cy;
      const at = (pos: number) => (horizontal ? hitTarget(el, pos, fixed) : hitTarget(el, fixed, pos));
      const errorResult = (error: string): QtyScanDirection => ({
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
    const measureElement = (el: Element, key: string): QtyTargetMeasure => {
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
    if (!input) throw new Error('missing scoped quantity stepper input');
    const styles = getComputedStyle(group);
    const firstButton = group.children[0];
    const lastButton = group.children[2];
    const firstButtonBefore = firstButton ? getComputedStyle(firstButton, '::before') : null;
    const firstIcon = firstButton?.querySelector('.ic');
    const grid = group.closest('.supply-grid-2');
    const supplySection = group.closest('.supply-section');
    return {
      inputId: input.id,
      viewport: { width: innerWidth, height: innerHeight },
      devicePixelRatio,
      visualViewportScale: visualViewport?.scale ?? 1,
      scrollX,
      scrollY,
      styles: {
        position: styles.position,
        overflow: styles.overflow,
        columnGap: styles.columnGap,
        minWidth: styles.minWidth,
        minHeight: styles.minHeight,
        beforeContent: getComputedStyle(group, '::before').content,
        beforeLeft: getComputedStyle(group, '::before').left,
        beforeWidth: getComputedStyle(group, '::before').width,
        beforeZIndex: getComputedStyle(group, '::before').zIndex,
        afterContent: getComputedStyle(group, '::after').content,
        afterRight: getComputedStyle(group, '::after').right,
        afterWidth: getComputedStyle(group, '::after').width,
        afterZIndex: getComputedStyle(group, '::after').zIndex,
        decrementBorderRight: firstButton ? getComputedStyle(firstButton).borderRightWidth : '',
        incrementBorderLeft: lastButton ? getComputedStyle(lastButton).borderLeftWidth : '',
        buttonMinWidth: firstButton ? getComputedStyle(firstButton).minWidth : '',
        buttonBeforeWidth: firstButtonBefore?.width ?? '',
        buttonBeforeHeight: firstButtonBefore?.height ?? '',
        buttonBeforePointerEvents: firstButtonBefore?.pointerEvents ?? '',
        buttonBeforeBorderRadius: firstButtonBefore?.borderRadius ?? '',
        iconWidth: firstIcon ? getComputedStyle(firstIcon).width : '',
        iconHeight: firstIcon ? getComputedStyle(firstIcon).height : '',
        iconPointerEvents: firstIcon ? getComputedStyle(firstIcon).pointerEvents : '',
        inputMinWidth: getComputedStyle(input).minWidth,
        inputPosition: getComputedStyle(input).position,
        inputZIndex: getComputedStyle(input).zIndex,
        inputPaddingLeft: getComputedStyle(input).paddingLeft,
        inputPaddingRight: getComputedStyle(input).paddingRight,
        inputBoxShadow: getComputedStyle(input).boxShadow,
        supplyGridColumns: grid ? getComputedStyle(grid).gridTemplateColumns : '',
        supplySectionWidth: supplySection ? String(supplySection.getBoundingClientRect().width) : '',
      },
      targets: [...group.children].map((el, index) => measureElement(el, ['decrement', 'input', 'increment'][index] ?? `child-${index}`)),
    };
  });
}

export function expectQtyScan(scan: QtyScanDirection, label: string): void {
  expect(scan.error, `${label} 扫描完成`).toBeUndefined();
  expect(scan.adjacentRepresentable, `${label} 最后命中与首个未命中相邻可表示`).toBe(true);
  expect(scan.rehitAfterMiss, `${label} 未命中后不得再次命中`).toBe(false);
  expect(scan.verifyLastHitHit, `${label} 最后命中复验`).toBe(true);
  expect(scan.verifyFirstMissHit, `${label} 首个未命中复验`).toBe(false);
}
