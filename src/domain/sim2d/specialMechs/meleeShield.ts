/**
 * issue 2045：女真铁浮屠 / 精锐铁浮屠充能近战格挡盾（chargeType === 5，开局满充 1 层，40s / 30s 回充）。
 * 仅拦截非投射物近战攻击（含近战践踏与蓄力溅射），格挡归 0 且严禁消耗攻击方蓄力槽；首次破盾对齐 postT 并强制落帧。
 */
import { SIM2D_EFFECT_KIND, type Sim2dHook, type Sim2dInput, type Sim2dRowSpecialConfig, type Sim2dRuntimeUnit, type Sim2dSpecialTelemetry } from '../types';

const EPS = 1e-9;

function rowSpecial(input: Sim2dInput, u: Sim2dRuntimeUnit): Sim2dRowSpecialConfig | undefined {
  const rows = u.side === 'a' ? input.a : input.b;
  return rows[u.rowIndex]?.special;
}

export function createMeleeShieldHook(input: Sim2dInput, telemetry: Sim2dSpecialTelemetry): Sim2dHook {
  const firstBreak = { a: false, b: false };
  return {
    id: 'melee-shield',
    onSpawn(_ctx, unit) {
      if (unit.isDynamicSpawn) return;
      const cfg = rowSpecial(input, unit)?.meleeShield;
      if (!cfg || cfg.maxCharges <= 0) return;
      unit.special.meleeShieldMax = cfg.maxCharges;
      unit.special.meleeShieldCharge = cfg.maxCharges;
      unit.special.meleeShieldCharges = Math.floor(cfg.maxCharges + EPS);
    },
    onTick(_ctx, unit, dt) {
      if (!unit.alive || unit.isDynamicSpawn) return;
      const cfg = rowSpecial(input, unit)?.meleeShield;
      if (!cfg || cfg.maxCharges <= 0) return;
      if (unit.special.meleeShieldCharge < cfg.maxCharges) {
        unit.special.meleeShieldCharge = Math.min(cfg.maxCharges, unit.special.meleeShieldCharge + cfg.rechargeRate * dt);
      }
      unit.special.meleeShieldCharges = Math.floor(unit.special.meleeShieldCharge + EPS);
    },
    onMeleeIntercept(ctx, attacker, target, info) {
      if (attacker.side === target.side || target.isDynamicSpawn) return;
      const cfg = rowSpecial(input, target)?.meleeShield;
      if (!cfg || cfg.maxCharges <= 0) return;
      if (target.special.meleeShieldCharges < 1) return;

      target.special.meleeShieldCharge = Math.max(0, target.special.meleeShieldCharge - 1);
      target.special.meleeShieldCharges = Math.floor(target.special.meleeShieldCharge + EPS);

      const est = Math.max(0, info.estimatedDamage);
      const sideTel = telemetry[target.side];
      sideTel.meleeShieldBlocks += 1;
      sideTel.meleeShieldBlockedDamage += est;
      const rowTel = sideTel.rows[target.rowIndex];
      if (rowTel) {
        rowTel.meleeShieldBlocks += 1;
        rowTel.meleeShieldBlockedDamage += est;
      }

      ctx.emitEffect({
        kind: SIM2D_EFFECT_KIND.MeleeShieldBlock,
        x: target.x,
        y: target.y,
        radius: target.outlineRadius + 0.3,
        angle: Math.atan2(attacker.y - target.y, attacker.x - target.x),
        duration: 0.3,
      });

      if (!firstBreak[target.side]) {
        firstBreak[target.side] = true;
        const postT = Number((ctx.time + ctx.dt).toFixed(6));
        ctx.recordEvent?.({
          kind: 'first_melee_shield_break',
          t: postT,
          side: target.side,
          rowIndex: target.rowIndex,
          uid: target.uid,
          x: target.x,
          y: target.y,
        });
        ctx.requestForceCapture?.();
      }
      return { action: 'block' };
    },
  };
}
