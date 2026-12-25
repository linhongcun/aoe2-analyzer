/**
 * issue 2017：机制 ③ 战斗中生命回复（固有 regenRate + 文明/科技 a:109 + 脚本科技 1007 斡鲁朵骑兵交战百分比回血）。
 */
import type { Sim2dHook, Sim2dInput, Sim2dSpecialTelemetry } from '../types';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

export function createRegenHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  return {
    id: 'regen',
    onTick(ctx, unit, dt) {
      if (!unit.alive || unit.hp <= 0) {
        if (unit.special.custom?.regenActive) unit.special.custom.regenActive = false;
        return;
      }
      const cfg = unitSpecialConfig(lookup, unit)?.regen;
      if (!cfg || unit.hp >= unit.maxHp) {
        if (unit.special.custom?.regenActive) unit.special.custom.regenActive = false;
        return;
      }
      const flatHeal = cfg.flatRatePerSec > 0 ? cfg.flatRatePerSec * dt : 0;
      const inCombat = unit.hasAttackedBefore && ctx.time - unit.lastAttackAt <= Math.max(unit.fighter.rof + 0.5, 2.0);
      const combatHeal = cfg.combatPctPerSec && cfg.combatPctPerSec > 0 && inCombat ? unit.maxHp * cfg.combatPctPerSec * dt : 0;
      const heal = flatHeal + combatHeal;
      const actualHeal = heal > 0 ? Math.min(unit.maxHp - unit.hp, heal) : 0;
      if (actualHeal > 0) {
        unit.hp += actualHeal;
        if (!unit.special.custom) unit.special.custom = {};
        unit.special.custom.regenActive = true;
        telemetry[unit.side].regenHealed += actualHeal;
        const uRow = unit.rowIndex >= 0 ? telemetry[unit.side].rows[unit.rowIndex] : undefined;
        if (uRow) uRow.regenHealed += actualHeal;
        ctx.notifyUnitHealed?.(unit);
      } else if (unit.special.custom?.regenActive) {
        unit.special.custom.regenActive = false;
      }
    },
  };
}
