/**
 * issue 2017：机制 ④ 撕裂护甲（combatAbility & 4，奥布奇战锤兵 1701/1703）。
 * 每次非溅射近战命中永久削减目标正近/远护甲各 1 点（最低 0，配合 combat.ts 负护甲保护绝不抬高冲车负防）。
 */
import { SIM2D_EFFECT_KIND, type Sim2dHook, type Sim2dInput, type Sim2dRowSpecialConfig, type Sim2dRuntimeUnit, type Sim2dSpecialTelemetry } from '../types';

function rowSpecial(input: Sim2dInput, u: Sim2dRuntimeUnit): Sim2dRowSpecialConfig | undefined {
  const rows = u.side === 'a' ? input.a : input.b;
  return rows[u.rowIndex]?.special;
}

export function createArmorStripHook(input: Sim2dInput, telemetry: Sim2dSpecialTelemetry): Sim2dHook {
  return {
    id: 'armor-strip',
    onHit(ctx, attacker, target, hit) {
      if (attacker.isDynamicSpawn || !hit.isMelee || hit.isSplash || !target.alive || target.entityKind === 'building') return;
      if (!rowSpecial(input, attacker)?.armorStrip) return;
      const maxM = Math.max(0, (target.fighter.armor['近战'] ?? 0) + target.special.formationArmorBonus + target.special.lowHpMeleeArmorDelta);
      const maxP = Math.max(0, (target.fighter.armor['穿刺'] ?? 0) + target.special.formationArmorBonus + target.special.lowHpPierceArmorDelta);
      const oldM = target.special.armorStripMelee;
      const oldP = target.special.armorStripPierce;
      const nextM = Math.max(oldM, Math.min(maxM, oldM + 1));
      const nextP = Math.max(oldP, Math.min(maxP, oldP + 1));
      if (nextM > oldM || nextP > oldP) {
        target.special.armorStripMelee = nextM;
        target.special.armorStripPierce = nextP;
        ctx.emitEffect({
          kind: SIM2D_EFFECT_KIND.ArmorStrip,
          x: target.x,
          y: target.y,
          radius: target.outlineRadius + 0.2,
          angle: attacker.facing,
          duration: 0.25,
        });
        const peak = Math.max(nextM, nextP);
        if (peak > telemetry[attacker.side].maxArmorStrippedBySelf) {
          telemetry[attacker.side].maxArmorStrippedBySelf = peak;
        }
        const aRow = telemetry[attacker.side].rows[attacker.rowIndex];
        if (aRow && peak > aRow.maxArmorStrippedBySelf) aRow.maxArmorStrippedBySelf = peak;
        if (peak > telemetry[target.side].maxArmorStrippedReceived) {
          telemetry[target.side].maxArmorStrippedReceived = peak;
        }
        const tRow = telemetry[target.side].rows[target.rowIndex];
        if (tRow && peak > tRow.maxArmorStrippedReceived) tRow.maxArmorStrippedReceived = peak;
      }
    },
  };
}
