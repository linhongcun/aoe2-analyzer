/**
 * issue 2046：duelUnmodeled 纯静态映射表与脚本机制映射辅助（从 duelUnmodeled.ts 抽离以守住 ESLint 500 行线）。
 */
import type { ScriptedDetectedMechanism } from './scriptedUnmodeled';
import type { Sim2dSpecialMechId } from './sim2d/types';
import type { Unit } from './types';

export type UnmodeledKind =
  | 'charge'
  | 'multi-projectile'
  | 'splash'
  | 'dismount'
  | 'form-switch'
  | 'armor-strip'
  | 'aura'
  | 'on-hit'
  | 'pass-through'
  | 'damaged-bonus'
  | 'low-hp-transform'
  | 'regen'
  | 'death-heal'
  | 'damage-reflection'
  | 'projectile-guidance'
  | 'kill-scaling'
  | 'death-explosion';

export const ON_HIT_MAP: Record<string, readonly [string, string, Sim2dSpecialMechId]> = {
  dot: ['命中后持续伤害', '当前未计入命中后的持续伤害；实际输出通常高于此处估算。', 'on-hit-dot'],
  slow: ['命中减速', '当前未计入命中后使目标减速；目标更难脱离或追击，实战表现通常高于此处估算。', 'on-hit-slow'],
  'attack-speed': ['越战越快', '当前按固定攻击间隔结算，未计入持续作战后攻击速度的提升；长时间缠斗时实际输出通常高于此处估算。', 'on-hit-attack-speed'],
};

export const FORM_ORIGIN_MAP: Record<string, readonly [UnmodeledKind, string, string]> = {
  dismount: ['dismount', '单形态下马阶段', '当前仅按阵亡后的下马步兵形态独立结算，未计入阵亡前的骑乘阶段承伤与输出。'],
  weapon: ['form-switch', '可切换形态', '当前仅按近战模式持续交战结算，未计入战斗中切换为远程模式的效果。'],
  barrage: ['form-switch', '可切换形态', '当前仅按掩护模式持续交战结算，未计入战斗中切换为集中射击的效果。'],
};

export const isOrganGunScatter = (u: Unit): boolean =>
  u.formOrigin?.kind !== 'barrage' && u.datClass === 13 && (u.totalProjectiles ?? 0) > 1 && !u.hasSecondaryProjectile && u.blast === 0 && !u.projectilePassThrough && u.acc === 0 && (u.accuracyDispersion ?? 0) > 0;

/** 陆战充能远程谓词（零单位 ID 硬编码）：排除船只（护甲类 16）与纯对船/建筑掩码（如约姆斯维京 320）。 */
export const isModeledLandRangedCharge = (u: Pick<Unit, 'chargeTarget' | 'cls'>): boolean =>
  !u.cls.includes(16) && (u.chargeTarget === undefined || (u.chargeTarget & 0xbf) !== 0);

export function mapScriptedSim2dMechId(s: ScriptedDetectedMechanism): Sim2dSpecialMechId | undefined {
  if (s.scriptedId === 'aztecs-jaguar-warrior-kill-scaling' || s.scriptedId === 'wei-tiger-cavalry-kill-scaling') return 'kill-scaling';
  if (s.scriptedId === 'bohemians-hussite-wagon-rear-mitigation') return 'hussite-cover';
  if (s.techId === 1007) return 'regen';
  if (s.techId === 1070 || s.techId === 1464) return 'formation-aura';
  if (s.techId === 1484) return 'damaged-bonus';
  return undefined;
}
