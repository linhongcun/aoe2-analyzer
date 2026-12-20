/** 同类雷达渲染视图模型、环形分段几何与统一真实减号纯格式化（零 UI 依赖）。 */
import { mainAttackType } from './duel';
import { formatHp } from './hpFormat';
import { AGE_SHORT_ZH } from './ratings';
import { fmtTrim, MINUS, toDisplayMinus } from './shared/formatNumbers';
import { buildRadarSegments, polarPoint, type RadarSegment } from './shared/radarGeometry';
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

const CX = 120,
  CY = 112,
  RADIUS = 80;

export { toDisplayMinus };
export type RadarPathSegment = RadarSegment;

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
  readonly isComparable: boolean;
  readonly currentConditionText: string;
  readonly peerConditionText: string;
  readonly conditionHint: string | null;
  readonly conditionHintRest: string | null;
  readonly svgAriaLabel: string;
  readonly liveAnnouncement: string;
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
  readonly cannotTrain?: boolean;
  readonly canAutoFullOnFirstPick?: boolean;
}

const AXIS_META: Readonly<
  Record<PeerStatAxisKey, { readonly label: string; readonly shortLabel: string; readonly unitLabel: string; readonly inRadar: boolean }>
> = {
  dps: { label: '裸 DPS', shortLabel: '裸 DPS', unitLabel: '点/秒', inRadar: true },
  hp: { label: '生命值', shortLabel: '生命', unitLabel: '点', inRadar: true },
  ma: { label: '近战护甲', shortLabel: '近甲', unitLabel: '点', inRadar: true },
  pa: { label: '穿刺护甲', shortLabel: '穿甲', unitLabel: '点', inRadar: true },
  spd: { label: '移动速度', shortLabel: '移速', unitLabel: '格/秒', inRadar: true },
  los: { label: '视野', shortLabel: '视野', unitLabel: '格', inRadar: true },
  atk: { label: '攻击力', shortLabel: '攻击', unitLabel: '点', inRadar: false },
  rng: { label: '射程', shortLabel: '射程', unitLabel: '格', inRadar: false },
};
const MODE_LABELS: Readonly<Record<UnitCoreMode, string>> = { base: '基础属性', 'civ-bonus': '文明加成', 'full-tech': '帝王满科技', custom: '自选科技' };
const PEER_CONDITION_TEXT = '帝王满科技';

function buildCurrentConditionText(
  mode: UnitCoreMode,
  civZh: string | null,
  activeAge: number,
  selectedTechCount: number,
  cannotTrain: boolean,
): string {
  if (cannotTrain) return '基础属性 · 未计文明加成';
  const civDesc = civZh ?? '未指定文明';
  if (mode === 'full-tech') return `${civDesc} · 帝王满科技`;
  if (mode === 'base') return `${civDesc} · 基础属性 · 未计文明加成`;
  const ageDesc = `${AGE_SHORT_ZH[activeAge as 1 | 2 | 3 | 4] ?? String(activeAge)}时代`;
  if (mode === 'civ-bonus') return `${civDesc} · ${ageDesc} · 文明加成 · 已选 0 项`;
  return `${civDesc} · ${ageDesc} · 自选科技 · 已选 ${selectedTechCount} 项`;
}

function buildConditionHintRest(input: {
  isComparable: boolean;
  cannotTrain: boolean;
  canAutoFullOnFirstPick: boolean;
  civZh: string | null;
}): string | null {
  if (input.isComparable) return null;
  if (input.cannotTrain) return '请先切换可用文明。';
  if (input.canAutoFullOnFirstPick) return '选择可训练文明后，将按帝王满科技比较。';
  if (input.civZh) return '切换至「帝王满科技」可查看同类差值。';
  return '选定文明后，可切换至帝王满科技。';
}

const cleanZero = (n: number) => (Object.is(n, -0) || Math.abs(n) <= EPSILON ? 0 : n);
export const fmtTrim4 = (value: number): string => (Number.isFinite(value) ? toDisplayMinus(fmtTrim(cleanZero(value), 4)) : '—');
const formatAxisNumber = (key: PeerStatAxisKey, value: number) => {
  const v = cleanZero(value);
  return toDisplayMinus(key === 'dps' ? fmtFixed2(v) : key === 'hp' ? formatHp(v) : fmtTrim2(v));
};

function formatSignedDiff(key: PeerStatAxisKey, rawDiff: number): string {
  if (!Number.isFinite(rawDiff) || Math.abs(rawDiff) <= EPSILON) return '0';
  const rounded = round2(rawDiff);
  if (rounded === 0) return rawDiff > 0 ? '<+0.01' : `>${MINUS}0.01`;
  const abs = Math.abs(rounded);
  return `${rounded > 0 ? '+' : MINUS}${key === 'dps' ? abs.toFixed(2) : key === 'hp' ? formatHp(abs) : fmtTrim2(abs)}`;
}

/** 格式化相对同类均值变化率，守住未舍入临界不等号防误读（<+25.00% / >−20.00%）、极小非零与负零清理。 */
export function formatPeerPctText(current: number, mean: number, flag: PeerThresholdFlag): string {
  if (!Number.isFinite(current) || !Number.isFinite(mean) || mean <= EPSILON) return '—';
  const diff = current - mean;
  if (Math.abs(diff) <= EPSILON) return '0%';
  const rawPct = (diff / mean) * 100,
    rounded = round2(rawPct);
  if (flag === 'normal' && rounded >= 25) return '<+25.00%';
  if (flag === 'normal' && rounded <= -20) return `>${MINUS}20.00%`;
  if (rounded === 0) return rawPct > 0 ? '<+0.01%' : `>${MINUS}0.01%`;
  return `${rounded > 0 ? '+' : MINUS}${Math.abs(rounded).toFixed(2)}%`;
}

export const radarPointForAxis = (index: number, ratio: number): readonly [number, number] =>
  ratio <= 0 ? [CX, CY] : polarPoint(CX, CY, RADIUS * ratio, index, 6);

export const buildRingRadarSegments = (coords: readonly (readonly [number, number] | null)[]): readonly RadarPathSegment[] => buildRadarSegments(coords);

function buildCell(
  key: PeerStatAxisKey,
  unit: Unit,
  baseVal: number | null,
  curVal: number | null,
  missingReason: string | null,
  preview: UnitCorePreviewResult | null,
  agg: PeerAxisAggregate | null,
  referenceState: 'ready' | 'loading' | 'error' | 'no-table',
  isComparable: boolean,
): PeerStatCellModel {
  const meta = AXIS_META[key];
  const currentNumberText = curVal !== null ? formatAxisNumber(key, curVal) : missingReason ? '不适用' : '未知';
  const rawParts = preview ? (key === 'dps' ? (preview.dps.delta?.parts ?? []) : (preview.grid[key].delta?.parts ?? [])) : [];
  const baseCell = {
    key,
    label: meta.label,
    shortLabel: meta.shortLabel,
    unitLabel: meta.unitLabel,
    inRadar: meta.inRadar,
    currentValue: curVal,
    currentNumberText,
    currentText: curVal !== null ? `${currentNumberText} ${meta.unitLabel}` : currentNumberText,
    currentMissingReason: missingReason,
    baseValue: baseVal,
    baseText: baseVal !== null ? formatAxisNumber(key, baseVal) : null,
    selfDelta: preview && curVal !== null && baseVal !== null ? round2(curVal - baseVal) : null,
    selfDeltaText: preview && curVal !== null && baseVal !== null ? formatSignedDiff(key, curVal - baseVal) : null,
    selfDeltaParts: rawParts.map((part) => ({ ...part, deltaText: toDisplayMinus(part.deltaText) })),
    damageTypeLabel: key === 'atk' && curVal !== null ? mainAttackType(unit) : null,
  };

  if (referenceState !== 'ready' || !agg) {
    return {
      ...baseCell,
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
      canInspectSamples: false,
    };
  }

  const hasNegative = agg.status === 'signed-only' || (agg.minValue !== null && agg.minValue < -EPSILON) || (curVal !== null && curVal < -EPSILON);
  const effectiveStatus: PeerAxisStatus = agg.status === 'ready' && hasNegative ? 'signed-only' : agg.status;
  const hasStats = agg.subjectCount >= 3 && agg.peak !== null && agg.mean !== null;
  const peak = hasStats ? agg.peak : null,
    mean = hasStats ? agg.mean : null;
  const diffFromMean = isComparable && hasStats && curVal !== null && mean !== null ? curVal - mean : null;
  const canComputePct = isComparable && effectiveStatus === 'ready' && curVal !== null && mean !== null && mean > EPSILON;
  const thresholdFlag = isComparable ? evaluatePeerThreshold(curVal, mean, hasNegative, meta.inRadar) : 'none';

  let meanRatio: number | null = null,
    currentRatio: number | null = null,
    exceedsPeak = false;
  if (effectiveStatus === 'ready' && peak !== null && peak > EPSILON && mean !== null) {
    meanRatio = Math.max(0, Math.min(1, mean / peak));
    if (curVal !== null) {
      if (Math.abs(curVal) <= EPSILON) currentRatio = 0;
      else if (curVal > peak + EPSILON) {
        exceedsPeak = isComparable;
        currentRatio = 1;
      } else currentRatio = Math.max(0, curVal / peak);
    }
  }

  return {
    ...baseCell,
    refStatus: effectiveStatus,
    subjectCount: agg.subjectCount,
    comboCount: agg.comboCount,
    peak,
    peakText: peak !== null ? formatAxisNumber(key, peak) : null,
    mean,
    meanText: mean !== null ? toDisplayMinus(fmtTrim2(cleanZero(mean))) : null,
    meanDetailText: mean !== null ? fmtTrim4(mean) : null,
    diffFromMean,
    diffFromMeanText: diffFromMean !== null ? formatSignedDiff(key, diffFromMean) : null,
    pctFromMean: canComputePct ? ((curVal - mean) / mean) * 100 : null,
    pctFromMeanText: canComputePct ? formatPeerPctText(curVal, mean, thresholdFlag) : null,
    thresholdFlag,
    currentRatio,
    meanRatio,
    exceedsPeak,
    canInspectSamples: agg.status !== 'no-table',
  };
}

/** 合成同类雷达渲染视图模型、六轴几何、高低清单与同步无障碍播报。 */
export function buildPeerPortraitViewModel(input: BuildPeerPortraitViewModelInput): PeerPortraitViewModel {
  const {
    unit, baseStats, preview, mode, civZh, activeAge, selectedTechCount, reference, referenceState,
    cannotTrain = false, canAutoFullOnFirstPick = false,
  } = input;
  const isComparable =
    referenceState === 'ready' &&
    Boolean(reference && reference.archetype !== null) &&
    !cannotTrain &&
    Boolean(civZh) &&
    mode === 'full-tech' &&
    Boolean(preview && preview.mode === 'full-tech');
  const currentConditionText = buildCurrentConditionText(mode, civZh, activeAge, selectedTechCount, cannotTrain);
  const conditionHintRest = buildConditionHintRest({ isComparable, cannotTrain, canAutoFullOnFirstPick, civZh });
  const conditionHint = conditionHintRest ? `科技条件不同。${conditionHintRest}` : null;

  const baseSamples = extractRawAxisSamples(unit, baseStats);
  const curSamples = preview ? extractRawAxisSamples(unit, preview.simStats) : baseSamples;
  const cells = PEER_ALL_AXIS_ORDER.map((key) =>
    buildCell(
      key,
      unit,
      baseSamples[key].value,
      curSamples[key].value,
      curSamples[key].missingReason,
      preview,
      referenceState === 'ready' ? (reference?.axes[key] ?? null) : null,
      referenceState,
      isComparable,
    ),
  );
  const cellByKey = Object.fromEntries(cells.map((c) => [c.key, c])) as Record<PeerStatAxisKey, PeerStatCellModel>;
  const radarCells = PEER_RADAR_AXIS_ORDER.map((key) => cellByKey[key]);

  let geometry: PeerRadarSvgGeometry | null = null;
  if (referenceState === 'ready' && reference && reference.archetype !== null) {
    const meanCoords: (readonly [number, number] | null)[] = [],
      currentCoords: (readonly [number, number] | null)[] = [];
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
    const canRenderPolygon = plottableAxisCount >= 3,
      currentClosed = currentCoords.every((pt) => pt !== null);
    geometry = {
      viewBox: '0 0 240 230',
      cx: CX,
      cy: CY,
      radius: RADIUS,
      plottableAxisCount,
      canRenderPolygon,
      currentClosed,
      currentFillable: canRenderPolygon && currentClosed && radarCells.some((c) => (c.currentRatio ?? 0) > EPSILON),
      currentSegments: canRenderPolygon ? buildRingRadarSegments(currentCoords) : [],
      meanSegments: canRenderPolygon ? buildRingRadarSegments(meanCoords) : [],
      points,
    };
  }

  const civDesc = cannotTrain ? '未生效文明' : (civZh ?? '未指定文明'),
    modeDesc = MODE_LABELS[mode],
    archetypeDesc = reference?.archetypeZh ?? '暂无同类对照表';
  const axisSummaries = radarCells
    .map((c) => {
      if ((c.refStatus === 'ready' || c.refStatus === 'signed-only') && c.meanText && c.peakText) {
        const diffPart =
          isComparable && c.diffFromMeanText
            ? `，较同类均值 ${c.diffFromMeanText}${c.pctFromMeanText ? `（${c.pctFromMeanText}）` : ''}`
            : '';
        return `${c.shortLabel} 当前 ${c.currentText}，均值 ${c.meanText}，上限 ${c.peakText}${diffPart}${c.refStatus === 'signed-only' ? (isComparable ? '（含负值，仅看原值与点差）' : '（含负值，不算比例）') : ''}`;
      }
      return `${c.shortLabel} 当前 ${c.currentText}${c.refStatus === 'insufficient-sample' ? `（${c.subjectCount} 个有效单位，不足 3 个，不作比较）` : ''}`;
    })
    .join('；');
  const dpsCell = cellByKey.dps;
  return {
    cells,
    highAxes: isComparable ? radarCells.filter((c) => c.thresholdFlag === 'high') : [],
    lowAxes: isComparable ? radarCells.filter((c) => c.thresholdFlag === 'low') : [],
    geometry,
    isComparable,
    currentConditionText,
    peerConditionText: PEER_CONDITION_TEXT,
    conditionHint,
    conditionHintRest,
    svgAriaLabel: `${unit.zh}同类雷达图（当前 ${currentConditionText}，同类 ${PEER_CONDITION_TEXT}，${archetypeDesc}${!isComparable && referenceState === 'ready' && reference?.archetype ? '，科技条件不同，不显示同类差值' : ''}）：${axisSummaries}`,
    liveAnnouncement: `${unit.zh} · ${civDesc} · ${AGE_SHORT_ZH[activeAge as 1 | 2 | 3 | 4] ?? String(activeAge)}时代 · ${modeDesc} · ${dpsCell.currentValue !== null ? `裸 DPS ${dpsCell.currentNumberText}` : `裸 DPS ${dpsCell.currentMissingReason ?? '不适用'}`} · 生命 ${cellByKey.hp.currentNumberText} · ${selectedTechCount} 项科技 · ${archetypeDesc}`,
  };
}
