/**
 * issue 2045：契丹「札甲」（Tech 1006 a=118 v=0.25）近战伤害反弹。
 * 仅受非投射物近战攻击且未被格挡（damage > 0）时按 damage * ratio 无视攻击者护甲直接反伤，经 Phase 4 独立子队列结算绝不递归。
 */
import type { Sim2dHook, Sim2dInput, Sim2dSpecialTelemetry } from '../types';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

export function createMeleeReflectionHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  return {
    id: 'melee-reflection',
    onHit(ctx, attacker, victim, hit) {
      if (!hit.isMelee || hit.isReflection || attacker.side === victim.side || !(hit.appliedDamage > 0)) return;
      const cfg = unitSpecialConfig(lookup, victim)?.meleeReflection;
      if (!cfg || !(cfg.ratio > 0)) return;
      const refDmg = hit.damage * cfg.ratio;
      if (!(refDmg > 0)) return;
      const sideTel = telemetry[victim.side];
      const rowTel = victim.rowIndex >= 0 ? sideTel.rows[victim.rowIndex] : undefined;
      ctx.queueReflectionDamage?.({
        source: victim,
        target: attacker,
        damage: refDmg,
        onApplied(applied) {
          sideTel.meleeReflectionHits += 1;
          sideTel.meleeReflectionDamage += applied;
          if (rowTel) {
            rowTel.meleeReflectionHits += 1;
            rowTel.meleeReflectionDamage += applied;
          }
        },
      });
    },
  };
}
