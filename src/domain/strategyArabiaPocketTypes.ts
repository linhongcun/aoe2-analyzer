/**
 * 阿拉伯中路斥候与骑兵支援纯领域类型契约（issue 2674）。
 */
import type { MapMatchSize, TileRange } from './mapModelTypes';
import type { ProductionResult } from './production';
import type { StrategyLinkResult } from './strategyDeepLinks';
import type { Cost } from './types';
import type { PocketAge } from './strategyArabiaPocketCodec';

export interface PocketRouteEval {
  readonly routeId: string;
  readonly roleTitle: string;
  readonly endpoints: string;
  readonly range: TileRange | null;
  readonly tiles: number | null;
  readonly travelSec: number | null;
  readonly walkSec: number | null;
  readonly savedSec: number | null;
}

export interface PocketUnitAlert {
  readonly tone: 'danger' | 'warn' | 'info';
  readonly text: string;
}

export interface PocketUnitPanel {
  readonly unitId: number;
  readonly zh: string;
  readonly buildingId: number;
  readonly buildingZh: string;
  readonly hp: number;
  readonly atk: number;
  readonly ma: number;
  readonly pa: number;
  readonly rof: number;
  readonly spd: number;
  readonly trainTimeSec: number;
  readonly cost: Cost;
  readonly unitOptions: readonly number[];
  readonly alerts: readonly PocketUnitAlert[];
}

export interface PocketReseedInfo {
  readonly status: 'ok' | 'pending' | 'khitan' | 'unknown';
  readonly isPasture: boolean;
  readonly woodCost: number | null;
  readonly foodPerPatch: number | null;
  readonly woodPerFood: number | null;
  readonly woodPerMin: number | null;
  readonly lumberjacks: number | null;
  readonly woodRatePerMin: number | null;
  readonly pendingReason: string | null;
}

export interface PocketOneTimeItem {
  readonly key: string;
  readonly zh: string;
  readonly cost: Cost | null;
  readonly timeSec: number | null;
  readonly kind: 'tech' | 'upgrade';
  readonly note?: string;
}

export interface PocketFixedDivisionRow {
  readonly key: string;
  readonly label: string;
  readonly totalVillagers: number;
  readonly foodSpend: number;
  readonly woodSpend: number;
  readonly goldSpend: number;
  readonly reseedBase175: number;
  readonly reseedYoke250: number;
}

export interface PocketMapMetrics {
  readonly openArcP50: number | null;
  readonly openArcP10: number | null;
  readonly openArcP90: number | null;
  readonly blockedRatioP50: number | null;
  readonly midfieldElevP50: number | null;
  readonly deerRatio: number | null;
  readonly chickenRatio: number | null;
  readonly card2Label: string;
  readonly card2Range: TileRange | null;
  readonly card3Label: string;
  readonly card3Range: TileRange | null;
  readonly card3ScoutSavedSec: number | null;
  readonly primaryRoute: PocketRouteEval;
  readonly secondaryRoute: PocketRouteEval | null;
  readonly enemyPocketTiles: number | null;
  readonly enemyPocketP50: number | null;
}

export interface ArabiaPocketComputation {
  readonly age: PocketAge;
  readonly civ: string;
  readonly size: MapMatchSize;
  readonly effectiveTechs: readonly number[];
  readonly autoFreeTechs: readonly number[];
  readonly panel: PocketUnitPanel;
  readonly mapMetrics: PocketMapMetrics;
  readonly ledger: {
    readonly ecoTechs: readonly number[];
    readonly freeEcoTechs: readonly number[];
    readonly prodMilitaryOnly: ProductionResult;
    readonly prodWithTc: ProductionResult;
    readonly reseed: PocketReseedInfo;
    readonly oneTimeItems: readonly PocketOneTimeItem[];
    readonly oneTimeTotal: Cost;
    readonly polesNote: string | null;
    readonly fixedDivisionRows: readonly PocketFixedDivisionRow[];
  };
  readonly links: {
    readonly maps: StrategyLinkResult;
    readonly flank: StrategyLinkResult;
    readonly production: StrategyLinkResult;
    readonly sandbox: StrategyLinkResult;
  };
}
