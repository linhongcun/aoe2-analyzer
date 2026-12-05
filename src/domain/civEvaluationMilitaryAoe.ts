/**
 * Issue 1817 / Issue 1877: Civilization evaluation AOE multiplier approximation helpers.
 * Re-exports UnitAoeProfile and resolveUnitAoeProfile from the shared leaf module unitAoeProfile.ts
 * while keeping civ-evaluation scoring approximation constants strictly private to this module.
 */
import type { MilAxisKey } from './civEvaluationTypes';
import type { UnitAoeProfile } from './unitAoeProfile';

export { resolveUnitAoeProfile, type UnitAoeProfile } from './unitAoeProfile';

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
