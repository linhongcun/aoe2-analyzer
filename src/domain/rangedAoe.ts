/**
 * 纯 .dat 驱动的单发主弹远程圆形溅射（Ranged Splash）与直线穿透（Pass-Through）
 * 准入谓词、来源归因与展示格式化模块；一维几何与副伤结算由无 JSON 依赖的 rangedAoeGeom 共享转出。
 * 严格消费 unitAoeProfile 与 Issue 1919 冻结契约；零硬编码单位/科技/文明 ID，零 React/core.ts/civEvaluation* 依赖。
 */
import { DAT, type DatEco, type DatFile } from './datEffects';
import { unitHasNormalAttack, type FighterPassThrough, type FighterRangedSplash } from './duelFighter';
import { applyEffectValue } from './numericEffects';
import type { Tech, Unit } from './types';
import { resolveUnitAoeProfile, type UnitAoeProfile } from './unitAoeProfile';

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

/** SmartMode=0 固有直线穿透弹丸在 Genie 引擎中的默认副伤比例（未写入 units.json，由领域层单源披露）。 */
export const DEFAULT_PASS_THROUGH_RATIO = 0.5;
const EPS = 1e-9;

export const PASS_THROUGH_ORIGIN_DAT_LONG = '游戏数据标定倍率';
export const PASS_THROUGH_ORIGIN_DAT_SHORT = '游戏数据标定';
export const PASS_THROUGH_ORIGIN_DEFAULT_LONG = '引擎默认倍率，游戏数据未单独标定';
export const PASS_THROUGH_ORIGIN_DEFAULT_SHORT = '引擎默认值';

export type RangedSplashSourceKind = 'intrinsic' | 'intrinsic-plus-tech' | 'tech' | 'civ';
export type PassThroughSourceKind = 'intrinsic' | 'tech';
export type PassThroughRatioSource = 'dat-unit' | 'dat-tech' | 'engine-default';

export interface TechAccBoostInfo {
  techId: number;
  techEn: string;
  techZh: string;
  /** 百分比 0..100（如 75 -> 90、92 -> 100） */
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

function applySequentialEcoAttr(base: number, eco: readonly DatEco[] | undefined, unitId: number, attr: number): number {
  let val = base;
  if (!eco?.length) return val;
  for (const item of eco) {
    if (item.a !== attr || !item.t?.includes(unitId)) continue;
    if (typeof item.v !== 'number' || !Number.isFinite(item.v)) continue;
    if (item.op === 'set' || item.op === 'add' || item.op === 'mul') val = applyEffectValue(val, item.op, item.v);
  }
  return val;
}

const isSplashActive = (blast: number, damage: number): boolean => blast > EPS && Math.abs(damage) > EPS;
const finiteOrZero = (value: number | undefined): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** 标准远程溅射 blastAttackLevel：低 2 位 <= 2（0/1/2）且高位标志位为 0。 */
export function isStandardRangedBlastLevel(bal: number | undefined): boolean {
  return typeof bal === 'number' && Number.isInteger(bal) && (bal & 3) <= 2 && (bal & 0xfc) === 0;
}

/** 常规单主弹远程圆形溅射静态准入谓词（与近战 rng <= 1 严格互斥）。 */
export function passesStaticRangedSplashGate(unit: RangedSplashGateUnit, effectiveRof: number): boolean {
  return (
    unit.rng > 1 &&
    unitHasNormalAttack(unit) &&
    Number.isFinite(effectiveRof) &&
    effectiveRof > 0 &&
    !(typeof unit.totalProjectiles === 'number' && unit.totalProjectiles > 1) &&
    unit.hasSecondaryProjectile !== true &&
    unit.chargeMultiProjectiles !== true &&
    (unit.chargeType ?? 0) === 0 &&
    unit.acc > 0 &&
    isStandardRangedBlastLevel(unit.blastAttackLevel)
  );
}

/**
 * 常规单主弹直线穿透静态准入谓词：
 * 1. 不拦截 chargeType !== 0，确保马普切 2569/2571 常规主弹入模且保留 30s 减速黄卡；
 * 2. 检查基础 totalProjectiles，确保高棉 279/542/1120/1122 选 623 双箭弩仍入模且保留额外弹矢黄卡。
 */
export function passesStaticPassThroughGate(unit: PassThroughGateUnit, effectiveRof: number): boolean {
  return (
    unit.rng > 1 &&
    unitHasNormalAttack(unit) &&
    Number.isFinite(effectiveRof) &&
    effectiveRof > 0 &&
    !(typeof unit.totalProjectiles === 'number' && unit.totalProjectiles > 1) &&
    unit.hasSecondaryProjectile !== true &&
    unit.chargeMultiProjectiles !== true &&
    unit.acc > 0
  );
}

/** 格式化远程溅射半径（去除 .dat float32 尾数）。 */
export const formatRangedAoeRadius = (radius: number): string => String(Number(radius.toFixed(2)));
/** 格式化比例百分比（去除 float32 尾数，最多保留 1 位小数）。 */
export const formatRangedAoePercent = (ratio: number): string => String(Math.round(ratio * 1000) / 10);
/** 格式化无视护甲固定真伤数值（取绝对值并去除 float32 尾数）。 */
export const formatRangedAoeFixed = (damage: number): string => String(Number(Math.abs(damage).toFixed(2)));

/** 纯 .dat 解析给定单位在当前文明、时代与已选科技下是否具备已建模单发主弹远程圆形溅射。 */
export function resolveRangedSplash(
  unit: RangedSplashGateUnit & Pick<Unit, 'id' | 'blast' | 'blastDamage'>,
  civ: string,
  age: number,
  selTechs: readonly Pick<Tech, 'id' | 'en' | 'zh'>[],
  effectiveRof: number = unit.rof,
  dat: Pick<DatFile, 'civs' | 'techs'> = DAT,
): RangedSplashInfo | null {
  if (!passesStaticRangedSplashGate(unit, effectiveRof)) return null;
  const profile: UnitAoeProfile = resolveUnitAoeProfile(unit, civ, age, selTechs, dat);
  if (!isSplashActive(profile.effBlast, profile.blastDamage)) return null;

  const baseBlast = finiteOrZero(unit.blast);
  const baseDamage = finiteOrZero(unit.blastDamage);
  const intrinsicActive = isSplashActive(baseBlast, baseDamage);
  const selEn = new Set(selTechs.map((t) => t.en));
  const activeBonuses = (dat.civs[civ]?.bonus ?? []).filter((entry) => entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selEn.has(reqEn))));

  let b = baseBlast;
  let d = baseDamage;
  let civActivated = false;
  for (const entry of activeBonuses) {
    const nb = applySequentialEcoAttr(b, entry.eco, unit.id, 22);
    const nd = applySequentialEcoAttr(d, entry.eco, unit.id, 115);
    const nowActive = isSplashActive(nb, nd);
    if (!nowActive) civActivated = false;
    else if (!isSplashActive(b, d) || Math.abs(nb - b) > EPS || Math.abs(nd - d) > EPS) civActivated = true;
    b = nb;
    d = nd;
  }
  const preTechBlast = b;
  const preTechActive = isSplashActive(b, d);

  let lastTech: Pick<Tech, 'id' | 'en' | 'zh'> | null = null;
  for (const tech of selTechs) {
    const eco = dat.techs[tech.en]?.eco;
    const nb = applySequentialEcoAttr(b, eco, unit.id, 22);
    const nd = applySequentialEcoAttr(d, eco, unit.id, 115);
    const nowActive = isSplashActive(nb, nd);
    if (!nowActive) lastTech = null;
    else if (!isSplashActive(b, d) || Math.abs(nb - b) > EPS || Math.abs(nd - d) > EPS) lastTech = tech;
    b = nb;
    d = nd;
  }

  const base = { radius: profile.effBlast, damage: profile.blastDamage, isFixedTrueDamage: profile.blastDamage < -EPS };
  if (intrinsicActive && lastTech) {
    const delta = profile.effBlast - preTechBlast;
    const sign = delta >= 0 ? '+' : '';
    const sourceLabel =
      Math.abs(delta) > EPS
        ? `固有 ${formatRangedAoeRadius(preTechBlast)} 格，${lastTech.zh} ${sign}${formatRangedAoeRadius(delta)} 格`
        : `固有 + ${lastTech.zh}`;
    return {
      ...base,
      sourceKind: 'intrinsic-plus-tech',
      baseRadius: preTechBlast,
      techDelta: delta,
      sourceLabel,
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

/** 纯 .dat 判定某项科技对给定单位是否属于已建模单发主弹远程溅射科技。 */
export function isModeledRangedSplashTech(
  unit: RangedSplashGateUnit & Pick<Unit, 'id' | 'blast' | 'blastDamage'>,
  tech: Pick<Tech, 'en'>,
  dat: Pick<DatFile, 'techs'> = DAT,
): boolean {
  if (!passesStaticRangedSplashGate(unit, unit.rof)) return false;
  const eco = dat.techs[tech.en]?.eco;
  if (!eco?.length) return false;
  const baseBlast = finiteOrZero(unit.blast);
  const baseDamage = finiteOrZero(unit.blastDamage);
  const nextBlast = applySequentialEcoAttr(baseBlast, eco, unit.id, 22);
  const nextDamage = applySequentialEcoAttr(baseDamage, eco, unit.id, 115);
  return (Math.abs(nextBlast - baseBlast) > EPS || Math.abs(nextDamage - baseDamage) > EPS) && isSplashActive(nextBlast, nextDamage);
}

/**
 * 纯 .dat 解析给定单位在当前文明与已选科技下是否具备已建模单发主弹直线穿透。
 * fail-closed：非有限或 <= 0 倍率拒绝启用，绝不伪退 DEFAULT_PASS_THROUGH_RATIO。
 */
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
    if (typeof scope.ratio !== 'number' || !Number.isFinite(scope.ratio) || scope.ratio <= EPS) {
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
    if (typeof unit.projectilePassThroughRatio !== 'number' || !Number.isFinite(unit.projectilePassThroughRatio) || unit.projectilePassThroughRatio <= EPS) {
      return null;
    }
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

/** 纯 .dat 判定某项科技对给定单位是否属于已建模单发主弹直线穿透科技。 */
export function isModeledPassThroughTech(
  unit: PassThroughGateUnit & Pick<Unit, 'id'>,
  tech: Pick<Tech, 'en'> & { civs?: readonly string[] },
  civ?: string,
  dat: Pick<DatFile, 'projectilePassThrough'> = DAT,
): boolean {
  if (!passesStaticPassThroughGate(unit, unit.rof)) return false;
  if (civ && tech.civs && !tech.civs.includes(civ)) return false;
  const scope = dat.projectilePassThrough?.[tech.en];
  return Boolean(scope && scope.units.includes(unit.id) && typeof scope.ratio === 'number' && Number.isFinite(scope.ratio) && scope.ratio > EPS);
}
