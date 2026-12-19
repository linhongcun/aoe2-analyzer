import { reverseCounterUnitLabel, type ReverseCounterCatalogMeta, type ReverseCounterResult, type ReverseCounterUnit } from './reverseCounters';
import type { Unit } from './types';

export type PositiveBonusIconSpec =
  | { readonly kind: 'unit'; readonly unitId: number }
  | { readonly kind: 'building'; readonly buildingId: number }
  | { readonly kind: 'lucide'; readonly icon: 'crown' | 'tree-deciduous' };

export const COUNTER_SUMMARY_LIMIT = 3;
export const COMMON_LINE_MIN_CIVS = 5;
export const NON_UNIT_BONUS_CLASSES: ReadonlySet<string> = new Set(['标准建筑', '所有建筑', '城堡', '城墙/城门', '石质防御', '树木']);

const UNIT_BONUS_ICONS: readonly (readonly [string, number])[] = [
  ['僧侣', 125],
  ['冲击步兵', 753],
  ['冲车', 1258],
  ['喷火船', 529],
  ['弓手', 4],
  ['战象', 239],
  ['掷矛手', 7],
  ['攻城武器', 280],
  ['步兵', 77],
  ['火药单位', 5],
  ['船只', 539],
  ['远程战船', 21],
  ['重型攻城武器', 548],
  ['长矛兵', 93],
  ['马穆鲁克', 282],
  ['骆驼', 329],
  ['骑兵', 38],
  ['骑射手', 39],
];
const BUILDING_BONUS_ICONS: readonly (readonly [string, number])[] = [
  ['城堡', 82],
  ['城墙/城门', 487],
  ['石质防御', 117],
  ['标准建筑', 70],
  ['所有建筑', 70],
];

export const POSITIVE_BONUS_CLASS_ICONS: Readonly<Record<string, PositiveBonusIconSpec>> = Object.freeze({
  ...Object.fromEntries(UNIT_BONUS_ICONS.map(([k, unitId]) => [k, { kind: 'unit' as const, unitId }])),
  ...Object.fromEntries(BUILDING_BONUS_ICONS.map(([k, buildingId]) => [k, { kind: 'building' as const, buildingId }])),
  独特单位: { kind: 'lucide', icon: 'crown' },
  树木: { kind: 'lucide', icon: 'tree-deciduous' },
});

export interface PositiveBonusSummaryItem {
  readonly category: string;
  readonly amount: number;
  readonly isNonUnit: boolean;
  readonly reason: string;
  readonly akaNote: string | null;
  readonly icon: PositiveBonusIconSpec | null;
}
export interface PositiveBonusSummary {
  readonly items: readonly PositiveBonusSummaryItem[];
  readonly remainingCount: number;
  readonly totalCount: number;
  readonly hasNegative: boolean;
  readonly negativeCount: number;
}
export interface ReverseThreatSummaryItem {
  readonly unit: Unit;
  readonly label: string;
  readonly category: string;
  readonly damage: number;
  readonly uniqueCivEn: string | null;
  readonly rootId: number;
}
export interface ReverseThreatSummary {
  readonly items: readonly ReverseThreatSummaryItem[];
  readonly totalContributions: number;
}
export interface CounterSummaryLookup {
  readonly unitById: Readonly<Record<number, Unit>>;
  readonly buildingById: Readonly<Record<number, { zh: string } | undefined>>;
}
interface MergedReverseCandidate {
  row: ReverseCounterUnit;
  groupRows: readonly Pick<ReverseCounterUnit, 'unit'>[];
  category: string;
  civs: string[];
  civCount: number;
}

const isValidBonusCategory = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.trim() === v && !/^类别\d+$/u.test(v);

export const formatPositiveBonusReason = (category: string): string =>
  NON_UNIT_BONUS_CLASSES.has(category) ? `对${category}的基础攻击加成` : `对${category}类的基础攻击加成`;

export function upgradeLineRootId(unit: Pick<Unit, 'id' | 'from_'>, unitById: Readonly<Record<number, Unit>>): number {
  let currentId = unit.id;
  let parentId = unit.from_;
  const visited = new Set<number>([currentId]);
  while (parentId !== null && Number.isSafeInteger(parentId) && !visited.has(parentId)) {
    const parent = unitById[parentId];
    if (!parent) break;
    visited.add(parent.id);
    currentId = parent.id;
    parentId = parent.from_;
  }
  return currentId;
}

export function summarizePositiveBonuses(target: Pick<Unit, 'atks'>, limit = COUNTER_SUMMARY_LIMIT): PositiveBonusSummary {
  const candidates: PositiveBonusSummaryItem[] = [];
  let negativeCount = 0;
  for (const pair of target.atks as unknown[]) {
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    const [category, amount] = pair;
    if (!isValidBonusCategory(category) || category === '近战' || category === '穿刺' || typeof amount !== 'number' || !Number.isFinite(amount) || amount === 0)
      continue;
    if (amount < 0) {
      negativeCount += 1;
      continue;
    }
    const isNonUnit = NON_UNIT_BONUS_CLASSES.has(category);
    candidates.push({
      category,
      amount,
      isNonUnit,
      reason: formatPositiveBonusReason(category),
      akaNote: category === '冲击步兵' ? '旧称：鹰战士类' : null,
      icon: POSITIVE_BONUS_CLASS_ICONS[category] ?? null,
    });
  }
  candidates.sort((a, b) => Number(a.isNonUnit) - Number(b.isNonUnit) || b.amount - a.amount || a.category.localeCompare(b.category, 'zh-Hans-CN'));
  return {
    items: candidates.slice(0, limit),
    remainingCount: Math.max(0, candidates.length - limit),
    totalCount: candidates.length,
    hasNegative: negativeCount > 0,
    negativeCount,
  };
}

function mergeReverseCandidates(baseResult: ReverseCounterResult): MergedReverseCandidate[] {
  const merged = new Map<number, MergedReverseCandidate>();
  for (const group of baseResult.groups) {
    for (const row of group.rows) {
      const civs = [...new Set((row.members.length ? row.members : [row.unit]).flatMap((m) => m.civs))];
      const prev = merged.get(row.unit.id);
      if (!prev || row.damage > prev.row.damage || (row.damage === prev.row.damage && group.category.localeCompare(prev.category, 'zh-Hans-CN') < 0)) {
        merged.set(row.unit.id, { row, groupRows: group.rows, category: group.category, civs, civCount: civs.length });
      }
    }
  }
  return [...merged.values()];
}

function pickLineRepresentative(members: readonly MergedReverseCandidate[], targetAge: number): MergedReverseCandidate {
  const common = members.filter((m) => m.civCount >= COMMON_LINE_MIN_CIVS);
  const pool = common.length ? common : members;
  const atOrBelow = pool.filter((m) => m.row.unit.age <= targetAge);
  return [...(atOrBelow.length ? atOrBelow : pool)].sort(
    (a, b) =>
      (atOrBelow.length ? b.row.unit.age - a.row.unit.age : a.row.unit.age - b.row.unit.age) ||
      b.row.damage - a.row.damage ||
      b.civCount - a.civCount ||
      a.row.unit.id - b.row.unit.id,
  )[0]!;
}

export function summarizeReverseThreats(
  target: Pick<Unit, 'age'>,
  baseResult: ReverseCounterResult,
  lookup: CounterSummaryLookup,
  catalogMeta: ReverseCounterCatalogMeta,
  limit = COUNTER_SUMMARY_LIMIT,
): ReverseThreatSummary {
  const totalContributions = baseResult.groups.reduce((sum, g) => sum + g.rows.length, 0);
  const lines = new Map<number, MergedReverseCandidate[]>();
  for (const c of mergeReverseCandidates(baseResult)) {
    const rootId = upgradeLineRootId(c.row.unit, lookup.unitById);
    (lines.get(rootId) ?? (lines.set(rootId, []), lines.get(rootId)!)).push(c);
  }
  const reps = [...lines.entries()]
    .map(([rootId, members]) => ({ rootId, candidate: pickLineRepresentative(members, target.age) }))
    .sort(
      (a, b) =>
        Number(b.candidate.civCount >= COMMON_LINE_MIN_CIVS) - Number(a.candidate.civCount >= COMMON_LINE_MIN_CIVS) ||
        b.candidate.row.damage - a.candidate.row.damage ||
        b.candidate.civCount - a.candidate.civCount ||
        a.candidate.row.unit.id - b.candidate.row.unit.id,
    );
  return {
    items: reps.slice(0, limit).map(({ rootId, candidate }) => ({
      unit: candidate.row.unit,
      label: reverseCounterUnitLabel(lookup, candidate.row.unit, catalogMeta, candidate.groupRows),
      category: candidate.category,
      damage: candidate.row.damage,
      uniqueCivEn: candidate.civs.length === 1 ? candidate.civs[0]! : null,
      rootId,
    })),
    totalContributions,
  };
}
