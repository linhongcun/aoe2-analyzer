/** 经济看板共享类型、固定标杆与大基线并列折叠原语。 */
import type { Core } from '../data/core';
import type { GatherRes } from './realCost';
import { collapseRankingSummary as collapseRankingForSummary, type CollapsedRanking, type RankedRow } from './shared/rankViewHelpers';
import type { Trees } from './types';

export { collapseRankingForSummary, type CollapsedRanking };

export interface EconomyContext {
  readonly core: Core;
  readonly trees: Trees;
}
export interface EcoPayoffBenchmarkMeta {
  readonly resource: Extract<GatherRes, 'Wood' | 'Gold' | 'Stone'>;
  readonly prereqs: readonly number[];
}
export interface UnsupportedPayoffTargetMeta {
  readonly id: number;
  readonly badge: string;
  readonly reason: string;
}
export interface ProductionBenchmarkMeta {
  readonly key: 'knight' | 'xbow' | 'pike' | 'scout';
  readonly label: string;
  readonly unit: number;
  readonly building: number;
  readonly count: '2';
  readonly age: number;
}
export interface ConstructionBenchmarkMeta {
  readonly key: 'castle' | 'tower' | 'tc';
  readonly label: string;
  readonly buildingId: number;
  readonly age: number;
}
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

/** 7 项通用经济科技的统一 10 人 / 木金石 3 格 / 农田 1 格 / 10 分钟基准。 */
export const ECO_PAYOFF_BENCHMARK_META: Readonly<Record<number, EcoPayoffBenchmarkMeta>> = Object.freeze({
  202: { resource: 'Wood', prereqs: [] },
  203: { resource: 'Wood', prereqs: [202] },
  221: { resource: 'Wood', prereqs: [202, 203] },
  55: { resource: 'Gold', prereqs: [] },
  182: { resource: 'Gold', prereqs: [55] },
  278: { resource: 'Stone', prereqs: [] },
  279: { resource: 'Stone', prereqs: [278] },
});

/** 不入 10 人单资源通用榜的推车与农田系列科技（已开放于收益工具自定义测算；issue 2614）。 */
export const UNSUPPORTED_PAYOFF_TARGETS: readonly UnsupportedPayoffTargetMeta[] = Object.freeze([
  { id: 14, badge: '农田补种周期', reason: '收益取决于采集人数配比、城镇中心占用或补种周期，不参加统一的 10 人单资源排行。' },
  { id: 13, badge: '农田补种 + 携带量', reason: '收益取决于采集人数配比、城镇中心占用或补种周期，不参加统一的 10 人单资源排行。' },
  { id: 213, badge: '城镇中心占用', reason: '收益取决于采集人数配比、城镇中心占用或补种周期，不参加统一的 10 人单资源排行。' },
  { id: 249, badge: '城镇中心占用', reason: '收益取决于采集人数配比、城镇中心占用或补种周期，不参加统一的 10 人单资源排行。' },
]);

export const PRODUCTION_BENCHMARKS: readonly ProductionBenchmarkMeta[] = Object.freeze([
  { key: 'knight', label: '城堡 · 2 马厩 · 骑士', unit: 38, building: 101, count: '2', age: 3 },
  { key: 'xbow', label: '城堡 · 2 靶场 · 弩手', unit: 24, building: 87, count: '2', age: 3 },
  { key: 'pike', label: '城堡 · 2 兵营 · 长枪兵', unit: 358, building: 12, count: '2', age: 3 },
  { key: 'scout', label: '封建 · 2 马厩 · 斥候骑兵', unit: 448, building: 101, count: '2', age: 2 },
]);

export const CONSTRUCTION_BENCHMARKS: readonly ConstructionBenchmarkMeta[] = Object.freeze([
  { key: 'castle', label: '城堡期 · 城堡', buildingId: 82, age: 3 },
  { key: 'tower', label: '封建期 · 瞭望箭塔', buildingId: 79, age: 2 },
  { key: 'tc', label: '城堡期 · 额外城镇中心', buildingId: 109, age: 3 },
]);

export const ECONOMY_RELIC_BASELINE = Object.freeze({ count: '2', minutes: '10', target: '100', atheism: 'none' as const });
