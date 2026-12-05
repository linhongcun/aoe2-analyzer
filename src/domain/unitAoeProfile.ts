/**
 * Issue 1817 / Issue 1877: Pure DAT-driven effective splash radius (a=22), signed splash/trample damage (a=115),
 * and regular volley projectile count (a=102, never double-counting a=107) resolver.
 * Leaf domain module: zero React/UI, zero core.ts, zero civEvaluation*, zero duel* imports so both
 * civEvaluationMilitaryAoe and downstream duel trample modeling can consume it with zero runtime or type cycles.
 */
import { DAT, type DatEco, type DatFile } from './datEffects';
import { isSingleShotChargeProjectileEco, resolveTechChargeGrant } from './duelUnmodeledEco';
import { applyEffectValue } from './numericEffects';
import type { Tech, Unit } from './types';

export interface UnitAoeProfile {
  effBlast: number;
  blastDamage: number;
  baseProj: number;
  effProj: number;
  hasSecondaryProjectile: boolean;
}

function applySequentialEcoAttr(base: number, eco: readonly DatEco[] | undefined, unitId: number, attr: number): number {
  let val = base;
  if (!eco?.length) return val;
  for (const item of eco) {
    if (item.a !== attr || !item.t?.includes(unitId)) continue;
    if (typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
    if (item.op === 'set' || item.op === 'add' || item.op === 'mul') {
      val = applyEffectValue(val, item.op, item.v);
    }
  }
  return val;
}

/**
 * Pure DAT-driven effective AOE profile resolver:
 * folds baseline -> active civ bonuses -> selected techs in original .dat command order
 * for a=22 (splash radius), a=115 (signed splash/trample damage, preserving negative fixed-damage values),
 * and a=102 (regular volley projectiles).
 */
export function resolveUnitAoeProfile(
  unit: Pick<Unit, 'id' | 'blast' | 'blastDamage' | 'totalProjectiles' | 'hasSecondaryProjectile' | 'chargeType'>,
  civ: string,
  age: number,
  selTechs: readonly Pick<Tech, 'en'>[],
  dat: Pick<DatFile, 'civs' | 'techs'> = DAT,
): UnitAoeProfile {
  const selEn = new Set(selTechs.map((t) => t.en));
  const activeBonuses = (dat.civs[civ]?.bonus ?? []).filter((entry) => entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selEn.has(reqEn))));
  let blast = typeof unit.blast === 'number' && Number.isFinite(unit.blast) ? unit.blast : 0;
  let blastDamage = typeof unit.blastDamage === 'number' && Number.isFinite(unit.blastDamage) ? unit.blastDamage : 0;
  const baseProj = typeof unit.totalProjectiles === 'number' && Number.isFinite(unit.totalProjectiles) && unit.totalProjectiles > 1 ? unit.totalProjectiles : 1;
  let proj = baseProj;
  for (const entry of activeBonuses) {
    blast = applySequentialEcoAttr(blast, entry.eco, unit.id, 22);
    blastDamage = applySequentialEcoAttr(blastDamage, entry.eco, unit.id, 115);
    proj = applySequentialEcoAttr(proj, entry.eco, unit.id, 102);
  }
  const baseChargeType = unit.chargeType ?? 0;
  for (const tech of selTechs) {
    const eco = dat.techs[tech.en]?.eco;
    blast = applySequentialEcoAttr(blast, eco, unit.id, 22);
    blastDamage = applySequentialEcoAttr(blastDamage, eco, unit.id, 115);
    const chargeGrant = resolveTechChargeGrant(eco, unit.id, baseChargeType);
    if (!isSingleShotChargeProjectileEco(eco, unit.id, chargeGrant)) {
      proj = applySequentialEcoAttr(proj, eco, unit.id, 102);
    }
  }
  const signedBlastDamage = Number.isFinite(blastDamage) ? (blastDamage === 0 ? 0 : blastDamage) : 0;
  return {
    effBlast: Number.isFinite(blast) ? Math.max(0, blast) : 0,
    blastDamage: signedBlastDamage,
    baseProj,
    effProj: Number.isFinite(proj) ? Math.max(1, proj) : 1,
    hasSecondaryProjectile: unit.hasSecondaryProjectile === true,
  };
}
