import { civByEn, civs } from '../../data';
import { civMatches } from '../../domain/civPickerModel';
import { PRODUCTION_RES, type ProductionContext } from '../../domain/production';
import type { GatherRes } from '../../domain/realCost';
import type { Cost } from '../../domain/types';
import type { TrainCompareResult, TrainCompareRow } from './trainCompareModel';

export const COMMON_UNAVAILABLE_REASON = '该文明在城堡时代无法在马厩生产所选形态。';
export const UNAVAILABLE_COLLAPSE_THRESHOLD = 6;

export const SHORT_RES_ZH: Readonly<Record<GatherRes, string>> = {
  Food: '食',
  Wood: '木',
  Gold: '金',
  Stone: '石',
};

const CIV_ORDER = new Map<string, number>(civs.map((civ, index) => [civ.en, index]));

const civOrderOf = (en: string): number => CIV_ORDER.get(en) ?? civs.length;

export const formatTrainNumber = (value: number): string =>
  value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

const costOf = (cost: Cost, key: GatherRes): number => cost[key] ?? 0;

export const totalResourceCost = (cost: Cost): number =>
  PRODUCTION_RES.reduce((sum, key) => sum + costOf(cost, key), 0);

export interface TrainCompareBaseline {
  seconds: number;
  cost: Cost;
  total: number;
  unitZh: string;
}

export function deriveTrainCompareBaseline(
  context: ProductionContext,
  unitId: number,
  targetCount: number,
): TrainCompareBaseline | null {
  const unit = context.core.unitById[unitId];
  if (!unit || !Number.isFinite(unit.tt) || unit.tt <= 0) return null;
  return {
    seconds: unit.tt,
    cost: unit.cost,
    total: unit.tt * targetCount,
    unitZh: unit.zh,
  };
}

/** 比较未格式化的间隔、食木金石四项费用（缺失按 0）与整批总耗时，六项全等才归入常规基准。 */
export function isBaselineEqual(row: TrainCompareRow, baseline: TrainCompareBaseline): boolean {
  return (
    row.line.seconds === baseline.seconds &&
    row.total === baseline.total &&
    PRODUCTION_RES.every((key) => costOf(row.line.cost, key) === costOf(baseline.cost, key))
  );
}

export function compareDiffRows(a: TrainCompareRow, b: TrainCompareRow): number {
  return (
    a.total - b.total ||
    totalResourceCost(a.line.cost) - totalResourceCost(b.line.cost) ||
    costOf(a.line.cost, 'Gold') - costOf(b.line.cost, 'Gold') ||
    civOrderOf(a.civ) - civOrderOf(b.civ)
  );
}

export type DiffDirection = 'better' | 'worse';

export interface SignedDiff {
  delta: number;
  direction: DiffDirection;
  text: string;
}

export interface CostSignedDiff extends SignedDiff {
  key: GatherRes;
}

export interface RowDiffs {
  interval: SignedDiff | null;
  costs: CostSignedDiff[];
  total: SignedDiff | null;
}

function buildSignedDiff(actual: number, base: number, unitLabel: string): SignedDiff | null {
  const delta = actual - base;
  if (delta === 0) return null;
  const sign = delta < 0 ? '−' : '+';
  return {
    delta,
    direction: delta < 0 ? 'better' : 'worse',
    text: `${sign}${formatTrainNumber(Math.abs(delta))} ${unitLabel}`,
  };
}

export function deriveRowDiffs(row: TrainCompareRow, baseline: TrainCompareBaseline | null): RowDiffs {
  if (!baseline) return { interval: null, costs: [], total: null };
  const costs: CostSignedDiff[] = [];
  for (const key of PRODUCTION_RES) {
    const diff = buildSignedDiff(costOf(row.line.cost, key), costOf(baseline.cost, key), SHORT_RES_ZH[key]);
    if (diff) costs.push({ key, ...diff });
  }
  return {
    interval: buildSignedDiff(row.line.seconds, baseline.seconds, '秒'),
    costs,
    total: buildSignedDiff(row.total, baseline.total, '秒'),
  };
}

export function deriveSourceSublabel(
  row: TrainCompareRow,
  isBase: boolean,
  context: ProductionContext,
): string {
  if (isBase) return '常规基准';
  const applied = row.line.applied;
  if (applied.includes('本文明团队训练加成')) return '团队加成';
  const appliedTechs = row.techs
    .map((id) => context.core.techById[id])
    .filter((tech): tech is NonNullable<typeof tech> => Boolean(tech && applied.includes(tech.zh)));
  const uniqueTech = appliedTechs.find((tech) => tech.type === 'UniqueTech');
  if (uniqueTech) return `需${uniqueTech.zh}`;
  const firstAppliedTech = appliedTechs[0];
  if (firstAppliedTech) return `需${firstAppliedTech.zh}`;
  const bonusTexts = new Set(civByEn(row.civ)?.bon ?? []);
  if (applied.some((item) => bonusTexts.has(item) || item.startsWith('本文明'))) return '文明加成';
  return '来源与限制';
}

export interface DecoratedTrainCompareRow {
  row: TrainCompareRow;
  civZh: string;
  isBase: boolean;
  sublabel: string;
  diffs: RowDiffs;
}

export interface TrainCompareGroups {
  baseline: TrainCompareBaseline | null;
  diffRows: DecoratedTrainCompareRow[];
  baseRows: DecoratedTrainCompareRow[];
}

export function groupTrainCompareRows(
  result: TrainCompareResult,
  baseline: TrainCompareBaseline | null,
  context: ProductionContext,
): TrainCompareGroups {
  const diffRaw: TrainCompareRow[] = [];
  const baseRaw: TrainCompareRow[] = [];
  for (const row of result.rows) {
    if (baseline && isBaselineEqual(row, baseline)) baseRaw.push(row);
    else diffRaw.push(row);
  }
  diffRaw.sort(compareDiffRows);
  baseRaw.sort((a, b) => civOrderOf(a.civ) - civOrderOf(b.civ));
  const decorate = (row: TrainCompareRow, isBase: boolean): DecoratedTrainCompareRow => ({
    row,
    civZh: civByEn(row.civ)?.zh ?? row.civ,
    isBase,
    sublabel: deriveSourceSublabel(row, isBase, context),
    diffs: isBase ? { interval: null, costs: [], total: null } : deriveRowDiffs(row, baseline),
  });
  return {
    baseline,
    diffRows: diffRaw.map((row) => decorate(row, false)),
    baseRows: baseRaw.map((row) => decorate(row, true)),
  };
}

export function matchesSelectedCiv(en: string, queryLowerTrimmed: string): boolean {
  if (!queryLowerTrimmed) return true;
  const civ = civByEn(en);
  return civ ? civMatches(civ, queryLowerTrimmed) : en.toLowerCase().includes(queryLowerTrimmed);
}

export function partitionUnavailableEntries(entries: TrainCompareResult['unavailable']) {
  const common: TrainCompareResult['unavailable'] = [];
  const special: TrainCompareResult['unavailable'] = [];
  for (const entry of entries) {
    if (entry.reason === COMMON_UNAVAILABLE_REASON && !(entry.warnings && entry.warnings.length > 0)) {
      common.push(entry);
    } else {
      special.push(entry);
    }
  }
  return { common, special };
}

export const defaultUnavailableExpanded = (availableCount: number, unavailableCount: number): boolean =>
  !(availableCount > 0 && unavailableCount > UNAVAILABLE_COLLAPSE_THRESHOLD);

export function formatBaselineCostEntries(cost: Cost): { key: GatherRes; value: number; unit: string }[] {
  const entries: { key: GatherRes; value: number; unit: string }[] = [];
  for (const key of PRODUCTION_RES) {
    const value = costOf(cost, key);
    if (value !== 0) entries.push({ key, value, unit: SHORT_RES_ZH[key] });
  }
  return entries;
}
