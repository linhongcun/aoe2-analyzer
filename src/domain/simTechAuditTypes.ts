/**
 * 科技体检纯域共享类型与 8 组高频 1v1 对手预设（issue 2585）。
 * 严禁静态导入 src/data/core.ts、army_research.json 或 React。
 */
import type { Fighter } from './duel';
import type { AuditOppSpec } from './simWorkbenchCodec';
import type { Cost, StatSet, Tech, Unit } from './types';
import type { ResolvedUnitOrForm } from './unitForm';

export type AuditBucket = 'upgrade' | 'trap' | 'other' | 'special';
export type AuditOutOfScopeKind = 'delayed-extra' | 'zero-food-cost' | 'wrong-building' | 'other-target';

export type AuditNonHtkDim =
  | 'rng'
  | 'minr'
  | 'spd'
  | 'los'
  | 'bt'
  | 'rof'
  | 'acc'
  | 'cost'
  | 'trainSpeed'
  | 'popSpace'
  | 'carry'
  | 'buildingBonus'
  | 'gar'
  | 'barm';

export const NON_HTK_DIM_LABELS: Readonly<Record<AuditNonHtkDim, string>> = Object.freeze({
  rng: '射程',
  minr: '最小射程',
  spd: '移速',
  los: '视野',
  bt: '生产时间',
  rof: '攻速',
  acc: '命中',
  cost: '训练费',
  trainSpeed: '训练速度',
  popSpace: '人口占用',
  carry: '携带量',
  buildingBonus: '建筑加成',
  gar: '驻扎容量',
  barm: '建筑护甲',
});

export interface AuditPreset {
  readonly id: string;
  readonly age: 2 | 3 | 4;
  readonly opp: string;
  readonly line1: string;
  readonly line2: string;
  readonly spec: AuditOppSpec;
}

export const AUDIT_PRESETS: readonly AuditPreset[] = Object.freeze([
  { id: 'feudal-archer', age: 2, opp: '4.Britons.2.c', line1: '封建 · 不列颠', line2: '步弓手', spec: { uid: 4, civ: 'Britons', age: 2, techs: 'c' } },
  { id: 'feudal-scout', age: 2, opp: '448.Huns.2.c', line1: '封建 · 匈奴', line2: '斥候骑兵', spec: { uid: 448, civ: 'Huns', age: 2, techs: 'c' } },
  { id: 'castle-franks-knight', age: 3, opp: '38.Franks.3.c', line1: '城堡 · 法兰克', line2: '骑士', spec: { uid: 38, civ: 'Franks', age: 3, techs: 'c' } },
  { id: 'castle-mayans-xbow', age: 3, opp: '24.Mayans.3.c', line1: '城堡 · 玛雅', line2: '弩手', spec: { uid: 24, civ: 'Mayans', age: 3, techs: 'c' } },
  { id: 'imp-franks-paladin', age: 4, opp: '569.Franks.4.f', line1: '帝王 · 法兰克', line2: '游侠 192 血', spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' } },
  { id: 'imp-spanish-paladin', age: 4, opp: '569.Spanish.4.f', line1: '帝王 · 西班牙', line2: '游侠 180 血', spec: { uid: 569, civ: 'Spanish', age: 4, techs: 'f' } },
  { id: 'imp-britons-arb', age: 4, opp: '492.Britons.4.f', line1: '帝王 · 不列颠', line2: '劲弩手', spec: { uid: 492, civ: 'Britons', age: 4, techs: 'f' } },
  { id: 'imp-japanese-champ', age: 4, opp: '567.Japanese.4.f', line1: '帝王 · 日本', line2: '冠军剑士', spec: { uid: 567, civ: 'Japanese', age: 4, techs: 'f' } },
]);

export type AuditOppErrorCode = 'invalid-format' | 'untrainable' | 'age-too-low' | 'invalid-techs' | 'stale-techs';

export type ResolvedAuditOpponent =
  | { readonly status: 'empty' }
  | {
      readonly status: 'error';
      readonly code: AuditOppErrorCode;
      readonly raw: string | null;
      readonly unit?: Unit;
      readonly owner?: Unit;
      readonly civ?: string;
      readonly age?: number;
      readonly earliestAge?: number;
      readonly invalidTechIds?: readonly number[];
      readonly needsCanonicalSort?: boolean;
    }
  | {
      readonly status: 'ready';
      readonly spec: AuditOppSpec;
      readonly canonicalOpp: string;
      readonly needsCanonicalSort: boolean;
      readonly resolved: ResolvedUnitOrForm;
      readonly minAge: number;
      readonly sel: ReadonlySet<number>;
      readonly selectedTechIds: readonly number[];
      readonly selectedTechs: readonly Tech[];
      readonly stats: StatSet;
      readonly fighter: Fighter;
      readonly effectiveCost: Cost;
      readonly unitTotalCost: number;
      readonly trainCount: number;
      readonly isCostEstimate: boolean;
      readonly isZeroCost: boolean;
    };

export interface AuditHitDirection {
  readonly applicable: boolean;
  readonly dmgBefore: number;
  readonly dmgAfter: number;
  readonly fullBefore: number;
  readonly fullAfter: number;
  readonly expBefore: number;
  readonly expAfter: number;
  readonly fullDelta: number;
  readonly expDelta: number;
  readonly timeBefore: number | null;
  readonly timeAfter: number | null;
  readonly dpsBefore: number | null;
  readonly dpsAfter: number | null;
}

export interface AuditCostInfo {
  readonly state: 'normal' | 'discounted' | 'free' | 'unverified';
  readonly cost: Cost | null;
  readonly baseCost: Cost;
  readonly total: number | null;
  readonly baseTotal: number;
  readonly time: number;
  readonly reason: string;
  readonly unverifiedCount: number;
  readonly freeCount: number;
}

export interface AuditBudgetInfo {
  readonly effectiveN: number;
  readonly nAdjustedForPair: boolean;
  readonly myTrainCount: number;
  readonly oppTrainCount: number;
  readonly totalBudget: number | null;
  readonly oppM: number | null;
  readonly oppClampedMax: boolean;
  readonly oppClampedMin: boolean;
  readonly theoreticalK: number | null;
  readonly theoreticalPairs: number | null;
  readonly theoreticalRem: number | null;
  readonly actualL: number | null;
  readonly actualPairs: number | null;
  readonly actualRem: number | null;
  readonly cappedAtMax: boolean;
  readonly zeroCostBlocked: 'none' | 'self' | 'opp';
}

export interface AuditLinks {
  readonly pkApplicable: boolean;
  readonly twoDTechHref: string | null;
  readonly twoDExtraHref: string | null;
  readonly twoDFallbackMessage: string | null;
  readonly oneVOneHref: string | null;
  readonly oneVOneDisabledReason: string | null;
}

export interface AuditClassification {
  readonly bucket: AuditBucket;
  readonly subLabel: string;
  readonly note: string | null;
  readonly isTargetRelevant: boolean;
  readonly pkApplicable: boolean;
  readonly dims: readonly AuditNonHtkDim[];
  readonly hasRofOrAcc: boolean;
  readonly specialMechanisms: readonly string[];
  readonly extraMechanismBadge: string | null;
  readonly onlyExpectedGain: boolean;
  readonly outOfScopeKind: AuditOutOfScopeKind | null;
  readonly isNeutralOneWay: boolean;
}

export interface AuditTechRow {
  readonly tech: Tech;
  readonly catalogIndex: number;
  readonly classification: AuditClassification;
  readonly cost: AuditCostInfo;
  readonly attack: AuditHitDirection;
  readonly defense: AuditHitDirection;
  readonly exchangeGain: number;
  readonly roiPer100: number | null;
  readonly budget: AuditBudgetInfo;
  readonly links: AuditLinks;
}

export interface AuditPrereqChainRow {
  readonly tech: Tech;
  readonly catalogIndex: number;
  readonly missingPrereqs: readonly Tech[];
  readonly chainCost: AuditCostInfo;
  readonly chainAttack: AuditHitDirection;
  readonly chainDefense: AuditHitDirection;
  readonly chainExchangeGain: number;
  readonly marginalCost: AuditCostInfo;
  readonly marginalAttack: AuditHitDirection;
  readonly marginalDefense: AuditHitDirection;
  readonly marginalExchangeGain: number;
  readonly marginalClassification: AuditClassification;
  readonly isMusketeerArmorNote: boolean;
}

export interface AuditResult {
  readonly myUnit: Unit;
  readonly myOwner: Unit;
  readonly myCiv: string;
  readonly myAge: number;
  readonly myStats: StatSet;
  readonly myEffectiveCost: Cost;
  readonly myUnitTotalCost: number;
  readonly myTrainCount: number;
  readonly myIsSubform: boolean;
  readonly myIsCostEstimate: boolean;
  readonly myIsZeroCost: boolean;
  readonly myCanAttack: boolean;
  readonly oppCanAttack: boolean;
  readonly bothNoAttack: boolean;
  readonly requestedN: number;
  readonly effectiveN: number;
  readonly opp: Extract<ResolvedAuditOpponent, { status: 'ready' }>;
  readonly directRows: readonly AuditTechRow[];
  readonly buckets: Readonly<Record<AuditBucket, readonly AuditTechRow[]>>;
  readonly prereqRows: readonly AuditPrereqChainRow[];
  readonly totalCandidateCount: number;
}

export function formatAuditOppSpec(spec: AuditOppSpec): string {
  const techs = Array.isArray(spec.techs) ? [...new Set(spec.techs)].sort((a, b) => a - b).join('-') : spec.techs;
  return `${spec.uid}.${spec.civ}.${spec.age}.${techs}`;
}
