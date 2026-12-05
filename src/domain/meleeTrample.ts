/**
 * 纯 .dat 驱动的常规近战圆形践踏（Trample）识别、来源归因与展示格式化模块。
 * 严格消费 unitAoeProfile 的 resolveUnitAoeProfile 契约；零硬编码单位/科技/文明 ID，零 core.ts/civEvaluation* 依赖。
 */
import { estimateMixedTrampleExtraTargets, estimateTrampleExtraTargets, trampleExtraTargetCap } from './contactValidate';
import { DAT, type DatEco, type DatFile } from './datEffects';
import { unitHasNormalAttack, type FighterTrample } from './duelFighter';
import { applyEffectValue } from './numericEffects';
import type { Tech, Unit } from './types';
import { resolveUnitAoeProfile, type UnitAoeProfile } from './unitAoeProfile';

export { trampleExtraTargetCap, estimateTrampleExtraTargets, estimateMixedTrampleExtraTargets };

const EPS = 1e-9;

export type MeleeTrampleSourceKind = 'intrinsic' | 'subform' | 'tech' | 'civ';

export interface MeleeTrampleInfo extends FighterTrample {
  /** 生效践踏半径（格，> 0） */
  radius: number;
  /** 有符号生效伤害系数（> 0 比例，< 0 无视护甲固定真伤） */
  damage: number;
  /** 是否为无视护甲固定真伤（damage < 0） */
  isFixedTrueDamage: boolean;
  sourceKind: MeleeTrampleSourceKind;
  /** 括号内来源短语：'来自皇家卫队' | '近战形态' | '固有' | '文明加成' */
  sourceLabel: string;
  /** 紧凑来源简名：'皇家卫队' | '近战形态' | '固有' | '文明加成' */
  sourceShortLabel: string;
  sourceTechId?: number;
  sourceTechEn?: string;
  sourceTechZh?: string;
}

type TrampleGateUnit = Pick<Unit, 'cls' | 'rng' | 'atks' | 'rof' | 'blastAttackLevel' | 'chargeType'>;
type TrampleResolveUnit = TrampleGateUnit & Pick<Unit, 'id' | 'blast' | 'blastDamage' | 'totalProjectiles' | 'hasSecondaryProjectile' | 'formOrigin'>;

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

function passesStaticMeleeTrampleGate(unit: TrampleGateUnit, effectiveRof: number): boolean {
  return (
    !unit.cls.includes(20) &&
    unit.rng <= 1 &&
    unitHasNormalAttack(unit) &&
    Number.isFinite(effectiveRof) &&
    effectiveRof > 0 &&
    unit.blastAttackLevel === 2 &&
    (unit.chargeType ?? 0) !== 3
  );
}

const isTrampleActive = (blast: number, damage: number): boolean => blast > EPS && Math.abs(damage) > EPS;

/**
 * 解析给定单位在当前文明、时代与已选科技下是否具备已建模常规近战圆形践踏，并推导纯数据来源标签。
 */
export function resolveMeleeTrample(
  unit: TrampleResolveUnit,
  civ: string,
  age: number,
  selTechs: readonly Pick<Tech, 'id' | 'en' | 'zh'>[],
  effectiveRof: number = unit.rof,
  dat: Pick<DatFile, 'civs' | 'techs'> = DAT,
): MeleeTrampleInfo | null {
  if (!passesStaticMeleeTrampleGate(unit, effectiveRof)) return null;
  const profile: UnitAoeProfile = resolveUnitAoeProfile(unit, civ, age, selTechs, dat);
  if (!isTrampleActive(profile.effBlast, profile.blastDamage)) return null;

  const baseBlast = typeof unit.blast === 'number' && Number.isFinite(unit.blast) ? unit.blast : 0;
  const baseDamage = typeof unit.blastDamage === 'number' && Number.isFinite(unit.blastDamage) ? unit.blastDamage : 0;

  let sourceKind: MeleeTrampleSourceKind;
  let sourceLabel: string;
  let sourceShortLabel: string;
  let sourceTechId: number | undefined;
  let sourceTechEn: string | undefined;
  let sourceTechZh: string | undefined;

  if (isTrampleActive(baseBlast, baseDamage)) {
    if (unit.formOrigin?.kind === 'weapon') {
      sourceKind = 'subform';
      sourceLabel = '近战形态';
      sourceShortLabel = '近战形态';
    } else {
      sourceKind = 'intrinsic';
      sourceLabel = '固有';
      sourceShortLabel = '固有';
    }
  } else {
    const selEn = new Set(selTechs.map((t) => t.en));
    const activeBonuses = (dat.civs[civ]?.bonus ?? []).filter(
      (entry) => entry.age <= age && (!entry.req.length || entry.req.every((reqEn) => selEn.has(reqEn))),
    );
    let b = baseBlast;
    let d = baseDamage;
    let unlocked: { kind: 'civ' } | { kind: 'tech'; tech: Pick<Tech, 'id' | 'en' | 'zh'> } | null = null;

    for (const entry of activeBonuses) {
      const nb = applySequentialEcoAttr(b, entry.eco, unit.id, 22);
      const nd = applySequentialEcoAttr(d, entry.eco, unit.id, 115);
      const wasActive = isTrampleActive(b, d);
      const nowActive = isTrampleActive(nb, nd);
      const changed = Math.abs(nb - b) > EPS || Math.abs(nd - d) > EPS;
      if (!nowActive) unlocked = null;
      else if (!wasActive || changed) unlocked = { kind: 'civ' };
      b = nb;
      d = nd;
    }

    for (const tech of selTechs) {
      const eco = dat.techs[tech.en]?.eco;
      const nb = applySequentialEcoAttr(b, eco, unit.id, 22);
      const nd = applySequentialEcoAttr(d, eco, unit.id, 115);
      const wasActive = isTrampleActive(b, d);
      const nowActive = isTrampleActive(nb, nd);
      const changed = Math.abs(nb - b) > EPS || Math.abs(nd - d) > EPS;
      if (!nowActive) unlocked = null;
      else if (!wasActive || changed) unlocked = { kind: 'tech', tech };
      b = nb;
      d = nd;
    }

    if (unlocked?.kind === 'tech') {
      sourceKind = 'tech';
      sourceLabel = `来自${unlocked.tech.zh}`;
      sourceShortLabel = unlocked.tech.zh;
      sourceTechId = unlocked.tech.id;
      sourceTechEn = unlocked.tech.en;
      sourceTechZh = unlocked.tech.zh;
    } else if (unlocked?.kind === 'civ') {
      sourceKind = 'civ';
      sourceLabel = '文明加成';
      sourceShortLabel = '文明加成';
    } else {
      sourceKind = 'intrinsic';
      sourceLabel = '固有';
      sourceShortLabel = '固有';
    }
  }

  return {
    radius: profile.effBlast,
    damage: profile.blastDamage,
    isFixedTrueDamage: profile.blastDamage < -EPS,
    sourceKind,
    sourceLabel,
    sourceShortLabel,
    ...(sourceTechId !== undefined ? { sourceTechId, sourceTechEn, sourceTechZh } : {}),
  };
}

/**
 * 纯 .dat 判定某项科技对给定单位是否属于已建模常规近战圆形践踏科技（遵循原序折叠与净值抵消）。
 */
export function isModeledMeleeTrampleTech(
  unit: Pick<Unit, 'id' | 'cls' | 'rng' | 'atks' | 'rof' | 'blast' | 'blastDamage' | 'blastAttackLevel' | 'chargeType'>,
  tech: Pick<Tech, 'en'>,
  dat: Pick<DatFile, 'techs'> = DAT,
): boolean {
  if (!passesStaticMeleeTrampleGate(unit, unit.rof)) return false;
  const eco = dat.techs[tech.en]?.eco;
  if (!eco?.length) return false;
  const baseBlast = typeof unit.blast === 'number' && Number.isFinite(unit.blast) ? unit.blast : 0;
  const baseDamage = typeof unit.blastDamage === 'number' && Number.isFinite(unit.blastDamage) ? unit.blastDamage : 0;
  const nextBlast = applySequentialEcoAttr(baseBlast, eco, unit.id, 22);
  const nextDamage = applySequentialEcoAttr(baseDamage, eco, unit.id, 115);
  const changed = Math.abs(nextBlast - baseBlast) > EPS || Math.abs(nextDamage - baseDamage) > EPS;
  return changed && isTrampleActive(nextBlast, nextDamage);
}

/** 格式化践踏半径（去除 .dat float32 尾数）。 */
export function formatTrampleRadius(radius: number): string {
  return String(Number(radius.toFixed(2)));
}

/** 格式化比例践踏百分比（去除 float32 尾数，最多保留 1 位小数）。 */
export function formatTramplePercent(damage: number): string {
  return String(Math.round(damage * 1000) / 10);
}

/** 格式化无视护甲固定真伤数值（取绝对值并去除 float32 尾数）。 */
export function formatTrampleFixed(damage: number): string {
  return String(Number(Math.abs(damage).toFixed(2)));
}
