/** issue 1796 板块 C1/C3：固定双建筑产能标杆与 1v1 圣物收入。 */
import { civs } from '../data';
import type { Trees } from './types';
import type { Core } from '../data/core';
import { calculateProduction, encodeProduction, productionBuildings, type ProductionConfig } from './production';
import { calculateRelicIncome, encodeRelicIncome, type RelicIncomeConfig, type RelicIncomeData } from './relicIncome';
import { rankCompetition, type RankedRow } from './dashboardRank';
import {
  collapseRankingForSummary,
  ECONOMY_RELIC_BASELINE,
  type CollapsedRanking,
  type ProductionBenchmarkMeta,
} from './dashboardEconomyTypes';

export interface EconomyContext {
  readonly core: Core;
  readonly trees: Trees;
}

export interface ProductionBenchmarkRow {
  readonly civ: string;
  readonly civZh: string;
  readonly seconds: number;
  readonly seconds100: number;
  readonly perMinute: number;
  readonly trainCount: number;
  readonly villagers: number;
  readonly exactVillagers: number;
  readonly exactVillagers100: number;
  readonly resourceBreakdown: Readonly<Record<string, number>>;
  readonly cost: Readonly<Record<string, number>>;
  readonly href: string;
}

export interface ProductionBenchmarkResult {
  readonly benchmark: ProductionBenchmarkMeta;
  readonly rows: readonly ProductionBenchmarkRow[];
  readonly speedRanked: readonly RankedRow<ProductionBenchmarkRow>[];
  readonly villagerRanked: readonly RankedRow<ProductionBenchmarkRow>[];
  readonly speedCollapsed: CollapsedRanking<ProductionBenchmarkRow>;
  readonly villagerCollapsed: CollapsedRanking<ProductionBenchmarkRow>;
}

export function computeProductionBenchmark(ctx: EconomyContext, benchmark: ProductionBenchmarkMeta): ProductionBenchmarkResult {
  const unit = ctx.core.unitById[benchmark.unit];
  if (!unit) throw new Error(`Unknown production benchmark unit ${benchmark.unit}`);
  const rows: ProductionBenchmarkRow[] = [];
  for (const civ of civs) {
    const cfg: ProductionConfig = {
      civ: civ.en,
      age: benchmark.age,
      walk: 3,
      farm: 1,
      techs: [],
      rows: [{ unit: benchmark.unit, building: benchmark.building, count: benchmark.count }],
    };
    if (!productionBuildings(ctx, cfg, unit).includes(benchmark.building)) continue;
    const result = calculateProduction(ctx, cfg);
    if (result.errors.length || !result.lines.length) continue;
    const line = result.lines[0]!;
    const exactVillagers = result.resources.reduce((sum, row) => sum + row.villagers, 0);
    rows.push({
      civ: civ.en,
      civZh: civ.zh,
      seconds: line.seconds,
      seconds100: Math.round(line.seconds * 100),
      perMinute: line.perMinute,
      trainCount: line.trainCount,
      villagers: result.total,
      exactVillagers,
      exactVillagers100: Math.round(exactVillagers * 100),
      resourceBreakdown: Object.fromEntries(result.resources.filter((row) => row.rounded > 0).map((row) => [row.key, row.rounded])),
      cost: line.cost,
      href: `/production?${encodeProduction(cfg)}`,
    });
  }
  const speedRanked = rankCompetition(rows, (row) => row.seconds100, (a, b) => a.seconds100 - b.seconds100 || a.villagers - b.villagers || a.civ.localeCompare(b.civ));
  const villagerRanked = rankCompetition(rows, (row) => row.villagers, (a, b) => a.villagers - b.villagers || a.exactVillagers100 - b.exactVillagers100 || a.civ.localeCompare(b.civ));
  return {
    benchmark,
    rows,
    speedRanked,
    villagerRanked,
    speedCollapsed: collapseRankingForSummary(speedRanked, { limit: 6, maxInlineTie: 6 }),
    villagerCollapsed: collapseRankingForSummary(villagerRanked, { limit: 6, maxInlineTie: 6 }),
  };
}

export interface RelicLeverageRow {
  readonly civ: string;
  readonly civZh: string;
  readonly goldPerMinute: number;
  readonly goldTotal: number;
  readonly foodPerMinute: number;
  readonly foodTotal: number;
  readonly gap: number | null;
  readonly warnings: readonly string[];
  readonly href: string;
  readonly kind: 'baseline' | 'food' | 'gold' | 'both';
}
export interface LithuanianRelicTier {
  readonly count: '1' | '2' | '3' | '4';
  readonly bonus: number;
  readonly cap: number;
  readonly goldPerMinute: number;
  readonly goldTotal: number;
  readonly href: string;
}
export interface RelicLeverageResult {
  readonly rows: readonly RelicLeverageRow[];
  readonly specialRows: readonly RelicLeverageRow[];
  readonly baselineCount: number;
  readonly lithuanianTiers: readonly LithuanianRelicTier[];
  readonly hindustanisGtrHref: string;
  readonly hindustanisGtrGoldPerMinute: number;
  readonly hindustanisGtrGoldTotal: number;
}

function relicCfg(civ: string, count: string, grandTrunkRoad = false): RelicIncomeConfig {
  return {
    civ,
    count,
    minutes: ECONOMY_RELIC_BASELINE.minutes,
    target: ECONOMY_RELIC_BASELINE.target,
    grandTrunkRoad,
    atheism: ECONOMY_RELIC_BASELINE.atheism,
  };
}

export function computeRelicLeverage(data: RelicIncomeData): RelicLeverageResult {
  const rows: RelicLeverageRow[] = [];
  for (const civ of civs) {
    const cfg = relicCfg(civ.en, ECONOMY_RELIC_BASELINE.count);
    const result = calculateRelicIncome(cfg, data);
    if (result.status !== 'valid') continue;
    const gold = result.resources.Gold.perMinute;
    const food = result.resources.Food.perMinute;
    const kind: RelicLeverageRow['kind'] = gold !== 60 && food !== 0 ? 'both' : food !== 0 ? 'food' : gold !== 60 ? 'gold' : 'baseline';
    rows.push({
      civ: civ.en,
      civZh: civ.zh,
      goldPerMinute: gold ?? 0,
      goldTotal: result.resources.Gold.total ?? 0,
      foodPerMinute: food ?? 0,
      foodTotal: result.resources.Food.total ?? 0,
      gap: result.gap,
      warnings: result.warnings,
      href: `/relic-income?${encodeRelicIncome(cfg)}`,
      kind,
    });
  }
  const specialRows = rows.filter((row) => row.kind !== 'baseline');
  const tiers: LithuanianRelicTier[] = [];
  for (const count of ['1', '2', '3', '4'] as const) {
    const cfg = relicCfg('Lithuanians', count);
    const result = calculateRelicIncome(cfg, data);
    if (result.status !== 'valid' || !result.lithuanian) continue;
    tiers.push({
      count,
      bonus: result.lithuanian.bonus,
      cap: result.lithuanian.cap,
      goldPerMinute: result.resources.Gold.perMinute ?? 0,
      goldTotal: result.resources.Gold.total ?? 0,
      href: `/relic-income?${encodeRelicIncome(cfg)}`,
    });
  }
  const hinduCfg = relicCfg('Hindustanis', ECONOMY_RELIC_BASELINE.count, true);
  const hinduResult = calculateRelicIncome(hinduCfg, data);
  return {
    rows,
    specialRows,
    baselineCount: rows.length - specialRows.length,
    lithuanianTiers: tiers,
    hindustanisGtrHref: `/relic-income?${encodeRelicIncome(hinduCfg)}`,
    hindustanisGtrGoldPerMinute: hinduResult.status === 'valid' ? (hinduResult.resources.Gold.perMinute ?? 0) : 0,
    hindustanisGtrGoldTotal: hinduResult.status === 'valid' ? (hinduResult.resources.Gold.total ?? 0) : 0,
  };
}
