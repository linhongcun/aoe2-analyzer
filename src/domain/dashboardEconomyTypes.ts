/** issue 1796：经济看板共享类型、固定标杆与大基线并列折叠原语。 */
import type { RankedRow } from './dashboardRank';
import type { GatherRes } from './realCost';

export interface CollapsedRanking<T> {
  readonly rows: readonly RankedRow<T>[];
  readonly baselineGroup: {
    readonly rank: number;
    readonly count: number;
    readonly representative: RankedRow<T>;
    readonly members: readonly RankedRow<T>[];
  } | null;
  readonly total: number;
}

/** 首屏保留小规模并列；遇到大常规基线并列组时折叠为一条摘要行。 */
export function collapseRankingForSummary<T>(
  ranked: readonly RankedRow<T>[],
  opts: { limit?: number; maxInlineTie?: number } = {},
): CollapsedRanking<T> {
  const limit = opts.limit ?? 6;
  const maxInlineTie = opts.maxInlineTie ?? 6;
  const rows: RankedRow<T>[] = [];
  let baselineGroup: CollapsedRanking<T>['baselineGroup'] = null;
  let index = 0;
  while (index < ranked.length && rows.length < limit) {
    const rank = ranked[index]!.rank;
    let end = index + 1;
    while (end < ranked.length && ranked[end]!.rank === rank) end += 1;
    const group = ranked.slice(index, end);
    if (group.length > maxInlineTie) {
      baselineGroup = { rank, count: group.length, representative: group[0]!, members: group };
      break;
    }
    rows.push(...group);
    index = end;
  }
  return { rows, baselineGroup, total: ranked.length };
}

export interface EcoPayoffBenchmarkMeta {
  readonly resource: Extract<GatherRes, 'Wood' | 'Gold' | 'Stone'>;
  readonly prereqs: readonly number[];
}

/** 7 项通用经济科技的统一 10 人 / 3 格 / 10 分钟基准。 */
export const ECO_PAYOFF_BENCHMARK_META: Readonly<Record<number, EcoPayoffBenchmarkMeta>> = Object.freeze({
  202: { resource: 'Wood', prereqs: [] },
  203: { resource: 'Wood', prereqs: [202] },
  221: { resource: 'Wood', prereqs: [202, 203] },
  55: { resource: 'Gold', prereqs: [] },
  182: { resource: 'Gold', prereqs: [55] },
  278: { resource: 'Stone', prereqs: [] },
  279: { resource: 'Stone', prereqs: [278] },
});

export interface UnsupportedPayoffTargetMeta {
  readonly id: number;
  readonly badge: string;
  readonly reason: string;
}

/** 4 项仅作诚实边界展示的经济科技；严禁平行估算回本数字。 */
export const UNSUPPORTED_PAYOFF_TARGETS: readonly UnsupportedPayoffTargetMeta[] = Object.freeze([
  { id: 14, badge: '农田补种容量', reason: '收益取决于农田补种容量与实战胜率节奏，固定人口劳动量模型不支持作为目标。' },
  { id: 13, badge: '农田容量 + 携带量', reason: '同时触及农田容量与携带量，当前模型无法把补种机会成本并入同一回本。' },
  { id: 213, badge: '仅作已有前置条件', reason: '独轮推车改变城镇中心产农机会成本，只能在收益工具中作为已有前置参与测算。' },
  { id: 249, badge: '仅作已有前置条件', reason: '手推车同样改变城镇中心产农机会成本，只能在收益工具中作为已有前置参与测算。' },
]);

export interface ProductionBenchmarkMeta {
  readonly key: 'knight' | 'xbow' | 'pike' | 'scout';
  readonly label: string;
  readonly unit: number;
  readonly building: number;
  readonly count: '2';
  readonly age: number;
}

export const PRODUCTION_BENCHMARKS: readonly ProductionBenchmarkMeta[] = Object.freeze([
  { key: 'knight', label: '城堡 · 2 马厩 · 骑士', unit: 38, building: 101, count: '2', age: 3 },
  { key: 'xbow', label: '城堡 · 2 靶场 · 弩手', unit: 24, building: 87, count: '2', age: 3 },
  { key: 'pike', label: '城堡 · 2 兵营 · 长枪兵', unit: 358, building: 12, count: '2', age: 3 },
  { key: 'scout', label: '封建 · 2 马厩 · 斥候骑兵', unit: 448, building: 101, count: '2', age: 2 },
]);

export interface ConstructionBenchmarkMeta {
  readonly key: 'castle' | 'tower' | 'tc';
  readonly label: string;
  readonly buildingId: number;
  readonly age: number;
}

export const CONSTRUCTION_BENCHMARKS: readonly ConstructionBenchmarkMeta[] = Object.freeze([
  { key: 'castle', label: '城堡期 · 城堡', buildingId: 82, age: 3 },
  { key: 'tower', label: '封建期 · 瞭望箭塔', buildingId: 79, age: 2 },
  { key: 'tc', label: '城堡期 · 额外城镇中心', buildingId: 109, age: 3 },
]);

export interface ConstructionBenchmarkRow {
  readonly civ: string;
  readonly civZh: string;
  readonly rawSeconds: number;
  readonly displaySeconds: number;
  readonly seconds100: number;
  readonly singleSeconds: number;
  readonly villagerSeconds: number;
  readonly forgoneWood: number | null;
  readonly href: string;
}

export interface ConstructionBenchmarkResult {
  readonly benchmark: ConstructionBenchmarkMeta;
  readonly rows: readonly ConstructionBenchmarkRow[];
  readonly ranked: readonly RankedRow<ConstructionBenchmarkRow>[];
  readonly collapsed: CollapsedRanking<ConstructionBenchmarkRow>;
}

export interface SicilianDonjonResult {
  readonly row: ConstructionBenchmarkRow | null;
  readonly href: string;
}

export const ECONOMY_RELIC_BASELINE = Object.freeze({
  count: '2',
  minutes: '10',
  target: '100',
  atheism: 'none' as const,
});
