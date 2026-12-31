/** issue 2586 / issue 2726：机制账本遥测键、状态与贡献文案共享纯函数（零 React/DOM）。 */
import type {
  Sim2dRowSpecialTelemetry,
  Sim2dSideSpecialTelemetry,
  Sim2dSpecialMechId,
} from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';

export const EPS = 1e-6;
export const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));
export const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))));
export const fmtSec = (v: number) => String(Number(v.toFixed(1)));

export const NON_FIELD_CUMULATIVE_LABEL = '非野战来源合计（防御建筑 + 弹出驻军）';

export const LEDGER_CUMULATIVE_KEYS = [
  'chargeHits', 'chargeBonusDamage', 'chargeBlastHits', 'chargeBlastDamage',
  'meleePassThroughHits', 'meleePassThroughDamage',
  'dismountCount', 'dismountDamage', 'regenHealed', 'totalKillStacksGained',
  'secondaryFired', 'secondaryHits', 'secondaryDamage', 'secondaryPassThroughHits', 'secondaryPassThroughDamage',
  'shieldBlocks', 'shieldBlockedDamage', 'hussiteMitigated', 'auraHealed',
  'meleeShieldBlocks', 'meleeShieldBlockedDamage', 'meleeReflectionHits', 'meleeReflectionDamage',
  'bleedTriggers', 'bleedDamage', 'poisonTriggers', 'poisonDamage', 'slowTriggers', 'atkSpeedTriggers',
  'damagedBonusDamage', 'hamaskBonusDamage', 'deathHealZones', 'deathHealHealed',
  'lowHpTransformUnits', 'lowHpRevertCount', 'rangedChargeShots', 'rangedChargeDamage', 'rangedChargeSlows',
] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];

export const LEDGER_PEAK_KEYS = [
  'maxArmorStrippedBySelf', 'maxArmorStrippedReceived', 'maxKillStacks', 'auraPeakCovered',
  'formationPeakValue', 'formationPeakHpBonus', 'formationPeakAllies',
  'atkSpeedPeakStacks', 'atkSpeedMinRof', 'damagedBonusMaxAtk', 'hamaskBonusMaxAtk',
] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];

export const LEDGER_UNIQUE_KEYS = ['slowUniqueTargets'] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];
export const LEDGER_INSTANT_KEYS = ['auraCoveredNow', 'auraSourceState'] as const satisfies readonly (keyof Sim2dSideSpecialTelemetry)[];
export const LEDGER_NULLABLE_TIME_KEYS = ['auraLostAt'] as const satisfies readonly (keyof Sim2dRowSpecialTelemetry)[];

export type LedgerRowStatus = 'triggered' | 'triggered-zero' | 'idle' | 'unmodeled' | 'fallback-no-data' | 'no-data' | 'static-modeled';

/** 严禁复用缺行回退：越界或缺失一律返回 undefined。 */
export function resolveStrictRowTelemetry(
  sideTel: Sim2dSideSpecialTelemetry | undefined,
  rowIndex: number | undefined,
): Sim2dRowSpecialTelemetry | undefined {
  if (!sideTel || rowIndex === undefined || !Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= sideTel.rows.length) {
    return undefined;
  }
  return sideTel.rows[rowIndex];
}

export const CUMULATIVE_LABELS: Readonly<Record<(typeof LEDGER_CUMULATIVE_KEYS)[number], { mech: string; unit: string }>> = {
  chargeHits: { mech: '蓄力重击次数', unit: '次' },
  chargeBonusDamage: { mech: '蓄力额外伤害', unit: '点' },
  chargeBlastHits: { mech: '蓄力溅射命中', unit: '次' },
  chargeBlastDamage: { mech: '蓄力溅射伤害', unit: '点' },
  meleePassThroughHits: { mech: '近战穿透命中', unit: '次' },
  meleePassThroughDamage: { mech: '近战穿透伤害', unit: '点' },
  dismountCount: { mech: '下马续战次数', unit: '次' },
  dismountDamage: { mech: '下马续战伤害', unit: '点' },
  regenHealed: { mech: '战斗回复生命', unit: '点' },
  totalKillStacksGained: { mech: '击杀成长累计层数', unit: '层' },
  secondaryFired: { mech: '副弹丸发射', unit: '枚' },
  secondaryHits: { mech: '副弹丸命中', unit: '发' },
  secondaryDamage: { mech: '副弹丸伤害', unit: '点' },
  secondaryPassThroughHits: { mech: '副弹穿透命中', unit: '次' },
  secondaryPassThroughDamage: { mech: '副弹穿透伤害', unit: '点' },
  shieldBlocks: { mech: '闪避盾拦截弹道', unit: '发' },
  shieldBlockedDamage: { mech: '闪避盾吸收伤害', unit: '点' },
  hussiteMitigated: { mech: '胡斯战车减伤', unit: '点' },
  auraHealed: { mech: '光环累计回复', unit: '点' },
  meleeShieldBlocks: { mech: '近战盾格挡', unit: '次' },
  meleeShieldBlockedDamage: { mech: '近战盾抵消伤害', unit: '点' },
  meleeReflectionHits: { mech: '近战反伤次数', unit: '次' },
  meleeReflectionDamage: { mech: '近战反伤真伤', unit: '点' },
  bleedTriggers: { mech: '流血触发', unit: '次' },
  bleedDamage: { mech: '流血持续伤害', unit: '点' },
  poisonTriggers: { mech: '箭毒触发', unit: '次' },
  poisonDamage: { mech: '箭毒持续伤害', unit: '点' },
  slowTriggers: { mech: '减速触发', unit: '次' },
  atkSpeedTriggers: { mech: '攻速叠加触发', unit: '次' },
  damagedBonusDamage: { mech: '伤员增伤', unit: '点' },
  hamaskBonusDamage: { mech: '失血加攻增伤', unit: '点' },
  deathHealZones: { mech: '阵亡回血区域', unit: '次' },
  deathHealHealed: { mech: '阵亡回血量', unit: '点' },
  lowHpTransformUnits: { mech: '低血变身人数', unit: '名' },
  lowHpRevertCount: { mech: '低血变身恢复', unit: '次' },
  rangedChargeShots: { mech: '充能远程射击', unit: '发' },
  rangedChargeDamage: { mech: '充能远程伤害', unit: '点' },
  rangedChargeSlows: { mech: '充能远程减速', unit: '次' },
};

export function statusLabelOf(status: LedgerRowStatus): string {
  if (status === 'triggered') return '已触发';
  if (status === 'triggered-zero') return '已触发 · 零输出';
  if (status === 'idle') return '已启用 · 本局未触发';
  if (status === 'unmodeled') return '未计入';
  if (status === 'fallback-no-data') return '回落无数据';
  if (status === 'static-modeled') return '已计入';
  return '无数据';
}

export function isTriggeredZeroOutput(mechId: Sim2dSpecialMechId | undefined, tel: Sim2dRowSpecialTelemetry | Sim2dSideSpecialTelemetry | undefined, techId?: number): boolean {
  if (!tel) return false;
  if (mechId === 'charge-attack') return Math.round(tel.chargeHits) > 0 && tel.chargeBonusDamage <= EPS;
  if (mechId === 'dismount') return Math.round(tel.dismountCount) > 0 && tel.dismountDamage <= EPS;
  if (mechId === 'dodge-shield') return Math.round(tel.shieldBlocks) > 0 && tel.shieldBlockedDamage <= EPS;
  if (mechId === 'melee-shield') return Math.round(tel.meleeShieldBlocks) > 0 && tel.meleeShieldBlockedDamage <= EPS;
  if (mechId === 'melee-reflection') return Math.round(tel.meleeReflectionHits) > 0 && tel.meleeReflectionDamage <= EPS;
  if (mechId === 'secondary-projectile') return Math.round(tel.secondaryHits) > 0 && tel.secondaryDamage <= EPS && tel.secondaryPassThroughDamage <= EPS;
  if (mechId === 'melee-pass-through') return Math.round(tel.meleePassThroughHits) > 0 && tel.meleePassThroughDamage <= EPS;
  if (mechId === 'on-hit-dot') return techId ? Math.round(tel.poisonTriggers) > 0 && tel.poisonDamage <= EPS : Math.round(tel.bleedTriggers) > 0 && tel.bleedDamage <= EPS;
  if (mechId === 'ranged-charge') return Math.round(tel.rangedChargeShots) > 0 && tel.rangedChargeDamage <= EPS;
  if (mechId === 'death-heal') return Math.round(tel.deathHealZones) > 0 && tel.deathHealHealed <= EPS;
  return false;
}

export function mechActiveFromTel(mechId: Sim2dSpecialMechId | undefined, tel: Sim2dRowSpecialTelemetry | Sim2dSideSpecialTelemetry, techId?: number): boolean {
  if (mechId === 'unit-aura') return Math.round(tel.auraPeakCovered) > 0;
  if (mechId === 'formation-aura') return tel.formationPeakValue > EPS;
  if (mechId === 'charge-attack') return Math.round(tel.chargeHits) > 0;
  if (mechId === 'dismount') return Math.round(tel.dismountCount) > 0;
  if (mechId === 'regen') return tel.regenHealed > EPS;
  if (mechId === 'dodge-shield') return Math.round(tel.shieldBlocks) > 0;
  if (mechId === 'melee-shield') return Math.round(tel.meleeShieldBlocks) > 0;
  if (mechId === 'hussite-cover') return tel.hussiteMitigated > EPS;
  if (mechId === 'secondary-projectile') return Math.round(tel.secondaryHits) > 0 || Math.round(tel.secondaryPassThroughHits) > 0;
  if (mechId === 'melee-pass-through') return Math.round(tel.meleePassThroughHits) > 0;
  if (mechId === 'armor-strip') return Math.round(tel.maxArmorStrippedBySelf) > 0;
  if (mechId === 'melee-reflection') return Math.round(tel.meleeReflectionHits) > 0;
  if (mechId === 'kill-scaling') return Math.round(tel.totalKillStacksGained) > 0 || Math.round(tel.maxKillStacks) > 0;
  if (mechId === 'on-hit-dot') return techId ? Math.round(tel.poisonTriggers) > 0 : Math.round(tel.bleedTriggers) > 0;
  if (mechId === 'on-hit-slow') return Math.round(tel.slowTriggers) > 0;
  if (mechId === 'on-hit-attack-speed') return Math.round(tel.atkSpeedTriggers) > 0 && Math.round(tel.atkSpeedPeakStacks) > 0;
  if (mechId === 'damaged-bonus') return techId === 1484 ? Math.round(tel.hamaskBonusMaxAtk) > 0 : Math.round(tel.damagedBonusMaxAtk) > 0;
  if (mechId === 'death-heal') return Math.round(tel.deathHealZones) > 0;
  if (mechId === 'low-hp-transform') return Math.round(tel.lowHpTransformUnits) > 0;
  if (mechId === 'ranged-charge') return Math.round(tel.rangedChargeShots) > 0;
  return false;
}

export function summarizeContribution(
  mechId: Sim2dSpecialMechId | undefined,
  unit: Unit,
  tel: Sim2dRowSpecialTelemetry | Sim2dSideSpecialTelemetry | undefined,
  active: boolean,
  rowShots?: { shotsFired: number; shotsHit: number },
  techId?: number,
  auraSourceState?: 0 | 1 | 2,
): string {
  if (!tel) return '无数据';
  if (mechId === 'unit-aura') {
    const peak = Math.round(tel.auraPeakCovered);
    const healed = tel.auraHealed > EPS ? ` · 回复 ${fmtNum(tel.auraHealed)} 点` : '';
    const lost = tel.auraLostAt != null ? ` · ${fmtSec(tel.auraLostAt)} 秒撤销` : '';
    const dead = auraSourceState === 2 ? ' · 光环源已全灭' : '';
    return active ? `覆盖峰值 ${peak} 名${healed}${lost}${dead}` : `覆盖 0 名${dead}`;
  }
  if (mechId === 'formation-aura') {
    if (techId === 1070) return active ? `生命 +${fmtNum(tel.formationPeakValue)}%（+${fmtInt(tel.formationPeakHpBonus)} 点）` : '+0% 生命';
    if (techId === 1464) return active ? `双防 +${fmtInt(tel.formationPeakValue)}/+${fmtInt(tel.formationPeakValue)}` : '+0/+0 护甲';
    return active ? `加攻 +${fmtInt(tel.formationPeakValue)}` : '+0 攻击';
  }
  if (mechId === 'charge-attack') return `${fmtInt(tel.chargeHits)} 次 · 额外伤 ${fmtNum(tel.chargeBonusDamage)} 点`;
  if (mechId === 'dismount') return `${fmtInt(tel.dismountCount)} 次 · 续战伤 ${fmtNum(tel.dismountDamage)} 点`;
  if (mechId === 'regen') return `回复 ${fmtNum(tel.regenHealed)} 点`;
  if (mechId === 'dodge-shield') return `拦截 ${fmtInt(tel.shieldBlocks)} 发 · 吸收 ${fmtNum(tel.shieldBlockedDamage)} 点`;
  if (mechId === 'melee-shield') return `格挡 ${fmtInt(tel.meleeShieldBlocks)} 次 · 抵消 ${fmtNum(tel.meleeShieldBlockedDamage)} 点`;
  if (mechId === 'hussite-cover') return `减伤 ${fmtNum(tel.hussiteMitigated)} 点`;
  if (mechId === 'secondary-projectile') return `命中 ${fmtInt(tel.secondaryHits + tel.secondaryPassThroughHits)} 发 · 伤 ${fmtNum(tel.secondaryDamage + tel.secondaryPassThroughDamage)} 点`;
  if (mechId === 'melee-pass-through') return active ? `${fmtInt(tel.meleePassThroughHits)} 次 · ${fmtNum(tel.meleePassThroughDamage)} 点` : '额外命中 0 次 · 0 点';
  if (mechId === 'armor-strip') return `削甲峰值 -${fmtInt(tel.maxArmorStrippedBySelf)}`;
  if (mechId === 'melee-reflection') return `${fmtInt(tel.meleeReflectionHits)} 次 · 反伤 ${fmtNum(tel.meleeReflectionDamage)} 点`;
  if (mechId === 'kill-scaling') return `峰值 +${fmtInt(tel.maxKillStacks)} 层 · 累计 ${fmtInt(tel.totalKillStacksGained)} 层`;
  if (mechId === 'on-hit-dot') {
    if (techId) return `${fmtInt(tel.poisonTriggers)} 次 · 箭毒 ${fmtNum(tel.poisonDamage)} 点`;
    return `${fmtInt(tel.bleedTriggers)} 次 · 流血 ${fmtNum(tel.bleedDamage)} 点`;
  }
  if (mechId === 'on-hit-slow') return `${fmtInt(tel.slowTriggers)} 次 · ${fmtInt(tel.slowUniqueTargets)} 名目标`;
  if (mechId === 'on-hit-attack-speed') {
    const rof = tel.atkSpeedMinRof > 0 ? `（最短 ${tel.atkSpeedMinRof.toFixed(1)}s）` : '';
    return `${fmtInt(tel.atkSpeedTriggers)} 次 · 峰值 ${fmtInt(tel.atkSpeedPeakStacks)} 层${rof}`;
  }
  if (mechId === 'damaged-bonus') {
    if (techId === 1484) return `峰值 +${fmtInt(tel.hamaskBonusMaxAtk)} 攻 · 增伤 ${fmtNum(tel.hamaskBonusDamage)} 点`;
    return `峰值 +${fmtInt(tel.damagedBonusMaxAtk)} 攻 · 增伤 ${fmtNum(tel.damagedBonusDamage)} 点`;
  }
  if (mechId === 'death-heal') return `${fmtInt(tel.deathHealZones)} 处 · 回复 ${fmtNum(tel.deathHealHealed)} 点`;
  if (mechId === 'low-hp-transform') return `变身 ${fmtInt(tel.lowHpTransformUnits)} 名 · 恢复 ${fmtInt(tel.lowHpRevertCount)} 次`;
  if (mechId === 'ranged-charge') {
    const slowPart = tel.rangedChargeSlows > 0 ? ` · 减速 ${fmtInt(tel.rangedChargeSlows)} 次` : '';
    return `${fmtInt(tel.rangedChargeShots)} 发 · 伤 ${fmtNum(tel.rangedChargeDamage)} 点${slowPart}`;
  }
  if (mechId === 'projectile-guidance') {
    if (rowShots) return `发射 ${fmtInt(rowShots.shotsFired)} 发 · 命中 ${fmtInt(rowShots.shotsHit)} 发`;
    return `${unit.zh} 追踪提速生效`;
  }
  return active ? '已触发' : '0';
}
