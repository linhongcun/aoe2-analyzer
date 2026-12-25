/**
 * issue 2017：机制 ⑦A 施里瓦姆沙骑手充能躲箭盾（chargeType === 4：1751 满盾 5/0.25s⁻¹，1753 满盾 7/0.35s⁻¹）。
 * 拦截所有单体/副弹丸/直线穿透弹道（0 伤害不触发最小伤害 1），不拦截近战与 ranged-splash 投石车溅射。
 */
import { SIM2D_EFFECT_KIND, type Sim2dHook, type Sim2dInput, type Sim2dSpecialTelemetry } from '../types';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

const EPS = 1e-9;

export function createDodgeShieldHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  const firstBreak = { a: false, b: false };
  return {
    id: 'dodge-shield',
    onSpawn(_ctx, unit) {
      const cfg = unitSpecialConfig(lookup, unit)?.dodgeShield;
      if (!cfg || cfg.maxCharges <= 0) return;
      unit.special.maxCharge = cfg.maxCharges;
      unit.special.charge = cfg.maxCharges;
      unit.special.shieldCharges = Math.floor(cfg.maxCharges + EPS);
    },
    onTick(_ctx, unit, dt) {
      if (!unit.alive) return;
      const cfg = unitSpecialConfig(lookup, unit)?.dodgeShield;
      if (!cfg || cfg.maxCharges <= 0) return;
      if (unit.special.charge < cfg.maxCharges) {
        unit.special.charge = Math.min(cfg.maxCharges, unit.special.charge + cfg.rechargeRate * dt);
      }
      unit.special.shieldCharges = Math.floor(unit.special.charge + EPS);
    },
    onProjectileIntercept(ctx, proj, target, info) {
      if (proj.attackerSide === target.side || proj.tier === 'ranged-splash') return;
      const cfg = unitSpecialConfig(lookup, target)?.dodgeShield;
      if (!cfg || cfg.maxCharges <= 0) return;
      if (target.special.charge < 1.0 - EPS) return;

      const prevInt = Math.floor(target.special.charge + EPS);
      target.special.charge = Math.max(0, target.special.charge - 1.0);
      const nextInt = Math.floor(target.special.charge + EPS);
      target.special.shieldCharges = nextInt;

      ctx.emitEffect({
        kind: SIM2D_EFFECT_KIND.ShieldBlock,
        x: target.x,
        y: target.y,
        radius: target.outlineRadius + 0.25,
        angle: Math.atan2(-proj.dirY, -proj.dirX),
        duration: 0.25,
      });
      const blockedDmg = Math.max(0, info?.estimatedDamage ?? 0);
      telemetry[target.side].shieldBlocks += 1;
      telemetry[target.side].shieldBlockedDamage += blockedDmg;
      const tRow = target.rowIndex >= 0 ? telemetry[target.side].rows[target.rowIndex] : undefined;
      if (tRow) {
        tRow.shieldBlocks += 1;
        tRow.shieldBlockedDamage += blockedDmg;
      }
      if (prevInt >= 1 && nextInt === 0 && !firstBreak[target.side]) {
        firstBreak[target.side] = true;
        ctx.recordEvent?.({
          kind: 'first_shield_break',
          t: ctx.time,
          side: target.side,
          rowIndex: target.rowIndex,
          uid: target.uid,
          x: target.x,
          y: target.y,
        });
      }
      return { action: 'block' };
    },
  };
}
