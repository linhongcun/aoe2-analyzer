/**
 * issue 2045：外放英雄与百夫长光环（ca=32：百夫长 1790/1792、曹操 1954、刘备 1966、孙坚 1978）。
 * 纯外放不含自身个体、同类/同源不叠加取最优（精锐覆盖普通）、刘备光环治疗与自身 regen 彻底分账、最后光环源阵亡当 tick 立即撤销并强制落帧。
 */
import {
  SIM2D_EFFECT_KIND,
  type Sim2dHook,
  type Sim2dHookContext,
  type Sim2dInput,
  type Sim2dRowUnitAuraConfig,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dSpecialTelemetry,
} from '../types';
import { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

const RANGE_EPS = 1e-6;

function collectSideAuraConfigs(input: Sim2dInput, side: Sim2dSide): Sim2dRowUnitAuraConfig[] {
  const out: Sim2dRowUnitAuraConfig[] = [];
  for (const r of side === 'a' ? input.a : input.b) {
    if (r.count > 0 && r.special?.unitAura) out.push(r.special.unitAura);
  }
  for (const b of input.buildings?.[side] ?? []) {
    for (const g of b.garrison ?? []) {
      if (g.count > 0 && g.special?.unitAura) out.push(g.special.unitAura);
    }
  }
  return out;
}

function matchesAuraTarget(cfg: Sim2dRowUnitAuraConfig, ally: Sim2dRuntimeUnit): boolean {
  if (ally.entityKind === 'building') return false;
  if (cfg.targetUnits?.length && cfg.targetUnits.includes(ally.uid)) return true;
  if (cfg.targetClasses?.length && ally.datClass !== undefined && cfg.targetClasses.includes(ally.datClass)) return true;
  return false;
}

export function createUnitAuraHook(
  input: Sim2dInput,
  telemetry: Sim2dSpecialTelemetry,
  lookup: Sim2dSpecialLookup = createSpecialLookup(input),
): Sim2dHook {
  const auraCfgsBySide: Record<Sim2dSide, Sim2dRowUnitAuraConfig[]> = {
    a: collectSideAuraConfigs(input, 'a'),
    b: collectSideAuraConfigs(input, 'b'),
  };
  const hasAuraSource: Record<Sim2dSide, boolean> = {
    a: auraCfgsBySide.a.length > 0,
    b: auraCfgsBySide.b.length > 0,
  };
  const hadSourceSpawned: Record<Sim2dSide, boolean> = { a: false, b: false };
  const hadCoveredSide: Record<Sim2dSide, boolean> = { a: false, b: false };
  const lostRecordedSide: Record<Sim2dSide, boolean> = { a: false, b: false };
  const rowHadCovered: Record<Sim2dSide, Set<number>> = { a: new Set(), b: new Set() };
  const rowLostRecorded: Record<Sim2dSide, Set<number>> = { a: new Set(), b: new Set() };
  let pendingEjectAuraSync = false;

  const syncAllAuras = (ctx: Sim2dHookContext, dt: number) => {
    for (let i = 0; i < ctx.units.length; i++) {
      const u = ctx.units[i]!;
      if (!u.alive) continue;
      u.special.auraSpeedMult = 1;
      u.special.auraReloadReduce = 0;
      u.special.auraRegenPerSec = 0;
      if (u.special.custom?.auraSourceActive) u.special.custom.auraSourceActive = false;
    }

    for (const side of ['a', 'b'] as const) {
      const sideTel = telemetry[side];
      if (!hasAuraSource[side]) {
        sideTel.auraCoveredNow = 0;
        sideTel.auraSourceState = 0;
        continue;
      }
      const sources: Sim2dRuntimeUnit[] = [];
      const allies: Sim2dRuntimeUnit[] = [];
      for (let i = 0; i < ctx.units.length; i++) {
        const u = ctx.units[i]!;
        if (!u.alive || u.side !== side) continue;
        allies.push(u);
        if (unitSpecialConfig(lookup, u)?.unitAura) sources.push(u);
      }

      const sideCovered = new Set<number>();
      const rowCovered = new Map<number, Set<number>>();
      const regenProviderRow = new Map<number, number>();

      for (let sIdx = 0; sIdx < sources.length; sIdx++) {
        const src = sources[sIdx]!;
        const cfg = unitSpecialConfig(lookup, src)!.unitAura!;
        const rMax = cfg.range + RANGE_EPS;
        const r2 = rMax * rMax;
        let srcCovered = 0;
        let rSet: Set<number> | undefined;
        if (src.rowIndex >= 0) {
          rSet = rowCovered.get(src.rowIndex);
          if (!rSet) {
            rSet = new Set<number>();
            rowCovered.set(src.rowIndex, rSet);
          }
        }

        for (let aIdx = 0; aIdx < allies.length; aIdx++) {
          const ally = allies[aIdx]!;
          if (ally.id === src.id || !matchesAuraTarget(cfg, ally)) continue;
          const dx = ally.x - src.x;
          const dy = ally.y - src.y;
          if (dx * dx + dy * dy > r2) continue;

          srcCovered++;
          sideCovered.add(ally.id);
          rSet?.add(ally.id);

          if (cfg.speedMult && cfg.speedMult > ally.special.auraSpeedMult) {
            ally.special.auraSpeedMult = cfg.speedMult;
          }
          if (cfg.reloadReduce && cfg.reloadReduce > ally.special.auraReloadReduce) {
            ally.special.auraReloadReduce = cfg.reloadReduce;
          }
          if (cfg.regenPerSec && cfg.regenPerSec > ally.special.auraRegenPerSec) {
            ally.special.auraRegenPerSec = cfg.regenPerSec;
            // issue 2580：保留 -1（纯驻军光环源），仅行级遥测写入时守卫 >= 0
            regenProviderRow.set(ally.id, src.rowIndex);
          }
        }

        if (srcCovered > 0) {
          if (!src.special.custom) src.special.custom = {};
          src.special.custom.auraSourceActive = true;
        }
      }

      sideTel.auraCoveredNow = sideCovered.size;
      sideTel.auraSourceState = sources.length > 0 ? 1 : hadSourceSpawned[side] ? 2 : 0;
      if (sideCovered.size > sideTel.auraPeakCovered) sideTel.auraPeakCovered = sideCovered.size;
      if (sideCovered.size > 0) hadCoveredSide[side] = true;

      for (const [rIdx, rSet] of rowCovered.entries()) {
        const rt = sideTel.rows[rIdx];
        if (rt && rSet.size > rt.auraPeakCovered) rt.auraPeakCovered = rSet.size;
        if (rSet.size > 0) rowHadCovered[side].add(rIdx);
      }

      if (dt > 0 && regenProviderRow.size > 0) {
        for (let aIdx = 0; aIdx < allies.length; aIdx++) {
          const ally = allies[aIdx]!;
          const rate = ally.special.auraRegenPerSec;
          if (!(rate > 0) || !ally.alive || !(ally.hp > 0) || ally.hp >= ally.maxHp) continue;
          const heal = Math.min(ally.maxHp - ally.hp, rate * dt);
          if (heal > 0) {
            ally.hp += heal;
            sideTel.auraHealed += heal;
            const provRow = regenProviderRow.get(ally.id);
            const rt = provRow !== undefined && provRow >= 0 ? sideTel.rows[provRow] : undefined;
            if (rt) rt.auraHealed += heal;
            ctx.notifyUnitHealed?.(ally);
          }
        }
      }
    }
  };

  return {
    id: 'unit-aura',
    onSpawn(_ctx, unit) {
      if (!unitSpecialConfig(lookup, unit)?.unitAura) return;
      hadSourceSpawned[unit.side] = true;
      telemetry[unit.side].auraSourceState = 1;
      if (unit.spawnKind === 'garrison') pendingEjectAuraSync = true;
    },
    onBeforeTick(ctx, dt) {
      syncAllAuras(ctx, dt);
    },
    onAfterDamageCommit(ctx) {
      if (!pendingEjectAuraSync) return;
      pendingEjectAuraSync = false;
      syncAllAuras(ctx, 0);
    },
    onDeath(ctx, victim) {
      const cfg = unitSpecialConfig(lookup, victim)?.unitAura;
      if (!cfg) return;
      const side = victim.side;
      const sideTel = telemetry[side];
      const postT = Number((ctx.time + ctx.dt).toFixed(6));

      let anyRowSourceAlive = false;
      let anySideSourceAlive = false;
      for (let i = 0; i < ctx.units.length; i++) {
        const u = ctx.units[i]!;
        if (!u.alive || u.side !== side) continue;
        if (unitSpecialConfig(lookup, u)?.unitAura) {
          anySideSourceAlive = true;
          if (victim.rowIndex >= 0 && u.rowIndex === victim.rowIndex) anyRowSourceAlive = true;
        }
      }

      if (
        victim.rowIndex >= 0 &&
        !anyRowSourceAlive &&
        rowHadCovered[side].has(victim.rowIndex) &&
        !rowLostRecorded[side].has(victim.rowIndex)
      ) {
        const hasEligibleAlly = ctx.units.some((u) => u.alive && u.side === side && matchesAuraTarget(cfg, u));
        if (hasEligibleAlly) {
          rowLostRecorded[side].add(victim.rowIndex);
          const rt = sideTel.rows[victim.rowIndex];
          if (rt && rt.auraLostAt === null) rt.auraLostAt = postT;
        }
      }

      if (!anySideSourceAlive) {
        for (let i = 0; i < ctx.units.length; i++) {
          const u = ctx.units[i]!;
          if (!u.alive || u.side !== side) continue;
          u.special.auraSpeedMult = 1;
          u.special.auraReloadReduce = 0;
          u.special.auraRegenPerSec = 0;
          if (u.special.custom?.auraSourceActive) u.special.custom.auraSourceActive = false;
        }
        sideTel.auraCoveredNow = 0;
        sideTel.auraSourceState = 2;

        if (hadCoveredSide[side] && !lostRecordedSide[side]) {
          const auraCfgs = auraCfgsBySide[side];
          const hasAnyEligibleAlly = ctx.units.some((u) => u.alive && u.side === side && auraCfgs.some((ac) => matchesAuraTarget(ac, u)));
          if (hasAnyEligibleAlly) {
            lostRecordedSide[side] = true;
            sideTel.auraLostAt = postT;
            ctx.emitEffect({
              kind: SIM2D_EFFECT_KIND.AuraLost,
              x: victim.x,
              y: victim.y,
              radius: Math.min(cfg.range, 5),
              duration: 0.45,
            });
            ctx.recordEvent?.({
              kind: 'aura_source_lost',
              t: postT,
              side,
              rowIndex: victim.rowIndex,
              uid: victim.uid,
              x: victim.x,
              y: victim.y,
            });
            ctx.requestForceCapture?.();
          }
        }
      }
    },
  };
}
