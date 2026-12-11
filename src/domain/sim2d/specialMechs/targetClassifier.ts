/**
 * issue 2046：生物/机械攻城、船只与充能远程目标掩码单一事实源。
 * 全目录 255 实体（248 主单位 + 7 子形态）与 .dat u.class_ 零误差一致；仅在手工单测缺省 datClass 时回退护甲键。
 */
import type { Sim2dRuntimeUnit } from '../types';

const MECHANICAL_SIEGE_DAT_CLASSES = new Set([13, 51, 54, 55]);
const SHIP_DAT_CLASSES = new Set([2, 20, 21, 22]);

export function isMechanicalSiegeUnit(u: Sim2dRuntimeUnit): boolean {
  if (u.datClass !== undefined) return MECHANICAL_SIEGE_DAT_CLASSES.has(u.datClass);
  return '攻城武器' in u.fighter.armor && !('骑兵' in u.fighter.armor) && !('骆驼' in u.fighter.armor);
}

export function isShipUnit(u: Sim2dRuntimeUnit): boolean {
  if (u.datClass !== undefined) return SHIP_DAT_CLASSES.has(u.datClass);
  return '船只' in u.fighter.armor;
}

export function isOrganicLandTarget(u: Sim2dRuntimeUnit): boolean {
  if (u.entityKind === 'building') return false;
  return !isMechanicalSiegeUnit(u) && !isShipUnit(u);
}

export function matchesRangedChargeTarget(target: Sim2dRuntimeUnit, targetMask: number): boolean {
  if (!targetMask || targetMask <= 0) return true;
  const ship = isShipUnit(target);
  if ((targetMask & 0xbf) === 0) return (targetMask & 0x40) !== 0 && ship;
  if (ship) return (targetMask & 0x40) !== 0;
  if (targetMask === 0x3f && isMechanicalSiegeUnit(target)) return false;
  return true;
}
