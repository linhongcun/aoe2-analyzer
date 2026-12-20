/** 沙盘单方案多维度实算曲线图纯逻辑模型（维度/系列配置、默认里程碑、路径构建与无障碍播报）。 */
import type { HarassmentTimelineWindow } from '../../domain/buildHarassmentTypes';
import type { BuildTimeline, TimelineSeriesSample, TimelineSeriesTrace } from '../../domain/buildSim';
import { formatSandboxClock } from '../../domain/sandboxDuelCore';
import { pickReason, type AgeMark, type Bottleneck, type TimelineView } from './timelineModel';

export type ChartDim = 'villagers' | 'stock' | 'pop' | 'gathered';
export type VillagerShape = 'step' | 'area';
export type MarkerShape = 'circle' | 'square' | 'diamond' | 'triangle' | 'hollow';

export interface ChartSeriesSpec {
  readonly id: string;
  readonly label: string;
  readonly colorVar: string;
  readonly dash?: string;
  readonly marker: MarkerShape;
  readonly valueOf: (s: TimelineSeriesSample) => number;
  readonly isStackBand?: boolean;
}

export interface SeriesFeatures {
  readonly hasStoneVillagers: boolean;
  readonly hasNonGathering: boolean;
  readonly hasFishingShips: boolean;
  readonly hasStoneGathered: boolean;
  readonly hasMultipleTcs: boolean;
}

interface StackedBandPath {
  readonly spec: ChartSeriesSpec;
  readonly areaPath: string;
  readonly topLinePath: string;
  readonly topAt: (index: number) => number;
}

export const CHART_DIMS: readonly { readonly id: ChartDim; readonly label: string }[] = [
  { id: 'villagers', label: '村民分配' }, { id: 'stock', label: '实时库存' },
  { id: 'pop', label: '人口与军力' }, { id: 'gathered', label: '累计采集' },
];
export const VILLAGER_SHAPES: readonly { readonly id: VillagerShape; readonly label: string }[] = [
  { id: 'step', label: '阶梯折线' }, { id: 'area', label: '堆叠面积' },
];
export const AGE_FULL_ZH: Readonly<Record<1 | 2 | 3 | 4, string>> = { 1: '黑暗时代', 2: '封建时代', 3: '城堡时代', 4: '帝王时代' };
export const TOTAL_VILS_SERIES: ChartSeriesSpec = {
  id: 'totalVilsRef', label: '总村民', colorVar: 'var(--tlc-total-vils)', dash: '5 3', marker: 'hollow', valueOf: (s) => s.aliveVillagers,
};

export const formatCompactInt = (n: number): string => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '0');

export function estimateLabelPx(text: string, fontPx = 11, padX = 12): number {
  let w = 0;
  for (const ch of text) w += ch.charCodeAt(0) > 0x7f ? fontPx * 1.02 : fontPx * 0.62;
  return Math.ceil(w + padX);
}

export const getFiniteAges = (v: TimelineView): readonly AgeMark[] => v.ages.filter((a) => a.reachAt > 0 && a.reachAt < v.tOut - 1e-6);

export function resolveDefaultCursor(v: TimelineView, series: TimelineSeriesTrace): { readonly sec: number; readonly badgeZh: string } {
  const finiteAges = getFiniteAges(v).filter((a) => a.reachAt <= series.endSec + 1e-6);
  if (!v.timeout && finiteAges.length > 0) {
    const targetAge = finiteAges[finiteAges.length - 1]!;
    return { sec: targetAge.reachAt, badgeZh: `默认 · 到达${targetAge.nameZh}` };
  }
  return v.timeout || Number.isFinite(v.tOut) ? { sec: series.endSec, badgeZh: '默认 · 超时截断终点' } : { sec: series.endSec, badgeZh: '默认 · 终点快照' };
}

export function fallbackTimelineSeriesFromSteps(tl: BuildTimeline, v: TimelineView): TimelineSeriesTrace {
  const endSec = Math.max(60, Math.round(v.end * 10) / 10);
  const ageAt = (t: number): 1 | 2 | 3 | 4 => {
    let cur: 1 | 2 | 3 | 4 = 1;
    for (const a of tl.ageUps) {
      if (a.reachAt > 0 && a.reachAt <= t + 1e-6) cur = a.age === 'imperial' ? 4 : a.age === 'castle' ? (Math.max(cur, 3) as 3 | 4) : (Math.max(cur, 2) as 2 | 3 | 4);
    }
    return cur;
  };
  const steps = [...tl.steps].sort((a, b) => a.startAt - b.startAt || a.index - b.index);
  const samples: TimelineSeriesSample[] = [];
  const pushFrom = (atSec: number, st: BuildTimeline['steps'][number] | undefined) => {
    const vil = st?.villagers ?? { food: 0, wood: 0, gold: 0, stone: 0, build: 0, idle: 0 };
    const alive = vil.food + vil.wood + vil.gold + vil.stone + vil.build + vil.idle;
    const frame: TimelineSeriesSample = {
      atSec: Math.round(atSec * 10) / 10, reachedAge: ageAt(atSec), activeTcCount: 1, aliveVillagers: alive,
      villagers: { food: vil.food, wood: vil.wood, gold: vil.gold, stone: vil.stone, build: vil.build, harassed: 0, idle: vil.idle },
      stock: { ...(st?.stock ?? { food: 0, wood: 0, gold: 0, stone: 0 }) }, cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
      popUsed: st?.pop.used ?? alive + 1, popCap: st?.pop.cap ?? Math.max(5, alive + 1), combatArmyCount: 0, fishingShips: 0,
    };
    const tail = samples[samples.length - 1];
    if (tail && Math.abs(tail.atSec - frame.atSec) <= 1e-9) samples[samples.length - 1] = frame;
    else samples.push(frame);
  };
  pushFrom(0, steps[0]);
  for (const st of steps) if (st.startAt <= endSec + 1e-6) pushFrom(st.startAt, st);
  const last = samples[samples.length - 1]!;
  if (last.atSec < endSec - 1e-6) samples.push({ ...last, atSec: endSec });
  return { endSec, landingEndSec: endSec, samples };
}

export function analyzeSeriesFeatures(samples: readonly TimelineSeriesSample[]): SeriesFeatures {
  let hasStoneVillagers = false, hasNonGathering = false, hasFishingShips = false, hasStoneGathered = false, hasMultipleTcs = false;
  for (const s of samples) {
    if (s.villagers.stone > 0) hasStoneVillagers = true;
    if (s.villagers.build + s.villagers.harassed + s.villagers.idle > 0) hasNonGathering = true;
    if (s.fishingShips > 0) hasFishingShips = true;
    if (s.cumulativeGathered.stone > 1e-6) hasStoneGathered = true;
    if (s.activeTcCount > 1) hasMultipleTcs = true;
    if (hasStoneVillagers && hasNonGathering && hasFishingShips && hasStoneGathered && hasMultipleTcs) break;
  }
  return { hasStoneVillagers, hasNonGathering, hasFishingShips, hasStoneGathered, hasMultipleTcs };
}

const RES_META: readonly (readonly ['food' | 'wood' | 'gold' | 'stone', string, string, MarkerShape, string?])[] = [
  ['food', '食物', 'var(--tlc-food)', 'circle'],
  ['wood', '木材', 'var(--tlc-wood)', 'square'],
  ['gold', '黄金', 'var(--tlc-gold)', 'diamond'],
  ['stone', '石料', 'var(--tlc-stone)', 'triangle', '4 2'],
];

const resSeries = (bucket: 'villagers' | 'stock' | 'cumulativeGathered', includeStone: boolean): ChartSeriesSpec[] =>
  RES_META.filter(([id]) => includeStone || id !== 'stone').map(([id, label, colorVar, marker, dash]) => ({
    id, label, colorVar, marker, ...(dash ? { dash } : {}), valueOf: (s) => s[bucket][id],
  }));

export function getAvailableSeries(dim: ChartDim, shape: VillagerShape, features: SeriesFeatures): readonly ChartSeriesSpec[] {
  if (dim === 'villagers') {
    const out = resSeries('villagers', features.hasStoneVillagers);
    if (shape === 'area' && features.hasNonGathering) {
      out.push({ id: 'nonGather', label: '施工/停采/闲置', colorVar: 'var(--tlc-non-gather)', marker: 'hollow', isStackBand: true, valueOf: (s) => s.villagers.build + s.villagers.harassed + s.villagers.idle });
    }
    return out;
  }
  if (dim === 'stock') return resSeries('stock', true);
  if (dim === 'gathered') return resSeries('cumulativeGathered', features.hasStoneGathered);
  const out: ChartSeriesSpec[] = [
    { id: 'popCap', label: '人口上限', colorVar: 'var(--tlc-pop-cap)', dash: '6 3', marker: 'hollow', valueOf: (s) => s.popCap },
    { id: 'popUsed', label: '总人口', colorVar: 'var(--tlc-pop-used)', marker: 'circle', valueOf: (s) => s.popUsed },
    { id: 'totalVils', label: '总村民', colorVar: 'var(--tlc-pop-vils)', marker: 'square', valueOf: (s) => s.aliveVillagers },
    { id: 'combatArmy', label: '已成军兵力', colorVar: 'var(--tlc-pop-army)', marker: 'diamond', valueOf: (s) => s.combatArmyCount },
  ];
  if (features.hasFishingShips) out.push({ id: 'fish', label: '渔船', colorVar: 'var(--tlc-pop-fish)', dash: '3 3', marker: 'triangle', valueOf: (s) => s.fishingShips });
  return out;
}

const f1 = (n: number) => n.toFixed(1);

export function buildStepLinePath(samples: readonly TimelineSeriesSample[], valueOf: (s: TimelineSeriesSample) => number, xOf: (sec: number) => number, yOf: (val: number) => number): string {
  const n = samples.length;
  if (n === 0) return '';
  let prevY = yOf(valueOf(samples[0]!));
  const parts = [`M${f1(xOf(samples[0]!.atSec))} ${f1(prevY)}`];
  for (let i = 1; i < n; i++) {
    const x = xOf(samples[i]!.atSec), y = yOf(valueOf(samples[i]!));
    if (Math.abs(y - prevY) > 0.05) { parts.push(`H${f1(x)}V${f1(y)}`); prevY = y; }
    else if (i === n - 1) parts.push(`H${f1(x)}`);
  }
  return parts.join('');
}

export const buildSmoothLinePath = (samples: readonly TimelineSeriesSample[], valueOf: (s: TimelineSeriesSample) => number, xOf: (sec: number) => number, yOf: (val: number) => number): string =>
  samples.map((s, i) => `${i === 0 ? 'M' : 'L'}${f1(xOf(s.atSec))} ${f1(yOf(valueOf(s)))}`).join('');

export function buildStackedAreaPaths(samples: readonly TimelineSeriesSample[], seriesList: readonly ChartSeriesSpec[], xOf: (sec: number) => number, yOf: (val: number) => number): readonly StackedBandPath[] {
  const n = samples.length;
  if (n === 0 || seriesList.length === 0) return [];
  const xs = samples.map((s) => xOf(s.atSec));
  let prevTopVals = new Float64Array(n);
  return seriesList.map((spec) => {
    const botVals = prevTopVals;
    const topVals = new Float64Array(n);
    for (let i = 0; i < n; i++) topVals[i] = botVals[i]! + Math.max(0, spec.valueOf(samples[i]!));
    const topParts = [`M${f1(xs[0]!)} ${f1(yOf(topVals[0]!))}`];
    for (let i = 1; i < n; i++) topParts.push(`H${f1(xs[i]!)}V${f1(yOf(topVals[i]!))}`);
    const areaParts = [...topParts, `L${f1(xs[n - 1]!)} ${f1(yOf(botVals[n - 1]!))}`];
    for (let i = n - 1; i >= 1; i--) areaParts.push(`V${f1(yOf(botVals[i - 1]!))}H${f1(xs[i - 1]!)}`);
    areaParts.push('Z');
    prevTopVals = topVals;
    return { spec, areaPath: areaParts.join(''), topLinePath: topParts.join(''), topAt: (index: number) => topVals[index] ?? 0 };
  });
}

const CONTEXT_EPS = 1e-6;

export function findContextBottleneck(v: TimelineView, activeSec: number): Bottleneck | null {
  const hits = v.bottlenecks.filter((b) =>
    b.type === 'timeout' ? activeSec + CONTEXT_EPS >= b.from : activeSec + CONTEXT_EPS >= b.from && activeSec < b.to,
  );
  if (hits.length === 0) return null;
  if (v.top) {
    const topHit = hits.find((b) => b.from === v.top!.from && b.to === v.top!.to && b.type === v.top!.type && b.step === v.top!.step);
    if (topHit) return topHit;
  }
  return pickReason(hits);
}

export const findContextHarassWindows = (windows: readonly HarassmentTimelineWindow[], activeSec: number): readonly HarassmentTimelineWindow[] =>
  windows.filter((w) => activeSec >= w.from - 0.5 && activeSec <= w.to + 0.5).slice(0, 4);

export function formatSrLiveAnnouncement(sample: TimelineSeriesSample, bn: Bottleneck | null, harass: readonly HarassmentTimelineWindow[], atSecOverride?: number): string {
  const v = sample.villagers;
  const parts = [
    formatSandboxClock(atSecOverride ?? sample.atSec), AGE_FULL_ZH[sample.reachedAge], `总 ${sample.aliveVillagers} 民`,
    `食 ${v.food} 木 ${v.wood} 金 ${v.gold}${v.stone > 0 ? ` 石 ${v.stone}` : ''}`,
    ...(v.build > 0 ? [`施工 ${v.build}`] : []), ...(v.harassed > 0 ? [`躲TC·转场 ${v.harassed}`] : []), ...(v.idle > 0 ? [`闲置 ${v.idle}`] : []),
    `人口 ${sample.popUsed}/${sample.popCap}`, ...(sample.combatArmyCount > 0 ? [`已成军 ${sample.combatArmyCount}`] : []),
    ...(bn ? [`此刻等待 ${bn.label}`] : []), ...(harass.length > 0 ? [`外部骚扰 ${harass.map((w) => w.shortLabelZh).join('、')}`] : []),
  ];
  return parts.join('，');
}
