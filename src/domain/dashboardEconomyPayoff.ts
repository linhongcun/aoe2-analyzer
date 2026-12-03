/** issue 1796 板块 B：7 项通用经济科技回本四态分桶。 */
import { civs } from '../data';
import type { Trees } from './types';
import type { Core } from '../data/core';
import { calculateEcoPayoff, encodeEcoPayoff, type EcoPayoffConfig } from './ecoPayoff';
import { fmtClock } from './realCost';
import { rankCompetition, type RankedRow } from './dashboardRank';
import { collapseRankingForSummary, ECO_PAYOFF_BENCHMARK_META, type CollapsedRanking } from './dashboardEconomyTypes';

export interface EconomyContext {
  readonly core: Core;
  readonly trees: Trees;
}

export interface PayoffFiniteRow {
  readonly civ: string;
  readonly civZh: string;
  readonly balance: number;
  readonly balance100: number;
  readonly clock: string;
  readonly href: string;
}
export interface PayoffFreeRow {
  readonly civ: string;
  readonly civZh: string;
  readonly href: string;
}
export interface PayoffIncompleteRow {
  readonly civ: string;
  readonly civZh: string;
  readonly warnings: readonly string[];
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
  readonly incompleteRows: readonly PayoffIncompleteRow[];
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
  const freeRows: PayoffFreeRow[] = [];
  const finiteRows: PayoffFiniteRow[] = [];
  const incompleteRows: PayoffIncompleteRow[] = [];
  const unavailableRows: PayoffUnavailableRow[] = [];
  for (const civ of civs) {
    const workers = { Food: '0', Wood: '0', Gold: '0', Stone: '0' };
    workers[meta.resource] = '10';
    const cfg: EcoPayoffConfig = {
      civ: civ.en,
      age: tech.age,
      target,
      known: [...meta.prereqs],
      workers,
      distance: '3',
      minutes: '10',
    };
    const result = calculateEcoPayoff(ctx, cfg);
    const href = `/eco-payoff?${encodeEcoPayoff(cfg)}`;
    if (result.state === 'invalid') {
      unavailableRows.push({ civ: civ.en, civZh: civ.zh, treeHref: `/civ/${civ.en}?tab=techtree` });
    } else if (result.state === 'free') {
      freeRows.push({ civ: civ.en, civZh: civ.zh, href });
    } else if (result.state === 'ready' && result.complete && result.balance !== null) {
      finiteRows.push({ civ: civ.en, civZh: civ.zh, balance: result.balance, balance100: Math.round(result.balance * 100), clock: fmtClock(result.balance), href });
    } else if (result.state === 'ready') {
      incompleteRows.push({ civ: civ.en, civZh: civ.zh, warnings: result.warnings, href });
    }
  }
  const fastestRanked = rankCompetition(finiteRows, (row) => row.balance100, (a, b) => a.balance100 - b.balance100 || a.civ.localeCompare(b.civ));
  const slowestRanked = rankCompetition(finiteRows, (row) => row.balance100, (a, b) => b.balance100 - a.balance100 || a.civ.localeCompare(b.civ));
  return {
    target,
    techZh: tech.zh,
    age: tech.age,
    resource: meta.resource,
    prereqs: meta.prereqs,
    freeRows,
    finiteRows,
    incompleteRows,
    unavailableRows,
    fastestRanked,
    slowestRanked,
    fastestCollapsed: collapseRankingForSummary(fastestRanked, { limit: 6, maxInlineTie: 6 }),
    slowestCollapsed: collapseRankingForSummary(slowestRanked, { limit: 6, maxInlineTie: 6 }),
  };
}

/** 单文明大干道不进入排序；直达链接必须携带 10 名单程 3 格金农，避免落页回退为伐木工。 */
export function grandTrunkRoadHref(tech: { id: number; age: number; civs?: readonly string[] }): string {
  const cfg: EcoPayoffConfig = {
    civ: tech.civs?.[0] ?? 'Hindustanis',
    age: tech.age,
    target: tech.id,
    known: [],
    workers: { Food: '0', Wood: '0', Gold: '10', Stone: '0' },
    distance: '3',
    minutes: '10',
  };
  return `/eco-payoff?${encodeEcoPayoff(cfg)}`;
}
