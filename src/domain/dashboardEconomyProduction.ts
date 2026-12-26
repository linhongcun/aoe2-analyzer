/** 经济看板板块 C1/C3：固定双建筑产能标杆与圣物杠杆（直达持续生产城堡时代示例产线，issue 2626）。 */
import { civs } from '../data';
import {
  collapseRankingForSummary,
  ECONOMY_RELIC_BASELINE,
  type CollapsedRanking,
  type EconomyContext,
  type ProductionBenchmarkMeta,
} from './dashboardEconomyTypes';
import { calculateProduction, encodeProduction, productionBuildings, type ProductionConfig } from './production';
import { calculateRelicIncome, type RelicIncomeConfig, type RelicIncomeData } from './relicIncome';
import { rankCompetition, type RankedRow } from './shared/rankViewHelpers';

export type { EconomyContext };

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
      resourceBreakdown: Object.fromEntries(result.resources.filter((r) => r.rounded > 0).map((r) => [r.key, r.rounded])),
      cost: line.cost,
      href: `/production?${encodeProduction(cfg)}`,
    });
  }
  const speedRanked = rankCompetition(
    rows,
    (r) => r.seconds100,
    (a, b) => a.seconds100 - b.seconds100 || a.villagers - b.villagers || a.civ.localeCompare(b.civ),
  );
  const villagerRanked = rankCompetition(
    rows,
    (r) => r.villagers,
    (a, b) => a.villagers - b.villagers || a.exactVillagers100 - b.exactVillagers100 || a.civ.localeCompare(b.civ),
  );
  return {
    benchmark,
    rows,
    speedRanked,
    villagerRanked,
    speedCollapsed: collapseRankingForSummary(speedRanked, { limit: 6, maxInlineTie: 6 }),
    villagerCollapsed: collapseRankingForSummary(villagerRanked, { limit: 6, maxInlineTie: 6 }),
  };
}

const relicCfg = (civ: string, count: string, grandTrunkRoad = false): RelicIncomeConfig => ({
  civ,
  count,
  minutes: ECONOMY_RELIC_BASELINE.minutes,
  target: ECONOMY_RELIC_BASELINE.target,
  grandTrunkRoad,
  atheism: ECONOMY_RELIC_BASELINE.atheism,
});

const relicExampleHref = (civ: string, count: string, grandTrunkRoad = false): string => {
  const params = new URLSearchParams({ civ, age: '3', sup: '1', relics: count });
  if (civ === 'Hindustanis' && grandTrunkRoad) {
    params.set('techs', '506');
    params.set('gtr', '1');
    params.set('rows', '329:101:1');
  } else if (civ === 'Aztecs') {
    params.set('rows', '753:12:1');
  } else if (civ === 'Burgundians' || civ === 'Lithuanians') {
    params.set('rows', '38:101:1');
  }
  return `/production?${params.toString()}`;
};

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
      href: relicExampleHref(civ.en, ECONOMY_RELIC_BASELINE.count),
      kind,
    });
  }
  const specialRows = rows.filter((row) => row.kind !== 'baseline');
  const lithuanianTiers: LithuanianRelicTier[] = (['1', '2', '3', '4'] as const).flatMap((count) => {
    const cfg = relicCfg('Lithuanians', count);
    const r = calculateRelicIncome(cfg, data);
    return r.status === 'valid' && r.lithuanian
      ? [
          {
            count,
            bonus: r.lithuanian.bonus,
            cap: r.lithuanian.cap,
            goldPerMinute: r.resources.Gold.perMinute ?? 0,
            goldTotal: r.resources.Gold.total ?? 0,
            href: relicExampleHref('Lithuanians', count),
          },
        ]
      : [];
  });
  const hinduCfg = relicCfg('Hindustanis', ECONOMY_RELIC_BASELINE.count, true);
  const hinduResult = calculateRelicIncome(hinduCfg, data);
  return {
    rows,
    specialRows,
    baselineCount: rows.length - specialRows.length,
    lithuanianTiers,
    hindustanisGtrHref: relicExampleHref('Hindustanis', ECONOMY_RELIC_BASELINE.count, true),
    hindustanisGtrGoldPerMinute: hinduResult.status === 'valid' ? (hinduResult.resources.Gold.perMinute ?? 0) : 0,
    hindustanisGtrGoldTotal: hinduResult.status === 'valid' ? (hinduResult.resources.Gold.total ?? 0) : 0,
  };
}
