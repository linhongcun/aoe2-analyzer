import type { RelicIncomeData } from './relicIncome';
import type { GatherRes } from './realCost';

export type FoodGatherTask = 'farm' | 'berries' | 'sheep' | 'hunt' | 'fish';
export type FishingSource = 'deep' | 'trap' | 'shore';
export type SupplyExternalSourceKind = 'relic' | 'fishing-ship' | 'facility';

export interface ProductionSupplyConfig {
  enabled: boolean;
  relics: string;
  atheism: boolean;
  ships: string;
  fishSource: FishingSource;
  fishWalk: number;
  fishTechs: number[];
  foodTask: FoodGatherTask;
  mahayana: boolean;
  grandTrunkRoad?: boolean;
  /** issue 1849 预留槽位；本期只允许缺省或空对象。 */
  civSpecific?: Readonly<Record<string, never>>;
}

export interface ProductionCalculateOptions {
  relicData?: RelicIncomeData | null;
  relicLoadError?: boolean;
}

export const DEFAULT_PRODUCTION_SUPPLY: ProductionSupplyConfig = {
  enabled: false,
  relics: '0',
  atheism: false,
  ships: '0',
  fishSource: 'deep',
  fishWalk: 3,
  fishTechs: [],
  foodTask: 'farm',
  mahayana: false,
};

export const SUPPLY_RELIC_MAX = 20;
export const SUPPLY_SHIP_MAX = 100;
export const SUPPLY_FISH_WALKS = [0, 1, 2, 3, 4, 5, 7, 10] as const;
export const SUPPLY_FISH_TECH_IDS = [906, 65] as const;
export const SUPPLY_FOOD_TASKS = ['farm', 'berries', 'sheep', 'hunt', 'fish'] as const satisfies readonly FoodGatherTask[];
export const SUPPLY_FISH_SOURCES = ['deep', 'trap', 'shore'] as const satisfies readonly FishingSource[];
export const SUPPLY_RESOURCE_ORDER = ['Stone', 'Wood', 'Food', 'Gold'] as const satisfies readonly GatherRes[];
export const LEDGER_RESOURCE_ORDER = ['Food', 'Wood', 'Gold', 'Stone'] as const satisfies readonly GatherRes[];

export interface SupplyExternalItem {
  sourceKind: SupplyExternalSourceKind;
  resource: GatherRes;
  amount: number;
  count: number;
  label: string;
}

export interface SupplyByproductItem {
  source: GatherRes;
  target: GatherRes;
  ratio: number;
  amount: number;
  label: string;
}

export interface SupplyResourceLedger {
  key: GatherRes;
  spend: number;
  external: number;
  byproduct: number;
  netGap: number;
  surplus: number;
  income: number;
  villagers: number;
  rounded: number;
}

export interface SupplyFacilityEntity {
  kind: string;
  label?: string;
  count: number;
  population: number;
}

export interface SupplyFacilityPop {
  kind: string;
  label?: string;
  count: number;
  population: number;
}

export interface ProductionSupplyLedger {
  resources: SupplyResourceLedger[];
  externalItems: SupplyExternalItem[];
  byproductItems: SupplyByproductItem[];
  entities: {
    villagers: number;
    fishingShips: number;
    relics: number;
    facilities: readonly SupplyFacilityEntity[];
  };
  population: {
    villagers: number;
    villagerUnitPop: number;
    fishingShips: number;
    relics: number;
    facilities: readonly SupplyFacilityPop[];
    total: number;
  };
  sameRateBaselineVillagers: number;
  savedVillagers: number;
  pureShips: {
    ships: number;
    foodGapAfterOtherExternal: number;
    singleShipFoodPerMin: number;
    hasOtherFoodExternal: boolean;
  } | null;
  fishing: {
    foodPerShipPerMin: number;
    goldPerShipPerMin: number;
    foodTotalPerMin: number;
    goldTotalPerMin: number;
    ratioGold: number;
  };
  relicPerItem: Partial<Record<GatherRes, number>>;
}

export interface SupplyFieldErrors {
  relics?: string;
  ships?: string;
}

export const emptySupplyLedger = (): ProductionSupplyLedger => ({
  resources: [],
  externalItems: [],
  byproductItems: [],
  entities: { villagers: 0, fishingShips: 0, relics: 0, facilities: [] },
  population: { villagers: 0, villagerUnitPop: 1, fishingShips: 0, relics: 0, facilities: [], total: 0 },
  sameRateBaselineVillagers: 0,
  savedVillagers: 0,
  pureShips: null,
  fishing: { foodPerShipPerMin: 0, goldPerShipPerMin: 0, foodTotalPerMin: 0, goldTotalPerMin: 0, ratioGold: 0 },
  relicPerItem: {},
});
