/** 同类雷达逐轴帝王满科技聚合引擎：主体去重、先文明平均再单位等权、全并列峰值与未舍入阈值判定。 */
import { civByEn } from '../data';
import type { SimContext } from './simulator';
import type { StatSet, Tech, Trees, Unit } from './types';
import { buildUnitCorePreview, EPSILON } from './unitCorePreview';
import type { PeerColumn, PeerComparisonResult, UnitPeerArchetype } from './unitPeers';
import { DUPLICATE_TO_CANONICAL } from './unitPeersCatalog';
import { unitHasAttack } from './unitPortrait';

export type PeerRadarAxisKey = 'dps' | 'hp' | 'ma' | 'pa' | 'spd' | 'los';
export type PeerStatAxisKey = PeerRadarAxisKey | 'atk' | 'rng';

export const PEER_RADAR_AXIS_ORDER: readonly PeerRadarAxisKey[] = ['dps', 'hp', 'ma', 'pa', 'spd', 'los'];
export const PEER_ALL_AXIS_ORDER: readonly PeerStatAxisKey[] = ['dps', 'hp', 'ma', 'pa', 'spd', 'los', 'atk', 'rng'];
const RADAR_AXIS_SET: ReadonlySet<PeerStatAxisKey> = new Set(PEER_RADAR_AXIS_ORDER);

export interface PeerDedupColumn {
  readonly column: PeerColumn;
  readonly canonicalOwnerId: number;
  readonly included: boolean;
  readonly excludedReason: 'same-owner-other-form' | null;
}

export interface PeerAxisCivSample {
  readonly civ: string;
  readonly civZh: string;
  readonly value: number;
}

export interface PeerAxisSubjectStat {
  readonly column: PeerColumn;
  readonly canonicalOwnerId: number;
  readonly isCurrent: boolean;
  readonly validCount: number;
  readonly totalCivs: number;
  readonly unitMean: number | null;
  readonly civSamples: readonly PeerAxisCivSample[];
  readonly excludedCount: number;
  readonly excludedReason: string | null;
}

export interface PeerPeakHolder {
  readonly unitId: number;
  readonly unitZh: string;
  readonly isSubform: boolean;
  readonly civ: string;
  readonly civZh: string;
  readonly value: number;
}

export type PeerAxisStatus = 'ready' | 'all-zero' | 'signed-only' | 'insufficient-sample' | 'no-table';
export type PeerThresholdFlag = 'high' | 'low' | 'normal' | 'none';

export interface PeerAxisAggregate {
  readonly key: PeerStatAxisKey;
  readonly inRadar: boolean;
  readonly status: PeerAxisStatus;
  readonly subjectCount: number;
  readonly comboCount: number;
  readonly currentIncluded: boolean;
  readonly subjects: readonly PeerAxisSubjectStat[];
  readonly peak: number | null;
  readonly mean: number | null;
  readonly minValue: number | null;
  readonly peakHolders: readonly PeerPeakHolder[];
}

export interface PeerRadarReferenceModel {
  readonly unitId: number;
  readonly archetype: UnitPeerArchetype | null;
  readonly archetypeZh: string | null;
  readonly dedupColumns: readonly PeerDedupColumn[];
  readonly keptSubjectCount: number;
  readonly uniformDenominator: { readonly subjects: number; readonly combos: number } | null;
  readonly axes: Readonly<Record<PeerStatAxisKey, PeerAxisAggregate>>;
}

export interface RawAxisSample {
  readonly value: number | null;
  readonly missingReason: string | null;
}

type FullTechAxisSnapshot = Readonly<Record<PeerStatAxisKey, RawAxisSample>>;

const snapshotCache = new WeakMap<Trees, WeakMap<Tech[], Map<string, FullTechAxisSnapshot>>>();

function canonicalOwnerIdOf(ownerId: number): number {
  return DUPLICATE_TO_CANONICAL[ownerId] ?? ownerId;
}

/** 从原始或模拟完成后的属性快照提取 8 轴未舍入实算值；simulate 的 SimStats.rof 已除过 rofx，严禁二次相除。 */
export function extractRawAxisSamples(
  unit: Pick<Unit, 'atk' | 'atks' | 'rof'>,
  stats: Pick<StatSet, 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'los' | 'rng' | 'rof'>,
): FullTechAxisSnapshot {
  const hasAttack = unitHasAttack(unit);

  let dps: RawAxisSample;
  if (!hasAttack) {
    dps = { value: null, missingReason: '无普通攻击' };
  } else if (!(unit.rof > 0) || !(stats.rof > 0)) {
    dps = { value: null, missingReason: '无持续攻击间隔' };
  } else {
    const raw = stats.atk / stats.rof;
    dps = Number.isFinite(raw) ? { value: raw, missingReason: null } : { value: null, missingReason: '非有限值' };
  }

  const atk: RawAxisSample = !hasAttack
    ? { value: null, missingReason: '无普通攻击' }
    : Number.isFinite(stats.atk)
      ? { value: stats.atk, missingReason: null }
      : { value: null, missingReason: '非有限值' };

  const scalar = (val: number): RawAxisSample =>
    Number.isFinite(val) ? { value: val, missingReason: null } : { value: null, missingReason: '非有限值' };

  return {
    dps,
    hp: scalar(stats.hp),
    ma: scalar(stats.ma),
    pa: scalar(stats.pa),
    spd: scalar(stats.spd),
    los: scalar(stats.los),
    atk,
    rng: scalar(stats.rng),
  };
}

function getFullTechSnapshot(ctx: SimContext, unit: Unit, owner: Unit, civ: string): FullTechAxisSnapshot {
  let byTechs = snapshotCache.get(ctx.trees);
  if (!byTechs) snapshotCache.set(ctx.trees, (byTechs = new WeakMap()));
  let byKey = byTechs.get(ctx.techs);
  if (!byKey) byTechs.set(ctx.techs, (byKey = new Map()));
  const cacheKey = `${unit.id}|${owner.id}|${civ}`;
  const cached = byKey.get(cacheKey);
  if (cached) return cached;

  const preview = buildUnitCorePreview({ ctx, unit, owner, civ, mode: 'full-tech' });
  const snap = extractRawAxisSamples(unit, preview.simStats);
  byKey.set(cacheKey, snap);
  return snap;
}

/** 按所属规范主体去重同类列：当前列无条件优先入选，其余同主体形态留在表展但不重复计入统计。 */
export function deduplicatePeerColumns(columns: readonly PeerColumn[]): readonly PeerDedupColumn[] {
  const seen = new Set<number>();
  return columns.map((column, index) => {
    const canonicalOwnerId = canonicalOwnerIdOf(column.owner.id);
    if (index === 0) {
      seen.add(canonicalOwnerId);
      return { column, canonicalOwnerId, included: true, excludedReason: null };
    }
    if (seen.has(canonicalOwnerId)) {
      return { column, canonicalOwnerId, included: false, excludedReason: 'same-owner-other-form' };
    }
    seen.add(canonicalOwnerId);
    return { column, canonicalOwnerId, included: true, excludedReason: null };
  });
}

/** 未舍入交叉乘法高低阈值判定：仅六雷达轴、无负值且 M > EPS 时生效，4X >= 5M 为高，5X <= 4M 为低。 */
export function evaluatePeerThreshold(
  current: number | null,
  mean: number | null,
  hasNegative: boolean,
  inRadar: boolean,
): PeerThresholdFlag {
  if (!inRadar || hasNegative || current === null || mean === null) return 'none';
  if (!Number.isFinite(current) || !Number.isFinite(mean) || mean <= EPSILON) return 'none';
  const tol = Math.max(1, Math.abs(mean)) * 1e-12;
  if (4 * current >= 5 * mean - tol) return 'high';
  if (5 * current <= 4 * mean + tol) return 'low';
  return 'normal';
}

function emptyAxes(status: PeerAxisStatus): Record<PeerStatAxisKey, PeerAxisAggregate> {
  const out = {} as Record<PeerStatAxisKey, PeerAxisAggregate>;
  for (const key of PEER_ALL_AXIS_ORDER) {
    out[key] = {
      key,
      inRadar: RADAR_AXIS_SET.has(key),
      status,
      subjectCount: 0,
      comboCount: 0,
      currentIncluded: false,
      subjects: [],
      peak: null,
      mean: null,
      minValue: null,
      peakHolders: [],
    };
  }
  return out;
}

/** 构建当前同类对照表的逐轴帝王满科技参照模型（独立于用户当前所选文明、时代、科技与 PK 对手）。 */
export function buildPeerRadarReference(peer: PeerComparisonResult | null, ctx: SimContext): PeerRadarReferenceModel {
  if (!peer || peer.columns.length === 0) {
    return {
      unitId: -1,
      archetype: null,
      archetypeZh: null,
      dedupColumns: [],
      keptSubjectCount: 0,
      uniformDenominator: null,
      axes: emptyAxes('no-table'),
    };
  }

  const dedupColumns = deduplicatePeerColumns(peer.columns);
  const kept = dedupColumns.filter((item) => item.included);

  const sampledBySubject = kept.map((entry, idx) => {
    const uniqueCivs = [...new Set(entry.column.owner.civs)];
    const civSnaps = uniqueCivs.map((civ) => ({
      civ,
      civZh: civByEn(civ)?.zh ?? civ,
      snap: getFullTechSnapshot(ctx, entry.column.unit, entry.column.owner, civ),
    }));
    return { entry, isCurrent: idx === 0, totalCivs: uniqueCivs.length, civSnaps };
  });

  const axes = {} as Record<PeerStatAxisKey, PeerAxisAggregate>;
  for (const key of PEER_ALL_AXIS_ORDER) {
    const inRadar = RADAR_AXIS_SET.has(key);
    const subjects: PeerAxisSubjectStat[] = sampledBySubject.map(({ entry, isCurrent, totalCivs, civSnaps }) => {
      const civSamples: PeerAxisCivSample[] = [];
      let excludedCount = 0;
      let firstReason: string | null = null;
      let sum = 0;
      for (const item of civSnaps) {
        const sample = item.snap[key];
        if (sample.value !== null) {
          civSamples.push({ civ: item.civ, civZh: item.civZh, value: sample.value });
          sum += sample.value;
        } else {
          excludedCount += 1;
          if (!firstReason && sample.missingReason) firstReason = sample.missingReason;
        }
      }
      const validCount = civSamples.length;
      return {
        column: entry.column,
        canonicalOwnerId: entry.canonicalOwnerId,
        isCurrent,
        validCount,
        totalCivs,
        unitMean: validCount > 0 ? sum / validCount : null,
        civSamples,
        excludedCount,
        excludedReason: firstReason,
      };
    });

    const validSubjects = subjects.filter((s) => s.validCount > 0 && s.unitMean !== null);
    const subjectCount = validSubjects.length;
    const comboCount = validSubjects.reduce((acc, s) => acc + s.validCount, 0);
    const currentIncluded = (subjects[0]?.validCount ?? 0) > 0;

    if (subjectCount < 3) {
      axes[key] = {
        key,
        inRadar,
        status: 'insufficient-sample',
        subjectCount,
        comboCount,
        currentIncluded,
        subjects,
        peak: null,
        mean: null,
        minValue: null,
        peakHolders: [],
      };
      continue;
    }

    const mean = validSubjects.reduce((acc, s) => acc + s.unitMean!, 0) / subjectCount;
    let peak = -Infinity;
    let minValue = Infinity;
    for (const subject of validSubjects) {
      for (const sample of subject.civSamples) {
        if (sample.value > peak) peak = sample.value;
        if (sample.value < minValue) minValue = sample.value;
      }
    }

    const peakHolders: PeerPeakHolder[] = [];
    for (const subject of validSubjects) {
      for (const sample of subject.civSamples) {
        if (Math.abs(sample.value - peak) <= EPSILON) {
          peakHolders.push({
            unitId: subject.column.id,
            unitZh: subject.column.unit.zh,
            isSubform: subject.column.isSubform,
            civ: sample.civ,
            civZh: sample.civZh,
            value: sample.value,
          });
        }
      }
    }

    const status: PeerAxisStatus = minValue < -EPSILON ? 'signed-only' : peak <= EPSILON ? 'all-zero' : 'ready';
    axes[key] = {
      key,
      inRadar,
      status,
      subjectCount,
      comboCount,
      currentIncluded,
      subjects,
      peak,
      mean,
      minValue,
      peakHolders,
    };
  }

  const firstAxis = axes[PEER_ALL_AXIS_ORDER[0]!];
  const allUniform =
    firstAxis.subjectCount >= 3 &&
    PEER_ALL_AXIS_ORDER.every(
      (k) => axes[k].subjectCount === firstAxis.subjectCount && axes[k].comboCount === firstAxis.comboCount && axes[k].currentIncluded,
    );

  return {
    unitId: peer.columns[0]!.id,
    archetype: peer.archetype,
    archetypeZh: peer.archetypeZh,
    dedupColumns,
    keptSubjectCount: kept.length,
    uniformDenominator: allUniform ? { subjects: firstAxis.subjectCount, combos: firstAxis.comboCount } : null,
    axes,
  };
}
