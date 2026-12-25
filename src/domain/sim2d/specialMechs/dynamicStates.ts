/**
 * issue 2046：伤员/低血/阵亡动态状态（马普切科那伤员增伤、丹麦哈马思克失血增伤、吴国剑士低血双向变身、穆伊斯卡格查阵亡 6 格回血圈）。
 */
import {
  SIM2D_EFFECT_KIND,
  type Sim2dHook,
  type Sim2dHookContext,
  type Sim2dInput,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dSpecialTelemetry,
} from '../types';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

const EPS = 1e-6;

export function createDamagedBonusHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  return {
    id: 'damaged-bonus',
    onPreAttack(_ctx, attacker, target) {
      if (attacker.fighter.ranged) return;
      const cfg = unitSpecialConfig(lookup, attacker)?.damagedBonus;
      if (!cfg) return;
      const missingRatio =
        cfg.mode === 'target-missing'
          ? Math.max(0, 1 - target.hp / Math.max(EPS, target.maxHp))
          : Math.max(0, 1 - attacker.hp / Math.max(EPS, attacker.maxHp));
      const bonus = Math.min(cfg.maxBonus, Math.floor((missingRatio + 1e-9) / cfg.missingHpStep) * cfg.attackStep);
      if (!(bonus > 0)) return;

      const sideTel = telemetry[attacker.side];
      const rowTel = attacker.rowIndex >= 0 ? sideTel.rows[attacker.rowIndex] : undefined;
      if (cfg.mode === 'target-missing') {
        if (bonus > sideTel.damagedBonusMaxAtk) sideTel.damagedBonusMaxAtk = bonus;
        if (rowTel && bonus > rowTel.damagedBonusMaxAtk) rowTel.damagedBonusMaxAtk = bonus;
        return { meleeAttackBonus: bonus, konaBonusAtk: bonus };
      }
      if (bonus > sideTel.hamaskBonusMaxAtk) sideTel.hamaskBonusMaxAtk = bonus;
      if (rowTel && bonus > rowTel.hamaskBonusMaxAtk) rowTel.hamaskBonusMaxAtk = bonus;
      return { meleeAttackBonus: bonus, hamaskBonusAtk: bonus };
    },
    onHit(_ctx, attacker, target, hit) {
      if (hit.isDot || hit.isReflection || target.side === attacker.side) return;
      const sideTel = telemetry[attacker.side];
      const rowTel = attacker.rowIndex >= 0 ? sideTel.rows[attacker.rowIndex] : undefined;
      if (hit.konaBonusDamage && hit.konaBonusDamage > 0) {
        sideTel.damagedBonusDamage += hit.konaBonusDamage;
        if (rowTel) rowTel.damagedBonusDamage += hit.konaBonusDamage;
      }
      if (hit.hamaskBonusDamage && hit.hamaskBonusDamage > 0) {
        sideTel.hamaskBonusDamage += hit.hamaskBonusDamage;
        if (rowTel) rowTel.hamaskBonusDamage += hit.hamaskBonusDamage;
      }
    },
  };
}

export function createLowHpTransformHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  const transformedIds = new Set<number>();
  const firstTriggered = { a: false, b: false };

  const syncUnit = (ctx: Sim2dHookContext, unit: Sim2dRuntimeUnit) => {
    if (!unit.alive) return;
    const cfg = unitSpecialConfig(lookup, unit)?.lowHpTransform;
    if (!cfg) return;
    const sideTel = telemetry[unit.side];
    const rowTel = unit.rowIndex >= 0 ? sideTel.rows[unit.rowIndex] : undefined;

    if (!unit.special.lowHpTransformed && unit.hp > EPS && unit.hp < cfg.threshold - EPS) {
      unit.special.lowHpTransformed = true;
      unit.special.lowHpAttackDelta = cfg.meleeAttackDelta;
      unit.special.lowHpMeleeArmorDelta = cfg.meleeArmorDelta;
      unit.special.lowHpPierceArmorDelta = cfg.pierceArmorDelta;
      unit.special.lowHpSpeedDelta = cfg.speedDelta;
      unit.special.lowHpRofDelta = cfg.rofDelta;
      if (!transformedIds.has(unit.id)) {
        transformedIds.add(unit.id);
        sideTel.lowHpTransformUnits += 1;
        if (rowTel) rowTel.lowHpTransformUnits += 1;
      }
      ctx.emitEffect({
        kind: SIM2D_EFFECT_KIND.LowHpTransform,
        x: unit.x,
        y: unit.y,
        radius: unit.outlineRadius + 0.55,
        duration: 0.35,
      });
      if (!firstTriggered[unit.side]) {
        firstTriggered[unit.side] = true;
        ctx.recordEvent?.({
          kind: 'first_low_hp_transform',
          t: Number((ctx.time + ctx.dt).toFixed(6)),
          side: unit.side,
          rowIndex: unit.rowIndex,
          uid: unit.uid,
          x: unit.x,
          y: unit.y,
        });
        ctx.requestForceCapture?.();
      }
    } else if (unit.special.lowHpTransformed && unit.hp >= cfg.threshold - EPS) {
      unit.special.lowHpTransformed = false;
      unit.special.lowHpAttackDelta = 0;
      unit.special.lowHpMeleeArmorDelta = 0;
      unit.special.lowHpPierceArmorDelta = 0;
      unit.special.lowHpSpeedDelta = 0;
      unit.special.lowHpRofDelta = 0;
      sideTel.lowHpRevertCount += 1;
      if (rowTel) rowTel.lowHpRevertCount += 1;
    }
  };

  return {
    id: 'low-hp-transform',
    onBeforeTick(ctx) {
      for (let i = 0; i < ctx.units.length; i++) syncUnit(ctx, ctx.units[i]!);
    },
    onUnitHealed(ctx, unit) {
      syncUnit(ctx, unit);
    },
    onDamaged(ctx, victim) {
      syncUnit(ctx, victim);
    },
    onAfterDamageCommit(ctx) {
      for (let i = 0; i < ctx.units.length; i++) syncUnit(ctx, ctx.units[i]!);
    },
  };
}

interface ActiveHealZone {
  readonly side: Sim2dSide;
  readonly rowIndex: number;
  readonly x: number;
  readonly y: number;
  readonly range: number;
  readonly healPerSec: number;
  readonly nonStacking: boolean;
  readonly targetUnits: readonly number[];
  readonly expiresAt: number;
}

export function createDeathHealHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  const zones: ActiveHealZone[] = [];
  const firstTriggered = { a: false, b: false };

  return {
    id: 'death-heal',
    onDeath(ctx, victim) {
      const cfg = unitSpecialConfig(lookup, victim)?.deathHeal;
      if (!cfg) return;
      // 1v1 或最后一名格查阵亡当刻已无其他存活友方格查，既不产有效回血也不误报死事件节点
      const hasOtherAlly = ctx.units.some(
        (u) => u.alive && u.id !== victim.id && u.side === victim.side && cfg.targetUnits.includes(u.uid),
      );
      if (!hasOtherAlly) return;

      zones.push({
        side: victim.side,
        rowIndex: victim.rowIndex,
        x: victim.x,
        y: victim.y,
        range: cfg.range,
        healPerSec: cfg.healPerSec,
        nonStacking: cfg.nonStacking,
        targetUnits: cfg.targetUnits,
        // onDeath 在 Phase 4 执行，首次 onBeforeTick 回血发生在下一 tick (ctx.time + ctx.dt)，对齐 postT 确保单名阵亡恰好满 3.0s = 5.0 HP
        expiresAt: Number((ctx.time + ctx.dt + cfg.duration).toFixed(6)),
      });
      const sideTel = telemetry[victim.side];
      const rowTel = victim.rowIndex >= 0 ? sideTel.rows[victim.rowIndex] : undefined;
      sideTel.deathHealZones += 1;
      if (rowTel) rowTel.deathHealZones += 1;

      ctx.emitEffect({
        kind: SIM2D_EFFECT_KIND.DeathHealZone,
        x: victim.x,
        y: victim.y,
        radius: cfg.range,
        duration: cfg.duration,
      });
      if (!firstTriggered[victim.side]) {
        firstTriggered[victim.side] = true;
        ctx.recordEvent?.({
          kind: 'first_death_heal',
          t: Number((ctx.time + ctx.dt).toFixed(6)),
          side: victim.side,
          rowIndex: victim.rowIndex,
          uid: victim.uid,
          x: victim.x,
          y: victim.y,
        });
        ctx.requestForceCapture?.();
      }
    },
    onBeforeTick(ctx, dt) {
      let write = 0;
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i]!;
        if (z.expiresAt > ctx.time + EPS) {
          if (write !== i) zones[write] = z;
          write++;
        }
      }
      zones.length = write;
      if (!zones.length || dt <= 0) return;

      for (let i = 0; i < ctx.units.length; i++) {
        const u = ctx.units[i]!;
        if (!u.alive || u.entityKind === 'building' || u.hp >= u.maxHp - EPS) continue;
        let matched: ActiveHealZone | null = null;
        for (let k = 0; k < zones.length; k++) {
          const z = zones[k]!;
          if (z.side !== u.side || !z.targetUnits.includes(u.uid)) continue;
          if (Math.hypot(u.x - z.x, u.y - z.y) <= z.range + EPS) {
            matched = z;
            break;
          }
        }
        if (!matched) continue;
        const actual = Math.min(u.maxHp - u.hp, matched.healPerSec * dt);
        if (actual > 0) {
          u.hp += actual;
          telemetry[u.side].deathHealHealed += actual;
          const zRow = matched.rowIndex >= 0 ? telemetry[matched.side].rows[matched.rowIndex] : undefined;
          if (zRow) zRow.deathHealHealed += actual;
          ctx.notifyUnitHealed?.(u);
        }
      }
    },
  };
}
