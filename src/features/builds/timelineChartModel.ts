/**
 * 沙盘单方案多维度实算曲线图纯逻辑模型（issue 1991）：
 * 维度/系列配置、默认里程碑选取、step-after/平滑/闭合堆叠路径构建、上下文卡点与骚扰检索及无障碍播报。
 */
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
  { id: 'villagers', label: '村民分配' },
  { id: 'stock', label: '实时库存' },
  { id: 'pop', label: '人口与军力' },
  { id: 'gathered', label: '累计采集' },
];

export const VILLAGER_SHAPES: readonly { readonly id: VillagerShape; readonly label: string }[] = [
  { id: 'step', label: '阶梯折线' },
  { id: 'area', label: '堆叠面积' },
];

export const AGE_FULL_ZH: Readonly<Record<1 | 2 | 3 | 4, string>> = {
  1: '黑暗时代',
  2: '封建时代',
  3: '城堡时代',
  4: '帝王时代',
};

export const TOTAL_VILS_SERIES: ChartSeriesSpec = {
  id: 'totalVilsRef',
  label: '总村民',
  colorVar: 'var(--tlc-total-vils)',
  dash: '5 3',
  marker: 'hollow',
  valueOf: (s) => s.aliveVillagers,
};

export function formatCompactInt(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('en-US');
}

/** 估算 SVG 胶囊文本像素宽（中文字符 ~1.0em，ASCII 字符 ~0.62em，附左右留白）。 */
export function estimateLabelPx(text: string, fontPx = 11, padX = 12): number {
  let w = 0;
  for (const ch of text) {
    w += ch.charCodeAt(0) > 0x7f ? fontPx * 1.02 : fontPx * 0.62;
  }
  return Math.ceil(w + padX);
}

/** 统一有限已到达时代过滤（排除超时未达的 reachAt === 0 与超 tOut 节点）。 */
export function getFiniteAges(v: TimelineView): readonly AgeMark[] {
  return v.ages.filter((a) => a.reachAt > 0 && a.reachAt < v.tOut - 1e-6);
}

/** D4 默认未悬停里程碑快照：优先到达目标时代，超时或未达时代则兜底终点快照。 */
export function resolveDefaultCursor(v: TimelineView, series: TimelineSeriesTrace): { readonly sec: number; readonly badgeZh: string } {
  const finiteAges = getFiniteAges(v).filter((a) => a.reachAt <= series.endSec + 1e-6);
  const hasTimeout = v.timeout || Number.isFinite(v.tOut);
  // 优先落位最后到达的有限时代（如不列颠 house=0 已到封建后再卡人口超时，读数条同时通过 isTimeout 提示超时截断）；纯超时或无已达时代再回落终点
  if (!v.timeout && finiteAges.length > 0) {
    const targetAge = finiteAges[finiteAges.length - 1]!;
    return { sec: targetAge.reachAt, badgeZh: `默认 · 到达${targetAge.nameZh}` };
  }
  if (hasTimeout) return { sec: series.endSec, badgeZh: '默认 · 超时截断终点' };
  return { sec: series.endSec, badgeZh: '默认 · 终点快照' };
}

/** 当调用方传入未附带 timelineSeries 的合成 BuildTimeline 时，由 steps 安全构造有限降级轨迹。 */
export function fallbackTimelineSeriesFromSteps(tl: BuildTimeline, v: TimelineView): TimelineSeriesTrace {
  const endSec = Math.max(60, Math.round(v.end * 10) / 10);
  const ageAt = (t: number): 1 | 2 | 3 | 4 => {
    let cur: 1 | 2 | 3 | 4 = 1;
    for (const a of tl.ageUps) {
      if (a.reachAt > 0 && a.reachAt <= t + 1e-6) {
        if (a.age === 'imperial') cur = 4;
        else if (a.age === 'castle' && cur < 3) cur = 3;
        else if (a.age === 'feudal' && cur < 2) cur = 2;
      }
    }
    return cur;
  };
  const steps = [...tl.steps].sort((a, b) => a.startAt - b.startAt || a.index - b.index);
  const samples: TimelineSeriesSample[] = [];
  const pushFrom = (atSec: number, st: BuildTimeline['steps'][number] | undefined) => {
    const vil = st?.villagers ?? { food: 0, wood: 0, gold: 0, stone: 0, build: 0, idle: 0 };
    const alive = vil.food + vil.wood + vil.gold + vil.stone + vil.build + vil.idle;
    const stock = st?.stock ?? { food: 0, wood: 0, gold: 0, stone: 0 };
    const frame: TimelineSeriesSample = {
      atSec: Math.round(atSec * 10) / 10,
      reachedAge: ageAt(atSec),
      activeTcCount: 1,
      aliveVillagers: alive,
      villagers: { food: vil.food, wood: vil.wood, gold: vil.gold, stone: vil.stone, build: vil.build, harassed: 0, idle: vil.idle },
      stock: { ...stock },
      cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
      popUsed: st?.pop.used ?? alive + 1,
      popCap: st?.pop.cap ?? Math.max(5, alive + 1),
      combatArmyCount: 0,
      fishingShips: 0,
    };
    const tail = samples[samples.length - 1];
    if (tail && Math.abs(tail.atSec - frame.atSec) <= 1e-9) samples[samples.length - 1] = frame;
    else samples.push(frame);
  };
  pushFrom(0, steps[0]);
  for (const st of steps) {
    if (st.startAt <= endSec + 1e-6) pushFrom(st.startAt, st);
  }
  const last = samples[samples.length - 1]!;
  if (last.atSec < endSec - 1e-6) samples.push({ ...last, atSec: endSec });
  return { endSec, landingEndSec: endSec, samples };
}

export function analyzeSeriesFeatures(samples: readonly TimelineSeriesSample[]): SeriesFeatures {
  let hasStoneVillagers = false;
  let hasNonGathering = false;
  let hasFishingShips = false;
  let hasStoneGathered = false;
  let hasMultipleTcs = false;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    if (!hasStoneVillagers && s.villagers.stone > 0) hasStoneVillagers = true;
    if (!hasNonGathering && s.villagers.build + s.villagers.harassed + s.villagers.idle > 0) hasNonGathering = true;
    if (!hasFishingShips && s.fishingShips > 0) hasFishingShips = true;
    if (!hasStoneGathered && s.cumulativeGathered.stone > 1e-6) hasStoneGathered = true;
    if (!hasMultipleTcs && s.activeTcCount > 1) hasMultipleTcs = true;
    if (hasStoneVillagers && hasNonGathering && hasFishingShips && hasStoneGathered && hasMultipleTcs) break;
  }
  return { hasStoneVillagers, hasNonGathering, hasFishingShips, hasStoneGathered, hasMultipleTcs };
}

export function getAvailableSeries(dim: ChartDim, shape: VillagerShape, features: SeriesFeatures): readonly ChartSeriesSpec[] {
  if (dim === 'villagers') {
    const out: ChartSeriesSpec[] = [
      { id: 'food', label: '食物', colorVar: 'var(--tlc-food)', marker: 'circle', valueOf: (s) => s.villagers.food },
      { id: 'wood', label: '木材', colorVar: 'var(--tlc-wood)', marker: 'square', valueOf: (s) => s.villagers.wood },
      { id: 'gold', label: '黄金', colorVar: 'var(--tlc-gold)', marker: 'diamond', valueOf: (s) => s.villagers.gold },
    ];
    if (features.hasStoneVillagers) {
      out.push({ id: 'stone', label: '石料', colorVar: 'var(--tlc-stone)', dash: '4 2', marker: 'triangle', valueOf: (s) => s.villagers.stone });
    }
    if (shape === 'area' && features.hasNonGathering) {
      out.push({
        id: 'nonGather',
        label: '施工/停采/闲置',
        colorVar: 'var(--tlc-non-gather)',
        marker: 'hollow',
        isStackBand: true,
        valueOf: (s) => s.villagers.build + s.villagers.harassed + s.villagers.idle,
      });
    }
    return out;
  }
  if (dim === 'stock') {
    return [
      { id: 'food', label: '食物', colorVar: 'var(--tlc-food)', marker: 'circle', valueOf: (s) => s.stock.food },
      { id: 'wood', label: '木材', colorVar: 'var(--tlc-wood)', marker: 'square', valueOf: (s) => s.stock.wood },
      { id: 'gold', label: '黄金', colorVar: 'var(--tlc-gold)', marker: 'diamond', valueOf: (s) => s.stock.gold },
      { id: 'stone', label: '石料', colorVar: 'var(--tlc-stone)', dash: '4 2', marker: 'triangle', valueOf: (s) => s.stock.stone },
    ];
  }
  if (dim === 'pop') {
    const out: ChartSeriesSpec[] = [
      { id: 'popCap', label: '人口上限', colorVar: 'var(--tlc-pop-cap)', dash: '6 3', marker: 'hollow', valueOf: (s) => s.popCap },
      { id: 'popUsed', label: '总人口', colorVar: 'var(--tlc-pop-used)', marker: 'circle', valueOf: (s) => s.popUsed },
      { id: 'totalVils', label: '总村民', colorVar: 'var(--tlc-pop-vils)', marker: 'square', valueOf: (s) => s.aliveVillagers },
      { id: 'combatArmy', label: '已成军兵力', colorVar: 'var(--tlc-pop-army)', marker: 'diamond', valueOf: (s) => s.combatArmyCount },
    ];
    if (features.hasFishingShips) {
      out.push({ id: 'fish', label: '渔船', colorVar: 'var(--tlc-pop-fish)', dash: '3 3', marker: 'triangle', valueOf: (s) => s.fishingShips });
    }
    return out;
  }
  const out: ChartSeriesSpec[] = [
    { id: 'food', label: '食物', colorVar: 'var(--tlc-food)', marker: 'circle', valueOf: (s) => s.cumulativeGathered.food },
    { id: 'wood', label: '木材', colorVar: 'var(--tlc-wood)', marker: 'square', valueOf: (s) => s.cumulativeGathered.wood },
    { id: 'gold', label: '黄金', colorVar: 'var(--tlc-gold)', marker: 'diamond', valueOf: (s) => s.cumulativeGathered.gold },
  ];
  if (features.hasStoneGathered) {
    out.push({ id: 'stone', label: '石料', colorVar: 'var(--tlc-stone)', dash: '4 2', marker: 'triangle', valueOf: (s) => s.cumulativeGathered.stone });
  }
  return out;
}

const f1 = (n: number) => n.toFixed(1);

/** Step-after 阶梯折线 SVG 路径：恒从首帧延伸至末帧，真实反映离散搬运与转岗阶跃。 */
export function buildStepLinePath(
  samples: readonly TimelineSeriesSample[],
  valueOf: (s: TimelineSeriesSample) => number,
  xOf: (sec: number) => number,
  yOf: (val: number) => number,
): string {
  const n = samples.length;
  if (n === 0) return '';
  const x0 = xOf(samples[0]!.atSec);
  let prevY = yOf(valueOf(samples[0]!));
  const parts: string[] = [`M${f1(x0)} ${f1(prevY)}`];
  for (let i = 1; i < n; i++) {
    const x = xOf(samples[i]!.atSec);
    const y = yOf(valueOf(samples[i]!));
    if (Math.abs(y - prevY) > 0.05) {
      parts.push(`H${f1(x)}V${f1(y)}`);
      prevY = y;
    } else if (i === n - 1) {
      parts.push(`H${f1(x)}`);
    }
  }
  return parts.join('');
}

/** 平滑折线 SVG 路径（累计毛采集专用，与 SandboxMacroTrendSvg 视觉风格统一）。 */
export function buildSmoothLinePath(
  samples: readonly TimelineSeriesSample[],
  valueOf: (s: TimelineSeriesSample) => number,
  xOf: (sec: number) => number,
  yOf: (val: number) => number,
): string {
  const n = samples.length;
  if (n === 0) return '';
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = samples[i]!;
    parts.push(`${i === 0 ? 'M' : 'L'}${f1(xOf(s.atSec))} ${f1(yOf(valueOf(s)))}`);
  }
  return parts.join('');
}

/** 严密闭合的 step-after 堆叠面积路径：全部可见系列自底向上叠加，顶边与总村民线 100% 闭合对齐。 */
export function buildStackedAreaPaths(
  samples: readonly TimelineSeriesSample[],
  seriesList: readonly ChartSeriesSpec[],
  xOf: (sec: number) => number,
  yOf: (val: number) => number,
): readonly StackedBandPath[] {
  const n = samples.length;
  if (n === 0 || seriesList.length === 0) return [];
  const xs = samples.map((s) => xOf(s.atSec));
  let prevTopVals = new Float64Array(n);
  const bands: StackedBandPath[] = [];

  for (let si = 0; si < seriesList.length; si++) {
    const spec = seriesList[si]!;
    const botVals = prevTopVals;
    const topVals = new Float64Array(n);
    for (let i = 0; i < n; i++) topVals[i] = botVals[i]! + Math.max(0, spec.valueOf(samples[i]!));

    const topParts: string[] = [`M${f1(xs[0]!)} ${f1(yOf(topVals[0]!))}`];
    for (let i = 1; i < n; i++) {
      topParts.push(`H${f1(xs[i]!)}V${f1(yOf(topVals[i]!))}`);
    }
    const topLinePath = topParts.join('');

    const areaParts = [...topParts, `L${f1(xs[n - 1]!)} ${f1(yOf(botVals[n - 1]!))}`];
    for (let i = n - 1; i >= 1; i--) {
      areaParts.push(`V${f1(yOf(botVals[i - 1]!))}H${f1(xs[i - 1]!)}`);
    }
    areaParts.push('Z');

    bands.push({
      spec,
      areaPath: areaParts.join(''),
      topLinePath,
      topAt: (index: number) => topVals[index] ?? 0,
    });
    prevTopVals = topVals;
  }
  return bands;
}

/** P2-4：同刻多卡点按 v.top 命中优先或 pickReason 确定性选主卡点。 */
export function findContextBottleneck(v: TimelineView, activeSec: number): Bottleneck | null {
  const hits = v.bottlenecks.filter((b) => activeSec >= b.from - 0.5 && activeSec <= b.to + 0.5);
  if (hits.length === 0) return null;
  if (v.top) {
    const topHit = hits.find((b) => b.from === v.top!.from && b.to === v.top!.to && b.type === v.top!.type && b.step === v.top!.step);
    if (topHit) return topHit;
  }
  return pickReason(hits);
}

/** P2-4：同刻多骚扰窗逐条返回（最多 4 条）。 */
export function findContextHarassWindows(
  windows: readonly HarassmentTimelineWindow[],
  activeSec: number,
): readonly HarassmentTimelineWindow[] {
  return windows.filter((w) => activeSec >= w.from - 0.5 && activeSec <= w.to + 0.5).slice(0, 4);
}

/** 键盘步进时的简洁无障碍读屏播报文本（由 .sr-only aria-live="polite" 消费）。 */
export function formatSrLiveAnnouncement(
  sample: TimelineSeriesSample,
  bn: Bottleneck | null,
  harass: readonly HarassmentTimelineWindow[],
  atSecOverride?: number,
): string {
  const v = sample.villagers;
  const clock = formatSandboxClock(atSecOverride ?? sample.atSec);
  const parts: string[] = [
    clock,
    AGE_FULL_ZH[sample.reachedAge],
    `总 ${sample.aliveVillagers} 民`,
    `食 ${v.food} 木 ${v.wood} 金 ${v.gold}${v.stone > 0 ? ` 石 ${v.stone}` : ''}`,
  ];
  if (v.build > 0) parts.push(`施工 ${v.build}`);
  if (v.harassed > 0) parts.push(`躲TC·转场 ${v.harassed}`);
  if (v.idle > 0) parts.push(`闲置 ${v.idle}`);
  parts.push(`人口 ${sample.popUsed}/${sample.popCap}`);
  if (sample.combatArmyCount > 0) parts.push(`已成军 ${sample.combatArmyCount}`);
  if (bn) parts.push(`当刻卡点 ${bn.label}`);
  if (harass.length > 0) parts.push(`外部骚扰 ${harass.map((w) => w.shortLabelZh).join('、')}`);
  return parts.join('，');
}
