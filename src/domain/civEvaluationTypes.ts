/**
 * Shared pure types & helpers for deterministic civilization capability evaluation.
 * Supports Land 7-axis (6 age x goldState slices) and independent Naval 6-axis (3 age slices, goldState='full').
 */
import type { Core } from '../data/core';
import type { EcoDataView } from './ecoTypes';
import { clamp } from './shared/formatNumbers';
import type { Civ, Trees } from './types';
import type { UnitCivRankResult } from './unitCivRank';

export type EvalAge = 2 | 3 | 4;
export type GoldState = 'full' | 'none';
export type EvalTheater = 'land' | 'naval';
export type LandAxisKey = 'cavalry' | 'ranged' | 'infantry' | 'siege' | 'monk' | 'defense' | 'economy';
export type MilAxisKey = 'cavalry' | 'ranged' | 'infantry' | 'siege';
export type AxisStatus = 'ok' | 'locked' | 'no-free-unit' | 'none';
export type LandEvalSliceKey = 'a4_full' | 'a4_none' | 'a3_full' | 'a3_none' | 'a2_full' | 'a2_none';
export type NavalAxisKey = 'galley' | 'fire' | 'hulk' | 'demo' | 'siege_ship' | 'water_eco';
export type NavalCombatAxisKey = 'galley' | 'fire' | 'hulk' | 'demo' | 'siege_ship';
export type NavalAxisStatus = 'ok' | 'age-locked' | 'missing-line';
export type NavalEvalSliceKey = 'naval_a4' | 'naval_a3' | 'naval_a2';
export type UnitRankCache = Map<string, UnitCivRankResult>;

export interface CivEvalSlice { age: EvalAge; goldState: GoldState; theater: EvalTheater }
export interface NavalEvalSlice { age: EvalAge; goldState: 'full'; theater: 'naval' }

export const DEFAULT_LAND_SLICE: Readonly<CivEvalSlice> = Object.freeze({ age: 4, goldState: 'full', theater: 'land' });
export const ALL_LAND_SLICES: readonly Readonly<CivEvalSlice>[] = Object.freeze(
  ([4, 3, 2] as const).flatMap((age) => (['full', 'none'] as const).map((goldState) => Object.freeze({ age, goldState, theater: 'land' as const }))),
);
export const LAND_SLICE_KEYS: readonly LandEvalSliceKey[] = Object.freeze(['a4_full', 'a4_none', 'a3_full', 'a3_none', 'a2_full', 'a2_none']);
export const DEFAULT_NAVAL_SLICE: Readonly<NavalEvalSlice> = Object.freeze({ age: 4, goldState: 'full', theater: 'naval' });
export const ALL_NAVAL_SLICES: readonly Readonly<NavalEvalSlice>[] = Object.freeze(
  ([4, 3, 2] as const).map((age) => Object.freeze({ age, goldState: 'full' as const, theater: 'naval' as const })),
);
export const NAVAL_SLICE_KEYS: readonly NavalEvalSliceKey[] = Object.freeze(['naval_a4', 'naval_a3', 'naval_a2']);

export const landSliceKey = (age: EvalAge, goldState: GoldState): LandEvalSliceKey => `a${age}_${goldState}` as LandEvalSliceKey;
export const landSliceFilename = (age: EvalAge, goldState: GoldState): string => (age === 4 && goldState === 'full' ? 'civ_evaluation.json' : `civ_evaluation_a${age}_${goldState}.json`);
export const navalSliceKey = (age: EvalAge): NavalEvalSliceKey => `naval_a${age}` as NavalEvalSliceKey;
export const navalSliceFilename = (age: EvalAge): string => `civ_evaluation_naval_a${age}.json`;
export const unitRankCacheKey = (age: EvalAge, unitId: number): string => `${age}:${unitId}`;

export interface EvalAxisMeta { key: LandAxisKey; zh: string; shareLabel: string }
export const LAND_AXES: readonly EvalAxisMeta[] = Object.freeze([
  { key: 'cavalry', zh: '骑兵', shareLabel: '骑兵能力' },
  { key: 'ranged', zh: '远程', shareLabel: '远程能力' },
  { key: 'infantry', zh: '步兵', shareLabel: '步兵能力' },
  { key: 'siege', zh: '攻城', shareLabel: '攻城能力' },
  { key: 'monk', zh: '僧侣', shareLabel: '僧侣能力' },
  { key: 'defense', zh: '防御', shareLabel: '防御能力' },
  { key: 'economy', zh: '经济', shareLabel: '经济能力' },
]);

export interface NavalAxisMeta { key: NavalAxisKey; zh: string; shareLabel: string; radarLines?: readonly [string, string] }
export const NAVAL_AXES: readonly NavalAxisMeta[] = Object.freeze([
  { key: 'galley', zh: '箭船/战舰线', shareLabel: '箭船/战舰线能力' },
  { key: 'fire', zh: '喷火船线', shareLabel: '喷火船线能力' },
  { key: 'hulk', zh: '趸船/大帆船线', shareLabel: '趸船/大帆船线能力', radarLines: ['趸船 /', '大帆船线'] as const },
  { key: 'demo', zh: '爆破船线', shareLabel: '爆破船线能力' },
  { key: 'siege_ship', zh: '攻城舰船线', shareLabel: '攻城舰船线能力' },
  { key: 'water_eco', zh: '水域经济与船坞防御', shareLabel: '水域经济与船坞防御能力', radarLines: ['水域经济 /', '与船坞防御'] as const },
]);

export interface RelicIncomeLite { modifiers: Record<string, { civ: string; techId?: number | null; displayValue?: number; value?: number; operation?: string }> }
export interface GenerateResourceModifierLite {
  res: number;
  civ: string;
  tech: number;
  op: 'set' | 'add' | 'mul';
  v: number;
  auto?: boolean;
}
export interface GenerateResourceLite {
  resources?: Record<string, { base: number; autoMul?: Record<string, number> }>;
  modifiers?: readonly GenerateResourceModifierLite[];
  units: Record<string, { resMul: number; resOut: number; value: number }>;
}
export interface ArmyResearchModLite { A: number; B: number; C: number; D: number; Type: number }
export interface ArmyResearchNodeLite {
  civ?: number;
  location?: number;
  time?: number;
  cost?: readonly (readonly number[])[];
  requires?: readonly number[];
  count?: number;
  mods?: readonly ArmyResearchModLite[];
  upgrades?: readonly (readonly [number, number])[];
  enables?: readonly number[];
}
export interface ArmyResearchCivLite {
  id?: number;
  disabled?: readonly number[];
  mods: readonly ArmyResearchModLite[];
}
export interface ArmyResearchLite {
  civs: Record<string, ArmyResearchCivLite>;
  nodes?: Record<string, ArmyResearchNodeLite>;
}
export interface CivEvalContext {
  civs: readonly Civ[]; core: Core; trees: Trees; eco: EcoDataView; relicIncome: RelicIncomeLite;
  generateResource: GenerateResourceLite; armyResearch: ArmyResearchLite; metaSource: { patch: string; date: string; commit: string; sha256: string };
}

export interface EvalEvidenceLine { id: number; zh: string; summary: string; regional?: boolean }
export interface NavalEvidenceLine { id: number; zh: string; summary: string; unique?: boolean; regional?: boolean }
export interface FreeGoldTechPrereq { techId: number; techZh: string; unlockAge: EvalAge; researchCost: string; effectSummary: string; disclaimer: string; orderNote?: string }
export interface NonTradeGoldProfile { marketFee: string; relicIncome: string; combatGold: string; passiveGold: string }
export interface MilitaryAxisEvidence { score: number; status: AxisStatus; emptyReason?: string; lines: EvalEvidenceLine[]; bonuses: string[]; gaps: string[]; unmodeled: string[]; freeGoldTechs?: FreeGoldTechPrereq[] }
export interface MonkAxisEvidence { score: number; status: AxisStatus; emptyReason?: string; lines: EvalEvidenceLine[]; ownedTechs: string[]; missingTechs: string[]; bonuses: string[]; unmodeled: string[]; freeGoldTechs?: FreeGoldTechPrereq[] }
export interface DefenseAxisEvidence { score: number; status: AxisStatus; emptyReason?: string; lines: EvalEvidenceLine[]; bonuses: string[]; gaps: string[]; unmodeled: string[] }
export interface EconomyAxisEvidence { score: number; status: AxisStatus; gatherTotal?: number; factors: string[]; gaps: string[]; unmodeled: string[]; nonTradeGold?: NonTradeGoldProfile }
export interface CivEvalAxes { cavalry: MilitaryAxisEvidence; ranged: MilitaryAxisEvidence; infantry: MilitaryAxisEvidence; siege: MilitaryAxisEvidence; monk: MonkAxisEvidence; defense: DefenseAxisEvidence; economy: EconomyAxisEvidence }
export type EvalDeltaTuple = [number | null, number | null, number | null, number | null, number | null, number | null, number | null];
export interface CivEvalEntry { scores: [number, number, number, number, number, number, number]; deltas?: EvalDeltaTuple; axes: CivEvalAxes }
export interface CivEvaluationMeta { generatedBy: 'scripts/civ_evaluation_build.ts'; patch: string; date: string; commit: string; sha256: string; civCount: number; slice: CivEvalSlice }
export interface CivEvaluationRubricCard { title: string; body: string }
export interface CivEvaluationRubric { version: string; date: string; summary: string; cards: CivEvaluationRubricCard[] }
export interface CivEvaluationData { schemaVersion: 1; meta: CivEvaluationMeta; axes: EvalAxisMeta[]; rubric: CivEvaluationRubric; civs: Record<string, CivEvalEntry> }
interface RuntimeEvidenceLine { id: number; zh: string }
interface RuntimeFieldAxisEval { score: number; status: AxisStatus; lines?: RuntimeEvidenceLine[] }
interface RuntimePlainAxisEval { score: number; status: AxisStatus }
interface CivEvalRuntimeAxes { cavalry: RuntimeFieldAxisEval; ranged: RuntimeFieldAxisEval; infantry: RuntimeFieldAxisEval; siege: RuntimeFieldAxisEval; monk: RuntimeFieldAxisEval; defense: RuntimePlainAxisEval; economy: RuntimePlainAxisEval }
export interface CivEvalRuntimeEntry { scores: [number, number, number, number, number, number, number]; axes: CivEvalRuntimeAxes }
export interface CivEvaluationRuntimeData { schemaVersion: 1; meta: CivEvaluationMeta; axes: EvalAxisMeta[]; civs: Record<string, CivEvalRuntimeEntry> }

export interface NavalCombatAxisEvidence { score: number; status: NavalAxisStatus; emptyReason?: string; lines: NavalEvidenceLine[]; bonuses: string[]; gaps: string[]; unmodeled: string[] }
export interface NavalDockDefenseCheck { buildingId: 45; buildingZh: string; canShoot: false; hp: number; ma: number; pa: number; garrisonCap: number; summary: string }
export interface NavalHarborDefenseCheck { buildingId: 1189; buildingZh: string; canShoot: true; hp: number; ma: number; pa: number; garrisonCap: number; atk: number; antiShipBonus: number; rng: number; baseProj: number; maxProj: number; summary: string }
export type NavalDefenseCheck = NavalDockDefenseCheck | NavalHarborDefenseCheck;
export interface NavalWaterEcoAxisEvidence { score: number; status: 'ok'; factors: string[]; gaps: string[]; unmodeled: string[]; defenseCheck: NavalDefenseCheck }
export interface NavalCivEvalAxes { galley: NavalCombatAxisEvidence; fire: NavalCombatAxisEvidence; hulk: NavalCombatAxisEvidence; demo: NavalCombatAxisEvidence; siege_ship: NavalCombatAxisEvidence; water_eco: NavalWaterEcoAxisEvidence }
export interface NavalCivEvalEntry { scores: [number, number, number, number, number, number]; axes: NavalCivEvalAxes }
export interface NavalEvaluationMeta { generatedBy: 'scripts/civ_evaluation_build.ts'; patch: string; date: string; commit: string; sha256: string; civCount: number; slice: NavalEvalSlice }
export interface NavalEvaluationData { schemaVersion: 1; meta: NavalEvaluationMeta; axes: NavalAxisMeta[]; rubric: CivEvaluationRubric; civs: Record<string, NavalCivEvalEntry> }
interface NavalRuntimeCombatAxisEval { score: number; status: NavalAxisStatus }
interface NavalRuntimeWaterEcoAxisEval { score: number; status: 'ok' }
interface NavalCivEvalRuntimeAxes { galley: NavalRuntimeCombatAxisEval; fire: NavalRuntimeCombatAxisEval; hulk: NavalRuntimeCombatAxisEval; demo: NavalRuntimeCombatAxisEval; siege_ship: NavalRuntimeCombatAxisEval; water_eco: NavalRuntimeWaterEcoAxisEval }
export interface NavalCivEvalRuntimeEntry { scores: [number, number, number, number, number, number]; axes: NavalCivEvalRuntimeAxes }
export interface NavalEvaluationRuntimeData { schemaVersion: 1; meta: NavalEvaluationMeta; axes: NavalAxisMeta[]; civs: Record<string, NavalCivEvalRuntimeEntry> }

/** Shared numeric, weighted normalization & slice assembly helpers reused across Land & Naval evaluators. */
export const evalClamp = (v: number, lo = 0, hi = 10): number => clamp(v, lo, hi);
export const evalRound1 = (v: number): number => Math.round(evalClamp(v, 0, 10) * 10) / 10;

export function evalRankPercentile(val: number, sortedAsc: readonly number[]): number {
  if (sortedAsc.length <= 1) return 1;
  let lt = 0, eq = 0;
  for (const x of sortedAsc) {
    if (x < val - 1e-9) lt++;
    else if (Math.abs(x - val) <= 1e-9) eq++;
  }
  return (lt + 0.5 * Math.max(0, eq - 1)) / (sortedAsc.length - 1);
}

export function evalQuantile(sortedAsc: readonly number[], q: number): number {
  if (!sortedAsc.length) return 0;
  const idx = evalClamp(q, 0, 1) * (sortedAsc.length - 1);
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return sortedAsc[lo]! * (1 - (idx - lo)) + sortedAsc[hi]! * (idx - lo);
}

/** Shared land/naval sorted-civ entry assembler (preserves exact en lexicographical key order). */
export function assembleEvalCivs<T>(ctx: CivEvalContext, civList: readonly string[] | undefined, build: (en: string) => T): Record<string, T> {
  const selected = civList ? new Set(civList) : null;
  const out: Record<string, T> = {};
  for (const c of [...ctx.civs].sort((a, b) => a.en.localeCompare(b.en))) if (!selected || selected.has(c.en)) out[c.en] = build(c.en);
  return out;
}

export function buildEvalSliceMeta<S extends CivEvalSlice | NavalEvalSlice>(ctx: CivEvalContext, civCount: number, slice: S) {
  return { generatedBy: 'scripts/civ_evaluation_build.ts' as const, ...ctx.metaSource, civCount, slice };
}

export function topAxesByScore<K extends string, M extends { key: K; zh: string; shareLabel: string }>(
  scores: readonly number[], axes: readonly M[], limit = 3,
): { key: K; zh: string; shareLabel: string; score: number }[] {
  return axes.map((meta, idx) => ({ ...meta, idx, score: scores[idx] ?? 0 })).sort((a, b) => b.score - a.score || a.idx - b.idx).slice(0, limit).map(({ key, zh, shareLabel, score }) => ({ key, zh, shareLabel, score }));
}
