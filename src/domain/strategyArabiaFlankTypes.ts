/**
 * 阿拉伯边路步弓专题纯类型定义（issue 2673）。
 * 严禁导入 React、features、sim2d 或 mapModels JSON。
 */
import type { MapMatchSize, TileRange } from './mapModelTypes';
import type { ProductionResult } from './production';
import type { SimTechResearchQuote } from './simResearchCost';
import type { StrategyLinkResult } from './strategyDeepLinks';
import type { Cost } from './types';
import type { FlankAge } from './strategyArabiaFlankCodec';

export interface FlankVolleyRow {
  readonly count: number;
  readonly volleys: number;
  readonly timeSec: number;
  readonly flightTimeSec: number;
  readonly damagePerArrow: number;
  readonly arrowsNeeded: number;
  readonly expected80TwoVolleyCount: number;
}

export interface FlankUnitPanel {
  readonly unitId: number;
  readonly zh: string;
  readonly isFallbackArcher: boolean;
  readonly hp: number;
  readonly atk: number;
  readonly ma: number;
  readonly pa: number;
  readonly range: number;
  readonly rof: number;
  readonly spd: number;
  readonly acc: number;
  readonly attackDelaySec: number;
  readonly projectileSpeed: number;
  readonly trainTimeSec: number;
  readonly cost: Cost;
  readonly costTotal: number;
  readonly exactCostTotal?: number;
  readonly volleyVsLoomVil: readonly FlankVolleyRow[];
  readonly volleyVsPlainVilOneShot: number;
}

export interface FlankFarmReseedInfo {
  readonly status: 'ok' | 'zero' | 'pending' | 'unknown' | 'khitan';
  readonly farmWoodCost: number | null;
  readonly foodPerFarm: number | null;
  readonly woodPerMin: number | null;
  readonly pendingReason: string | null;
  readonly khitan: {
    readonly woodCost: number;
    readonly currentFood: number | null;
    readonly ageFoodRef: readonly [number, number, number, number];
    readonly steadyRateClosed: boolean;
  } | null;
}

export interface FlankOneTimeItem {
  readonly techId: number;
  readonly zh: string;
  readonly cost: Cost | null;
  readonly state: SimTechResearchQuote['state'] | 'upgrade' | 'unavailable';
  readonly note?: string;
}

export interface FlankSupplyLedger {
  readonly prodRangesOnly: ProductionResult;
  readonly prodWithTc: ProductionResult;
  readonly activeProd: ProductionResult;
  readonly activeFoodSpend: number;
  readonly activeWoodSpend: number;
  readonly activeGoldSpend: number;
  readonly reseedActive: FlankFarmReseedInfo;
  readonly reseedNoYoke: FlankFarmReseedInfo;
  readonly reseedWithYoke: FlankFarmReseedInfo;
  readonly shuWoodFoodPerMin: number | null;
  readonly shuWoodFoodRatioPct: number | null;
  readonly shuWoodFoodFarmersWithSup: number | null;
  readonly shuWoodFoodFarmersBase: number | null;
  readonly ecoForProd: readonly number[];
}

export interface FlankMythRow {
  readonly key: string;
  readonly label: string;
  readonly foodSpend: number;
  readonly woodSpend: number;
  readonly goldSpend: number;
  readonly reseedWoodPerMin: number | null;
  readonly totalVillagers: number;
  readonly killLoomVilSec: number | null;
  readonly extraNote: string;
}

export interface FlankMapMetrics {
  readonly routeId: 'solo_to_enemy_tc' | 'flank_to_direct_enemy_tc';
  readonly routeLabel: string;
  readonly routeRange: TileRange | null;
  readonly selectedTiles: number | null;
  readonly gameSec: number | null;
  readonly realSec: number | null;
  readonly marchMissingReason: string | null;
  readonly openArcP50: number | null;
  readonly openArcP10: number | null;
  readonly openArcP90: number | null;
  readonly blockedRatioP50: number | null;
  readonly goldForwardRatio: number | null;
  readonly goldForwardIsFlank: boolean;
  readonly goldLowerRatio: number | null;
  readonly goldLowerIsFlank: boolean;
  readonly siteGoldTiles: number | null;
  readonly siteWoodTiles: number | null;
  readonly g2gTiles: number | null;
  readonly g2gAllTiles: number | null;
  readonly g2gIsFlank: boolean;
}

export interface ArabiaFlankComputation {
  readonly age: FlankAge;
  readonly civ: string;
  readonly size: MapMatchSize;
  readonly hasXbow: boolean;
  readonly missingPaddedArmor: boolean;
  readonly panel: FlankUnitPanel;
  readonly xbowUpgradeQuote: {
    readonly applicable: boolean;
    readonly cost: Cost | null;
    readonly baseCost: Cost;
    readonly discounted: boolean;
    readonly unavailableReason: string | null;
  };
  readonly oneTimeItems: readonly FlankOneTimeItem[];
  readonly oneTimeTotal: Cost;
  readonly ledger: FlankSupplyLedger;
  readonly mythRows: readonly FlankMythRow[];
  readonly mythFreeEcoTechIds: readonly number[];
  readonly mapMetrics: FlankMapMetrics;
  readonly links: {
    readonly maps: StrategyLinkResult;
    readonly production: StrategyLinkResult;
    readonly sandbox: StrategyLinkResult;
  };
}
