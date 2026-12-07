/**
 * 纯 .dat 驱动的常规近战圆形践踏（Trample）识别、来源归因与展示格式化模块。
 */
import { estimateMixedTrampleExtraTargets, estimateTrampleExtraTargets, trampleExtraTargetCap } from './contactValidate';
import { DAT, type DatFile } from './datEffects';
import { unitHasNormalAttack, type FighterTrample } from './duelFighter';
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

export { trampleExtraTargetCap, estimateTrampleExtraTargets, estimateMixedTrampleExtraTargets };
export const formatTrampleRadius = formatAoeRadius;
export const formatTramplePercent = formatAoePercent;
export const formatTrampleFixed = formatAoeFixed;

export type MeleeTrampleSourceKind = 'intrinsic' | 'subform' | 'tech' | 'civ';

export interface MeleeTrampleInfo extends FighterTrample {
  radius: number;
  damage: number;
  isFixedTrueDamage: boolean;
  sourceKind: MeleeTrampleSourceKind;
  sourceLabel: string;
  sourceShortLabel: string;
  sourceTechId?: number;
  sourceTechEn?: string;
  sourceTechZh?: string;
}

type TrampleGateUnit = Pick<Unit, 'cls' | 'rng' | 'atks' | 'rof' | 'blastAttackLevel' | 'chargeType'>;
type TrampleResolveUnit = TrampleGateUnit & Pick<Unit, 'id' | 'blast' | 'blastDamage' | 'totalProjectiles' | 'hasSecondaryProjectile' | 'formOrigin'>;

const passesStaticMeleeTrampleGate = (unit: TrampleGateUnit, effectiveRof: number): boolean =>
  !unit.cls.includes(20) &&
  unit.rng <= 1 &&
  unitHasNormalAttack(unit) &&
  Number.isFinite(effectiveRof) &&
  effectiveRof > 0 &&
  unit.blastAttackLevel === 2 &&
  (unit.chargeType ?? 0) !== 3;

export function resolveMeleeTrample(
  unit: TrampleResolveUnit,
  civ: string,
  age: number,
  selTechs: readonly Pick<Tech, 'id' | 'en' | 'zh'>[],
  effectiveRof: number = unit.rof,
  dat: Pick<DatFile, 'civs' | 'techs'> = DAT,
): MeleeTrampleInfo | null {
  if (!passesStaticMeleeTrampleGate(unit, effectiveRof)) return null;
  const profile = resolveUnitAoeProfile(unit, civ, age, selTechs, dat);
  if (!isAoeActive(profile.effBlast, profile.blastDamage)) return null;

  const baseBlast = finiteOrZero(unit.blast);
  const baseDamage = finiteOrZero(unit.blastDamage);
  const base = { radius: profile.effBlast, damage: profile.blastDamage, isFixedTrueDamage: profile.blastDamage < -AOE_EPS };

  if (isAoeActive(baseBlast, baseDamage)) {
    const sub = unit.formOrigin?.kind === 'weapon';
    return { ...base, sourceKind: sub ? 'subform' : 'intrinsic', sourceLabel: sub ? '近战形态' : '固有', sourceShortLabel: sub ? '近战形态' : '固有' };
  }

  let b = baseBlast,
    d = baseDamage;
  type Unlock = { kind: 'civ' } | { kind: 'tech'; tech: Pick<Tech, 'id' | 'en' | 'zh'> } | null;
  let unlocked: Unlock = null;
  const step = (eco: DatFile['techs'][string]['eco'] | undefined, tag: NonNullable<Unlock>): Unlock => {
    const nb = applySequentialEcoAttr(b, eco, unit.id, 22);
    const nd = applySequentialEcoAttr(d, eco, unit.id, 115);
    const next = !isAoeActive(nb, nd) ? null : !isAoeActive(b, d) || Math.abs(nb - b) > AOE_EPS || Math.abs(nd - d) > AOE_EPS ? tag : unlocked;
    b = nb;
    d = nd;
    return next;
  };
  for (const entry of activeCivBonusesFor(civ, age, selTechs, dat)) unlocked = step(entry.eco, { kind: 'civ' });
  for (const tech of selTechs) unlocked = step(dat.techs[tech.en]?.eco, { kind: 'tech', tech });

  if (unlocked?.kind === 'tech') {
    return {
      ...base,
      sourceKind: 'tech',
      sourceLabel: `来自${unlocked.tech.zh}`,
      sourceShortLabel: unlocked.tech.zh,
      sourceTechId: unlocked.tech.id,
      sourceTechEn: unlocked.tech.en,
      sourceTechZh: unlocked.tech.zh,
    };
  }
  const isCiv = unlocked?.kind === 'civ';
  return { ...base, sourceKind: isCiv ? 'civ' : 'intrinsic', sourceLabel: isCiv ? '文明加成' : '固有', sourceShortLabel: isCiv ? '文明加成' : '固有' };
}

export function isModeledMeleeTrampleTech(
  unit: Pick<Unit, 'id' | 'cls' | 'rng' | 'atks' | 'rof' | 'blast' | 'blastDamage' | 'blastAttackLevel' | 'chargeType'>,
  tech: Pick<Tech, 'en'>,
  dat: Pick<DatFile, 'techs'> = DAT,
): boolean {
  return passesStaticMeleeTrampleGate(unit, unit.rof) && techActivatesBlastAoe(unit, tech, dat);
}
