/** 同类雷达渲染视图模型、环形分段几何与统一真实减号纯格式化（零 UI 依赖）。 */
import { mainAttackType } from './duel';
import { formatHp } from './hpFormat';
import { AGE_SHORT_ZH } from './ratings';
import type { StatSet, Unit } from './types';
import { EPSILON, fmtFixed2, fmtTrim2, round2, type UnitCoreDeltaPart } from './unitCoreDelta';
import type { UnitCoreMode, UnitCorePreviewResult } from './unitCorePreview';
import {
  evaluatePeerThreshold,
  extractRawAxisSamples,
  PEER_ALL_AXIS_ORDER,
  PEER_RADAR_AXIS_ORDER,
  type PeerAxisAggregate,
  type PeerAxisStatus,
  type PeerRadarAxisKey,
  type PeerRadarReferenceModel,
  type PeerStatAxisKey,
  type PeerThresholdFlag,
} from './unitPeerRadar';

const MINUS = '\u2212';
const CX = 120;
const CY = 112;
const RADIUS = 80;

export interface RadarPathSegment {
  readonly axisIndices: readonly number[];
  readonly d: string;
  readonly closed: boolean;
}

export interface PeerRadarVertex {
  readonly key: PeerRadarAxisKey;
  readonly index: number;
  readonly currentPoint: readonly [number, number] | null;
  readonly meanPoint: readonly [number, number] | null;
  readonly exceedsPeak: boolean;
  readonly isZero: boolean;
}

export interface PeerStatCellModel {
  readonly key: PeerStatAxisKey;
  readonly label: string;
  readonly shortLabel: string;
  readonly unitLabel: string;
  readonly inRadar: boolean;
  readonly currentValue: number | null;
  readonly currentNumberText: string;
  readonly currentText: string;
  readonly currentMissingReason: string | null;
  readonly baseValue: number | null;
  readonly baseText: string | null;
  readonly selfDelta: number | null;
  readonly selfDeltaText: string | null;
  readonly selfDeltaParts: readonly UnitCoreDeltaPart[];
  readonly refStatus: PeerAxisStatus | 'loading' | 'error';
  readonly subjectCount: number;
  readonly comboCount: number;
  readonly peak: number | null;
  readonly peakText: string | null;
  readonly mean: number | null;
  readonly meanText: string | null;
  readonly meanDetailText: string | null;
  readonly diffFromMean: number | null;
  readonly diffFromMeanText: string | null;
  readonly pctFromMean: number | null;
  readonly pctFromMeanText: string | null;
  readonly thresholdFlag: PeerThresholdFlag;
  readonly currentRatio: number | null;
  readonly meanRatio: number | null;
  readonly exceedsPeak: boolean;
  readonly damageTypeLabel: string | null;
  readonly canInspectSamples: boolean;
}

export interface PeerRadarSvgGeometry {
  readonly viewBox: '0 0 240 230';
  readonly cx: 120;
  readonly cy: 112;
  readonly radius: 80;
  readonly plottableAxisCount: number;
  readonly canRenderPolygon: boolean;
  readonly currentClosed: boolean;
  readonly currentFillable: boolean;
  readonly currentSegments: readonly RadarPathSegment[];
  readonly meanSegments: readonly RadarPathSegment[];
  readonly points: readonly PeerRadarVertex[];
}

export interface PeerPortraitViewModel {
  readonly cells: readonly PeerStatCellModel[];
  readonly highAxes: readonly PeerStatCellModel[];
  readonly lowAxes: readonly PeerStatCellModel[];
  readonly geometry: PeerRadarSvgGeometry | null;
  readonly svgAriaLabel: string;
  readonly liveAnnouncement: string;
}

interface AxisMeta {
  readonly label: string;
  readonly shortLabel: string;
  readonly unitLabel: string;
  readonly inRadar: boolean;
}

const AXIS_META: Readonly<Record<PeerStatAxisKey, AxisMeta>> = {
  dps: { label: '裸 DPS', shortLabel: '裸 DPS', unitLabel: '点/秒', inRadar: true },
  hp: { label: '生命值', shortLabel: '生命', unitLabel: '点', inRadar: true },
  ma: { label: '近战护甲', shortLabel: '近甲', unitLabel: '点', inRadar: true },
  pa: { label: '穿刺护甲', shortLabel: '穿甲', unitLabel: '点', inRadar: true },
  spd: { label: '移动速度', shortLabel: '移速', unitLabel: '格/秒', inRadar: true },
  los: { label: '视野', shortLabel: '视野', unitLabel: '格', inRadar: true },
  atk: { label: '攻击力', shortLabel: '攻击', unitLabel: '点', inRadar: false },
  rng: { label: '射程', shortLabel: '射程', unitLabel: '格', inRadar: false },
};

const MODE_LABELS: Readonly<Record<UnitCoreMode, string>> = {
  base: '基础属性',
  'civ-bonus': '文明加成',
  'full-tech': '帝王满科技',
  custom: '自选科技',
};

function cleanZero(n: number): number {
  return Object.is(n, -0) || Math.abs(n) <= EPSILON ? 0 : n;
}

export function toDisplayMinus(text: string): string {
  const normalized = text.replace(/-/g, MINUS);
  if (normalized === `${MINUS}0` || normalized === `${MINUS}0.00` || normalized === `${MINUS}0.00%`) {
    return normalized.slice(1);
  }
  return normalized;
}

export function fmtTrim4(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const v = Number(value.toFixed(4));
  return toDisplayMinus(String(cleanZero(v)));
}

function formatAxisNumber(key: PeerStatAxisKey, value: number): string {
  const v = cleanZero(value);
  if (key === 'dps') return toDisplayMinus(fmtFixed2(v));
  if (key === 'hp') return toDisplayMinus(formatHp(v));
  return toDisplayMinus(fmtTrim2(v));
}

function formatSignedDiff(key: PeerStatAxisKey, rawDiff: number): string {
  if (!Number.isFinite(rawDiff) || Math.abs(rawDiff) <= EPSILON) return '0';
  const rounded = round2(rawDiff);
  if (rounded === 0) return rawDiff > 0 ? '<+0.01' : `>${MINUS}0.01`;
  const abs = Math.abs(rounded);
  const body = key === 'dps' ? abs.toFixed(2) : key === 'hp' ? formatHp(abs) : fmtTrim2(abs);
  return `${rounded > 0 ? '+' : MINUS}${body}`;
}

/** 格式化相对同类均值变化率，守住未舍入临界不等号防误读（<+25.00% / >−20.00%）、极小非零与负零清理。 */
export function formatPeerPctText(current: number, mean: number, flag: PeerThresholdFlag): string {
  if (!Number.isFinite(current) || !Number.isFinite(mean) || mean <= EPSILON) return '—';
  const diff = current - mean;
  if (Math.abs(diff) <= EPSILON) return '0%';
  const rawPct = (diff / mean) * 100;
  const rounded = round2(rawPct);
  if (flag === 'normal' && rounded >= 25) return '<+25.00%';
  if (flag === 'normal' && rounded <= -20) return `>${MINUS}20.00%`;
  if (rounded === 0) return rawPct > 0 ? '<+0.01%' : `>${MINUS}0.01%`;
  const absText = Math.abs(rounded).toFixed(2);
  return `${rounded > 0 ? '+' : MINUS}${absText}%`;
}

function fmtCoord(n: number): number {
  const v = Number(n.toFixed(2));
  return Object.is(v, -0) ? 0 : v;
}

export function radarPointForAxis(index: number, ratio: number): readonly [number, number] {
  if (ratio <= 0) return [CX, CY];
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / 6;
  return [fmtCoord(CX + Math.cos(angle) * RADIUS * ratio), fmtCoord(CY + Math.sin(angle) * RADIUS * ratio)];
}

/** 环形扫描生成六轴雷达路径段：全 6 轴输出带 Z 闭环，有缺轴从首缺口后顺时针扫描闭合 5->0 环绕边并跳过长度 1 孤立点。 */
export function buildRingRadarSegments(coords: readonly (readonly [number, number] | null)[]): readonly RadarPathSegment[] {
  const len = coords.length;
  if (len === 0) return [];
  const firstGap = coords.findIndex((pt) => pt === null);
  if (firstGap === -1) {
    const axisIndices = coords.map((_, i) => i);
    const d = coords.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${fmtCoord(pt![0])} ${fmtCoord(pt![1])}`).join(' ') + ' Z';
    return [{ axisIndices, d, closed: true }];
  }
  const segments: RadarPathSegment[] = [];
  let run: number[] = [];
  const flush = () => {
    if (run.length >= 2) {
      const d = run
        .map((idx, pos) => {
          const pt = coords[idx]!;
          return `${pos === 0 ? 'M' : 'L'} ${fmtCoord(pt[0])} ${fmtCoord(pt[1])}`;
        })
        .join(' ');
      segments.push({ axisIndices: [...run], d, closed: false });
    }
    run = [];
  };
  for (let step = 1; step <= len; step++) {
    const idx = (firstGap + step) % len;
    if (coords[idx] !== null) run.push(idx);
    else flush();
  }
  flush();
  return segments;
}

export interface BuildPeerPortraitViewModelInput {
  readonly unit: Unit;
  readonly baseStats: StatSet;
  readonly preview: UnitCorePreviewResult | null;
  readonly mode: UnitCoreMode;
  readonly civZh: string | null;
  readonly activeAge: number;
  readonly selectedTechCount: number;
  readonly reference: PeerRadarReferenceModel | null;
  readonly referenceState: 'ready' | 'loading' | 'error' | 'no-table';
}

function currentPartsFor(key: PeerStatAxisKey, preview: UnitCorePreviewResult | null): readonly UnitCoreDeltaPart[] {
  if (!preview) return [];
  const rawParts = key === 'dps' ? (preview.dps.delta?.parts ?? []) : (preview.grid[key].delta?.parts ?? []);
  return rawParts.map((part) => ({ ...part, deltaText: toDisplayMinus(part.deltaText) }));
}

function buildCell(
  key: PeerStatAxisKey,
  unit: Unit,
  baseVal: number | null,
  curVal: number | null,
  missingReason: string | null,
  preview: UnitCorePreviewResult | null,
  agg: PeerAxisAggregate | null,
  referenceState: 'ready' | 'loading' | 'error' | 'no-table',
): PeerStatCellModel {
  const meta = AXIS_META[key];
  const currentNumberText = curVal !== null ? formatAxisNumber(key, curVal) : missingReason ? '不适用' : '未知';
  const currentText = curVal !== null ? `${currentNumberText} ${meta.unitLabel}` : currentNumberText;
  const baseText = baseVal !== null ? formatAxisNumber(key, baseVal) : null;
  const selfDelta = preview && curVal !== null && baseVal !== null ? round2(curVal - baseVal) : null;
  const selfDeltaText = preview && curVal !== null && baseVal !== null ? formatSignedDiff(key, curVal - baseVal) : null;
  const selfDeltaParts = currentPartsFor(key, preview);
  const damageTypeLabel = key === 'atk' && curVal !== null ? mainAttackType(unit) : null;

  if (referenceState === 'loading' || referenceState === 'error' || referenceState === 'no-table' || !agg) {
    return {
      key,
      label: meta.label,
      shortLabel: meta.shortLabel,
      unitLabel: meta.unitLabel,
      inRadar: meta.inRadar,
      currentValue: curVal,
      currentNumberText,
      currentText,
      currentMissingReason: missingReason,
      baseValue: baseVal,
      baseText,
      selfDelta,
      selfDeltaText,
      selfDeltaParts,
      refStatus: referenceState === 'ready' ? 'no-table' : referenceState,
      subjectCount: 0,
      comboCount: 0,
      peak: null,
      peakText: null,
      mean: null,
      meanText: null,
      meanDetailText: null,
      diffFromMean: null,
      diffFromMeanText: null,
      pctFromMean: null,
      pctFromMeanText: null,
      thresholdFlag: 'none',
      currentRatio: null,
      meanRatio: null,
      exceedsPeak: false,
      damageTypeLabel,
      canInspectSamples: false,
    };
  }

  const hasNegRef = agg.status === 'signed-only' || (agg.minValue !== null && agg.minValue < -EPSILON);
  const hasNegCur = curVal !== null && curVal < -EPSILON;
  const hasNegative = hasNegRef || hasNegCur;
  const effectiveStatus: PeerAxisStatus = agg.status === 'ready' && hasNegative ? 'signed-only' : agg.status;
  const hasStats = agg.subjectCount >= 3 && agg.peak !== null && agg.mean !== null;

  const peak = hasStats ? agg.peak : null;
  const mean = hasStats ? agg.mean : null;
  const peakText = peak !== null ? formatAxisNumber(key, peak) : null;
  const meanText = mean !== null ? toDisplayMinus(fmtTrim2(cleanZero(mean))) : null;
  const meanDetailText = mean !== null ? fmtTrim4(mean) : null;

  const diffFromMean = hasStats && curVal !== null && mean !== null ? curVal - mean : null;
  const diffFromMeanText = diffFromMean !== null ? formatSignedDiff(key, diffFromMean) : null;

  const canComputePct = effectiveStatus === 'ready' && curVal !== null && mean !== null && mean > EPSILON;
  const thresholdFlag = evaluatePeerThreshold(curVal, mean, hasNegative, meta.inRadar);
  const pctFromMean = canComputePct ? ((curVal - mean) / mean) * 100 : null;
  const pctFromMeanText = canComputePct ? formatPeerPctText(curVal, mean, thresholdFlag) : null;

  let meanRatio: number | null = null;
  let currentRatio: number | null = null;
  let exceedsPeak = false;

  if (effectiveStatus === 'ready' && peak !== null && peak > EPSILON && mean !== null) {
    meanRatio = Math.max(0, Math.min(1, mean / peak));
    if (curVal !== null) {
      if (Math.abs(curVal) <= EPSILON) {
        currentRatio = 0;
      } else if (curVal > peak + EPSILON) {
        exceedsPeak = true;
        currentRatio = 1;
      } else {
        currentRatio = Math.max(0, curVal / peak);
      }
    }
  }

  return {
    key,
    label: meta.label,
    shortLabel: meta.shortLabel,
    unitLabel: meta.unitLabel,
    inRadar: meta.inRadar,
    currentValue: curVal,
    currentNumberText,
    currentText,
    currentMissingReason: missingReason,
    baseValue: baseVal,
    baseText,
    selfDelta,
    selfDeltaText,
    selfDeltaParts,
    refStatus: effectiveStatus,
    subjectCount: agg.subjectCount,
    comboCount: agg.comboCount,
    peak,
    peakText,
    mean,
    meanText,
    meanDetailText,
    diffFromMean,
    diffFromMeanText,
    pctFromMean,
    pctFromMeanText,
    thresholdFlag,
    currentRatio,
    meanRatio,
    exceedsPeak,
    damageTypeLabel,
    canInspectSamples: agg.status !== 'no-table',
  };
}

/** 合成同类雷达渲染视图模型、六轴几何、高低清单与同步无障碍播报。 */
export function buildPeerPortraitViewModel(input: BuildPeerPortraitViewModelInput): PeerPortraitViewModel {
  const { unit, baseStats, preview, mode, civZh, activeAge, selectedTechCount, reference, referenceState } = input;
  const baseSamples = extractRawAxisSamples(unit, baseStats);
  const curSamples = preview ? extractRawAxisSamples(unit, preview.simStats) : baseSamples;

  const cells: PeerStatCellModel[] = PEER_ALL_AXIS_ORDER.map((key) => {
    const agg = reference && referenceState === 'ready' ? reference.axes[key] : null;
    return buildCell(key, unit, baseSamples[key].value, curSamples[key].value, curSamples[key].missingReason, preview, agg, referenceState);
  });

  const cellByKey = Object.fromEntries(cells.map((c) => [c.key, c])) as Record<PeerStatAxisKey, PeerStatCellModel>;
  const radarCells = PEER_RADAR_AXIS_ORDER.map((key) => cellByKey[key]);
  const highAxes = radarCells.filter((cell) => cell.thresholdFlag === 'high');
  const lowAxes = radarCells.filter((cell) => cell.thresholdFlag === 'low');

  let geometry: PeerRadarSvgGeometry | null = null;
  if (referenceState === 'ready' && reference && reference.archetype !== null) {
    const meanCoords: (readonly [number, number] | null)[] = [];
    const currentCoords: (readonly [number, number] | null)[] = [];
    const points: PeerRadarVertex[] = [];
    let plottableAxisCount = 0;

    radarCells.forEach((cell, index) => {
      const meanPlottable = cell.refStatus === 'ready' && cell.meanRatio !== null;
      const curPlottable = meanPlottable && cell.currentValue !== null && cell.currentRatio !== null;
      if (meanPlottable) plottableAxisCount += 1;

      const meanPoint = meanPlottable ? radarPointForAxis(index, cell.meanRatio!) : null;
      const currentPoint = curPlottable ? radarPointForAxis(index, cell.currentRatio!) : null;
      meanCoords.push(meanPoint);
      currentCoords.push(currentPoint);
      points.push({
        key: cell.key as PeerRadarAxisKey,
        index,
        currentPoint,
        meanPoint,
        exceedsPeak: cell.exceedsPeak,
        isZero: curPlottable && cell.currentRatio === 0,
      });
    });

    const canRenderPolygon = plottableAxisCount >= 3;
    const meanSegments = canRenderPolygon ? buildRingRadarSegments(meanCoords) : [];
    const currentSegments = canRenderPolygon ? buildRingRadarSegments(currentCoords) : [];
    const currentClosed = currentCoords.every((pt) => pt !== null);
    const currentFillable = canRenderPolygon && currentClosed && radarCells.some((c) => (c.currentRatio ?? 0) > EPSILON);

    geometry = {
      viewBox: '0 0 240 230',
      cx: CX,
      cy: CY,
      radius: RADIUS,
      plottableAxisCount,
      canRenderPolygon,
      currentClosed,
      currentFillable,
      currentSegments,
      meanSegments,
      points,
    };
  }

  const civDesc = civZh ?? '未指定文明';
  const modeDesc = MODE_LABELS[mode];
  const archetypeDesc = reference?.archetypeZh ?? '暂无同类对照表';
  const axisSummaries = radarCells
    .map((cell) => {
      if (cell.refStatus === 'ready' && cell.meanText && cell.peakText) {
        return `${cell.shortLabel} 当前 ${cell.currentText}，均值 ${cell.meanText}，上限 ${cell.peakText}`;
      }
      if (cell.refStatus === 'signed-only' && cell.meanText && cell.peakText) {
        return `${cell.shortLabel} 当前 ${cell.currentText}，均值 ${cell.meanText}，上限 ${cell.peakText}（含负值断开）`;
      }
      if (cell.refStatus === 'insufficient-sample') {
        return `${cell.shortLabel} 当前 ${cell.currentText}（有效单位不足 3 个）`;
      }
      return `${cell.shortLabel} 当前 ${cell.currentText}`;
    })
    .join('；');

  const svgAriaLabel = `${unit.zh}同类雷达图（${civDesc}，${modeDesc}，${archetypeDesc}）：${axisSummaries}`;
  const dpsCell = cellByKey.dps;
  const hpCell = cellByKey.hp;
  const ageDesc = AGE_SHORT_ZH[activeAge as 1 | 2 | 3 | 4] ?? String(activeAge);
  const dpsPhrase = dpsCell.currentValue !== null ? `裸 DPS ${dpsCell.currentNumberText}` : `裸 DPS ${dpsCell.currentMissingReason ?? '不适用'}`;
  const liveAnnouncement = `${unit.zh} · ${civDesc} · ${ageDesc}时代 · ${modeDesc} · ${dpsPhrase} · 生命 ${hpCell.currentNumberText} · ${selectedTechCount} 项科技 · ${archetypeDesc}`;

  return {
    cells,
    highAxes,
    lowAxes,
    geometry,
    svgAriaLabel,
    liveAnnouncement,
  };
}
