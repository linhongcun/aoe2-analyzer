/**
 * issue 2017：机制 ① 蓄力 / 冲锋攻击（chargeType ∈ {1, 3} && chargeEvent === 1）。
 * 覆盖勃艮第马上轻装兵（1655/1657）、乌鲁米剑士（1735/1737，含 chargeType=3 蓄力近战溅射）与罗马科技 884 野战军。
 */
import { SIM2D_EFFECT_KIND, type Sim2dHook, type Sim2dInput, type Sim2dRuntimeUnit, type Sim2dSpecialTelemetry } from '../types';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

const EPS = 1e-6;

function matchesChargeTarget(targetMask: number | undefined, target: Sim2dRuntimeUnit): boolean {
  if (target.entityKind === 'building') return false;
  if (!targetMask || targetMask <= 0) return true;
  const isShip = '船只' in target.fighter.armor;
  if ((targetMask & 0xbf) === 0) return (targetMask & 0x40) !== 0 && isShip;
  if ((targetMask & 0x40) === 0 && isShip) return false;
  return true;
}

export function createChargeAttackHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  const firstHit = { a: false, b: false };
  return {
    id: 'charge-attack',
    onSpawn(_ctx, unit) {
      const cfg = unitSpecialConfig(lookup, unit)?.charge;
      if (!cfg || cfg.maxCharge <= 0) return;
      unit.special.maxCharge = cfg.maxCharge;
      unit.special.charge = cfg.maxCharge;
    },
    onTick(_ctx, unit, dt) {
      if (!unit.alive) return;
      const cfg = unitSpecialConfig(lookup, unit)?.charge;
      if (!cfg || cfg.rechargeRate <= 0) return;
      if (unit.special.charge < unit.special.maxCharge) {
        unit.special.charge = Math.min(unit.special.maxCharge, unit.special.charge + cfg.rechargeRate * dt);
      }
    },
    onPreAttack(ctx, attacker, target) {
      if (attacker.fighter.ranged) return;
      const cfg = unitSpecialConfig(lookup, attacker)?.charge;
      if (!cfg || cfg.maxCharge <= 0) return;
      if (attacker.special.charge < attacker.special.maxCharge - EPS) return;
      if (!matchesChargeTarget(cfg.targetMask, target)) return;

      attacker.special.charge = 0;
      telemetry[attacker.side].chargeHits += 1;
      const aRow = attacker.rowIndex >= 0 ? telemetry[attacker.side].rows[attacker.rowIndex] : undefined;
      if (aRow) aRow.chargeHits += 1;
      const burstRadius = cfg.type === 3 && cfg.blastRadius ? cfg.blastRadius : attacker.outlineRadius + 0.35;
      ctx.emitEffect({
        kind: SIM2D_EFFECT_KIND.ChargeBurst,
        x: target.x,
        y: target.y,
        radius: burstRadius,
        angle: attacker.facing,
        duration: 0.3,
      });
      if (!firstHit[attacker.side]) {
        firstHit[attacker.side] = true;
        ctx.recordEvent?.({
          kind: 'first_charge_hit',
          t: ctx.time,
          side: attacker.side,
          rowIndex: attacker.rowIndex,
          uid: attacker.uid,
          x: target.x,
          y: target.y,
        });
      }
      return {
        meleeAttackBonus: attacker.special.maxCharge,
        chargeBonusAtk: attacker.special.maxCharge,
        ...(cfg.type === 3 && cfg.blastRadius && cfg.blastDamage ? { chargeBlast: { radius: cfg.blastRadius, damage: cfg.blastDamage } } : {}),
      };
    },
    onHit(_ctx, attacker, target, hit) {
      if (!hit.chargeBonusDamage || !(hit.chargeBonusDamage > 0) || target.side === attacker.side) return;
      telemetry[attacker.side].chargeBonusDamage += hit.chargeBonusDamage;
      const aRow = attacker.rowIndex >= 0 ? telemetry[attacker.side].rows[attacker.rowIndex] : undefined;
      if (aRow) aRow.chargeBonusDamage += hit.chargeBonusDamage;
    },
  };
}
