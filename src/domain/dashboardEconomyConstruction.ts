/** 经济看板板块 C Channel 2：施工工期基准，独立懒加载 construction 数据分包。 */
import { civs } from '../data';
import { calculateConstruction, encodeConstruction, type ConstructionConfig } from './construction';
import {
  collapseRankingForSummary,
  type ConstructionBenchmarkMeta,
  type ConstructionBenchmarkResult,
  type ConstructionBenchmarkRow,
  type EconomyContext,
  type SicilianDonjonResult,
} from './dashboardEconomyTypes';
import { rankCompetition } from './shared/rankViewHelpers';

export type { EconomyContext };

const constructionCfg = (buildingId: number, age: number, civ: string): ConstructionConfig => ({
  buildingId,
  civ,
  age,
  techs: [],
  builders: '4',
  baseline: '1',
  hasTownCenter: true,
  task: 'wood',
  walk: '3',
  farm: '0',
});

function toRow(ctx: EconomyContext, cfg: ConstructionConfig, civZh: string): { row: ConstructionBenchmarkRow | null; href: string } {
  const result = calculateConstruction(ctx, cfg);
  const href = `/construction?${encodeConstruction(cfg)}`;
  if (result.errors.length || !result.target) return { row: null, href };
  const seconds100 = Math.round(result.target.seconds * 100);
  return {
    href,
    row: {
      civ: cfg.civ,
      civZh,
      rawSeconds: result.target.seconds,
      displaySeconds: seconds100 / 100,
      seconds100,
      singleSeconds: result.single ?? result.target.seconds,
      villagerSeconds: result.target.villagerSeconds,
      forgoneWood: result.target.forgone,
      href,
    },
  };
}

/** 工期按 0.01 秒精度归并，消除 float32 在同值基准里的伪差异。 */
export function computeConstructionBenchmark(ctx: EconomyContext, benchmark: ConstructionBenchmarkMeta): ConstructionBenchmarkResult {
  const rows: ConstructionBenchmarkRow[] = [];
  for (const civ of civs) {
    const { row } = toRow(ctx, constructionCfg(benchmark.buildingId, benchmark.age, civ.en), civ.zh);
    if (row) rows.push(row);
  }
  const ranked = rankCompetition(
    rows,
    (r) => r.seconds100,
    (a, b) => a.seconds100 - b.seconds100 || a.civ.localeCompare(b.civ),
  );
  return { benchmark, rows, ranked, collapsed: collapseRankingForSummary(ranked, { limit: 6, maxInlineTie: 6 }) };
}

/** 西西里城楼单独展示，避免把封建替代建筑混入城堡/TC 常规标杆。 */
export const computeSicilianDonjon = (ctx: EconomyContext): SicilianDonjonResult => toRow(ctx, constructionCfg(1665, 2, 'Sicilians'), '西西里');
