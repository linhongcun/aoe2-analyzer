import { describe, expect, it } from 'vitest';
import { computeFormationAgeScrollDelta } from '../../src/features/formations/logic/useFormationAgeViewport';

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
