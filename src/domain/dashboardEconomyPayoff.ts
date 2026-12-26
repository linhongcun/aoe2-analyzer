/** 经济看板板块 B：7 项通用营地科技回本五桶分流（issue 2614）。 */
import { civs } from '../data';
import { treeNodeEarliestAge } from './availabilityAge';
import { collapseRankingForSummary, ECO_PAYOFF_BENCHMARK_META, type CollapsedRanking, type EconomyContext } from './dashboardEconomyTypes';
import { calculateEcoPayoff, DEFAULT_FARM_TILES, encodeEcoPayoff, type EcoPayoffConfig, type PayoffOmission } from './ecoPayoff';
import { fmtClock } from './realCost';
import { rankCompetition, type RankedRow } from './shared/rankViewHelpers';

export type { EconomyContext };

export interface PayoffFiniteRow {
  readonly civ: string;
  readonly civZh: string;
  readonly balance: number;
  readonly balance100: number;
  readonly clock: string;
  readonly href: string;
}
export interface PayoffEstimatedRow {
  readonly civ: string;
  readonly civZh: string;
  readonly balance: number;
  readonly clock: string;
  readonly omissions: readonly PayoffOmission[];
  readonly href: string;
}
export interface PayoffBlockedRow {
  readonly civ: string;
  readonly civZh: string;
  readonly reasons: readonly string[];
  readonly href: string;
}
export interface PayoffFreeRow {
  readonly civ: string;
  readonly civZh: string;
  readonly href: string;
}
export interface PayoffUnavailableRow {
  readonly civ: string;
  readonly civZh: string;
  readonly treeHref: string;
}
export interface EcoPayoffTargetResult {
  readonly target: number;
  readonly techZh: string;
  readonly age: number;
  readonly resource: 'Wood' | 'Gold' | 'Stone';
  readonly prereqs: readonly number[];
  readonly freeRows: readonly PayoffFreeRow[];
  readonly finiteRows: readonly PayoffFiniteRow[];
  readonly estimatedRows: readonly PayoffEstimatedRow[];
  readonly blockedRows: readonly PayoffBlockedRow[];
  readonly unavailableRows: readonly PayoffUnavailableRow[];
  readonly fastestRanked: readonly RankedRow<PayoffFiniteRow>[];
  readonly slowestRanked: readonly RankedRow<PayoffFiniteRow>[];
  readonly fastestCollapsed: CollapsedRanking<PayoffFiniteRow>;
  readonly slowestCollapsed: CollapsedRanking<PayoffFiniteRow>;
}

export function computeEcoPayoffTarget(ctx: EconomyContext, target: number): EcoPayoffTargetResult {
  const meta = ECO_PAYOFF_BENCHMARK_META[target];
  const tech = ctx.core.techById[target];
  if (!meta || !tech) throw new Error(`Unsupported payoff target ${target}`);
  const freeRows: PayoffFreeRow[] = [],
    finiteRows: PayoffFiniteRow[] = [],
    estimatedRows: PayoffEstimatedRow[] = [],
    blockedRows: PayoffBlockedRow[] = [],
    unavailableRows: PayoffUnavailableRow[] = [];
  for (const civ of civs) {
    const earliest = treeNodeEarliestAge(ctx.trees, civ.en, 't', target);
    const benchAge = Number.isFinite(earliest) ? earliest : tech.age;
    const workers = { Food: '0', Wood: '0', Gold: '0', Stone: '0', [meta.resource]: '10' };
    const cfg: EcoPayoffConfig = {
      civ: civ.en,
      age: benchAge,
      target,
      known: [...meta.prereqs],
      workers,
      distance: '3',
      minutes: '10',
      farmTiles: DEFAULT_FARM_TILES,
    };
    const result = calculateEcoPayoff(ctx, cfg);
    const href = `/eco-payoff?${encodeEcoPayoff(cfg)}`;
    if (result.state === 'invalid') {
      unavailableRows.push({ civ: civ.en, civZh: civ.zh, treeHref: `/civ/${civ.en}?tab=techtree` });
    } else if (result.state === 'free') {
      freeRows.push({ civ: civ.en, civZh: civ.zh, href });
    } else if (result.state === 'ready' && result.precision === 'complete' && result.balance !== null) {
      finiteRows.push({
        civ: civ.en,
        civZh: civ.zh,
        balance: result.balance,
        balance100: Math.round(result.balance * 100),
        clock: fmtClock(result.balance),
        href,
      });
    } else if (result.state === 'ready' && result.precision === 'estimated' && result.balance !== null) {
      estimatedRows.push({
        civ: civ.en,
        civZh: civ.zh,
        balance: result.balance,
        clock: fmtClock(result.balance),
        omissions: result.omissions,
        href,
      });
    } else if (result.state === 'ready') {
      blockedRows.push({
        civ: civ.en,
        civZh: civ.zh,
        reasons: result.blockingReasons.map((b) => b.reason),
        href,
      });
    }
  }
  const fastestRanked = rankCompetition(
    finiteRows,
    (r) => r.balance100,
    (a, b) => a.balance100 - b.balance100 || a.civ.localeCompare(b.civ),
  );
  const slowestRanked = rankCompetition(
    finiteRows,
    (r) => r.balance100,
    (a, b) => b.balance100 - a.balance100 || a.civ.localeCompare(b.civ),
  );
  estimatedRows.sort((a, b) => a.balance - b.balance || a.civ.localeCompare(b.civ));
  return {
    target,
    techZh: tech.zh,
    age: tech.age,
    resource: meta.resource,
    prereqs: meta.prereqs,
    freeRows,
    finiteRows,
    estimatedRows,
    blockedRows,
    unavailableRows,
    fastestRanked,
    slowestRanked,
    fastestCollapsed: collapseRankingForSummary(fastestRanked, { limit: 6, maxInlineTie: 6 }),
    slowestCollapsed: collapseRankingForSummary(slowestRanked, { limit: 6, maxInlineTie: 6 }),
  };
}

/** 单文明大干道不进入排序；直达链接携带 10 名单程 3 格金农与农田 1 格基准。 */
export const grandTrunkRoadHref = (tech: { id: number; age: number; civs?: readonly string[] }): string =>
  `/eco-payoff?${encodeEcoPayoff({
    civ: tech.civs?.[0] ?? 'Hindustanis',
    age: tech.age,
    target: tech.id,
    known: [],
    workers: { Food: '0', Wood: '0', Gold: '10', Stone: '0' },
    distance: '3',
    minutes: '10',
    farmTiles: DEFAULT_FARM_TILES,
  })}`;

/** 边界卡片直达收益页自定义测算推车与农田科技（默认不列颠封建 15 农 8 木独轮推车）。 */
export const customPayoffHref = (): string =>
  `/eco-payoff?${encodeEcoPayoff({
    civ: 'Britons',
    age: 2,
    target: 213,
    known: [],
    workers: { Food: '15', Wood: '8', Gold: '0', Stone: '0' },
    distance: '3',
    minutes: '10',
    farmTiles: DEFAULT_FARM_TILES,
  })}`;
