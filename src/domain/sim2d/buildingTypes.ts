/**
 * Issue 2074：2D 防御建筑与驻军纯领域冻结契约（零 UI、零 React、零 CORE 依赖）。
 * 所有线协议接口 100% 满足 structuredClone。
 */
import type { Building, Unit } from '../types';
import type { Fighter } from '../duelFighter';
import type { Sim2dRowOnHitDotConfig, Sim2dRowSpecialConfig } from './specialTypes';
import type { Sim2dCostBreakdown, Sim2dCombatBreakdown, Sim2dGarrisonSourceType, Sim2dProjectileKindCode } from './types';

export const SIM2D_MAX_BUILDINGS_PER_SIDE = 3;
export const SIM2D_DEFENSE_BUILDING_IDS = [79, 234, 235, 82, 109, 236, 1665, 1251, 1806] as const;

export type Sim2dBuildingPlacement = 'front' | 'middle' | 'rear';
export type Sim2dEntityKind = 'field' | 'building' | 'garrison';

/** 建筑副投射物齐射参数（纯数据，由适配层结合 Issue 2073 secondaryProjectile 与 garrison/calculate 派生） */
export interface Sim2dBuildingSecondaryConfig {
  /** 每轮发射的副弹丸数量（>= 1） */
  readonly count: number;
  /** 副投射物飞行速度（格/秒，> 0；来自 Issue 2073 Building.secondaryProjectile.speed） */
  readonly speed: number;
  /** 副投射物完整攻击表（保留显式零值如 1806 的 { 所有建筑: 0 }，穿刺攻已含铁匠铺/化学/射箭槽/斯万/城塞等） */
  readonly attacks: Readonly<Record<string, number>>;
  /** 若该副弹丸同时升级为穿透弹丸（如格鲁吉亚斯万箭塔 505→1867），写入穿透倍率（1.0） */
  readonly passThroughRatio?: number;
  /** 可选渲染弹种覆盖，默认 SIM2D_PROJ_KIND.Secondary (5) */
  readonly kind?: Sim2dProjectileKindCode;
}

/** 单座建筑内一组可战斗驻军配置（不含不可战斗圣物；倒塌后按 count 满血弹出） */
export interface Sim2dGarrisonGroupInput {
  readonly uid: number;
  readonly count: number;
  readonly fighter: Fighter;
  readonly pic?: Unit['pic'];
  readonly datClass?: number;
  /**
   * issue 2580 冻结契约：本组驻军在建筑倒塌满血弹出后生效的纯数据特色机制配置。
   * 1. 100% structuredClone 可克隆（复用 Sim2dRowSpecialConfig，零函数/零 Resolved）；
   * 2. 建筑未倒塌庇护期间不触发任何野战特色机制；
   * 3. 弹出为 entityKind === 'garrison' && spawnKind === 'garrison' 后完整启用全部 20 项机制；
   * 4. 由其派生的下马步兵（spawnKind === 'dismount'）严禁继承本配置（恒查得 undefined）。
   */
  readonly special?: Sim2dRowSpecialConfig;
}

/** 单座防御建筑参战槽位（100% structuredClone） */
export interface Sim2dBuildingSlotInput {
  /** 建筑目录 ID（首批 9 种：79/234/235/82/109/236/1665/1251/1806） */
  readonly bid: number;
  /** 3 档摆位预设：阵前抗伤 / 居中护兵 / 阵后火力 */
  readonly placement: Sim2dBuildingPlacement;
  /** 已含完整护甲类、bdr、碰撞/轮廓半径、弹道学/火绳枪/希腊之火/斯万箭塔属性的建筑 Fighter */
  readonly fighter: Fighter;
  readonly pic?: Building['pic'];
  /** 建筑驻军容量上限（含条顿 +5 等科技/文明加成） */
  readonly capacity: number;
  /** 每轮发射的主弹丸数量（>= 0；109/1806 与黑暗态 1665 为 0；条顿 10 火枪驻 236 为 2） */
  readonly primaryShots: number;
  /** 每轮发射的副弹丸配置（副弹丸数 > 0 时存在；236 炮塔省略） */
  readonly secondary?: Sim2dBuildingSecondaryConfig;
  /** 建筑内可战斗驻军组列表（总人数 + relicCount <= capacity；缺省为空） */
  readonly garrison?: readonly Sim2dGarrisonGroupInput[];
  /** 驻入的非战斗圣物数量（仅强化教堂 1806 等支持存圣物建筑；不占 120 人口上限、不弹出、0 训练费） */
  readonly relicCount?: number;
  /** 可选建筑命中剧毒 DoT（如 Tupi Curare 对 79/82/109/234/235：dps=5/15, duration=15） */
  readonly onHitDot?: Sim2dRowOnHitDotConfig;
}

export interface Sim2dBuildingsBySide {
  readonly a?: readonly Sim2dBuildingSlotInput[];
  readonly b?: readonly Sim2dBuildingSlotInput[];
}

export interface Sim2dBuildingSummary {
  readonly buildingIndex: number;
  readonly bid: number;
  readonly name: string;
  readonly placement: Sim2dBuildingPlacement;
  readonly alive: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly cost: Sim2dCostBreakdown;
  readonly lostCost: Sim2dCostBreakdown;
  readonly damageDealt: number;
  readonly friendlyFireDamage: number;
  readonly friendlyFireKills: number;
  readonly shotsFired: number;
  readonly shotsHit: number;
  readonly strayHits: number;
  readonly garrisonInitial: number;
  readonly garrisonEjected: number;
  readonly relicCount: number;
  /** issue 2580：窄口遇同侧可移动近战行导致阵前大建筑顺延至近战后部署时置 true（原 placement 保持 'front'） */
  readonly chokepointDeferred?: boolean;
}

export interface Sim2dGarrisonSummary {
  readonly sourceType: Sim2dGarrisonSourceType;
  readonly garrisonGroupIndex: number;
  readonly unitMaxHp: number;
  readonly buildingIndex: number;
  readonly bid: number;
  readonly sourceRowIndex?: number;
  readonly sourceRamUid?: number;
  readonly countPerRam?: number;
  readonly uid: number;
  readonly name: string;
  readonly initial: number;
  readonly shelteredAlive: number;
  readonly ejected: number;
  readonly ejectedAlive: number;
  readonly lost: number;
  readonly alive: number;
  readonly hp: number;
  readonly maxHpTotal: number;
  readonly lostCost: Sim2dCostBreakdown;
  readonly damageDealt: number;
  readonly friendlyFireDamage: number;
  readonly friendlyFireKills: number;
  readonly shotsFired: number;
  readonly shotsHit: number;
  readonly strayHits: number;
  readonly combatBreakdown?: Sim2dCombatBreakdown;
  /** issue 2580：仅在该驻军组含下马机制或实际产生下马派生物时写入 */
  readonly hasDismount?: boolean;
  readonly dismountedAlive?: number;
  readonly dismountedTotal?: number;
}

export interface Sim2dBatchBuildingSampleFields {
  readonly aBuildingsAlive?: number;
  readonly bBuildingsAlive?: number;
  readonly aGarrisonAlive?: number;
  readonly bGarrisonAlive?: number;
  readonly aBuildingLostTotal?: number;
  readonly bBuildingLostTotal?: number;
  readonly aGarrisonLostTotal?: number;
  readonly bGarrisonLostTotal?: number;
}

export interface Sim2dBatchBuildingSummaryFields {
  readonly aBuildingsAliveMean?: number;
  readonly bBuildingsAliveMean?: number;
  readonly aGarrisonAliveMean?: number;
  readonly bGarrisonAliveMean?: number;
  readonly aBuildingLostTotalMean?: number;
  readonly bBuildingLostTotalMean?: number;
  readonly aGarrisonLostTotalMean?: number;
  readonly bGarrisonLostTotalMean?: number;
}
