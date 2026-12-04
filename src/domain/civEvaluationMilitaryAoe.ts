/**
 * Issue 1817: DAT-driven area-effect and regular volley modeling helpers split from civEvaluationMilitaryMath.ts
 * to keep the military scoring modules below the repository line-count budget.
 */
import { DAT, type DatEco } from './datEffects';
import { isSingleShotChargeProjectileEco, resolveTechChargeGrant } from './duelUnmodeledEco';
import { applyEffectValue } from './numericEffects';
import type { MilAxisKey } from './civEvaluationTypes';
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

/** Issue 1817: Pure DAT-driven effective splash radius (a=22) and regular volley projectiles (a=102, never double-counting a=107). */
export function resolveUnitAoeProfile(unit: Unit, civ: string, age: number, selTechs: readonly Tech[]): UnitAoeProfile {
  const selEn = new Set(selTechs.map((t) => t.en));
  const activeBonuses = (DAT.civs[civ]?.bonus ?? []).filter((entry) => entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selEn.has(reqEn))));
  let blast = unit.blast ?? 0;
  const baseProj = (unit.totalProjectiles ?? 1) > 1 ? unit.totalProjectiles! : 1;
  let proj = baseProj;
  for (const entry of activeBonuses) {
    blast = applySequentialEcoAttr(blast, entry.eco, unit.id, 22);
    proj = applySequentialEcoAttr(proj, entry.eco, unit.id, 102);
  }
  const baseChargeType = unit.chargeType ?? 0;
  for (const tech of selTechs) {
    const eco = DAT.techs[tech.en]?.eco;
    blast = applySequentialEcoAttr(blast, eco, unit.id, 22);
    const chargeGrant = resolveTechChargeGrant(eco, unit.id, baseChargeType);
    if (!isSingleShotChargeProjectileEco(eco, unit.id, chargeGrant)) {
      proj = applySequentialEcoAttr(proj, eco, unit.id, 102);
    }
  }
  const rawBlastDamage = unit.blastDamage;
  return {
    effBlast: Number.isFinite(blast) ? Math.max(0, blast) : 0,
    blastDamage: typeof rawBlastDamage === 'number' && Number.isFinite(rawBlastDamage) ? rawBlastDamage : 0,
    baseProj,
    effProj: Number.isFinite(proj) ? Math.max(1, proj) : 1,
    hasSecondaryProjectile: unit.hasSecondaryProjectile === true,
  };
}

const SPLASH_TARGET_ASYMPTOTE = 0.8;
const SPLASH_HALF_RADIUS = 0.4;
const SPLASH_PROP_DAMAGE_CAP = 0.45;
const SPLASH_FIXED_RATIO_CAP = 0.6;
const SPLASH_BONUS_CAP = 0.27;
const SIEGE_SPLASH_SCALE = 0.35;
const PROJ_SECONDARY_WEIGHT = 0.24;
const PROJ_SCATTER_WEIGHT = 0.06;
const PROJ_BONUS_CAP = 0.28;

export function computeUnitAoeMultipliers(axis: MilAxisKey, effDps: number, rof: number, aoe?: UnitAoeProfile): { splashMult: number; projMult: number } {
  if (!aoe) return { splashMult: 1, projMult: 1 };
  let splashAdd = 0;
  if (aoe.effBlast > 0 && aoe.blastDamage !== 0 && effDps > 0) {
    const extraTargets = (SPLASH_TARGET_ASYMPTOTE * aoe.effBlast) / (aoe.effBlast + SPLASH_HALF_RADIUS);
    const perTarget =
      aoe.blastDamage > 0 ? Math.min(SPLASH_PROP_DAMAGE_CAP, aoe.blastDamage) : Math.min(SPLASH_FIXED_RATIO_CAP, Math.abs(aoe.blastDamage) / rof / effDps);
    const axisScale = axis === 'siege' ? SIEGE_SPLASH_SCALE : 1;
    splashAdd = Math.min(SPLASH_BONUS_CAP, extraTargets * perTarget * axisScale);
  }
  let projAdd = 0;
  if (aoe.effProj > 1) {
    const techExtra = Math.max(0, aoe.effProj - aoe.baseProj);
    projAdd =
      aoe.hasSecondaryProjectile || aoe.baseProj <= 1
        ? PROJ_SECONDARY_WEIGHT * Math.log2(aoe.effProj)
        : PROJ_SCATTER_WEIGHT * Math.log2(aoe.baseProj) + (techExtra > 0 ? PROJ_SECONDARY_WEIGHT * Math.log2(1 + techExtra / aoe.baseProj) : 0);
    projAdd = Math.min(PROJ_BONUS_CAP, projAdd);
  }
  return { splashMult: 1 + splashAdd, projMult: 1 + projAdd };
}
