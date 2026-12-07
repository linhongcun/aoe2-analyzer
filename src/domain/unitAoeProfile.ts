/**
 * Issue 1817 / Issue 1877: Pure DAT-driven effective splash radius (a=22), signed splash/trample damage (a=115),
 * and regular volley projectile count (a=102, never double-counting a=107) resolver.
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

export const AOE_EPS = 1e-9;
export const isAoeActive = (blast: number, damage: number): boolean => blast > AOE_EPS && Math.abs(damage) > AOE_EPS;
export const finiteOrZero = (value: number | undefined): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** Shared sequential eco attribute folder for a=22 / a=115 / a=102 across unitAoeProfile, meleeTrample, rangedAoe. */
export function applySequentialEcoAttr(base: number, eco: readonly DatEco[] | undefined, unitId: number, attr: number): number {
  let val = base;
  if (!eco?.length) return val;
  for (const item of eco) {
    if (item.a !== attr || !item.t?.includes(unitId) || typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
    if (item.op === 'set' || item.op === 'add' || item.op === 'mul') val = applyEffectValue(val, item.op, item.v);
  }
  return val;
}

export function activeCivBonusesFor(
  civ: string,
  age: number,
  selTechs: readonly Pick<Tech, 'en'>[],
  dat: Pick<DatFile, 'civs'> = DAT,
) {
  const selEn = new Set(selTechs.map((t) => t.en));
  return (dat.civs[civ]?.bonus ?? []).filter((entry) => entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selEn.has(reqEn))));
}

export const formatAoeRadius = (radius: number): string => String(Number(radius.toFixed(2)));
export const formatAoePercent = (ratio: number): string => String(Math.round(ratio * 1000) / 10);
export const formatAoeFixed = (damage: number): string => String(Number(Math.abs(damage).toFixed(2)));

/** Checks whether a single tech activates or modifies modeled blast/trample (a=22 / a=115) for a unit. */
export function techActivatesBlastAoe(
  unit: Pick<Unit, 'id' | 'blast' | 'blastDamage'>,
  tech: Pick<Tech, 'en'>,
  dat: Pick<DatFile, 'techs'> = DAT,
): boolean {
  const eco = dat.techs[tech.en]?.eco;
  if (!eco?.length) return false;
  const baseBlast = finiteOrZero(unit.blast);
  const baseDamage = finiteOrZero(unit.blastDamage);
  const nextBlast = applySequentialEcoAttr(baseBlast, eco, unit.id, 22);
  const nextDamage = applySequentialEcoAttr(baseDamage, eco, unit.id, 115);
  return (Math.abs(nextBlast - baseBlast) > AOE_EPS || Math.abs(nextDamage - baseDamage) > AOE_EPS) && isAoeActive(nextBlast, nextDamage);
}

/**
 * Pure DAT-driven effective AOE profile resolver:
 * folds baseline -> active civ bonuses -> selected techs in original .dat command order
 * for a=22 (splash radius), a=115 (signed splash/trample damage), and a=102 (regular volley projectiles).
 */
export function resolveUnitAoeProfile(
  unit: Pick<Unit, 'id' | 'blast' | 'blastDamage' | 'totalProjectiles' | 'hasSecondaryProjectile' | 'chargeType'>,
  civ: string,
  age: number,
  selTechs: readonly Pick<Tech, 'en'>[],
  dat: Pick<DatFile, 'civs' | 'techs'> = DAT,
): UnitAoeProfile {
  let blast = finiteOrZero(unit.blast);
  let blastDamage = finiteOrZero(unit.blastDamage);
  const baseProj = typeof unit.totalProjectiles === 'number' && Number.isFinite(unit.totalProjectiles) && unit.totalProjectiles > 1 ? unit.totalProjectiles : 1;
  let proj = baseProj;
  for (const entry of activeCivBonusesFor(civ, age, selTechs, dat)) {
    blast = applySequentialEcoAttr(blast, entry.eco, unit.id, 22);
    blastDamage = applySequentialEcoAttr(blastDamage, entry.eco, unit.id, 115);
    proj = applySequentialEcoAttr(proj, entry.eco, unit.id, 102);
  }
  const baseChargeType = unit.chargeType ?? 0;
  for (const tech of selTechs) {
    const eco = dat.techs[tech.en]?.eco;
    blast = applySequentialEcoAttr(blast, eco, unit.id, 22);
    blastDamage = applySequentialEcoAttr(blastDamage, eco, unit.id, 115);
    if (!isSingleShotChargeProjectileEco(eco, unit.id, resolveTechChargeGrant(eco, unit.id, baseChargeType))) {
      proj = applySequentialEcoAttr(proj, eco, unit.id, 102);
    }
  }
  return {
    effBlast: Number.isFinite(blast) ? Math.max(0, blast) : 0,
    blastDamage: Number.isFinite(blastDamage) ? (blastDamage === 0 ? 0 : blastDamage) : 0,
    baseProj,
    effProj: Number.isFinite(proj) ? Math.max(1, proj) : 1,
    hasSecondaryProjectile: unit.hasSecondaryProjectile === true,
  };
}
