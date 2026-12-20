import { describe, expect, it } from 'vitest';
import {
  chooseReplayReviewFocus, decideReplayReviewScroll, isReplayReviewTakeoverKey, replayReviewScrollBehavior, type ReplayReviewGeometry,
} from '../../src/features/duel/logic/replayReview';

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
});
