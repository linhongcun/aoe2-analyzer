import type { GurjaraRawTech } from './gurjaraEconomy';
import type { RomanFarm, RomanRawTech, RomanRawTree, RomanRawTeam } from './romanEconomy';
import { type PolishInfrastructure, type PolishRawTech } from './polishEconomy';
export { civSimNotes } from './buildSimNotes';
import {
  civMechanism,
  mechanismAssumptions,
  mechanismFarmRate,
  rowApplication,
  mechanismRowAllowed,
  mechanismTeamRowAllowed,
  mechanismGatherMarkerAllowed,
} from './buildSimMechanisms';
import {
  ALL_DROP_OFF_BUILDING_IDS,
  calibratedFarmTrip,
  dropOffWalkTiles,
  normalizeSiteDistanceOverrides,
  resolveSiteDistances,
  type SiteDistances,
} from './buildSimPhysics';
import { createWorkerPool, TASK_INDEX, type TaskPhysicsEntry, type WorkerAgent, type WorkerFoodDraw } from './buildSimWorkers';
export {
  SITE_DISTANCE_KEYS,
  SITE_DISTANCE_BOUNDS,
  SITE_DISTANCE_PRESETS,
  resolveSiteDistances,
  validateSiteDistances,
  calibratedFarmRate,
  type SiteDistanceKey,
  type SiteDistances,
} from './buildSimPhysics';
import { applyMod, baseMods, RES_START, RES_HUNT_FOOD, applyEffects } from './buildSimEffects';
import { trainingCycle } from './trainingCycle';
import { hasUniqueMayanTree } from './buildSimCivRules';
import { SPECIAL_INCOME, type SpecialRes } from './specialIncome';
import { RES_ZH } from './ratings';

const VARANGIAN_INCOME = SPECIAL_INCOME.find((rule) => rule.flag === 'varangianGold');
import { simScope, techAtomicOk, simSupport } from './buildSimCoverage';
export { pushMod, applyMod, type NumMod } from './buildSimEffects';
export { SHU_KNIGHT_TEMPLATE_NOTE, MAYAN_CAVALRY_TEMPLATE_NOTE } from './buildSimCivRules';
export { CIV_MECHANISM_KEYS } from './buildSimMechanisms';
export {
  simScope,
  classifyCivEffect,
  techAtomicOk,
  simSupport,
  unhandledEffects,
  unknownCivEffects,
  IRRELEVANT_RES,
  UNHANDLED_RES,
  SOURCE_PENDING_CIVS,
  type EffectClass,
} from './buildSimCoverage';
/**
 * M2 开局时间线模拟（纯函数、确定性：无随机数，固定 0.1 秒步长，同输入同输出）。
 * 输入：开局（M1 BuildOrder）+ 文明 + 参数；游戏数值全部来自 data/game/eco.json（DE .dat 导出）。
 * 输出契约为 BuildTimeline / TimelineStep / Anomaly；行为由本模块及其专项单测维护。
 */
import type { Action, BuildOrder, Task } from './buildOrder';
import { buildOrders as ALL_BOS } from '../data/buildOrders';
import { alignAggregatedFactor, civDiscountFactors } from './costPolicy';
import { applyAggregatedResource } from './unitCost';

import { weiRewardsForCompletedResearch, type WeiSpawnContext } from './weiEconomy';
import { bengaliRewardsForReachedAge, type BengaliSpawnContext } from './bengaliEconomy';
import { armenianResearchSites, armenianSiteName, type ArmenianInfrastructure, type ArmenianRawTech } from './armenianEconomy';
import { georgianResearchSites, type GeorgianInfrastructure, type GeorgianRawTech } from './georgianEconomy';

import { type SlavicFarm, type SlavicRawTree, type SlavicRawTech } from './slavicEconomy';

import { type KhmerFarm, type KhmerPrerequisites, type KhmerRawTech, type KhmerRawTree, type KhmerRawTeam } from './khmerEconomy';

import type { JurchenRawTech } from './jurchenEconomy';
import type { ChineseRawTech } from './chineseEconomy';
import { type MapucheInfrastructure, type MapucheRawTech } from './mapucheEconomy';
import { HOUSE_ID, TC_BY_AGE, VILLAGER_UNIT_ID } from './gameIds';
import { effectiveGatherRate } from './gatherRate';
import { createCustomSimRuntime } from './customBuildPlanner/customSimState';
import type { CustomSimOptions, CustomTimelineTrace } from './customBuildPlanner/types';
import {
  createSimMarketState,
  hasCompletedMarket,
  MARKET_ASSUMPTION_ZH,
  MARKET_BUILDING_IDS,
  type BuildMarketFailureEvent,
  type BuildMarketTradeEvent,
} from './buildSimMarket';
import { MARKET_DATA } from './market';
import { requiredTrainingUnlockTech } from './trainingUnlocks';
import { trainingUnitAge } from './availabilityAge';
import { createMineExtractionTracker, type BuildMineralExtraction, type MineCapsInput } from './buildMineDepletion';
import { hasActiveHarassmentEvents } from './buildHarassment';
import { createHarassmentRuntime, createSimResourceLedger } from './buildHarassmentRuntime';
import { chooseDynamicWorkerTask, classifySpendCategory, createMacroLedgerRecorder } from './buildSimMacro';
import type {
  BuildHarassmentReport,
  BuildSimLedgerOptions,
  HarassmentEvent,
  HarassmentLedgerSnapshot,
  HarassmentMapGoldDefaults,
  HarassmentMultiTcHooks,
} from './buildHarassmentTypes';
export type { BuildMarketFailureEvent, BuildMarketTradeEvent };
export type { BuildMineralExtraction, MineCapsInput };
export interface BuildSimRunOptions extends BuildSimLedgerOptions {
  includeAgeClickPop?: true;
  mineCaps?: MineCapsInput;
}
export type SimulateBuildCustom = CustomSimOptions | BuildSimRunOptions;

export type Res = 'food' | 'wood' | 'gold' | 'stone';
export type Stock = Record<Res, number>;
type Cost = Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>>;
export interface EffectRow {
  source: string;
  age: number;
  tech?: number;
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
  effects: {
    kind: string;
    target?: string;
    attr?: string;
    op?: string;
    v?: number;
    res?: number;
    depRes?: number;
    resMode?: number;
    tech?: number;
    techName?: string;
  }[];
}
/** eco.json 中模拟需要的部分 */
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
  civEcoTechs?: Record<
    string,
    { civ: string; name?: string; en?: string; at?: string; age: number; researchTime?: number; cost?: Cost; effects: EffectRow['effects'] }
  >;
  /** 固定 .dat 各文明 TechTreeID（Type=102）禁用通用采集经济科技的文明名单（Issue 1486） */
  ecoTechDisabledCivs?: Record<string, readonly string[]>;
  civEco: Record<string, EffectRow[]>;
  /** 升级时代前置建筑条件树（scripts/eco_build.py 从 .dat 时代科技 101/102/103 的前置展开；缺省视为无条件） */
  ageReq?: Record<string, { tech: number; req: AgeReqNode | null }>;
  /** 猎物/家畜所含食物（.dat unit 资源储量；#42 哥特猎物倍率的基数） */
  animals?: Record<string, { unit: number; food: number }>;
  /** 文明专属供给（含固定 .dat Gaia 594 羊 / 705 牛单体食物真源） */
  civSupply?: {
    readonly gurjaraMill?: {
      readonly livestock?: {
        readonly sheep?: { readonly unit: number; readonly food: number };
        readonly cow?: { readonly unit: number; readonly food: number };
      };
    };
  };
}
/** 前置条件树：{n, of} = of 中至少 n 项满足；{b} = 任一建筑已建成；{civ} = 本文明自动满足（如高棉） */
export type AgeReqNode = { n: number; of: AgeReqNode[] } | { b: number[]; zh: string } | { civ: string[] };

/** 条件是否满足 */
export function ageReqOk(node: AgeReqNode | null | undefined, built: ReadonlyMap<number, number>, civ: string): boolean {
  if (!node) return true;
  if ('b' in node) return node.b.some((b) => (built.get(b) ?? 0) > 0);
  if ('civ' in node) return node.civ.includes(civ);
  return node.of.filter((x) => ageReqOk(x, built, civ)).length >= node.n;
}
/** 主干「任 n 种建筑」节点：取叶子最多的 {n, of}（封建/城堡/帝王都是「任两种」），用于提示文案 */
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
/** 单位升级（units.json 的 up：[费用, 研究时间]） */
export type UpgradeData = Record<number, [Cost, number]>;

export interface SimParams {
  /** 已完工营地与采集点的单程回仓格数（1–10），默认 4；同时驱动未覆写 siteDistances 的单调派生 */
  walkTiles: number;
  /** 城镇中心周边近距回仓格数（羊、猪/鹿、农田与已建磨坊后的经典浆果），默认 2 */
  nearTiles: number;
  /** TC 闲置超过多少秒计为卡点，默认 2（严格大于） */
  idleThreshold: number;
  /** 是否计入团队加成（默认否，按 1v1） */
  team: boolean;
  /** 人口余量 ≤ 2 时自动补房子（社区开局通常写「按需盖房」）；默认开 */
  autoHouses: boolean;
  /** 可选分资源 TC 到站点单程可走格数（tiles，[0, 60] 有限数）；显式覆写键在主跑与误差带重跑均锁定 */
  siteDistances?: Partial<SiteDistances>;
  /** 可选外部骚扰确定性事件轨（空数组或全零值事件与未传 100% 逐字段同输出） */
  harassmentEvents?: readonly HarassmentEvent[];
  /** 可选已建模地图次金/三金物理默认距（零 mapModels.json 耦合） */
  harassmentMapGoldDefaults?: HarassmentMapGoldDefaults;
}
export const WALK = { min: 1, max: 10, presets: { near: 2, mid: 4, far: 7 }, default: 4 } as const;
export const DEFAULT_PARAMS: SimParams = { walkTiles: WALK.default, nearTiles: WALK.presets.near, idleThreshold: 2, team: false, autoHouses: true };

/** 城镇中心忙的卡点文案（Steve 定稿；只在这里改） */
export const TC_BUSY_ZH: Record<'vil' | 'research', string> = { vil: '等城镇中心（在造村民）', research: '等城镇中心（在研究）' };

export interface Anomaly {
  type: 'idle_tc' | 'pop_block' | 'prereq_wait' | 'resource_short' | 'tc_busy' | 'timeout';
  /** tc_busy：城镇中心当时在忙什么（造村民 / 研究） */
  busy?: 'vil' | 'research';
  /** prereq_wait：还没建完的前置建筑名 */
  missing?: string[];
  /** prereq_wait：要升的时代 2/3/4 */
  age?: number;
  /** prereq_wait：需要几座前一时代建筑 */
  need?: number;
  /** Source-backed Armenian/Georgian non-TC research-site wait. */
  researchSite?: string;
  resource?: Res;
  shortfall?: number;
  waitSec?: number;
  from: number;
  to: number;
  reasonZh: string;
}
export interface ErrBand {
  /** 比当前参数最多早几秒（近距离跑出的结果） */
  early: number;
  /** 比当前参数最多晚几秒（远距离跑出的结果） */
  late: number;
}
export interface TimelineStep {
  index: number;
  vils: number;
  action: 'train' | 'build' | 'research' | 'assign' | 'ageup' | 'market';
  entity?: { kind: 'unit' | 'tech' | 'building'; id: string };
  startAt: number;
  /** 研究类步骤（升时代、科技）实际开始研究的时刻；界面行时间用它（#3） */
  researchAt?: number;
  doneAt: number;
  /** 本步第一项训练/建造实际付的费用（含文明折扣；可带 .5，如哥特民兵食物 42.5） */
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
  /** 训练指令原单位 ID（提取时按 unitFromMap 结合时刻 atSec 实时前推至已升级形态） */
  readonly unitId: number;
  readonly buildingId: number;
  readonly startedAt: number;
  /** null 表示模拟终止时仍在训练队列中（未完工） */
  readonly doneAt: number | null;
  readonly source: 'order_step' | 'transition' | 'steady';
}
export interface CombatUnitUpgradeEvent {
  /** 升级后的目标单位 ID（来自 action.type === 'upgrade' 的 action.unit，如 75 武士） */
  readonly toUnitId: number;
  /** 升级实际完成时刻（秒，0.1s 精度） */
  readonly doneAt: number;
}
/** 超轻量战斗状态追踪：所有 simulateBuild()（经典预置 / 常规自定义 / 多 TC 纵深）始终产出。 */
export interface CombatTimelineTrace {
  /** 模拟开局起始村民数（直接源自 buildSim.ts startVils：汉 6 / 玛雅 4 / 其余 3） */
  readonly startVillagers: number;
  readonly armyBatches: readonly CombatArmyBatch[];
  readonly unitUpgrades: readonly CombatUnitUpgradeEvent[];
  /** 模拟中已完成的科技 ID -> 实际完成时刻（秒，含显式 research 与 eco.json 时代免费科技） */
  readonly techDoneAt: Readonly<Record<number, number>>;
}
/** 中前期多 TC 纵深三层账本采样点（仅 horizonSec 启用且 recordMacroTrace=true 时产出）。 */
export interface MacroLedgerSample {
  readonly atSec: number;
  readonly reachedAge: 1 | 2 | 3 | 4;
  readonly activeTcCount: number;
  /** 恒满足 aliveVillagers === startVillagers + paidVillagers + bonusVillagers === sum(byTask) */
  readonly aliveVillagers: number;
  readonly startVillagers: number;
  readonly paidVillagers: number;
  readonly bonusVillagers: number;
  /** build = alloc.build + lockedBuilderCount() + borrowedBuilderCount（计入借调建造工保严格守恒） */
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
  readonly concurrentAutoHouseEvents: number;
  readonly farmReseedWoodSpent: number;
}
export interface BonusVillagerEvent {
  at: number;
  tech: number;
  trigger: number;
  count: number;
  step: number;
  pop: { used: number; cap: number };
  /** The existing BO assignment queue; null means idle, mixed can occur in a changed multi-unit raw fixture. */
  task: Task | 'mixed' | null;
}
export interface BuildTimeline {
  /** 实际村民训练事件，仅用于时间线展示，不改变模拟。 */
  villagerEvents?: VillagerEvent[];
  /** Reviewed Wei research and Bengali age grants are instantaneous, never paid TC intervals. */
  bonusVillagerEvents?: BonusVillagerEvent[];
  buildId: string;
  civ: string;
  variant: 'aggr' | 'cons' | null;
  params: SimParams & { carryModel: string };
  ageUps: { age: 'feudal' | 'castle' | 'imperial'; clickAt: number; reachAt: number; errSec: ErrBand; clickVils?: number; clickPop?: number }[];
  steps: TimelineStep[];
  /** 每座建筑（不含自动补的房子）建成时刻；格鲁吉亚起始免费骡车记录at0，按时间排序（#3 护栏用） */
  buildingsDone: { building: number; at: number }[];
  /** 全部异常（按优先级：idle_tc > pop_block > resource_short），便于摘要 */
  anomalies: Anomaly[];
  tcIdleTotal: number;
  /** #42：本文明人口不受房子限制（匈奴 Tech tree res 4 +2000），开局里的造房动作已跳过 */
  noHouses: boolean;
  /** 每座房子（含自动补房）付木开工的时刻 */
  housePaidAt: number[];
  /** noHouses 时被跳过造房动作的步骤下标（步骤本身保留，编号不变） */
  skippedHouseSteps: number[];
  /** 自定义规划器专用观测；缺省模拟不写入该键。 */
  customTrace?: CustomTimelineTrace;
  /** 开局市场逐笔成交流水；无市场交易时不写入该键。 */
  marketTrades?: BuildMarketTradeEvent[];
  /** 开局市场未成交/余额不足记录；无失败时不写入该键。 */
  marketFailures?: BuildMarketFailureEvent[];
  /** 地图墙内安全矿累计毛实采追踪；未传入 mineCaps 时不写入该键。 */
  mineralExtraction?: BuildMineralExtraction;
  /** 仅当存在至少 1 条活跃骚扰事件时写入（issue 1954）。 */
  harassmentReport?: BuildHarassmentReport;
  /** 仅当显式传入 ledgerAtSec 时写入（供 A/B 同刻账本对称采样，issue 1954）。 */
  ledgerAtRequestedSec?: HarassmentLedgerSnapshot;
  /** 超轻量战斗状态追踪（所有 simulateBuild 主跑始终填充，issue 1955 Rule 4）。 */
  combatTrace?: CombatTimelineTrace;
  /** 中前期多 TC 纵深三层账本追踪（仅启用 horizonSec 且 recordMacroTrace=true 时填充，issue 1955）。 */
  macroTrace?: MacroHorizonTrace;
  model: { version: string; assumptions: string[] };
}

export const MODEL_VERSION = 'm2-0.2';
export const ASSUMPTIONS = [
  '离散搬运与强交：采集民采满单趟携带量并走回投放点后整趟入库，不按连续滴灌提前入账；仅城镇中心周边食物（羊、野猪、鹿、农田）在点时代或造村民缺食物时允许强交，远端木、金、石、浆果与渔船严禁强交。',
  '农田实战校准：农田计入标准 3×3 田内走动、翻地换位与边缘回仓折损，并受农田建筑供给上限约束（通用无独轮约 6 人种田供 1 座城镇中心不断产）；按固定游戏数据规律近似，非客户端逐帧录屏统计。',
  '行军与引猪：新村民赴远端资源区、跨资源区转岗（按正交路径估算）与开局找羊均计真实移动耗时，在途零产出且跨资源转岗不结算未交仓余量；引野猪扣 1 名村民往返工时，推鹿默认由斥候完成、不扣村民工时。',
  '营地完工门控与距离：近/中/远预设与滑块同步缩放林、果、金、石、猪到城镇中心距离及营地回仓距离；伐木场、采矿营地、磨坊、大庄园、骡车（不含采果）与聚落完工前，对应采集民按回城镇中心远距交仓，完工后切回营地近距；未建多矿簇二维坐标与骡车完工后搬迁。',
  '资源边界与微操：经典模板默认资源点不耗尽（自定义规划器另计有限自然食物池与腐损），城镇中心下泛称肉类按牧羊速率计；不计建筑摆位与逐帧拉扯等微操耗时。',
  '建造时间：n 个村民同建一座建筑用时 = 建造时间 × 3 ÷ (n + 2)；没有指定建造者时借 1 名村民建造，建完回原任务。',
  '自动补房：人口余量 ≤ 2 且没有在建房子时，借 1 名村民（优先伐木者）盖房，木材够 25 才盖（开局文字只写「按需盖房」的部分）。',
  '升级时代须先建完前置建筑（.dat 时代科技前置：封建/城堡/帝王各需前一时代任两种建筑，或城堡/营垒），没建完就等待并记为卡点；第二、三座城镇中心建成后不额外产村民。',
  '文明加成只计采集速率、携带量、移速、费用、训练/研究/建造时间、起始资源、免费科技；团队加成默认不计。',
  '误差带：同一开局分别用近（2 格）和远（7 格）预设同步缩放未覆写资源点与营地回仓距离再跑两次，取早晚差值，前后不对称。',
];

const TICK = 0.1;
const MAX_T = 3600;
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
/** BO 任务 → eco 任务（采集速率/携带量） */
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
const r1 = (x: number) => Math.round(x * 10) / 10;

/** TC 闲置区间 → 卡点（严格大于阈值；纯函数，便于边界测试） */
export function idleAnomaly(from: number, to: number, cause: 'pop' | 'food' | 'other', threshold = 2): Anomaly | null {
  const sec = r1(to - from);
  if (!(sec > threshold + 1e-9)) return null;
  const why = cause === 'pop' ? '卡人口' : cause === 'food' ? '食物不足' : '等待';
  return { type: 'idle_tc', waitSec: sec, from: r1(from), to: r1(to), reasonZh: `城镇中心闲置 约 ${sec} 秒（${why}）` };
}

interface Pending {
  step: number;
  a: Action;
  /** 已付费 */
  paid?: boolean;
  done?: boolean;
  blockedSince?: number;
  short?: { res: Res; amount: number }[];
  /** 等前置建筑 */
  prereq?: boolean;
  missing?: string[];
  siteBlockedSince?: number;
  siteIds?: number[];
  /** 实际开始研究/训练的时刻 */
  startedAt?: number;
  /** 付清、排进城镇中心研究队列的时刻与当时城镇中心在忙什么 */
  queuedAt?: number;
  queuedBusy?: 'vil' | 'research';
}
interface Construction {
  building: number;
  progress: number;
  bt: number;
  borrowed?: WorkerAgent;
  step: number;
  p?: Pending;
  auto?: boolean;
}

/** 单次模拟（固定参数）：返回每步时间与快照，不含误差带 */
/**
 * PR 127（Steve 口径 PR 评论 6195034241）：白名单（不支持）文明页面标「未计入」并按通用计，但直接调 simulateBuild 时
 * 仍保持 release/v0.7.0 的旧算法：不应用按类别（class:*）的费用/训练时间倍率、折后价按整数取整。
 * 已经完整支持的文明走当前算法（issue 197 葡萄牙、蜀、马里、瓦兰吉、鞑靼、玛雅已迁出）；其余按文明缓存（eco 对象 + 文明）。
 */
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

function runOnce(bo: BuildOrder, civ: string, eco: EcoData, ups: UpgradeData, P: SimParams, custom?: SimulateBuildCustom) {
  const m = baseMods();
  const legacy = legacyCiv(eco, civ);
  // 按 tech 整条判定（#43 Steve）：只要有一条效果是未实现或未分类，这个 tech 的效果一条都不应用，
  // 避免成对效果只生效一半（如鞑靼 704 只有羊 workRate ×0.637 生效，加成变成减益）
  const scope = simScope(eco, [bo], civ);
  const mechanism = civMechanism(civ);
  const fullCustom = custom && 'naturalFood' in custom ? custom : undefined;
  const customRuntime = fullCustom === undefined ? undefined : createCustomSimRuntime(fullCustom);
  const includeAgeClickPop = Boolean(fullCustom || (custom && 'includeAgeClickPop' in custom && custom.includeAgeClickPop));
  const mineCaps = custom && 'mineCaps' in custom ? custom.mineCaps : undefined;
  const doneTechs = new Set<number>(fullCustom?.initialCompletedTechs ?? []);
  const combatArmyBatches: {
    unitId: number;
    buildingId: number;
    startedAt: number;
    doneAt: number | null;
    source: 'order_step' | 'transition' | 'steady';
  }[] = [];
  const combatUnitUpgrades: CombatUnitUpgradeEvent[] = [];
  const combatTechDoneAt: Record<number, number> = {};
  for (const tid of fullCustom?.initialCompletedTechs ?? []) combatTechDoneAt[tid] = 0;
  const recordCombatTechDone = (id: number, at: number) => {
    if (combatTechDoneAt[id] === undefined) combatTechDoneAt[id] = r1(at);
  };
  const marketState = createSimMarketState();
  const builderMultiplier = mechanism.builderMultiplier?.(scope) ?? 1;
  const weiFamily = scope.weiRewards;
  const bengaliFamily = scope.bengaliRewards;
  const armenians = scope.armenians;
  const georgians = scope.georgians;
  m.farmNoWalk = !!civMechanism(civ).farmNoWalk?.(scope);
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((row) => row.source === 'team').length === 1;
  const rows = (eco.civEco[civ] ?? []).filter(
    (r) =>
      (P.team || r.source !== 'team') &&
      mechanismRowAllowed(r, scope, uniqueMayanTree) &&
      mechanismTeamRowAllowed(r, scope, uniqueMayanTeam) &&
      techAtomicOk(r, scope),
  );
  const freeByAge: Record<number, string[]> = {};
  let age = 1;
  let ageUpClickedMask = 0;
  let cachedFarmWood = -1;
  let cachedHouseBt = -1;
  let cachedVilCost: Stock | null = null;
  let cachedTcRate = 1;
  let tickSheepYieldMul = 1;
  let tickHuntYieldMul = 1;
  let tickBerriesYieldMul = 1;
  const costCache = new Map<string, Stock>();
  let workerPool: ReturnType<typeof createWorkerPool> | null = null;
  const resetRateCache = () => {
    workerPool?.invalidateCache();
    costCache.clear();
    cachedFarmWood = -1;
    cachedHouseBt = -1;
    cachedVilCost = null;
    cachedTcRate = m.tcRate['unit:' + TC_BY_AGE[age - 1]!] ?? 1;
    tickSheepYieldMul = m.sheepFoodMul * (m.mayanProductivity[ECO_TASK.sheep] ?? 1);
    tickHuntYieldMul = m.huntFoodMul * (m.mayanProductivity.hunt ?? 1);
    tickBerriesYieldMul = m.mayanProductivity.berries ?? 1;
  };
  const applyAge = () => {
    for (const r of rows)
      if (r.age === age && !mechanism.deferAgeTechs?.includes(r.tech ?? -1))
        applyEffects(
          m,
          r.effects.filter((e) => e.kind !== 'freeTech'),
          rowApplication(civ, r, scope, 'timeline', () => true),
        );
    resetRateCache();
    void freeByAge;
  };
  applyAge();
  const buildingTime = (id: number, fallback = 0) => {
    const special = mechanism.buildingTime?.(scope, eco, m, id, age, fallback);
    if (special !== undefined) return special;
    if (customRuntime && fullCustom?.useConstructionTcTime && id === 109)
      return (fullCustom.constructionTcBuildTime ?? fallback) * (m.timeMul['unit:621'] ?? m.timeMul['unit:109'] ?? 1);
    return (eco.buildings[id]?.buildTime ?? fallback) * (m.timeMul['unit:' + id] ?? 1);
  };
  // res 0–3 的黑暗时代条目：若同一文明对该资源也有 res 91–94 条目（波斯、图皮、阿兹特克、西西里），两者是同一加成的两种写法，只算一次；
  // 否则（埃塞俄比亚、德拉威「开局及每次升级时代」）开局直接发放
  const startRes = new Set(
    rows.flatMap((r) => r.effects.filter((e) => e.kind === 'res' && e.res !== undefined && RES_START[e.res]).map((e) => RES_START[e.res!]!)),
  );
  for (const r of Object.keys(m.grant) as Res[]) if (!startRes.has(r)) m.start[r] += m.grant[r];
  m.grant = { food: 0, wood: 0, gold: 0, stone: 0 };
  const mineTracker =
    mineCaps !== undefined ? createMineExtractionTracker(mineCaps, bo.steps.length, { gold: m.start.gold - 100, stone: m.start.stone - 200 }) : null;
  // 自动免费科技在 eco 里只留名称（研究时间设为 0 的条目收成 freeTech），效果在到达所需时代时自动生效一次。
  // 只免单项资源的科技保留为 techCost，由普通研究动作收费并应用效果（issue 393）。
  const freeNames = new Set(rows.flatMap((r) => r.effects.filter((e) => e.kind === 'freeTech').map((e) => (e.techName ?? '').toLowerCase())));
  const freeChemistry = freeNames.has(((eco.techs[47] as { en?: string } | undefined)?.en ?? 'chemistry').toLowerCase());
  const freeIds = new Set<number>();
  for (const [id, et] of Object.entries(eco.ecoTechs)) {
    const row = et as { en?: string; name?: string };
    const names = [row.en, row.name].filter((n): n is string => !!n).map((n) => n.toLowerCase());
    if (names.some((n) => freeNames.has(n))) freeIds.add(Number(id));
  }
  // 法兰克磨坊科技开局会再点一次研究。费用按 0，已经随时代生效的效果不再套第二遍。
  // 其他文明的真正免费科技保持既有研究动作处理，不在本次费用导出修复中扩展。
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
  const wantLedger = hasHarassment || requestedLedgerAt !== undefined || Boolean(custom?.captureLedger);
  const ledger = wantLedger ? createSimResourceLedger(stock) : null;
  const alloc = Object.fromEntries(ALLOC_KEYS.map((t) => [t, 0])) as Record<Task, number>;
  const sd = resolveSiteDistances(P.walkTiles, P.siteDistances);
  const villagerSpeed = () => eco.villager.speed * m.speed;
  const pool = createWorkerPool(alloc, sd, villagerSpeed(), ledger ? (res, amt) => ledger.onNonHarassmentDiscard(res, amt) : undefined);
  workerPool = pool;
  let idleVils = 0;
  // 新村民任务队列
  const queue: Task[] = [];
  for (const st of bo.steps) for (const a of st.actions) if (a.type === 'gather' && !a.from) for (let i = 0; i < a.count; i++) queue.push(a.task);
  let born = 0;
  let paidVils = 0;
  let bonusVils = 0;
  let steadyObserverVils = 0;
  const assign = (at = 0) => {
    const t = queue.shift();
    if (t) pool.spawn(t, at, villagerSpeed());
    else idleVils++;
    born++;
    if (customRuntime) pool.markScheduleDirty();
    return t ?? null;
  };
  const assignObserver = () => {
    born++;
    if (customRuntime) pool.markScheduleDirty();
    steadyObserverVils++;
  };
  const startVils = mechanism.startingVillagers?.(scope) ?? 3;
  const wantMacroTrace = Boolean(fullCustom?.recordMacroTrace && fullCustom?.horizonSec !== undefined);
  const macroLedger = wantMacroTrace ? createMacroLedgerRecorder({ horizonSec: fullCustom!.horizonSec!, startVillagers: startVils }) : null;
  for (let i = 0; i < startVils; i++) assign(0);
  const tcPopulation = mechanism.townCenterPopulation?.(scope) ?? 5;
  let popCap = Math.min(200, tcPopulation + m.popBonus);
  let fishingShips = 0;
  let military = 1; // 侦察骑兵
  let tcBuiltCount = 1;
  const built = new Map<number, number>([[TC, 1]]); // building id → 数量
  const constructions: Construction[] = [];
  const buildingsDone: { building: number; at: number }[] = [];
  // Reviewed starting buildings are already complete; they consume no stock, worker, TC time or population.
  for (const building of mechanism.startingBuildings?.(scope) ?? []) {
    built.set(building, (built.get(building) ?? 0) + 1);
    if (building === TC) tcBuiltCount++;
    buildingsDone.push({ building, at: 0 });
  }
  /** 每座房子（含自动补房）付木开工的时刻，#42 匈奴对比「省下的木头」用 */
  const housePaidAt: number[] = [];
  const unitQueues = new Map<number, { p: Pending; left: number; unit: number; transitionIndex?: number }[]>(); // 训练建筑 → 队列
  const unitBusy = new Map<
    number,
    {
      job: {
        p?: Pending;
        left: number;
        unit: number;
        transitionIndex?: number;
        startedAt?: number;
        combatBatch?: (typeof combatArmyBatches)[number];
      };
      left: number;
    }
  >(); // (building * 1024 + slot) -> 当前单位剩余时间
  // TC
  let tcState: { kind: 'vil' | 'research'; left: number; p?: Pending; age?: number; tech?: number } | null = null;
  const tcResearch: Pending[] = [];
  const villagerEvents: VillagerEvent[] = [];
  const bonusVillagerEvents: BonusVillagerEvent[] = [];
  const completedResearch = new Set<number>();
  const rewardedWei = new Set<number>();
  const rewardedBengalis = new Set<number>();
  const appliedArmenianResearch = new Set<number>();
  let drainPaidBirth = false;
  let villagerStartedAt = 0;
  let tcIdleFrom: number | null = null;
  let tcIdleCause: 'pop' | 'food' | 'other' = 'other';
  let tcIdleTotal = 0;
  const idleList: { from: number; to: number; cause: 'pop' | 'food' | 'other'; step: number }[] = [];
  // 步骤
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
  const snap: (Omit<TimelineStep, 'errSec' | 'anomalies' | 'index' | 'vils' | 'action' | 'entity' | 'startAt' | 'doneAt'> | null)[] = Array(nSteps).fill(null);
  const stepAnoms: Anomaly[][] = bo.steps.map(() => []);
  const stepPending: Pending[][] = bo.steps.map(() => []);
  const payQ: Pending[] = [];
  /** 每步第一项训练/建造实际付的费用（#42 哥特民兵 42.5 显示用） */
  const stepCost: (Stock | undefined)[] = Array(nSteps).fill(undefined);
  let nextStep = 0;
  const finalVils = Math.max(...bo.steps.map((s) => s.vils));
  const clickVils = (a: number) => bo.steps.find((s) => s.actions.some((x) => x.type === 'ageUp' && x.age === a))?.vils;
  const ageUps: { age: number; clickAt: number; reachAt: number; clickVils?: number; clickPop?: number }[] = [];
  let researching = false; // 时代研究中（不产村民）

  const RES_LIST: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
  const RES_NAME: Record<Res, string> = { food: 'Food', wood: 'Wood', gold: 'Gold', stone: 'Stone' };
  const costOf = (kind: 'unit' | 'building' | 'tech' | 'up', id: number): Stock => {
    const cacheKey = kind + ':' + id;
    const cached = costCache.get(cacheKey);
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
    const out: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
    for (const [k, v] of Object.entries(c)) out[RES_OF[k]!] = v ?? 0;
    if (kind === 'tech') {
      if (frankMillFree && freeIds.has(id)) {
        const zero: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
        costCache.set(cacheKey, zero);
        return zero;
      }
      const tm = m.techCost[id] ?? {};
      const applyAll = mechanism.techCostRule?.('tech', id, scope)?.applyTechCostAll ?? true;
      for (let ri = 0; ri < 4; ri++) {
        const r = RES_LIST[ri]!;
        out[r] = Math.max(0, Math.round(applyMod(applyMod(out[r] * (applyAll ? m.techCostAll : 1), tm.all), tm[r])));
      }
      costCache.set(cacheKey, out);
      return out;
    }
    // Chinese ordinary technologies include unit upgrades; advancing Age is excluded above.
    if (kind === 'up' && mechanism.techCostRule?.('up', id, scope)?.applyTechCostAll) {
      for (let ri = 0; ri < 4; ri++) {
        const r = RES_LIST[ri]!;
        out[r] = Math.max(0, Math.round(out[r] * m.techCostAll));
      }
      costCache.set(cacheKey, out);
      return out;
    }
    const add = kind !== 'up' ? m.costAdd['unit:' + id] : undefined;
    // 单位折扣：按单位 id 与按类别（哥特步兵 class:6，#42）两种写法相乘。
    // 计入哪些组、乘完怎么取整，与 PK 共用 costPolicy；这里只保留逐步累加的 adapter。
    const cls = !legacy && kind === 'unit' && eco.units[id]?.class !== undefined ? m.costMul['class:' + eco.units[id]!.class] : undefined;
    const mul = m.costMul['unit:' + id];
    const civFactors = kind === 'unit' && !legacy ? civDiscountFactors(id, civ, age) : undefined;
    const buildingWood = kind === 'building' ? m.buildingWoodCost[eco.buildings[id]?.class ?? -1] : undefined;
    const mayanWall = kind === 'building' ? m.mayanWallCost[eco.buildings[id]?.class ?? -1] : undefined;
    const multiply = kind !== 'up' && Boolean(mul || cls || buildingWood !== undefined || mayanWall !== undefined);
    for (let ri = 0; ri < 4; ri++) {
      const r = RES_LIST[ri]!;
      let factor: number | undefined;
      if (multiply) {
        if (r === 'wood' && buildingWood !== undefined) {
          const raw = (mul?.all ?? 1) * (mul?.[r] ?? 1) * (cls?.all ?? 1) * (cls?.[r] ?? 1);
          // 与effects_build.py累计tiers的6位规范一致；仅新马里建筑木费，保留原half-price及其它文明路径。
          factor = Math.round(raw * buildingWood * 1e6) / 1e6;
        } else factor = (mul?.all ?? 1) * (mul?.[r] ?? 1) * (cls?.all ?? 1) * (cls?.[r] ?? 1) * (mayanWall ?? 1);
      }
      const decision = civFactors?.[RES_NAME[r]!];
      // 只改写已经从 eco 乘上的倍率。没有这条效果时不从折扣表补回去，否则「去掉该加成」的对照会失效。
      if (decision && factor !== undefined && !(decision.factor === 1 && decision.accumulated === 1)) factor = alignAggregatedFactor(factor, decision);
      const extra = add?.[r];
      out[r] = applyAggregatedResource(out[r], { ...(extra !== undefined ? { add: extra } : {}), ...(factor !== undefined ? { factor } : {}) }, legacy);
    }
    costCache.set(cacheKey, out);
    return out;
  };
  /** 科技研究时间：.dat 原值经文明修正（set 为绝对秒数，如哥特织布机 1 s；mul 为倍率，如马来升时代 ×0.6） */
  const techTimeOf = (tech: number) => Math.max(0, applyMod(eco.techs[tech]?.researchTime ?? 0, m.techTime[tech]));
  const afford = (c: Stock) => stock.food + 1e-9 >= c.food && stock.wood + 1e-9 >= c.wood && stock.gold + 1e-9 >= c.gold && stock.stone + 1e-9 >= c.stone;
  const pay = (c: Stock, spendKind: 'eco' | 'military' | 'secondary_camp' = 'eco') => {
    stock.food -= c.food;
    stock.wood -= c.wood;
    stock.gold -= c.gold;
    stock.stone -= c.stone;
    ledger?.onSpend(c, spendKind === 'secondary_camp');
    if (macroLedger) {
      if (spendKind === 'eco') macroLedger.addSpentEco(c, tickNow);
      else if (spendKind === 'military') macroLedger.addSpentMilitary(c);
    }
  };
  const popUsed = () => born + military;
  const extraPendingVillagers = () => {
    let n = 0;
    for (const x of unitBusy.values()) if (x.job.unit === VILLAGER_UNIT_ID) n++;
    return n;
  };
  const assignDynamicWorker = (at: number, farmWood: number): Task => {
    let pendingFarms = 0;
    let borrowedFarmBuilders = 0;
    for (let i = 0; i < constructions.length; i++) {
      const c = constructions[i]!;
      if (c.building === 50) {
        pendingFarms++;
        if (c.borrowed?.taskIdx === TASK_INDEX.farm) borrowedFarmBuilders++;
      }
    }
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
    born++;
    if (customRuntime) pool.markScheduleDirty();
    return task;
  };
  const activeStep = () => Math.max(0, Math.min(nextStep - 1, nSteps - 1));
  const completeResearch = (p: Pending, t: number) => {
    if (p.a.type !== 'research') return;
    if ((armenians || georgians) && completedResearch.has(p.a.tech)) return;
    doneTechs.add(p.a.tech);
    recordCombatTechDone(p.a.tech, t);
    applyEcoTech(p.a.tech, false, t);
    if (p.a.tech === 506 && civ === 'Hindustanis' && eco.civEcoTechs?.[506]) {
      applyEffects(
        m,
        eco.civEcoTechs[506].effects.filter((e) => e.kind === 'attr' && e.target === 'task:gold'),
      );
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
    const useDynamic = Boolean(
      fullCustom?.dynamicPool && customRuntime?.isSteadyObserving() && (fullCustom.horizonSec === undefined || t <= fullCustom.horizonSec + 1e-9),
    );
    for (const reward of weiRewardsForCompletedResearch(weiFamily, completedResearch, age, built.get(TC) ?? 0, rewardedWei)) {
      const tasks = Array.from({ length: reward.count }, () =>
        useDynamic && (queue.length === 0 || born >= finalVils) ? assignDynamicWorker(t, costOf('building', 50).wood) : assign(t),
      );
      bonusVils += reward.count;
      rewardedWei.add(reward.tech);
      bonusVillagerEvents.push({
        at: r1(t),
        tech: reward.tech,
        trigger: reward.trigger,
        count: reward.count,
        step: p.step,
        pop: { used: popUsed(), cap: popCap },
        task: tasks.every((task) => task === tasks[0]) ? tasks[0]! : 'mixed',
      });
      // Only a grant that reaches the final goal can make the old step exit discard an already-paid job.
      if (born >= finalVils && tcState?.kind === 'vil') drainPaidBirth = true;
    }
  };

  const completeBengaliAge = (p: Pending, t: number) => {
    if (p.a.type !== 'ageUp') return;
    const useDynamic = Boolean(
      fullCustom?.dynamicPool &&
      (customRuntime?.isSteadyObserving() || p.a.age >= fullCustom.targetAge) &&
      (fullCustom.horizonSec === undefined || t <= fullCustom.horizonSec + 1e-9),
    );
    for (const reward of bengaliRewardsForReachedAge(bengaliFamily ?? null, p.a.age, built.get(TC) ?? 0, rewardedBengalis)) {
      const tasks = Array.from({ length: reward.count }, () =>
        useDynamic && (queue.length === 0 || born >= finalVils) ? assignDynamicWorker(t, costOf('building', 50).wood) : assign(t),
      );
      bonusVils += reward.count;
      rewardedBengalis.add(reward.tech);
      bonusVillagerEvents.push({
        at: r1(t),
        tech: reward.tech,
        trigger: reward.trigger,
        count: reward.count,
        step: p.step,
        pop: { used: popUsed(), cap: popCap },
        task: tasks.every((task) => task === tasks[0]) ? tasks[0]! : 'mixed',
      });
    }
  };

  let harassmentRt: ReturnType<typeof createHarassmentRuntime> | null = null;
  const computeTaskPhysics = (task: Task): TaskPhysicsEntry => {
    const et = ECO_TASK[task];
    const base = eco.villager.tasks[et]!;
    // 猎物倍率（res 268）只作用于狩猎：每次采集动作入账 ×倍率，等效于 workRate ×倍率
    const wr =
      base.workRate *
      (m.rate[et] ?? 1) *
      (m.rate.villager ?? 1) *
      (et === 'hunt' ? m.huntFoodMul : 1) *
      (et === 'sheep' ? m.sheepFoodMul : 1) *
      (m.mayanProductivity[et] ?? 1);
    const carry = base.carry * (m.carry[et] ?? 1) * (m.carry.villager ?? 1) + (m.carry['add:' + et] ?? 0) + (m.carry['add:villager'] ?? 0);
    const spd = villagerSpeed();
    if (task === 'farm') {
      const rawTrip = calibratedFarmTrip({
        workRate: wr,
        carry,
        speed: spd,
        nearTiles: P.nearTiles,
        farmNoWalk: m.farmNoWalk,
        supplyCap: Number.POSITIVE_INFINITY,
      });
      const effRate = mechanismFarmRate(scope, 'farm', rawTrip.rawRate);
      const cycleSec = effRate > 1e-9 ? carry / effRate : 0;
      const gatherSec = Math.max(1e-9, cycleSec - 2 * rawTrip.dropSec);
      const fillRate = effRate > 1e-9 ? (m.farmNoWalk ? effRate : carry / gatherSec) : 0;
      return { fillRate, carryCap: carry, dropSec: rawTrip.dropSec, directDeposit: m.farmNoWalk };
    }
    const dTiles =
      task === 'gold' && harassmentRt?.isSecondaryGoldActive()
        ? harassmentRt.isSecondaryGoldCampCompleted()
          ? P.walkTiles
          : harassmentRt.secondaryGoldToTcTiles()
        : dropOffWalkTiles(task, built, P.walkTiles, P.nearTiles, sd, m.farmNoWalk);
    const dropSec = spd > 1e-9 ? dTiles / spd : 0;
    return { fillRate: wr, carryCap: carry, dropSec, directDeposit: false };
  };
  const depositResource = (task: Task, res: Res, amount: number, insideGoldPart?: number) => {
    const depBonus = 1 + (m.depositBonus[res] ?? 0);
    const netAmount = amount * depBonus;
    stock[res] += netAmount;
    if (ledger) ledger.onDeposit(res, netAmount);
    macroLedger?.onDeposit(res, netAmount);
    if ((mineTracker || harassmentRt) && (task === 'gold' || task === 'stone') && task === res) {
      const mayanMul = m.mayanProductivity[res] ?? 1;
      if (res === 'gold' && insideGoldPart !== undefined) {
        const clampedInside = Math.min(amount, Math.max(0, insideGoldPart));
        const outsideRaw = Math.max(0, amount - clampedInside);
        if (mineTracker && clampedInside > 1e-9) {
          const insideGross = mayanMul > 1e-9 ? clampedInside / mayanMul : clampedInside;
          const allStepsDone = nextStep >= nSteps && completedStepsCount === nSteps;
          const inSteadyTail = Boolean(customRuntime && allStepsDone);
          mineTracker.record('gold', insideGross, clampedInside * depBonus, tickNow, inSteadyTail ? null : activeStep(), inSteadyTail);
        }
        if (harassmentRt && outsideRaw > 1e-9) {
          const outsideGross = mayanMul > 1e-9 ? outsideRaw / mayanMul : outsideRaw;
          harassmentRt.recordOutsideThirdGold(outsideGross, outsideRaw * depBonus);
        }
      } else if (mineTracker) {
        const grossDelta = mayanMul > 1e-9 ? amount / mayanMul : amount;
        const allStepsDone = nextStep >= nSteps && completedStepsCount === nSteps;
        const inSteadyTail = Boolean(customRuntime && allStepsDone);
        mineTracker.record(res, grossDelta, netAmount, tickNow, inSteadyTail ? null : activeStep(), inSteadyTail);
      }
    }
    if (m.foragerWood !== 0 || m.foragerFood !== 0 || m.lumberFood !== 0 || m.varangianGold !== 0 || scope.poles) {
      for (let si = 0; si < SPECIAL_INCOME.length; si++) {
        const rule = SPECIAL_INCOME[si]!;
        const extra = rule.income?.(m, ECO_TASK[task], amount, scope);
        if (!extra) continue;
        for (const [extraRes, value] of Object.entries(extra) as [SpecialRes, number][]) {
          stock[extraRes] += value;
          ledger?.onDeposit(extraRes, value);
          macroLedger?.onDeposit(extraRes, value);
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
      getSettlementPopBonus: () => mechanism.buildingPopulation?.(scope, 2556) ?? 0,
      afford,
      pay: (cost) => pay(cost, 'secondary_camp'),
      onCampBuildingBuilt: (id, popAdded) => {
        built.set(id, (built.get(id) ?? 0) + 1);
        buildingsDone.push({ building: id, at: r1(tickNow + TICK) });
        if (popAdded > 0) popCap = Math.min(200, popCap + popAdded);
      },
      onDeposit: depositResource,
      lockedOriginCount: customRuntime ? (task) => customRuntime.lockedOriginCount(task) : undefined,
    });
  }
  const canPayWithForceDrop = (c: Stock, allowForceDrop: boolean): boolean => {
    if (afford(c)) return true;
    if (!allowForceDrop || !(c.food > 0)) return false;
    if (stock.wood + 1e-9 < c.wood || stock.gold + 1e-9 < c.gold || stock.stone + 1e-9 < c.stone) return false;
    pool.ensureCache(computeTaskPhysics);
    return pool.tryForceDropFood(c, stock, m.depositBonus.food ?? 0, depositResource);
  };
  const actionCost = (a: Action): Stock => {
    if (a.type === 'build') {
      const c = costOf('building', a.building);
      const n = a.count ?? 1;
      return { food: c.food * n, wood: c.wood * n, gold: c.gold * n, stone: c.stone * n };
    }
    if (a.type === 'train') return costOf('unit', a.unit);
    if (a.type === 'research') return costOf('tech', a.tech);
    if (a.type === 'upgrade') return costOf('up', a.unit);
    if (a.type === 'ageUp') return costOf('tech', 100 + a.age - 1);
    return { food: 0, wood: 0, gold: 0, stone: 0 };
  };
  const finish = (p: Pending, t: number) => {
    p.done = true;
    const s = p.step;
    if (stepPending[s]!.every((x) => x.done) && startAt[s] !== null && doneAt[s] === null) markStepDone(s, t);
  };
  const startStep = (i: number, t: number) => {
    const st = bo.steps[i]!;
    // 到达新时代后放行的步骤在下一个模拟 tick 才开始；这 0.1 秒是步长造成的，记成到达时刻，
    // 否则摘要「9:44 到达」和紧接的步骤行「9:45」会对不上（Reid/Steve #53）。只改记录值，不改模拟进程。
    const reached = ageUps.find((x) => x.reachAt > 0 && t - x.reachAt > 1e-9 && t - x.reachAt <= TICK + 1e-9);
    startAt[i] = reached ? reached.reachAt : r1(t);
    pool.ensureCache(computeTaskPhysics);
    for (const a of st.actions) {
      if (a.type === 'gather') {
        if (a.from) {
          const fromPool: Task[] = a.from === 'hunt' ? ['hunt', 'sheep', 'boar', 'deer'] : [a.from];
          pool.transfer(fromPool, a.task, a.count, t, villagerSpeed(), customRuntime?.releaseFarmPlot);
        }
        continue;
      }
      if (a.type === 'lure') {
        if (a.target === 'boar') pool.startLureBoar(villagerSpeed());
        continue;
      }
      if (a.type === 'train') {
        for (let k = 0; k < (a.count ?? 1); k++) {
          const p: Pending = { step: i, a: { ...a, count: 1 } };
          stepPending[i]!.push(p);
          payQ.push(p);
        }
        continue;
      }
      const p: Pending = { step: i, a };
      stepPending[i]!.push(p);
      payQ.push(p);
    }
    snap[i] = {
      stock: { food: Math.floor(stock.food), wood: Math.floor(stock.wood), gold: Math.floor(stock.gold), stone: Math.floor(stock.stone) },
      pop: { used: popUsed(), cap: popCap },
      villagers: {
        food: FOOD.reduce((s, k) => s + alloc[k], 0),
        wood: alloc.wood,
        gold: alloc.gold,
        stone: alloc.stone,
        build: alloc.build + (customRuntime?.lockedBuilderCount() ?? 0),
        idle: idleVils,
      },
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
        queued: (b: number, unit: number) => {
          const q = unitQueues.get(b);
          if (!q || q.length === 0) return false;
          for (let i = 0; i < q.length; i++) if (q[i]!.unit === unit) return true;
          return false;
        },
        paying: (unit: number) => {
          for (let i = 0; i < payQ.length; i++) {
            const a = payQ[i]!.a;
            if (a.type === 'train' && a.unit === unit) return true;
          }
          return false;
        },
        start: (unit: number, b: number, slot: number) => {
          const c = costOf('unit', unit);
          const pendingVils = steadySlotDriver!.horizonActive || unit === VILLAGER_UNIT_ID ? steadySlotDriver!.tcVilBusy + extraPendingVillagers() : 0;
          if (popUsed() + pendingVils + 1 > popCap || !canPayWithForceDrop(c, unit === VILLAGER_UNIT_ID)) return null;
          pay(c, macroLedger ? classifySpendCategory('unit', unit, eco) : 'eco');
          if (unit !== VILLAGER_UNIT_ID) military++;
          const u = eco.units[unit]!;
          const clsT = !legacy && u.class !== undefined ? (m.timeMul['class:' + u.class] ?? 1) : 1;
          const trainBase = u.timeAt?.[String(b)] ?? u.trainTime;
          const unitT = m.timeMul['unit:' + unit] ?? 1;
          const workRate = b === TC ? (m.tcRate['unit:' + TC_BY_AGE[age - 1]!] ?? 1) : (m.rate['unit:' + b] ?? 1);
          const left = trainingCycle(trainBase, [
            { kind: 'train', op: 'mul', v: unitT },
            { kind: 'train', op: 'mul', v: clsT },
            { kind: 'work', op: 'mul', v: workRate },
          ]).cycle;
          const startedAt = r1(steadySlotDriver!.at);
          let combatBatch: (typeof combatArmyBatches)[number] | undefined;
          if (unit !== VILLAGER_UNIT_ID) {
            combatBatch = { unitId: unit, buildingId: b, startedAt, doneAt: null, source: 'steady' };
            combatArmyBatches.push(combatBatch);
          }
          unitBusy.set(b * 1024 + slot, { job: { left: 1, unit, startedAt, ...(combatBatch ? { combatBatch } : {}) }, left });
          return left;
        },
      }
    : null;

  const clickVilsByAge: Record<number, number | undefined> = { 2: clickVils(2), 3: clickVils(3), 4: clickVils(4) };
  const PHASE_AGE: Record<'feudal' | 'castle' | 'imperial', number> = { feudal: 2, castle: 3, imperial: 4 };
  const drawNaturalInput = {
    task: 'sheep' as Task,
    want: 0,
    yieldMul: 1,
    sheepYieldMul: 1,
    huntYieldMul: 1,
    born: 0,
    built,
    at: 0,
  };
  const workerFoodDraw: WorkerFoodDraw | undefined = customRuntime
    ? {
        drawNatural: (task, want) => {
          drawNaturalInput.task = task;
          drawNaturalInput.want = want;
          drawNaturalInput.yieldMul =
            task === 'sheep' || task === 'hunt'
              ? tickSheepYieldMul
              : task === 'boar' || task === 'deer'
                ? tickHuntYieldMul
                : task === 'berries'
                  ? tickBerriesYieldMul
                  : 1;
          drawNaturalInput.sheepYieldMul = tickSheepYieldMul;
          drawNaturalInput.huntYieldMul = tickHuntYieldMul;
          drawNaturalInput.born = born;
          drawNaturalInput.at = tickNow;
          return customRuntime.drawWorkerNaturalFood(drawNaturalInput);
        },
        drawNaturalIdx: (ti, want) => {
          const yieldMul = ti === 0 || ti === 3 ? tickSheepYieldMul : ti === 4 ? tickBerriesYieldMul : tickHuntYieldMul;
          return customRuntime.drawWorkerNaturalFoodByIdx(ti, want, yieldMul, tickSheepYieldMul, tickHuntYieldMul, born, built, tickNow);
        },
        naturalReachable: (ti) => {
          const yieldMul = ti === 0 || ti === 3 ? tickSheepYieldMul : ti === 4 ? tickBerriesYieldMul : tickHuntYieldMul;
          return customRuntime.naturalReachable(ti, yieldMul, tickSheepYieldMul, tickHuntYieldMul, born, built);
        },
        drawFarm: (workerId, want) => customRuntime.drawWorkerFarmFood(workerId, want),
        farmRemaining: (workerId) => customRuntime.farmRemaining(workerId),
        releaseFarmPlot: (workerId) => customRuntime.releaseFarmPlot(workerId),
      }
    : undefined;
  const trainingBuildings = new Set<number>();
  const depositFishingShip = (amount: number) => {
    const shipFoodNet = amount * (1 + (m.depositBonus.food ?? 0));
    stock.food += shipFoodNet;
    ledger?.onDeposit('food', shipFoodNet);
    macroLedger?.onDeposit('food', shipFoodNet);
    const shipGold = VARANGIAN_INCOME?.income?.(m, 'fish', amount, scope)?.gold ?? 0;
    if (shipGold) {
      stock.gold += shipGold;
      ledger?.onDeposit('gold', shipGold);
      macroLedger?.onDeposit('gold', shipGold);
      if (mineTracker && shipGold > 0) mineTracker.addVarangianGold(shipGold);
    }
  };
  let ledgerAtRequestedSec: HarassmentLedgerSnapshot | undefined =
    ledger && requestedLedgerAt !== undefined && requestedLedgerAt <= 1e-9 ? ledger.snapshot(0, stock, pool.sumCarriedByRes()) : undefined;
  const useDynamicPool = Boolean(fullCustom?.dynamicPool && customRuntime);
  const horizonLimit = fullCustom?.horizonSec;
  let t: number;
  let timedOut = false;
  for (let tick = 0; ; tick++) {
    t = tick * TICK;
    tickNow = t;
    let didSimEvent = false;
    const horizonActive = useDynamicPool && customRuntime!.isSteadyObserving() && (horizonLimit === undefined || t <= horizonLimit + 1e-9);
    const multiTcOrdered = horizonActive || tcBuiltCount >= 2;
    // 1) 步骤推进
    while (nextStep < nSteps) {
      const st = bo.steps[nextStep]!;
      if (born < st.vils) break;
      if (st.phase && !st.phase.endsWith('-click')) {
        const need = PHASE_AGE[st.phase as 'feudal' | 'castle' | 'imperial'];
        if (age < need) break;
      }
      // 前一步的付费动作全部完成后才开始下一步（顺序执行）
      if (nextStep > 0) {
        const prev = stepPending[nextStep - 1]!;
        let hasUnpaid = false;
        for (let pi = 0; pi < prev.length; pi++) {
          if (!prev[pi]!.paid) {
            hasUnpaid = true;
            break;
          }
        }
        if (hasUnpaid) break;
      }
      startStep(nextStep, t);
      nextStep++;
      didSimEvent = true;
    }
    if (harassmentRt) harassmentRt.tickBeforeActions(t);
    if (customRuntime) {
      if (cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
      const woodBefore = stock.wood;
      const wokeFarm = customRuntime.tickFarms(alloc.farm, cachedFarmWood, stock, TICK, macroLedger ? (w) => macroLedger.noteFarmReseedWood(w, t) : undefined);
      if (wokeFarm) pool.markScheduleDirty();
      const reseedWood = woodBefore - stock.wood;
      if (ledger && reseedWood > 1e-9) ledger.onSpend({ food: 0, wood: reseedWood, gold: 0, stone: 0 });
    }
    // 2) 付费队列（按顺序，队首未付清则阻塞）
    const payQLenBefore = payQ.length;
    while (payQ.length) {
      const p = payQ[0]!;
      const a = p.a;
      if (a.type === 'marketTrade') {
        if (hasCompletedMarket(built)) {
          if (p.prereq) {
            const from = r1(p.blockedSince ?? t);
            const wait = r1(t - (p.blockedSince ?? t));
            if (wait > 1e-9)
              stepAnoms[p.step]!.push({
                type: 'prereq_wait',
                waitSec: wait,
                from,
                to: r1(t),
                missing: ['市场'],
                reasonZh: `等市场建成 约 ${wait} 秒`,
              });
            p.prereq = false;
            p.blockedSince = undefined;
            p.missing = undefined;
          }
          const mktBefore = ledger || macroLedger ? { ...stock } : null;
          const tradeRes = marketState.execute({
            step: p.step,
            at: t,
            resource: a.resource,
            direction: a.direction,
            lots: a.lots,
            civ,
            doneTechs,
            stock,
          });
          if (mktBefore) {
            const mktDelta: Stock = {
              food: stock.food - mktBefore.food,
              wood: stock.wood - mktBefore.wood,
              gold: stock.gold - mktBefore.gold,
              stone: stock.stone - mktBefore.stone,
            };
            ledger?.onMarketTrade(mktDelta);
            macroLedger?.onMarketTrade(mktDelta);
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
          p.paid = true;
          didSimEvent = true;
          payQ.shift();
          finish(p, t);
          continue;
        }
        if (constructions.some((c) => MARKET_BUILDING_IDS.has(c.building))) {
          p.prereq = true;
          p.blockedSince ??= t;
          p.missing = ['市场'];
          break;
        }
        const fail = marketState.recordMissingMarket({
          step: p.step,
          at: t,
          resource: a.resource,
          direction: a.direction,
          lots: a.lots,
          civ,
          doneTechs,
          stock,
        });
        stepAnoms[p.step]!.push({
          type: 'prereq_wait',
          waitSec: 0,
          from: r1(t),
          to: r1(t),
          missing: ['市场'],
          reasonZh: fail.reasonZh,
        });
        p.paid = true;
        didSimEvent = true;
        payQ.shift();
        finish(p, t);
        continue;
      }
      if (a.type === 'research' && (a.tech === 47 || a.tech === 15) && doneTechs.has(a.tech)) {
        p.paid = true;
        didSimEvent = true;
        p.startedAt = r1(t);
        payQ.shift();
        finish(p, t);
        continue;
      }
      if (a.type === 'research' && RESEARCH_SITE_GATE[a.tech] && !doneTechs.has(a.tech)) {
        const gate = RESEARCH_SITE_GATE[a.tech]!;
        if (gate.ids.some((id) => (built.get(id) ?? 0) > 0)) {
          if (p.siteBlockedSince !== undefined) {
            const wait = r1(t - p.siteBlockedSince);
            if (wait > 1e-9)
              stepAnoms[p.step]!.push({
                type: 'prereq_wait',
                from: r1(p.siteBlockedSince),
                to: r1(t),
                waitSec: wait,
                missing: [gate.label],
                researchSite: gate.label,
                reasonZh: `等${gate.label}建成 约 ${wait} 秒`,
              });
            p.siteBlockedSince = undefined;
          }
        } else if (constructions.some((c) => gate.ids.includes(c.building))) {
          p.siteBlockedSince ??= t;
          break;
        } else {
          stepAnoms[p.step]!.push({
            type: 'prereq_wait',
            waitSec: 0,
            from: r1(t),
            to: r1(t),
            missing: [gate.label],
            reasonZh: `未研究：流程中尚未建造${gate.label}`,
          });
          p.paid = true;
          payQ.shift();
          finish(p, t);
          continue;
        }
      }
      if ((armenians?.infrastructure || georgians?.infrastructure) && a.type === 'research') {
        if (completedResearch.has(a.tech)) {
          p.paid = true;
          p.done = true;
          payQ.shift();
          finish(p, t);
          continue;
        }
        const duplicate = constructions.some((construction) => construction.p?.a.type === 'research' && construction.p.a.tech === a.tech);
        if (duplicate) break;
        const sites = georgians?.infrastructure ? georgianResearchSites(georgians, a.tech) : armenianResearchSites(armenians, a.tech);
        if (sites && !sites.some((building) => (built.get(building) ?? 0) > 0)) {
          p.siteBlockedSince ??= t;
          p.siteIds = sites;
          break;
        }
        if (p.siteBlockedSince !== undefined) {
          const wait = r1(t - p.siteBlockedSince);
          const site = armenianSiteName(p.siteIds ?? []);
          if (wait > 0)
            stepAnoms[p.step]!.push({
              type: 'prereq_wait',
              from: r1(p.siteBlockedSince),
              to: r1(t),
              waitSec: wait,
              missing: [site],
              researchSite: site,
              reasonZh: `等${site}建成 约 ${wait} 秒`,
            });
          p.siteBlockedSince = undefined;
        }
      }
      if (a.type === 'build' && mechanism.buildingReady?.(scope, a.building, age, built) === false) break;
      // 638 exempts prerequisite buildings, not the actual research location.
      if (mechanism.researchSites && a.type === 'research') {
        const sites = mechanism.researchSites(eco, a.tech, scope);
        if (sites.some((site) => site > 0) && !sites.some((site) => (built.get(site) ?? 0) > 0)) break;
      }
      // 训练需要建筑、解锁科技/时代与人口检查
      if (a.type === 'train') {
        const at = customRuntime?.trainingSitesFor(a.unit) ?? eco.units[a.unit]?.at ?? [];
        const siteForUnlock = at.find((b) => (built.get(b) ?? 0) > 0) ?? at[0];
        const unlockTech = requiredTrainingUnlockTech(a.unit, siteForUnlock);
        if (unlockTech === 47) {
          const minAge = trainingUnitAge(civ, a.unit, 4);
          if (age < minAge) {
            const ageUpInFlight =
              (tcState?.kind === 'research' && tcState.p?.a.type === 'ageUp' && tcState.p.a.age >= minAge) ||
              tcResearch.some((q) => q.a.type === 'ageUp' && q.a.age >= minAge);
            if (ageUpInFlight) {
              p.prereq = true;
              p.blockedSince ??= t;
              p.missing = [minAge === 4 ? '帝王时代' : '城堡时代'];
              break;
            }
            stepAnoms[p.step]!.push({
              type: 'prereq_wait',
              waitSec: 0,
              from: r1(t),
              to: r1(t),
              reasonZh: minAge === 4 ? '需到达帝王时代后方可训练' : '需到达城堡时代后方可训练',
            });
            p.paid = true;
            payQ.shift();
            finish(p, t);
            continue;
          }
        }
        if (unlockTech !== undefined && !doneTechs.has(unlockTech)) {
          const unlockInFlight =
            constructions.some((c) => c.building === -unlockTech) ||
            (tcState?.kind === 'research' && tcState.p?.a.type === 'research' && tcState.p.a.tech === unlockTech) ||
            tcResearch.some((q) => q.a.type === 'research' && q.a.tech === unlockTech) ||
            (unlockTech === 47 &&
              freeChemistry &&
              ((tcState?.kind === 'research' && tcState.p?.a.type === 'ageUp' && tcState.p.a.age >= 4) ||
                tcResearch.some((q) => q.a.type === 'ageUp' && q.a.age >= 4)));
          const unlockLabel = unlockTech === 47 ? '化学' : unlockTech === 16 ? '无政府' : unlockTech === 483 ? '掠夺者' : '解锁科技';
          if (unlockInFlight) {
            p.prereq = true;
            p.blockedSince ??= t;
            p.missing = [unlockLabel];
            break;
          }
          stepAnoms[p.step]!.push({
            type: 'prereq_wait',
            waitSec: 0,
            from: r1(t),
            to: r1(t),
            missing: [unlockLabel],
            reasonZh: `未完成解锁科技：${unlockLabel}`,
          });
          p.paid = true;
          payQ.shift();
          finish(p, t);
          continue;
        }
        if (p.prereq) {
          const from = r1(p.blockedSince ?? t);
          const wait = r1(t - (p.blockedSince ?? t));
          if (wait > 1e-9)
            stepAnoms[p.step]!.push({
              type: 'prereq_wait',
              waitSec: wait,
              from,
              to: r1(t),
              missing: p.missing ?? [],
              reasonZh: `等${p.missing?.[0] ?? '解锁科技'} 约 ${wait} 秒`,
            });
          p.prereq = false;
          p.blockedSince = undefined;
          p.missing = undefined;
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
          // 记下开始等待时还没建完的前置建筑：优先列在建/排队中的，否则列全部未建
          const main = ageReqMain(eco.ageReq?.[String(a.age)]?.req);
          const lack = (main?.leaves ?? []).filter((l) => !l.b.some((b) => (built.get(b) ?? 0) > 0));
          const pending = lack.filter(
            (l) => constructions.some((c) => l.b.includes(c.building)) || payQ.some((q) => q.a.type === 'build' && l.b.includes(q.a.building)),
          );
          p.missing = (pending.length ? pending : lack).map((l) => l.zh);
        }
        break;
      }
      if (p.prereq) {
        // 前置建筑刚建完：等前置这段单独记一条卡点，之后若再等资源从此刻另算
        const from = r1(p.blockedSince ?? t);
        const wait = r1(t - (p.blockedSince ?? t));
        if (wait > 1e-9 && a.type === 'ageUp')
          stepAnoms[p.step]!.push({
            type: 'prereq_wait',
            waitSec: wait,
            from,
            to: r1(t),
            age: a.age,
            need: ageReqMain(eco.ageReq?.[String(a.age)]?.req)?.n ?? 2,
            missing: p.missing ?? [],
            reasonZh: `等前置建筑 约 ${wait} 秒`,
          });
        p.prereq = false;
        p.blockedSince = undefined;
      }
      const c = actionCost(a);
      if (!canPayWithForceDrop(c, a.type === 'ageUp')) {
        if (p.blockedSince === undefined) {
          p.blockedSince = t;
          p.short = (Object.keys(c) as Res[]).filter((r) => stock[r] < c[r]).map((r) => ({ res: r, amount: Math.ceil(c[r] - stock[r]) }));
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
      pay(c, spendKind);
      p.paid = true;
      if ((a.type === 'train' || a.type === 'build') && !stepCost[p.step]) stepCost[p.step] = c;
      payQ.shift();
      if (p.blockedSince !== undefined && t - p.blockedSince > 1e-9) {
        const from = r1(p.blockedSince);
        const wait = r1(t - p.blockedSince);
        if (p.short && p.short.length) {
          for (const s of p.short)
            stepAnoms[p.step]!.push({
              type: 'resource_short',
              resource: s.res,
              shortfall: s.amount,
              waitSec: wait,
              from,
              to: r1(t),
              reasonZh: `${ZH[s.res]}差 ${s.amount}（等待 约 ${wait} 秒）`,
            });
        } else stepAnoms[p.step]!.push({ type: 'pop_block', waitSec: wait, from, to: r1(t), reasonZh: `卡人口 等房子 约 ${wait} 秒` });
      }
      if (a.type === 'build') {
        const n = a.count ?? 1;
        const bt = buildingTime(a.building);
        if (a.building === TC) macroLedger?.noteExtraTcStart(t);
        customRuntime?.noteBuildPaid(a.building, t, p);
        const locked = customRuntime?.startBuild({
          pending: p,
          building: a.building,
          count: n,
          bt,
          alloc,
          at: t,
          ...(harassmentRt ? { availableForLock: pool.countAvailableForLock } : {}),
        }) as Construction[] | null | undefined;
        if (locked) {
          for (const item of locked) {
            const origins = customRuntime!.lockedOriginsOf(item);
            if (origins) pool.lockForConstruction(item, origins, customRuntime!.releaseFarmPlot);
          }
          constructions.push(...locked);
        } else for (let k = 0; k < n; k++) constructions.push({ building: a.building, progress: 0, bt, step: p.step, p });
        if (a.building === HOUSE_ID) for (let k = 0; k < n; k++) housePaidAt.push(r1(t));
      } else if (a.type === 'train') {
        military++;
        const sites = customRuntime?.trainingSitesFor(a.unit) ?? eco.units[a.unit]?.at ?? [];
        const at = sites.find((b) => (built.get(b) ?? 0) > 0)!;
        const transitionIndex = customRuntime?.noteTransitionQueued(a.unit, at, t);
        const q = unitQueues.get(at) ?? [];
        q.push({ p, left: 1, unit: a.unit, ...(transitionIndex !== undefined ? { transitionIndex } : {}) });
        unitQueues.set(at, q);
      } else if (a.type === 'research' || a.type === 'ageUp') {
        if (a.type === 'research' && eco.techs[a.tech]?.at !== TC) {
          // 非 TC 科技：在对应建筑研究（不占 TC）
          const time = techTimeOf(a.tech);
          p.startedAt = r1(t);
          constructions.push({ building: -a.tech, progress: 0, bt: time, step: p.step, p, borrowed: undefined });
        } else {
          p.queuedAt = t;
          p.queuedBusy = tcState?.kind === 'research' ? 'research' : 'vil';
          tcResearch.push(p);
        }
      } else if (a.type === 'upgrade') {
        p.startedAt = r1(t);
        constructions.push({ building: -100000 - a.unit, progress: 0, bt: ups[a.unit]?.[1] ?? 0, step: p.step, p });
      }
    }
    if (payQ.length !== payQLenBefore) didSimEvent = true;
    // 2b) 自动补房（纵深延展段支持并发 2 座与自动新建农田；Stage 1 与前段保持 100% 原逻辑）
    let houseBt = 0;
    if (customRuntime) {
      if (cachedHouseBt < 0) cachedHouseBt = buildingTime(HOUSE_ID, 25);
      houseBt = cachedHouseBt;
    }
    const autoHouseMargin = customRuntime ? customRuntime.autoHouseMargin(houseBt) : 2;
    if (horizonActive) {
      if (P.autoHouses && popCap < 200) {
        let activeAutoHouses = 0;
        for (let i = 0; i < constructions.length; i++) if (constructions[i]!.building === HOUSE_ID) activeAutoHouses++;
        const effectivePopPerMin = Math.max(customRuntime?.steadyPopPerMin() ?? 0, tcBuiltCount * 2.4);
        const maxConcurrentHouses = tcBuiltCount >= 2 || effectivePopPerMin >= 10 ? 2 : 1;
        const horizonHouseMargin = Math.max(autoHouseMargin, Math.ceil(effectivePopPerMin * ((houseBt || 25) / 60)) + 1);
        const pendingVils = (tcState?.kind === 'vil' ? 1 : 0) + extraPendingVillagers();
        while (activeAutoHouses < maxConcurrentHouses) {
          const pendingHousePop = activeAutoHouses * 5;
          if (popCap + pendingHousePop >= 200) break;
          if (popCap + pendingHousePop - (popUsed() + pendingVils) > horizonHouseMargin) break;
          const c = costOf('building', HOUSE_ID);
          if (!afford(c)) break;
          const wasConcurrent = activeAutoHouses >= 1;
          pay(c, 'eco');
          housePaidAt.push(r1(t));
          constructions.push({
            building: HOUSE_ID,
            progress: 0,
            bt: buildingTime(HOUSE_ID, 25),
            step: -1,
            auto: true,
          });
          macroLedger?.noteAutoHouseBuilt(wasConcurrent);
          didSimEvent = true;
          activeAutoHouses++;
        }
      }
      if (customRuntime) {
        if (cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
        const farmWood = cachedFarmWood;
        let pendingFarms = 0;
        let borrowedFarmBuilders = 0;
        for (let i = 0; i < constructions.length; i++) {
          const c = constructions[i]!;
          if (c.building === 50) {
            pendingFarms++;
            if (c.borrowed?.taskIdx === TASK_INDEX.farm) borrowedFarmBuilders++;
          }
        }
        const farmPlots = customRuntime.farmPlotCount();
        let deficit = alloc.farm + borrowedFarmBuilders - (farmPlots + pendingFarms);
        while (deficit > 0 && stock.wood + 1e-9 >= farmWood) {
          pay({ food: 0, wood: farmWood, gold: 0, stone: 0 }, 'eco');
          customRuntime.noteBuildPaid(50, t);
          constructions.push({
            building: 50,
            progress: 0,
            bt: buildingTime(50, 15),
            step: -1,
            auto: true,
          });
          macroLedger?.noteAutoFarmBuilt();
          didSimEvent = true;
          deficit--;
        }
      }
    } else if (P.autoHouses && popCap < 200 && popCap - popUsed() <= autoHouseMargin) {
      let buildingHouse = false;
      for (let ci = 0; ci < constructions.length; ci++) {
        if (constructions[ci]!.building === HOUSE_ID) {
          buildingHouse = true;
          break;
        }
      }
      if (!buildingHouse) {
        const c = costOf('building', HOUSE_ID);
        if (afford(c)) {
          pay(c, 'eco');
          housePaidAt.push(r1(t));
          constructions.push({
            building: HOUSE_ID,
            progress: 0,
            bt: buildingTime(HOUSE_ID, 25),
            step: -1,
            auto: true,
          });
          didSimEvent = true;
        }
      }
    }
    // 3) 建造 / 非 TC 研究
    if (constructions.length > 0) {
      const builders = alloc.build;
      let firstBuild = -1;
      for (let i = 0; i < constructions.length; i++) {
        const c = constructions[i]!;
        if (c.building > 0 && !c.auto) {
          firstBuild = i;
          break;
        }
      }
      for (let i = 0; i < constructions.length; i++) {
        const c = constructions[i]!;
        if (customRuntime?.isLockedConstruction(c)) {
          customRuntime.progressLocked(c, TICK, builderMultiplier);
        } else if (c.building > 0) {
          if (builders > 0 && !c.auto) {
            if (i !== firstBuild) continue; // 建造者依次建造
            c.progress += c.bt > 0 ? (TICK * (builders + 2) * builderMultiplier) / (3 * c.bt) : 1;
          } else {
            if (!c.borrowed) {
              const st = c.step >= 0 ? bo.steps[c.step]! : undefined;
              const g = (c.auto ? { task: (c.building === 50 ? 'farm' : 'wood') as Task } : st?.actions.find((x) => x.type === 'gather' && !x.from)) as
                { task: Task } | undefined;
              const borrowed = pool.borrow(g?.task, customRuntime?.releaseFarmPlot);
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
          const returned = customRuntime?.completeConstruction(c, t, alloc);
          if (returned) pool.releaseLocked(c, returned, t, villagerSpeed());
          built.set(c.building, (built.get(c.building) ?? 0) + 1);
          if (ALL_DROP_OFF_BUILDING_IDS.has(c.building)) pool.invalidateCache();
          if (c.building === 50 && customRuntime) pool.markScheduleDirty();
          if (!c.auto) buildingsDone.push({ building: c.building, at: r1(t) });
          if (c.building === HOUSE_ID) popCap = Math.min(200, popCap + 5);
          if (c.building === TC) {
            tcBuiltCount++;
            popCap = Math.min(200, popCap + tcPopulation);
          }
          const extraPopulation = (mechanism.buildingPopulation?.(scope, c.building) ?? 0) + (customRuntime?.extraPopulation(c.building) ?? 0);
          if (extraPopulation) popCap = Math.min(200, popCap + extraPopulation);
          if (c.p && !constructions.some((x) => x.p === c.p)) finish(c.p, t);
        } else if (c.p) {
          if (c.building > -100000 && c.p.a.type === 'research') completeResearch(c.p, t);
          else if (c.building <= -100000 && c.p.a.type === 'upgrade') {
            combatUnitUpgrades.push({ toUnitId: c.p.a.unit, doneAt: r1(t) });
          }
          stock.gold += m.techReward; // 西班牙：科技/单位升级完成时返金
          ledger?.onTechReward(m.techReward);
          if (mineTracker && m.techReward > 0) mineTracker.addSpanishTechGold(m.techReward);
          finish(c.p, t);
        }
      }
    }
    // 4 & 5) 训练建筑与多 TC 确定性调度（2-pass + 末段启动：多 TC/纵深态严格 slot 0 -> 1 -> 2 原子仲裁；单 TC 前段维持原序零回归）
    const passQueues = multiTcOrdered ? 1 : 0;
    for (let pass = 0; pass < 2; pass++) {
      if (pass === passQueues) {
        if (unitQueues.size > 0) {
          trainingBuildings.clear();
          for (const b of unitQueues.keys()) trainingBuildings.add(b);
          for (const key of unitBusy.keys()) trainingBuildings.add(Math.floor(key / 1024));
          for (const b of trainingBuildings) {
            const q = unitQueues.get(b);
            const count = built.get(b) ?? 0;
            const baseKey = b * 1024;
            for (let slot = 0; slot < count; slot++) {
              const key = baseKey + slot;
              let active = unitBusy.get(key);
              if (!active) {
                const job = q && q.length > 0 ? q.shift() : undefined;
                if (!job) continue;
                if (q && q.length === 0) unitQueues.delete(b);
                const u = eco.units[job.unit]!;
                const clsT = !legacy && u.class !== undefined ? (m.timeMul['class:' + u.class] ?? 1) : 1;
                const trainBase = u.timeAt?.[String(b)] ?? u.trainTime;
                const unitT = m.timeMul['unit:' + job.unit] ?? 1;
                const workRate = m.rate['unit:' + b] ?? 1;
                const startedAt = r1(t);
                let combatBatch: (typeof combatArmyBatches)[number] | undefined;
                if (job.unit !== VILLAGER_UNIT_ID) {
                  combatBatch = {
                    unitId: job.unit,
                    buildingId: b,
                    startedAt,
                    doneAt: null,
                    source: job.transitionIndex !== undefined ? 'transition' : 'order_step',
                  };
                  combatArmyBatches.push(combatBatch);
                }
                active = {
                  job: { ...job, startedAt, ...(combatBatch ? { combatBatch } : {}) },
                  left: trainingCycle(trainBase, [
                    { kind: 'train', op: 'mul', v: unitT },
                    { kind: 'train', op: 'mul', v: clsT },
                    { kind: 'work', op: 'mul', v: workRate },
                  ]).cycle,
                };
                unitBusy.set(key, active);
                if (job.transitionIndex !== undefined) customRuntime?.noteTransitionStarted(job.transitionIndex, t);
                else customRuntime?.slotStarted(b, slot, job.unit, t, 'explicit');
              }
              active.left -= TICK;
              if (active.left <= 1e-9) {
                didSimEvent = true;
                unitBusy.delete(key);
                if (active.job.combatBatch) active.job.combatBatch.doneAt = r1(t);
                if (active.job.transitionIndex !== undefined) customRuntime?.noteTransitionFinished(active.job.transitionIndex, t);
                else customRuntime?.slotFinished(b, slot, active.job.unit, t);
                if (active.job.unit === eco.fishingShip?.unit) {
                  fishingShips++;
                  pool.addFishingShip();
                }
                if (!active.job.p && active.job.unit === VILLAGER_UNIT_ID && customRuntime) {
                  paidVils++;
                  villagerEvents.push({ from: active.job.startedAt ?? r1(t), to: r1(t), step: activeStep(), tcSlot: slot });
                  if (horizonActive && (queue.length === 0 || born >= finalVils)) {
                    if (cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
                    assignDynamicWorker(t, cachedFarmWood);
                  } else if (customRuntime.isSteadyObserving() && born >= finalVils) assignObserver();
                  else assign(t);
                }
                if (active.job.p) finish(active.job.p, t);
              }
            }
          }
        } else if (unitBusy.size > 0) {
          for (const [key, active] of unitBusy) {
            active.left -= TICK;
            if (active.left <= 1e-9) {
              didSimEvent = true;
              unitBusy.delete(key);
              const b = Math.floor(key / 1024);
              const slot = key - b * 1024;
              if (active.job.combatBatch) active.job.combatBatch.doneAt = r1(t);
              if (active.job.transitionIndex !== undefined) customRuntime?.noteTransitionFinished(active.job.transitionIndex, t);
              else customRuntime?.slotFinished(b, slot, active.job.unit, t);
              if (active.job.unit === eco.fishingShip?.unit) {
                fishingShips++;
                pool.addFishingShip();
              }
              if (!active.job.p && active.job.unit === VILLAGER_UNIT_ID && customRuntime) {
                paidVils++;
                villagerEvents.push({ from: active.job.startedAt ?? r1(t), to: r1(t), step: activeStep(), tcSlot: slot });
                if (horizonActive && (queue.length === 0 || born >= finalVils)) {
                  if (cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
                  assignDynamicWorker(t, cachedFarmWood);
                } else if (customRuntime.isSteadyObserving() && born >= finalVils) assignObserver();
                else assign(t);
              }
              if (active.job.p) finish(active.job.p, t);
            }
          }
        }
        if (!multiTcOrdered && customRuntime && steadySlotDriver && customRuntime.isSteadyObserving()) {
          steadySlotDriver.at = t;
          steadySlotDriver.horizonActive = horizonActive;
          steadySlotDriver.tcVilBusy = tcState?.kind === 'vil' ? 1 : 0;
          customRuntime.fillSteadySlots(steadySlotDriver, 'all');
        }
      } else {
        if (tcState) {
          tcState.left -= TICK * cachedTcRate;
          if (tcState.left <= 1e-9) {
            didSimEvent = true;
            if (tcState.kind === 'vil') {
              paidVils++;
              const hasMultiTc = tcBuiltCount >= 2 || horizonLimit !== undefined;
              villagerEvents.push({ from: villagerStartedAt, to: r1(t), step: activeStep(), ...(hasMultiTc ? { tcSlot: 0 } : {}) });
              customRuntime?.slotFinished(109, 0, VILLAGER_UNIT_ID, t);
              if (horizonActive && (queue.length === 0 || born >= finalVils)) {
                if (cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
                assignDynamicWorker(t, cachedFarmWood);
              } else if (customRuntime?.isSteadyObserving() && born >= finalVils) assignObserver();
              else assign(t);
            } else if (tcState.p) {
              const a = tcState.p.a;
              if (a.type === 'ageUp') {
                age = a.age;
                researching = false;
                ageUps.find((x) => x.age === a.age)!.reachAt = r1(t);
                applyAge();
                // 西班牙：升级时代完成也返 20 金，由 323/324/326 的 res 3 −20（已在 grant 里）抵消，净 0
                stock.gold += m.techReward;
                ledger?.onTechReward(m.techReward);
                for (const r of Object.keys(stock) as Res[]) stock[r] += m.grant[r];
                ledger?.onGrant(m.grant);
                if (mineTracker) {
                  const netAgeGold = m.techReward + m.grant.gold;
                  if (netAgeGold > 0) mineTracker.addAgeUpGold(netAgeGold);
                }
                m.grant = { food: 0, wood: 0, gold: 0, stone: 0 };
                for (const id of freeIds) {
                  const ta = (eco.ecoTechs[id] as { age?: number } | undefined)?.age ?? 1;
                  if (ta <= age) applyEcoTech(id, true, t);
                }
                if (age >= 4) {
                  if (freeChemistry && !doneTechs.has(47)) {
                    doneTechs.add(47);
                    recordCombatTechDone(47, t);
                    customRuntime?.onResearchComplete(47, t);
                  }
                  if (!doneTechs.has(15) && (MARKET_DATA.guilds.civs as readonly string[]).includes(civ) && m.techTime[15]?.set === 0) {
                    const guildCost = costOf('tech', 15);
                    if (guildCost.food === 0 && guildCost.wood === 0 && guildCost.gold === 0 && guildCost.stone === 0) {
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
                stock.gold += m.techReward;
                ledger?.onTechReward(m.techReward);
                if (mineTracker && m.techReward > 0) mineTracker.addSpanishTechGold(m.techReward);
              }
              finish(tcState.p, t);
            }
            tcState = null;
          }
        }
      }
    }
    let tcWaitingFood = false;
    if (!tcState) {
      let cause: 'pop' | 'food' | 'other' | null = null;
      if (tcResearch.length) {
        const p = tcResearch.shift()!;
        const a = p.a;
        let time = 0;
        if (a.type === 'ageUp') {
          time = techTimeOf(100 + a.age - 1);
          researching = true;
          ageUpClickedMask |= 1 << a.age;
          ageUps.push({ age: a.age, clickAt: r1(t), reachAt: 0, ...(includeAgeClickPop ? { clickVils: born, clickPop: popUsed() } : {}) });
        } else if (a.type === 'research') time = techTimeOf(a.tech);
        p.startedAt = r1(t);
        if (p.queuedAt !== undefined && t - p.queuedAt > 1e-9) {
          // 付清了但城镇中心还在忙（造村民或别的研究）：这段等待也是卡点，避免行时间出现没有解释的跳变（Kent #51）
          const wait = r1(t - p.queuedAt);
          const busy = p.queuedBusy ?? 'vil';
          stepAnoms[p.step]!.push({
            type: 'tc_busy',
            busy,
            waitSec: wait,
            from: r1(p.queuedAt),
            to: r1(t),
            reasonZh: `${TC_BUSY_ZH[busy]} 约 ${wait} 秒`,
          });
        }
        tcState = { kind: 'research', left: time, p };
        didSimEvent = true;
      } else if (!researching) {
        let nextClick: number | undefined;
        for (let a = age + 1; a <= 4; a++) {
          const cv = clickVilsByAge[a];
          if (cv !== undefined && (ageUpClickedMask & (1 << a)) === 0) {
            nextClick = cv;
            break;
          }
        }
        const keepTcVillagers = customRuntime?.shouldKeepTcVillagers() ?? false;
        const limit = keepTcVillagers ? Number.POSITIVE_INFINITY : Math.min(finalVils, nextClick ?? finalVils);
        if (born < limit) {
          const c = cachedVilCost ?? (cachedVilCost = costOf('unit', VILLAGER_UNIT_ID));
          const pendingVils = multiTcOrdered ? extraPendingVillagers() : 0;
          if (popUsed() + pendingVils + 1 > popCap) cause = 'pop';
          else if (!canPayWithForceDrop(c, true)) cause = 'food';
          else {
            pay(c, 'eco');
            const villagerT = m.timeMul[`unit:${VILLAGER_UNIT_ID}`] ?? 1;
            tcState = {
              kind: 'vil',
              left: trainingCycle(eco.villager.trainTime, [{ kind: 'train', op: 'mul', v: villagerT }]).cycle,
            };
            villagerStartedAt = r1(t);
            didSimEvent = true;
            customRuntime?.slotStarted(109, 0, VILLAGER_UNIT_ID, t, 'steady');
          }
        } else if (nextStep < nSteps && born < finalVils) {
          cause = 'other';
        } else if (customRuntime) {
          if (nextClick !== undefined) cause = 'other';
          else {
            for (let pi = 0; pi < payQ.length; pi++) {
              const pt = payQ[pi]!.a.type;
              if (pt === 'ageUp' || pt === 'research') {
                cause = 'other';
                break;
              }
            }
          }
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
      customRuntime.fillSteadySlots(steadySlotDriver, 'tc_only');
      customRuntime.fillSteadySlots(steadySlotDriver, 'non_tc');
    }
    if (macroLedger && horizonLimit !== undefined) {
      if (t <= horizonLimit + 1e-9) {
        const atHorizon = Math.abs(t - horizonLimit) <= 1e-9;
        let borrowedBuilders = 0;
        for (let i = 0; i < constructions.length; i++) if (constructions[i]!.borrowed) borrowedBuilders++;
        macroLedger.recordSampleIfNeeded({
          tick,
          atSec: t,
          reachedAge: age as 1 | 2 | 3 | 4,
          activeTcCount: tcBuiltCount,
          aliveVillagers: born,
          paidVillagers: paidVils,
          bonusVillagers: bonusVils,
          byTask: {
            food: FOOD.reduce((s, k) => s + alloc[k], 0),
            wood: alloc.wood,
            gold: alloc.gold,
            stone: alloc.stone,
            build: alloc.build + (customRuntime?.lockedBuilderCount() ?? 0) + borrowedBuilders,
            idle: idleVils + steadyObserverVils,
          },
          stock,
          force: tick === 0 || atHorizon,
        });
        if (atHorizon && nextStep >= nSteps && doneAt.every((x) => x !== null) && !(drainPaidBirth && tcState?.kind === 'vil')) {
          break;
        }
      }
    }
    // 6) 离散采集与在途推进（Issue 1869）
    pool.ensureCache(computeTaskPhysics);
    tickNow = t;
    if (customRuntime && cachedFarmWood < 0) cachedFarmWood = costOf('building', 50).wood;
    const tickEnd = r1(t + TICK);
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
    if (fishingShips && eco.fishingShip) {
      const fish = eco.fishingShip;
      const key = 'unit:' + fish.unit,
        cls = 'class:' + eco.units[fish.unit]?.class;
      const wr = fish.workRate * (fish.deepFishMultiplier ?? 1) * (m.rate[key] ?? 1) * (m.rate[cls] ?? 1) * (m.mayanProductivity.fish ?? 1);
      const carry = fish.carry * (m.carry[key] ?? 1) * (m.carry[cls] ?? 1) + (m.carry['add:' + key] ?? 0) + (m.carry['add:' + cls] ?? 0);
      const speed = fish.speed * (m.unitSpeed[key] ?? 1) * (m.unitSpeed[cls] ?? 1);
      if (wr > 0 && carry > 0 && speed > 0) {
        pool.tickFishingShips(TICK, { fillRate: wr, carryCap: carry, dropSec: P.walkTiles / speed }, depositFishingShip);
      }
    }
    if (ledger && requestedLedgerAt !== undefined && ledgerAtRequestedSec === undefined && tickEnd >= requestedLedgerAt - 1e-9) {
      ledgerAtRequestedSec = ledger.snapshot(tickEnd, stock, pool.sumCarriedByRes());
    }
    if (
      nextStep >= nSteps &&
      completedStepsCount === nSteps &&
      !(drainPaidBirth && tcState?.kind === 'vil') &&
      (customRuntime === undefined || customRuntime.steadyWindowFinished(t))
    )
      break;
    if (t >= (fullCustom?.maxTimeSec ?? MAX_T)) {
      timedOut = true;
      break;
    }
    // 7) 确定性事件快进：当无活跃 eager 村民、无渔船、TC 不在等肉触发 force-drop、无排队的训练且无待触发 force-drop 时，直接跳至下一事件前 1 tick
    if (!didWorkerEvent && !didSimEvent && fishingShips === 0 && !tcWaitingFood && unitQueues.size === 0 && !ledger && !macroLedger && !horizonActive) {
      let jump = pool.nextEventDelta() - 1;
      if (jump >= 1 && customRuntime !== undefined) {
        const customSec = customRuntime.maxIdleSkipSec(alloc.farm, t, built);
        const customTicks = customSec >= 1e8 ? jump : Math.floor(customSec / TICK) - 1;
        if (customTicks < jump) jump = customTicks;
      }
      if (jump >= 1) {
        if (tcState !== null) {
          const tcTicks = Math.ceil((tcState.left - 1e-9) / (TICK * cachedTcRate)) - 1;
          if (tcTicks < jump) jump = tcTicks;
        }
        if (jump >= 1 && payQ.length > 0) {
          const p0 = payQ[0]!;
          const a0 = p0.a;
          if (a0.type !== 'marketTrade' && !(a0.type === 'research' && (a0.tech === 47 || a0.tech === 15) && doneTechs.has(a0.tech))) {
            const c0 = actionCost(a0);
            if (c0.food > 0 && stock.food + 1e-9 < c0.food && stock.wood + 1e-9 >= c0.wood && stock.gold + 1e-9 >= c0.gold && stock.stone + 1e-9 >= c0.stone) {
              jump = 0;
            }
          }
        }
        if (jump >= 1 && unitBusy.size > 0) {
          for (const active of unitBusy.values()) {
            const uTicks = Math.ceil((active.left - 1e-9) / TICK) - 1;
            if (uTicks < jump) {
              jump = uTicks;
              if (jump < 1) break;
            }
          }
        }
        if (jump >= 1 && constructions.length > 0) {
          const builders = alloc.build;
          let firstBuild = -1;
          for (let i = 0; i < constructions.length; i++) {
            const c = constructions[i]!;
            if (c.building > 0 && !c.auto) {
              firstBuild = i;
              break;
            }
          }
          for (let i = 0; i < constructions.length; i++) {
            const c = constructions[i]!;
            if (customRuntime?.isLockedConstruction(c)) {
              jump = 0;
              break;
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
            } else {
              rate = c.bt > 0 ? TICK / c.bt : 1;
            }
            const cTicks = Math.ceil((1 - 1e-9 - c.progress) / rate) - 1;
            if (cTicks < jump) {
              jump = cTicks;
              if (jump < 1) break;
            }
          }
        }
        const maxTicksLeft = Math.floor(((fullCustom?.maxTimeSec ?? MAX_T) - t) / TICK) - 1;
        if (maxTicksLeft < jump) jump = maxTicksLeft;
        if (jump >= 1) {
          tick += jump;
          pool.advanceClock(jump);
          if (customRuntime !== undefined) customRuntime.advanceReseedingFarms(jump * TICK);
          if (tcState !== null) tcState.left -= jump * TICK * cachedTcRate;
          if (unitBusy.size > 0) {
            const dt = jump * TICK;
            for (const active of unitBusy.values()) active.left -= dt;
          }
          if (constructions.length > 0) {
            const builders = alloc.build;
            let firstBuild = -1;
            for (let i = 0; i < constructions.length; i++) {
              const c = constructions[i]!;
              if (c.building > 0 && !c.auto) {
                firstBuild = i;
                break;
              }
            }
            for (let i = 0; i < constructions.length; i++) {
              const c = constructions[i]!;
              if (c.building > 0) {
                if (builders > 0 && !c.auto) {
                  if (i !== firstBuild) continue;
                  c.progress += c.bt > 0 ? (jump * TICK * (builders + 2) * builderMultiplier) / (3 * c.bt) : jump;
                } else {
                  c.progress += c.bt > 0 ? (jump * TICK * builderMultiplier) / c.bt : jump;
                }
              } else {
                c.progress += c.bt > 0 ? (jump * TICK) / c.bt : jump;
              }
            }
          }
        }
      }
    }
  }
  if (tcIdleFrom !== null) {
    idleList.push({ from: tcIdleFrom, to: t, cause: tcIdleCause, step: activeStep() });
    if (customRuntime) tcIdleTotal += t - tcIdleFrom;
  }
  for (const x of idleList) {
    const a = idleAnomaly(x.from, x.to, x.cause, P.idleThreshold);
    if (a) stepAnoms[x.step]!.unshift(a);
    if (a && x.cause === 'pop')
      stepAnoms[x.step]!.push({ type: 'pop_block', waitSec: a.waitSec, from: a.from, to: a.to, reasonZh: `卡人口 等房子 约 ${a.waitSec} 秒` });
  }
  if (timedOut) {
    // 超时前已开始、到最后都没解开的人口阻塞：从阻塞开始记一条 pop_block（卡人口先于超时，摘要据此显示卡在哪一步）
    for (const p of payQ)
      if (p.blockedSince !== undefined) {
        const wait = r1(t - p.blockedSince);
        if (p.short && p.short.length) {
          if (customRuntime)
            for (const s of p.short)
              stepAnoms[p.step]!.push({
                type: 'resource_short',
                resource: s.res,
                shortfall: s.amount,
                waitSec: wait,
                from: r1(p.blockedSince),
                to: r1(t),
                reasonZh: `${ZH[s.res]}差 ${s.amount}（等待 约 ${wait} 秒）`,
              });
        } else stepAnoms[p.step]!.push({ type: 'pop_block', waitSec: wait, from: r1(p.blockedSince), to: r1(t), reasonZh: `卡人口 等房子 约 ${wait} 秒` });
      }
    const i = startAt.findIndex((x, k) => x === null || doneAt[k] === null);
    stepAnoms[Math.max(0, i)]!.push({ type: 'timeout', from: r1(t), to: r1(t), reasonZh: '模拟超过 60 分钟仍未完成（资源或建筑条件无法满足）' });
  }
  // 研究类步骤：实际开始研究的时刻（升时代/科技/单位升级里最晚开始的那项）
  const researchAt = stepPending.map((ps) => {
    const xs = ps.filter((p) => p.a.type === 'ageUp' || p.a.type === 'research' || p.a.type === 'upgrade').map((p) => p.startedAt);
    return xs.length && xs.every((x) => x !== undefined) ? Math.max(...(xs as number[])) : null;
  });
  customRuntime?.noteMetrics(idleList, stepAnoms.flat());
  const customTrace = customRuntime?.finish(t, steadyObserverVils, {
    food: FOOD.reduce((s, k) => s + alloc[k], 0),
    wood: alloc.wood,
    gold: alloc.gold,
    stone: alloc.stone,
  });
  if (mineTracker) {
    let marketGoldNet = 0;
    let marketStoneNet = 0;
    for (const tr of marketState.trades) {
      marketGoldNet += tr.goldDelta;
      if (tr.resource === 'Stone') marketStoneNet += tr.resourceDelta;
    }
    mineTracker.setMarketNet(marketGoldNet, marketStoneNet);
  }
  const mineralExtraction = mineTracker?.finish();
  const harassmentReport = harassmentRt ? harassmentRt.finish(r1(t), stock) : undefined;
  if (ledger && requestedLedgerAt !== undefined && ledgerAtRequestedSec === undefined) {
    ledgerAtRequestedSec = ledger.snapshot(r1(t), stock, pool.sumCarriedByRes());
  }
  const combatTrace: CombatTimelineTrace = {
    startVillagers: startVils,
    armyBatches: combatArmyBatches,
    unitUpgrades: combatUnitUpgrades,
    techDoneAt: combatTechDoneAt,
  };
  const macroTrace = macroLedger ? macroLedger.finish() : undefined;
  return {
    villagerEvents,
    ...(mechanism.bonusVillagerEvents ? { bonusVillagerEvents } : {}),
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
    huntFoodMul: m.huntFoodMul,
    combatTrace,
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
  const a =
    acts.find((x) => x.type === 'ageUp') ??
    acts.find((x) => x.type === 'marketTrade' || x.type === 'train' || x.type === 'build' || x.type === 'research' || x.type === 'upgrade');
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
  const input = bo;
  let prepared = civMechanism(civ).prepare?.(bo, civ, eco) ?? bo;
  if (noHouses) {
    prepared = stripHouses(prepared);
    P.autoHouses = false;
  }
  return { input, bo: prepared, P, noHouses };
}

/** 误差带重跑时剥离矿耗、账本与带副作用的多 TC 钩子（保留无副作用距离钩子，TRD v2 P1-4）。 */
function stripErrorBandCustom(custom: SimulateBuildCustom | undefined): SimulateBuildCustom | undefined {
  if (!custom) return undefined;
  const pureHooks: HarassmentMultiTcHooks | undefined = custom.multiTcHooks?.resolveShelterDistanceTiles
    ? { resolveShelterDistanceTiles: custom.multiTcHooks.resolveShelterDistanceTiles }
    : undefined;
  if ('naturalFood' in custom) {
    const out: CustomSimOptions = {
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
      ...(pureHooks ? { multiTcHooks: pureHooks } : {}),
    };
    return out;
  }
  const out: BuildSimRunOptions = {
    ...(custom.includeAgeClickPop ? { includeAgeClickPop: true as const } : {}),
    ...(pureHooks ? { multiTcHooks: pureHooks } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 主入口：模拟 + 误差带（近/远走路距离各跑一次） */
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
  const reuse =
    !skipErrorBand && !fullCustom?.mineCaps && !fullCustom?.multiTcHooks && !(P.harassmentEvents && P.harassmentEvents.length > 0)
      ? fullCustom?.reuseMainTimeline
      : undefined;
  const near = skipErrorBand ? undefined : runOnce(preparedBo, civ, eco, ups, { ...P, walkTiles: WALK.presets.near }, errCustom);
  const far = skipErrorBand ? undefined : runOnce(preparedBo, civ, eco, ups, { ...P, walkTiles: WALK.presets.far }, errCustom);
  const band = (x: number | null, n: number | null, f: number | null): ErrBand => ({
    early: x === null || n === null ? 0 : r1(Math.max(0, x - n)),
    late: x === null || f === null ? 0 : r1(Math.max(0, f - x)),
  });
  if (reuse && near && far) {
    const steps: TimelineStep[] = reuse.steps.map((st, i) => ({
      ...st,
      errSec: band(st.doneAt, near.doneAt[i] ?? null, far.doneAt[i] ?? null),
    }));
    const AGE_NAME = { 2: 'feudal', 3: 'castle', 4: 'imperial' } as const;
    const ageUps = reuse.ageUps.map((a) => {
      const n = near.ageUps.find((x) => AGE_NAME[x.age as 2 | 3 | 4] === a.age);
      const f = far.ageUps.find((x) => AGE_NAME[x.age as 2 | 3 | 4] === a.age);
      return { ...a, errSec: band(a.reachAt, n?.reachAt ?? null, f?.reachAt ?? null) };
    });
    return { ...reuse, steps, ageUps };
  }
  const R = runOnce(preparedBo, civ, eco, ups, P, custom);
  const nearR = near ?? R;
  const farR = far ?? R;
  const steps: TimelineStep[] = preparedBo.steps.map((st, i) => ({
    index: i,
    vils: st.vils,
    ...primary(st.actions),
    startAt: R.startAt[i] ?? R.end,
    ...(R.researchAt[i] != null && (primary(st.actions).action === 'ageup' || primary(st.actions).action === 'research')
      ? { researchAt: R.researchAt[i]! }
      : {}),
    doneAt: R.doneAt[i] ?? R.end,
    ...(R.stepCost[i] ? { cost: R.stepCost[i]! } : {}),
    errSec: band(R.doneAt[i] ?? null, nearR.doneAt[i] ?? null, farR.doneAt[i] ?? null),
    ...(R.snap[i] ?? {
      stock: { food: 0, wood: 0, gold: 0, stone: 0 },
      pop: { used: 0, cap: 0 },
      villagers: { food: 0, wood: 0, gold: 0, stone: 0, build: 0, idle: 0 },
    }),
    anomalies: [...R.stepAnoms[i]!].sort((a, b) => PRIO[a.type] - PRIO[b.type] || a.from - b.from),
  }));
  const AGE_NAME = { 2: 'feudal', 3: 'castle', 4: 'imperial' } as const;
  const ageUps = R.ageUps.map((a) => {
    const n = nearR.ageUps.find((x) => x.age === a.age);
    const f = farR.ageUps.find((x) => x.age === a.age);
    return {
      age: AGE_NAME[a.age as 2 | 3 | 4],
      clickAt: a.clickAt,
      reachAt: a.reachAt,
      errSec: band(a.reachAt, n?.reachAt ?? null, f?.reachAt ?? null),
      ...(a.clickVils !== undefined ? { clickVils: a.clickVils } : {}),
      ...(a.clickPop !== undefined ? { clickPop: a.clickPop } : {}),
    };
  });
  const hasMarketActions = preparedBo.steps.some((st) => st.actions.some((a) => a.type === 'marketTrade'));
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
        ...mechanismAssumptions(civ, {
          eco,
          bo: preparedBo,
          params: P,
          scope: () => simScope(eco, civMechanism(civ).assumptionScope === 'bo' ? [preparedBo] : ALL_BOS, civ),
        }),
        ...(preparedBo.steps.some((st) => st.actions.some((a) => a.type === 'train' && a.unit === 13))
          ? ['渔船训练完成后按深海鱼任务倍率采集；往返距离使用走路距离参数、速度使用渔船自身速度。不模拟鱼耗尽、转渔网或受袭损失。']
          : []),
        ...(hasMarketActions ? [MARKET_ASSUMPTION_ZH] : []),
      ],
    },
  };
  if (!R.customTrace && !R.macroTrace) {
    // 经典预置时间线以不可枚举属性挂载 combatTrace：extractSandboxSnapshotAt 可直读，同时保持既有经典快照与契约测试 100% 比特不变。
    Object.defineProperty(out, 'combatTrace', { value: R.combatTrace, enumerable: false, configurable: true, writable: true });
  }
  return out;
}

/** 轻量无误差带、无副作用单次同刻账本采样入口（供 A/B 对称基准刻精确补采，TRD v2 P1-4）。 */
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
  let runCustom: SimulateBuildCustom;
  if (custom && 'naturalFood' in custom) {
    runCustom = {
      ...custom,
      skipErrorBand: true,
      ledgerAtSec: atSec,
      captureLedger: true,
      multiTcHooks: pureHooks,
    };
  } else {
    runCustom = {
      ...(custom?.includeAgeClickPop ? { includeAgeClickPop: true as const } : {}),
      ...(custom?.mineCaps ? { mineCaps: custom.mineCaps } : {}),
      ledgerAtSec: atSec,
      captureLedger: true,
      ...(pureHooks ? { multiTcHooks: pureHooks } : {}),
    };
  }
  const R = runOnce(preparedBo, civ, eco, ups, P, runCustom);
  return R.ledgerAtRequestedSec!;
}

/**
 * 与模拟引擎 costOf / buildingTime / builderMultiplier 100% 同源的单栋建筑实算报价（供 UI 展示次金补营文明费用与建速，零双份公式）。
 */
export function resolveCivBuildingQuote(
  civ: string,
  eco: EcoData,
  buildingId: number,
  age: 1 | 2 | 3 | 4 = 1,
): {
  readonly buildingId: number;
  readonly cost: Stock;
  readonly buildTime: number;
  readonly builderMultiplier: number;
  readonly popBonus: number;
} {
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
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((row) => row.source === 'team').length === 1;
  const rows = (eco.civEco[civ] ?? []).filter(
    (r) =>
      r.source !== 'team' && mechanismRowAllowed(r, scope, uniqueMayanTree) && mechanismTeamRowAllowed(r, scope, uniqueMayanTeam) && techAtomicOk(r, scope),
  );
  for (let a = 1; a <= age; a++) {
    for (const r of rows) {
      if (r.age === a && !mechanism.deferAgeTechs?.includes(r.tech ?? -1)) {
        applyEffects(
          m,
          r.effects.filter((e) => e.kind !== 'freeTech'),
          rowApplication(civ, r, scope, 'timeline', () => true),
        );
      }
    }
  }
  const c: Cost = mechanism.buildingCost?.(scope, buildingId) ?? eco.buildings[buildingId]?.cost ?? {};
  const cost: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
  for (const [k, v] of Object.entries(c)) cost[RES_OF[k]!] = v ?? 0;
  const add = m.costAdd['unit:' + buildingId];
  const mul = m.costMul['unit:' + buildingId];
  const buildingWood = m.buildingWoodCost[eco.buildings[buildingId]?.class ?? -1];
  const mayanWall = m.mayanWallCost[eco.buildings[buildingId]?.class ?? -1];
  const multiply = Boolean(mul || buildingWood !== undefined || mayanWall !== undefined);
  for (const r of Object.keys(cost) as Res[]) {
    let factor: number | undefined;
    if (multiply) {
      if (r === 'wood' && buildingWood !== undefined) {
        const raw = (mul?.all ?? 1) * (mul?.[r] ?? 1);
        factor = Math.round(raw * buildingWood * 1e6) / 1e6;
      } else {
        factor = (mul?.all ?? 1) * (mul?.[r] ?? 1) * (mayanWall ?? 1);
      }
    }
    const extra = add?.[r];
    cost[r] = applyAggregatedResource(cost[r], { ...(extra !== undefined ? { add: extra } : {}), ...(factor !== undefined ? { factor } : {}) }, legacy);
  }
  const baseBt = eco.buildings[buildingId]?.buildTime ?? 35;
  const specialBt = mechanism.buildingTime?.(scope, eco, m, buildingId, age, baseBt);
  const buildTime = specialBt !== undefined ? specialBt : baseBt * (m.timeMul['unit:' + buildingId] ?? 1);
  const builderMultiplier = mechanism.builderMultiplier?.(scope) ?? 1;
  const popBonus = buildingId === 2556 ? mechanism.buildingPopulation?.(scope, 2556) || 5 : (mechanism.buildingPopulation?.(scope, buildingId) ?? 0);
  return { buildingId, cost, buildTime, builderMultiplier, popBonus };
}

const isHouse = (a: Action) => a.type === 'build' && a.building === HOUSE_ID;
/**
 * #42：文明是否不需要房子——黑暗时代即生效的 res 4（人口余量）加法让 5 + 加成 ≥ 200（人口上限），
 * 数值从 eco.json（.dat 导出）读，匈奴 Tech tree 为 +2000。只看 handled 的条目。
 */
export function civNoHouses(eco: EcoData, civ: string): boolean {
  let bonus = 0;
  for (const r of eco.civEco[civ] ?? [])
    if (r.age === 1 && r.source !== 'team') for (const e of r.effects) if (e.kind === 'res' && e.res === 4 && e.op === 'add') bonus += e.v ?? 0;
  return 5 + bonus >= 200;
}
/**
 * 去掉开局里的造房动作（步骤保留）。只为盖房而去「建造」的村民改成去吃羊（第 1 步的写法未核实，默认羊，见 #42），
 * 之后「从建造回来」的调动相应改为从羊调出。
 */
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

/**
 * #42 匈奴摘要对比行：到达目标时代比通用早多少；木头净值 = 通用在到达前付掉的房子木头 − 起始少的木头。
 * 起始差值与房子单价都从数据读（不写死 100 / 25）。
 */
export function noHouseCompare(
  civTl: BuildTimeline,
  genericTl: BuildTimeline,
  eco: EcoData,
  civ: string,
  age: 'feudal' | 'castle' | 'imperial' = 'feudal',
): { earlierSec: number; startWoodDelta: number; housesSaved: number; woodNet: number } | null {
  if (!civTl.noHouses) return null;
  const c = civTl.ageUps.find((a) => a.age === age);
  const g = genericTl.ageUps.find((a) => a.age === age);
  if (!c || !g) return null;
  let startWoodDelta = 0;
  for (const r of eco.civEco[civ] ?? [])
    if (r.age === 1 && r.source !== 'team') for (const e of r.effects) if (e.kind === 'res' && e.res === 92 && e.op === 'add') startWoodDelta += e.v ?? 0;
  const houseWood = eco.buildings[HOUSE_ID]?.cost.Wood ?? 25;
  const housesSaved = genericTl.housePaidAt.filter((t) => t <= g.reachAt).length;
  return { earlierSec: r1(g.reachAt - c.reachAt), startWoodDelta, housesSaved, woodNet: housesSaved * houseWood + startWoodDelta };
}

/** #42：猎物所含食物（基数从 eco.animals 读，乘文明的 res 268 倍率；哥特野猪 340 × 1.23） */
export function huntFoodMul(eco: EcoData, civ: string): number {
  const m = baseMods();
  for (const r of eco.civEco[civ] ?? [])
    if (r.age === 1 && r.source !== 'team')
      applyEffects(
        m,
        r.effects.filter((e) => e.kind === 'res' && e.res === RES_HUNT_FOOD),
      );
  return m.huntFoodMul;
}
export function animalFood(eco: EcoData, civ: string, animal: string): number | undefined {
  const base = eco.animals?.[animal]?.food;
  return base === undefined ? undefined : base * huntFoodMul(eco, civ);
}
/**
 * 黑暗时代的采集效率（每秒入账食物/木头…），与 runOnce 的 rate() 同一公式：carry / (carry / workRate + 往返走路)。
 * #42 用例按任务（eco 任务名，如 hunt）核对文明加成。extraIncome是额外收入（含同种资源的交仓加成），不占主资源携带量。
 */
export function gatherRate(
  eco: EcoData,
  civ: string,
  ecoTask: string,
  tiles: number = DEFAULT_PARAMS.nearTiles,
): { carry: number; workRate: number; rate: number; extraIncome: Partial<Stock> } {
  const m = baseMods();
  const scope = simScope(eco, ALL_BOS, civ);
  const mechanism = civMechanism(civ);
  m.farmNoWalk = !!mechanism.farmNoWalk?.(scope);
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  for (const r of eco.civEco[civ] ?? [])
    if (
      r.age === 1 &&
      r.source !== 'team' &&
      mechanismRowAllowed(r, scope, uniqueMayanTree) &&
      mechanismGatherMarkerAllowed(r, scope) &&
      (!mechanism.atomicGather || techAtomicOk(r, scope))
    )
      applyEffects(
        m,
        r.effects,
        rowApplication(civ, r, scope, 'gather', () => techAtomicOk(r, scope)),
      );
  const base = eco.villager.tasks[ecoTask]!;
  const workRate =
    base.workRate *
    (m.rate[ecoTask] ?? 1) *
    (m.rate.villager ?? 1) *
    (ecoTask === 'hunt' ? m.huntFoodMul : 1) *
    (ecoTask === 'sheep' ? m.sheepFoodMul : 1) *
    (m.mayanProductivity[ecoTask] ?? 1);
  const carry = base.carry * (m.carry[ecoTask] ?? 1) * (m.carry.villager ?? 1) + (m.carry['add:' + ecoTask] ?? 0) + (m.carry['add:villager'] ?? 0);
  const speed = eco.villager.speed * m.speed;
  const average =
    ecoTask === 'farm'
      ? calibratedFarmTrip({ workRate, carry, speed, nearTiles: tiles, farmNoWalk: m.farmNoWalk, supplyCap: Number.POSITIVE_INFINITY }).rawRate
      : effectiveGatherRate({
          workRate,
          carry,
          speed,
          walkTiles: tiles,
          noReturnWalk: false,
        });
  const rate = mechanismFarmRate(scope, ecoTask, average);
  let wood = 0;
  let food = 0;
  let gold = ecoTask === 'gold' ? rate * (m.depositBonus.gold ?? 0) : 0;
  for (const rule of SPECIAL_INCOME) {
    const extra = rule.income?.(m, ecoTask, rate, scope);
    if (!extra) continue;
    wood += extra.wood ?? 0;
    food += extra.food ?? 0;
    gold += extra.gold ?? 0;
  }
  return { carry, workRate, rate, extraIncome: { ...(wood ? { wood } : {}), ...(food ? { food } : {}), ...(gold ? { gold } : {}) } };
}
