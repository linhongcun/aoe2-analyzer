/**
 * 纯 .dat 驱动的单发主弹远程圆形溅射（Ranged Splash）与直线穿透（Pass-Through）
 * 准入谓词、来源归因与展示格式化模块。
 */
import { DAT, type DatFile } from './datEffects';
import { unitHasNormalAttack, type FighterPassThrough, type FighterRangedSplash } from './duelFighter';
import type { Tech, Unit } from './types';
import {
  activeCivBonusesFor,
  AOE_EPS,
  applySequentialEcoAttr,
  finiteOrZero,
  formatAoeFixed,
  formatAoePercent,
  formatAoeRadius,
  isAoeActive,
  resolveUnitAoeProfile,
  techActivatesBlastAoe,
} from './unitAoeProfile';

export {
  AOE_GEOM_EPS,
  applyPassThroughSecondary,
  applyRangedSplashSecondary,
  estimateMixedPassThroughExtraTargets,
  estimateMixedRangedSplashExtraTargets,
  estimatePassThroughExtraTargets,
  estimateRangedSplashExtraTargets,
  formationRankDepth,
  MAX_PASS_THROUGH_EXTRA_TARGETS,
  MAX_RANGED_SPLASH_EXTRA_TARGETS,
  PASS_THROUGH_RAY_DEPTH,
  passThroughExtraTargetCap,
  rangedSplashExtraTargetCap,
  type AoeVolleyRow,
} from './rangedAoeGeom';

export const DEFAULT_PASS_THROUGH_RATIO = 0.5;
export const PASS_THROUGH_ORIGIN_DAT_LONG = '游戏数据标定倍率';
export const PASS_THROUGH_ORIGIN_DAT_SHORT = '游戏数据标定';
export const PASS_THROUGH_ORIGIN_DEFAULT_LONG = '引擎默认倍率，游戏数据未单独标定';
export const PASS_THROUGH_ORIGIN_DEFAULT_SHORT = '引擎默认值';
export const formatRangedAoeRadius = formatAoeRadius;
export const formatRangedAoePercent = formatAoePercent;
export const formatRangedAoeFixed = formatAoeFixed;

export type RangedSplashSourceKind = 'intrinsic' | 'intrinsic-plus-tech' | 'tech' | 'civ';
export type PassThroughSourceKind = 'intrinsic' | 'tech';
export type PassThroughRatioSource = 'dat-unit' | 'dat-tech' | 'engine-default';

export interface TechAccBoostInfo {
  techId: number;
  techEn: string;
  techZh: string;
  from: number;
  to: number;
}

export interface RangedSplashInfo extends FighterRangedSplash {
  radius: number;
  damage: number;
  isFixedTrueDamage: boolean;
  sourceKind: RangedSplashSourceKind;
  baseRadius?: number;
  techDelta?: number;
  sourceLabel: string;
  sourceCompactLabel: string;
  sourceShortLabel: string;
  sourceTechId?: number;
  sourceTechEn?: string;
  sourceTechZh?: string;
  accBoost?: TechAccBoostInfo;
}

export interface PassThroughInfo extends FighterPassThrough {
  ratio: number;
  sourceKind: PassThroughSourceKind;
  sourceLabel: string;
  sourceShortLabel: string;
  sourceTechId?: number;
  sourceTechEn?: string;
  sourceTechZh?: string;
  ratioSource: PassThroughRatioSource;
  ratioOriginLong: string;
  ratioOriginShort: string;
  accBoost?: TechAccBoostInfo;
}

export type RangedSplashGateUnit = Pick<
  Unit,
  'rng' | 'atks' | 'rof' | 'totalProjectiles' | 'hasSecondaryProjectile' | 'chargeMultiProjectiles' | 'chargeType' | 'acc' | 'blastAttackLevel'
>;
export type PassThroughGateUnit = Pick<Unit, 'rng' | 'atks' | 'rof' | 'totalProjectiles' | 'hasSecondaryProjectile' | 'chargeMultiProjectiles' | 'acc'>;
export type PassThroughTechInput = Pick<Tech, 'id' | 'en' | 'zh'> & { civs?: readonly string[] };

export const isStandardRangedBlastLevel = (bal: number | undefined): boolean =>
  typeof bal === 'number' && Number.isInteger(bal) && (bal & 3) <= 2 && (bal & 0xfc) === 0;

export const passesStaticPassThroughGate = (unit: PassThroughGateUnit, effectiveRof: number): boolean =>
  unit.rng > 1 &&
  unitHasNormalAttack(unit) &&
  Number.isFinite(effectiveRof) &&
  effectiveRof > 0 &&
  !(typeof unit.totalProjectiles === 'number' && unit.totalProjectiles > 1) &&
  unit.hasSecondaryProjectile !== true &&
  unit.chargeMultiProjectiles !== true &&
  unit.acc > 0;

export const passesStaticRangedSplashGate = (unit: RangedSplashGateUnit, effectiveRof: number): boolean =>
  passesStaticPassThroughGate(unit, effectiveRof) && (unit.chargeType ?? 0) === 0 && isStandardRangedBlastLevel(unit.blastAttackLevel);

export function resolveRangedSplash(
  unit: RangedSplashGateUnit & Pick<Unit, 'id' | 'blast' | 'blastDamage'>,
  civ: string,
  age: number,
  selTechs: readonly Pick<Tech, 'id' | 'en' | 'zh'>[],
  effectiveRof: number = unit.rof,
  dat: Pick<DatFile, 'civs' | 'techs'> = DAT,
): RangedSplashInfo | null {
  if (!passesStaticRangedSplashGate(unit, effectiveRof)) return null;
  const profile = resolveUnitAoeProfile(unit, civ, age, selTechs, dat);
  if (!isAoeActive(profile.effBlast, profile.blastDamage)) return null;

  const baseBlast = finiteOrZero(unit.blast);
  const baseDamage = finiteOrZero(unit.blastDamage);
  const intrinsicActive = isAoeActive(baseBlast, baseDamage);

  let b = baseBlast,
    d = baseDamage,
    civActivated = false;
  for (const entry of activeCivBonusesFor(civ, age, selTechs, dat)) {
    const nb = applySequentialEcoAttr(b, entry.eco, unit.id, 22);
    const nd = applySequentialEcoAttr(d, entry.eco, unit.id, 115);
    if (!isAoeActive(nb, nd)) civActivated = false;
    else if (!isAoeActive(b, d) || Math.abs(nb - b) > AOE_EPS || Math.abs(nd - d) > AOE_EPS) civActivated = true;
    b = nb;
    d = nd;
  }
  const preTechBlast = b;
  const preTechActive = isAoeActive(b, d);

  let lastTech: Pick<Tech, 'id' | 'en' | 'zh'> | null = null;
  for (const tech of selTechs) {
    const eco = dat.techs[tech.en]?.eco;
    const nb = applySequentialEcoAttr(b, eco, unit.id, 22);
    const nd = applySequentialEcoAttr(d, eco, unit.id, 115);
    if (!isAoeActive(nb, nd)) lastTech = null;
    else if (!isAoeActive(b, d) || Math.abs(nb - b) > AOE_EPS || Math.abs(nd - d) > AOE_EPS) lastTech = tech;
    b = nb;
    d = nd;
  }

  const base = { radius: profile.effBlast, damage: profile.blastDamage, isFixedTrueDamage: profile.blastDamage < -AOE_EPS };
  if (intrinsicActive && lastTech) {
    const delta = profile.effBlast - preTechBlast;
    const label =
      Math.abs(delta) > AOE_EPS
        ? `固有 ${formatAoeRadius(preTechBlast)} 格，${lastTech.zh} ${delta >= 0 ? '+' : ''}${formatAoeRadius(delta)} 格`
        : `固有 + ${lastTech.zh}`;
    return {
      ...base,
      sourceKind: 'intrinsic-plus-tech',
      baseRadius: preTechBlast,
      techDelta: delta,
      sourceLabel: label,
      sourceCompactLabel: `固有 + ${lastTech.zh}`,
      sourceShortLabel: `固有 + ${lastTech.zh}`,
      sourceTechId: lastTech.id,
      sourceTechEn: lastTech.en,
      sourceTechZh: lastTech.zh,
    };
  }
  if (!intrinsicActive && lastTech) {
    return {
      ...base,
      sourceKind: 'tech',
      sourceLabel: `来自${lastTech.zh}`,
      sourceCompactLabel: `来自${lastTech.zh}`,
      sourceShortLabel: lastTech.zh,
      sourceTechId: lastTech.id,
      sourceTechEn: lastTech.en,
      sourceTechZh: lastTech.zh,
    };
  }
  if (!intrinsicActive && preTechActive && civActivated) {
    return { ...base, sourceKind: 'civ', sourceLabel: '文明加成', sourceCompactLabel: '文明加成', sourceShortLabel: '文明加成' };
  }
  return { ...base, sourceKind: 'intrinsic', sourceLabel: '固有', sourceCompactLabel: '固有', sourceShortLabel: '固有' };
}

export const isModeledRangedSplashTech = (
  unit: RangedSplashGateUnit & Pick<Unit, 'id' | 'blast' | 'blastDamage'>,
  tech: Pick<Tech, 'en'>,
  dat: Pick<DatFile, 'techs'> = DAT,
): boolean => passesStaticRangedSplashGate(unit, unit.rof) && techActivatesBlastAoe(unit, tech, dat);

export function resolvePassThrough(
  unit: PassThroughGateUnit & Pick<Unit, 'id' | 'projectilePassThrough' | 'projectilePassThroughRatio'>,
  civ: string,
  selTechs: readonly PassThroughTechInput[],
  effectiveRof: number = unit.rof,
  dat: Pick<DatFile, 'projectilePassThrough'> = DAT,
): PassThroughInfo | null {
  if (!passesStaticPassThroughGate(unit, effectiveRof)) return null;
  let techMatch: { tech: PassThroughTechInput; ratio: number } | null = null;
  let invalidMatchedTech = false;
  for (const tech of selTechs) {
    if (tech.civs && !tech.civs.includes(civ)) continue;
    const scope = dat.projectilePassThrough?.[tech.en];
    if (!scope || !scope.units.includes(unit.id)) continue;
    if (typeof scope.ratio !== 'number' || !Number.isFinite(scope.ratio) || scope.ratio <= AOE_EPS) {
      invalidMatchedTech = true;
      continue;
    }
    techMatch = { tech, ratio: scope.ratio };
    invalidMatchedTech = false;
  }
  if (techMatch) {
    return {
      ratio: techMatch.ratio,
      sourceKind: 'tech',
      sourceLabel: `来自${techMatch.tech.zh}`,
      sourceShortLabel: techMatch.tech.zh,
      sourceTechId: techMatch.tech.id,
      sourceTechEn: techMatch.tech.en,
      sourceTechZh: techMatch.tech.zh,
      ratioSource: 'dat-tech',
      ratioOriginLong: PASS_THROUGH_ORIGIN_DAT_LONG,
      ratioOriginShort: PASS_THROUGH_ORIGIN_DAT_SHORT,
    };
  }
  if (invalidMatchedTech || unit.projectilePassThrough !== true) return null;
  if (unit.projectilePassThroughRatio !== undefined) {
    if (typeof unit.projectilePassThroughRatio !== 'number' || !Number.isFinite(unit.projectilePassThroughRatio) || unit.projectilePassThroughRatio <= AOE_EPS)
      return null;
    return {
      ratio: unit.projectilePassThroughRatio,
      sourceKind: 'intrinsic',
      sourceLabel: '固有',
      sourceShortLabel: '固有',
      ratioSource: 'dat-unit',
      ratioOriginLong: PASS_THROUGH_ORIGIN_DAT_LONG,
      ratioOriginShort: PASS_THROUGH_ORIGIN_DAT_SHORT,
    };
  }
  return {
    ratio: DEFAULT_PASS_THROUGH_RATIO,
    sourceKind: 'intrinsic',
    sourceLabel: '固有',
    sourceShortLabel: '固有',
    ratioSource: 'engine-default',
    ratioOriginLong: PASS_THROUGH_ORIGIN_DEFAULT_LONG,
    ratioOriginShort: PASS_THROUGH_ORIGIN_DEFAULT_SHORT,
  };
}

export function isModeledPassThroughTech(
  unit: PassThroughGateUnit & Pick<Unit, 'id'>,
  tech: Pick<Tech, 'en'> & { civs?: readonly string[] },
  civ?: string,
  dat: Pick<DatFile, 'projectilePassThrough'> = DAT,
): boolean {
  if (!passesStaticPassThroughGate(unit, unit.rof)) return false;
  if (civ && tech.civs && !tech.civs.includes(civ)) return false;
  const scope = dat.projectilePassThrough?.[tech.en];
  return Boolean(scope && scope.units.includes(unit.id) && typeof scope.ratio === 'number' && Number.isFinite(scope.ratio) && scope.ratio > AOE_EPS);
}
