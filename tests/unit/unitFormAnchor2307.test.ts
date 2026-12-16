import { describe, expect, it } from 'vitest';
import { computeUnitFormAnchorScrollDelta, type UnitFormAnchorMeasurement } from '../../src/features/units/unitFormAnchor';

function measurement(patch: Partial<UnitFormAnchorMeasurement>): UnitFormAnchorMeasurement {
  return {
    beforeTop: 240,
    afterSwitchTop: 240,
    safeTop: 120,
    viewportHeight: 800,
    activeControlTop: 250,
    activeControlBottom: 300,
    compareBoundary: 500,
    ...patch,
  };
}

describe('单位画像形态切换视口锚定纯计算', () => {
  it('上方内容增高时按同量下滚，保持控件相对视口原位', () => {
    expect(computeUnitFormAnchorScrollDelta(measurement({ afterSwitchTop: 298, activeControlTop: 308, activeControlBottom: 358 }))).toBe(58);
  });

  it('上方内容回缩时按同量回滚，双向抵消页头高度差', () => {
    expect(computeUnitFormAnchorScrollDelta(measurement({ afterSwitchTop: 182, activeControlTop: 192, activeControlBottom: 242 }))).toBe(-58);
  });

  it('原本贴近吸顶条时只保留安全线以上的可用位移', () => {
    expect(computeUnitFormAnchorScrollDelta(measurement({ beforeTop: 100, afterSwitchTop: 158, activeControlTop: 168, activeControlBottom: 218 }))).toBe(38);
  });

  it('对比区开头在屏外时按最小幅度拉升', () => {
    expect(computeUnitFormAnchorScrollDelta(measurement({ compareBoundary: 900 }))).toBe(112);
  });

  it('激活控件底边在屏外时也纳入最小拉升量', () => {
    expect(computeUnitFormAnchorScrollDelta(measurement({ compareBoundary: 500, activeControlBottom: 850 }))).toBe(62);
  });

  it('拉升硬上限优先保证切换区顶边不进入吸顶遮挡', () => {
    expect(computeUnitFormAnchorScrollDelta(measurement({ compareBoundary: 950 }))).toBe(120);
  });
});
