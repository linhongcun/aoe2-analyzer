import { buildOrders as ALL_BOS } from '../data/buildOrders';
import type { ArmenianInfrastructure, ArmenianRawTech } from './armenianEconomy';
import { armenianResearchSites, armenianSiteName } from './armenianEconomy';
import { trainingUnitAge } from './availabilityAge';
import { bengaliRewardsForReachedAge, type BengaliSpawnContext } from './bengaliEconomy';
import { hasActiveHarassmentEvents } from './buildHarassment';
import { createHarassmentRuntime, createSimResourceLedger } from './buildHarassmentRuntime';
import type {
  BuildHarassmentReport,
  BuildSimLedgerOptions,
  HarassmentEvent,
  HarassmentLedgerSnapshot,
  HarassmentMapGoldDefaults,
  HarassmentMultiTcHooks,
} from './buildHarassmentTypes';
import { createMineExtractionTracker, type BuildMineralExtraction, type MineCapsInput } from './buildMineDepletion';
import type { Action, BuildOrder, Task } from './buildOrder';
import { createCampOwnershipTracker, type UnboundCampBindingContext } from './buildSimCampOwnership';
import {
  CAMP_PAYBACK_DEFAULTS,
  resolveCampBuildingForTask,
  selectBestAutoCampExpansion,
  type AutoCampCandidateInput,
} from './buildSimCampPayback';
import {
  EXPANDABLE_CAMP_TASKS,
  allowedCampTasksForBuilding,
  campDropWalkTiles,
  isCampResourceTask,
  type CampResourceTask,
  type ExpandableCampTask,
} from './buildSimCampSlots';
import {
  calibratedFarmRingTrip,
  evaluateAutoFarmAnchor,
  resolveFarmAnchorBuildingForCiv,
  selectBestPhase2AutoAction,
  summarizeEndFarmRings,
  type FarmRingEndSummary,
  type FarmRingIndex,
  type Phase2AutoActionCandidate,
} from './buildSimFarmRings';
import {
  canBuildingServeCampAssignment,
  computeWoodlineGrossDelta,
  evaluateMuleRelocate,
  evaluateWoodlineRefresh,
  isFixedWoodCampBuilding,
  isSettlementBuilding,
  pickMostDegradedFixedWoodZone,
  type BuildSimPhase2PolicyOptions,
  type CampAssignmentTask,
  type WoodlineEndZoneSnapshot,
} from './buildSimWoodline';
import { SAXONS_UNMODELED_NOTE_ZH, WU_UNMODELED_NOTE_ZH } from './buildSimNotes';
import { hasUniqueMayanTree } from './buildSimCivRules';
import { simScope, simSupport, techAtomicOk } from './buildSimCoverage';
import { applyEffects, applyMod, baseMods, RES_HUNT_FOOD, RES_START, UPGRADE_TECH_ID } from './buildSimEffects';
import { chooseDynamicWorkerTask, classifySpendCategory, createMacroLedgerRecorder } from './buildSimMacro';
import {
  createSimMarketState,
  hasCompletedMarket,
  MARKET_ASSUMPTION_ZH,
  MARKET_BUILDING_IDS,
  type BuildMarketFailureEvent,
  type BuildMarketTradeEvent,
} from './buildSimMarket';
import {
  civMechanism,
  mechanismAssumptions,
  mechanismFarmRate,
  mechanismGatherMarkerAllowed,
  mechanismRowAllowed,
  mechanismTeamRowAllowed,
  resolveBuilderMultiplier,
  resolveCivBuildingPop,
  rowApplication,
} from './buildSimMechanisms';
import {
  ALL_DROP_OFF_BUILDING_IDS,
  calibratedFarmTrip,
  dropOffWalkTiles,
  hasAnyDropOffForTask,
  normalizeSiteDistanceOverrides,
  resolveSiteDistances,
  type SiteDistances,
} from './buildSimPhysics';
import type { OpeningLedgerSummary, SimCashflowEvent, SimCashflowEventKind } from './buildSimLedgerTypes';
import {
  createBuildSimObservationRecorder,
  type MutableMuleRelocationHandle,
  type MutableStepActionHandle,
  type MutableUnitHandle,
} from './buildSimObservation';
import type { BuildSimObservationTrace } from './buildSimObservationTypes';
import { computeDeduplicatedPostTcGrant, createCashflowRecorder, partitionAge1RowsForZeroTc, type CashflowEventMeta } from './buildSimOpening';
import type { ResolvedOpeningState } from './sandboxStartConfig';
import { createWorkerPool, TASK_INDEX, type TaskPhysicsEntry, type WorkerAgent, type WorkerFoodDraw } from './buildSimWorkers';
import {
  classifyAllocFastBuckets,
  classifyWorkerPoolBuckets,
  createTimelineSeriesRecorder,
  finalizeTimelineSeries,
  isTimelineCombatUnit,
  type TimelineSeriesTrace,
} from './buildSimTimelineSeries';
import type { ChineseRawTech } from './chineseEconomy';
import { alignAggregatedFactor, civDiscountFactors } from './costPolicy';
import { createCustomSimRuntime } from './customBuildPlanner/customSimState';
import {
  cloneModsObj,
  computePreparedScopeKey,
  findBestStage1Checkpoint,
  type Stage1PrefixCache,
} from './buildSimStage1Checkpoint';
import type { CustomSimOptions, CustomTimelineTrace } from './customBuildPlanner/types';
import { HOUSE_ID, isAgeTech, isGsEcoRow, TC_BY_AGE, VILLAGER_UNIT_ID } from './gameIds';
import { effectiveGatherRate } from './gatherRate';
import { georgianResearchSites, type GeorgianInfrastructure, type GeorgianRawTech } from './georgianEconomy';
import type { GurjaraRawTech } from './gurjaraEconomy';
import type { JurchenRawTech } from './jurchenEconomy';
import type { KhmerFarm, KhmerPrerequisites, KhmerRawTeam, KhmerRawTech, KhmerRawTree } from './khmerEconomy';
import type { MapucheInfrastructure, MapucheRawTech } from './mapucheEconomy';
import { MARKET_DATA } from './market';
import type { PolishInfrastructure, PolishRawTech } from './polishEconomy';
import { RES_ZH } from './ratings';
import type { RomanFarm, RomanRawTeam, RomanRawTech, RomanRawTree } from './romanEconomy';
import type { SlavicFarm, SlavicRawTech, SlavicRawTree } from './slavicEconomy';
import { SPECIAL_INCOME, type SpecialRes } from './specialIncome';
import { trainingCycle } from './trainingCycle';
import { requiredTrainingUnlockTech } from './trainingUnlocks';
import { applyAggregatedResource } from './unitCost';
import { weiRewardsForCompletedResearch, type WeiSpawnContext } from './weiEconomy';

export { MAYAN_CAVALRY_TEMPLATE_NOTE, SHU_KNIGHT_TEMPLATE_NOTE } from './buildSimCivRules';
export {
  classifyCivEffect,
  IRRELEVANT_RES,
  simScope,
  simSupport,
  SOURCE_PENDING_CIVS,
  techAtomicOk,
  UNHANDLED_RES,
  unhandledEffects,
  unknownCivEffects,
  type EffectClass,
} from './buildSimCoverage';
export { applyMod, pushMod, type NumMod } from './buildSimEffects';
export { CIV_MECHANISM_KEYS } from './buildSimMechanisms';
export { civSimNotes } from './buildSimNotes';
export {
  calibratedFarmRate,
  resolveSiteDistances,
  SITE_DISTANCE_BOUNDS,
  SITE_DISTANCE_KEYS,
  SITE_DISTANCE_PRESETS,
  validateSiteDistances,
  type SiteDistanceKey,
  type SiteDistances,
} from './buildSimPhysics';
export type { BuildMarketFailureEvent, BuildMarketTradeEvent, BuildMineralExtraction, MineCapsInput };
export {
  findTimelineSeriesSampleAt,
  type TimelineSeriesSample,
  type TimelineSeriesTrace,
  type TimelineSeriesVillagers,
} from './buildSimTimelineSeries';

export type { OpeningLedgerSummary, SimCashflowEvent, SimCashflowEventKind } from './buildSimLedgerTypes';
export type { BuildSimObservationTrace, SimBuildingLifecycleRecord, SimStepActionRecord, SimUnitLifecycleRecord } from './buildSimObservationTypes';
export type { FarmRingEndSummary, WoodlineEndZoneSnapshot };

const VARANGIAN_INCOME = SPECIAL_INCOME.find((rule) => rule.flag === 'varangianGold');
const GATHER_LABEL_BY_RES: Readonly<Record<Res, string>> = { food: '食物交存', wood: '木材交存', gold: '黄金交存', stone: '石料交存' };
const BYPRODUCT_LABEL_BY_RES: Readonly<Record<Res, string>> = { food: '食物副产', wood: '木材副产', gold: '黄金副产', stone: '石料副产' };

export interface BuildSimRunOptions extends BuildSimLedgerOptions {
  includeAgeClickPop?: true;
  mineCaps?: MineCapsInput;
  opening?: ResolvedOpeningState;
  recordCashflow?: boolean;
  phase2Policy?: BuildSimPhase2PolicyOptions;
}
export type SimulateBuildCustom = CustomSimOptions | BuildSimRunOptions;

export type Res = 'food' | 'wood' | 'gold' | 'stone';
export type Stock = Record<Res, number>;
type Cost = Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>>;
export interface EffectRow {
  source: string;
  age: number;
  tech?: number;
  name?: string;
  requires?: number[];
  spawn?: WeiSpawnContext;
  ageSpawn?: BengaliSpawnContext;
  armenianTech?: ArmenianRawTech;
  georgianTech?: GeorgianRawTech;
  slavicTree?: SlavicRawTree;
  slavicTech?: SlavicRawTech;
  khmerTech?: KhmerRawTech;
  jurchenTech?: JurchenRawTech;
  chineseTech?: ChineseRawTech;
  mapucheTech?: MapucheRawTech;
  gurjaraTech?: GurjaraRawTech;
  romanTech?: RomanRawTech;
  romanTree?: RomanRawTree;
  romanTeam?: RomanRawTeam;
  polesTech?: PolishRawTech;
  khmerTree?: KhmerRawTree;
  khmerTeam?: KhmerRawTeam;
  effects: { kind: string; target?: string; attr?: string; op?: string; v?: number; res?: number; depRes?: number; resMode?: number; tech?: number; techName?: string }[];
}
export interface EcoData {
  resourceBaseline?: {
    farmFoodResource36: number | null;
    farmFoodDependencyResource69: number | null;
    fishTrapFoodResource88: number | null;
    consistentNonGaiaCivs: number;
    consistent: Record<string, boolean>;
  };
  resourceStorageEvidence?: Record<string, { unitId: number; resourceType: number; amount: number; flag: number }[]>;
  romanFarm?: RomanFarm;
  polesInfrastructure?: PolishInfrastructure;
  mapucheInfrastructure?: MapucheInfrastructure;
  armenianInfrastructure?: ArmenianInfrastructure;
  georgianInfrastructure?: GeorgianInfrastructure;
  slavicFarm?: SlavicFarm;
  khmerFarm?: KhmerFarm;
  khmerPrerequisites?: KhmerPrerequisites;
  fishingShip?: { unit: number; workRate: number; carry: number; speed: number; deepFishMultiplier?: number; fishTrapMultiplier?: number };
  villager: { trainTime: number; cost: Cost; speed: number; carry: number; tasks: Record<string, { workRate: number; carry: number }> };
  units: Record<string, { trainTime: number; at: number[]; cost: Cost; timeAt?: Record<string, number>; class?: number; trainCount?: number }>;
  buildings: Record<string, { buildTime: number; cost: Cost; class?: number }>;
  techs: Record<string, { researchTime: number; at: number; cost: Cost }>;
  ecoTechs: Record<string, { effects: EffectRow['effects']; at?: string }>;
  civEcoTechs?: Record<string, { civ: string; name?: string; en?: string; at?: string; age: number; researchTime?: number; cost?: Cost; effects: EffectRow['effects'] }>;
  ecoTechDisabledCivs?: Record<string, readonly string[]>;
  civEco: Record<string, EffectRow[]>;
  ageReq?: Record<string, { tech: number; req: AgeReqNode | null }>;
  animals?: Record<string, { unit: number; food: number }>;
  civSupply?: {
    readonly gurjaraMill?: {
      readonly livestock?: {
        readonly sheep?: { readonly unit: number; readonly food: number };
        readonly cow?: { readonly unit: number; readonly food: number };
      };
    };
  };
  buildingPop?: {
    readonly base: Record<string, number>;
    readonly civAdd: Record<string, { readonly tech: number; readonly effectId: number; readonly buildings: Record<string, number> }>;
    readonly team?: Record<string, Record<string, number>>;
  };
}
export type AgeReqNode = { n: number; of: AgeReqNode[] } | { b: number[]; zh: string } | { civ: string[] };

export function ageReqOk(node: AgeReqNode | null | undefined, built: ReadonlyMap<number, number>, civ: string): boolean {
  if (!node) return true;
  if ('b' in node) return node.b.some((b) => (built.get(b) ?? 0) > 0);
  if ('civ' in node) return node.civ.includes(civ);
  return node.of.filter((x) => ageReqOk(x, built, civ)).length >= node.n;
}

export function ageReqMain(node: AgeReqNode | null | undefined): { n: number; leaves: { b: number[]; zh: string }[] } | null {
  if (!node || !('of' in node)) return null;
  const leaves = (x: AgeReqNode): { b: number[]; zh: string }[] => ('b' in x ? [x] : 'of' in x ? x.of.flatMap(leaves) : []);
  let best: { n: number; leaves: { b: number[]; zh: string }[] } | null = null;
  const walk = (x: AgeReqNode) => {
    if (!('of' in x)) return;
    const direct = x.of.filter((y) => 'b' in y || 'of' in y);
    if (x.n >= 2 && (!best || direct.length > best.leaves.length)) best = { n: x.n, leaves: x.of.flatMap(leaves) };
    x.of.forEach(walk);
  };
  walk(node);
  return best;
}

export type UpgradeData = Record<number, [Cost, number]>;

export interface SimParams {
  walkTiles: number;
  nearTiles: number;
  idleThreshold: number;
  team: boolean;
  autoHouses: boolean;
  siteDistances?: Partial<SiteDistances>;
  harassmentEvents?: readonly HarassmentEvent[];
  harassmentMapGoldDefaults?: HarassmentMapGoldDefaults;
}
export const WALK = { min: 1, max: 10, presets: { near: 2, mid: 4, far: 7 }, default: 4 } as const;
export const DEFAULT_PARAMS: SimParams = { walkTiles: WALK.default, nearTiles: WALK.presets.near, idleThreshold: 2, team: false, autoHouses: true };
export const TC_BUSY_ZH: Record<'vil' | 'research', string> = { vil: '等城镇中心（在造村民）', research: '等城镇中心（在研究）' };

export interface Anomaly {
  type: 'idle_tc' | 'pop_block' | 'prereq_wait' | 'resource_short' | 'tc_busy' | 'timeout';
  busy?: 'vil' | 'research';
  missing?: string[];
  age?: number;
  need?: number;
  researchSite?: string;
  resource?: Res;
  shortfall?: number;
  waitSec?: number;
  from: number;
  to: number;
  reasonZh: string;
}
export interface ErrBand {
  early: number;
  late: number;
}
export interface TimelineStep {
  index: number;
  vils: number;
  action: 'train' | 'build' | 'research' | 'assign' | 'ageup' | 'market';
  entity?: { kind: 'unit' | 'tech' | 'building'; id: string };
  startAt: number;
  researchAt?: number;
  doneAt: number;
  cost?: Stock;
  errSec: ErrBand;
  stock: Stock;
  pop: { used: number; cap: number };
  villagers: { food: number; wood: number; gold: number; stone: number; build: number; idle: number };
  anomalies: Anomaly[];
}
export interface VillagerEvent {
  from: number;
  to: number;
  step: number;
  tcSlot?: number;
}
export interface CombatArmyBatch {
  readonly unitId: number;
  readonly buildingId: number;
  readonly startedAt: number;
  readonly doneAt: number | null;
  readonly source: 'order_step' | 'transition' | 'steady';
}
export interface CombatUnitUpgradeEvent {
  readonly toUnitId: number;
  readonly doneAt: number;
}
export interface CombatTimelineTrace {
  readonly startVillagers: number;
  readonly startTcCount?: number;
  readonly startScouts?: number;
  readonly armyBatches: readonly CombatArmyBatch[];
  readonly unitUpgrades: readonly CombatUnitUpgradeEvent[];
  readonly techDoneAt: Readonly<Record<number, number>>;
}
export interface MacroLedgerSample {
  readonly atSec: number;
  readonly reachedAge: 1 | 2 | 3 | 4;
  readonly activeTcCount: number;
  readonly aliveVillagers: number;
  readonly startVillagers: number;
  readonly paidVillagers: number;
  readonly bonusVillagers: number;
  readonly byTask: Readonly<Record<Res | 'build' | 'idle', number>>;
  readonly cumulativeGathered: Readonly<Stock>;
  readonly stock: Readonly<Stock>;
  readonly spentEco: Readonly<Stock>;
  readonly spentMilitary: Readonly<Stock>;
  readonly marketNet: Readonly<Stock>;
}
export interface MacroHorizonTrace {
  readonly horizonSec: number;
  readonly firstExtraTcStartAt: number | null;
  readonly samples: readonly MacroLedgerSample[];
  readonly autoFarmsBuilt: number;
  readonly autoHousesBuilt: number;
  readonly autoCampsBuilt?: number;
  readonly woodlineRefreshes?: number;
  readonly woodlineRefreshWoodSpent?: number;
  readonly woodlineRefreshBuildingId?: number | null;
  readonly muleRelocations?: number;
  readonly muleRelocationDowntimeVilSec?: number;
  readonly autoFarmAnchorsBuilt?: number;
  readonly concurrentAutoHouseEvents: number;
  readonly farmReseedWoodSpent: number;
  readonly woodlineEndZones?: readonly WoodlineEndZoneSnapshot[];
  readonly farmRingSummary?: FarmRingEndSummary;
}
export interface BonusVillagerEvent {
  at: number;
  tech: number;
  trigger: number;
  count: number;
  step: number;
  pop: { used: number; cap: number };
  task: Task | 'mixed' | null;
}
export interface BuildTimeline {
  villagerEvents?: VillagerEvent[];
  bonusVillagerEvents?: BonusVillagerEvent[];
  buildId: string;
  civ: string;
  variant: 'aggr' | 'cons' | null;
  params: SimParams & { carryModel: string };
  ageUps: { age: 'feudal' | 'castle' | 'imperial'; clickAt: number; reachAt: number; errSec: ErrBand; clickVils?: number; clickPop?: number }[];
  steps: TimelineStep[];
  buildingsDone: { building: number; at: number }[];
  anomalies: Anomaly[];
  tcIdleTotal: number;
  noHouses: boolean;
  housePaidAt: number[];
  skippedHouseSteps: number[];
  customTrace?: CustomTimelineTrace;
  marketTrades?: BuildMarketTradeEvent[];
  marketFailures?: BuildMarketFailureEvent[];
  mineralExtraction?: BuildMineralExtraction;
  harassmentReport?: BuildHarassmentReport;
  ledgerAtRequestedSec?: HarassmentLedgerSnapshot;
  combatTrace?: CombatTimelineTrace;
  macroTrace?: MacroHorizonTrace;
  readonly timelineSeries?: TimelineSeriesTrace;
  readonly cashflowEvents?: readonly SimCashflowEvent[];
  readonly openingLedger?: OpeningLedgerSummary;
  readonly observationTrace?: BuildSimObservationTrace;
  model: { version: string; assumptions: string[] };
}

export const MODEL_VERSION = 'm2-0.2';
export const ASSUMPTIONS = [
  '离散搬运与强交：采集民采满单趟携带量并走回投放点后整趟入库，不按连续滴灌提前入账；仅城镇中心周边食物（羊、野猪、鹿、农田）在点时代或造村民缺食物时允许强交，远端木、金、石、浆果与渔船严禁强交。',
  '农田实战校准：农田计入标准 3×3 田内走动、翻地换位与边缘回仓折损，并受农田建筑供给上限约束（通用无独轮约 6 人种田供 1 座城镇中心不断产）；按固定游戏数据规律近似，非客户端逐帧录屏统计。',
  '行军与引猪：新村民赴远端资源区、跨资源区转岗（按正交路径估算）与开局找羊均计真实移动耗时，在途零产出且跨资源转岗不结算未交仓余量；引野猪扣 1 名村民往返工时，推鹿默认由斥候完成、不扣村民工时。',
  '无营地时按地图站距回城镇中心，未设站距时按走距估算。有营地后，走距只调整摆位松紧，以 4 格为基准，不再叠加地图站距。',
  '同一营地内，伐木从第 3 人、第 5 人和第 7 人起逐档变慢。采金和采石各从第 5 人和第 7 人起逐档变慢。同一片浆果只用一个交仓点，从第 5 人起更拥挤。',
  '转采次金后，原主金营地不再适用。次金营地完工前回城镇中心交金。采果要等磨坊、大庄园或聚落完工。',
  '开工时按实际造价扣费。施工村民暂停采集，少采的资源不另扣。自动增营完工后开始分流。',
  '按林区分别累计从树上采走的木材。每消耗 600 木，单程多走 1 格，最多增加 6 格。补建伐木场或木区聚落只刷新这片林区，旧址退出分流。刷新只替换目标林区的交存点，不增加分流点。伐木骡车可前移，不花资源，本区伐木暂停 4.1–5 秒，时长随推车科技变化。矿区骡车不参与。停采只影响采集入库，不再扣库存。',
  '每座城镇中心、磨坊、大庄园或食物聚落可就近接收首圈 8 块田，二圈 12 块田单程多走 3 格，其余归三圈，多走 6 格。新交存点完工后从下一趟起重新分配。伐木、采矿或已退出分流的聚落都不扩首圈，骡车也不扩首圈。',
  '先留足补房和续田用木。预计在剩余时间内能收回造价和停采损失时，才会增营、刷新或前移。延展期间也可为外圈农田补建交存点。',
  '高棉农田直接入库，外圈也不用回仓。仍计田内走动、工作率降低 5% 和每块田 0.40 食/秒的供给上限。高棉不会为外圈农田自动补磨坊。波兰大庄园能扩首圈，农田即时收获未计入。契丹牧场按通用农田近似。',
  SAXONS_UNMODELED_NOTE_ZH,
  WU_UNMODELED_NOTE_ZH,
  '未模拟多矿簇二维坐标。',
  '资源边界与微操：经典模板默认资源点不耗尽（自定义规划器另计有限自然食物池与腐损），城镇中心下泛称肉类按牧羊速率计；不计建筑摆位与逐帧拉扯等微操耗时。',
  '建造时间：n 个村民同建一座建筑用时 = 建造时间 × 3 ÷ (n + 2)；没有指定建造者时借 1 名村民建造，建完回原任务。',
  '自动补房：人口余量 ≤ 2 且没有在建房子时，借 1 名村民（优先伐木者）盖房，木材够 25 才盖（开局文字只写「按需盖房」的部分）。',
  '升级时代须先建完前置建筑（.dat 时代科技前置：封建/城堡/帝王各需前一时代任两种建筑，或城堡/营垒），没建完就等待并记为卡点；第二、三座城镇中心建成后不额外产村民。',
  '文明加成只计采集速率、携带量、移速、费用、训练/研究/建造时间、起始资源、免费科技；团队加成默认不计。',
  '分别按近 2 格和远 7 格重算，调整未设站距的路程及营地摆位。到达时间可能提前或推迟，幅度可以不同。林线和农田的额外走距不再缩放。',
];

const TICK = 0.1;
const MAX_T = 3600;
const RES_LIST: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const RES_NAME: Record<Res, string> = { food: 'Food', wood: 'Wood', gold: 'Gold', stone: 'Stone' };
const RES_OF: Record<string, Res> = { Food: 'food', Wood: 'wood', Gold: 'gold', Stone: 'stone' };
const ZH: Record<Res, string> = { food: RES_ZH.Food!, wood: RES_ZH.Wood!, gold: RES_ZH.Gold!, stone: RES_ZH.Stone! };
const FOOD: Task[] = ['sheep', 'boar', 'deer', 'hunt', 'berries', 'farm', 'fish'];
const RES_TASK: Record<Task, Res | null> = {
  sheep: 'food',
  boar: 'food',
  deer: 'food',
  hunt: 'food',
  berries: 'food',
  farm: 'food',
  fish: 'food',
  wood: 'wood',
  gold: 'gold',
  stone: 'stone',
  build: null,
};
const ALLOC_KEYS = Object.keys(RES_TASK) as Task[];
const ECO_TASK: Record<Task, string> = {
  sheep: 'sheep',
  boar: 'hunt',
  deer: 'hunt',
  hunt: 'sheep',
  berries: 'berries',
  farm: 'farm',
  fish: 'fish',
  wood: 'wood',
  gold: 'gold',
  stone: 'stone',
  build: 'build',
};
const TC = TC_BY_AGE[0]!;
const DOCK_BY_AGE = [45, 133, 47, 51];
const AGE_NAME = { 2: 'feudal', 3: 'castle', 4: 'imperial' } as const;
const PHASE_AGE: Record<'feudal' | 'castle' | 'imperial', number> = { feudal: 2, castle: 3, imperial: 4 };
const r1 = (x: number) => Math.round(x * 10) / 10;
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });

export function idleAnomaly(from: number, to: number, cause: 'pop' | 'food' | 'other', threshold = 2): Anomaly | null {
  const sec = r1(to - from);
  if (!(sec > threshold + 1e-9)) return null;
  const why = cause === 'pop' ? '卡人口' : cause === 'food' ? '食物不足' : '等待';
  return { type: 'idle_tc', waitSec: sec, from: r1(from), to: r1(to), reasonZh: `城镇中心闲置 约 ${sec} 秒（${why}）` };
}

interface Pending {
  step: number;
  a: Action;
  paid?: boolean;
  done?: boolean;
  blockedSince?: number;
  short?: { res: Res; amount: number }[];
  prereq?: boolean;
  missing?: string[];
  siteBlockedSince?: number;
  siteIds?: number[];
  startedAt?: number;
  queuedAt?: number;
  queuedBusy?: 'vil' | 'research';
  obsAction?: MutableStepActionHandle;
}
interface Construction {
  building: number;
  progress: number;
  bt: number;
  borrowed?: WorkerAgent;
  step: number;
  p?: Pending;
  auto?: boolean;
  campTask?: CampAssignmentTask;
  autoCampTask?: CampAssignmentTask;
  autoCampKind?: 'auto_camp' | 'auto_wood_refresh' | 'auto_farm_anchor';
  autoCampIsSecondaryGold?: boolean;
  replacesCampId?: number;
  preferCampId?: number;
}
interface ActiveMuleRelocation {
  readonly campId: number;
  readonly zoneIndex: number;
  readonly startedAt: number;
  readonly resumeAtSec: number;
  readonly downtimeSec: number;
  downtimeVilSec: number;
  readonly obsHandle?: MutableMuleRelocationHandle;
}

const legacyCache = new WeakMap<EcoData, Map<string, boolean>>();
function legacyCiv(eco: EcoData, civ: string): boolean {
  if (civ === 'Generic') return false;
  let c = legacyCache.get(eco);
  if (!c) legacyCache.set(eco, (c = new Map()));
  let v = c.get(civ);
  if (v === undefined) c.set(civ, (v = !simSupport(eco, civ, ALL_BOS, { ignoreSourceGate: true }).supported));
  return v;
}

const RESEARCH_SITE_GATE: Record<number, { ids: readonly number[]; label: string }> = {
  47: { ids: [209], label: '大学' },
  506: { ids: [82], label: '城堡' },
  15: { ids: [84, 116, 137], label: '市场' },
};

function filterTimelineRows(eco: EcoData, civ: string, scope: ReturnType<typeof simScope>, includeTeam: boolean): EffectRow[] {
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((row) => row.source === 'team').length === 1;
  return (eco.civEco[civ] ?? []).filter(
    (r) =>
      (includeTeam || r.source !== 'team') &&
      !isGsEcoRow(r) &&
      mechanismRowAllowed(r, scope, uniqueMayanTree) &&
      mechanismTeamRowAllowed(r, scope, uniqueMayanTeam) &&
      techAtomicOk(r, scope),
  );
}

interface Stage1PrepCacheEntry {
  readonly scope: ReturnType<typeof simScope>;
  readonly rows: EffectRow[];
  readonly zeroTcPartition: ReturnType<typeof partitionAge1RowsForZeroTc> | null;
  readonly freeChemistry: boolean;
  readonly freeIds: Set<number>;
}

function calcGatherWorkCarry(eco: EcoData, m: ReturnType<typeof baseMods>, et: string) {
  const base = eco.villager.tasks[et]!;
  const workRate =
    base.workRate *
    (m.rate[et] ?? 1) *
    (m.rate.villager ?? 1) *
    (et === 'hunt' ? m.huntFoodMul : 1) *
    (et === 'sheep' ? m.sheepFoodMul : 1) *
    (m.mayanProductivity[et] ?? 1);
  const carry = base.carry * (m.carry[et] ?? 1) * (m.carry.villager ?? 1) + (m.carry['add:' + et] ?? 0) + (m.carry['add:villager'] ?? 0);
  return { workRate, carry };
}

/** 统一按资源四元组套用费用策略（与 PK 共用 costPolicy）。 */
function calcResourceCost(
  rawCost: Cost,
  m: ReturnType<typeof baseMods>,
  kind: 'unit' | 'building',
  id: number,
  eco: EcoData,
  civ: string,
  age: number,
  legacy: boolean,
): Stock {
  const out = zeroStock();
  for (const [k, v] of Object.entries(rawCost)) out[RES_OF[k]!] = v ?? 0;
  const add = m.costAdd['unit:' + id];
  const cls = !legacy && kind === 'unit' && eco.units[id]?.class !== undefined ? m.costMul['class:' + eco.units[id]!.class] : undefined;
  const mul = m.costMul['unit:' + id];
  const civFactors = kind === 'unit' && !legacy ? civDiscountFactors(id, civ, age) : undefined;
  const bldgClass = kind === 'building' ? (eco.buildings[id]?.class ?? -1) : -1;
  const buildingWood = kind === 'building' ? m.buildingWoodCost[bldgClass] : undefined;
  const buildingStone = !legacy && bldgClass >= 0 ? m.costMul['class:' + bldgClass]?.stone : undefined;
  const mayanWall = kind === 'building' ? m.mayanWallCost[bldgClass] : undefined;
  const multiply = Boolean(mul || cls || buildingWood !== undefined || buildingStone !== undefined || mayanWall !== undefined);
  for (let ri = 0; ri < 4; ri++) {
    const r = RES_LIST[ri]!;
    let factor: number | undefined;
    if (multiply) {
      if (r === 'wood' && buildingWood !== undefined) {
        const raw = (mul?.all ?? 1) * (mul?.[r] ?? 1) * (cls?.all ?? 1) * (cls?.[r] ?? 1);
        factor = Math.round(raw * buildingWood * 1e6) / 1e6;
      } else {
        const stoneMul = r === 'stone' ? (buildingStone ?? 1) : 1;
        factor = (mul?.all ?? 1) * (mul?.[r] ?? 1) * (cls?.all ?? 1) * (cls?.[r] ?? 1) * stoneMul * (mayanWall ?? 1);
      }
    }
    const decision = civFactors?.[RES_NAME[r]!];
    if (decision && factor !== undefined && !(decision.factor === 1 && decision.accumulated === 1)) factor = alignAggregatedFactor(factor, decision);
    const extra = add?.[r];
    out[r] = applyAggregatedResource(out[r], { ...(extra !== undefined ? { add: extra } : {}), ...(factor !== undefined ? { factor } : {}) }, legacy);
  }
  return out;
}

function runOnce(bo: BuildOrder, civ: string, eco: EcoData, ups: UpgradeData, P: SimParams, custom?: SimulateBuildCustom, recordTimelineSeries = false, preparedChanged = false) {
  const m = baseMods();
  const legacy = legacyCiv(eco, civ);
  const stage1Hint = custom && 'naturalFood' in custom ? custom.stage1Cache : undefined;
  const stage1Shared: Stage1PrefixCache | undefined = stage1Hint?.cache;
  const preparedScopeKey = stage1Shared ? computePreparedScopeKey(bo) : '';
  const mechanism = civMechanism(civ);
  const prepCacheKey = stage1Shared ? `${civ}|${P.team ? 1 : 0}|${custom?.opening?.townCenterCount === 0 ? 1 : 0}|${preparedScopeKey}` : '';
  let cachedPrep = prepCacheKey ? (stage1Shared!.prep.get(prepCacheKey) as Stage1PrepCacheEntry | undefined) : undefined;
  const scope = cachedPrep ? cachedPrep.scope : simScope(eco, [bo], civ);
  const campTracker = createCampOwnershipTracker();
  const fullCustom = custom && 'naturalFood' in custom ? custom : undefined;
  const customRuntime =
    fullCustom === undefined
      ? undefined
      : createCustomSimRuntime(fullCustom, { hasBerriesDropOff: () => campTracker.effectiveCampCount('berries') > 0 });
  const includeAgeClickPop = Boolean(fullCustom || (custom && 'includeAgeClickPop' in custom && custom.includeAgeClickPop));
  const mineCaps = custom && 'mineCaps' in custom ? custom.mineCaps : undefined;
  const doneTechs = new Set<number>(fullCustom?.initialCompletedTechs ?? []);
  const combatArmyBatches: { unitId: number; buildingId: number; startedAt: number; doneAt: number | null; source: 'order_step' | 'transition' | 'steady' }[] = [];
  const combatUnitUpgrades: CombatUnitUpgradeEvent[] = [];
  const combatTechDoneAt: Record<number, number> = {};
  for (const tid of fullCustom?.initialCompletedTechs ?? []) combatTechDoneAt[tid] = 0;
  const recordCombatTechDone = (id: number, at: number) => {
    if (combatTechDoneAt[id] === undefined) combatTechDoneAt[id] = r1(at);
  };
  const marketState = createSimMarketState();
  const { weiRewards: weiFamily, bengaliRewards: bengaliFamily, armenians, georgians } = scope;
  m.farmNoWalk = !!mechanism.farmNoWalk?.(scope);
  const rows = cachedPrep ? cachedPrep.rows : filterTimelineRows(eco, civ, scope, P.team);
  const builderMultiplier = resolveBuilderMultiplier(scope, rows, 4);
  const opening = custom?.opening;
  const isZeroTcStart = opening?.townCenterCount === 0;
  const zeroTcPartition = cachedPrep ? cachedPrep.zeroTcPartition : isZeroTcStart ? partitionAge1RowsForZeroTc(rows, resolveBuilderMultiplier(scope, rows, 1)) : null;
  let deferredFirstTcApplied = !isZeroTcStart;

  let age = 1,
    ageUpClickedMask = 0,
    cachedFarmWood = -1,
    cachedHouseBt = -1,
    cachedHouseCost: Stock | null = null,
    cachedVilCost: Stock | null = null,
    cachedPayQHead: Pending | null = null,
    cachedPayQHeadCost: Stock | null = null,
    cachedTcRate = 1,
    tickSheepYieldMul = 1,
    tickHuntYieldMul = 1,
    tickBerriesYieldMul = 1;
  const unitCostCache = new Map<number, Stock>();
  const buildingCostCache = new Map<number, Stock>();
  const techCostCache = new Map<number, Stock>();
  const upCostCache = new Map<number, Stock>();
  let workerPool: ReturnType<typeof createWorkerPool> | null = null;
  const resetRateCache = () => {
    workerPool?.invalidateCache();
    unitCostCache.clear();
    buildingCostCache.clear();
    techCostCache.clear();
    upCostCache.clear();
    cachedFarmWood = -1;
    cachedHouseBt = -1;
    cachedHouseCost = null;
    cachedVilCost = null;
    cachedPayQHead = null;
    cachedPayQHeadCost = null;
    cachedTcRate = m.tcRate['unit:' + TC_BY_AGE[age - 1]!] ?? 1;
    tickSheepYieldMul = m.sheepFoodMul * (m.mayanProductivity[ECO_TASK.sheep] ?? 1);
    tickHuntYieldMul = m.huntFoodMul * (m.mayanProductivity.hunt ?? 1);
    tickBerriesYieldMul = m.mayanProductivity.berries ?? 1;
  };
  const applyRowList = (list: readonly EffectRow[]) => {
    for (const r of list) {
      if (!mechanism.deferAgeTechs?.includes(r.tech ?? -1)) {
        applyEffects(m, r.effects.filter((e) => e.kind !== 'freeTech'), rowApplication(civ, r, scope, 'timeline', () => true));
      }
    }
  };
  const applyAge = () => {
    if (age === 1 && zeroTcPartition) applyRowList(zeroTcPartition.immediateRows);
    else applyRowList(rows.filter((r) => r.age === age));
    resetRateCache();
  };
  applyAge();
  const buildingTime = (id: number, fallback = 0) => {
    const special = mechanism.buildingTime?.(scope, eco, m, id, age, fallback);
    if (special !== undefined) return special;
    if (customRuntime && fullCustom?.useConstructionTcTime && id === 109) {
      return (fullCustom.constructionTcBuildTime ?? fallback) * (m.timeMul['unit:621'] ?? m.timeMul['unit:109'] ?? 1);
    }
    return (eco.buildings[id]?.buildTime ?? fallback) * (m.timeMul['unit:' + id] ?? 1);
  };
  const activeAge1Rows = zeroTcPartition ? zeroTcPartition.immediateRows : rows;
  const startRes = new Set(activeAge1Rows.flatMap((r) => r.effects.filter((e) => e.kind === 'res' && e.res !== undefined && RES_START[e.res]).map((e) => RES_START[e.res!]!)));
  for (const r of RES_LIST) if (!startRes.has(r)) m.start[r] += m.grant[r];
  m.grant = zeroStock();
  if (opening) m.start = { ...opening.stock };
  const mineTracker =
    mineCaps !== undefined
      ? createMineExtractionTracker(
          mineCaps,
          bo.steps.length,
          opening ? { gold: opening.nonMineStartingDelta.gold, stone: opening.nonMineStartingDelta.stone } : { gold: m.start.gold - 100, stone: m.start.stone - 200 },
        )
      : null;

  let freeChemistry: boolean;
  let freeIds: Set<number>;
  if (cachedPrep) {
    freeChemistry = cachedPrep.freeChemistry;
    freeIds = cachedPrep.freeIds;
  } else {
    const freeNames = new Set(rows.flatMap((r) => r.effects.filter((e) => e.kind === 'freeTech').map((e) => (e.techName ?? '').toLowerCase())));
    freeChemistry = freeNames.has(((eco.techs[47] as { en?: string } | undefined)?.en ?? 'chemistry').toLowerCase());
    freeIds = new Set<number>();
    for (const [id, et] of Object.entries(eco.ecoTechs)) {
      const row = et as { en?: string; name?: string };
      if ([row.en, row.name].some((n) => n && freeNames.has(n.toLowerCase()))) freeIds.add(Number(id));
    }
    if (prepCacheKey) {
      cachedPrep = { scope, rows, zeroTcPartition, freeChemistry, freeIds };
      stage1Shared!.prep.set(prepCacheKey, cachedPrep);
    }
  }
  const frankMillFree = !!mechanism.freeResearchOnce;
  const freeApplied = new Set<number>();
  const applyEcoTech = (id: number, granted: boolean, at = 0) => {
    const et = eco.ecoTechs[id];
    if (!et) return;
    if ((granted || frankMillFree) && freeIds.has(id)) {
      if (freeApplied.has(id)) return;
      freeApplied.add(id);
    }
    applyEffects(m, et.effects);
    resetRateCache();
    doneTechs.add(id);
    recordCombatTechDone(id, at);
    customRuntime?.onResearchComplete(id, at);
  };
  const stock: Stock = { ...m.start };
  const requestedLedgerAt = custom?.ledgerAtSec;
  const hasHarassment = hasActiveHarassmentEvents(P.harassmentEvents);
  const ledger = hasHarassment || requestedLedgerAt !== undefined || Boolean(custom?.captureLedger) ? createSimResourceLedger(stock) : null;
  const alloc = Object.fromEntries(ALLOC_KEYS.map((t) => [t, 0])) as Record<Task, number>;
  const sd = resolveSiteDistances(P.walkTiles, P.siteDistances);
  const villagerSpeed = () => eco.villager.speed * m.speed;
  let harassmentRt: ReturnType<typeof createHarassmentRuntime> | null = null;
  const getFallbackTcTiles = (task: CampResourceTask) =>
    task === 'gold' && harassmentRt?.isSecondaryGoldActive() ? harassmentRt.secondaryGoldToTcTiles() : sd[task];
  const phase2Policy = custom?.phase2Policy;
  const activeMuleRelocations: ActiveMuleRelocation[] = [];
  const startVils = opening ? opening.villagers : (mechanism.startingVillagers?.(scope) ?? 3);
  const startScouts = opening ? opening.scouts : 1;
  const startTcCount = opening ? opening.townCenterCount : 1;
  const built = new Map<number, number>(startTcCount > 0 ? [[TC, startTcCount]] : []);
  const computeFarmRingTrip = (ring: FarmRingIndex) => {
    const { workRate: wr, carry } = calcGatherWorkCarry(eco, m, ECO_TASK.farm);
    const spd = villagerSpeed();
    const rawTrip = calibratedFarmRingTrip({
      workRate: wr,
      carry,
      speed: spd,
      nearTiles: P.nearTiles,
      ring,
      farmNoWalk: m.farmNoWalk,
      supplyCap: Number.POSITIVE_INFINITY,
    });
    const effRate = mechanismFarmRate(scope, 'farm', rawTrip.rawRate);
    const gatherSec = Math.max(1e-9, (effRate > 1e-9 ? carry / effRate : 0) - 2 * rawTrip.dropSec);
    return {
      dropSec: rawTrip.dropSec,
      fillRate: effRate > 1e-9 ? (m.farmNoWalk ? effRate : carry / gatherSec) : 0,
      directDeposit: m.farmNoWalk,
    };
  };
  const slotPhysicsRef: { fn?: () => void } = {};
  const pool = createWorkerPool(
    alloc,
    sd,
    villagerSpeed(),
    ledger ? (res, amt) => ledger.onNonHarassmentDiscard(res, amt) : undefined,
    {
      getWalkTiles: () => P.walkTiles,
      getSpeed: villagerSpeed,
      getActiveZones: (task) => campTracker.activeZonesForTask(task),
      getFallbackTcTiles,
      ensurePhysicsCache: () => slotPhysicsRef.fn?.(),
      getFarmAnchors: () => campTracker.countEligibleFarmAnchors(built),
      getFarmRingTrip: computeFarmRingTrip,
      isMultiRingFarmDisabled: () => Boolean(phase2Policy?.disableMultiRingFarm),
      getMuleRelocateUntil: (campId) => activeMuleRelocations.find((x) => x.campId === campId)?.resumeAtSec ?? null,
    },
  );
  workerPool = pool;
  const buildUnboundCampCtx = (): UnboundCampBindingContext => {
    const spd = villagerSpeed();
    const pWood = calcGatherWorkCarry(eco, m, ECO_TASK.wood);
    const pGold = calcGatherWorkCarry(eco, m, ECO_TASK.gold);
    const pStone = calcGatherWorkCarry(eco, m, ECO_TASK.stone);
    const pBerries = calcGatherWorkCarry(eco, m, ECO_TASK.berries);
    return {
      activeWorkersByTask: { wood: alloc.wood, gold: alloc.gold, stone: alloc.stone, berries: alloc.berries },
      physicsByTask: {
        wood: { workRate: pWood.workRate, carry: pWood.carry, speed: spd },
        gold: { workRate: pGold.workRate, carry: pGold.carry, speed: spd },
        stone: { workRate: pStone.workRate, carry: pStone.carry, speed: spd },
        berries: { workRate: pBerries.workRate, carry: pBerries.carry, speed: spd },
      },
      walkTiles: P.walkTiles,
      siteDistances: { wood: sd.wood, gold: getFallbackTcTiles('gold'), stone: sd.stone, berries: sd.berries },
    };
  };
  const tryBindUnboundCamps = () => {
    if (campTracker.unboundActiveCampCount() > 0 && campTracker.bindUnboundActiveCamps(buildUnboundCampCtx())) {
      pool.invalidateCache();
      if (customRuntime) pool.markScheduleDirty();
    }
  };

  let idleVils = 0,
    born = 0,
    paidVils = 0,
    bonusVils = 0,
    steadyObserverVils = 0;
  const fullQueue: Task[] = [];
  for (const st of bo.steps) for (const a of st.actions) if (a.type === 'gather' && !a.from) for (let i = 0; i < a.count; i++) fullQueue.push(a.task);
  let queueCursor = 0;
  let queueExhausted = false;
  const assign = (at = 0) => {
    const t = queueCursor < fullQueue.length ? fullQueue[queueCursor++] : ((queueExhausted = true), undefined);
    if (t) {
      pool.spawn(t, at, villagerSpeed());
      tryBindUnboundCamps();
    } else idleVils++;
    born++;
    if (customRuntime) pool.markScheduleDirty();
    return t ?? null;
  };
  const assignObserver = () => {
    born++;
    if (customRuntime) pool.markScheduleDirty();
    steadyObserverVils++;
  };
  const macroLedger = fullCustom?.recordMacroTrace && fullCustom?.horizonSec !== undefined ? createMacroLedgerRecorder({ horizonSec: fullCustom.horizonSec, startVillagers: startVils }) : null;
  const seriesRecorder = recordTimelineSeries ? createTimelineSeriesRecorder() : null;
  let completedCombatArmy = 0;
  let landingCapturedAt: number | null = null;
  let landingEffectiveCampsSnapshot: Readonly<Record<ExpandableCampTask, number>> | undefined;
  let landingFarmAnchorsSnapshot: number | undefined;
  for (let i = 0; i < startVils; i++) assign(0);
  const tcPopulation = mechanism.townCenterPopulation?.(scope) ?? 5;
  let popCap = Math.min(200, startTcCount * tcPopulation + m.popBonus);
  const postTcOpeningWood = opening
    ? opening.townCenterCount === 0
      ? Math.max(0, opening.stock.wood - opening.firstTcEffectiveCost.wood)
      : opening.stock.wood
    : 200;
  const needOpeningPopReady = Boolean(opening && P.autoHouses && !opening.noHouses && (opening.popUsed >= opening.popCap || postTcOpeningWood < 25));
  const openingPopReadyTarget = opening
    ? Math.max(
        opening.popUsed + 1,
        (opening.townCenterCount === 0 ? tcPopulation : opening.popCap) + (postTcOpeningWood < 25 ? 5 : 0),
      )
    : 0;
  let firstPopReadyAt: number | null = needOpeningPopReady ? (popCap >= openingPopReadyTarget ? 0 : null) : null;
  let fishingShips = 0,
    military = startScouts,
    tcBuiltCount = startTcCount;
  const constructions: Construction[] = [];
  const buildingsDone: { building: number; at: number }[] = [];
  const wantCashflow = Boolean(custom?.recordCashflow || recordTimelineSeries);
  const cashflow = wantCashflow ? createCashflowRecorder(stock, { used: startVils + startScouts, cap: popCap }) : null;
  const obsRecorder = recordTimelineSeries ? createBuildSimObservationRecorder(stock, bo.steps.length) : null;
  if (obsRecorder) {
    for (let k = 0; k < startTcCount; k++) obsRecorder.addInitialBuilding(TC);
  }
  for (const building of opening ? opening.startingBuildings : (mechanism.startingBuildings?.(scope) ?? [])) {
    built.set(building, (built.get(building) ?? 0) + 1);
    if (building === TC) tcBuiltCount++;
    if (allowedCampTasksForBuilding(building).length > 0) campTracker.registerStartingFreeCamp(building);
    buildingsDone.push({ building, at: 0 });
    obsRecorder?.addInitialBuilding(building);
  }
  tryBindUnboundCamps();
  const housePaidAt: number[] = [];
  const unitQueues = new Map<number, { p: Pending; left: number; unit: number; transitionIndex?: number; obsUnit?: MutableUnitHandle }[]>();
  const unitBusy = new Map<
    number,
    { job: { p?: Pending; left: number; unit: number; transitionIndex?: number; startedAt?: number; combatBatch?: (typeof combatArmyBatches)[number]; obsUnit?: MutableUnitHandle }; left: number }
  >();
  let tcState: { kind: 'vil' | 'research'; left: number; p?: Pending; age?: number; tech?: number; obsUnit?: MutableUnitHandle } | null = null;
  const tcResearch: Pending[] = [];
  const villagerEvents: VillagerEvent[] = [];
  const bonusVillagerEvents: BonusVillagerEvent[] = [];
  const completedResearch = new Set<number>();
  const rewardedWei = new Set<number>();
  const rewardedBengalis = new Set<number>();
  const appliedArmenianResearch = new Set<number>();
  let drainPaidBirth = false,
    villagerStartedAt = 0,
    tcIdleFrom: number | null = null,
    tcIdleCause: 'pop' | 'food' | 'other' = 'other',
    tcIdleTotal = 0;
  const idleList: { from: number; to: number; cause: 'pop' | 'food' | 'other'; step: number }[] = [];

  const nSteps = bo.steps.length;
  const startAt: (number | null)[] = Array(nSteps).fill(null);
  const doneAt: (number | null)[] = Array(nSteps).fill(null);
  let completedStepsCount = 0;
  const markStepDone = (s: number, at: number) => {
    if (doneAt[s] === null) {
      doneAt[s] = r1(at);
      completedStepsCount++;
    }
  };
  let tickNow = 0;
  let cashflowAtSec = 0;
  const snap: (Omit<TimelineStep, 'errSec' | 'anomalies' | 'index' | 'vils' | 'action' | 'entity' | 'startAt' | 'doneAt'> | null)[] = Array(nSteps).fill(null);
  const stepAnoms: Anomaly[][] = bo.steps.map(() => []);
  const stepPending: Pending[][] = bo.steps.map(() => []);
  const payQ: Pending[] = [];
  const stepCost: (Stock | undefined)[] = Array(nSteps).fill(undefined);
  let nextStep = 0;
  const finalVils = Math.max(...bo.steps.map((s) => s.vils));
  const clickVilsByAge: Record<number, number | undefined> = {
    2: bo.steps.find((s) => s.actions.some((x) => x.type === 'ageUp' && x.age === 2))?.vils,
    3: bo.steps.find((s) => s.actions.some((x) => x.type === 'ageUp' && x.age === 3))?.vils,
    4: bo.steps.find((s) => s.actions.some((x) => x.type === 'ageUp' && x.age === 4))?.vils,
  };
  const ageUps: { age: number; clickAt: number; reachAt: number; clickVils?: number; clickPop?: number }[] = [];
  let researching = false;

  const costOf = (kind: 'unit' | 'building' | 'tech' | 'up', id: number): Stock => {
    const cacheMap = kind === 'unit' ? unitCostCache : kind === 'building' ? buildingCostCache : kind === 'tech' ? techCostCache : upCostCache;
    const cached = cacheMap.get(id);
    if (cached) return cached;
    const c: Cost =
      kind === 'unit'
        ? id === VILLAGER_UNIT_ID
          ? eco.villager.cost
          : (eco.units[id]?.cost ?? {})
        : kind === 'building'
          ? (mechanism.buildingCost?.(scope, id) ?? eco.buildings[id]?.cost ?? {})
          : kind === 'tech'
            ? (eco.techs[id]?.cost ?? {})
            : (ups[id]?.[0] ?? {});
    if (kind === 'tech' || kind === 'up') {
      const tid = kind === 'tech' ? id : UPGRADE_TECH_ID[id];
      if (kind === 'tech' && frankMillFree && freeIds.has(id)) {
        const zero = zeroStock();
        cacheMap.set(id, zero);
        return zero;
      }
      const out = zeroStock();
      for (const [k, v] of Object.entries(c)) out[RES_OF[k]!] = v ?? 0;
      const tm = tid !== undefined ? (m.techCost[tid] ?? {}) : {};
      const applyAll = mechanism.techCostRule?.(kind, tid ?? id, scope)?.applyTechCostAll ?? true;
      for (let ri = 0; ri < 4; ri++) {
        const r = RES_LIST[ri]!;
        out[r] = Math.max(0, Math.round(applyMod(applyMod(out[r] * (applyAll ? m.techCostAll : 1), tm.all), tm[r])));
      }
      cacheMap.set(id, out);
      return out;
    }
    const out = calcResourceCost(c, m, kind, id, eco, civ, age, legacy);
    cacheMap.set(id, out);
    return out;
  };
  const techTimeOf = (tech: number | undefined, bldg?: number, base?: number) => {
    const rateBldg = bldg === 45 ? DOCK_BY_AGE[age - 1]! : bldg;
    const raw = base ?? (tech !== undefined ? (eco.techs[tech]?.researchTime ?? 0) : 0);
    return (Math.max(0, applyMod(raw, tech !== undefined ? m.techTime[tech] : undefined)) * (tech !== undefined && isAgeTech(tech) ? 1 : m.techTimeAll)) / (rateBldg !== undefined ? (m.rate['unit:' + rateBldg] ?? 1) : 1);
  };
  const afford = (c: Stock) => stock.food + 1e-9 >= c.food && stock.wood + 1e-9 >= c.wood && stock.gold + 1e-9 >= c.gold && stock.stone + 1e-9 >= c.stone;
  const pay = (
    c: Stock,
    spendKind: 'eco' | 'military' | 'secondary_camp' = 'eco',
    cf?: { stepIndex: number | null; kind: SimCashflowEventKind; meta: CashflowEventMeta },
  ): number | null => {
    const before = cashflow && cf ? { ...stock } : null;
    stock.food -= c.food;
    stock.wood -= c.wood;
    stock.gold -= c.gold;
    stock.stone -= c.stone;
    const seq = before && cf ? (cashflow?.recordSpend(cashflowAtSec, cf.stepIndex, cf.kind, before, c, cf.meta) ?? null) : null;
    ledger?.onSpend(c, spendKind === 'secondary_camp');
    if (macroLedger) {
      if (spendKind === 'eco') macroLedger.addSpentEco(c, tickNow);
      else if (spendKind === 'military') macroLedger.addSpentMilitary(c);
    }
    return seq;
  };
  const popUsed = () => born + military;
  const extraPendingVillagers = () => {
    let n = 0;
    for (const x of unitBusy.values()) if (x.job.unit === VILLAGER_UNIT_ID) n++;
    return n;
  };
  const countPendingFarms = () => {
    let pendingFarms = 0,
      borrowedFarmBuilders = 0;
    for (let i = 0; i < constructions.length; i++) {
      const c = constructions[i]!;
      if (c.building === 50) {
        pendingFarms++;
        if (c.borrowed?.taskIdx === TASK_INDEX.farm) borrowedFarmBuilders++;
      }
    }
    return { pendingFarms, borrowedFarmBuilders };
  };
  const assignDynamicWorker = (at: number, farmWood: number): Task => {
    const { pendingFarms, borrowedFarmBuilders } = countPendingFarms();
    const task = chooseDynamicWorkerTask({
      alloc,
      stock,
      activeTcCount: Math.max(1, built.get(TC) ?? 1),
      villagerFoodCost: costOf('unit', VILLAGER_UNIT_ID).food,
      farmWoodCost: farmWood,
      activeFarmPlots: customRuntime?.farmPlotCount() ?? 0,
      pendingFarms,
      borrowedFarmBuilders,
      hint: fullCustom?.dynamicTargetHint,
      overrideTask: fullCustom?.dynamicAssignOverride,
    });
    pool.spawn(task, at, villagerSpeed());
    tryBindUnboundCamps();
    born++;
    if (customRuntime) pool.markScheduleDirty();
    return task;
  };
  const activeStep = () => Math.max(0, Math.min(nextStep - 1, nSteps - 1));
  const grantBonusVillagers = (
    rewards: readonly { count: number; tech: number; trigger: number }[],
    rewardedSet: Set<number>,
    step: number,
    t: number,
    useDynamic: boolean,
    checkDrainPaidBirth: boolean,
  ) => {
    for (const reward of rewards) {
      const tasks = Array.from({ length: reward.count }, () =>
        useDynamic && (queueCursor >= fullQueue.length || born >= finalVils) ? assignDynamicWorker(t, costOf('building', 50).wood) : assign(t),
      );
      bonusVils += reward.count;
      rewardedSet.add(reward.tech);
      bonusVillagerEvents.push({
        at: r1(t),
        tech: reward.tech,
        trigger: reward.trigger,
        count: reward.count,
        step,
        pop: { used: popUsed(), cap: popCap },
        task: tasks.every((task) => task === tasks[0]) ? tasks[0]! : 'mixed',
      });
      if (obsRecorder) {
        for (let bk = 0; bk < reward.count; bk++) {
          obsRecorder.addUnitQueued({ unitId: VILLAGER_UNIT_ID, buildingId: TC, stepIndex: step, source: 'bonus_vil', queuedAt: t, startedAt: t, doneAt: t });
        }
      }
      if (checkDrainPaidBirth && born >= finalVils && tcState?.kind === 'vil') drainPaidBirth = true;
    }
  };
  const completeResearch = (p: Pending, t: number) => {
    if (p.a.type !== 'research') return;
    if ((armenians || georgians) && completedResearch.has(p.a.tech)) return;
    doneTechs.add(p.a.tech);
    recordCombatTechDone(p.a.tech, t);
    applyEcoTech(p.a.tech, false, t);
    if (p.a.tech === 506 && civ === 'Hindustanis' && eco.civEcoTechs?.[506]) {
      applyEffects(m, eco.civEcoTechs[506].effects.filter((e) => e.kind === 'attr' && e.target === 'task:gold'));
      resetRateCache();
    }
    customRuntime?.onResearchComplete(p.a.tech, t);
    if (georgians) completedResearch.add(p.a.tech);
    if (armenians) {
      completedResearch.add(p.a.tech);
      for (const bonus of mechanism.researchRewards?.({ scope, tech: p.a.tech, age, applied: appliedArmenianResearch }) ?? []) {
        applyEffects(m, bonus.effects);
        resetRateCache();
        appliedArmenianResearch.add(bonus.tech!);
      }
    }
    if (!weiFamily) return;
    completedResearch.add(p.a.tech);
    const useDynamic = Boolean(fullCustom?.dynamicPool && customRuntime?.isSteadyObserving() && (fullCustom.horizonSec === undefined || t <= fullCustom.horizonSec + 1e-9));
    grantBonusVillagers(weiRewardsForCompletedResearch(weiFamily, completedResearch, age, built.get(TC) ?? 0, rewardedWei), rewardedWei, p.step, t, useDynamic, true);
  };
  const completeBengaliAge = (p: Pending, t: number) => {
    if (p.a.type !== 'ageUp') return;
    const useDynamic = Boolean(
      fullCustom?.dynamicPool && (customRuntime?.isSteadyObserving() || p.a.age >= fullCustom.targetAge) && (fullCustom.horizonSec === undefined || t <= fullCustom.horizonSec + 1e-9),
    );
    grantBonusVillagers(bengaliRewardsForReachedAge(bengaliFamily ?? null, p.a.age, built.get(TC) ?? 0, rewardedBengalis), rewardedBengalis, p.step, t, useDynamic, false);
  };
  const recordSpanishTechGold = (stepIdx: number = activeStep()) => {
    if (Math.abs(m.techReward) > 1e-9) {
      const before = cashflow ? { ...stock } : null;
      stock.gold += m.techReward;
      if (before) cashflow?.recordGain(cashflowAtSec, stepIdx, 'tech_reward', before, { food: 0, wood: 0, gold: m.techReward, stone: 0 }, { entityKind: 'resource', labelZh: '科技返金' });
    } else {
      stock.gold += m.techReward;
    }
    ledger?.onTechReward(m.techReward);
    if (mineTracker && m.techReward > 0) mineTracker.addSpanishTechGold(m.techReward);
  };
  const applyDeferredFirstTc = (at: number) => {
    if (deferredFirstTcApplied) return;
    deferredFirstTcApplied = true;
    cashflow?.recordMarker(cashflowAtSec, activeStep(), 'first_tc_complete', stock, { entityKind: 'building', entityId: TC, count: 1, labelZh: '首座城镇中心' });
    const prevStart = { ...m.start };
    if (zeroTcPartition) {
      if (zeroTcPartition.deferredPairedEffects.length) applyEffects(m, [...zeroTcPartition.deferredPairedEffects]);
      applyRowList(zeroTcPartition.deferredRows);
    }
    const grant = computeDeduplicatedPostTcGrant(m.start, prevStart, m.grant);
    m.grant = zeroStock();
    if (grant.food > 0 || grant.wood > 0 || grant.gold > 0 || grant.stone > 0) {
      const before = cashflow ? { ...stock } : null;
      for (const r of RES_LIST) stock[r] += grant[r];
      ledger?.onGrant(grant);
      if (before) cashflow?.recordGain(cashflowAtSec, activeStep(), 'post_tc_grant', before, grant, { entityKind: 'resource', labelZh: '首城赠资' });
    }
    const defVils = opening?.deferredOnFirstTc.bonusVillagers ?? [];
    if (defVils.length > 0) {
      const useDynamic = Boolean(fullCustom?.dynamicPool && customRuntime?.isSteadyObserving() && (fullCustom.horizonSec === undefined || at <= fullCustom.horizonSec + 1e-9));
      grantBonusVillagers(
        defVils.map((x) => ({ count: x.count, tech: x.tech, trigger: 307 })),
        new Set<number>(),
        activeStep(),
        at,
        useDynamic,
        false,
      );
    }
    for (const bid of opening?.deferredOnFirstTc.bonusBuildings ?? []) {
      built.set(bid, (built.get(bid) ?? 0) + 1);
      if (allowedCampTasksForBuilding(bid).length > 0) campTracker.registerStartingFreeCamp(bid);
      buildingsDone.push({ building: bid, at: r1(at) });
      obsRecorder?.addDeferredFreeBuilding(bid, at);
    }
    tryBindUnboundCamps();
    resetRateCache();
  };

  const computeTaskPhysics = (task: Task): TaskPhysicsEntry => {
    const { workRate: wr, carry } = calcGatherWorkCarry(eco, m, ECO_TASK[task]);
    const spd = villagerSpeed();
    const canDeposit = hasAnyDropOffForTask(built, task, m.farmNoWalk);
    if (task === 'farm') {
      const rawTrip = calibratedFarmTrip({ workRate: wr, carry, speed: spd, nearTiles: P.nearTiles, farmNoWalk: m.farmNoWalk, supplyCap: Number.POSITIVE_INFINITY });
      const effRate = mechanismFarmRate(scope, 'farm', rawTrip.rawRate);
      const gatherSec = Math.max(1e-9, (effRate > 1e-9 ? carry / effRate : 0) - 2 * rawTrip.dropSec);
      return { fillRate: effRate > 1e-9 ? (m.farmNoWalk ? effRate : carry / gatherSec) : 0, carryCap: carry, dropSec: rawTrip.dropSec, directDeposit: m.farmNoWalk, canDeposit };
    }
    if (isCampResourceTask(task)) {
      const dTiles = campTracker.effectiveCampCount(task) > 0 ? campDropWalkTiles(task, 0, P.walkTiles) : getFallbackTcTiles(task);
      return { fillRate: wr, carryCap: carry, dropSec: spd > 1e-9 ? dTiles / spd : 0, directDeposit: false, canDeposit };
    }
    const dTiles = dropOffWalkTiles(task, built, P.walkTiles, P.nearTiles, sd, m.farmNoWalk);
    return { fillRate: wr, carryCap: carry, dropSec: spd > 1e-9 ? dTiles / spd : 0, directDeposit: false, canDeposit };
  };
  slotPhysicsRef.fn = () => pool.ensureCache(computeTaskPhysics);
  const depositResource = (task: Task, res: Res, amount: number, insideGoldPart?: number, woodCampId?: number | null) => {
    const depBonus = 1 + (m.depositBonus[res] ?? 0);
    const netAmount = amount * depBonus;
    const prevStockRes = stock[res];
    stock[res] += netAmount;
    if (cashflow && netAmount > 1e-9) {
      cashflow.recordGatherDeposit(cashflowAtSec, res, prevStockRes, netAmount, stock, GATHER_LABEL_BY_RES[res]);
    }
    ledger?.onDeposit(res, netAmount);
    macroLedger?.onDeposit(res, netAmount);
    seriesRecorder?.onDeposit(res, netAmount);
    if (!phase2Policy?.disableWoodlineDegradation && task === 'wood' && res === 'wood' && woodCampId != null && woodCampId > 0) {
      const grossWood = computeWoodlineGrossDelta(amount, m.mayanProductivity.wood ?? 1);
      if (campTracker.recordWoodZoneGrossExtraction(woodCampId, grossWood)) {
        pool.markCampSlotsDirty('wood');
      }
    }
    if ((mineTracker || harassmentRt) && (task === 'gold' || task === 'stone') && task === res) {
      const mayanMul = m.mayanProductivity[res] ?? 1;
      const inSteadyTail = Boolean(customRuntime && nextStep >= nSteps && completedStepsCount === nSteps);
      const recStep = inSteadyTail ? null : activeStep();
      if (res === 'gold' && insideGoldPart !== undefined) {
        const clampedInside = Math.min(amount, Math.max(0, insideGoldPart));
        const outsideRaw = Math.max(0, amount - clampedInside);
        if (mineTracker && clampedInside > 1e-9) mineTracker.record('gold', mayanMul > 1e-9 ? clampedInside / mayanMul : clampedInside, clampedInside * depBonus, tickNow, recStep, inSteadyTail);
        if (harassmentRt && outsideRaw > 1e-9) harassmentRt.recordOutsideThirdGold(mayanMul > 1e-9 ? outsideRaw / mayanMul : outsideRaw, outsideRaw * depBonus);
      } else if (mineTracker) {
        mineTracker.record(res, mayanMul > 1e-9 ? amount / mayanMul : amount, netAmount, tickNow, recStep, inSteadyTail);
      }
    }
    if (m.foragerWood !== 0 || m.foragerFood !== 0 || m.lumberFood !== 0 || m.varangianGold !== 0 || scope.poles) {
      for (let si = 0; si < SPECIAL_INCOME.length; si++) {
        const rule = SPECIAL_INCOME[si]!;
        const extra = rule.income?.(m, ECO_TASK[task], amount, scope);
        if (!extra) continue;
        for (const [extraRes, value] of Object.entries(extra) as [SpecialRes, number][]) {
          const exPrevRes = stock[extraRes];
          stock[extraRes] += value;
          if (cashflow && value > 1e-9) {
            cashflow.recordGatherDeposit(cashflowAtSec, extraRes, exPrevRes, value, stock, BYPRODUCT_LABEL_BY_RES[extraRes]);
          }
          ledger?.onDeposit(extraRes, value);
          macroLedger?.onDeposit(extraRes, value);
          seriesRecorder?.onDeposit(extraRes, value);
          if (mineTracker && extraRes === 'gold' && value > 0) {
            if (task === 'stone' && !rule.flag) mineTracker.addPolishStoneGold(value);
            else if (rule.flag === 'varangianGold') mineTracker.addVarangianGold(value);
          }
        }
      }
    }
  };
  const composedMultiTcHooks: HarassmentMultiTcHooks | undefined =
    macroLedger || custom?.multiTcHooks
      ? {
          ...(custom?.multiTcHooks?.resolveShelterDistanceTiles ? { resolveShelterDistanceTiles: custom.multiTcHooks.resolveShelterDistanceTiles } : {}),
          ...(macroLedger || custom?.multiTcHooks?.onSecondaryCampSpend
            ? {
                onSecondaryCampSpend: (cost, buildingId, atSec) => {
                  macroLedger?.addSpentEco(cost, atSec);
                  custom?.multiTcHooks?.onSecondaryCampSpend?.(cost, buildingId, atSec);
                },
              }
            : {}),
        }
      : undefined;
  if (hasHarassment && ledger) {
    let secondaryCampPaidAt = 0;
    let secondaryCampSeqs: number[] = [];
    harassmentRt = createHarassmentRuntime({
      events: P.harassmentEvents!,
      civ,
      siteDistances: sd,
      nearTiles: P.nearTiles,
      walkTiles: P.walkTiles,
      mapGoldDefaults: P.harassmentMapGoldDefaults,
      multiTcHooks: composedMultiTcHooks,
      pool,
      ledger,
      initialStock: stock,
      getVillagerSpeed: villagerSpeed,
      getGoldCarryCap: () => computeTaskPhysics('gold').carryCap,
      getCampCost: (id) => costOf('building', id),
      getCampBuildTime: (id) => buildingTime(id, eco.buildings[id]?.buildTime ?? 35),
      getBuilderMultiplier: () => builderMultiplier,
      getSettlementPopBonus: () => resolveCivBuildingPop(eco, civ, 2556, scope),
      afford,
      pay: (cost, buildingId, builderCount) => {
        const bid = buildingId ?? 584;
        const seq = pay(
          cost,
          'secondary_camp',
          cashflow
            ? {
                stepIndex: null,
                kind: 'build_foundation',
                meta: {
                  entityKind: 'building',
                  entityId: bid,
                  count: 1,
                  labelZh: bid === 2556 ? '次金聚落' : bid === 1808 ? '次金骡车' : '次金采矿营地',
                  campSource: 'secondary_camp',
                  campTask: 'gold',
                },
              }
            : undefined,
        );
        secondaryCampPaidAt = cashflowAtSec;
        secondaryCampSeqs = seq !== null ? [seq] : [];
        obsRecorder?.startSecondaryCamp(bid, cashflowAtSec, builderCount ?? 1, secondaryCampSeqs);
      },
      onSecondaryGoldStart: () => {
        campTracker.enterSecondaryGoldIsolation();
        pool.markCampSlotsDirty('gold');
      },
      onCampBuildingBuilt: (id, popAdded) => {
        built.set(id, (built.get(id) ?? 0) + 1);
        const doneSec = r1(tickNow + TICK);
        buildingsDone.push({ building: id, at: doneSec });
        campTracker.completeSecondaryGoldCamp({
          buildingId: id,
          paidAt: secondaryCampPaidAt,
          doneAt: doneSec,
          cashflowSeqs: secondaryCampSeqs,
        });
        obsRecorder?.completeSecondaryCamp(cashflowAtSec);
        if (popAdded > 0) popCap = Math.min(200, popCap + popAdded);
      },
      onDeposit: depositResource,
      lockedOriginCount: customRuntime ? (task) => customRuntime.lockedOriginCount(task) : undefined,
    });
  }
  const canPayWithForceDrop = (c: Stock, allowForceDrop: boolean): boolean => {
    if (afford(c)) return true;
    if (!allowForceDrop || !(c.food > 0) || stock.wood + 1e-9 < c.wood || stock.gold + 1e-9 < c.gold || stock.stone + 1e-9 < c.stone) return false;
    pool.ensureCache(computeTaskPhysics);
    return pool.tryForceDropFood(c, stock, m.depositBonus.food ?? 0, depositResource);
  };
  const actionCost = (a: Action): Stock => {
    if (a.type === 'build') {
      const c = costOf('building', a.building);
      const n = a.campRefresh ? 1 : (a.count ?? 1);
      return { food: c.food * n, wood: c.wood * n, gold: c.gold * n, stone: c.stone * n };
    }
    if (a.type === 'train') return costOf('unit', a.unit);
    if (a.type === 'research') return costOf('tech', a.tech);
    if (a.type === 'upgrade') return costOf('up', a.unit);
    if (a.type === 'ageUp') return costOf('tech', 100 + a.age - 1);
    return zeroStock();
  };
  const payQHeadActionCost = (p: Pending): Stock => {
    if (cachedPayQHead === p && cachedPayQHeadCost !== null) return cachedPayQHeadCost;
    const c = actionCost(p.a);
    cachedPayQHead = p;
    cachedPayQHeadCost = c;
    return c;
  };
  const finish = (p: Pending, t: number) => {
    p.done = true;
    obsRecorder?.noteActionDone(p.obsAction, t);
    if (stepPending[p.step]!.every((x) => x.done) && startAt[p.step] !== null && doneAt[p.step] === null) markStepDone(p.step, t);
  };
  const unitTrainCycle = (unit: number, b: number, checkTcRate: boolean) => {
    const u = eco.units[unit]!;
    const clsT = !legacy && u.class !== undefined ? (m.timeMul['class:' + u.class] ?? 1) : 1;
    const workRate = checkTcRate && b === TC
      ? (m.tcRate['unit:' + TC_BY_AGE[age - 1]!] ?? 1)
      : (m.rate['unit:' + (b === 45 ? DOCK_BY_AGE[age - 1]! : b)] ?? 1);
    return trainingCycle(u.timeAt?.[String(b)] ?? u.trainTime, [
      { kind: 'train', op: 'mul', v: m.timeMul['unit:' + unit] ?? 1 },
      { kind: 'train', op: 'mul', v: clsT },
      { kind: 'work', op: 'mul', v: workRate },
    ]).cycle;
  };
  const spawnPaidVillager = (from: number, tcSlot: number | undefined, t: number, horizonActive: boolean) => {
    paidVils++;
    villagerEvents.push({ from, to: r1(t), step: activeStep(), ...(tcSlot !== undefined ? { tcSlot } : {}) });
    if (horizonActive && (queueCursor >= fullQueue.length || born >= finalVils)) {
      if (cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
      assignDynamicWorker(t, cachedFarmWood);
    } else if (customRuntime?.isSteadyObserving() && born >= finalVils) assignObserver();
    else assign(t);
  };
  const completeUnitSlot = (
    key: number,
    b: number,
    slot: number,
    active: { job: { p?: Pending; left: number; unit: number; transitionIndex?: number; startedAt?: number; combatBatch?: (typeof combatArmyBatches)[number]; obsUnit?: MutableUnitHandle }; left: number },
    t: number,
    horizonActive: boolean,
  ) => {
    unitBusy.delete(key);
    obsRecorder?.noteUnitDone(active.job.obsUnit, t);
    if (active.job.combatBatch) {
      active.job.combatBatch.doneAt = r1(t);
      if (isTimelineCombatUnit(active.job.unit)) completedCombatArmy++;
    }
    if (active.job.transitionIndex !== undefined) customRuntime?.noteTransitionFinished(active.job.transitionIndex, t);
    else customRuntime?.slotFinished(b, slot, active.job.unit, t);
    if (active.job.unit === eco.fishingShip?.unit) {
      fishingShips++;
      pool.addFishingShip();
    }
    if (!active.job.p && active.job.unit === VILLAGER_UNIT_ID && customRuntime) spawnPaidVillager(active.job.startedAt ?? r1(t), slot, t, horizonActive);
    if (active.job.p) finish(active.job.p, t);
  };
  const pushBlockedAnoms = (p: Pending, t: number, includeShort: boolean) => {
    if (p.blockedSince === undefined || !(t - p.blockedSince > 1e-9)) return;
    const from = r1(p.blockedSince),
      wait = r1(t - p.blockedSince);
    if (p.short?.length) {
      if (includeShort) {
        for (const s of p.short) {
          stepAnoms[p.step]!.push({ type: 'resource_short', resource: s.res, shortfall: s.amount, waitSec: wait, from, to: r1(t), reasonZh: `${ZH[s.res]}差 ${s.amount}（等待 约 ${wait} 秒）` });
        }
      }
    } else {
      stepAnoms[p.step]!.push({ type: 'pop_block', waitSec: wait, from, to: r1(t), reasonZh: `卡人口 等房子 约 ${wait} 秒` });
    }
  };
  const findFirstManualBuild = () => {
    for (let i = 0; i < constructions.length; i++) if (constructions[i]!.building > 0 && !constructions[i]!.auto) return i;
    return -1;
  };
  const startStep = (i: number, t: number) => {
    const st = bo.steps[i]!;
    const reached = ageUps.find((x) => x.reachAt > 0 && t - x.reachAt > 1e-9 && t - x.reachAt <= TICK + 1e-9);
    startAt[i] = reached ? reached.reachAt : r1(t);
    obsRecorder?.recordStepPreStock(i, stock);
    pool.ensureCache(computeTaskPhysics);
    for (let ai = 0; ai < st.actions.length; ai++) {
      const a = st.actions[ai]!;
      if (a.type === 'gather') {
        if (a.from) {
          pool.transfer(a.from === 'hunt' ? ['hunt', 'sheep', 'boar', 'deer'] : [a.from], a.task, a.count, t, villagerSpeed(), customRuntime?.releaseFarmPlot);
          tryBindUnboundCamps();
        }
        continue;
      }
      if (a.type === 'lure') {
        if (a.target === 'boar') pool.startLureBoar(villagerSpeed());
        continue;
      }
      const rawCost = a.type === 'train' ? actionCost(a) : actionCost(a);
      const totalCost = a.type === 'train'
        ? { food: rawCost.food * (a.count ?? 1), wood: rawCost.wood * (a.count ?? 1), gold: rawCost.gold * (a.count ?? 1), stone: rawCost.stone * (a.count ?? 1) }
        : rawCost;
      const obsAction = obsRecorder?.registerStepAction(i, ai, a, startAt[i]!, totalCost) ?? undefined;
      if (a.type === 'train') {
        for (let k = 0; k < (a.count ?? 1); k++) {
          const p: Pending = { step: i, a: { ...a, count: 1 }, ...(obsAction ? { obsAction } : {}) };
          stepPending[i]!.push(p);
          payQ.push(p);
        }
        continue;
      }
      const p: Pending = { step: i, a, ...(obsAction ? { obsAction } : {}) };
      stepPending[i]!.push(p);
      payQ.push(p);
    }
    snap[i] = {
      stock: { food: Math.floor(stock.food), wood: Math.floor(stock.wood), gold: Math.floor(stock.gold), stone: Math.floor(stock.stone) },
      pop: { used: popUsed(), cap: popCap },
      villagers: { food: FOOD.reduce((s, k) => s + alloc[k], 0), wood: alloc.wood, gold: alloc.gold, stone: alloc.stone, build: alloc.build + (customRuntime?.lockedBuilderCount() ?? 0), idle: idleVils },
    };
    mineTracker?.snapshotStep(i);
    if (stepPending[i]!.length === 0) markStepDone(i, t);
  };

  const steadySlotDriver = customRuntime
    ? {
        at: 0,
        horizonActive: false,
        tcVilBusy: 0,
        built,
        busy: (b: number, slot: number) => unitBusy.has(b * 1024 + slot),
        queued: (b: number, unit: number) => unitQueues.get(b)?.some((item) => item.unit === unit) ?? false,
        paying: (unit: number) => payQ.some((item) => item.a.type === 'train' && item.a.unit === unit),
        start: (unit: number, b: number, slot: number) => {
          const c = costOf('unit', unit);
          const pendingVils = steadySlotDriver!.horizonActive || unit === VILLAGER_UNIT_ID ? steadySlotDriver!.tcVilBusy + extraPendingVillagers() : 0;
          if (popUsed() + pendingVils + 1 > popCap || !canPayWithForceDrop(c, unit === VILLAGER_UNIT_ID)) return null;
          pay(
            c,
            macroLedger ? classifySpendCategory('unit', unit, eco) : 'eco',
            cashflow
              ? {
                  stepIndex: null,
                  kind: 'train_start',
                  meta: { entityKind: 'unit', entityId: unit, count: 1, labelZh: unit === VILLAGER_UNIT_ID ? '村民 ×1' : `单位 ${unit} ×1` },
                }
              : undefined,
          );
          if (unit !== VILLAGER_UNIT_ID) military++;
          const left = unitTrainCycle(unit, b, true);
          const startedAt = r1(steadySlotDriver!.at);
          let combatBatch: (typeof combatArmyBatches)[number] | undefined;
          if (unit !== VILLAGER_UNIT_ID) combatArmyBatches.push((combatBatch = { unitId: unit, buildingId: b, startedAt, doneAt: null, source: 'steady' }));
          const obsUnit = obsRecorder?.addUnitQueued({ unitId: unit, buildingId: b, stepIndex: null, source: 'steady', queuedAt: cashflowAtSec, startedAt });
          unitBusy.set(b * 1024 + slot, { job: { left: 1, unit, startedAt, ...(combatBatch ? { combatBatch } : {}), ...(obsUnit ? { obsUnit } : {}) }, left });
          return left;
        },
      }
    : null;

  const drawNaturalInput = { task: 'sheep' as Task, want: 0, yieldMul: 1, sheepYieldMul: 1, huntYieldMul: 1, born: 0, built, at: 0 };
  const idxYieldMul = (ti: number) => (ti === 0 || ti === 3 ? tickSheepYieldMul : ti === 4 ? tickBerriesYieldMul : tickHuntYieldMul);
  const workerFoodDraw: WorkerFoodDraw | undefined = customRuntime
    ? {
        drawNatural: (task, want) => {
          drawNaturalInput.task = task;
          drawNaturalInput.want = want;
          drawNaturalInput.yieldMul = task === 'sheep' || task === 'hunt' ? tickSheepYieldMul : task === 'boar' || task === 'deer' ? tickHuntYieldMul : task === 'berries' ? tickBerriesYieldMul : 1;
          drawNaturalInput.sheepYieldMul = tickSheepYieldMul;
          drawNaturalInput.huntYieldMul = tickHuntYieldMul;
          drawNaturalInput.born = born;
          drawNaturalInput.at = tickNow;
          return customRuntime.drawWorkerNaturalFood(drawNaturalInput);
        },
        drawNaturalIdx: (ti, want) => customRuntime.drawWorkerNaturalFoodByIdx(ti, want, idxYieldMul(ti), tickSheepYieldMul, tickHuntYieldMul, born, built, tickNow),
        naturalReachable: (ti) => customRuntime.naturalReachable(ti, idxYieldMul(ti), tickSheepYieldMul, tickHuntYieldMul, born, built),
        drawFarm: (workerId, want) => customRuntime.drawWorkerFarmFood(workerId, want),
        farmRemaining: (workerId) => customRuntime.farmRemaining(workerId),
        releaseFarmPlot: (workerId) => customRuntime.releaseFarmPlot(workerId),
      }
    : undefined;
  const trainingBuildings = new Set<number>();
  const depositFishingShip = (amount: number) => {
    const shipFoodNet = amount * (1 + (m.depositBonus.food ?? 0));
    const prevShipFood = stock.food;
    stock.food += shipFoodNet;
    if (cashflow && shipFoodNet > 1e-9) {
      cashflow.recordGatherDeposit(cashflowAtSec, 'food', prevShipFood, shipFoodNet, stock, GATHER_LABEL_BY_RES.food);
    }
    ledger?.onDeposit('food', shipFoodNet);
    macroLedger?.onDeposit('food', shipFoodNet);
    seriesRecorder?.onDeposit('food', shipFoodNet);
    const shipGold = VARANGIAN_INCOME?.income?.(m, 'fish', amount, scope)?.gold ?? 0;
    if (shipGold) {
      const prevShipGold = stock.gold;
      stock.gold += shipGold;
      if (cashflow && shipGold > 1e-9) {
        cashflow.recordGatherDeposit(cashflowAtSec, 'gold', prevShipGold, shipGold, stock, BYPRODUCT_LABEL_BY_RES.gold);
      }
      ledger?.onDeposit('gold', shipGold);
      macroLedger?.onDeposit('gold', shipGold);
      seriesRecorder?.onDeposit('gold', shipGold);
      if (mineTracker && shipGold > 0) mineTracker.addVarangianGold(shipGold);
    }
  };
  let ledgerAtRequestedSec: HarassmentLedgerSnapshot | undefined =
    ledger && requestedLedgerAt !== undefined && requestedLedgerAt <= 1e-9 ? ledger.snapshot(0, stock, pool.sumCarriedByRes()) : undefined;
  const useDynamicPool = Boolean(fullCustom?.dynamicPool && customRuntime);
  const horizonLimit = fullCustom?.horizonSec;
  let t = 0;
  let timedOut = false;

  const onReseedWood =
    macroLedger || cashflow || obsRecorder
      ? (w: number) => {
          macroLedger?.noteFarmReseedWood(w, t);
          if (cashflow && w > 1e-9) {
            const before = { ...stock, wood: stock.wood + w };
            cashflow.recordSpend(cashflowAtSec, null, 'auto_farm', before, { food: 0, wood: w, gold: 0, stone: 0 }, { entityKind: 'building', entityId: 50, count: 1, labelZh: '自动续田' });
          }
        }
      : undefined;
  const payAutoHouse = (): boolean => {
    const c = cachedHouseCost ?? (cachedHouseCost = costOf('building', HOUSE_ID));
    if (!afford(c)) return false;
    pay(c, 'eco', cashflow ? { stepIndex: null, kind: 'auto_house', meta: { entityKind: 'building', entityId: HOUSE_ID, count: 1, labelZh: '自动补房 ×1' } } : undefined);
    housePaidAt.push(r1(t));
    const autoHouseItem: Construction = { building: HOUSE_ID, progress: 0, bt: buildingTime(HOUSE_ID, 25), step: -1, auto: true };
    constructions.push(autoHouseItem);
    obsRecorder?.bindBuildingConstruction(autoHouseItem, { buildingId: HOUSE_ID, stepIndex: null, source: 'auto_house', queuedAt: cashflowAtSec, paidAt: cashflowAtSec, builders: 1 });
    return true;
  };
  const countBorrowedBuilders = (): number => {
    let n = 0;
    for (let i = 0; i < constructions.length; i++) if (constructions[i]!.borrowed) n++;
    return n;
  };

  const processPayQ = (horizonActive: boolean): boolean => {
    let didSimEvent = false;
    const payQLenBefore = payQ.length;
    const skipPay = (p: Pending, markEvent = false) => {
      p.paid = true;
      if (markEvent) didSimEvent = true;
      payQ.shift();
      finish(p, t);
    };
    while (payQ.length) {
      const p = payQ[0]!;
      const a = p.a;
      if (a.type === 'marketTrade') {
        if (hasCompletedMarket(built)) {
          if (p.prereq) {
            const wait = r1(t - (p.blockedSince ?? t));
            if (wait > 1e-9) stepAnoms[p.step]!.push({ type: 'prereq_wait', waitSec: wait, from: r1(p.blockedSince ?? t), to: r1(t), missing: ['市场'], reasonZh: `等市场建成 约 ${wait} 秒` });
            p.prereq = false;
            p.blockedSince = p.missing = undefined;
          }
          const mktBefore = ledger || macroLedger || cashflow || obsRecorder ? { ...stock } : null;
          const tradesBeforeLen = marketState.trades.length;
          const tradeRes = marketState.execute({ step: p.step, at: t, resource: a.resource, direction: a.direction, lots: a.lots, civ, doneTechs, stock });
          if (mktBefore) {
            const mktDelta: Stock = { food: stock.food - mktBefore.food, wood: stock.wood - mktBefore.wood, gold: stock.gold - mktBefore.gold, stone: stock.stone - mktBefore.stone };
            ledger?.onMarketTrade(mktDelta);
            macroLedger?.onMarketTrade(mktDelta);
            obsRecorder?.noteActionCostDelta(p.obsAction, mktDelta);
            obsRecorder?.noteActionStarted(p.obsAction, t);
            if (cashflow) {
              const cur = { ...mktBefore };
              for (let ti = tradesBeforeLen; ti < marketState.trades.length; ti++) {
                const tr = marketState.trades[ti]!;
                const resKey: Res = tr.resource === 'Food' ? 'food' : tr.resource === 'Wood' ? 'wood' : 'stone';
                const lotDelta = zeroStock();
                lotDelta.gold = tr.goldDelta;
                lotDelta[resKey] = tr.resourceDelta;
                const dirZh = tr.direction === 'buy' ? '买入' : '卖出';
                const lotSeq = cashflow.recordSignedDelta(cashflowAtSec, p.step, 'market_trade', cur, lotDelta, {
                  entityKind: 'building',
                  entityId: 84,
                  count: 1,
                  labelZh: `市场${dirZh}${ZH[resKey]}（第 ${tr.lot} 手）`,
                });
                cur.gold += tr.goldDelta;
                cur[resKey] += tr.resourceDelta;
                obsRecorder?.noteActionPaid(p.obsAction, cashflowAtSec, lotSeq);
              }
            }
          }
          if (tradeRes.failure) {
            stepAnoms[p.step]!.push({
              type: 'resource_short',
              ...(tradeRes.failure.shortfallResource ? { resource: tradeRes.failure.shortfallResource } : {}),
              shortfall: tradeRes.failure.shortfall,
              waitSec: 0,
              from: r1(t),
              to: r1(t),
              reasonZh: tradeRes.failure.reasonZh,
            });
          }
          skipPay(p, true);
          continue;
        }
        if (constructions.some((c) => MARKET_BUILDING_IDS.has(c.building))) {
          p.prereq = true;
          p.blockedSince ??= t;
          p.missing = ['市场'];
          break;
        }
        const fail = marketState.recordMissingMarket({ step: p.step, at: t, resource: a.resource, direction: a.direction, lots: a.lots, civ, doneTechs, stock });
        stepAnoms[p.step]!.push({ type: 'prereq_wait', waitSec: 0, from: r1(t), to: r1(t), missing: ['市场'], reasonZh: fail.reasonZh });
        skipPay(p, true);
        continue;
      }
      if (a.type === 'research' && (a.tech === 47 || a.tech === 15) && doneTechs.has(a.tech)) {
        p.startedAt = r1(t);
        obsRecorder?.noteActionStarted(p.obsAction, t);
        skipPay(p, true);
        continue;
      }
      if (a.type === 'research' && RESEARCH_SITE_GATE[a.tech] && !doneTechs.has(a.tech)) {
        const gate = RESEARCH_SITE_GATE[a.tech]!;
        if (gate.ids.some((id) => (built.get(id) ?? 0) > 0)) {
          if (p.siteBlockedSince !== undefined) {
            const wait = r1(t - p.siteBlockedSince);
            if (wait > 1e-9) stepAnoms[p.step]!.push({ type: 'prereq_wait', from: r1(p.siteBlockedSince), to: r1(t), waitSec: wait, missing: [gate.label], researchSite: gate.label, reasonZh: `等${gate.label}建成 约 ${wait} 秒` });
            p.siteBlockedSince = undefined;
          }
        } else if (constructions.some((c) => gate.ids.includes(c.building))) {
          p.siteBlockedSince ??= t;
          break;
        } else {
          stepAnoms[p.step]!.push({ type: 'prereq_wait', waitSec: 0, from: r1(t), to: r1(t), missing: [gate.label], reasonZh: `未研究：流程中尚未建造${gate.label}` });
          skipPay(p);
          continue;
        }
      }
      if ((armenians?.infrastructure || georgians?.infrastructure) && a.type === 'research') {
        if (completedResearch.has(a.tech)) {
          p.done = true;
          skipPay(p);
          continue;
        }
        if (constructions.some((c) => c.p?.a.type === 'research' && c.p.a.tech === a.tech)) break;
        const sites = georgians?.infrastructure ? georgianResearchSites(georgians, a.tech) : armenianResearchSites(armenians, a.tech);
        if (sites && !sites.some((building) => (built.get(building) ?? 0) > 0)) {
          p.siteBlockedSince ??= t;
          p.siteIds = sites;
          break;
        }
        if (p.siteBlockedSince !== undefined) {
          const wait = r1(t - p.siteBlockedSince),
            site = armenianSiteName(p.siteIds ?? []);
          if (wait > 0) stepAnoms[p.step]!.push({ type: 'prereq_wait', from: r1(p.siteBlockedSince), to: r1(t), waitSec: wait, missing: [site], researchSite: site, reasonZh: `等${site}建成 约 ${wait} 秒` });
          p.siteBlockedSince = undefined;
        }
      }
      if (a.type === 'build' && mechanism.buildingReady?.(scope, a.building, age, built) === false) break;
      if (mechanism.researchSites && a.type === 'research') {
        const sites = mechanism.researchSites(eco, a.tech, scope);
        if (sites.some((site) => site > 0) && !sites.some((site) => (built.get(site) ?? 0) > 0)) break;
      }
      if (a.type === 'train') {
        const at = customRuntime?.trainingSitesFor(a.unit) ?? eco.units[a.unit]?.at ?? [];
        const unlockTech = requiredTrainingUnlockTech(a.unit, at.find((b) => (built.get(b) ?? 0) > 0) ?? at[0]);
        const ageUpInFlight = (minAge: number) =>
          (tcState?.kind === 'research' && tcState.p?.a.type === 'ageUp' && tcState.p.a.age >= minAge) || tcResearch.some((q) => q.a.type === 'ageUp' && q.a.age >= minAge);
        if (unlockTech === 47) {
          const minAge = trainingUnitAge(civ, a.unit, 4);
          if (age < minAge) {
            if (ageUpInFlight(minAge)) {
              p.prereq = true;
              p.blockedSince ??= t;
              p.missing = [minAge === 4 ? '帝王时代' : '城堡时代'];
              break;
            }
            stepAnoms[p.step]!.push({ type: 'prereq_wait', waitSec: 0, from: r1(t), to: r1(t), reasonZh: minAge === 4 ? '需到达帝王时代后方可训练' : '需到达城堡时代后方可训练' });
            skipPay(p);
            continue;
          }
        }
        if (unlockTech !== undefined && !doneTechs.has(unlockTech)) {
          const unlockInFlight =
            constructions.some((c) => c.building === -unlockTech) ||
            (tcState?.kind === 'research' && tcState.p?.a.type === 'research' && tcState.p.a.tech === unlockTech) ||
            tcResearch.some((q) => q.a.type === 'research' && q.a.tech === unlockTech) ||
            (unlockTech === 47 && freeChemistry && ageUpInFlight(4));
          const unlockLabel = unlockTech === 47 ? '化学' : unlockTech === 16 ? '无政府' : unlockTech === 483 ? '掠夺者' : '解锁科技';
          if (unlockInFlight) {
            p.prereq = true;
            p.blockedSince ??= t;
            p.missing = [unlockLabel];
            break;
          }
          stepAnoms[p.step]!.push({ type: 'prereq_wait', waitSec: 0, from: r1(t), to: r1(t), missing: [unlockLabel], reasonZh: `未完成解锁科技：${unlockLabel}` });
          skipPay(p);
          continue;
        }
        if (p.prereq) {
          const wait = r1(t - (p.blockedSince ?? t));
          if (wait > 1e-9) stepAnoms[p.step]!.push({ type: 'prereq_wait', waitSec: wait, from: r1(p.blockedSince ?? t), to: r1(t), missing: p.missing ?? [], reasonZh: `等${p.missing?.[0] ?? '解锁科技'} 约 ${wait} 秒` });
          p.prereq = false;
          p.blockedSince = p.missing = undefined;
        }
        if (!at.some((b) => (built.get(b) ?? 0) > 0)) break;
        if ((horizonActive ? popUsed() + (tcState?.kind === 'vil' ? 1 : 0) + extraPendingVillagers() : popUsed()) + 1 > popCap) {
          p.blockedSince ??= t;
          break;
        }
      }
      if (a.type === 'ageUp' && !ageReqOk(eco.ageReq?.[String(a.age)]?.req, built, mechanism.prerequisiteCiv?.(scope, civ) ?? civ)) {
        if (!p.prereq) {
          p.blockedSince ??= t;
          p.prereq = true;
          const lack = (ageReqMain(eco.ageReq?.[String(a.age)]?.req)?.leaves ?? []).filter((l) => !l.b.some((b) => (built.get(b) ?? 0) > 0));
          const pending = lack.filter((l) => constructions.some((c) => l.b.includes(c.building)) || payQ.some((q) => q.a.type === 'build' && l.b.includes(q.a.building)));
          p.missing = (pending.length ? pending : lack).map((l) => l.zh);
        }
        break;
      }
      if ((a.type === 'ageUp' || (a.type === 'research' && eco.techs[a.tech]?.at === TC)) && tcBuiltCount === 0) {
        p.prereq = true;
        p.blockedSince ??= t;
        p.missing = ['城镇中心'];
        break;
      }
      if (p.prereq) {
        const wait = r1(t - (p.blockedSince ?? t));
        if (wait > 1e-9 && a.type === 'ageUp') {
          stepAnoms[p.step]!.push({
            type: 'prereq_wait',
            waitSec: wait,
            from: r1(p.blockedSince ?? t),
            to: r1(t),
            age: a.age,
            need: ageReqMain(eco.ageReq?.[String(a.age)]?.req)?.n ?? 2,
            missing: p.missing ?? [],
            reasonZh: `等前置建筑 约 ${wait} 秒`,
          });
        }
        p.prereq = false;
        p.blockedSince = undefined;
      }
      const c = payQHeadActionCost(p);
      if (!canPayWithForceDrop(c, a.type === 'ageUp')) {
        if (p.blockedSince === undefined) {
          p.blockedSince = t;
          p.short = RES_LIST.filter((r) => stock[r] < c[r]).map((r) => ({ res: r, amount: Math.ceil(c[r] - stock[r]) }));
        }
        break;
      }
      const spendKind: 'eco' | 'military' = !macroLedger
        ? 'eco'
        : a.type === 'build'
          ? classifySpendCategory('building', a.building, eco)
          : a.type === 'train'
            ? classifySpendCategory('unit', a.unit, eco)
            : a.type === 'research'
              ? classifySpendCategory('tech', a.tech, eco)
              : a.type === 'upgrade'
                ? classifySpendCategory('up', a.unit, eco)
                : 'eco';
      const activeRelocMap = () => {
        if (activeMuleRelocations.length === 0) return undefined;
        const map = new Map<number, { readonly startedAt: number; readonly until: number }>();
        for (let ri = 0; ri < activeMuleRelocations.length; ri++) {
          const r = activeMuleRelocations[ri]!;
          map.set(r.campId, { startedAt: r.startedAt, until: r.resumeAtSec });
        }
        return map;
      };
      const stepAllowedCampTasks = a.type === 'build' ? allowedCampTasksForBuilding(a.building) : [];
      const isStepCampBuild = stepAllowedCampTasks.length > 0;
      const stepRefreshTarget =
        a.type === 'build' && a.campRefresh && isFixedWoodCampBuilding(a.building)
          ? pickMostDegradedFixedWoodZone(campTracker.woodlineZoneStates(activeRelocMap()), a.building)
          : null;
      const stepCampTask: CampAssignmentTask | undefined =
        stepRefreshTarget !== null
          ? 'wood'
          : a.type === 'build' && isStepCampBuild
            ? a.campTask && canBuildingServeCampAssignment(a.building, a.campTask)
              ? a.campTask
              : stepAllowedCampTasks.length === 1
                ? stepAllowedCampTasks[0]
                : undefined
            : undefined;
      const effectiveBuildCount = a.type === 'build' ? (a.campRefresh ? 1 : (a.count ?? 1)) : 1;
      const cfEntry: { stepIndex: number | null; kind: SimCashflowEventKind; meta: CashflowEventMeta } | undefined = cashflow
        ? a.type === 'build'
          ? {
              stepIndex: p.step,
              kind: stepRefreshTarget !== null ? 'auto_wood_refresh' : 'build_foundation',
              meta: {
                entityKind: 'building',
                entityId: a.building,
                count: effectiveBuildCount,
                labelZh:
                  a.building === TC && tcBuiltCount === 0
                    ? '首座城镇中心'
                    : a.building === HOUSE_ID
                      ? `房屋 ×${effectiveBuildCount}`
                      : `建筑 ${a.building}${effectiveBuildCount > 1 ? ` ×${effectiveBuildCount}` : ''}`,
                ...(isStepCampBuild ? { campSource: 'step' as const } : {}),
                ...(stepCampTask !== undefined ? { campTask: stepCampTask } : {}),
                ...(stepRefreshTarget !== null
                  ? {
                      campId: stepRefreshTarget.campId,
                      zoneIndex: stepRefreshTarget.zoneIndex,
                      ...(isSettlementBuilding(a.building) ? { retiresSettlement: true } : {}),
                    }
                  : {}),
              },
            }
          : a.type === 'train'
            ? { stepIndex: p.step, kind: 'train_start', meta: { entityKind: 'unit', entityId: a.unit, count: a.count ?? 1, labelZh: `单位 ${a.unit} ×${a.count ?? 1}` } }
            : a.type === 'research'
              ? { stepIndex: p.step, kind: 'research_start', meta: { entityKind: 'tech', entityId: a.tech, labelZh: a.tech === 22 ? '织布机' : `科技 ${a.tech}` } }
              : a.type === 'ageUp'
                ? { stepIndex: p.step, kind: 'age_up_start', meta: { entityKind: 'tech', entityId: 100 + a.age - 1, labelZh: a.age === 2 ? '封建时代' : a.age === 3 ? '城堡时代' : '帝王时代' } }
                : a.type === 'upgrade'
                  ? { stepIndex: p.step, kind: 'research_start', meta: { entityKind: 'unit', entityId: a.unit, labelZh: `升级 ${a.unit}` } }
                  : undefined
        : undefined;
      const cfSeq = pay(c, spendKind, cfEntry);
      if (a.type === 'build' && stepRefreshTarget !== null) {
        macroLedger?.noteWoodlineRefreshWoodSpent(c.wood, a.building);
      }
      obsRecorder?.noteActionPaid(p.obsAction, cashflowAtSec, cfSeq);
      p.paid = true;
      if ((a.type === 'train' || a.type === 'build') && !stepCost[p.step]) stepCost[p.step] = c;
      payQ.shift();
      pushBlockedAnoms(p, t, true);
      if (a.type === 'build') {
        const n = effectiveBuildCount,
          bt = buildingTime(a.building);
        obsRecorder?.noteActionStarted(p.obsAction, t);
        if (a.building === TC && (tcBuiltCount > 0 || constructions.some((x) => x.building === TC))) macroLedger?.noteExtraTcStart(t);
        customRuntime?.noteBuildPaid(a.building, t, p);
        const locked = customRuntime?.startBuild({ pending: p, building: a.building, count: n, bt, alloc, at: t, ...(harassmentRt ? { availableForLock: pool.countAvailableForLock } : {}) }) as
          | Construction[]
          | null
          | undefined;
        const cfSeqs = cfSeq !== null ? [cfSeq] : [];
        if (locked) {
          for (let li = 0; li < locked.length; li++) {
            const item = locked[li]!;
            const origins = customRuntime!.lockedOriginsOf(item);
            if (origins) pool.lockForConstruction(item, origins, customRuntime!.releaseFarmPlot);
            const repId = li === 0 && stepRefreshTarget !== null ? stepRefreshTarget.campId : undefined;
            if (repId !== undefined) item.replacesCampId = repId;
            let campEntId: number | undefined;
            if (isStepCampBuild) {
              const ent = campTracker.registerCampConstructionPhase2({
                constructionRef: item,
                buildingId: a.building,
                source: 'step',
                explicitTask: stepCampTask ?? null,
                queuedAt: startAt[p.step] ?? cashflowAtSec,
                paidAt: cashflowAtSec,
                stepIndex: p.step,
                cashflowSeqs: cfSeqs,
                isSecondaryGold: stepCampTask === 'gold' && Boolean(harassmentRt?.isSecondaryGoldActive()),
                ...(repId !== undefined ? { replacesCampId: repId } : {}),
              });
              campEntId = ent.campId;
            }
            obsRecorder?.bindBuildingConstruction(item, {
              buildingId: a.building,
              stepIndex: p.step,
              source: 'step',
              queuedAt: startAt[p.step] ?? cashflowAtSec,
              paidAt: cashflowAtSec,
              builders: Math.max(1, customRuntime!.lockedBuilderCountOf(item)),
              ...(isStepCampBuild ? { campTask: stepCampTask ?? null, cashflowSeqs: cfSeqs, ...(campEntId !== undefined ? { campId: campEntId } : {}) } : {}),
              ...(repId !== undefined ? { replacesCampId: repId, zoneIndex: stepRefreshTarget!.zoneIndex } : {}),
            });
          }
          constructions.push(...locked);
        } else {
          for (let k = 0; k < n; k++) {
            const repId = k === 0 && stepRefreshTarget !== null ? stepRefreshTarget.campId : undefined;
            const item: Construction = {
              building: a.building,
              progress: 0,
              bt,
              step: p.step,
              p,
              ...(stepCampTask !== undefined ? { campTask: stepCampTask } : {}),
              ...(repId !== undefined ? { replacesCampId: repId, preferCampId: repId } : {}),
            };
            constructions.push(item);
            let campEntId: number | undefined;
            if (isStepCampBuild) {
              const ent = campTracker.registerCampConstructionPhase2({
                constructionRef: item,
                buildingId: a.building,
                source: 'step',
                explicitTask: stepCampTask ?? null,
                queuedAt: startAt[p.step] ?? cashflowAtSec,
                paidAt: cashflowAtSec,
                stepIndex: p.step,
                cashflowSeqs: cfSeqs,
                isSecondaryGold: stepCampTask === 'gold' && Boolean(harassmentRt?.isSecondaryGoldActive()),
                ...(repId !== undefined ? { replacesCampId: repId } : {}),
              });
              campEntId = ent.campId;
            }
            obsRecorder?.bindBuildingConstruction(item, {
              buildingId: a.building,
              stepIndex: p.step,
              source: 'step',
              queuedAt: startAt[p.step] ?? cashflowAtSec,
              paidAt: cashflowAtSec,
              builders: Math.max(1, alloc.build),
              ...(isStepCampBuild ? { campTask: stepCampTask ?? null, cashflowSeqs: cfSeqs, ...(campEntId !== undefined ? { campId: campEntId } : {}) } : {}),
              ...(repId !== undefined ? { replacesCampId: repId, zoneIndex: stepRefreshTarget!.zoneIndex } : {}),
            });
          }
        }
        if (a.building === HOUSE_ID) for (let k = 0; k < n; k++) housePaidAt.push(r1(t));
      } else if (a.type === 'train') {
        military++;
        const sites = customRuntime?.trainingSitesFor(a.unit) ?? eco.units[a.unit]?.at ?? [];
        const at = sites.find((b) => (built.get(b) ?? 0) > 0)!;
        const transitionIndex = customRuntime?.noteTransitionQueued(a.unit, at, t);
        const obsUnit = obsRecorder?.addUnitQueued({
          unitId: a.unit,
          buildingId: at,
          stepIndex: p.step,
          source: transitionIndex !== undefined ? 'transition' : 'order_step',
          queuedAt: cashflowAtSec,
        });
        const q = unitQueues.get(at) ?? [];
        q.push({ p, left: 1, unit: a.unit, ...(transitionIndex !== undefined ? { transitionIndex } : {}), ...(obsUnit ? { obsUnit } : {}) });
        unitQueues.set(at, q);
      } else if (a.type === 'research' || a.type === 'ageUp') {
        if (a.type === 'research' && eco.techs[a.tech]?.at !== TC) {
          p.startedAt = r1(t);
          obsRecorder?.noteActionStarted(p.obsAction, t);
          constructions.push({ building: -a.tech, progress: 0, bt: techTimeOf(a.tech, eco.techs[a.tech]?.at), step: p.step, p, borrowed: undefined });
        } else {
          p.queuedAt = t;
          p.queuedBusy = tcState?.kind === 'research' ? 'research' : 'vil';
          tcResearch.push(p);
        }
      } else if (a.type === 'upgrade') {
        p.startedAt = r1(t);
        obsRecorder?.noteActionStarted(p.obsAction, t);
        constructions.push({ building: -100000 - a.unit, progress: 0, bt: techTimeOf(UPGRADE_TECH_ID[a.unit], eco.units[a.unit]?.at[0], ups[a.unit]?.[1] ?? 0), step: p.step, p });
      }
    }
    if (payQ.length !== payQLenBefore) didSimEvent = true;

    return didSimEvent;
  };
  const processAutoHousesAndFarms = (horizonActive: boolean): boolean => {
    let didSimEvent = false;
    let houseBt = 0;
    if (customRuntime) houseBt = cachedHouseBt < 0 ? (cachedHouseBt = buildingTime(HOUSE_ID, 25)) : cachedHouseBt;
    const autoHouseMargin = customRuntime ? customRuntime.autoHouseMargin(houseBt) : 2;
    if (horizonActive) {
      if (tcBuiltCount > 0 && P.autoHouses && popCap < 200) {
        let activeAutoHouses = 0;
        for (let i = 0; i < constructions.length; i++) if (constructions[i]!.building === HOUSE_ID) activeAutoHouses++;
        const effectivePopPerMin = Math.max(customRuntime?.steadyPopPerMin() ?? 0, tcBuiltCount * 2.4);
        const maxConcurrentHouses = tcBuiltCount >= 2 || effectivePopPerMin >= 10 ? 2 : 1;
        const horizonHouseMargin = Math.max(autoHouseMargin, Math.ceil(effectivePopPerMin * ((houseBt || 25) / 60)) + 1);
        const pendingVils = (tcState?.kind === 'vil' ? 1 : 0) + extraPendingVillagers();
        while (activeAutoHouses < maxConcurrentHouses) {
          const pendingHousePop = activeAutoHouses * Math.max(1, resolveCivBuildingPop(eco, civ, HOUSE_ID, scope));
          if (popCap + pendingHousePop >= 200 || popCap + pendingHousePop - (popUsed() + pendingVils) > horizonHouseMargin) break;
          const wasConcurrent = activeAutoHouses >= 1;
          if (!payAutoHouse()) break;
          didSimEvent = true;
          macroLedger?.noteAutoHouseBuilt(wasConcurrent);
          activeAutoHouses++;
        }
      }
      if (customRuntime) {
        if (cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
        const { pendingFarms, borrowedFarmBuilders } = countPendingFarms();
        let deficit = alloc.farm + borrowedFarmBuilders - (customRuntime.farmPlotCount() + pendingFarms);
        while (deficit > 0 && stock.wood + 1e-9 >= cachedFarmWood) {
          pay({ food: 0, wood: cachedFarmWood, gold: 0, stone: 0 }, 'eco', cashflow ? { stepIndex: null, kind: 'auto_farm', meta: { entityKind: 'building', entityId: 50, count: 1, labelZh: '自动铺田 ×1' } } : undefined);
          customRuntime.noteBuildPaid(50, t);
          const autoFarmItem: Construction = { building: 50, progress: 0, bt: buildingTime(50, 15), step: -1, auto: true };
          constructions.push(autoFarmItem);
          obsRecorder?.bindBuildingConstruction(autoFarmItem, { buildingId: 50, stepIndex: null, source: 'auto_farm', queuedAt: cashflowAtSec, paidAt: cashflowAtSec, builders: 1 });
          macroLedger?.noteAutoFarmBuilt();
          didSimEvent = true;
          deficit--;
        }
      }
    } else if (tcBuiltCount > 0 && P.autoHouses && popCap < 200 && popCap - popUsed() <= autoHouseMargin && !constructions.some((c) => c.building === HOUSE_ID)) {
      if (payAutoHouse()) didSimEvent = true;
    }

    return didSimEvent;
  };
  const evaluatePhase2Auto = (horizonActive: boolean): boolean => {
    let didSimEvent = false;
    if (payQ.length === 0 && tcBuiltCount > 0) {
      const remainingWindowSec =
        horizonLimit !== undefined
          ? horizonActive && landingCapturedAt !== null
            ? Math.max(0, horizonLimit - t)
            : Math.min(CAMP_PAYBACK_DEFAULTS.defaultSteadyRemainSec, Math.max(0, horizonLimit - t))
          : CAMP_PAYBACK_DEFAULTS.defaultSteadyRemainSec;
      const speed = villagerSpeed();
      const autoCandidates: Phase2AutoActionCandidate[] = [];
      if (horizonActive && landingCapturedAt !== null) {
        const campCandidates: AutoCampCandidateInput[] = [];
        for (const task of EXPANDABLE_CAMP_TASKS) {
          const workerCount = alloc[task];
          const currentCamps = campTracker.effectiveCampCount(task);
          const buildingCampsInFlight = campTracker.buildingCampCount(task);
          if (currentCamps < 1 || buildingCampsInFlight > 0 || workerCount < 3) continue;
          const campBid = resolveCampBuildingForTask(civ, task);
          const { workRate, carry } = calcGatherWorkCarry(eco, m, ECO_TASK[task]);
          campCandidates.push({
            task,
            buildingId: campBid,
            workerCount,
            currentCamps,
            buildingCampsInFlight,
            workRate,
            carry,
            speed,
            depositBonusMul: 1 + (m.depositBonus[task] ?? 0),
            walkTiles: P.walkTiles,
            campCost: costOf('building', campBid),
            campBuildTimeSec: buildingTime(campBid, eco.buildings[campBid]?.buildTime ?? 35),
            builderMultiplier,
            remainingWindowSec,
          });
        }
        const chosenCamp = campCandidates.length > 0 ? selectBestAutoCampExpansion(stock, campCandidates) : null;
        if (chosenCamp) {
          autoCandidates.push({ kind: 'auto_camp', task: chosenCamp.task, chosen: chosenCamp, expectedNetGain: chosenCamp.expectedNetGain });
        }
        if (!phase2Policy?.disableAutoFarmAnchor && !phase2Policy?.disableMultiRingFarm && !m.farmNoWalk && alloc.farm > 0) {
          const currentFarmAnchors = campTracker.countEligibleFarmAnchors(built);
          let farmAnchorsInFlight = 0;
          for (let ci = 0; ci < constructions.length; ci++) {
            const cItem = constructions[ci]!;
            if (
              cItem.building === TC ||
              cItem.building === 68 ||
              cItem.building === 1734 ||
              cItem.autoCampKind === 'auto_farm_anchor' ||
              (isSettlementBuilding(cItem.building) && (cItem.campTask === 'berries' || cItem.campTask === 'farm' || cItem.autoCampTask === 'farm'))
            ) {
              farmAnchorsInFlight++;
            }
          }
          const anchorBid = resolveFarmAnchorBuildingForCiv(civ);
          const anchorCost = costOf('building', anchorBid);
          const { workRate, carry } = calcGatherWorkCarry(eco, m, ECO_TASK.farm);
          const farmEval = evaluateAutoFarmAnchor({
            activeFarmers: alloc.farm,
            currentFarmAnchors,
            farmAnchorsInFlight,
            farmNoWalk: m.farmNoWalk,
            workRate,
            carry,
            speed,
            nearTiles: P.nearTiles,
            depositBonusMul: 1 + (m.depositBonus.food ?? 0),
            resolveEffectiveRate: (rawRate) => mechanismFarmRate(scope, 'farm', rawRate),
            anchorCost,
            anchorBuildTimeSec: buildingTime(anchorBid, eco.buildings[anchorBid]?.buildTime ?? 35),
            builderMultiplier,
            remainingWindowSec,
          });
          if (farmEval.shouldBuild) {
            autoCandidates.push({
              kind: 'auto_farm_anchor',
              buildingId: anchorBid,
              anchorCost,
              evaluation: farmEval,
              expectedNetGain: farmEval.expectedNetGain,
            });
          }
        }
      }
      if (!phase2Policy?.disableWoodlineDegradation && alloc.wood > 0) {
        const relocMap = activeMuleRelocations.length > 0
          ? new Map(activeMuleRelocations.map((r) => [r.campId, { startedAt: r.startedAt, until: r.resumeAtSec }]))
          : undefined;
        const woodZones = campTracker.woodlineZoneStates(relocMap);
        if (woodZones.length > 0) {
          const { workRate, carry } = calcGatherWorkCarry(eco, m, ECO_TASK.wood);
          const depositBonusMul = 1 + (m.depositBonus.wood ?? 0);
          const mayanWoodMul = m.mayanProductivity.wood ?? 1;
          if ((horizonActive || age >= 2) && !phase2Policy?.disableAutoWoodRefresh) {
            const refreshBid = resolveCampBuildingForTask(civ, 'wood');
            if (isFixedWoodCampBuilding(refreshBid)) {
              const refreshCost = costOf('building', refreshBid);
              const refreshBt = buildingTime(refreshBid, eco.buildings[refreshBid]?.buildTime ?? 35);
              let bestRefresh: Extract<Phase2AutoActionCandidate, { kind: 'auto_wood_refresh' }> | null = null;
              for (let zi = 0; zi < woodZones.length; zi++) {
                const z = woodZones[zi]!;
                if (!isFixedWoodCampBuilding(z.buildingId) || z.refreshInFlight || z.extraWoodlineTiles <= 1e-9) continue;
                const evalRes = evaluateWoodlineRefresh({
                  campId: z.campId,
                  zoneIndex: z.zoneIndex,
                  buildingId: refreshBid,
                  zoneWorkerCount: pool.countZoneWorkers(z.campId),
                  grossWoodExtracted: z.grossWoodExtracted,
                  extraWoodlineTiles: z.extraWoodlineTiles,
                  refreshInFlight: z.refreshInFlight,
                  workRate,
                  carry,
                  speed,
                  depositBonusMul,
                  mayanWoodMul,
                  walkTiles: P.walkTiles,
                  campCost: refreshCost,
                  campBuildTimeSec: refreshBt,
                  builderMultiplier,
                  remainingWindowSec,
                });
                if (evalRes.shouldRefresh && (!bestRefresh || evalRes.expectedNetGain > bestRefresh.expectedNetGain + 1e-9)) {
                  bestRefresh = {
                    kind: 'auto_wood_refresh',
                    campId: z.campId,
                    zoneIndex: z.zoneIndex,
                    buildingId: refreshBid,
                    campCost: refreshCost,
                    evaluation: evalRes,
                    expectedNetGain: evalRes.expectedNetGain,
                  };
                }
              }
              if (bestRefresh) autoCandidates.push(bestRefresh);
            }
          }
          if (!phase2Policy?.disableMuleRelocate) {
            const unit1808SpeedMul = m.unitSpeed['unit:1808'] ?? 1;
            let bestReloc: Extract<Phase2AutoActionCandidate, { kind: 'mule_relocate' }> | null = null;
            for (let zi = 0; zi < woodZones.length; zi++) {
              const z = woodZones[zi]!;
              if (z.buildingId !== 1808 || z.relocatingUntil !== null || z.extraWoodlineTiles <= 1e-9) continue;
              const evalRes = evaluateMuleRelocate({
                campId: z.campId,
                zoneIndex: z.zoneIndex,
                buildingId: z.buildingId,
                campTask: 'wood',
                campStatus: 'active',
                zoneWorkerCount: pool.countZoneWorkers(z.campId),
                grossWoodExtracted: z.grossWoodExtracted,
                extraWoodlineTiles: z.extraWoodlineTiles,
                alreadyRelocating: z.relocatingUntil !== null,
                workRate,
                carry,
                speed,
                depositBonusMul,
                mayanWoodMul,
                walkTiles: P.walkTiles,
                unit1808SpeedMul,
                ...(phase2Policy?.overrideMuleDowntimeSec !== undefined ? { overrideDowntimeSec: phase2Policy.overrideMuleDowntimeSec } : {}),
                remainingWindowSec,
              });
              if (evalRes.shouldRelocate && (!bestReloc || evalRes.expectedNetGain > bestReloc.expectedNetGain + 1e-9)) {
                bestReloc = {
                  kind: 'mule_relocate',
                  campId: z.campId,
                  zoneIndex: z.zoneIndex,
                  downtimeSec: evalRes.downtimeSec,
                  evaluation: evalRes,
                  expectedNetGain: evalRes.expectedNetGain,
                };
              }
            }
            if (bestReloc) autoCandidates.push(bestReloc);
          }
        }
      }
      const winner = autoCandidates.length > 0 ? selectBestPhase2AutoAction(stock, autoCandidates) : null;
      if (winner) {
        if (winner.kind === 'auto_camp') {
          const chosenCamp = winner.chosen;
          const autoSeq = pay(
            chosenCamp.campCost,
            'eco',
            cashflow
              ? {
                  stepIndex: null,
                  kind: 'auto_camp',
                  meta: {
                    entityKind: 'building',
                    entityId: chosenCamp.buildingId,
                    count: 1,
                    labelZh: `建筑 ${chosenCamp.buildingId}`,
                    campSource: 'auto_camp',
                    campTask: chosenCamp.task,
                  },
                }
              : undefined,
          );
          const isSecGold = chosenCamp.task === 'gold' && Boolean(harassmentRt?.isSecondaryGoldActive());
          const autoCampItem: Construction = {
            building: chosenCamp.buildingId,
            progress: 0,
            bt: buildingTime(chosenCamp.buildingId, eco.buildings[chosenCamp.buildingId]?.buildTime ?? 35),
            step: -1,
            auto: true,
            autoCampTask: chosenCamp.task,
            autoCampKind: 'auto_camp',
            autoCampIsSecondaryGold: isSecGold,
          };
          const borrowed = pool.borrow(chosenCamp.task, customRuntime?.releaseFarmPlot);
          if (borrowed) autoCampItem.borrowed = borrowed;
          constructions.push(autoCampItem);
          const seqs = autoSeq !== null ? [autoSeq] : [];
          const ent = campTracker.registerCampConstructionPhase2({
            constructionRef: autoCampItem,
            buildingId: chosenCamp.buildingId,
            source: 'auto_camp',
            explicitTask: chosenCamp.task,
            queuedAt: cashflowAtSec,
            paidAt: cashflowAtSec,
            stepIndex: null,
            cashflowSeqs: seqs,
            isSecondaryGold: isSecGold,
          });
          obsRecorder?.bindBuildingConstruction(autoCampItem, {
            buildingId: chosenCamp.buildingId,
            stepIndex: null,
            source: 'auto_camp',
            queuedAt: cashflowAtSec,
            paidAt: cashflowAtSec,
            builders: 1,
            campTask: chosenCamp.task,
            cashflowSeqs: seqs,
            campId: ent.campId,
          });
          didSimEvent = true;
        } else if (winner.kind === 'auto_wood_refresh') {
          const autoSeq = pay(
            winner.campCost,
            'eco',
            cashflow
              ? {
                  stepIndex: null,
                  kind: 'auto_wood_refresh',
                  meta: {
                    entityKind: 'building',
                    entityId: winner.buildingId,
                    count: 1,
                    labelZh: `建筑 ${winner.buildingId}`,
                    campSource: 'auto_wood_refresh',
                    campTask: 'wood',
                    campId: winner.campId,
                    zoneIndex: winner.zoneIndex,
                    ...(isSettlementBuilding(winner.buildingId) ? { retiresSettlement: true } : {}),
                  },
                }
              : undefined,
          );
          macroLedger?.noteWoodlineRefreshWoodSpent(winner.campCost.wood, winner.buildingId);
          const refreshItem: Construction = {
            building: winner.buildingId,
            progress: 0,
            bt: buildingTime(winner.buildingId, eco.buildings[winner.buildingId]?.buildTime ?? 35),
            step: -1,
            auto: true,
            autoCampTask: 'wood',
            autoCampKind: 'auto_wood_refresh',
            replacesCampId: winner.campId,
            preferCampId: winner.campId,
          };
          const borrowed = pool.borrow('wood', customRuntime?.releaseFarmPlot, winner.campId);
          if (borrowed) refreshItem.borrowed = borrowed;
          constructions.push(refreshItem);
          const seqs = autoSeq !== null ? [autoSeq] : [];
          const ent = campTracker.registerCampConstructionPhase2({
            constructionRef: refreshItem,
            buildingId: winner.buildingId,
            source: 'auto_wood_refresh',
            explicitTask: 'wood',
            queuedAt: cashflowAtSec,
            paidAt: cashflowAtSec,
            stepIndex: null,
            cashflowSeqs: seqs,
            replacesCampId: winner.campId,
          });
          obsRecorder?.bindBuildingConstruction(refreshItem, {
            buildingId: winner.buildingId,
            stepIndex: null,
            source: 'auto_wood_refresh',
            queuedAt: cashflowAtSec,
            paidAt: cashflowAtSec,
            builders: 1,
            campTask: 'wood',
            cashflowSeqs: seqs,
            campId: ent.campId,
            zoneIndex: winner.zoneIndex,
            replacesCampId: winner.campId,
          });
          didSimEvent = true;
        } else if (winner.kind === 'mule_relocate') {
          const markerSeq =
            cashflow?.recordMarker(cashflowAtSec, null, 'mule_relocate', stock, {
              entityKind: 'building',
              entityId: 1808,
              count: 1,
              labelZh: '伐木骡车贴林前移',
              campSource: 'mule_relocate',
              campTask: 'wood',
              campId: winner.campId,
              zoneIndex: winner.zoneIndex,
              relocateDowntimeSec: winner.downtimeSec,
            }) ?? 0;
          const resumeAtSec = r1(t + winner.downtimeSec);
          const obsHandle = obsRecorder?.startMuleRelocation({
            campId: winner.campId,
            zoneIndex: winner.zoneIndex,
            startedAt: cashflowAtSec,
            downtimeSec: winner.downtimeSec,
            cashflowSeq: markerSeq,
          });
          pool.pauseWoodZoneForMuleRelocate(winner.campId, resumeAtSec);
          activeMuleRelocations.push({
            campId: winner.campId,
            zoneIndex: winner.zoneIndex,
            startedAt: cashflowAtSec,
            resumeAtSec,
            downtimeSec: winner.downtimeSec,
            downtimeVilSec: 0,
            ...(obsHandle ? { obsHandle } : {}),
          });
          didSimEvent = true;
        } else if (winner.kind === 'auto_farm_anchor') {
          const autoSeq = pay(
            winner.anchorCost,
            'eco',
            cashflow
              ? {
                  stepIndex: null,
                  kind: 'auto_farm_anchor',
                  meta: {
                    entityKind: 'building',
                    entityId: winner.buildingId,
                    count: 1,
                    labelZh: `建筑 ${winner.buildingId}`,
                    campSource: 'auto_farm_anchor',
                    campTask: 'farm',
                  },
                }
              : undefined,
          );
          const anchorItem: Construction = {
            building: winner.buildingId,
            progress: 0,
            bt: buildingTime(winner.buildingId, eco.buildings[winner.buildingId]?.buildTime ?? 35),
            step: -1,
            auto: true,
            autoCampTask: 'farm',
            autoCampKind: 'auto_farm_anchor',
          };
          const borrowed = pool.borrow('farm', customRuntime?.releaseFarmPlot);
          if (borrowed) anchorItem.borrowed = borrowed;
          constructions.push(anchorItem);
          const seqs = autoSeq !== null ? [autoSeq] : [];
          const ent = campTracker.registerCampConstructionPhase2({
            constructionRef: anchorItem,
            buildingId: winner.buildingId,
            source: 'auto_farm_anchor',
            explicitTask: 'farm',
            queuedAt: cashflowAtSec,
            paidAt: cashflowAtSec,
            stepIndex: null,
            cashflowSeqs: seqs,
          });
          obsRecorder?.bindBuildingConstruction(anchorItem, {
            buildingId: winner.buildingId,
            stepIndex: null,
            source: 'auto_farm_anchor',
            queuedAt: cashflowAtSec,
            paidAt: cashflowAtSec,
            builders: 1,
            campTask: 'farm',
            cashflowSeqs: seqs,
            campId: ent.campId,
          });
          didSimEvent = true;
        }
      }
    }

    return didSimEvent;
  };
  const advanceConstructions = (): boolean => {
    let didSimEvent = false;
    if (constructions.length > 0) {
      const builders = alloc.build,
        firstBuild = findFirstManualBuild();
      for (let i = 0; i < constructions.length; i++) {
        const c = constructions[i]!;
        if (customRuntime?.isLockedConstruction(c)) customRuntime.progressLocked(c, TICK, builderMultiplier);
        else if (c.building > 0) {
          if (builders > 0 && !c.auto) {
            if (i !== firstBuild) continue;
            obsRecorder?.updateConstructionBuilders(c, builders);
            c.progress += c.bt > 0 ? (TICK * (builders + 2) * builderMultiplier) / (3 * c.bt) : 1;
          } else {
            if (!c.borrowed) {
              const stepGatherTask = (
                c.step >= 0 ? bo.steps[c.step]!.actions.find((x) => x.type === 'gather' && !x.from) : undefined
              ) as { task: Task } | undefined;
              const preferredTask: Task | undefined = c.auto
                ? ((c.autoCampTask ?? (c.building === 50 ? 'farm' : 'wood')) as Task)
                : ((c.campTask ?? stepGatherTask?.task) as Task | undefined);
              const borrowed = pool.borrow(preferredTask, customRuntime?.releaseFarmPlot, c.preferCampId);
              if (borrowed) c.borrowed = borrowed;
              else continue;
            }
            c.progress += c.bt > 0 ? (TICK * 3 * builderMultiplier) / (3 * c.bt) : 1;
          }
        } else c.progress += c.bt > 0 ? TICK / c.bt : 1;
      }
      for (let i = constructions.length - 1; i >= 0; i--) {
        const c = constructions[i]!;
        if (c.progress < 1 - 1e-9) continue;
        didSimEvent = true;
        constructions.splice(i, 1);
        if (c.borrowed) pool.releaseBorrowed(c.borrowed, t, villagerSpeed());
        if (c.building > 0) {
          obsRecorder?.completeBuildingConstruction(c, t);
          const returned = customRuntime?.completeConstruction(c, t, alloc);
          if (returned) pool.releaseLocked(c, returned, t, villagerSpeed());
          built.set(c.building, (built.get(c.building) ?? 0) + 1);
          if (allowedCampTasksForBuilding(c.building).length > 0 || c.autoCampKind === 'auto_farm_anchor') {
            const completedCamp = campTracker.completeCampConstructionPhase2(c, r1(t));
            if (completedCamp) obsRecorder?.updateBuildingCampZone(c, completedCamp.zoneIndex, completedCamp.task);
            if (c.replacesCampId !== undefined) {
              obsRecorder?.noteCampRetired(c.replacesCampId, t);
              macroLedger?.noteWoodlineRefreshCompleted(c.building);
            } else if (c.autoCampKind === 'auto_camp') {
              macroLedger?.noteAutoCampBuilt();
            } else if (c.autoCampKind === 'auto_farm_anchor') {
              macroLedger?.noteAutoFarmAnchorBuilt();
            }
            tryBindUnboundCamps();
            if (customRuntime) pool.markScheduleDirty();
          }
          if (ALL_DROP_OFF_BUILDING_IDS.has(c.building) || c.building === TC) pool.invalidateCache();
          if (c.building === 50 && customRuntime) pool.markScheduleDirty();
          if (!c.auto) buildingsDone.push({ building: c.building, at: r1(t) });
          if (c.building === TC) {
            const wasZeroTc = tcBuiltCount === 0;
            tcBuiltCount++;
            popCap = Math.min(200, popCap + tcPopulation);
            if (wasZeroTc && !deferredFirstTcApplied) applyDeferredFirstTc(t);
            const extraTcPop = customRuntime?.extraPopulation(c.building) ?? 0;
            if (extraTcPop) popCap = Math.min(200, popCap + extraTcPop);
          } else {
            const builtPop = resolveCivBuildingPop(eco, civ, c.building, scope, P.team) + (customRuntime?.extraPopulation(c.building) ?? 0);
            if (builtPop) popCap = Math.min(200, popCap + builtPop);
          }
          if (firstPopReadyAt === null && needOpeningPopReady && popCap >= openingPopReadyTarget) {
            firstPopReadyAt = r1(t);
          }
          if (c.p && !constructions.some((x) => x.p === c.p)) finish(c.p, t);
        } else if (c.p) {
          if (c.building > -100000 && c.p.a.type === 'research') completeResearch(c.p, t);
          else if (c.building <= -100000 && c.p.a.type === 'upgrade') combatUnitUpgrades.push({ toUnitId: c.p.a.unit, doneAt: r1(t) });
          recordSpanishTechGold(c.p.step);
          finish(c.p, t);
        }
      }
    }

    return didSimEvent;
  };
  let didSteadyStart = false;
  let phase2WoodCheckedClean = false;
  const advanceQueuesAndTc = (multiTcOrdered: boolean, horizonActive: boolean): boolean => {
    let didSimEvent = false;
    const passQueues = multiTcOrdered ? 1 : 0;
    for (let pass = 0; pass < 2; pass++) {
      if (pass === passQueues) {
        if (unitQueues.size > 0) {
          trainingBuildings.clear();
          for (const b of unitQueues.keys()) trainingBuildings.add(b);
          for (const key of unitBusy.keys()) trainingBuildings.add(Math.floor(key / 1024));
          for (const b of trainingBuildings) {
            const q = unitQueues.get(b),
              count = built.get(b) ?? 0,
              baseKey = b * 1024;
            for (let slot = 0; slot < count; slot++) {
              const key = baseKey + slot;
              let active = unitBusy.get(key);
              if (!active) {
                const job = q?.length ? q.shift() : undefined;
                if (!job) continue;
                if (q && q.length === 0) unitQueues.delete(b);
                const startedAt = r1(t);
                let combatBatch: (typeof combatArmyBatches)[number] | undefined;
                if (job.unit !== VILLAGER_UNIT_ID) {
                  combatArmyBatches.push(
                    (combatBatch = { unitId: job.unit, buildingId: b, startedAt, doneAt: null, source: job.transitionIndex !== undefined ? 'transition' : 'order_step' }),
                  );
                }
                obsRecorder?.noteUnitStarted(job.obsUnit, t);
                obsRecorder?.noteActionStarted(job.p.obsAction, t);
                active = { job: { ...job, startedAt, ...(combatBatch ? { combatBatch } : {}) }, left: unitTrainCycle(job.unit, b, false) };
                unitBusy.set(key, active);
                if (job.transitionIndex !== undefined) customRuntime?.noteTransitionStarted(job.transitionIndex, t);
                else customRuntime?.slotStarted(b, slot, job.unit, t, 'explicit');
              }
              active.left -= TICK;
              if (active.left <= 1e-9) {
                didSimEvent = true;
                completeUnitSlot(key, b, slot, active, t, horizonActive);
              }
            }
          }
        } else if (unitBusy.size > 0) {
          for (const [key, active] of unitBusy) {
            active.left -= TICK;
            if (active.left <= 1e-9) {
              didSimEvent = true;
              const b = Math.floor(key / 1024);
              completeUnitSlot(key, b, key - b * 1024, active, t, horizonActive);
            }
          }
        }
        if (!multiTcOrdered && customRuntime && steadySlotDriver && customRuntime.isSteadyObserving()) {
          steadySlotDriver.at = t;
          steadySlotDriver.horizonActive = horizonActive;
          steadySlotDriver.tcVilBusy = tcState?.kind === 'vil' ? 1 : 0;
          if (customRuntime.fillSteadySlots(steadySlotDriver, 'all')) didSteadyStart = true;
        }
      } else if (tcState) {
        tcState.left -= TICK * cachedTcRate;
        if (tcState.left <= 1e-9) {
          didSimEvent = true;
          if (tcState.kind === 'vil') {
            obsRecorder?.noteUnitDone(tcState.obsUnit, t);
            customRuntime?.slotFinished(109, 0, VILLAGER_UNIT_ID, t);
            spawnPaidVillager(villagerStartedAt, tcBuiltCount >= 2 || horizonLimit !== undefined ? 0 : undefined, t, horizonActive);
          } else if (tcState.p) {
            const a = tcState.p.a;
            if (a.type === 'ageUp') {
              age = a.age;
              researching = false;
              ageUps.find((x) => x.age === a.age)!.reachAt = r1(t);
              applyAge();
              if (cashflow && (Math.abs(m.techReward) > 1e-9 || m.grant.food !== 0 || m.grant.wood !== 0 || m.grant.gold !== 0 || m.grant.stone !== 0)) {
                const ageBefore = { ...stock };
                const netGrant: Stock = { food: m.grant.food, wood: m.grant.wood, gold: m.grant.gold + m.techReward, stone: m.grant.stone };
                cashflow.recordSignedDelta(cashflowAtSec, tcState.p.step, 'age_up_grant', ageBefore, netGrant, { entityKind: 'resource', labelZh: '升代赠资' });
              }
              stock.gold += m.techReward;
              ledger?.onTechReward(m.techReward);
              for (const r of RES_LIST) stock[r] += m.grant[r];
              ledger?.onGrant(m.grant);
              if (mineTracker && m.techReward + m.grant.gold > 0) mineTracker.addAgeUpGold(m.techReward + m.grant.gold);
              m.grant = zeroStock();
              for (const id of freeIds) if (((eco.ecoTechs[id] as { age?: number } | undefined)?.age ?? 1) <= age) applyEcoTech(id, true, t);
              if (age >= 4) {
                if (freeChemistry && !doneTechs.has(47)) {
                  doneTechs.add(47);
                  recordCombatTechDone(47, t);
                  customRuntime?.onResearchComplete(47, t);
                }
                if (!doneTechs.has(15) && (MARKET_DATA.guilds.civs as readonly string[]).includes(civ) && m.techTime[15]?.set === 0) {
                  const gc = costOf('tech', 15);
                  if (gc.food === 0 && gc.wood === 0 && gc.gold === 0 && gc.stone === 0) {
                    applyEcoTech(15, true, t);
                    doneTechs.add(15);
                    recordCombatTechDone(15, t);
                    customRuntime?.onResearchComplete(15, t);
                  }
                }
              }
              if (bengaliFamily) completeBengaliAge(tcState.p, t);
              customRuntime?.noteAgeReached(a.age, t);
            } else if (a.type === 'research') {
              if (tcState.p.startedAt !== undefined) customRuntime?.noteTcResearchInterval(tcState.p.startedAt, r1(t));
              completeResearch(tcState.p, t);
              recordSpanishTechGold(tcState.p.step);
            }
            finish(tcState.p, t);
          }
          tcState = null;
        }
      }
    }
    return didSimEvent;
  };
  const tryIdleJump = (tick: number, tcWaitingFood: boolean, horizonActive: boolean): number => {
    let jump = pool.nextEventDelta() - 1;
    if (jump < 1) return 0;
    let usedNewRelaxation = Boolean(macroLedger || horizonActive || tcWaitingFood);
    if (macroLedger || horizonActive) {
      const toNextSec = 9 - (tick % 10);
      if (toNextSec < jump) jump = toNextSec;
      if (jump < 1) return 0;
      if (horizonLimit !== undefined) {
        const toHorizon = Math.floor((horizonLimit - t) / TICK) - 1;
        if (toHorizon < jump) jump = toHorizon;
        if (jump < 1) return 0;
      }
    }
    if (tcWaitingFood) {
      const vc = cachedVilCost ?? (cachedVilCost = costOf('unit', VILLAGER_UNIT_ID));
      const needFood = vc.food - stock.food;
      if (needFood > 1e-9 && stock.wood + 1e-9 >= vc.wood && stock.gold + 1e-9 >= vc.gold && stock.stone + 1e-9 >= vc.stone) {
        const fdCap = pool.estimateForceDropJumpCap(needFood, m.depositBonus.food ?? 0);
        if (fdCap < jump) jump = fdCap;
        if (jump < 1) return 0;
      }
    }
    const relaxNoSeries = !seriesRecorder;
    const canAffordFarmWood = customRuntime === undefined ? true : stock.wood + 1e-9 >= (cachedFarmWood < 0 ? (cachedFarmWood = costOf('building', 50).wood) : cachedFarmWood);
    if (customRuntime !== undefined) {
      if (relaxNoSeries && !canAffordFarmWood) {
        const origSec = customRuntime.maxIdleSkipSec(alloc.farm, t, built, true);
        if (origSec === 0) usedNewRelaxation = true;
      }
      const customSec = customRuntime.maxIdleSkipSec(alloc.farm, t, built, relaxNoSeries ? canAffordFarmWood : true);
      const customTicks = customSec >= 1e8 ? jump : Math.floor(customSec / TICK) - 1;
      if (customTicks < jump) jump = customTicks;
    }
    if (jump < 1) return 0;
    if (tcState !== null) jump = Math.min(jump, Math.ceil((tcState.left - 1e-9) / (TICK * cachedTcRate)) - 1);
    if (jump >= 1 && payQ.length > 0) {
      const a0 = payQ[0]!.a;
      if (a0.type !== 'marketTrade' && !(a0.type === 'research' && (a0.tech === 47 || a0.tech === 15) && doneTechs.has(a0.tech))) {
        const c0 = payQHeadActionCost(payQ[0]!);
        if (c0.food > 0 && stock.food + 1e-9 < c0.food && stock.wood + 1e-9 >= c0.wood && stock.gold + 1e-9 >= c0.gold && stock.stone + 1e-9 >= c0.stone) {
          if (!relaxNoSeries) {
            jump = 0;
          } else {
            usedNewRelaxation = true;
            if (a0.type === 'ageUp') {
              const fdCap = pool.estimateForceDropJumpCap(c0.food - stock.food, m.depositBonus.food ?? 0);
              if (fdCap < jump) jump = fdCap;
            }
          }
        }
      }
    }
    if (jump < 1) return 0;
    if (unitBusy.size > 0) {
      for (const active of unitBusy.values()) {
        jump = Math.min(jump, Math.ceil((active.left - 1e-9) / TICK) - 1);
        if (jump < 1) break;
      }
    }
    if (jump >= 1 && constructions.length > 0) {
      const builders = alloc.build,
        firstBuild = findFirstManualBuild();
      for (let i = 0; i < constructions.length; i++) {
        const c = constructions[i]!;
        if (customRuntime?.isLockedConstruction(c)) {
          if (!relaxNoSeries) {
            jump = 0;
            break;
          }
          usedNewRelaxation = true;
          const lRate = customRuntime.lockedProgressPerTick(c, TICK, builderMultiplier);
          jump = Math.min(jump, lRate > 0 ? Math.ceil((1 - 1e-9 - c.progress) / lRate) - 1 : 0);
          if (jump < 1) break;
          continue;
        }
        let rate: number;
        if (c.building > 0) {
          if (builders > 0 && !c.auto) {
            if (i !== firstBuild) continue;
            rate = c.bt > 0 ? (TICK * (builders + 2) * builderMultiplier) / (3 * c.bt) : 1;
          } else {
            if (!c.borrowed) {
              jump = 0;
              break;
            }
            rate = c.bt > 0 ? (TICK * builderMultiplier) / c.bt : 1;
          }
        } else rate = c.bt > 0 ? TICK / c.bt : 1;
        jump = Math.min(jump, Math.ceil((1 - 1e-9 - c.progress) / rate) - 1);
        if (jump < 1) break;
      }
    }
    if (jump < 1) return 0;
    if (didSteadyStart && usedNewRelaxation) return 0;
    // P1-1 guard: on newly-relaxed jumps only, never cross the first unchecked whole-second Phase 2 woodline/mule decision!
    if (usedNewRelaxation && !phase2WoodCheckedClean && !macroLedger && !horizonActive && payQ.length === 0 && tcBuiltCount > 0 && !phase2Policy?.disableWoodlineDegradation && alloc.wood > 0) {
      const toNextSec = 9 - (tick % 10);
      if (toNextSec < jump) jump = toNextSec;
      if (jump < 1) return 0;
    }
    jump = Math.min(jump, Math.floor(((fullCustom?.maxTimeSec ?? MAX_T) - t) / TICK) - 1);
    if (jump < 1) return 0;
    pool.advanceClock(jump);
    customRuntime?.advanceReseedingFarms(jump * TICK, alloc.farm, relaxNoSeries ? canAffordFarmWood : true);
    if (tcState !== null) tcState.left -= jump * TICK * cachedTcRate;
    const dt = jump * TICK;
    for (const active of unitBusy.values()) active.left -= dt;
    if (constructions.length > 0) {
      const builders = alloc.build,
        firstBuild = findFirstManualBuild();
      for (let i = 0; i < constructions.length; i++) {
        const c = constructions[i]!;
        if (customRuntime?.isLockedConstruction(c)) {
          customRuntime.progressLocked(c, dt, builderMultiplier);
          continue;
        }
        if (c.building > 0) {
          if (builders > 0 && !c.auto) {
            if (i !== firstBuild) continue;
            c.progress += c.bt > 0 ? (dt * (builders + 2) * builderMultiplier) / (3 * c.bt) : jump;
          } else c.progress += c.bt > 0 ? (dt * builderMultiplier) / c.bt : jump;
        } else c.progress += c.bt > 0 ? dt / c.bt : jump;
      }
    }
    if (seriesRecorder && !macroLedger && !horizonActive) {
      const jumpAt = r1((tick + jump) * TICK);
      if (jumpAt - seriesRecorder.lastAtSec() >= 1.0 - 1e-9) seriesRecorder.recordJumpAnchor(jumpAt);
    }
    return jump;
  };

  const maxBornForAgeCheck = [0, 0, -1, -1, -1];
  let checkedNoNextClick = false;
  const prefixCache = stage1Shared?.disablePrefixBuckets ? undefined : stage1Shared?.buckets;
  const canUsePrefixCache = Boolean(
    prefixCache &&
      stage1Hint &&
      fullCustom?.skipErrorBand &&
      !recordTimelineSeries &&
      !cashflow &&
      !obsRecorder &&
      !macroLedger &&
      !ledger &&
      !mineTracker &&
      !harassmentRt &&
      customRuntime,
  );
  const runMaxTimeSec = fullCustom?.maxTimeSec ?? MAX_T;
  let prefixBaseKey = '';
  let stepKeyList: readonly string[] = [];
  let startTick = 0;
  let resumedAtStep = 0;
  let resumedMidTick = false;

  const captureStage1Snapshot = (curTick: number, stepCount: number, isTerminalTimeout = false) => {
    const allPendings: Pending[] = [];
    const pIdxMap = new Map<Pending, number>();
    const regP = (p: Pending | undefined): number => {
      if (!p) return -1;
      let idx = pIdxMap.get(p);
      if (idx === undefined) {
        idx = allPendings.length;
        pIdxMap.set(p, idx);
        allPendings.push(p);
      }
      return idx;
    };
    const spIdx = stepPending.slice(0, stepCount).map((arr) => arr.map((p) => regP(p)));
    const payQIdx = payQ.map((p) => regP(p));
    const tcResIdx = tcResearch.map((p) => regP(p));
    const tcStateSnap = tcState ? { kind: tcState.kind, left: tcState.left, pIdx: regP(tcState.p), age: tcState.age, tech: tcState.tech } : null;
    const uqSnap = [...unitQueues.entries()].map(([b, q]) => [b, q.map((item) => ({ pIdx: regP(item.p), left: item.left, unit: item.unit, transitionIndex: item.transitionIndex }))] as const);
    const ubSnap = [...unitBusy.entries()].map(([k, v]) => [k, { left: v.left, job: { pIdx: regP(v.job.p), left: v.job.left, unit: v.job.unit, transitionIndex: v.job.transitionIndex, startedAt: v.job.startedAt, batchIdx: v.job.combatBatch ? combatArmyBatches.indexOf(v.job.combatBatch) : -1 } }] as const);
    const constrSnap = constructions.map((c) => ({
      building: c.building, progress: c.progress, bt: c.bt, step: c.step, pIdx: regP(c.p),
      auto: c.auto, campTask: c.campTask, autoCampTask: c.autoCampTask, autoCampKind: c.autoCampKind,
      autoCampIsSecondaryGold: c.autoCampIsSecondaryGold, replacesCampId: c.replacesCampId, preferCampId: c.preferCampId,
    }));
    const pendingsSnap = allPendings.map((p) => ({
      step: p.step, a: p.a, paid: p.paid, done: p.done, blockedSince: p.blockedSince,
      short: p.short ? p.short.map((x) => ({ ...x })) : undefined,
      prereq: p.prereq, missing: p.missing ? [...p.missing] : undefined,
      siteBlockedSince: p.siteBlockedSince, siteIds: p.siteIds ? [...p.siteIds] : undefined,
      startedAt: p.startedAt, queuedAt: p.queuedAt, queuedBusy: p.queuedBusy,
    }));
    return {
      isTerminalTimeout,
      nextStepTrigger: stepCount < nSteps ? JSON.stringify([bo.steps[stepCount]!.vils, bo.steps[stepCount]!.phase, bo.steps[stepCount]!.waitForBuilt]) : null,
      stepKeys: stepKeyList.slice(0, stepCount),
      queuePrefix: fullQueue.slice(0, queueCursor),
      queueCursor,
      queueExhausted,
      clickVilsByAge: { ...clickVilsByAge },
      maxBornForAgeCheck: [...maxBornForAgeCheck],
      checkedNoNextClick,
      finalVils,
      maxTimeSec: runMaxTimeSec,
      tick: curTick,
      t,
      nextStep: stepCount,
      completedStepsCount,
      landingCapturedAt,
      landingEffectiveCampsSnapshot: landingEffectiveCampsSnapshot ? { ...landingEffectiveCampsSnapshot } : undefined,
      landingFarmAnchorsSnapshot,
      age,
      ageUpClickedMask,
      researching,
      deferredFirstTcApplied,
      firstPopReadyAt,
      idleVils,
      born,
      paidVils,
      bonusVils,
      steadyObserverVils,
      popCap,
      fishingShips,
      military,
      tcBuiltCount,
      drainPaidBirth,
      villagerStartedAt,
      tcIdleFrom,
      tcIdleCause,
      tcIdleTotal,
      completedCombatArmy,
      m: cloneModsObj(m),
      stock: { ...stock },
      alloc: { ...alloc },
      built: [...built.entries()],
      doneTechs: [...doneTechs],
      freeApplied: [...freeApplied],
      completedResearch: [...completedResearch],
      rewardedWei: [...rewardedWei],
      rewardedBengalis: [...rewardedBengalis],
      appliedArmenianResearch: [...appliedArmenianResearch],
      buildingsDone: buildingsDone.map((x) => ({ ...x })),
      housePaidAt: [...housePaidAt],
      villagerEvents: villagerEvents.map((x) => ({ ...x })),
      bonusVillagerEvents: bonusVillagerEvents.map((x) => ({ ...x, pop: { ...x.pop } })),
      idleList: idleList.map((x) => ({ ...x })),
      ageUps: ageUps.map((x) => ({ ...x })),
      combatArmyBatches: combatArmyBatches.map((x) => ({ ...x })),
      combatUnitUpgrades: combatUnitUpgrades.map((x) => ({ ...x })),
      combatTechDoneAt: { ...combatTechDoneAt },
      startAt: startAt.slice(0, stepCount),
      doneAt: doneAt.slice(0, stepCount),
      snap: snap.slice(0, stepCount).map((x) => (x ? { stock: { ...x.stock }, pop: { ...x.pop }, villagers: { ...x.villagers } } : null)),
      stepAnoms: stepAnoms.slice(0, stepCount).map((arr) => arr.map((a) => ({ ...a }))),
      stepCost: stepCost.slice(0, stepCount).map((c) => (c ? { ...c } : undefined)),
      pendingsSnap,
      spIdx,
      payQIdx,
      tcResIdx,
      tcStateSnap,
      uqSnap,
      ubSnap,
      constrSnap,
      activeMuleRelocations: activeMuleRelocations.map((x) => ({ ...x })),
      market: marketState.snapshot(),
      camp: campTracker.snapshot(constructions),
      pool: pool.snapshot(constructions),
      customRt: customRuntime!.snapshot(constructions, allPendings),
    };
  };

  const restoreStage1Snapshot = (s: ReturnType<typeof captureStage1Snapshot>) => {
    queueCursor = s.queueCursor;
    queueExhausted = s.queueExhausted;
    checkedNoNextClick = s.checkedNoNextClick;
    for (let i = 0; i < 5; i++) maxBornForAgeCheck[i] = s.maxBornForAgeCheck[i]!;
    t = s.t;
    nextStep = s.nextStep;
    completedStepsCount = s.completedStepsCount;
    landingCapturedAt = s.landingCapturedAt;
    landingEffectiveCampsSnapshot = s.landingEffectiveCampsSnapshot ? { ...s.landingEffectiveCampsSnapshot } : undefined;
    landingFarmAnchorsSnapshot = s.landingFarmAnchorsSnapshot;
    age = s.age;
    ageUpClickedMask = s.ageUpClickedMask;
    researching = s.researching;
    deferredFirstTcApplied = s.deferredFirstTcApplied;
    firstPopReadyAt = s.firstPopReadyAt;
    idleVils = s.idleVils;
    born = s.born;
    paidVils = s.paidVils;
    bonusVils = s.bonusVils;
    steadyObserverVils = s.steadyObserverVils;
    popCap = s.popCap;
    fishingShips = s.fishingShips;
    military = s.military;
    tcBuiltCount = s.tcBuiltCount;
    drainPaidBirth = s.drainPaidBirth;
    villagerStartedAt = s.villagerStartedAt;
    tcIdleFrom = s.tcIdleFrom;
    tcIdleCause = s.tcIdleCause;
    tcIdleTotal = s.tcIdleTotal;
    completedCombatArmy = s.completedCombatArmy;
    Object.assign(m, cloneModsObj(s.m));
    resetRateCache();
    Object.assign(stock, s.stock);
    Object.assign(alloc, s.alloc);
    built.clear();
    for (const [k, v] of s.built) built.set(k, v);
    doneTechs.clear(); for (const x of s.doneTechs) doneTechs.add(x);
    freeApplied.clear(); for (const x of s.freeApplied) freeApplied.add(x);
    completedResearch.clear(); for (const x of s.completedResearch) completedResearch.add(x);
    rewardedWei.clear(); for (const x of s.rewardedWei) rewardedWei.add(x);
    rewardedBengalis.clear(); for (const x of s.rewardedBengalis) rewardedBengalis.add(x);
    appliedArmenianResearch.clear(); for (const x of s.appliedArmenianResearch) appliedArmenianResearch.add(x);
    buildingsDone.length = 0; for (const x of s.buildingsDone) buildingsDone.push({ ...x });
    housePaidAt.length = 0; for (const x of s.housePaidAt) housePaidAt.push(x);
    villagerEvents.length = 0; for (const x of s.villagerEvents) villagerEvents.push({ ...x });
    bonusVillagerEvents.length = 0; for (const x of s.bonusVillagerEvents) bonusVillagerEvents.push({ ...x, pop: { ...x.pop } });
    idleList.length = 0; for (const x of s.idleList) idleList.push({ ...x });
    ageUps.length = 0; for (const x of s.ageUps) ageUps.push({ ...x });
    combatArmyBatches.length = 0; for (const x of s.combatArmyBatches) combatArmyBatches.push({ ...x });
    combatUnitUpgrades.length = 0; for (const x of s.combatUnitUpgrades) combatUnitUpgrades.push({ ...x });
    for (const k of Object.keys(combatTechDoneAt)) delete combatTechDoneAt[Number(k)];
    Object.assign(combatTechDoneAt, s.combatTechDoneAt);
    for (let i = 0; i < s.nextStep; i++) {
      startAt[i] = s.startAt[i]!;
      doneAt[i] = s.doneAt[i]!;
      const sn = s.snap[i];
      snap[i] = sn ? { stock: { ...sn.stock }, pop: { ...sn.pop }, villagers: { ...sn.villagers } } : null;
      stepAnoms[i] = s.stepAnoms[i]!.map((a) => ({ ...a }));
      stepCost[i] = s.stepCost[i] ? { ...s.stepCost[i]! } : undefined;
    }
    const restoredPendings: Pending[] = s.pendingsSnap.map((p) => ({
      step: p.step, a: p.a, paid: p.paid, done: p.done, blockedSince: p.blockedSince,
      short: p.short ? p.short.map((x) => ({ ...x })) : undefined,
      prereq: p.prereq, missing: p.missing ? [...p.missing] : undefined,
      siteBlockedSince: p.siteBlockedSince, siteIds: p.siteIds ? [...p.siteIds] : undefined,
      startedAt: p.startedAt, queuedAt: p.queuedAt, queuedBusy: p.queuedBusy,
    }));
    for (let i = 0; i < s.nextStep; i++) stepPending[i] = s.spIdx[i]!.map((idx) => restoredPendings[idx]!);
    payQ.length = 0; for (const idx of s.payQIdx) payQ.push(restoredPendings[idx]!);
    tcResearch.length = 0; for (const idx of s.tcResIdx) tcResearch.push(restoredPendings[idx]!);
    tcState = s.tcStateSnap ? { kind: s.tcStateSnap.kind, left: s.tcStateSnap.left, p: s.tcStateSnap.pIdx >= 0 ? restoredPendings[s.tcStateSnap.pIdx] : undefined, age: s.tcStateSnap.age, tech: s.tcStateSnap.tech } : null;
    unitQueues.clear();
    for (const [b, q] of s.uqSnap) unitQueues.set(b, q.map((item) => ({ p: restoredPendings[item.pIdx]!, left: item.left, unit: item.unit, ...(item.transitionIndex !== undefined ? { transitionIndex: item.transitionIndex } : {}) })));
    unitBusy.clear();
    for (const [k, v] of s.ubSnap) {
      unitBusy.set(k, {
        left: v.left,
        job: {
          ...(v.job.pIdx >= 0 ? { p: restoredPendings[v.job.pIdx]! } : {}),
          left: v.job.left,
          unit: v.job.unit,
          ...(v.job.transitionIndex !== undefined ? { transitionIndex: v.job.transitionIndex } : {}),
          ...(v.job.startedAt !== undefined ? { startedAt: v.job.startedAt } : {}),
          ...(v.job.batchIdx >= 0 ? { combatBatch: combatArmyBatches[v.job.batchIdx]! } : {}),
        },
      });
    }
    constructions.length = 0;
    for (const c of s.constrSnap) {
      constructions.push({
        building: c.building, progress: c.progress, bt: c.bt, step: c.step,
        ...(c.pIdx >= 0 ? { p: restoredPendings[c.pIdx]! } : {}),
        ...(c.auto !== undefined ? { auto: c.auto } : {}),
        ...(c.campTask !== undefined ? { campTask: c.campTask } : {}),
        ...(c.autoCampTask !== undefined ? { autoCampTask: c.autoCampTask } : {}),
        ...(c.autoCampKind !== undefined ? { autoCampKind: c.autoCampKind } : {}),
        ...(c.autoCampIsSecondaryGold !== undefined ? { autoCampIsSecondaryGold: c.autoCampIsSecondaryGold } : {}),
        ...(c.replacesCampId !== undefined ? { replacesCampId: c.replacesCampId } : {}),
        ...(c.preferCampId !== undefined ? { preferCampId: c.preferCampId } : {}),
      });
    }
    activeMuleRelocations.length = 0;
    for (const r of s.activeMuleRelocations) activeMuleRelocations.push({ ...r });
    marketState.restore(s.market);
    campTracker.restore(s.camp, constructions);
    pool.restore(s.pool, constructions, workerFoodDraw);
    customRuntime!.restore(s.customRt, constructions, restoredPendings);
  };

  let terminalRestored = false;
  if (stage1Shared) stage1Shared.lastHitKind = 'miss';
  if (canUsePrefixCache) {
    prefixBaseKey = `${civ}|${preparedScopeKey}|${stage1Hint!.bpKey}`;
    stepKeyList = !preparedChanged && stage1Hint!.stepKeys
      ? stage1Hint!.stepKeys
      : bo.steps.map((s) => JSON.stringify([s.vils, s.phase, s.waitForBuilt, s.actions]));
    const bucket = prefixCache!.get(prefixBaseKey) as ReturnType<typeof captureStage1Snapshot>[] | undefined;
    if (bucket) {
      const bestCp = findBestStage1Checkpoint(bucket, { bo, stepKeyList, fullQueue, finalVils, maxTimeSec: runMaxTimeSec, clickVilsByAge });
      if (bestCp) {
        restoreStage1Snapshot(bestCp);
        if (bestCp.isTerminalTimeout) {
          timedOut = true;
          terminalRestored = true;
          stage1Shared!.lastHitKind = 'terminal';
        } else {
          startTick = bestCp.tick;
          resumedAtStep = bestCp.nextStep;
          resumedMidTick = true;
          stage1Shared!.lastHitKind = 'mid';
        }
      }
    }
  }

  const runTickLoop = () => {
    if (terminalRestored) return;
    let cpBucket = canUsePrefixCache ? prefixCache!.get(prefixBaseKey) : undefined;
    if (canUsePrefixCache && !cpBucket) {
      cpBucket = [];
      prefixCache!.set(prefixBaseKey, cpBucket);
    }
    let lastCapturedTick = startTick;
    let capturedThisRun = 0;
    phase2WoodCheckedClean = false;
    for (let tick = startTick; ; tick++) {
      t = tick * TICK;
      tickNow = t;
      cashflowAtSec = r1(t);
      let didSimEvent = resumedMidTick;
      didSteadyStart = false;
      resumedMidTick = false;
      const horizonActive = useDynamicPool && customRuntime!.isSteadyObserving() && (horizonLimit === undefined || t <= horizonLimit + 1e-9);
      const multiTcOrdered = horizonActive || tcBuiltCount >= 2;
      while (nextStep < nSteps) {
        const st = bo.steps[nextStep]!;
        if (born < st.vils) break;
        if (st.phase && !st.phase.endsWith('-click') && age < PHASE_AGE[st.phase as 'feudal' | 'castle' | 'imperial']) break;
        if (st.waitForBuilt?.some((bid) => (built.get(bid) ?? 0) <= 0)) break;
        if (nextStep > 0 && stepPending[nextStep - 1]!.some((x) => !x.paid)) break;
        startStep(nextStep, t);
        nextStep++;
        didSimEvent = true;
        if (
          canUsePrefixCache &&
          stage1Hint!.captureAllowed &&
          cpBucket &&
          stage1Shared!.totalSnapshots < stage1Shared!.maxTotalSnapshots &&
          nextStep > resumedAtStep &&
          tick - lastCapturedTick >= 60 &&
          nextStep < nSteps &&
          capturedThisRun < 16
        ) {
          let dup = false;
          for (let ci = cpBucket.length - 1; ci >= 0; ci--) {
            const ex = cpBucket[ci]!;
            if (!ex.isTerminalTimeout && ex.nextStep === nextStep && ex.tick === tick && ex.clickVilsByAge[2] === clickVilsByAge[2]) {
              dup = true;
              break;
            }
          }
          if (!dup) {
            cpBucket.push(captureStage1Snapshot(tick, nextStep, false));
            stage1Shared!.totalSnapshots++;
            lastCapturedTick = tick;
            capturedThisRun++;
          }
        }
      }
      harassmentRt?.tickBeforeActions(t);
      if (customRuntime) {
        if (cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
        const woodBefore = stock.wood;
        if (customRuntime.tickFarms(alloc.farm, cachedFarmWood, stock, TICK, onReseedWood)) pool.markScheduleDirty();
        const reseedWood = woodBefore - stock.wood;
        if (reseedWood > 1e-9) {
          phase2WoodCheckedClean = false;
          ledger?.onSpend({ food: 0, wood: reseedWood, gold: 0, stone: 0 });
        }
      }
      if (payQ.length > 0 && processPayQ(horizonActive)) didSimEvent = true;
      if ((horizonActive || (tcBuiltCount > 0 && P.autoHouses && popCap < 200)) && processAutoHousesAndFarms(horizonActive)) didSimEvent = true;
      if (tick % 10 === 0 && payQ.length === 0 && tcBuiltCount > 0) {
        if (evaluatePhase2Auto(horizonActive)) {
          didSimEvent = true;
          phase2WoodCheckedClean = false;
        } else if (!horizonActive) {
          phase2WoodCheckedClean = true;
        }
      }
      if (constructions.length > 0 && advanceConstructions()) didSimEvent = true;
      if ((unitQueues.size > 0 || unitBusy.size > 0 || tcState !== null || (!multiTcOrdered && customRuntime !== undefined && steadySlotDriver !== null && customRuntime.isSteadyObserving())) && advanceQueuesAndTc(multiTcOrdered, horizonActive)) didSimEvent = true;
    let tcWaitingFood = false;
    if (tcBuiltCount > 0 && !tcState) {
      let cause: 'pop' | 'food' | 'other' | null = null;
      if (tcResearch.length) {
        const p = tcResearch.shift()!,
          a = p.a;
        let time = 0;
        if (a.type === 'ageUp') {
          time = techTimeOf(100 + a.age - 1);
          researching = true;
          ageUpClickedMask |= 1 << a.age;
          ageUps.push({ age: a.age, clickAt: r1(t), reachAt: 0, ...(includeAgeClickPop ? { clickVils: born, clickPop: popUsed() } : {}) });
        } else if (a.type === 'research') time = techTimeOf(a.tech);
        p.startedAt = r1(t);
        obsRecorder?.noteActionStarted(p.obsAction, t);
        if (p.queuedAt !== undefined && t - p.queuedAt > 1e-9) {
          const wait = r1(t - p.queuedAt),
            busy = p.queuedBusy ?? 'vil';
          stepAnoms[p.step]!.push({ type: 'tc_busy', busy, waitSec: wait, from: r1(p.queuedAt), to: r1(t), reasonZh: `${TC_BUSY_ZH[busy]} 约 ${wait} 秒` });
        }
        tcState = { kind: 'research', left: time, p };
        didSimEvent = true;
      } else if (!researching) {
        let nextClick: number | undefined;
        let nextClickAge = 0;
        for (let a = age + 1; a <= 4; a++) {
          const cv = clickVilsByAge[a];
          if (cv !== undefined && (ageUpClickedMask & (1 << a)) === 0) {
            nextClick = cv;
            nextClickAge = a;
            break;
          }
        }
        if (nextClick !== undefined) {
          if (born > maxBornForAgeCheck[nextClickAge]!) maxBornForAgeCheck[nextClickAge] = born;
        } else {
          checkedNoNextClick = true;
        }
        const limit = customRuntime?.shouldKeepTcVillagers() ? Number.POSITIVE_INFINITY : Math.min(finalVils, nextClick ?? finalVils);
        if (born < limit) {
          const c = cachedVilCost ?? (cachedVilCost = costOf('unit', VILLAGER_UNIT_ID));
          const pendingVils = multiTcOrdered ? extraPendingVillagers() : 0;
          if (popUsed() + pendingVils + 1 > popCap) cause = 'pop';
          else if (!canPayWithForceDrop(c, true)) cause = 'food';
          else {
            pay(c, 'eco', cashflow ? { stepIndex: null, kind: 'train_start', meta: { entityKind: 'unit', entityId: VILLAGER_UNIT_ID, count: 1, labelZh: '村民 ×1' } } : undefined);
            cashflow?.noteFirstPaidVillagerQueued(t);
            const tcVilObs = obsRecorder?.addUnitQueued({ unitId: VILLAGER_UNIT_ID, buildingId: TC, stepIndex: null, source: 'tc_vil', queuedAt: cashflowAtSec, startedAt: r1(t) });
            tcState = { kind: 'vil', left: trainingCycle(eco.villager.trainTime, [{ kind: 'train', op: 'mul', v: m.timeMul[`unit:${VILLAGER_UNIT_ID}`] ?? 1 }]).cycle, ...(tcVilObs ? { obsUnit: tcVilObs } : {}) };
            villagerStartedAt = r1(t);
            didSimEvent = true;
            customRuntime?.slotStarted(109, 0, VILLAGER_UNIT_ID, t, 'steady');
          }
        } else if ((nextStep < nSteps && born < finalVils) || (customRuntime && (nextClick !== undefined || payQ.some((q) => q.a.type === 'ageUp' || q.a.type === 'research')))) {
          cause = 'other';
        }
      }
      if (cause === 'food') tcWaitingFood = true;
      if (cause) {
        if (tcIdleFrom === null) {
          tcIdleFrom = t;
          tcIdleCause = cause;
        } else if (cause === 'pop') tcIdleCause = 'pop';
      }
    }
    if (tcState && tcIdleFrom !== null) {
      idleList.push({ from: tcIdleFrom, to: t, cause: tcIdleCause, step: activeStep() });
      tcIdleTotal += t - tcIdleFrom;
      tcIdleFrom = null;
    }
    if (multiTcOrdered && customRuntime && steadySlotDriver) {
      steadySlotDriver.at = t;
      steadySlotDriver.horizonActive = horizonActive;
      steadySlotDriver.tcVilBusy = tcState?.kind === 'vil' ? 1 : 0;
      if (customRuntime.fillSteadySlots(steadySlotDriver, 'tc_only')) didSteadyStart = true;
      if (customRuntime.fillSteadySlots(steadySlotDriver, 'non_tc')) didSteadyStart = true;
    }
    const stepsFinished = nextStep >= nSteps && completedStepsCount === nSteps && !(drainPaidBirth && tcState?.kind === 'vil');
    if (stepsFinished && landingCapturedAt === null) {
      landingCapturedAt = r1(t);
      const snapCounts = campTracker.effectiveCountsSnapshot();
      landingEffectiveCampsSnapshot = { wood: snapCounts.wood, gold: snapCounts.gold, stone: snapCounts.stone };
      landingFarmAnchorsSnapshot = campTracker.countEligibleFarmAnchors(built);
    }
    const atHorizon = horizonLimit !== undefined && Math.abs(t - horizonLimit) <= 1e-9;
    let borrowedBuilders = -1;
    if (macroLedger && horizonLimit !== undefined && t <= horizonLimit + 1e-9) {
      macroLedger.recordSampleIfNeeded({
        tick,
        atSec: t,
        reachedAge: age as 1 | 2 | 3 | 4,
        activeTcCount: tcBuiltCount,
        aliveVillagers: born,
        paidVillagers: paidVils,
        bonusVillagers: bonusVils,
        byTask: {
          food: (alloc.sheep + alloc.boar + alloc.deer + alloc.hunt + alloc.berries + alloc.farm + alloc.fish),
          wood: alloc.wood,
          gold: alloc.gold,
          stone: alloc.stone,
          build: alloc.build + (customRuntime?.lockedBuilderCount() ?? 0) + (borrowedBuilders < 0 ? (borrowedBuilders = countBorrowedBuilders()) : borrowedBuilders),
          idle: idleVils + steadyObserverVils,
        },
        stock,
        force: tick === 0 || atHorizon,
      });
    }
    const atHorizonBreak = Boolean(macroLedger && horizonLimit !== undefined && t <= horizonLimit + 1e-9 && atHorizon && stepsFinished);
    if (tick === 0 && cashflow) {
      const lockedBuilders = customRuntime?.lockedBuilderCount() ?? 0;
      const zeroVils = harassmentRt
        ? classifyWorkerPoolBuckets(pool.peekWorkers(), lockedBuilders, idleVils, steadyObserverVils)
        : classifyAllocFastBuckets(alloc, lockedBuilders, borrowedBuilders < 0 ? countBorrowedBuilders() : borrowedBuilders, idleVils, steadyObserverVils);
      cashflow.captureZeroSecEnd(stock, {
        food: zeroVils.food,
        wood: zeroVils.wood,
        gold: zeroVils.gold,
        stone: zeroVils.stone,
        build: zeroVils.build,
        idle: zeroVils.idle,
      });
    }
    if (seriesRecorder) {
      const normalBreak = stepsFinished && (!customRuntime || customRuntime.steadyWindowFinished(t));
      const timeoutBreak = t >= (fullCustom?.maxTimeSec ?? MAX_T);
      const lockedBuilders = customRuntime?.lockedBuilderCount() ?? 0;
      const villagers = harassmentRt
        ? classifyWorkerPoolBuckets(pool.peekWorkers(), lockedBuilders, idleVils, steadyObserverVils)
        : classifyAllocFastBuckets(alloc, lockedBuilders, borrowedBuilders < 0 ? countBorrowedBuilders() : borrowedBuilders, idleVils, steadyObserverVils);
      seriesRecorder.recordIfNeeded({
        atSec: t,
        reachedAge: age as 1 | 2 | 3 | 4,
        activeTcCount: tcBuiltCount,
        aliveVillagers: born,
        villagers,
        stock,
        popUsed: popUsed(),
        popCap,
        combatArmyCount: completedCombatArmy,
        fishingShips,
        force: tick === 0 || atHorizonBreak || normalBreak || timeoutBreak,
      });
    }
    if (atHorizonBreak) break;

    pool.ensureCache(computeTaskPhysics);
    tickNow = t;
    if (customRuntime && cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
    const tickEnd = r1(t + TICK);
    cashflowAtSec = tickEnd;
    let didWorkerEvent = true;
    if (harassmentRt) {
      const stepCtx = harassmentRt.makeWorkerTickCtx(tickEnd);
      pool.tickWorkers(TICK, depositResource, workerFoodDraw, {
        speed: stepCtx.speed,
        outsideThirdGoldActive: harassmentRt.isOutsideThirdGoldActive(),
        secondaryGoldPendingArrival: stepCtx.secondaryGoldPendingArrival,
        stepCtx,
      });
      harassmentRt.postWorkersTick(tickEnd, stock);
    } else {
      didWorkerEvent = pool.tickWorkers(TICK, depositResource, workerFoodDraw);
    }
    if (activeMuleRelocations.length > 0) {
      for (let ri = activeMuleRelocations.length - 1; ri >= 0; ri--) {
        const reloc = activeMuleRelocations[ri]!;
        const pausedCount = pool.countPausedMuleWorkers(reloc.campId);
        const dtVilSec = pausedCount * TICK;
        if (dtVilSec > 1e-9) {
          reloc.downtimeVilSec += dtVilSec;
          macroLedger?.addMuleRelocationDowntimeVilSec(dtVilSec);
          obsRecorder?.updateMuleRelocationDowntime(reloc.obsHandle, reloc.downtimeVilSec);
        }
        if (tickEnd >= reloc.resumeAtSec - 1e-9) {
          activeMuleRelocations.splice(ri, 1);
          campTracker.resetWoodlineForMuleRelocate(reloc.campId);
          pool.resumeWoodZoneFromMuleRelocate(reloc.campId);
          obsRecorder?.completeMuleRelocation(reloc.obsHandle, tickEnd, reloc.downtimeVilSec);
          macroLedger?.noteMuleRelocationCompleted();
          didSimEvent = true;
        }
      }
    }
    if (fishingShips && eco.fishingShip) {
      const fish = eco.fishingShip;
      const key = 'unit:' + fish.unit,
        cls = 'class:' + eco.units[fish.unit]?.class;
      const wr = fish.workRate * (fish.deepFishMultiplier ?? 1) * (m.rate[key] ?? 1) * (m.rate[cls] ?? 1) * (m.mayanProductivity.fish ?? 1);
      const carry = fish.carry * (m.carry[key] ?? 1) * (m.carry[cls] ?? 1) + (m.carry['add:' + key] ?? 0) + (m.carry['add:' + cls] ?? 0);
      const speed = fish.speed * (m.unitSpeed[key] ?? 1) * (m.unitSpeed[cls] ?? 1);
      if (wr > 0 && carry > 0 && speed > 0) pool.tickFishingShips(TICK, { fillRate: wr, carryCap: carry, dropSec: P.walkTiles / speed }, depositFishingShip);
    }
    if (ledger && requestedLedgerAt !== undefined && ledgerAtRequestedSec === undefined && tickEnd >= requestedLedgerAt - 1e-9) {
      ledgerAtRequestedSec = ledger.snapshot(tickEnd, stock, pool.sumCarriedByRes());
    }
    if (nextStep >= nSteps && completedStepsCount === nSteps && !(drainPaidBirth && tcState?.kind === 'vil') && (!customRuntime || customRuntime.steadyWindowFinished(t))) break;
    if (t >= (fullCustom?.maxTimeSec ?? MAX_T)) {
      timedOut = true;
      if (canUsePrefixCache && stage1Hint!.captureAllowed && cpBucket && nextStep < nSteps && stage1Shared!.totalSnapshots < stage1Shared!.maxTotalSnapshots) {
        cpBucket.push(captureStage1Snapshot(tick, nextStep, true));
        stage1Shared!.totalSnapshots++;
      }
      break;
    }

    if (didWorkerEvent || didSimEvent || didSteadyStart) phase2WoodCheckedClean = false;
    if (!didWorkerEvent && !didSimEvent && !(didSteadyStart && (macroLedger || horizonActive)) && activeMuleRelocations.length === 0 && fishingShips === 0 && (!tcWaitingFood || !seriesRecorder) && unitQueues.size === 0 && !ledger && !(horizonActive && tcBuiltCount >= 2)) {
      const jump = tryIdleJump(tick, tcWaitingFood, horizonActive);
      if (jump >= 1) tick += jump;
    }
    }
  };
  runTickLoop();
  if (tcIdleFrom !== null) {
    idleList.push({ from: tcIdleFrom, to: t, cause: tcIdleCause, step: activeStep() });
    if (customRuntime) tcIdleTotal += t - tcIdleFrom;
  }
  for (const x of idleList) {
    const a = idleAnomaly(x.from, x.to, x.cause, P.idleThreshold);
    if (a) stepAnoms[x.step]!.unshift(a);
    if (a && x.cause === 'pop') stepAnoms[x.step]!.push({ type: 'pop_block', waitSec: a.waitSec, from: a.from, to: a.to, reasonZh: `卡人口 等房子 约 ${a.waitSec} 秒` });
  }
  if (timedOut) {
    for (const p of payQ) pushBlockedAnoms(p, t, Boolean(customRuntime));
    const i = startAt.findIndex((x, k) => x === null || doneAt[k] === null);
    stepAnoms[Math.max(0, i)]!.push({ type: 'timeout', from: r1(t), to: r1(t), reasonZh: '模拟超过 60 分钟仍未完成（资源或建筑条件无法满足）' });
  }
  const researchAt = stepPending.map((ps) => {
    const xs = ps.filter((p) => p.a.type === 'ageUp' || p.a.type === 'research' || p.a.type === 'upgrade').map((p) => p.startedAt);
    return xs.length && xs.every((x) => x !== undefined) ? Math.max(...(xs as number[])) : null;
  });
  customRuntime?.noteMetrics(idleList, stepAnoms.flat(), villagerEvents, firstPopReadyAt);
  const finalLandingCamps =
    landingEffectiveCampsSnapshot ??
    (() => {
      const s = campTracker.effectiveCountsSnapshot();
      return { wood: s.wood, gold: s.gold, stone: s.stone };
    })();
  const finalLandingFarmAnchors = landingFarmAnchorsSnapshot ?? campTracker.countEligibleFarmAnchors(built);
  const customTrace = customRuntime?.finish(
    t,
    steadyObserverVils,
    { food: FOOD.reduce((s, k) => s + alloc[k], 0), wood: alloc.wood, gold: alloc.gold, stone: alloc.stone },
    finalLandingCamps,
    finalLandingFarmAnchors,
  );
  if (mineTracker) {
    let marketGoldNet = 0,
      marketStoneNet = 0;
    for (const tr of marketState.trades) {
      marketGoldNet += tr.goldDelta;
      if (tr.resource === 'Stone') marketStoneNet += tr.resourceDelta;
    }
    mineTracker.setMarketNet(marketGoldNet, marketStoneNet);
  }
  const mineralExtraction = mineTracker?.finish();
  const harassmentReport = harassmentRt?.finish(r1(t), stock);
  if (ledger && requestedLedgerAt !== undefined && ledgerAtRequestedSec === undefined) ledgerAtRequestedSec = ledger.snapshot(r1(t), stock, pool.sumCarriedByRes());
  const combatTrace: CombatTimelineTrace = { startVillagers: startVils, startTcCount, startScouts, armyBatches: combatArmyBatches, unitUpgrades: combatUnitUpgrades, techDoneAt: combatTechDoneAt };
  const macroTrace = macroLedger?.finish({
    woodlineEndZones: campTracker.woodlineEndZoneSnapshots(),
    farmRingSummary: summarizeEndFarmRings({
      anchors: campTracker.countEligibleFarmAnchors(built),
      eligibleFarmerIds: pool.activeFarmWorkerIds(),
      farmPlots: customRuntime ? customRuntime.farmState().plots : null,
      directDeposit: m.farmNoWalk,
    }),
  });
  const openingLedger = cashflow?.buildSummary();
  const cashflowEvents = cashflow?.events();
  const observationTrace = obsRecorder && cashflowEvents ? obsRecorder.finish(cashflowEvents, true) : undefined;
  return {
    villagerEvents,
    ...(mechanism.bonusVillagerEvents || bonusVillagerEvents.length > 0 ? { bonusVillagerEvents } : {}),
    startAt,
    doneAt,
    snap,
    stepAnoms,
    stepCost,
    ageUps,
    researchAt,
    buildingsDone,
    housePaidAt,
    tcIdleTotal: r1(tcIdleTotal),
    end: r1(t),
    timedOut,
    landingCapturedAt,
    huntFoodMul: m.huntFoodMul,
    combatTrace,
    ...(seriesRecorder ? { seriesSamples: seriesRecorder.rawSamples() } : {}),
    ...(cashflowEvents ? { cashflowEvents } : {}),
    ...(openingLedger ? { openingLedger } : {}),
    ...(observationTrace ? { observationTrace } : {}),
    ...(macroTrace ? { macroTrace } : {}),
    ...(customTrace ? { customTrace } : {}),
    ...(marketState.trades.length ? { marketTrades: marketState.trades } : {}),
    ...(marketState.failures.length ? { marketFailures: marketState.failures } : {}),
    ...(mineralExtraction ? { mineralExtraction } : {}),
    ...(harassmentReport ? { harassmentReport } : {}),
    ...(ledgerAtRequestedSec ? { ledgerAtRequestedSec } : {}),
  };
}

const PRIO: Record<Anomaly['type'], number> = { idle_tc: 0, timeout: 1, pop_block: 2, prereq_wait: 3, resource_short: 4, tc_busy: 5 };
const primary = (acts: Action[]): Pick<TimelineStep, 'action' | 'entity'> => {
  const a = acts.find((x) => x.type === 'ageUp') ?? acts.find((x) => x.type === 'marketTrade' || x.type === 'train' || x.type === 'build' || x.type === 'research' || x.type === 'upgrade');
  if (!a) return { action: 'assign' };
  if (a.type === 'ageUp') return { action: 'ageup', entity: { kind: 'tech', id: String(100 + a.age - 1) } };
  if (a.type === 'marketTrade') return { action: 'market', entity: { kind: 'building', id: '84' } };
  if (a.type === 'train') return { action: 'train', entity: { kind: 'unit', id: String(a.unit) } };
  if (a.type === 'upgrade') return { action: 'research', entity: { kind: 'unit', id: String(a.unit) } };
  if (a.type === 'build') return { action: 'build', entity: { kind: 'building', id: String(a.building) } };
  if (a.type === 'research') return { action: 'research', entity: { kind: 'tech', id: String(a.tech) } };
  return { action: 'assign' };
};

function prepareSimInputs(bo: BuildOrder, civ: string, eco: EcoData, params: Partial<SimParams>) {
  const siteDistances = normalizeSiteDistanceOverrides(params.siteDistances);
  const P: SimParams = { ...DEFAULT_PARAMS, ...params };
  if (siteDistances) P.siteDistances = siteDistances;
  else delete P.siteDistances;
  if (!hasActiveHarassmentEvents(P.harassmentEvents)) {
    delete P.harassmentEvents;
    delete P.harassmentMapGoldDefaults;
  }
  P.walkTiles = Math.min(WALK.max, Math.max(WALK.min, Math.round(P.walkTiles)));
  const noHouses = civNoHouses(eco, civ);
  let prepared = civMechanism(civ).prepare?.(bo, civ, eco) ?? bo;
  if (noHouses) {
    prepared = stripHouses(prepared);
    P.autoHouses = false;
  }
  return { input: bo, bo: prepared, P, noHouses };
}

function stripErrorBandCustom(custom: SimulateBuildCustom | undefined): SimulateBuildCustom | undefined {
  if (!custom) return undefined;
  const pureHooks: HarassmentMultiTcHooks | undefined = custom.multiTcHooks?.resolveShelterDistanceTiles
    ? { resolveShelterDistanceTiles: custom.multiTcHooks.resolveShelterDistanceTiles }
    : undefined;
  if ('naturalFood' in custom) {
    return {
      targetAge: custom.targetAge,
      ...(custom.skipErrorBand !== undefined ? { skipErrorBand: custom.skipErrorBand } : {}),
      ...(custom.maxTimeSec !== undefined ? { maxTimeSec: custom.maxTimeSec } : {}),
      ...(custom.useConstructionTcTime !== undefined ? { useConstructionTcTime: custom.useConstructionTcTime } : {}),
      ...(custom.constructionTcBuildTime !== undefined ? { constructionTcBuildTime: custom.constructionTcBuildTime } : {}),
      buildingPop: custom.buildingPop,
      naturalFood: custom.naturalFood,
      farm: custom.farm,
      steadyProduction: custom.steadyProduction,
      trainingSites: custom.trainingSites,
      builderPlans: custom.builderPlans,
      ...(custom.initialCompletedTechs !== undefined ? { initialCompletedTechs: custom.initialCompletedTechs } : {}),
      ...(custom.feudalTransition !== undefined ? { feudalTransition: custom.feudalTransition } : {}),
      ...(custom.opening !== undefined ? { opening: custom.opening } : {}),
      ...(custom.phase2Policy !== undefined ? { phase2Policy: custom.phase2Policy } : {}),
      ...(pureHooks ? { multiTcHooks: pureHooks } : {}),
    };
  }
  const out: BuildSimRunOptions = {
    ...(custom.includeAgeClickPop ? { includeAgeClickPop: true as const } : {}),
    ...(custom.opening !== undefined ? { opening: custom.opening } : {}),
    ...(custom.phase2Policy !== undefined ? { phase2Policy: custom.phase2Policy } : {}),
    ...(pureHooks ? { multiTcHooks: pureHooks } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}

export function simulateBuild(
  bo: BuildOrder,
  civ: string,
  eco: EcoData,
  ups: UpgradeData,
  params: Partial<SimParams> = {},
  custom?: SimulateBuildCustom,
): BuildTimeline {
  const { input, bo: preparedBo, P, noHouses } = prepareSimInputs(bo, civ, eco, params);
  const fullCustom = custom && 'naturalFood' in custom ? custom : undefined;
  const skipErrorBand = !!fullCustom?.skipErrorBand;
  const errCustom = stripErrorBandCustom(custom);
  const wantTimelineSeries = !custom?.skipTimelineSeries;
  const reuse =
    !skipErrorBand &&
    !fullCustom?.mineCaps &&
    !fullCustom?.multiTcHooks &&
    !(P.harassmentEvents && P.harassmentEvents.length > 0) &&
    (!wantTimelineSeries || Boolean(fullCustom?.reuseMainTimeline?.timelineSeries && fullCustom?.reuseMainTimeline?.openingLedger && fullCustom?.reuseMainTimeline?.observationTrace))
      ? fullCustom?.reuseMainTimeline
      : undefined;
  const near = skipErrorBand ? undefined : runOnce(preparedBo, civ, eco, ups, { ...P, walkTiles: WALK.presets.near }, errCustom);
  const far = skipErrorBand ? undefined : runOnce(preparedBo, civ, eco, ups, { ...P, walkTiles: WALK.presets.far }, errCustom);
  const band = (x: number | null, n: number | null, f: number | null): ErrBand => ({
    early: x === null || n === null ? 0 : r1(Math.max(0, x - n)),
    late: x === null || f === null ? 0 : r1(Math.max(0, f - x)),
  });
  if (reuse && near && far) {
    const steps = reuse.steps.map((st, i) => ({ ...st, errSec: band(st.doneAt, near.doneAt[i] ?? null, far.doneAt[i] ?? null) }));
    const ageUps = reuse.ageUps.map((a) => ({
      ...a,
      errSec: band(a.reachAt, near.ageUps.find((x) => AGE_NAME[x.age as 2 | 3 | 4] === a.age)?.reachAt ?? null, far.ageUps.find((x) => AGE_NAME[x.age as 2 | 3 | 4] === a.age)?.reachAt ?? null),
    }));
    const reusedOut: BuildTimeline = { ...reuse, steps, ageUps };
    if (reuse.combatTrace && !Object.prototype.propertyIsEnumerable.call(reusedOut, 'combatTrace')) {
      Object.defineProperty(reusedOut, 'combatTrace', { value: reuse.combatTrace, enumerable: Boolean(reuse.customTrace || reuse.macroTrace), configurable: true, writable: true });
    }
    if (reuse.timelineSeries && !Object.prototype.propertyIsEnumerable.call(reusedOut, 'timelineSeries')) {
      Object.defineProperty(reusedOut, 'timelineSeries', { value: reuse.timelineSeries, enumerable: Boolean(reuse.customTrace || reuse.macroTrace), configurable: true, writable: true });
    }
    if (reuse.cashflowEvents && !Object.prototype.propertyIsEnumerable.call(reusedOut, 'cashflowEvents')) {
      Object.defineProperty(reusedOut, 'cashflowEvents', { value: reuse.cashflowEvents, enumerable: Boolean(reuse.customTrace || reuse.macroTrace), configurable: true, writable: true });
    }
    if (reuse.openingLedger && !Object.prototype.propertyIsEnumerable.call(reusedOut, 'openingLedger')) {
      Object.defineProperty(reusedOut, 'openingLedger', { value: reuse.openingLedger, enumerable: Boolean(reuse.customTrace || reuse.macroTrace), configurable: true, writable: true });
    }
    if (reuse.observationTrace && !Object.prototype.propertyIsEnumerable.call(reusedOut, 'observationTrace')) {
      Object.defineProperty(reusedOut, 'observationTrace', { value: reuse.observationTrace, enumerable: Boolean(reuse.customTrace || reuse.macroTrace), configurable: true, writable: true });
    }
    return reusedOut;
  }
  const R = runOnce(preparedBo, civ, eco, ups, P, custom, wantTimelineSeries, preparedBo !== input);
  const nearR = near ?? R,
    farR = far ?? R;
  const steps: TimelineStep[] = preparedBo.steps.map((st, i) => {
    const pri = primary(st.actions);
    return {
      index: i,
      vils: st.vils,
      ...pri,
      startAt: R.startAt[i] ?? R.end,
      ...(R.researchAt[i] != null && (pri.action === 'ageup' || pri.action === 'research') ? { researchAt: R.researchAt[i]! } : {}),
      doneAt: R.doneAt[i] ?? R.end,
      ...(R.stepCost[i] ? { cost: R.stepCost[i]! } : {}),
      errSec: band(R.doneAt[i] ?? null, nearR.doneAt[i] ?? null, farR.doneAt[i] ?? null),
      ...(R.snap[i] ?? { stock: zeroStock(), pop: { used: 0, cap: 0 }, villagers: { food: 0, wood: 0, gold: 0, stone: 0, build: 0, idle: 0 } }),
      anomalies: [...R.stepAnoms[i]!].sort((a, b) => PRIO[a.type] - PRIO[b.type] || a.from - b.from),
    };
  });
  const ageUps = R.ageUps.map((a) => ({
    age: AGE_NAME[a.age as 2 | 3 | 4],
    clickAt: a.clickAt,
    reachAt: a.reachAt,
    errSec: band(a.reachAt, nearR.ageUps.find((x) => x.age === a.age)?.reachAt ?? null, farR.ageUps.find((x) => x.age === a.age)?.reachAt ?? null),
    ...(a.clickVils !== undefined ? { clickVils: a.clickVils } : {}),
    ...(a.clickPop !== undefined ? { clickPop: a.clickPop } : {}),
  }));
  const hasMarketActions = preparedBo.steps.some((st) => st.actions.some((a) => a.type === 'marketTrade'));
  const timelineSeries = R.seriesSamples
    ? finalizeTimelineSeries({
        rawSamples: R.seriesSamples,
        runEndSec: R.end,
        landingCapturedAt: R.landingCapturedAt,
        timedOut: R.timedOut,
        horizonSec: fullCustom?.horizonSec,
        steps,
        ageUps,
      })
    : undefined;
  const out: BuildTimeline = {
    buildId: input.id,
    villagerEvents: R.villagerEvents,
    ...(R.bonusVillagerEvents ? { bonusVillagerEvents: R.bonusVillagerEvents } : {}),
    civ,
    noHouses,
    housePaidAt: R.housePaidAt,
    skippedHouseSteps: noHouses ? input.steps.flatMap((st, i) => (st.actions.some(isHouse) ? [i] : [])) : [],
    variant: null,
    params: { ...P, carryModel: 'discrete-trip' },
    ageUps,
    steps,
    buildingsDone: R.buildingsDone,
    anomalies: steps.flatMap((s) => s.anomalies).sort((a, b) => PRIO[a.type] - PRIO[b.type] || a.from - b.from),
    tcIdleTotal: R.tcIdleTotal,
    ...(R.customTrace || R.macroTrace ? { combatTrace: R.combatTrace } : {}),
    ...(R.macroTrace ? { macroTrace: R.macroTrace } : {}),
    ...(timelineSeries && (R.customTrace || R.macroTrace) ? { timelineSeries } : {}),
    ...(R.cashflowEvents && (R.customTrace || R.macroTrace) ? { cashflowEvents: R.cashflowEvents } : {}),
    ...(R.openingLedger && (R.customTrace || R.macroTrace) ? { openingLedger: R.openingLedger } : {}),
    ...(R.observationTrace && (R.customTrace || R.macroTrace) ? { observationTrace: R.observationTrace } : {}),
    ...(R.customTrace ? { customTrace: R.customTrace } : {}),
    ...(R.marketTrades ? { marketTrades: R.marketTrades } : {}),
    ...(R.marketFailures ? { marketFailures: R.marketFailures } : {}),
    ...(R.mineralExtraction ? { mineralExtraction: R.mineralExtraction } : {}),
    ...(R.harassmentReport ? { harassmentReport: R.harassmentReport } : {}),
    ...(R.ledgerAtRequestedSec ? { ledgerAtRequestedSec: R.ledgerAtRequestedSec } : {}),
    model: {
      version: MODEL_VERSION,
      assumptions: [
        ...ASSUMPTIONS,
        ...mechanismAssumptions(civ, { eco, bo: preparedBo, params: P, scope: () => simScope(eco, civMechanism(civ).assumptionScope === 'bo' ? [preparedBo] : ALL_BOS, civ) }),
        ...(preparedBo.steps.some((st) => st.actions.some((a) => a.type === 'train' && a.unit === 13))
          ? ['渔船训练完成后按深海鱼任务倍率采集；往返距离使用走路距离参数、速度使用渔船自身速度。不模拟鱼耗尽、转渔网或受袭损失。']
          : []),
        ...(hasMarketActions ? [MARKET_ASSUMPTION_ZH] : []),
      ],
    },
  };
  if (!R.customTrace && !R.macroTrace) {
    Object.defineProperty(out, 'combatTrace', { value: R.combatTrace, enumerable: false, configurable: true, writable: true });
    if (timelineSeries) Object.defineProperty(out, 'timelineSeries', { value: timelineSeries, enumerable: false, configurable: true, writable: true });
    if (R.cashflowEvents) Object.defineProperty(out, 'cashflowEvents', { value: R.cashflowEvents, enumerable: false, configurable: true, writable: true });
    if (R.openingLedger) Object.defineProperty(out, 'openingLedger', { value: R.openingLedger, enumerable: false, configurable: true, writable: true });
    if (R.observationTrace) Object.defineProperty(out, 'observationTrace', { value: R.observationTrace, enumerable: false, configurable: true, writable: true });
  }
  return out;
}

export function captureBuildLedgerAtSec(
  bo: BuildOrder,
  civ: string,
  eco: EcoData,
  ups: UpgradeData,
  params: Partial<SimParams>,
  atSec: number,
  custom?: SimulateBuildCustom,
): HarassmentLedgerSnapshot {
  const { bo: preparedBo, P } = prepareSimInputs(bo, civ, eco, params);
  const pureHooks: HarassmentMultiTcHooks | undefined = custom?.multiTcHooks?.resolveShelterDistanceTiles
    ? { resolveShelterDistanceTiles: custom.multiTcHooks.resolveShelterDistanceTiles }
    : undefined;
  const runCustom: SimulateBuildCustom =
    custom && 'naturalFood' in custom
      ? { ...custom, skipErrorBand: true, ledgerAtSec: atSec, captureLedger: true, multiTcHooks: pureHooks }
      : {
          ...(custom?.includeAgeClickPop ? { includeAgeClickPop: true as const } : {}),
          ...(custom?.mineCaps ? { mineCaps: custom.mineCaps } : {}),
          ledgerAtSec: atSec,
          captureLedger: true,
          ...(pureHooks ? { multiTcHooks: pureHooks } : {}),
        };
  return runOnce(preparedBo, civ, eco, ups, P, runCustom).ledgerAtRequestedSec!;
}

export function resolveCivBuildingQuote(civ: string, eco: EcoData, buildingId: number, age: 1 | 2 | 3 | 4 = 1) {
  const m = baseMods();
  const legacy = legacyCiv(eco, civ);
  const probeBo: BuildOrder = {
    id: '__quote__',
    name: { zh: '', en: '' },
    style: 'other',
    civs: [],
    map: 'Arabia',
    difficulty: 'beginner',
    target: { age: 2, vils: 3 },
    summary: '',
    sources: [],
    license: 'unknown',
    review: { status: 'draft' },
    steps: [{ vils: 3, actions: [{ type: 'build', building: buildingId }] }],
  };
  const scope = simScope(eco, [probeBo], civ);
  const mechanism = civMechanism(civ);
  const rows = filterTimelineRows(eco, civ, scope, false);
  for (let a = 1; a <= age; a++) {
    for (const r of rows) {
      if (r.age === a && !mechanism.deferAgeTechs?.includes(r.tech ?? -1)) {
        applyEffects(m, r.effects.filter((e) => e.kind !== 'freeTech'), rowApplication(civ, r, scope, 'timeline', () => true));
      }
    }
  }
  const cost = calcResourceCost(mechanism.buildingCost?.(scope, buildingId) ?? eco.buildings[buildingId]?.cost ?? {}, m, 'building', buildingId, eco, civ, age, legacy);
  const baseBt = eco.buildings[buildingId]?.buildTime ?? 35;
  const buildTime = mechanism.buildingTime?.(scope, eco, m, buildingId, age, baseBt) ?? baseBt * (m.timeMul['unit:' + buildingId] ?? 1);
  return {
    buildingId,
    cost,
    buildTime,
    builderMultiplier: resolveBuilderMultiplier(scope, rows, age),
    popBonus: resolveCivBuildingPop(eco, civ, buildingId, scope),
  };
}

const isHouse = (a: Action) => a.type === 'build' && a.building === HOUSE_ID;
export function civNoHouses(eco: EcoData, civ: string): boolean {
  let bonus = 0;
  for (const r of eco.civEco[civ] ?? [])
    if (r.age === 1 && r.source !== 'team' && !isGsEcoRow(r)) for (const e of r.effects) if (e.kind === 'res' && e.res === 4 && e.op === 'add') bonus += e.v ?? 0;
  return 5 + bonus >= 200;
}

export function stripHouses(bo: BuildOrder): BuildOrder {
  let freed = 0;
  const steps = bo.steps.map((st) => {
    const builds = st.actions.filter((a) => a.type === 'build');
    const onlyHouses = builds.length > 0 && builds.every(isHouse);
    const actions: Action[] = [];
    for (const a of st.actions) {
      if (isHouse(a)) continue;
      if (onlyHouses && a.type === 'gather' && a.task === 'build' && !a.from) {
        actions.push({ ...a, task: 'sheep' });
        freed += a.count;
      } else if (a.type === 'gather' && a.from === 'build' && freed > 0) {
        const k = Math.min(freed, a.count);
        freed -= k;
        if (a.task !== 'sheep') actions.push({ ...a, count: k, from: 'sheep' });
        if (a.count > k) actions.push({ ...a, count: a.count - k });
      } else actions.push(a);
    }
    return { ...st, actions };
  });
  return { ...bo, steps };
}

export function noHouseCompare(civTl: BuildTimeline, genericTl: BuildTimeline, eco: EcoData, civ: string, age: 'feudal' | 'castle' | 'imperial' = 'feudal') {
  if (!civTl.noHouses) return null;
  const c = civTl.ageUps.find((a) => a.age === age),
    g = genericTl.ageUps.find((a) => a.age === age);
  if (!c || !g) return null;
  let startWoodDelta = 0;
  for (const r of eco.civEco[civ] ?? [])
    if (r.age === 1 && r.source !== 'team' && !isGsEcoRow(r)) for (const e of r.effects) if (e.kind === 'res' && e.res === 92 && e.op === 'add') startWoodDelta += e.v ?? 0;
  const housesSaved = genericTl.housePaidAt.filter((t) => t <= g.reachAt).length;
  return { earlierSec: r1(g.reachAt - c.reachAt), startWoodDelta, housesSaved, woodNet: housesSaved * (eco.buildings[HOUSE_ID]?.cost.Wood ?? 25) + startWoodDelta };
}

export function huntFoodMul(eco: EcoData, civ: string): number {
  const m = baseMods();
  for (const r of eco.civEco[civ] ?? []) if (r.age === 1 && r.source !== 'team' && !isGsEcoRow(r)) applyEffects(m, r.effects.filter((e) => e.kind === 'res' && e.res === RES_HUNT_FOOD));
  return m.huntFoodMul;
}
export const animalFood = (eco: EcoData, civ: string, animal: string): number | undefined => {
  const base = eco.animals?.[animal]?.food;
  return base === undefined ? undefined : base * huntFoodMul(eco, civ);
};

export function gatherRate(eco: EcoData, civ: string, ecoTask: string, tiles: number = DEFAULT_PARAMS.nearTiles) {
  const m = baseMods();
  const scope = simScope(eco, ALL_BOS, civ);
  const mechanism = civMechanism(civ);
  m.farmNoWalk = !!mechanism.farmNoWalk?.(scope);
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  for (const r of eco.civEco[civ] ?? []) {
    if (r.age === 1 && r.source !== 'team' && !isGsEcoRow(r) && mechanismRowAllowed(r, scope, uniqueMayanTree) && mechanismGatherMarkerAllowed(r, scope) && (!mechanism.atomicGather || techAtomicOk(r, scope))) {
      applyEffects(m, r.effects, rowApplication(civ, r, scope, 'gather', () => techAtomicOk(r, scope)));
    }
  }
  const { workRate, carry } = calcGatherWorkCarry(eco, m, ecoTask);
  const speed = eco.villager.speed * m.speed;
  const average =
    ecoTask === 'farm'
      ? calibratedFarmTrip({ workRate, carry, speed, nearTiles: tiles, farmNoWalk: m.farmNoWalk, supplyCap: Number.POSITIVE_INFINITY }).rawRate
      : effectiveGatherRate({ workRate, carry, speed, walkTiles: tiles, noReturnWalk: false });
  const rate = mechanismFarmRate(scope, ecoTask, average);
  let wood = 0,
    food = RES_TASK[ecoTask as Task] === 'food' ? rate * (m.depositBonus.food ?? 0) : 0,
    gold = ecoTask === 'gold' ? rate * (m.depositBonus.gold ?? 0) : 0;
  for (const rule of SPECIAL_INCOME) {
    const extra = rule.income?.(m, ecoTask, rate, scope);
    if (!extra) continue;
    wood += extra.wood ?? 0;
    food += extra.food ?? 0;
    gold += extra.gold ?? 0;
  }
  return { carry, workRate, rate, extraIncome: { ...(wood ? { wood } : {}), ...(food ? { food } : {}), ...(gold ? { gold } : {}) } };
}
