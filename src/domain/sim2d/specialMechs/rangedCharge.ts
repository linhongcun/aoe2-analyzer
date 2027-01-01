/**
 * issue 2046：陆战充能远程爆发钩子（回充生命周期、爆发伤害遥测与掷石绳充能减速施加/过期）。
 */
import type { Sim2dHook, Sim2dInput, Sim2dSpecialTelemetry } from '../types';
import { isOrganicLandTarget } from './targetClassifier';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

const EPS = 1e-6;
const HP_EPS = 1e-9;

export function createRangedChargeHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  return {
    id: 'ranged-charge',
    onSpawn(_ctx, unit) {
      const cfg = unitSpecialConfig(lookup, unit)?.rangedCharge;
      if (!cfg) return;
      unit.special.rangedChargeMax = cfg.maxCharge;
      unit.special.rangedCharge = cfg.maxCharge;
    },
    onBeforeTick(ctx) {
      // 同步保障仅有掷石绳充能减速而无白毦兵时，受减速目标同样于到期后精确复原
      for (let i = 0; i < ctx.units.length; i++) {
        const u = ctx.units[i]!;
        if (u.special.slowUntil > 0 && u.special.slowUntil <= ctx.time + EPS) {
          u.special.slowSpeedMult = 1;
          u.special.slowUntil = -1;
        }
      }
    },
    onTick(_ctx, unit, dt) {
      if (!unit.alive || dt <= 0) return;
      const cfg = unitSpecialConfig(lookup, unit)?.rangedCharge;
      if (!cfg || cfg.maxCharge <= 0 || cfg.rechargeRate <= 0) return;
      if (unit.special.rangedCharge < cfg.maxCharge) {
        unit.special.rangedCharge = Math.min(cfg.maxCharge, unit.special.rangedCharge + cfg.rechargeRate * dt);
      }
    },
    onHit(ctx, attacker, target, hit) {
      if (hit.isDot || hit.isReflection || target.side === attacker.side) return;
      const cfg = unitSpecialConfig(lookup, attacker)?.rangedCharge;
      if (!cfg) return;

      const sideTel = telemetry[attacker.side];
      const rowTel = attacker.rowIndex >= 0 ? sideTel.rows[attacker.rowIndex] : undefined;

      if (
        hit.rangedChargeRole === 'opener' ||
        hit.rangedChargeRole === 'secondary' ||
        (hit.rangedChargeRole === 'primary' && cfg.variant === 'bolas')
      ) {
        sideTel.rangedChargeDamage += hit.appliedDamage;
        if (rowTel) rowTel.rangedChargeDamage += hit.appliedDamage;
      }

      if (hit.appliesSlowOnHit && target.alive && target.hp > HP_EPS && isOrganicLandTarget(target)) {
        target.special.slowSpeedMult = Math.min(target.special.slowSpeedMult, hit.appliesSlowOnHit.speedMult);
        target.special.slowUntil = Math.max(target.special.slowUntil, Number((ctx.time + hit.appliesSlowOnHit.duration).toFixed(6)));
        sideTel.rangedChargeSlows += 1;
        if (rowTel) rowTel.rangedChargeSlows += 1;
      }
    },
  };
}
