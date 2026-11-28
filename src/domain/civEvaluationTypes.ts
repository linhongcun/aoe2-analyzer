/**
 * Issue 1563 / Issue 1564: Shared pure types for deterministic civilization capability evaluation.
 * Designed for zero-rework forward compatibility across Issue 1563 (Imperial land 7-axis),
 * Issue 1564 (age x goldState 6 slices), and Issue 1565 (independent naval theater).
 */
import type { Core } from '../data/core';
import type { EcoDataView } from './ecoTypes';
import type { Civ, Trees } from './types';
import type { UnitCivRankResult } from './unitCivRank';

export type EvalAge = 2 | 3 | 4;
/** Aligns strictly with Issue 1564 URL param ?age=2|3|4&gold=full|none. */
export type GoldState = 'full' | 'none';
export type EvalTheater = 'land' | 'naval';
export type LandAxisKey = 'cavalry' | 'ranged' | 'infantry' | 'siege' | 'monk' | 'defense' | 'economy';
export type MilAxisKey = 'cavalry' | 'ranged' | 'infantry' | 'siege';
export type AxisStatus = 'ok' | 'locked' | 'no-free-unit' | 'none';
export type LandEvalSliceKey = 'a4_full' | 'a4_none' | 'a3_full' | 'a3_none' | 'a2_full' | 'a2_none';
export type UnitRankCache = Map<string, UnitCivRankResult>;

export interface CivEvalSlice {
  age: EvalAge;
  goldState: GoldState;
  theater: EvalTheater;
}

export const DEFAULT_LAND_SLICE: Readonly<CivEvalSlice> = Object.freeze({
  age: 4,
  goldState: 'full',
  theater: 'land',
});

export const ALL_LAND_SLICES: readonly Readonly<CivEvalSlice>[] = Object.freeze([
  Object.freeze({ age: 4, goldState: 'full', theater: 'land' }),
  Object.freeze({ age: 4, goldState: 'none', theater: 'land' }),
  Object.freeze({ age: 3, goldState: 'full', theater: 'land' }),
  Object.freeze({ age: 3, goldState: 'none', theater: 'land' }),
  Object.freeze({ age: 2, goldState: 'full', theater: 'land' }),
  Object.freeze({ age: 2, goldState: 'none', theater: 'land' }),
]);

export const LAND_SLICE_KEYS: readonly LandEvalSliceKey[] = Object.freeze(['a4_full', 'a4_none', 'a3_full', 'a3_none', 'a2_full', 'a2_none']);

export function landSliceKey(age: EvalAge, goldState: GoldState): LandEvalSliceKey {
  return `a${age}_${goldState}` as LandEvalSliceKey;
}

export function landSliceFilename(age: EvalAge, goldState: GoldState): string {
  return age === 4 && goldState === 'full' ? 'civ_evaluation.json' : `civ_evaluation_a${age}_${goldState}.json`;
}

/** Age-isolated unitCivRank cache key (prevents cross-age cache pollution across batch slices). */
export function unitRankCacheKey(age: EvalAge, unitId: number): string {
  return `${age}:${unitId}`;
}

export interface EvalAxisMeta {
  key: LandAxisKey;
  zh: string;
  shareLabel: string;
}

export const LAND_AXES: readonly EvalAxisMeta[] = Object.freeze([
  { key: 'cavalry', zh: '骑兵', shareLabel: '骑兵能力' },
  { key: 'ranged', zh: '远程', shareLabel: '远程能力' },
  { key: 'infantry', zh: '步兵', shareLabel: '步兵能力' },
  { key: 'siege', zh: '攻城', shareLabel: '攻城能力' },
  { key: 'monk', zh: '僧侣', shareLabel: '僧侣能力' },
  { key: 'defense', zh: '防御', shareLabel: '防御能力' },
  { key: 'economy', zh: '经济', shareLabel: '经济能力' },
]);

export interface RelicIncomeLite {
  modifiers: Record<string, { civ: string; techId?: number | null; displayValue?: number; value?: number; operation?: string }>;
}

export interface GenerateResourceLite {
  resources?: Record<string, { base: number; autoMul?: Record<string, number> }>;
  units: Record<string, { resMul: number; resOut: number; value: number }>;
}

export interface TradeIncomeLite {
  units: Record<string, { population: number }>;
}

export interface CivEvalContext {
  civs: readonly Civ[];
  core: Core;
  trees: Trees;
  eco: EcoDataView;
  relicIncome: RelicIncomeLite;
  generateResource: GenerateResourceLite;
  tradeIncome: TradeIncomeLite;
  metaSource: {
    patch: string;
    date: string;
    commit: string;
    sha256: string;
  };
}

export interface EvalEvidenceLine {
  id: number;
  zh: string;
  summary: string;
  regional?: boolean;
}

export interface FreeGoldTechPrereq {
  techId: number;
  techZh: string;
  unlockAge: EvalAge;
  researchCost: string;
  effectSummary: string;
  disclaimer: string;
  orderNote?: string;
}

export interface NonTradeGoldProfile {
  marketFee: string;
  relicIncome: string;
  combatGold: string;
  passiveGold: string;
}

export interface MilitaryAxisEvidence {
  score: number;
  status: AxisStatus;
  emptyReason?: string;
  lines: EvalEvidenceLine[];
  bonuses: string[];
  gaps: string[];
  unmodeled: string[];
  freeGoldTechs?: FreeGoldTechPrereq[];
}

export interface MonkAxisEvidence {
  score: number;
  status: AxisStatus;
  emptyReason?: string;
  lines: EvalEvidenceLine[];
  ownedTechs: string[];
  missingTechs: string[];
  bonuses: string[];
  unmodeled: string[];
  freeGoldTechs?: FreeGoldTechPrereq[];
}

export interface DefenseAxisEvidence {
  score: number;
  status: AxisStatus;
  emptyReason?: string;
  lines: EvalEvidenceLine[];
  bonuses: string[];
  gaps: string[];
  unmodeled: string[];
}

export interface EconomyAxisEvidence {
  score: number;
  status: AxisStatus;
  gatherTotal?: number;
  factors: string[];
  gaps: string[];
  unmodeled: string[];
  nonTradeGold?: NonTradeGoldProfile;
}

export interface CivEvalAxes {
  cavalry: MilitaryAxisEvidence;
  ranged: MilitaryAxisEvidence;
  infantry: MilitaryAxisEvidence;
  siege: MilitaryAxisEvidence;
  monk: MonkAxisEvidence;
  defense: DefenseAxisEvidence;
  economy: EconomyAxisEvidence;
}

export type EvalDeltaTuple = [number | null, number | null, number | null, number | null, number | null, number | null, number | null];

export interface CivEvalEntry {
  /** Fixed 7-axis order: cavalry, ranged, infantry, siege, monk, defense, economy. */
  scores: [number, number, number, number, number, number, number];
  /** Present only on goldState='none' slices: noneScore - sameAgeFullScore (in [-10, 0]), or null when either side is non-ok. */
  deltas?: EvalDeltaTuple;
  axes: CivEvalAxes;
}

export interface CivEvaluationMeta {
  generatedBy: 'scripts/civ_evaluation_build.ts';
  patch: string;
  date: string;
  commit: string;
  sha256: string;
  civCount: number;
  slice: CivEvalSlice;
}

export interface CivEvaluationRubricCard {
  title: string;
  body: string;
}

export interface CivEvaluationRubric {
  version: string;
  date: string;
  summary: string;
  cards: CivEvaluationRubricCard[];
}

export interface CivEvaluationData {
  schemaVersion: 1;
  meta: CivEvaluationMeta;
  axes: EvalAxisMeta[];
  rubric: CivEvaluationRubric;
  civs: Record<string, CivEvalEntry>;
}

/** Shared numeric helpers kept in types module to avoid circular imports. */
export const evalClamp = (v: number, lo = 0, hi = 10): number => Math.max(lo, Math.min(hi, v));
export const evalRound1 = (v: number): number => Math.round(evalClamp(v, 0, 10) * 10) / 10;

export function evalRankPercentile(val: number, sortedAsc: readonly number[]): number {
  if (sortedAsc.length <= 1) return 1;
  let lt = 0;
  let eq = 0;
  for (const x of sortedAsc) {
    if (x < val - 1e-9) lt++;
    else if (Math.abs(x - val) <= 1e-9) eq++;
  }
  return (lt + 0.5 * Math.max(0, eq - 1)) / (sortedAsc.length - 1);
}

export function evalQuantile(sortedAsc: readonly number[], q: number): number {
  if (!sortedAsc.length) return 0;
  const idx = evalClamp(q, 0, 1) * (sortedAsc.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sortedAsc[lo]! * (1 - (idx - lo)) + sortedAsc[hi]! * (idx - lo);
}
