/**
 * issue 2046：陆战充能远程爆发钩子（回充生命周期、爆发伤害遥测与掷石绳充能减速施加/过期）。
 */
import type { Sim2dHook, Sim2dInput, Sim2dRowSpecialConfig, Sim2dRuntimeUnit, Sim2dSpecialTelemetry } from '../types';
import { isOrganicLandTarget } from './targetClassifier';

const EPS = 1e-6;

function rowSpecial(input: Sim2dInput, u: Sim2dRuntimeUnit): Sim2dRowSpecialConfig | undefined {
  const rows = u.side === 'a' ? input.a : input.b;
  return rows[u.rowIndex]?.special;
}

export function createRangedChargeHook(input: Sim2dInput, telemetry: Sim2dSpecialTelemetry): Sim2dHook {
  return {
    id: 'ranged-charge',
    onSpawn(_ctx, unit) {
      if (unit.isDynamicSpawn) return;
      const cfg = rowSpecial(input, unit)?.rangedCharge;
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
      if (!unit.alive || unit.isDynamicSpawn || dt <= 0) return;
      const cfg = rowSpecial(input, unit)?.rangedCharge;
      if (!cfg || cfg.maxCharge <= 0 || cfg.rechargeRate <= 0) return;
      if (unit.special.rangedCharge < cfg.maxCharge) {
        unit.special.rangedCharge = Math.min(cfg.maxCharge, unit.special.rangedCharge + cfg.rechargeRate * dt);
      }
    },
    onHit(ctx, attacker, target, hit) {
      if (attacker.isDynamicSpawn || hit.isDot || hit.isReflection || target.side === attacker.side) return;
      const cfg = rowSpecial(input, attacker)?.rangedCharge;
      if (!cfg) return;

      const sideTel = telemetry[attacker.side];
      const rowTel = sideTel.rows[attacker.rowIndex];

      if (
        hit.rangedChargeRole === 'opener' ||
        hit.rangedChargeRole === 'secondary' ||
        (hit.rangedChargeRole === 'primary' && cfg.variant === 'bolas')
      ) {
        sideTel.rangedChargeDamage += hit.appliedDamage;
        if (rowTel) rowTel.rangedChargeDamage += hit.appliedDamage;
      }

      if (hit.appliesSlowOnHit && target.alive && isOrganicLandTarget(target)) {
        target.special.slowSpeedMult = Math.min(target.special.slowSpeedMult, hit.appliesSlowOnHit.speedMult);
        target.special.slowUntil = Math.max(target.special.slowUntil, Number((ctx.time + hit.appliesSlowOnHit.duration).toFixed(6)));
        sideTel.rangedChargeSlows += 1;
        if (rowTel) rowTel.rangedChargeSlows += 1;
      }
    },
  };
}
