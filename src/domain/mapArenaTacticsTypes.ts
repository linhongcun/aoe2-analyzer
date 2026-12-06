/**
 * 竞技场 1v1 五类全数据驱动实算战术推演纯领域契约类型。
 * 与 mapArenaTactics.ts 共同保持纯领域边界（零 React / features 依赖）。
 */
import type {
  BreachLedgerResult,
  ForwardDropLedgerResult,
  MapAnalysisContext,
  RangeCoverageResult,
  RelicControlLedgerResult,
  TravelTimeResult,
} from './mapAnalysisTypes';
import type { DedupedDefenderCaveat } from './mapAnalysisDisplay';
import type {
  DistanceTier,
  MapBackGoldReference,
  MapEnemyGoldPosition,
  MapHerdPresetId,
  MapHerdPresetSummary,
  MapPhysicalModel,
  MapStartingAssetSummary,
  MapZoneResourceSummary,
} from './mapModelTypes';

export type { MapEnemyGoldPosition };

export interface MapArenaTacticsInput {
  readonly model: MapPhysicalModel;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly civ: string;
  readonly opp: string;
  readonly age: 2 | 3 | 4;
  readonly seed: DistanceTier;
  readonly builders: number;
  readonly relics: number;
  readonly rmin: 10 | 20;
  readonly herd?: MapHerdPresetId;
  readonly goldpos?: MapEnemyGoldPosition;
  readonly castleOffenseMainGoldCoverage: RangeCoverageResult;
  readonly forwardDrop: ForwardDropLedgerResult;
  readonly breachWall: readonly BreachLedgerResult[];
  readonly breachGate: readonly BreachLedgerResult[];
  readonly relicControl: RelicControlLedgerResult | null;
  readonly relicEscortNearest: TravelTimeResult | null;
  readonly relicEscortFarthest: TravelTimeResult | null;
  readonly zoneSummary: MapZoneResourceSummary;
  readonly startingAssetsSelf: MapStartingAssetSummary;
  readonly relicStatus: 'loading' | 'ready' | 'error';
}

export interface ArenaCastleDropCardModel {
  readonly kind: 'castleDrop';
  readonly ageLocked: boolean;
  readonly goldpos: MapEnemyGoldPosition;
  readonly backGoldRef: MapBackGoldReference | null;
  readonly coverage: RangeCoverageResult;
  readonly forwardCastle: ForwardDropLedgerResult | null;
  readonly insideStoneCap: number | null;
  readonly castleStoneShare: number | null;
  readonly civHighlights: readonly string[];
  readonly constructionLink: string | null;
  readonly boundaries: readonly string[];
}

export interface ArenaBreachTacticRow {
  readonly unitId: number;
  readonly unitName: string;
  readonly verified: boolean;
  readonly wall: BreachLedgerResult;
  readonly gate: BreachLedgerResult | null;
  readonly wallSiegeLink: string | null;
  readonly gateSiegeLink: string | null;
  readonly unitLink: string;
}

export interface ArenaWallBreachCardModel {
  readonly kind: 'wallBreach';
  readonly feudalLocked: boolean;
  readonly wallHp: number | null;
  readonly gateHp: number | null;
  readonly verifiedRows: readonly ArenaBreachTacticRow[];
  readonly unverifiedRows: readonly ArenaBreachTacticRow[];
  readonly defenderCaveats: readonly DedupedDefenderCaveat[];
  readonly boundaries: readonly string[];
}

export type ArenaStoneWallEnclosure =
  | { readonly allowed: false; readonly blockedReasonZh: string }
  | {
      readonly allowed: true;
      readonly tileCount: 4;
      readonly totalStone: number;
      readonly singleVilBuildSec: number;
      readonly civNote: string | null;
    };

export interface ArenaRelicControlCardModel {
  readonly kind: 'relicControl';
  readonly feudalMonkLocked: boolean;
  readonly escortNearest: TravelTimeResult | null;
  readonly escortFarthest: TravelTimeResult | null;
  readonly relicStatus: 'loading' | 'ready' | 'error';
  readonly relicControl: RelicControlLedgerResult | null;
  readonly stoneWallEnclosure: ArenaStoneWallEnclosure;
  readonly lithuanianRule: { readonly active: boolean; readonly maxAttackBonus: number; readonly applicableUnitIds: readonly number[] } | null;
  readonly civNotes: readonly string[];
  readonly relicToolLink: string | null;
  readonly boundaries: readonly string[];
}

export interface ArenaInsideBoomCardModel {
  readonly kind: 'insideBoom';
  readonly freeEarlyEnclosure: boolean;
  readonly herd: MapHerdPresetId;
  readonly herdPreset: MapHerdPresetSummary | null;
  readonly naturalFoodBaseNet: number;
  readonly naturalFoodCivNet: number | null;
  readonly insideGoldCap: number | null;
  readonly insideGoldWarnAt: number | null;
  readonly insideStoneCap: number | null;
  readonly insideStoneWarnAt: number | null;
  readonly customPlannerLink: string;
  readonly fcTemplateLink: string;
  readonly boundaries: readonly string[];
}

export type BackForestCutTier = 'range_aoe' | 'castle_early_elephant' | 'point_fallback';

export interface BackForestCutOption {
  readonly unitId: number;
  readonly unitName: string;
  readonly tier: BackForestCutTier;
  readonly unlockAge: number;
  readonly unlockedAtCurrentAge: boolean;
  readonly cost: { readonly food: number; readonly wood: number; readonly gold: number; readonly stone: number };
  readonly speed: number;
  readonly unitLink: string;
}

export interface ArenaBackForestCutCardModel {
  readonly kind: 'backForestCut';
  readonly earlyCastleCapable: boolean;
  readonly unlockedNow: boolean;
  readonly fallbackOnly: boolean;
  readonly earliestAge: number;
  readonly options: readonly BackForestCutOption[];
  readonly boundaries: readonly string[];
}

export interface MapArenaTacticsModel {
  readonly castleDrop: ArenaCastleDropCardModel;
  readonly wallBreach: ArenaWallBreachCardModel;
  readonly relicControl: ArenaRelicControlCardModel;
  readonly insideBoom: ArenaInsideBoomCardModel;
  readonly backForestCut: ArenaBackForestCutCardModel;
}
