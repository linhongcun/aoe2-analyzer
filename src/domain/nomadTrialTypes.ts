/**
 * 标准游牧（Nomad）1v1 首民试算结果类型、里程碑、缺口与常量契约。
 * 纯类型模块：零运行时耦合，供 nomadTrial.ts 与沙盘 UI 共享。
 */
import type { Stock } from './buildSim';
import type { SimCashflowEvent } from './buildSimLedgerTypes';
import type { DistanceTier, MapPhysicalModel } from './mapModelTypes';
import type { NomadTrialFailureCodeKind, ResolvedOpeningState } from './sandboxStartTypes';

export const NOMAD_WALK_TIER_QUANTILE_KEY = {
  min: 'p10',
  typical: 'p50',
  max: 'p90',
} as const satisfies Record<DistanceTier, 'p10' | 'p50' | 'p90'>;

export const NOMAD_TIER_LABELS: Readonly<Record<DistanceTier, string>> = Object.freeze({
  min: '近档',
  typical: '中档',
  max: '远档',
});

export type NomadTrialOutcomeStatus =
  | 'completed'
  | 'cannot_drop_tc'
  | 'cannot_train_food'
  | 'cannot_train_pop'
  | 'blocked';

export interface NomadTrialDeficit {
  readonly res: 'food' | 'wood' | 'stone';
  readonly need: number;
  readonly have: number;
  readonly shortfall: number;
}

export interface NomadTrialMilestone {
  readonly kind:
    | 'converge_start'
    | 'tc_foundation'
    | 'tc_complete'
    | 'post_tc_grant'
    | 'post_tc_bonus_villagers'
    | 'post_tc_bonus_building'
    | 'loom_start'
    | 'loom_complete'
    | 'first_vil_queue'
    | 'first_vil_complete';
  readonly atSec: number;
  readonly engineTick: number;
  readonly labelZh: string;
  readonly detailZh: string;
  readonly cashflowSeq: number | null;
  readonly afterStock: Readonly<Stock>;
  readonly popUsed: number;
  readonly popCap: number;
}

export interface NomadFirstVillagerTrialResult {
  readonly kind: 'nomad_first_vil_trial';
  readonly status: NomadTrialOutcomeStatus;
  readonly civ: string;
  readonly tier: DistanceTier;
  readonly walkToTcMaxTiles: number | null;
  readonly villagerSpeedTilesPerSec: number | null;
  readonly opening: ResolvedOpeningState;
  readonly tcCost: Readonly<Stock>;
  readonly tcBuildDurationSec: number | null;
  readonly loomTiming: 'none' | 'dark' | 'feudal';
  readonly loomExecuted: boolean;
  readonly loomSkippedReasonZh: string | null;
  readonly tcDropAtSec: number | null;
  readonly tcCompleteAtSec: number | null;
  readonly loomCompleteAtSec: number | null;
  readonly firstVilQueueAtSec: number | null;
  readonly firstVilCompleteAtSec: number | null;
  readonly startVillagers: number;
  readonly postTcVillagers: number;
  readonly endVillagers: number;
  readonly startStock: Readonly<Stock>;
  readonly afterTcDropStock: Readonly<Stock> | null;
  readonly endStock: Readonly<Stock>;
  readonly milestones: readonly NomadTrialMilestone[];
  readonly cashflowEvents: readonly SimCashflowEvent[];
  readonly deficits: readonly NomadTrialDeficit[];
  readonly blockedReason: {
    readonly failureCode: NomadTrialFailureCodeKind | 'map_conflict';
    readonly headlineZh: string;
    readonly detailZh: string;
    readonly canManualStockFill: boolean;
    readonly canViewFranksExample: boolean;
  } | null;
  readonly replayReference: {
    readonly sampleMatchCount: number;
    readonly observationCount: number;
    readonly tcDropFoundationSec: { readonly p10: number; readonly p50: number; readonly p90: number };
    readonly tcFirstVillagerQueueSec: { readonly p10: number; readonly p50: number; readonly p90: number };
    readonly upperBoundCaveatZh: string;
  } | null;
  readonly preservedGoalNoteZh: string;
}

export interface NomadProviderFactoryOptions {
  readonly modelOverride?: MapPhysicalModel | null;
  readonly publicEnabledOverride?: boolean;
  readonly supplyVerifiedOverride?: boolean;
  readonly unverifiedRuleZh?: string | null;
}
