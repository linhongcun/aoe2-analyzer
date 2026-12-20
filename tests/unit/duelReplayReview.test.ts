import { describe, expect, it } from 'vitest';
import {
  chooseReplayReviewFocus, decideReplayReviewScroll, isReplayReviewTakeoverKey, replayReviewScrollBehavior, type ReplayReviewGeometry,
} from '../../src/features/duel/logic/replayReview';
import {
  computeZoomFocusScrollDelta,
  focusOuterBox,
  isBoxInsideSafeZone,
  isBrowserResizeScroll,
  isZoomFocusCancelKey,
  isZoomFocusCancelWheel,
  isZoomShortcutKey,
  viewportMetricsChanged,
} from '../../src/features/duel/logic/duelZoomFocus';

describe('1v1 掉血时间线显式回看安全区、接管输入与滑块优先可见', () => {
  it('掉血时间线显式回看安全区边界、动效与焦点来源分流', () => {
    const base: ReplayReviewGeometry = { sectionTop: 72, headTop: 80, canvasBottom: 800, viewportHeight: 850, fallbackNavHeight: 64 };
    const decide = (over: Partial<ReplayReviewGeometry> = {}) => decideReplayReviewScroll({ ...base, ...over });

    expect([decide().safeTop, decide().safeBottom, decide({ topbarBottom: 50 }).safeTop, decide({ bottomBarTop: 830 }).safeBottom]).toEqual([72, 842, 58, 822]);
    expect([decide({ headTop: 72 }).coreVisible, decide({ canvasBottom: 842 }).coreVisible]).toEqual([true, true]);
    const offTop = { sectionTop: -100, headTop: 71.9 }, offBottom = { sectionTop: -100, canvasBottom: 842.1 };
    expect([decide(offTop).coreVisible, decide(offBottom).coreVisible, decide(offTop).shouldScroll, decide(offBottom).shouldScroll]).toEqual([false, false, true, true]);

    const bottomVisible = { sectionTop: -100, headTop: 80, canvasBottom: 840 };
    expect([
      decide(bottomVisible).coreVisible,
      decide({ ...bottomVisible, bottomBarTop: 830 }).coreVisible,
      decide({ ...bottomVisible, bottomBarTop: 830 }).shouldScroll,
    ]).toEqual([true, false, true]);
    expect([70, 74, 69.99, 74.01].map((sectionTop) => decide({ sectionTop, headTop: -10 }).shouldScroll)).toEqual([false, false, true, true]);

    expect([replayReviewScrollBehavior(false), replayReviewScrollBehavior(true)]).toEqual(['smooth', 'auto']);
    expect([
      chooseReplayReviewFocus({ fromKeyboard: true, shouldScroll: false, rangeAvailable: true }),
      chooseReplayReviewFocus({ fromKeyboard: true, shouldScroll: true, rangeAvailable: false }),
      chooseReplayReviewFocus({ fromKeyboard: false, shouldScroll: true, rangeAvailable: true }),
      chooseReplayReviewFocus({ fromKeyboard: false, shouldScroll: false, rangeAvailable: true }),
    ]).toEqual(['range', 'section', 'section', 'none']);

    const preferRange = { preferRangeVisible: true } as const;
    const shortBase: ReplayReviewGeometry = {
      sectionTop: 68, headTop: 76, canvasBottom: 550, viewportHeight: 567, fallbackNavHeight: 60,
      rangeTop: 573.04, rangeBottom: 619.04,
    };
    const short = decideReplayReviewScroll(shortBase, preferRange);
    expect([short.coreVisible, short.rangePrioritized, short.rangeVisible]).toEqual([true, true, true]);
    expect(short.scrollDelta).toBeCloseTo(64.04, 5);
    const shortSettled = decideReplayReviewScroll({
      ...shortBase,
      sectionTop: shortBase.sectionTop - short.scrollDelta,
      headTop: shortBase.headTop - short.scrollDelta,
      canvasBottom: shortBase.canvasBottom - short.scrollDelta,
      rangeTop: shortBase.rangeTop! - short.scrollDelta,
      rangeBottom: shortBase.rangeBottom! - short.scrollDelta,
    }, preferRange);
    expect([shortSettled.shouldScroll, shortSettled.scrollDelta, shortSettled.rangeVisible]).toEqual([false, 0, true]);
    expect(decideReplayReviewScroll(shortBase).rangePrioritized).toBe(false);

    const rangeAbove = decideReplayReviewScroll({ ...shortBase, rangeTop: 60, rangeBottom: 106 }, preferRange);
    expect([rangeAbove.rangePrioritized, rangeAbove.scrollDelta, rangeAbove.rangeVisible]).toEqual([true, -12, true]);
    expect(decideReplayReviewScroll({ ...shortBase, rangeTop: 500, rangeBottom: 546 }, preferRange)).toMatchObject({
      scrollDelta: 0, rangePrioritized: false, rangeVisible: true,
    });
    expect(decideReplayReviewScroll({
      sectionTop: -1000, headTop: -992, canvasBottom: -600, viewportHeight: 567, fallbackNavHeight: 60,
      rangeTop: -495, rangeBottom: -449,
    }, preferRange)).toMatchObject({
      shouldScroll: true, rangePrioritized: true, rangeVisible: true,
    });
    expect(['Tab', 'ArrowRight', 'Enter', ' ', 'PageDown', 'a'].map(isReplayReviewTakeoverKey)).toEqual([true, true, true, true, true, true]);
    expect(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].map(isReplayReviewTakeoverKey)).toEqual([false, false, false, false, false]);
  });

  it('缩放焦点外框计算、设备像素向外取整、安全区边界与缩放快捷键豁免', () => {
    // 时间线内描边（2px width, -2px offset）不外扩；进度条外描边（2px width, 2px offset）上下各扩 4px。
    expect(focusOuterBox({ top: 100, bottom: 144 }, 'solid', 2, -2)).toEqual({ top: 100, bottom: 144 });
    expect(focusOuterBox({ top: 366.95, bottom: 412.95 }, 'solid', 2, 2)).toEqual({ top: 362.95, bottom: 416.95 });
    expect(focusOuterBox({ top: 100, bottom: 144 }, 'none', 2, 2)).toEqual({ top: 100, bottom: 144 });
    expect(focusOuterBox({ top: 100, bottom: 144 }, 'solid', 0, 4)).toEqual({ top: 100, bottom: 144 });

    const safe = { safeTop: 68, safeBottom: 417 };
    expect(isBoxInsideSafeZone({ top: 68, bottom: 417 }, safe)).toBe(true);
    expect(isBoxInsideSafeZone({ top: 67.99, bottom: 417 }, safe)).toBe(false);
    expect(isBoxInsideSafeZone({ top: 68, bottom: 417.01 }, safe)).toBe(false);
    expect(isBoxInsideSafeZone({ top: 804.72, bottom: 848.72 }, { safeTop: 72, safeBottom: 842 })).toBe(false);

    // 恰好贴界不滚动；下方/上方越界按设备像素向外取整，误差严格小于 1 设备像素。
    expect(computeZoomFocusScrollDelta({ top: 68, bottom: 417 }, safe, 2)).toBe(0);
    expect(computeZoomFocusScrollDelta({ top: 1559.63, bottom: 1608.73 }, safe, 2)).toBe(1192);
    expect(computeZoomFocusScrollDelta({ top: -839.05, bottom: -795.05 }, { safeTop: 68, safeBottom: 842 }, 1)).toBe(-908);
    const dpr15Down = computeZoomFocusScrollDelta({ top: 500, bottom: 558.77 }, { safeTop: 68, safeBottom: 558.67 }, 1.5);
    expect(dpr15Down).toBeCloseTo(2 / 3, 6);
    expect(558.77 - dpr15Down).toBeLessThanOrEqual(558.67);
    const dpr15Up = computeZoomFocusScrollDelta({ top: 67.9, bottom: 112 }, { safeTop: 68, safeBottom: 558.67 }, 1.5);
    expect(dpr15Up).toBeCloseTo(-2 / 3, 6);
    expect(67.9 - dpr15Up).toBeGreaterThanOrEqual(68);
    expect(computeZoomFocusScrollDelta({ top: 50, bottom: 500 }, { safeTop: 68, safeBottom: 417 }, 1)).toBe(-18);

    expect(viewportMetricsChanged({ width: 490, height: 850, dpr: 1 }, { width: 490, height: 850, dpr: 1 })).toBe(false);
    expect(viewportMetricsChanged({ width: 490, height: 850, dpr: 1 }, { width: 490, height: 849, dpr: 1 })).toBe(true);
    expect(viewportMetricsChanged({ width: 490, height: 850, dpr: 1 }, { width: 490, height: 850, dpr: 1.25 })).toBe(true);

    // 缩放快捷键与纯修饰键不取消；普通键/翻页/Tab/Enter/Space 取消；Ctrl/Meta 滚轮不取消。
    expect(isZoomShortcutKey({ key: '+', code: 'Equal', ctrlKey: true, metaKey: false })).toBe(true);
    expect(isZoomShortcutKey({ key: '=', code: 'Equal', ctrlKey: false, metaKey: true })).toBe(true);
    expect(isZoomShortcutKey({ key: '-', code: 'Minus', ctrlKey: true, metaKey: false })).toBe(true);
    expect(isZoomShortcutKey({ key: '0', code: 'Digit0', ctrlKey: false, metaKey: true })).toBe(true);
    expect(isZoomShortcutKey({ key: '=', code: 'Equal', ctrlKey: false, metaKey: false })).toBe(false);
    expect(isZoomFocusCancelKey({ key: 'Shift', code: 'ShiftLeft', ctrlKey: false, metaKey: false })).toBe(false);
    expect(isZoomFocusCancelKey({ key: '+', code: 'Equal', ctrlKey: true, metaKey: false })).toBe(false);
    expect(isZoomFocusCancelKey({ key: '-', code: 'Minus', ctrlKey: false, metaKey: true })).toBe(false);
    expect(isZoomFocusCancelKey({ key: 'Tab', code: 'Tab', ctrlKey: false, metaKey: false })).toBe(true);
    expect(isZoomFocusCancelKey({ key: 'Enter', code: 'Enter', ctrlKey: false, metaKey: false })).toBe(true);
    expect(isZoomFocusCancelKey({ key: 'PageDown', code: 'PageDown', ctrlKey: false, metaKey: false })).toBe(true);
    expect(isZoomFocusCancelWheel({ ctrlKey: true, metaKey: false })).toBe(false);
    expect(isZoomFocusCancelWheel({ ctrlKey: false, metaKey: true })).toBe(false);
    expect(isZoomFocusCancelWheel({ ctrlKey: false, metaKey: false })).toBe(true);

    // 原生缩放 DPR 取整、底端钳制、滚动锚定与重排位差不算用户滚动；同幅反向移动视为用户滚动。
    expect(isBrowserResizeScroll({ prevScrollY: 2708, nextScrollY: 2707.2, prevTargetTop: 765.5, nextTargetTop: 765.9, dpr: 1.25, maxScrollY: 5000 })).toBe(true);
    expect(isBrowserResizeScroll({ prevScrollY: 3999.5, nextScrollY: 3870, prevTargetTop: -849, nextTargetTop: -849, dpr: 1, maxScrollY: 3870 })).toBe(true);
    expect(isBrowserResizeScroll({ prevScrollY: 3824, nextScrollY: 3848, prevTargetTop: -827.5, nextTargetTop: -827.0, dpr: 1, maxScrollY: 5000 })).toBe(true);
    expect(isBrowserResizeScroll({ prevScrollY: 1969.33, nextScrollY: 1978.5, prevTargetTop: 504.99, nextTargetTop: 966.82, dpr: 2, maxScrollY: 5000 })).toBe(true);
    expect(isBrowserResizeScroll({ prevScrollY: 2618, nextScrollY: 2630, prevTargetTop: 403, nextTargetTop: 391, dpr: 1, maxScrollY: 5000 })).toBe(false);
    expect(isBrowserResizeScroll({ prevScrollY: 2618, nextScrollY: 2600, prevTargetTop: 403, nextTargetTop: 421, dpr: 1, maxScrollY: 5000 })).toBe(false);
  });
});
