import type { RelicIncomeData } from './relicIncome';
import type { GatherRes } from './realCost';
import type { FrontlineSpendQuote } from './frontlineRoute';

export type FoodGatherTask = 'farm' | 'berries' | 'sheep' | 'hunt' | 'fish';
export type FishingSource = 'deep' | 'trap' | 'shore';
export type SupplyExternalSourceKind = 'relic' | 'fishing-ship' | 'facility';

export interface ProductionCivSupplyConfig {
  feitoria?: string;
  churchAura?: GatherRes[];
  millSheep?: string;
  millCows?: string;
  tuntianSoldiers?: string;
  vineyards?: boolean;
  paperMoney?: boolean;
  tuntian?: boolean;
  /** 撒克逊资源点木转石建成节奏（0..15，0.5 步进，issue 2636）。 */
  saxonsDropOffRate?: string;
}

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
  /** issue 1849 文明专属供给状态；缺省或全默认值时等价零配置。 */
  civSpecific?: ProductionCivSupplyConfig;
}

export interface ProductionCalculateOptions {
  relicData?: RelicIncomeData | null;
  relicLoadError?: boolean;
  /** 生产业务侧预计算的前线四资源支出（issue 2636）；config.frontline 非空而缺有效报价时显式报错。 */
  frontline?: FrontlineSpendQuote;
  /** 内部纯采集对照开关：跳过黑暗常驻被动副产（蜀伐木附食 / 波兰采石附金），仅供策略对照使用。 */
  disablePassiveByproducts?: boolean;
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
export const SUPPLY_FEITORIA_MAX = 10;
export const SUPPLY_LIVESTOCK_MAX = 30;
export const SUPPLY_TUNTIAN_MAX = 200;
export const SUPPLY_SAXONS_DROPOFF_MAX = 15;
export const SUPPLY_SAXONS_DROPOFF_STEP = 0.5;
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
  detail?: string;
  perWorkerPerMin?: number;
  kind?: 'vineyards' | 'paper-money';
}

export interface SupplyResourceLedger {
  key: GatherRes;
  spend: number;
  external: number;
  byproduct: number;
  netGap: number;
  surplus: number;
  income: number;
  baseIncome: number;
  villagers: number;
  rounded: number;
}

type SupplyFacilityKind = 'feitoria' | 'gurjara-mill' | 'tuntian';

export interface SupplyFacilityEntity {
  kind: SupplyFacilityKind;
  label?: string;
  count: number;
  population: number;
  minMills?: number;
}

export interface SupplyFacilityPop {
  kind: SupplyFacilityKind;
  label?: string;
  count: number;
  unitPop?: number;
  population: number;
}

export interface CivSupplyLedgerMeta {
  churchAura: readonly GatherRes[];
  churchMultiplier: number;
  gurjaraMinMills: number;
  khitanPasture: boolean;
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
  savedPopulation: number;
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
  civMeta?: CivSupplyLedgerMeta;
  /** 撒克逊资源点 1465 自身返石之前、扣完其他外供后的石料缺口（issue 2636）。 */
  stoneGapBeforeDropOff?: number;
}

export interface SupplyFieldErrors {
  relics?: string;
  ships?: string;
  feitoria?: string;
  millSheep?: string;
  millCows?: string;
  tuntianSoldiers?: string;
  saxonsDropOffRate?: string;
}

export const emptySupplyLedger = (): ProductionSupplyLedger => ({
  resources: [],
  externalItems: [],
  byproductItems: [],
  entities: { villagers: 0, fishingShips: 0, relics: 0, facilities: [] },
  population: { villagers: 0, villagerUnitPop: 1, fishingShips: 0, relics: 0, facilities: [], total: 0 },
  sameRateBaselineVillagers: 0,
  savedVillagers: 0,
  savedPopulation: 0,
  pureShips: null,
  fishing: { foodPerShipPerMin: 0, goldPerShipPerMin: 0, foodTotalPerMin: 0, goldTotalPerMin: 0, ratioGold: 0 },
  relicPerItem: {},
});
