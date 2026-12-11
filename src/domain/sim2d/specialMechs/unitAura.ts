/**
 * issue 2045：外放英雄与百夫长光环（ca=32：百夫长 1790/1792、曹操 1954、刘备 1966、孙坚 1978）。
 * 纯外放不含自身个体、同类/同源不叠加取最优（精锐覆盖普通）、刘备光环治疗与自身 regen 彻底分账、最后光环源阵亡当 tick 立即撤销并强制落帧。
 */
import {
  SIM2D_EFFECT_KIND,
  type Sim2dHook,
  type Sim2dInput,
  type Sim2dRowSpecialConfig,
  type Sim2dRowUnitAuraConfig,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dSpecialTelemetry,
} from '../types';

const RANGE_EPS = 1e-6;

function rowSpecial(input: Sim2dInput, u: Sim2dRuntimeUnit): Sim2dRowSpecialConfig | undefined {
  const rows = u.side === 'a' ? input.a : input.b;
  return rows[u.rowIndex]?.special;
}

function matchesAuraTarget(cfg: Sim2dRowUnitAuraConfig, ally: Sim2dRuntimeUnit): boolean {
  if (ally.entityKind === 'building') return false;
  if (cfg.targetUnits?.length && cfg.targetUnits.includes(ally.uid)) return true;
  if (cfg.targetClasses?.length && ally.datClass !== undefined && cfg.targetClasses.includes(ally.datClass)) return true;
  return false;
}

export function createUnitAuraHook(input: Sim2dInput, telemetry: Sim2dSpecialTelemetry): Sim2dHook {
  const hasAuraSourceRow: Record<Sim2dSide, boolean> = {
    a: input.a.some((r) => Boolean(r.special?.unitAura) && r.count > 0),
    b: input.b.some((r) => Boolean(r.special?.unitAura) && r.count > 0),
  };
  const hadCoveredSide: Record<Sim2dSide, boolean> = { a: false, b: false };
  const lostRecordedSide: Record<Sim2dSide, boolean> = { a: false, b: false };
  const rowHadCovered: Record<Sim2dSide, Set<number>> = { a: new Set(), b: new Set() };
  const rowLostRecorded: Record<Sim2dSide, Set<number>> = { a: new Set(), b: new Set() };

  return {
    id: 'unit-aura',
    onBeforeTick(ctx, dt) {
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
        if (!hasAuraSourceRow[side]) {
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
          if (!u.isDynamicSpawn && rowSpecial(input, u)?.unitAura) sources.push(u);
        }

        const sideCovered = new Set<number>();
        const rowCovered = new Map<number, Set<number>>();
        const regenProviderRow = new Map<number, number>();

        for (let sIdx = 0; sIdx < sources.length; sIdx++) {
          const src = sources[sIdx]!;
          const cfg = rowSpecial(input, src)!.unitAura!;
          const rMax = cfg.range + RANGE_EPS;
          const r2 = rMax * rMax;
          let srcCovered = 0;
          let rSet = rowCovered.get(src.rowIndex);
          if (!rSet) {
            rSet = new Set<number>();
            rowCovered.set(src.rowIndex, rSet);
          }

          for (let aIdx = 0; aIdx < allies.length; aIdx++) {
            const ally = allies[aIdx]!;
            if (ally.id === src.id || !matchesAuraTarget(cfg, ally)) continue;
            const dx = ally.x - src.x;
            const dy = ally.y - src.y;
            if (dx * dx + dy * dy > r2) continue;

            srcCovered++;
            sideCovered.add(ally.id);
            rSet.add(ally.id);

            if (cfg.speedMult && cfg.speedMult > ally.special.auraSpeedMult) {
              ally.special.auraSpeedMult = cfg.speedMult;
            }
            if (cfg.reloadReduce && cfg.reloadReduce > ally.special.auraReloadReduce) {
              ally.special.auraReloadReduce = cfg.reloadReduce;
            }
            if (cfg.regenPerSec && cfg.regenPerSec > ally.special.auraRegenPerSec) {
              ally.special.auraRegenPerSec = cfg.regenPerSec;
              regenProviderRow.set(ally.id, src.rowIndex);
            }
          }

          if (srcCovered > 0) {
            if (!src.special.custom) src.special.custom = {};
            src.special.custom.auraSourceActive = true;
          }
        }

        sideTel.auraCoveredNow = sideCovered.size;
        sideTel.auraSourceState = sources.length > 0 ? 1 : 2;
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
            if (!(rate > 0) || !(ally.hp > 0) || ally.hp >= ally.maxHp) continue;
            const heal = Math.min(ally.maxHp - ally.hp, rate * dt);
            if (heal > 0) {
              ally.hp += heal;
              sideTel.auraHealed += heal;
              const provRow = regenProviderRow.get(ally.id);
              const rt = provRow !== undefined ? sideTel.rows[provRow] : undefined;
              if (rt) rt.auraHealed += heal;
            }
          }
        }
      }
    },
    onDeath(ctx, victim) {
      if (victim.isDynamicSpawn) return;
      const cfg = rowSpecial(input, victim)?.unitAura;
      if (!cfg) return;
      const side = victim.side;
      const sideTel = telemetry[side];
      const postT = Number((ctx.time + ctx.dt).toFixed(6));

      let anyRowSourceAlive = false;
      let anySideSourceAlive = false;
      for (let i = 0; i < ctx.units.length; i++) {
        const u = ctx.units[i]!;
        if (!u.alive || u.side !== side || u.isDynamicSpawn) continue;
        if (rowSpecial(input, u)?.unitAura) {
          anySideSourceAlive = true;
          if (u.rowIndex === victim.rowIndex) anyRowSourceAlive = true;
        }
      }

      if (!anyRowSourceAlive && rowHadCovered[side].has(victim.rowIndex) && !rowLostRecorded[side].has(victim.rowIndex)) {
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
          const sideRows = side === 'a' ? input.a : input.b;
          const auraCfgs = sideRows.map((r) => r.special?.unitAura).filter((c): c is Sim2dRowUnitAuraConfig => Boolean(c));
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
