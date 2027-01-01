/**
 * 科技体检目标相关性汇总与四桶互斥分类器（issue 2585）。
 * Step 0 先统一汇总 7 路目标级实证信号，再分离 isTargetRelevant 与 pkApplicable。
 * 严禁静态导入 src/data/core.ts 或 React。
 */
import { BALLISTICS_TECH_ID, ballisticsScope } from './ballistics';
import { DAT, type DatEco } from './datEffects';
import { unitHasNormalAttack, unitIsNonAttackingCaster } from './duelFighter';
import { getProjectileGuidanceScope, hasPositiveDamageReflection, hasPositiveExtraProjectiles, hasPositiveRegen, hasPositiveSplash, hasProjectilePassThrough, hasProjectilePoison, isSingleShotChargeProjectileEco, projectileGuidanceLabel, resolveTechChargeGrant, type TechChargeGrant } from './duelUnmodeledEco';
import { CIV_TECH_EXTRAS, TECH_EFFECTS } from './effects';
import { AGE_ZH } from './ratings';
import { scriptedTechMechanism } from './scriptedUnmodeled';
import { computeSecondaryProjectileExtraCount } from './secondaryProjectileModel';
import { NON_HTK_DIM_LABELS, type AuditClassification, type AuditNonHtkDim, type AuditOutOfScopeKind } from './simTechAuditTypes';
import { CONDITIONAL_TRAINING_FAMILIES } from './trainingUnlocks';
import type { Effect, Tech, Unit } from './types';
import { isUnitCostAttribute } from './unitCostAttrs';
import { trainingSites } from './unitTrainingSites';

export const BUILDING_ONLY_BONUS_CLASSES: ReadonlySet<string> = new Set(['城堡', '城墙/城门', '所有建筑', '标准建筑', '石质防御']);

export const DEFAULT_BUILDING_NAMES: Readonly<Record<number, string>> = Object.freeze({
  12: '兵营', 45: '船坞', 49: '攻城武器厂', 68: '磨坊', 70: '房屋', 79: '瞭望箭塔', 82: '城堡', 84: '市场',
  87: '靶场', 101: '马厩', 103: '铁匠铺', 104: '修道院', 109: '城镇中心', 199: '养鱼场', 209: '大学', 562: '伐木场',
  584: '采矿场', 1251: '营垒', 1665: '城楼', 1806: '强化教堂', 2556: '聚落',
});

const CONVERSION_SPEED_RES = new Set([176, 177, 180, 181, 182]);
const CONVERSION_RESIST_RES = new Set([178, 179]);
const MONASTERY_CASTER_TECH_IDS = new Set([316, 319, 439, 438, 492]);
const VILLAGER_ONLY_ECO_TECH_IDS = new Set([754, 629, 755]);
const CONDITIONAL_UNLOCK_MAP = new Map<number, { civ: string; building: number; units: Set<number> }>();
for (const fam of CONDITIONAL_TRAINING_FAMILIES) {
  const units = new Set<number>();
  for (const [primary, alt] of fam.pairs) { units.add(primary); units.add(alt); }
  CONDITIONAL_UNLOCK_MAP.set(fam.tech, { civ: fam.civ, building: fam.building, units });
}

export interface AuditProdBuildingMatch {
  readonly matchedIds: readonly number[];
  readonly matchedLabels: readonly string[];
  readonly unmatchedTechBuildingIds: readonly number[];
  readonly unitBuildingLabels: readonly string[];
  readonly hasPartialSiteMatch: boolean;
}

export interface AuditTechSignals {
  readonly activeEf: readonly Effect[];
  readonly hasModeledSecondaryVolley: boolean;
  readonly delayedExtraAge: number | null;
  readonly hasActualCost: boolean;
  readonly rawCostHitZeroDelta: boolean;
  readonly hasScopedUnmodeled: boolean;
  readonly bScope: 'normal' | 'charge-only' | null;
  readonly hasUnitWorkRate: boolean;
  readonly hasUnitPopSpace: boolean;
  readonly hasUnitCarry: boolean;
  readonly hasUnitFaith: boolean;
  readonly hasUnitGarrisonHeal: boolean;
  readonly hasOtherUnitEco: boolean;
  readonly hasMatchingProdSpeed: boolean;
  readonly wrongBuildingWorkRate: boolean;
  readonly prodMatch: AuditProdBuildingMatch;
  readonly scopedResSpecial: string | null;
  readonly isTargetRelevant: boolean;
  readonly pkApplicable: boolean;
  readonly nonHtkDims: readonly AuditNonHtkDim[];
  readonly hasRofOrAcc: boolean;
  readonly isPureCombatEffects: boolean;
  readonly specialMechanisms: readonly string[];
  readonly outOfScopeKind: AuditOutOfScopeKind | null;
  readonly outOfScopeNote: string | null;
  readonly scopeTargetHint: string;
}

const buildingName = (id: number, buildingById?: Readonly<Record<number, { zh: string }>>): string =>
  buildingById?.[id]?.zh ?? DEFAULT_BUILDING_NAMES[id] ?? `建筑 #${id}`;

const isMonkUnit = (unit: Pick<Unit, 'id' | 'atks' | 'armc'>): boolean =>
  unit.id === 125 || unit.id === 775 || unitIsNonAttackingCaster(unit);

function resolveActiveEffectsForAge(unit: Unit, civ: string, age: number, techEn: string) {
  const baseEf = (TECH_EFFECTS[techEn] ?? []).filter(([pred]) => pred(unit)).flatMap(([, fx]) => fx);
  const matchingExtras = (CIV_TECH_EXTRAS[civ]?.[techEn] ?? []).filter((x) => !x.b && x.pred(unit));
  const activeExtras = matchingExtras.filter((x) => x.age <= age).flatMap((x) => x.fx);
  const activeEf = activeExtras.length ? [...baseEf, ...activeExtras] : baseEf;
  const delayedExtraAge = activeEf.length === 0 && matchingExtras.length > 0 ? Math.min(...matchingExtras.map((x) => x.age)) : null;
  return { activeEf, delayedExtraAge };
}

function isPureCombatEffect(ef: Effect): boolean {
  if (ef.s === 'hp' || ef.s === 'atk' || ef.s === 'ma' || ef.s === 'pa' || ef.s === 'armc' || ef.s === 'bdr') return true;
  if (ef.s === 'ca') return ef.op === 'add' && (Math.trunc(Math.abs(ef.v)) === 1 || Math.trunc(Math.abs(ef.v)) === 2 || Math.trunc(Math.abs(ef.v)) === 3);
  return ef.s === 'bonus' && !BUILDING_ONLY_BONUS_CLASSES.has(ef.vs);
}

function collectSpecialMechanismLabels(
  tech: Tech, unit: Unit, civ: string, bScope: 'normal' | 'charge-only' | null,
  hasModeledSecondaryVolley: boolean, techChargeGrant: TechChargeGrant | null,
  hasUnitWorkRate: boolean, hasUnitFaith: boolean, hasUnitGarrisonHeal: boolean, hasOtherUnitEco: boolean, scopedResSpecial: string | null,
): { labels: string[]; hasRemainingUnmodeled: boolean } {
  const labels: string[] = [];
  let hasRemainingUnmodeled = false;
  const add = (label: string, countsAsUnmodeled = false) => {
    if (label && !labels.includes(label)) labels.push(label);
    if (countsAsUnmodeled) hasRemainingUnmodeled = true;
  };
  if (bScope === 'normal') add('弹道学提前量');
  else if (bScope === 'charge-only') add('弹道学（仅蓄力远程攻击适用）');
  if (hasProjectilePoison(tech.en, unit.id)) add('命中后持续伤害', true);
  if (hasProjectilePassThrough(tech.en, unit.id)) add('直线穿透', true);
  const guidance = getProjectileGuidanceScope(tech.en);
  if (guidance && tech.civs.includes(civ) && guidance.units.includes(unit.id)) {
    const gLabel = projectileGuidanceLabel(guidance);
    if (gLabel) add(gLabel, true);
  }
  const scripted = scriptedTechMechanism(tech.en);
  if (scripted && tech.civs.includes(civ) && (scripted.units?.includes(unit.id) || (scripted.armorClasses?.length && unit.cls.some((c) => scripted.armorClasses!.includes(c))))) {
    add(scripted.label, true);
  }
  const eco = DAT.techs[tech.en]?.eco;
  if (eco?.length) {
    if (hasPositiveSplash(eco, unit.id)) add('践踏 / 溅射伤害', true);
    // 严格保持既有导出首次引用顺序，避免 domain-effects 与 duel-shared 发生别名轮换。
    const hasExtraProj = hasPositiveExtraProjectiles(eco, unit.id);
    const hasRegen = hasPositiveRegen(eco, unit.id);
    const hasReflect = hasPositiveDamageReflection(eco, unit.id);
    if (hasExtraProj && !isSingleShotChargeProjectileEco(eco, unit.id, techChargeGrant)) {
      if (!hasModeledSecondaryVolley) add('额外弹矢', true);
      else if (unit.secondaryProjectile?.passThrough === true) add('群战穿透', true);
    }
    if (hasRegen) add('生命回复', true);
    if (hasReflect) add('近战伤害反弹', true);
    if (techChargeGrant !== null) add('充能攻击', true);
    if (eco.some((e) => e.a === 63 && e.t?.includes(unit.id) && (Math.trunc(Math.abs(e.v)) & ~3) !== 0)) add('特殊能力标记', true);
  }
  if (hasUnitWorkRate) add(unit.id === 1811 ? '治疗加速' : unit.id === 331 ? '打包 / 拆装加速' : '自身工作效率提升');
  if (hasUnitFaith) add('信仰恢复加速');
  if (hasUnitGarrisonHeal) add('驻扎回血加速');
  if (hasOtherUnitEco) add('特殊触发事件');
  if (scopedResSpecial) add(scopedResSpecial);
  return { labels, hasRemainingUnmodeled };
}

function matchUnitProductionBuildings(
  owner: Unit, civ: string, eco: readonly DatEco[], techById: Readonly<Record<number, Tech>>, buildingById?: Readonly<Record<number, { zh: string }>>,
): AuditProdBuildingMatch {
  const sites = trainingSites(owner, civ);
  const unitSites: { id: number; label: string }[] = [];
  if (sites?.kind === 'available') {
    unitSites.push({ id: sites.primary.building, label: buildingName(sites.primary.building, buildingById) });
    for (const addSite of sites.additional ?? []) {
      if (addSite.civ === civ) unitSites.push({ id: addSite.building, label: buildingName(addSite.building, buildingById) });
    }
    if (sites.conditional && sites.conditional.civ === civ) {
      const unlockName = techById[sites.conditional.tech]?.zh ?? `科技 ${sites.conditional.tech}`;
      unitSites.push({ id: sites.conditional.building, label: `${buildingName(sites.conditional.building, buildingById)}（需${unlockName}）` });
    }
  } else if (sites === null) {
    unitSites.push({ id: owner.b, label: buildingName(owner.b, buildingById) });
  }
  const isBuildingTarget = (id: number) =>
    buildingById ? Object.hasOwn(buildingById, id) || Object.hasOwn(DEFAULT_BUILDING_NAMES, id) : Object.hasOwn(DEFAULT_BUILDING_NAMES, id);
  const techBuildingIds = [...new Set(eco.filter((e) => e.a === 13 && e.unit != null && isBuildingTarget(e.unit)).flatMap((e) => e.t ?? []))];
  const techBldSet = new Set(techBuildingIds);
  const matched = unitSites.filter((s) => techBldSet.has(s.id));
  const unitBldSet = new Set(unitSites.map((s) => s.id));
  return {
    matchedIds: matched.map((m) => m.id),
    matchedLabels: matched.map((m) => m.label),
    unmatchedTechBuildingIds: techBuildingIds.filter((id) => !unitBldSet.has(id)),
    unitBuildingLabels: unitSites.map((s) => s.label),
    hasPartialSiteMatch: matched.length > 0 && matched.length < unitSites.length,
  };
}

function resolveScopedResSpecial(
  tech: Tech, unit: Unit, civ: string, eco: readonly DatEco[], buildingById?: Readonly<Record<number, { zh: string }>>,
): string | null {
  const unlock = CONDITIONAL_UNLOCK_MAP.get(tech.id);
  if (unlock && unlock.civ === civ && unlock.units.has(unit.id)) return `解锁${buildingName(unlock.building, buildingById)}训练`;
  if (tech.id === 28) return unit.id === 125 ? '僧侣自动群疗' : null;
  if (VILLAGER_ONLY_ECO_TECH_IDS.has(tech.id)) {
    return unit.id !== 83 ? null : tech.id === 754 ? '农夫产金' : tech.id === 629 ? '伐木工产金' : '村民转化战斗单位';
  }
  if (tech.id === 1061) return unit.id !== 83 && !unit.cls.includes(16) && unitHasNormalAttack(unit) ? '军士屯田产食' : null;
  if (tech.id === 492 || eco.some((e) => e.res !== undefined && CONVERSION_SPEED_RES.has(e.res))) return isMonkUnit(unit) ? '招降加速' : null;
  if (MONASTERY_CASTER_TECH_IDS.has(tech.id)) return isMonkUnit(unit) ? '修道院招降机制' : null;
  if (tech.id === 756 || tech.id === 45 || tech.id === 46 || eco.some((e) => e.res !== undefined && CONVERSION_RESIST_RES.has(e.res))) {
    return unit.cls.includes(16) ? null : '抗招降强化';
  }
  return null;
}

function guessScopeTargetHint(tech: Tech, buildingById?: Readonly<Record<number, { zh: string }>>): string {
  if (tech.id === 754) return '农夫';
  if (tech.id === 629) return '伐木工';
  if (tech.id === 755) return '村民';
  if (tech.id === 28 || tech.id === 492) return '僧侣';
  if (tech.id === 1061) return '陆战军事单位';
  if (tech.id === 835) return '含食物训练费的单位';
  if (tech.id === 924) return '骑兵、骑射手与战象';
  return `${buildingName(tech.b, buildingById)}相关单位或建筑`;
}

/** Step 0：在任何范围排除之前，对 (myUnit, myOwner, myCiv, myAge, tech) 汇总全部 7 路目标级实证信号。 */
export function inspectAuditTechSignals(input: {
  tech: Tech; myUnit: Unit; myOwner: Unit; myCiv: string; myAge: number;
  costTechIds: ReadonlySet<number>; scopedUnmodeledIds: ReadonlySet<number>;
  techById: Readonly<Record<number, Tech>>; buildingById?: Readonly<Record<number, { zh: string }>>;
}): AuditTechSignals {
  const { tech, myUnit, myOwner, myCiv, myAge, costTechIds, scopedUnmodeledIds, techById, buildingById } = input;
  const eco = DAT.techs[tech.en]?.eco ?? [];
  const { activeEf, delayedExtraAge } = resolveActiveEffectsForAge(myUnit, myCiv, myAge, tech.en);
  const hasActualCost = costTechIds.has(tech.id);
  const rawCostHitZeroDelta = !hasActualCost && eco.some((e) => isUnitCostAttribute(e.a) && (e.t?.includes(myUnit.id) || e.t?.includes(myOwner.id)));
  const hasModeledSecondaryVolley =
    Boolean(myUnit.secondaryProjectile) &&
    computeSecondaryProjectileExtraCount(myCiv, myAge, myUnit, [tech]) >
      computeSecondaryProjectileExtraCount(myCiv, myAge, myUnit, []);
  const bScope = tech.id === BALLISTICS_TECH_ID ? ballisticsScope(myUnit.id) : null;
  const techChargeGrant = resolveTechChargeGrant(eco, myUnit.id, myUnit.chargeType ?? 0);

  let hasUnitWorkRate = false, hasUnitPopSpace = false, hasUnitCarry = false;
  let hasUnitFaith = false, hasUnitGarrisonHeal = false, hasOtherUnitEco = false;
  for (const e of eco) {
    if (!(e.t?.includes(myUnit.id) || e.t?.includes(myOwner.id))) continue;
    if (e.a === undefined || isUnitCostAttribute(e.a) || [22, 24, 62, 63, 102, 107, 109, 118].includes(e.a)) continue;
    if (techChargeGrant !== null && (e.a === 59 || e.a === 60 || e.a === 61)) continue;
    if (e.a === 13) hasUnitWorkRate = true;
    else if (e.a === 110) hasUnitPopSpace = true;
    else if (e.a === 14) hasUnitCarry = true;
    else if (e.a === 10) hasUnitFaith = true;
    else if (e.a === 108) hasUnitGarrisonHeal = true;
    else hasOtherUnitEco = true;
  }
  // 草药等建筑级驻扎回血加成（a=108）目标为建筑而非僧侣单位 ID，对僧侣仍须保留驻扎回血机制说明
  if (!hasUnitGarrisonHeal && isMonkUnit(myUnit) && eco.some((e) => e.a === 108)) hasUnitGarrisonHeal = true;

  const prodMatch = matchUnitProductionBuildings(myOwner, myCiv, eco, techById, buildingById);
  const hasMatchingProdSpeed = prodMatch.matchedIds.length > 0;
  const wrongBuildingWorkRate = !hasUnitWorkRate && (hasMatchingProdSpeed || prodMatch.unmatchedTechBuildingIds.length > 0) && !hasMatchingProdSpeed;
  const scopedResSpecial = resolveScopedResSpecial(tech, myUnit, myCiv, eco, buildingById);

  const dimSet = new Set<AuditNonHtkDim>();
  let hasRofOrAcc = false;
  let allPure = activeEf.length > 0 || hasModeledSecondaryVolley;
  for (const ef of activeEf) {
    if (!isPureCombatEffect(ef)) allPure = false;
    if (ef.s === 'rof') { hasRofOrAcc = true; dimSet.add('rof'); }
    else if (ef.s === 'acc') { hasRofOrAcc = true; dimSet.add('acc'); }
    else if (ef.s === 'rng' || ef.s === 'minr' || ef.s === 'spd' || ef.s === 'los' || ef.s === 'bt' || ef.s === 'gar' || ef.s === 'barm') dimSet.add(ef.s);
    else if (ef.s === 'bonus' && BUILDING_ONLY_BONUS_CLASSES.has(ef.vs)) dimSet.add('buildingBonus');
  }
  if (hasActualCost) dimSet.add('cost');
  if (hasMatchingProdSpeed) dimSet.add('trainSpeed');
  if (hasUnitPopSpace) dimSet.add('popSpace');
  if (hasUnitCarry) dimSet.add('carry');

  const { labels: specialMechanisms, hasRemainingUnmodeled } = collectSpecialMechanismLabels(
    tech, myUnit, myCiv, bScope, hasModeledSecondaryVolley, techChargeGrant,
    hasUnitWorkRate, hasUnitFaith, hasUnitGarrisonHeal, hasOtherUnitEco, scopedResSpecial,
  );
  // 域级目标作用域未建模战斗机制（如 573/1379，以及亚美尼亚/勃艮第等 910）在优先级 1 之前计算
  const hasScopedUnmodeled = scopedUnmodeledIds.has(tech.id)
    ? !hasModeledSecondaryVolley || hasRemainingUnmodeled
    : Boolean(hasModeledSecondaryVolley && myUnit.secondaryProjectile?.passThrough === true);

  const isTargetRelevant =
    activeEf.length > 0 || hasModeledSecondaryVolley || hasActualCost || hasScopedUnmodeled || bScope !== null ||
    hasUnitWorkRate || hasUnitPopSpace || hasUnitCarry || hasUnitFaith || hasUnitGarrisonHeal ||
    hasOtherUnitEco || hasMatchingProdSpeed || scopedResSpecial !== null;
  const pkApplicable =
    isTargetRelevant &&
    (activeEf.length > 0 || hasModeledSecondaryVolley || hasActualCost || hasScopedUnmodeled || bScope !== null || hasUnitWorkRate || hasUnitPopSpace || hasMatchingProdSpeed);

  const scopeTargetHint = guessScopeTargetHint(tech, buildingById);
  let outOfScopeKind: AuditOutOfScopeKind | null = null;
  let outOfScopeNote: string | null = null;
  if (!isTargetRelevant) {
    if (delayedExtraAge !== null) {
      outOfScopeKind = 'delayed-extra';
      outOfScopeNote = `本项对当前单位的文明加成自${AGE_ZH[delayedExtraAge] ?? `${delayedExtraAge}时代`}起生效，当前时代不改变属性。`;
    } else if (rawCostHitZeroDelta) {
      outOfScopeKind = 'zero-food-cost';
      outOfScopeNote = '本项仅减免食物训练费，当前单位无食物费用，无实际降价。';
    } else if (wrongBuildingWorkRate) {
      outOfScopeKind = 'wrong-building';
      outOfScopeNote = `作用于${prodMatch.unmatchedTechBuildingIds.map((id) => buildingName(id, buildingById)).join('、')}，不适用于当前单位的生产建筑（${prodMatch.unitBuildingLabels.join('、') || '其他建筑'}）。`;
    } else {
      outOfScopeKind = 'other-target';
      outOfScopeNote = `作用于${scopeTargetHint}，不计入当前单位。`;
    }
  }
  return {
    activeEf, hasModeledSecondaryVolley, delayedExtraAge, hasActualCost, rawCostHitZeroDelta, hasScopedUnmodeled, bScope,
    hasUnitWorkRate, hasUnitPopSpace, hasUnitCarry, hasUnitFaith, hasUnitGarrisonHeal, hasOtherUnitEco,
    hasMatchingProdSpeed, wrongBuildingWorkRate, prodMatch, scopedResSpecial, isTargetRelevant, pkApplicable,
    nonHtkDims: [...dimSet], hasRofOrAcc, isPureCombatEffects: allPure, specialMechanisms,
    outOfScopeKind, outOfScopeNote, scopeTargetHint,
  };
}

/** 四桶互斥分类（严格保留桶 2 四重白名单门禁）。 */
export function classifyAuditTech(input: {
  signals: AuditTechSignals; myCanAttack: boolean; oppCanAttack: boolean;
  fullImproved: boolean; expectedImproved: boolean; fullUnchanged: boolean; expectedUnchanged: boolean; exchangeGain: number;
}): AuditClassification {
  const { signals, myCanAttack, oppCanAttack, fullImproved, expectedImproved, fullUnchanged, expectedUnchanged, exchangeGain } = input;
  const hasAnySpecial =
    signals.hasScopedUnmodeled || signals.bScope !== null || signals.hasUnitWorkRate ||
    signals.hasUnitFaith || signals.hasUnitGarrisonHeal || signals.hasOtherUnitEco || signals.scopedResSpecial !== null;
  const dims = signals.nonHtkDims;
  const extraMechanismBadge = signals.specialMechanisms.length > 0 ? `另含${signals.specialMechanisms.join('、')}，未计入静态单挑` : null;

  if (!signals.isTargetRelevant) {
    return {
      bucket: 'special',
      subLabel: signals.outOfScopeKind === 'zero-food-cost' ? '无食物费可减' : signals.outOfScopeKind === 'delayed-extra' ? '当前时代未生效' : '不适用当前单位',
      note: signals.outOfScopeNote, isTargetRelevant: false, pkApplicable: false, dims, hasRofOrAcc: false,
      specialMechanisms: [], extraMechanismBadge: null, onlyExpectedGain: false, outOfScopeKind: signals.outOfScopeKind, isNeutralOneWay: false,
    };
  }
  if (hasAnySpecial) {
    if ((signals.activeEf.length > 0 || signals.hasModeledSecondaryVolley) && fullImproved && !signals.hasRofOrAcc) {
      return {
        bucket: 'upgrade', subLabel: exchangeGain >= 0.25 - 1e-9 ? '质变优先' : '有效跨档', note: null,
        isTargetRelevant: true, pkApplicable: signals.pkApplicable, dims, hasRofOrAcc: false,
        specialMechanisms: signals.specialMechanisms, extraMechanismBadge, onlyExpectedGain: false, outOfScopeKind: null, isNeutralOneWay: false,
      };
    }
    const mechText = signals.specialMechanisms.join('、') || '特殊机制';
    return {
      bucket: 'special', subLabel: mechText,
      note: signals.pkApplicable ? `${mechText}不计入静态单挑。2D 是否覆盖该机制，请以单位 PK 的说明为准。` : `${mechText}不计入静态单挑。`,
      isTargetRelevant: true, pkApplicable: signals.pkApplicable, dims, hasRofOrAcc: signals.hasRofOrAcc,
      specialMechanisms: signals.specialMechanisms, extraMechanismBadge: null, onlyExpectedGain: false, outOfScopeKind: null, isNeutralOneWay: false,
    };
  }
  if (signals.hasRofOrAcc) {
    return {
      bucket: 'other', subLabel: '攻速与命中', note: '提升攻速或命中率，不改变单发伤害与全中次数。',
      isTargetRelevant: true, pkApplicable: signals.pkApplicable, dims, hasRofOrAcc: true,
      specialMechanisms: [], extraMechanismBadge: null, onlyExpectedGain: false, outOfScopeKind: null, isNeutralOneWay: false,
    };
  }
  if (fullImproved) {
    return {
      bucket: 'upgrade', subLabel: exchangeGain >= 0.25 - 1e-9 ? '质变优先' : '有效跨档', note: null,
      isTargetRelevant: true, pkApplicable: signals.pkApplicable, dims, hasRofOrAcc: false,
      specialMechanisms: [], extraMechanismBadge: null, onlyExpectedGain: false, outOfScopeKind: null, isNeutralOneWay: false,
    };
  }
  if (dims.length > 0) {
    let note: string | null = null;
    if (dims.includes('buildingBonus') && dims.length === 1) note = '仅对建筑生效，与当前目标无关。';
    else if (signals.hasMatchingProdSpeed) {
      const matchedText = signals.prodMatch.matchedLabels.join('、');
      note = signals.prodMatch.hasPartialSiteMatch ? `仅加速${matchedText}训练时间，其他产地不加速。` : `缩短${matchedText}训练时间，不改变单挑次数。`;
    }
    return {
      bucket: 'other', subLabel: dims.map((d) => NON_HTK_DIM_LABELS[d]).join(' · '), note,
      isTargetRelevant: true, pkApplicable: signals.pkApplicable, dims, hasRofOrAcc: false,
      specialMechanisms: [], extraMechanismBadge: null, onlyExpectedGain: false, outOfScopeKind: null, isNeutralOneWay: false,
    };
  }
  if (signals.isPureCombatEffects && expectedImproved) {
    return {
      bucket: 'upgrade', subLabel: '有效跨档', note: '仅期望出手改善。',
      isTargetRelevant: true, pkApplicable: signals.pkApplicable, dims, hasRofOrAcc: false,
      specialMechanisms: [], extraMechanismBadge: null, onlyExpectedGain: true, outOfScopeKind: null, isNeutralOneWay: false,
    };
  }
  if (myCanAttack && oppCanAttack && signals.isPureCombatEffects && fullUnchanged && expectedUnchanged) {
    return {
      bucket: 'trap', subLabel: '建议缓点', note: '两向次数都没变。',
      isTargetRelevant: true, pkApplicable: signals.pkApplicable, dims, hasRofOrAcc: false,
      specialMechanisms: [], extraMechanismBadge: null, onlyExpectedGain: false, outOfScopeKind: null, isNeutralOneWay: false,
    };
  }
  return {
    bucket: 'special', subLabel: '当前方向无变化', note: '当前方向次数未变，不作 0-HTK 判定。',
    isTargetRelevant: true, pkApplicable: signals.pkApplicable, dims, hasRofOrAcc: false,
    specialMechanisms: [], extraMechanismBadge: null, onlyExpectedGain: false, outOfScopeKind: null, isNeutralOneWay: true,
  };
}
