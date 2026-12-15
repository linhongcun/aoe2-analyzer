import { describe, expect, it } from 'vitest';
import type { BuildTimeline } from '../../src/domain/buildSim';
import {
  layoutTimelineMarkers,
  resolveTimelineKeyMarkers,
  uniqueMarkerTenths,
  type SandboxTimelineKeyMarker,
} from '../../src/features/builds/custom/sandboxTimelineMarkers';

function timelineWithAgeUps(clickAt: Partial<Record<'feudal' | 'castle' | 'imperial', number>>): BuildTimeline {
  return {
    ageUps: (Object.entries(clickAt) as ['feudal' | 'castle' | 'imperial', number][]).map(([age, sec]) => ({
      age,
      clickAt: sec,
      reachAt: sec + 130,
      errSec: { lo: 0, hi: 0 },
    })),
  } as unknown as BuildTimeline;
}

function expectNoOverlap(layout: ReturnType<typeof layoutTimelineMarkers>, width: number) {
  for (let i = 0; i < layout.length; i += 1) {
    const row = layout[i]!;
    expect(row.centerX - row.width / 2).toBeGreaterThanOrEqual(-1e-6);
    expect(row.centerX + row.width / 2).toBeLessThanOrEqual(width + 1e-6);
    if (i > 0) {
      const prev = layout[i - 1]!;
      expect(row.centerX - row.width / 2).toBeGreaterThanOrEqual(prev.centerX + prev.width / 2 - 1e-6);
    }
  }
}

describe('沙盘关键节点时间轴提取与防重叠布局', () => {
  it('常规 25 分钟提取点封建、点城堡与首兵 3 节点并按刻升序', () => {
    const markers = resolveTimelineKeyMarkers(timelineWithAgeUps({ feudal: 600.04, castle: 1148.35 }), 1500, 1178.36);
    expect(markers.map((m) => m.id)).toEqual(['feudal', 'castle', 'first_unit']);
    expect(markers.map((m) => m.labelZh)).toEqual(['点封建', '点城堡', '首兵']);
    expect(markers.map((m) => m.atTenth)).toEqual([6000, 11484, 11784]);
  });

  it('短观察期过滤窗口外节点，仅保留窗口内点封建', () => {
    const markers = resolveTimelineKeyMarkers(timelineWithAgeUps({ feudal: 600, castle: 970 }), 960, 980);
    expect(markers.map((m) => m.id)).toEqual(['feudal']);
  });

  it('帝王方案保留点封建、点城堡、点帝王与首兵 4 节点', () => {
    const markers = resolveTimelineKeyMarkers(timelineWithAgeUps({ feudal: 600, castle: 1150, imperial: 1500 }), 1900, 1520);
    expect(markers.map((m) => m.id)).toEqual(['feudal', 'castle', 'imperial', 'first_unit']);
  });

  it('同刻节点共享 1 枚轨道圆点但保留下方独立按钮', () => {
    const markers = resolveTimelineKeyMarkers(timelineWithAgeUps({ feudal: 600 }), 1500, 600);
    expect(markers).toHaveLength(2);
    expect(uniqueMarkerTenths(markers)).toEqual([6000]);
  });

  it('240px 窄轨 4 节点按钮宽度不小于 44px、互不重叠且不越界', () => {
    const markers = resolveTimelineKeyMarkers(timelineWithAgeUps({ feudal: 600, castle: 1150, imperial: 1500 }), 1900, 1520);
    const layout = layoutTimelineMarkers(markers, 19000, 240);
    expect(layout).toHaveLength(4);
    expect(layout.every((row) => row.width >= 44)).toBe(true);
    expectNoOverlap(layout, 240);
  });

  it('退化窄轨对任意正宽度保证中心区间有序且不溢出', () => {
    const markers: readonly SandboxTimelineKeyMarker[] = [
      { id: 'feudal', labelZh: '点封建', atSec: 10, atTenth: 100 },
      { id: 'castle', labelZh: '点城堡', atSec: 20, atTenth: 200 },
      { id: 'imperial', labelZh: '点帝王', atSec: 30, atTenth: 300 },
      { id: 'first_unit', labelZh: '首兵', atSec: 40, atTenth: 400 },
    ];
    for (const width of [20, 44, 100, 187]) {
      const layout = layoutTimelineMarkers(markers, 500, width);
      expect(layout).toHaveLength(4);
      expectNoOverlap(layout, width);
    }
    const shrinkGapBoundary = layoutTimelineMarkers(markers, 500, 187);
    expect(shrinkGapBoundary.every((row) => row.width === 44)).toBe(true);
    for (let i = 1; i < shrinkGapBoundary.length; i += 1) {
      const prev = shrinkGapBoundary[i - 1]!;
      const cur = shrinkGapBoundary[i]!;
      expect(cur.centerX - prev.centerX - 44).toBeCloseTo((187 - 4 * 44) / 3, 5);
    }
    expectNoOverlap(shrinkGapBoundary, 187);
    const exactBoundary = layoutTimelineMarkers(markers, 500, 188);
    expect(exactBoundary.every((row) => row.width >= 44)).toBe(true);
    expectNoOverlap(exactBoundary, 188);
    expect(layoutTimelineMarkers(markers, 500, 0)).toEqual([]);
    expect(layoutTimelineMarkers(markers, 0, 240)).toEqual([]);
  });
});
