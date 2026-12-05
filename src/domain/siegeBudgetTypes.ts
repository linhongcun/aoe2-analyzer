/** issue 1873：同预算拆建筑横向对照的纯类型与视图常量（无运行时外部依赖）。 */
import type { SiegeBdrBreakdown, SiegeRegenInfo, SiegeTargetAge, SiegeUnbreakableInfo } from './siege';
import type { Building, Cost, Tech, Trees, Unit } from './types';

export type SiegeBudgetEraView = 'imperial' | 'castle';
export type SiegeBudgetTechPreset = 'full' | 'none';

export const SIEGE_BUDGET_IMPERIAL_UNITS: readonly number[] = [548, 1746, 331, 1942, 36, 1709];
export const SIEGE_BUDGET_CASTLE_UNITS: readonly number[] = [1258, 1744, 280];

export interface SiegeBudgetCatalog {
  readonly units: readonly Unit[];
  readonly unitById: Record<number, Unit>;
  readonly buildings: readonly Building[];
  readonly techs: readonly Tech[];
  readonly techById: Record<number, Tech>;
  readonly trees: Trees;
}

export interface SiegeBudgetCompareInput {
  readonly targetBuilding: Building;
  readonly defenderCiv: string;
  readonly targetAge: SiegeTargetAge;
  readonly armor: readonly number[];
  readonly budget: number;
  readonly eraView: SiegeBudgetEraView;
  readonly techPreset: SiegeBudgetTechPreset;
  readonly onlyCurrentCiv: boolean;
  readonly currentCiv: string;
  readonly castleFreeOnly: boolean;
  readonly catalog: SiegeBudgetCatalog;
}

export interface SiegeBudgetRowBase {
  readonly key: string;
  readonly unitId: number;
  readonly unitZh: string;
  readonly counter: '头' | '台';
  readonly attackerAge: SiegeTargetAge;
  readonly repCiv: string;
  readonly civs: readonly string[];
  readonly isGenericGroup: boolean;
  readonly schemeLabel: string;
  readonly techIds: readonly number[];
  readonly techNames: readonly string[];
  readonly unitCost: Cost;
  readonly unitTotal: number;
  readonly rawCount: number;
  readonly count: number;
  readonly cappedByMaxCount: boolean;
  readonly spent: number;
  readonly remain: number;
  readonly requiresCastle: boolean;
  readonly upgradeCost: Cost;
  readonly techCost: Cost;
  readonly requiresChemistryUnlock: boolean;
}

export interface SiegeBudgetBreakableRow extends SiegeBudgetRowBase {
  readonly kind: 'breakable';
  readonly rank: number;
  readonly tied: boolean;
  readonly damage: number;
  readonly hits: number;
  readonly gameSeconds: number;
  readonly realSeconds: number;
  readonly targetHp: number;
  readonly isFirstVolleyKill: boolean;
  readonly bdr?: SiegeBdrBreakdown;
  readonly regen?: SiegeRegenInfo;
}

export interface SiegeBudgetUnbreakableRow extends SiegeBudgetRowBase {
  readonly kind: 'unbreakable';
  readonly unbreakable: SiegeUnbreakableInfo;
}

export interface SiegeBudgetInsufficientRow extends SiegeBudgetRowBase {
  readonly kind: 'insufficient';
}

export interface SiegeBudgetUntrainableRow {
  readonly kind: 'untrainable';
  readonly key: string;
  readonly unitId: number;
  readonly unitZh: string;
  readonly civ: string;
  readonly civZh: string;
  readonly reason: string;
}

export interface SiegeBudgetUnverifiedRow {
  readonly kind: 'unverified';
  readonly key: string;
  readonly unitId: number;
  readonly unitZh: string;
  readonly attackerAge: SiegeTargetAge;
  readonly repCiv: string;
  readonly civs: readonly string[];
  readonly isGenericGroup: boolean;
  readonly schemeLabel: string;
  readonly techIds: readonly number[];
  readonly techNames: readonly string[];
  readonly reason: string;
}

export type SiegeBudgetCompareResult =
  | { status: 'target-unbuildable'; reason: string }
  | { status: 'target-missing-data'; reason: string }
  | {
      status: 'ok';
      targetHp: number | null;
      bdrRate: number;
      regenPerMin: number;
      breakable: readonly SiegeBudgetBreakableRow[];
      unbreakable: readonly SiegeBudgetUnbreakableRow[];
      insufficientBudget: readonly SiegeBudgetInsufficientRow[];
      untrainable: readonly SiegeBudgetUntrainableRow[];
      unverified: readonly SiegeBudgetUnverifiedRow[];
      totalCandidateGroups: number;
      emptyByFilter: boolean;
    };
