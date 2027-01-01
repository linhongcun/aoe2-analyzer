/**
 * issue 2046：命中状态特效（契丹辽刀流血 DoT、图皮箭毒 DoT、蜀白毦命中减速、穆伊斯卡神庙护卫越战越快）。
 */
import { effectiveUnitRof } from '../combatRangedCharge';
import type { Sim2dHook, Sim2dInput, Sim2dSpecialTelemetry } from '../types';
import { isOrganicLandTarget } from './targetClassifier';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

const EPS = 1e-6;
const HP_EPS = 1e-9;

export function createOnHitDotHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  return {
    id: 'on-hit-dot',
    onTick(ctx, unit, dt) {
      const list = unit.special.dotInstances;
      if (!list.length || !unit.alive || dt <= 0) return;
      let write = 0;
      for (let i = 0; i < list.length; i++) {
        const inst = list[i]!;
        if (inst.expiresAt <= ctx.time + EPS) continue;
        const stepDt = Math.min(dt, Math.max(0, inst.expiresAt - ctx.time));
        if (stepDt > EPS) {
          ctx.queueDotDamage?.({
            attackerId: inst.attackerId,
            attackerSide: inst.attackerSide,
            attackerRowIndex: inst.attackerRowIndex,
            victimId: unit.id,
            damage: inst.dps * stepDt,
            kind: inst.kind,
          });
        }
        if (ctx.time + dt < inst.expiresAt - EPS) {
          if (write !== i) list[write] = inst;
          write++;
        }
      }
      list.length = write;
    },
    onHit(ctx, attacker, target, hit) {
      if (hit.isDot || hit.isReflection || target.side === attacker.side || !target.alive || target.hp <= HP_EPS) return;
      const cfg =
        attacker.entityKind === 'building' && attacker.buildingIndex !== undefined
          ? (attacker.side === 'a' ? input.buildings?.a : input.buildings?.b)?.[attacker.buildingIndex]?.onHitDot
          : unitSpecialConfig(lookup, attacker)?.onHitDot;
      if (!cfg) return;
      if (cfg.kind === 'bleed' && (!hit.isMelee || hit.isSplash)) return;
      if (cfg.kind === 'poison' && hit.isMelee) return;
      if (!isOrganicLandTarget(target)) return;

      target.special.dotInstances.push({
        attackerId: attacker.id,
        attackerSide: attacker.side,
        attackerRowIndex: attacker.rowIndex,
        kind: cfg.kind,
        dps: cfg.dps,
        // onHit 在 Phase 4 执行，首次 onTick 扣血发生在下一 tick (ctx.time + ctx.dt)，对齐 postT 确保恰好结算满 cfg.duration 秒
        expiresAt: Number((ctx.time + ctx.dt + cfg.duration).toFixed(6)),
      });

      const sideTel = telemetry[attacker.side];
      const rowTel = attacker.rowIndex >= 0 ? sideTel.rows[attacker.rowIndex] : undefined;
      if (cfg.kind === 'bleed') {
        sideTel.bleedTriggers += 1;
        if (rowTel) rowTel.bleedTriggers += 1;
      } else {
        sideTel.poisonTriggers += 1;
        if (rowTel) rowTel.poisonTriggers += 1;
      }
    },
  };
}

export function createOnHitSlowHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  const uniqueSide = { a: new Set<number>(), b: new Set<number>() };
  const uniqueRows = {
    a: input.a.map(() => new Set<number>()),
    b: input.b.map(() => new Set<number>()),
  };
  return {
    id: 'on-hit-slow',
    onBeforeTick(ctx) {
      for (let i = 0; i < ctx.units.length; i++) {
        const u = ctx.units[i]!;
        if (u.special.slowUntil > 0 && u.special.slowUntil <= ctx.time + EPS) {
          u.special.slowSpeedMult = 1;
          u.special.slowUntil = -1;
        }
      }
    },
    onHit(ctx, attacker, target, hit) {
      if (hit.isDot || hit.isReflection || !hit.isMelee || hit.isSplash || target.side === attacker.side || !target.alive || target.hp <= HP_EPS) return;
      const cfg = unitSpecialConfig(lookup, attacker)?.onHitSlow;
      if (!cfg || !isOrganicLandTarget(target)) return;

      target.special.slowSpeedMult = Math.min(target.special.slowSpeedMult, cfg.speedMult);
      target.special.slowUntil = Math.max(target.special.slowUntil, Number((ctx.time + cfg.duration).toFixed(6)));

      const sideTel = telemetry[attacker.side];
      const rowTel = attacker.rowIndex >= 0 ? sideTel.rows[attacker.rowIndex] : undefined;
      sideTel.slowTriggers += 1;
      if (rowTel) rowTel.slowTriggers += 1;
      uniqueSide[attacker.side].add(target.id);
      sideTel.slowUniqueTargets = uniqueSide[attacker.side].size;
      const rSet = attacker.rowIndex >= 0 ? uniqueRows[attacker.side][attacker.rowIndex] : undefined;
      if (rSet && rowTel) {
        rSet.add(target.id);
        rowTel.slowUniqueTargets = rSet.size;
      }
    },
  };
}

export function createOnHitAttackSpeedHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  return {
    id: 'on-hit-attack-speed',
    onBeforeTick(ctx) {
      for (let i = 0; i < ctx.units.length; i++) {
        const u = ctx.units[i]!;
        const list = u.special.atkSpeedExpiries;
        if (!u.alive || !list.length) continue;
        const cfg = unitSpecialConfig(lookup, u)?.onHitAttackSpeed;
        if (!cfg) continue;
        let write = 0;
        for (let k = 0; k < list.length; k++) {
          const exp = list[k]!;
          // 闭区间 [t0, t0 + duration] 有效，防 8.4s 边界早删卡死 4 层
          if (exp >= ctx.time - EPS) {
            if (write !== k) list[write] = exp;
            write++;
          }
        }
        list.length = write;
        u.special.attackSpeedReduce = list.length * Math.abs(cfg.rofDelta);
      }
    },
    onHit(ctx, attacker, target, hit) {
      if (hit.isDot || hit.isReflection || !hit.isMelee || hit.isSplash || target.side === attacker.side || !attacker.alive) return;
      const cfg = unitSpecialConfig(lookup, attacker)?.onHitAttackSpeed;
      if (!cfg) return;

      const list = attacker.special.atkSpeedExpiries;
      let write = 0;
      for (let k = 0; k < list.length; k++) {
        const exp = list[k]!;
        if (exp >= ctx.time - EPS) {
          if (write !== k) list[write] = exp;
          write++;
        }
      }
      list.length = write;

      const nextExp = Number((ctx.time + cfg.duration).toFixed(6));
      list.push(nextExp);
      while (list.length > cfg.maxSelfStacks) list.shift();

      attacker.special.attackSpeedReduce = list.length * Math.abs(cfg.rofDelta);
      const nextRof = effectiveUnitRof(attacker);
      attacker.nextAttackStartAt = attacker.lastWindupStartAt + nextRof;

      const sideTel = telemetry[attacker.side];
      const rowTel = attacker.rowIndex >= 0 ? sideTel.rows[attacker.rowIndex] : undefined;
      sideTel.atkSpeedTriggers += 1;
      if (list.length > sideTel.atkSpeedPeakStacks) sideTel.atkSpeedPeakStacks = list.length;
      if (sideTel.atkSpeedMinRof <= 0 || nextRof < sideTel.atkSpeedMinRof) sideTel.atkSpeedMinRof = nextRof;
      if (rowTel) {
        rowTel.atkSpeedTriggers += 1;
        if (list.length > rowTel.atkSpeedPeakStacks) rowTel.atkSpeedPeakStacks = list.length;
        if (rowTel.atkSpeedMinRof <= 0 || nextRof < rowTel.atkSpeedMinRof) rowTel.atkSpeedMinRof = nextRof;
      }
    },
  };
}
