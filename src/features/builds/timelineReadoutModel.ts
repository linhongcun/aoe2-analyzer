/**
 * 沙盘曲线读数面板的方案级排版样本：
 * 枚举同一方案内可能出现的非采集组合与卡点/骚扰组合，供隐藏排版层一次性撑出方案内最大自然高度。
 */
import type { HarassmentTimelineWindow } from '../../domain/buildHarassmentTypes';
import type { TimelineSeriesSample } from '../../domain/buildSim';
import { findContextBottleneck, findContextHarassWindows } from './timelineChartModel';
import type { Bottleneck, TimelineView } from './timelineModel';

export interface NonGatherMeasureState {
  readonly build: number;
  readonly harassed: number;
  readonly idle: number;
}

export interface TimelineContextMeasureState {
  readonly bottleneck: Bottleneck | null;
  readonly harass: readonly HarassmentTimelineWindow[];
}

const digits = (n: number) => String(Math.max(0, Math.round(n))).length;

/** 按正值组合归并非采集排版状态；同一组合保留数字位数最宽的一帧，避免 1→2 位数造成宽度重排。 */
export function enumerateNonGatherMeasureStates(samples: readonly TimelineSeriesSample[]): readonly NonGatherMeasureState[] {
  const byMask = new Map<number, { state: NonGatherMeasureState; width: number }>();
  const put = (source: { readonly build: number; readonly harassed: number; readonly idle: number }) => {
    const state = {
      build: Math.max(0, Math.round(source.build)),
      harassed: Math.max(0, Math.round(source.harassed)),
      idle: Math.max(0, Math.round(source.idle)),
    };
    const mask = (state.build > 0 ? 1 : 0) | (state.harassed > 0 ? 2 : 0) | (state.idle > 0 ? 4 : 0);
    const width = (state.build > 0 ? digits(state.build) : 0) + (state.harassed > 0 ? digits(state.harassed) : 0) + (state.idle > 0 ? digits(state.idle) : 0);
    const old = byMask.get(mask);
    if (!old || width > old.width) byMask.set(mask, { state, width });
  };
  for (const sample of samples) put(sample.villagers);
  put({ build: 0, harassed: 0, idle: 0 });
  return [...byMask.values()]
    .map((x) => x.state)
    .sort((a, b) => Number(b.build > 0) + Number(b.harassed > 0) + Number(b.idle > 0) - (Number(a.build > 0) + Number(a.harassed > 0) + Number(a.idle > 0)));
}

const bnKey = (b: Bottleneck) => `${b.type}:${b.from}:${b.to}:${b.step}:${b.label}`;

export function contextMeasureStateKey(state: TimelineContextMeasureState): string {
  return `${state.bottleneck ? bnKey(state.bottleneck) : '-'}/${state.harass.map((w) => w.id).join(',')}`;
}

/**
 * 枚举方案内所有可达的当刻卡点/骚扰显示组合。
 * 显示谓词含两端 0.5s 容差且区间闭合并按源数组顺序截断最多 4 条，因此同时采样临界值、临界值两侧与相邻临界值中点。
 */
export function enumerateTimelineContextMeasureStates(
  v: TimelineView,
  windows: readonly HarassmentTimelineWindow[],
): readonly TimelineContextMeasureState[] {
  if (v.bottlenecks.length === 0 && windows.length === 0) return [];
  const points = new Set<number>([0]);
  const addPoint = (sec: number) => {
    if (Number.isFinite(sec) && sec >= 0) points.add(Math.round(sec * 1000) / 1000);
  };
  for (const b of v.bottlenecks) {
    addPoint(b.from - 0.5);
    addPoint(b.from);
    addPoint(b.to);
    addPoint(b.to + 0.5);
  }
  for (const w of windows) {
    addPoint(w.from - 0.5);
    addPoint(w.from);
    addPoint(w.to);
    addPoint(w.to + 0.5);
  }
  const sorted = [...points].sort((a, b) => a - b);
  const candidates = new Set<number>();
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]!;
    candidates.add(p);
    if (i + 1 < sorted.length) {
      const next = sorted[i + 1]!;
      if (next - p > 1e-9) candidates.add((p + next) / 2);
    }
    if (p > 0) candidates.add(Math.max(0, p - 0.01));
    candidates.add(p + 0.01);
  }

  const byKey = new Map<string, TimelineContextMeasureState>();
  for (const at of candidates) {
    const state = {
      bottleneck: findContextBottleneck(v, at),
      harass: findContextHarassWindows(windows, at),
    };
    byKey.set(contextMeasureStateKey(state), state);
  }
  return [...byKey.values()].sort((a, b) => {
    const score = (s: TimelineContextMeasureState) => (s.bottleneck ? 100 : 0) + s.harass.length;
    return score(b) - score(a) || contextMeasureStateKey(a).localeCompare(contextMeasureStateKey(b));
  });
}
