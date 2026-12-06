/**
 * A/B 中前期多 TC 宏观交叉反超与趋势点列计算（严格对称、防离散交仓假阳性、零外推，issue 1955）。
 * 严禁任何 React、features/、app/、CORE、eco.ts 或 datEffects.ts 运行时导入。
 */
import type { BuildTimeline, MacroLedgerSample } from './buildSim';
import { extractSandboxSnapshotAt, findMacroSampleAt, netEcoSurplusOf, timelineEndSec, total4Stock } from './sandboxSnapshotCore';

const EPS = 1e-6;
const r1 = (x: number) => Math.round(x * 10) / 10;

export type MacroCrossoverStatus = 'crossed' | 'not_crossed' | 'always_ahead' | 'tied';

export interface MacroCrossoverMetric {
  readonly status: MacroCrossoverStatus;
  /** 扩张方标识（按对称规则判定：终点 TC 数 -> 终点活村民 -> 终点 spentEco 总量；全等时默认 'B'） */
  readonly expansionSide: 'A' | 'B';
  /** 首次严格反超（expansion - baseline > EPS）的精确 0.1s 时刻；非 crossed 时为 null */
  readonly crossoverAtSec: number | null;
  /** 反超前最后一次追平（|diff| <= EPS）的时刻 */
  readonly tieAtSec: number | null;
  /** 扫描起点时刻（有额外 TC 时取扩张方 firstExtraTcStartAt，否则取 max(0, firstDivergenceAt)） */
  readonly scanStartSec: number;
  /** 公共观察终点 min(horizonA, horizonB) */
  readonly commonHorizonSec: number;
  /** 公共终点时刻的 (B - A) 差值（始终保持 B - A 方向，便于交换 A/B 时严格变号） */
  readonly endDeltaBMinusA: number;
}

export interface MacroHorizonChartPoint {
  readonly atSec: number;
  readonly vilsA: number;
  readonly vilsB: number;
  readonly gatheredA: number;
  readonly gatheredB: number;
  readonly netEcoA: number;
  readonly netEcoB: number;
}

export interface MacroHorizonComparison {
  readonly commonHorizonSec: number;
  readonly horizonMismatch: { readonly horizonA: number; readonly horizonB: number; readonly commonHorizonSec: number } | null;
  readonly expansionSide: 'A' | 'B';
  /** 固定对比窗口（默认 [960, 1200, 1500] 中 <= commonHorizonSec 的项，若终点非预设则追加 commonHorizonSec） */
  readonly windowSecs: readonly number[];
  /** 第 1 交叉结论：累计毛采集总量首次反超 */
  readonly grossGathered: MacroCrossoverMetric;
  /** 第 2 交叉结论：扣除扩张投资净回本（cumulativeGathered - spentEco） */
  readonly netEcoPayback: MacroCrossoverMetric;
  /** 轻量 2D 趋势图等距降采样点列（约 60–120 点，含起止点与交叉刻） */
  readonly chartSeries: readonly MacroHorizonChartPoint[];
}

function buildFallbackSamples(tl: BuildTimeline): readonly MacroLedgerSample[] {
  const endSec = timelineEndSec(tl);
  const snap = extractSandboxSnapshotAt(tl, endSec);
  return [
    {
      atSec: endSec,
      reachedAge: snap.reachedAge,
      activeTcCount: snap.activeTcCount,
      aliveVillagers: snap.villagers.alive,
      startVillagers: snap.villagers.start,
      paidVillagers: snap.villagers.paid,
      bonusVillagers: snap.villagers.bonus,
      byTask: snap.villagers.byTask,
      cumulativeGathered: snap.economy.cumulativeGathered,
      stock: snap.economy.stock,
      spentEco: snap.economy.spentEco,
      spentMilitary: snap.economy.spentMilitary,
      marketNet: snap.economy.marketNet,
    },
  ];
}

function buildMergedGrid(samplesA: readonly MacroLedgerSample[], samplesB: readonly MacroLedgerSample[], minSec: number, maxSec: number): number[] {
  const raw: number[] = [minSec, maxSec];
  for (let i = 0; i < samplesA.length; i++) {
    const t = samplesA[i]!.atSec;
    if (t >= minSec - EPS && t <= maxSec + EPS) raw.push(t);
  }
  for (let i = 0; i < samplesB.length; i++) {
    const t = samplesB[i]!.atSec;
    if (t >= minSec - EPS && t <= maxSec + EPS) raw.push(t);
  }
  raw.sort((a, b) => a - b);
  const grid: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i]!;
    if (grid.length === 0 || cur - grid[grid.length - 1]! > EPS) grid.push(cur);
  }
  return grid;
}

function scanCrossoverMetric(input: {
  readonly samplesA: readonly MacroLedgerSample[];
  readonly samplesB: readonly MacroLedgerSample[];
  readonly expansionSide: 'A' | 'B';
  readonly asymmetricBase: boolean;
  readonly extraTcStartSec: number | null;
  readonly commonHorizonSec: number;
  readonly metricOf: (s: MacroLedgerSample) => number;
}): MacroCrossoverMetric {
  const { samplesA, samplesB, asymmetricBase, extraTcStartSec, commonHorizonSec, metricOf } = input;
  const fullGrid = buildMergedGrid(samplesA, samplesB, 0, commonHorizonSec);

  let firstDivAt: number | null = null;
  for (let i = 0; i < fullGrid.length; i++) {
    const t = fullGrid[i]!;
    const vA = metricOf(findMacroSampleAt(samplesA, t)!);
    const vB = metricOf(findMacroSampleAt(samplesB, t)!);
    if (Math.abs(vB - vA) > EPS) {
      firstDivAt = t;
      break;
    }
  }

  const endA = metricOf(findMacroSampleAt(samplesA, commonHorizonSec)!);
  const endB = metricOf(findMacroSampleAt(samplesB, commonHorizonSec)!);
  const endDeltaBMinusA = endB - endA;

  if (firstDivAt === null) {
    return {
      status: 'tied',
      expansionSide: asymmetricBase ? input.expansionSide : 'B',
      crossoverAtSec: null,
      tieAtSec: null,
      scanStartSec: extraTcStartSec !== null ? Math.min(commonHorizonSec, extraTcStartSec) : 0,
      commonHorizonSec,
      endDeltaBMinusA: 0,
    };
  }

  const metricExpansion: 'A' | 'B' = asymmetricBase ? input.expansionSide : endDeltaBMinusA >= -EPS ? 'B' : 'A';
  const scanStartSec = extraTcStartSec !== null ? Math.min(commonHorizonSec, extraTcStartSec) : Math.max(0, firstDivAt);
  const diffAt = (t: number) => {
    const vA = metricOf(findMacroSampleAt(samplesA, t)!);
    const vB = metricOf(findMacroSampleAt(samplesB, t)!);
    return metricExpansion === 'B' ? vB - vA : vA - vB;
  };

  if (diffAt(commonHorizonSec) <= EPS) {
    return {
      status: 'not_crossed',
      expansionSide: metricExpansion,
      crossoverAtSec: null,
      tieAtSec: null,
      scanStartSec,
      commonHorizonSec,
      endDeltaBMinusA,
    };
  }

  const grid = buildMergedGrid(samplesA, samplesB, scanStartSec, commonHorizonSec);
  let lastNonPosIdx = -1;
  for (let i = grid.length - 1; i >= 0; i--) {
    if (diffAt(grid[i]!) <= EPS) {
      lastNonPosIdx = i;
      break;
    }
  }

  if (lastNonPosIdx < 0) {
    return {
      status: 'always_ahead',
      expansionSide: metricExpansion,
      crossoverAtSec: null,
      tieAtSec: null,
      scanStartSec,
      commonHorizonSec,
      endDeltaBMinusA,
    };
  }

  const lastNonPosSec = grid[lastNonPosIdx]!;
  const firstAheadSec = grid[lastNonPosIdx + 1] ?? commonHorizonSec;
  const tieAtSec = Math.abs(diffAt(lastNonPosSec)) <= EPS ? lastNonPosSec : null;

  return {
    status: 'crossed',
    expansionSide: metricExpansion,
    crossoverAtSec: firstAheadSec,
    tieAtSec,
    scanStartSec,
    commonHorizonSec,
    endDeltaBMinusA,
  };
}

/** A/B 中前期多 TC 宏观交叉反超与趋势点列计算（严格对称、防离散交仓假阳性、零外推）。 */
export function compareSandboxMacroHorizon(
  tlA: BuildTimeline,
  tlB: BuildTimeline,
  options?: { readonly presetWindowsSec?: readonly number[] },
): MacroHorizonComparison {
  const samplesA = tlA.macroTrace?.samples.length ? tlA.macroTrace.samples : buildFallbackSamples(tlA);
  const samplesB = tlB.macroTrace?.samples.length ? tlB.macroTrace.samples : buildFallbackSamples(tlB);
  const horizonA = tlA.macroTrace?.horizonSec ?? timelineEndSec(tlA);
  const horizonB = tlB.macroTrace?.horizonSec ?? timelineEndSec(tlB);
  const commonHorizonSec = r1(Math.min(horizonA, horizonB));
  const horizonMismatch = Math.abs(horizonA - horizonB) > EPS ? { horizonA, horizonB, commonHorizonSec } : null;

  const endA = findMacroSampleAt(samplesA, commonHorizonSec)!;
  const endB = findMacroSampleAt(samplesB, commonHorizonSec)!;

  let expansionSide: 'A' | 'B' = 'B';
  let asymmetricBase = false;
  if (endA.activeTcCount !== endB.activeTcCount) {
    expansionSide = endA.activeTcCount > endB.activeTcCount ? 'A' : 'B';
    asymmetricBase = true;
  } else if (endA.aliveVillagers !== endB.aliveVillagers) {
    expansionSide = endA.aliveVillagers > endB.aliveVillagers ? 'A' : 'B';
    asymmetricBase = true;
  } else if (Math.abs(total4Stock(endA.spentEco) - total4Stock(endB.spentEco)) > EPS) {
    expansionSide = total4Stock(endA.spentEco) > total4Stock(endB.spentEco) ? 'A' : 'B';
    asymmetricBase = true;
  }

  const expTrace = expansionSide === 'A' ? tlA.macroTrace : tlB.macroTrace;
  const extraTcStartSec = asymmetricBase ? (expTrace?.firstExtraTcStartAt ?? null) : null;

  const grossGathered = scanCrossoverMetric({
    samplesA,
    samplesB,
    expansionSide,
    asymmetricBase,
    extraTcStartSec,
    commonHorizonSec,
    metricOf: (s) => total4Stock(s.cumulativeGathered),
  });
  const netEcoPayback = scanCrossoverMetric({
    samplesA,
    samplesB,
    expansionSide,
    asymmetricBase,
    extraTcStartSec,
    commonHorizonSec,
    metricOf: netEcoSurplusOf,
  });

  const resolvedExpansionSide = asymmetricBase ? expansionSide : grossGathered.expansionSide;

  const presets = options?.presetWindowsSec ?? [960, 1200, 1500];
  const windowSecs = presets.filter((w) => w <= commonHorizonSec + EPS);
  if (commonHorizonSec > EPS && !windowSecs.some((w) => Math.abs(w - commonHorizonSec) <= EPS)) {
    windowSecs.push(commonHorizonSec);
  }
  windowSecs.sort((a, b) => a - b);

  const stepSec = Math.max(10, Math.ceil(commonHorizonSec / 90));
  const chartTimes = new Set<number>([0, commonHorizonSec]);
  for (let t = 0; t <= commonHorizonSec; t += stepSec) chartTimes.add(r1(t));
  for (const w of windowSecs) chartTimes.add(r1(w));
  if (grossGathered.crossoverAtSec !== null) chartTimes.add(grossGathered.crossoverAtSec);
  if (netEcoPayback.crossoverAtSec !== null) chartTimes.add(netEcoPayback.crossoverAtSec);
  const sortedChartTimes = [...chartTimes].filter((t) => t >= 0 && t <= commonHorizonSec + EPS).sort((a, b) => a - b);

  const chartSeries: MacroHorizonChartPoint[] = sortedChartTimes.map((atSec) => {
    const sA = findMacroSampleAt(samplesA, atSec)!;
    const sB = findMacroSampleAt(samplesB, atSec)!;
    return {
      atSec,
      vilsA: sA.aliveVillagers,
      vilsB: sB.aliveVillagers,
      gatheredA: Math.round(total4Stock(sA.cumulativeGathered)),
      gatheredB: Math.round(total4Stock(sB.cumulativeGathered)),
      netEcoA: Math.round(netEcoSurplusOf(sA)),
      netEcoB: Math.round(netEcoSurplusOf(sB)),
    };
  });

  return {
    commonHorizonSec,
    horizonMismatch,
    expansionSide: resolvedExpansionSide,
    windowSecs,
    grossGathered,
    netEcoPayback,
    chartSeries,
  };
}
