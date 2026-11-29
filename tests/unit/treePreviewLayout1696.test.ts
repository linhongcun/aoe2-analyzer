import { describe, expect, it } from 'vitest';
import { computeTreePreviewLayout, isAnchorVisible, rectsIntersect, treePreviewShell, type PreviewRect } from '../../src/features/tree/logic/previewLayout';

const rect = (left: number, top: number, width: number, height: number): PreviewRect => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});
const viewport = { width: 1280, height: 900 };
const scroller = rect(50, 300, 1180, 470);

function compute(trigger: PreviewRect, extra: Partial<Parameters<typeof computeTreePreviewLayout>[0]> = {}) {
  return computeTreePreviewLayout({ trigger, scroller, viewport, card: { width: 320, height: 220 }, safeTop: 110, ...extra });
}

describe('#1696 桌面预览几何', () => {
  it('右侧优先且不覆盖触发器', () => {
    const trigger = rect(500, 500, 44, 44);
    const out = compute(trigger);
    expect(out).toMatchObject({ visible: true, placement: 'right', width: 320 });
    expect(out.x).toBeGreaterThanOrEqual(554);
    expect(rectsIntersect({ left: out.x, top: out.y, width: out.width, height: Math.min(220, out.maxHeight) }, trigger)).toBe(false);
  });

  it('右侧不足翻左，两侧都不足整宽时选择较宽一侧并缩窄', () => {
    const rightEdge = compute(rect(1120, 500, 44, 44));
    expect(rightEdge.placement).toBe('left');
    expect(rightEdge.x + rightEdge.width).toBeLessThanOrEqual(1110);
    const shrunk = compute(rect(240, 500, 44, 44), { viewport: { width: 600, height: 900 }, scroller: rect(0, 300, 600, 470) });
    expect(shrunk.visible).toBe(true);
    expect(shrunk.placement).toBe('right');
    expect(shrunk.width).toBeLessThan(320);
    expect(shrunk.width).toBeGreaterThanOrEqual(240);
  });

  it('两侧都不足最小宽度才退回上下方，且收进视口', () => {
    const trigger = rect(190, 500, 44, 44);
    const out = compute(trigger, { viewport: { width: 430, height: 900 }, scroller: rect(0, 300, 430, 470) });
    expect(out.visible).toBe(true);
    expect(['bottom', 'top']).toContain(out.placement);
    expect(out.x).toBeGreaterThanOrEqual(12);
    expect(out.x + out.width).toBeLessThanOrEqual(418);
    expect(rectsIntersect({ left: out.x, top: out.y, width: out.width, height: Math.min(220, out.maxHeight) }, trigger)).toBe(false);
  });

  it('顶部避让 sticky 页眉/章节导航，高度受 maxHeight 约束', () => {
    const out = compute(rect(500, 140, 44, 44), { scroller: rect(50, 100, 1180, 700) });
    expect(out.visible).toBe(true);
    expect(out.y).toBeGreaterThanOrEqual(118);
    expect(out.y + Math.min(220, out.maxHeight)).toBeLessThanOrEqual(888);
  });

  it('滚出 scroller 或 viewport 的锚点返回关闭；列外建筑只看 viewport', () => {
    expect(compute(rect(0, 500, 40, 44)).visible).toBe(false);
    expect(compute(rect(500, 100, 44, 44)).visible).toBe(false);
    expect(isAnchorVisible(rect(500, 500, 44, 44), viewport, scroller)).toBe(true);
    expect(isAnchorVisible(rect(0, 500, 40, 44), viewport, scroller)).toBe(false);
    expect(isAnchorVisible(rect(20, 100, 100, 40), viewport, null)).toBe(true);
  });

  it('触屏外壳由输入决定，窄视口鼠标仍是锚定卡', () => {
    expect(treePreviewShell('touch')).toBe('bottom-sheet');
    expect(treePreviewShell('mouse')).toBe('anchored');
    expect(treePreviewShell('keyboard')).toBe('anchored');
  });
});
