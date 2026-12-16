import { describe, expect, it } from 'vitest';
import {
  computeFormationAgeScrollDelta,
  shouldCancelFormationAgeAnchorKey,
  shouldRestoreFormationAgeFocus,
} from '../../src/features/formations/logic/useFormationAgeViewport';

describe('computeFormationAgeScrollDelta', () => {
  it('只抵消步骤条上方高度变化并保持原视口位置', () => {
    expect(
      computeFormationAgeScrollDelta({
        beforeTop: 374.5,
        stepperTop: 404.5,
        firstBottom: 760,
        safeTop: 72,
        viewportHeight: 844,
      }),
    ).toBe(30);
  });

  it('步骤条靠近屏底时只上移到首行完整可见的安全区', () => {
    const delta = computeFormationAgeScrollDelta({
      beforeTop: 699.5,
      stepperTop: 699.5,
      firstBottom: 986.5,
      safeTop: 72,
      viewportHeight: 800,
    });
    expect(delta).toBeCloseTo(203, 5);
    expect(986.5 - delta).toBeLessThanOrEqual(800 - 16);
  });

  it('顶端受遮时优先落到顶栏安全线内侧', () => {
    expect(
      computeFormationAgeScrollDelta({
        beforeTop: 40,
        stepperTop: 40,
        firstBottom: 180,
        safeTop: 72,
        viewportHeight: 800,
      }),
    ).toBe(-32.5);
  });

  it('极矮窗口装不下完整内容时优先保留完整步骤条', () => {
    expect(
      computeFormationAgeScrollDelta({
        beforeTop: 500,
        stepperTop: 500,
        firstBottom: 1250,
        safeTop: 72,
        viewportHeight: 800,
      }),
    ).toBe(427.5);
  });
});

describe('shouldCancelFormationAgeAnchorKey', () => {
  it('时代按钮上的翻页与组内移焦键取消自动滚动锚定', () => {
    for (const key of ['PageDown', 'PageUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight']) {
      expect(shouldCancelFormationAgeAnchorKey(key, { inAgeControl: true, inInteractive: true }), key).toBe(true);
    }
  });

  it('时代按钮上的确认键不算用户离开，普通按钮也不能豁免翻页键', () => {
    expect(shouldCancelFormationAgeAnchorKey(' ', { inAgeControl: true, inInteractive: true })).toBe(false);
    expect(shouldCancelFormationAgeAnchorKey('Enter', { inAgeControl: true, inInteractive: true })).toBe(false);
    expect(shouldCancelFormationAgeAnchorKey('PageDown', { inAgeControl: false, inInteractive: true })).toBe(true);
  });

  it('非交互空白处的页面滚动键仍取消锚定，控件自身的方向键不误判', () => {
    expect(shouldCancelFormationAgeAnchorKey('ArrowDown', { inAgeControl: false, inInteractive: false })).toBe(true);
    expect(shouldCancelFormationAgeAnchorKey('ArrowDown', { inAgeControl: false, inInteractive: true })).toBe(false);
  });
});

describe('shouldRestoreFormationAgeFocus', () => {
  it('无干预、body 失焦或焦点仍在目标时代格时维持目标焦点', () => {
    expect(shouldRestoreFormationAgeFocus({ hasActiveElement: false, activeIsBody: false, activeInsideStepper: false, activeIsTargetAge: false })).toBe(true);
    expect(shouldRestoreFormationAgeFocus({ hasActiveElement: true, activeIsBody: true, activeInsideStepper: false, activeIsTargetAge: false })).toBe(true);
    expect(shouldRestoreFormationAgeFocus({ hasActiveElement: true, activeIsBody: false, activeInsideStepper: true, activeIsTargetAge: true })).toBe(true);
  });

  it('尊重用户主动移到另一时代格或步骤条外控件的焦点', () => {
    expect(shouldRestoreFormationAgeFocus({ hasActiveElement: true, activeIsBody: false, activeInsideStepper: true, activeIsTargetAge: false })).toBe(false);
    expect(shouldRestoreFormationAgeFocus({ hasActiveElement: true, activeIsBody: false, activeInsideStepper: false, activeIsTargetAge: false })).toBe(false);
  });
});
