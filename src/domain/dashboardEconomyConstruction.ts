/** issue 1796 板块 C Channel 2：施工工期基准，独立懒加载 construction 数据分包。 */
import { civs } from '../data';
import type { Trees } from './types';
import type { Core } from '../data/core';
import { calculateConstruction, encodeConstruction, type ConstructionConfig } from './construction';
import { rankCompetition } from './dashboardRank';
import {
  collapseRankingForSummary,
  type ConstructionBenchmarkMeta,
  type ConstructionBenchmarkResult,
  type ConstructionBenchmarkRow,
  type SicilianDonjonResult,
} from './dashboardEconomyTypes';

export interface EconomyContext {
  readonly core: Core;
  readonly trees: Trees;
}

function constructionCfg(benchmark: ConstructionBenchmarkMeta, civ: string, hasTownCenter = true): ConstructionConfig {
  return {
    buildingId: benchmark.buildingId,
    civ,
    age: benchmark.age,
    techs: [],
    builders: '4',
    baseline: '1',
    hasTownCenter,
    task: 'wood',
    walk: '3',
    farm: '0',
  };
}

/** 工期按 0.01 秒精度归并，消除 float32 在同值基准里的伪差异。 */
export function computeConstructionBenchmark(ctx: EconomyContext, benchmark: ConstructionBenchmarkMeta): ConstructionBenchmarkResult {
  const rows: ConstructionBenchmarkRow[] = [];
  for (const civ of civs) {
    const cfg = constructionCfg(benchmark, civ.en);
    const result = calculateConstruction(ctx, cfg);
    if (result.errors.length || !result.target) continue;
    const seconds100 = Math.round(result.target.seconds * 100);
    rows.push({
      civ: civ.en,
      civZh: civ.zh,
      rawSeconds: result.target.seconds,
      displaySeconds: seconds100 / 100,
      seconds100,
      singleSeconds: result.single ?? result.target.seconds,
      villagerSeconds: result.target.villagerSeconds,
      forgoneWood: result.target.forgone,
      href: `/construction?${encodeConstruction(cfg)}`,
    });
  }
  const ranked = rankCompetition(rows, (row) => row.seconds100, (a, b) => a.seconds100 - b.seconds100 || a.civ.localeCompare(b.civ));
  return { benchmark, rows, ranked, collapsed: collapseRankingForSummary(ranked, { limit: 6, maxInlineTie: 6 }) };
}

/** 西西里城楼单独展示，避免把封建替代建筑混入城堡/TC 常规标杆。 */
export function computeSicilianDonjon(ctx: EconomyContext): SicilianDonjonResult {
  const cfg: ConstructionConfig = {
    buildingId: 1665,
    civ: 'Sicilians',
    age: 2,
    techs: [],
    builders: '4',
    baseline: '1',
    hasTownCenter: true,
    task: 'wood',
    walk: '3',
    farm: '0',
  };
  const result = calculateConstruction(ctx, cfg);
  const href = `/construction?${encodeConstruction(cfg)}`;
  if (result.errors.length || !result.target) return { row: null, href };
  const seconds100 = Math.round(result.target.seconds * 100);
  return {
    row: {
      civ: 'Sicilians',
      civZh: '西西里',
      rawSeconds: result.target.seconds,
      displaySeconds: seconds100 / 100,
      seconds100,
      singleSeconds: result.single ?? result.target.seconds,
      villagerSeconds: result.target.villagerSeconds,
      forgoneWood: result.target.forgone,
      href,
    },
    href,
  };
}
