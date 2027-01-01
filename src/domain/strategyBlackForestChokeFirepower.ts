/**
 * 黑森林窄口专题 5 维纯前端数据驱动特色炮火引擎（issue 2781，零硬编码 56 国名单）。
 * 统一按 u.from_ 保留最高可用阶，严格防范 a=102/107 双加、空目标占位项与近战溅射泄露。
 */
import type { Core } from '../data';
import { DAT } from './datEffects';
import { isDuelExcludedUnit } from './gameIds';
import { techUsableInAge, unitUsableInAge } from './strategyMatrixHelpers';
import type { StrategyAge } from './strategyRoute';
import type { Tech, Trees, Unit, UnitForm } from './types';

const EPS = 1e-9;
const SE_ID = 377, FORT_WALL_ID = 194, MANGONEL_ID = 280, ONAGER_ID = 550, SO_ID = 588;
const ROCKET_ID = 1904, HRC_ID = 1907, HS_ID = 542, BBC_ID = 36, HOUFNICE_ID = 1709;
const TREB_ID = 331, TRACTION_ID = 1942;

export type BfChokeRangeSourceKind = 'team' | 'se' | 'unique';

export interface BfChokeRangeContributor {
  readonly kind: BfChokeRangeSourceKind;
  readonly techId?: number;
  readonly label: string;
  readonly delta: number;
}

export interface BfChokeGuidanceInfo {
  readonly techId: number;
  readonly techZh: string;
  readonly tracking: boolean;
  readonly speed: boolean;
  readonly speedDelta: number | null;
}

export interface BfChokeUnitDetail {
  readonly unitId: number;
  readonly unitZh: string;
  readonly isSubform: boolean;
  readonly parentUnitId?: number;
  readonly isUniqueUnit: boolean;
  readonly isSiege: boolean;
  readonly isGunpowder: boolean;
  readonly baseRange: number;
  readonly effectiveRange: number;
  readonly seRangeDelta: number;
  readonly uniqueRangeDelta: number;
  readonly hasTeamRangeBonus: boolean;
  readonly seEarlyCastle: boolean;
  readonly rangeContributors: readonly BfChokeRangeContributor[];
  readonly baseVolley: number;
  readonly volleyAdd: number;
  readonly effectiveVolley: number;
  readonly baseBlast: number;
  readonly blastAdd: number;
  readonly effectiveBlast: number;
  readonly blastTechIds: readonly number[];
  readonly blastTechNames: readonly string[];
  readonly blastBuildingZh: string;
  readonly baseRof: number;
  readonly effectiveRof: number;
  readonly baseAcc: number;
  readonly effectiveAcc: number;
  readonly hasFriendlyFire: boolean;
  readonly baseFriendlyFirePct: number;
  readonly effectiveFriendlyFirePct: number;
  readonly hasFriendlyFireReduction: boolean;
  readonly inherentPassThrough: boolean;
  readonly inherentPassThroughRatio: number | null;
  readonly techPassThroughRatio: number | null;
  readonly passThroughTechId: number | null;
  readonly passThroughTechZh: string | null;
  readonly guidance: BfChokeGuidanceInfo | null;
  readonly canCutTrees: boolean;
  readonly uniqueBuildingBonusMul: number | null;
  readonly uniqueBuildingBonusTechId: number | null;
  readonly uniqueBuildingBonusTechZh: string | null;
  readonly volleyTechIds: readonly number[];
  readonly volleyTechNames: readonly string[];
  readonly uniqueRangeTechIds: readonly number[];
  readonly uniqueRangeTechNames: readonly string[];
  readonly accTechNames: readonly string[];
  readonly uniqueTechIds: readonly number[];
  readonly uniqueTechNames: readonly string[];
  readonly isTierASpecial: boolean;
  readonly showInPrimaryCard: boolean;
}

export interface BfChokeAccessSummary {
  readonly pushParts: readonly string[];
  readonly rangedParts: readonly string[];
  readonly pushText: string;
  readonly rangedText: string;
  readonly hasFortifiedWall: boolean;
  readonly hasTractionTreb: boolean;
  readonly castleStarterZh: '火箭推车' | '轻型投石车';
  readonly castleStarterId: 1904 | 280;
}

export interface BfChokeFirepowerResult {
  readonly civ: string;
  readonly age: StrategyAge;
  readonly units: readonly BfChokeUnitDetail[];
  readonly specialUnits: readonly BfChokeUnitDetail[];
  readonly circularSplashUnits: readonly BfChokeUnitDetail[];
  readonly helperVolleyUnits: readonly BfChokeUnitDetail[];
  readonly isTierA: boolean;
  readonly access: BfChokeAccessSummary;
  readonly hasSiegeOnager: boolean;
  readonly hasHeavyRocketCart: boolean;
  readonly hasOnager: boolean;
  readonly hasMangonel: boolean;
  readonly hasRocketCart: boolean;
  readonly hasHeavyScorpion: boolean;
  readonly hasHoufnice: boolean;
  readonly hasBombardCannon: boolean;
  readonly hasTrebuchet: boolean;
  readonly hasTractionTreb: boolean;
  readonly hasSiegeEngineers: boolean;
  readonly hasBallistaElephantCastle: boolean;
  readonly scorpionPassThrough: boolean;
  readonly treeCutUnitIds: readonly number[];
}

/** 仅允许陆战非海军单位参与窄口炮火与混编派生。 */
export const isBfChokeLandUnit = (u: Pick<Unit, 'b' | 'cls'>): boolean =>
  u.b !== 45 && !u.cls.includes(2) && !u.cls.includes(22);

/** 严格 DE 188329 破林真值：精确命中 7 个单位（331/550/588/1120/1122/1907/1942），契丹 1923 为 false。 */
export const canBfChokeUnitCutTrees = (u: Pick<Unit, 'id' | 'blastAttackLevel' | 'atks'>): boolean =>
  u.blastAttackLevel === 1 || u.atks.some(([kind, n]) => kind === '树木' && n > 0) || u.id === TREB_ID;

/** 沿 u.from_ 链保留候选集合内的最高可用阶（波希米亚 1709 去重 36、15 重投国 588 去重 550）。 */
export function keepHighestUsableTier<T extends { readonly id: number; readonly from_: number | null }>(
  core: Core,
  units: readonly T[],
): T[] {
  const superseded = new Set<number>();
  for (const u of units) {
    let parentId = u.from_;
    for (let guard = 0; parentId !== null && guard < 16; guard += 1) {
      superseded.add(parentId);
      parentId = core.unitById[parentId]?.from_ ?? null;
    }
  }
  return units.filter((u) => !superseded.has(u.id));
}

function dedupeByEnMinId(units: readonly Unit[]): Unit[] {
  const byEn = new Map<string, Unit>();
  for (const u of units) {
    const prev = byEn.get(u.en);
    if (!prev || u.id < prev.id) byEn.set(u.en, u);
  }
  return [...byEn.values()].sort((a, b) => a.id - b.id);
}

const applyNumFx = (cur: number, op: string | undefined, v: number): number =>
  op === 'mul' ? cur * v : op === 'set' ? v : cur + v;

const pushUniq = <T>(arr: T[], v: T): void => {
  if (!arr.includes(v)) arr.push(v);
};

function computeBfChokeUnitDetail(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  usableTechs: readonly Tech[],
  target: Unit | UnitForm,
  isSubform: boolean,
  owner?: Unit,
): BfChokeUnitDetail {
  const uid = target.id;
  const baseRange = target.rng;
  const isUniqueUnit = target.cls.includes(19);
  const isSiege = target.cls.includes(20);
  const isGunpowder = target.cls.includes(23);
  const baseVolley = target.totalProjectiles ?? 1;
  const baseBlast = target.blast ?? 0;
  const baseRof = target.rof;
  const baseAcc = target.acc;
  const hasFriendlyFire = ((target.blastAttackLevel ?? 0) & 8) !== 0;
  const baseFfRatio = hasFriendlyFire ? (target.friendlyFireDamage ?? 0) : 0;
  const inherentPassThrough = Boolean(target.projectilePassThrough);
  const inherentPassThroughRatio =
    typeof target.projectilePassThroughRatio === 'number' && target.projectilePassThroughRatio > 0
      ? target.projectilePassThroughRatio
      : null;

  let effectiveRange = baseRange, seRangeDelta = 0, uniqueRangeDelta = 0, hasTeamRangeBonus = false;
  const rangeContributors: BfChokeRangeContributor[] = [];
  for (const r of DAT.civs[civ]?.team?.rules ?? []) {
    if (r.b || !r.t.includes(uid)) continue;
    for (const fx of r.fx) {
      if (fx.s !== 'rng' || typeof fx.v !== 'number' || !Number.isFinite(fx.v)) continue;
      const delta = applyNumFx(effectiveRange, fx.op, fx.v) - effectiveRange;
      if (Math.abs(delta) > EPS) {
        effectiveRange += delta;
        hasTeamRangeBonus = true;
        rangeContributors.push({ kind: 'team', label: '团队加成', delta });
      }
    }
  }

  let ffMul = 1;
  if (hasFriendlyFire) {
    for (const b of DAT.civs[civ]?.bonus ?? []) {
      if (b.age > age) continue;
      for (const e of b.eco ?? []) {
        if (e.a === 119 && e.op === 'mul' && typeof e.v === 'number' && Number.isFinite(e.v) && Array.isArray(e.t) && e.t.includes(uid)) {
          ffMul *= e.v;
        }
      }
    }
  }

  let volleyAdd = 0, blastAdd = 0, effectiveRof = baseRof, effectiveAcc = baseAcc;
  let techPassThroughRatio: number | null = null, passThroughTechId: number | null = null, passThroughTechZh: string | null = null;
  let guidance: BfChokeGuidanceInfo | null = null;
  let uniqueBuildingBonusMul: number | null = null, uniqueBuildingBonusTechId: number | null = null, uniqueBuildingBonusTechZh: string | null = null;
  const blastTechIds: number[] = [], blastTechNames: string[] = [], blastBuildings: string[] = [];
  const volleyTechIds: number[] = [], volleyTechNames: string[] = [];
  const uniqueRangeTechIds: number[] = [], uniqueRangeTechNames: string[] = [];
  const accTechNames: string[] = [], uniqueTechIds: number[] = [], uniqueTechNames: string[] = [];

  for (const t of usableTechs) {
    const dt = DAT.techs[t.en];
    const isUT = t.type === 'UniqueTech';
    let techRngDelta = 0, techBlastAdd = 0, techVolleyAdd = 0, techAccChanged = false, techHasOtherFp = false, pendingRofMul = 1;

    for (const r of dt?.rules ?? []) {
      if (r.b || !r.t.includes(uid)) continue;
      for (const fx of r.fx) {
        if (fx.s === 'rng' && typeof fx.v === 'number' && Number.isFinite(fx.v)) {
          const delta = applyNumFx(effectiveRange, fx.op, fx.v) - effectiveRange;
          if (Math.abs(delta) <= EPS) continue;
          effectiveRange += delta;
          techRngDelta += delta;
          if (t.id === SE_ID) {
            seRangeDelta += delta;
            rangeContributors.push({ kind: 'se', techId: t.id, label: t.zh, delta });
          } else if (isUT) {
            uniqueRangeDelta += delta;
            rangeContributors.push({ kind: 'unique', techId: t.id, label: t.zh, delta });
            pushUniq(uniqueRangeTechIds, t.id);
            pushUniq(uniqueRangeTechNames, t.zh);
            techHasOtherFp = true;
          }
        } else if (fx.s === 'acc' && typeof fx.v === 'number' && Number.isFinite(fx.v)) {
          const next = applyNumFx(effectiveAcc, fx.op, fx.v);
          if (Math.abs(next - effectiveAcc) > EPS) {
            effectiveAcc = next;
            techAccChanged = true;
            pushUniq(accTechNames, t.zh);
            techHasOtherFp = true;
          }
        } else if (isUT && fx.s === 'bonus' && fx.op === 'mul' && fx.vs === '所有建筑' && typeof fx.v === 'number' && fx.v > 1 + EPS) {
          // 仅记录独科的对所有建筑倍率，防止通用攻城技师 ×1.20 覆盖丹麦北方人之怒 ×1.40。
          if (uniqueBuildingBonusMul === null || fx.v > uniqueBuildingBonusMul) {
            uniqueBuildingBonusMul = fx.v;
            uniqueBuildingBonusTechId = t.id;
            uniqueBuildingBonusTechZh = t.zh;
          }
        } else if (isUT && fx.s === 'rof' && typeof fx.v === 'number' && Number.isFinite(fx.v)) {
          pendingRofMul *= fx.m !== undefined ? fx.m : 1 / (1 + fx.v);
        }
      }
    }

    for (const e of dt?.eco ?? []) {
      if (!Array.isArray(e.t) || !e.t.includes(uid) || e.op !== 'add' || typeof e.v !== 'number' || !Number.isFinite(e.v) || e.v <= 0) continue;
      if (e.a === 22 && baseRange > 1) {
        blastAdd += e.v; techBlastAdd += e.v; techHasOtherFp = true;
      } else if (e.a === 102) {
        // 严格只折叠属性 102，杜绝与属性 107 重复累加齐射发数。
        volleyAdd += e.v; techVolleyAdd += e.v; techHasOtherFp = true;
      }
    }

    const pt = DAT.projectilePassThrough?.[t.en];
    if (pt && pt.units.includes(uid) && pt.ratio > 0) {
      techPassThroughRatio = pt.ratio; passThroughTechId = t.id; passThroughTechZh = t.zh; techHasOtherFp = true;
    }
    const g = DAT.projectileGuidance?.[t.en];
    if (g && (g.tracking || g.speed) && g.units.includes(uid) && (isSiege || uid === BBC_ID)) {
      guidance = { techId: t.id, techZh: t.zh, tracking: g.tracking, speed: g.speed, speedDelta: g.unitSpeedDeltas?.[String(uid)] ?? null };
      techHasOtherFp = true;
    }
    if (techBlastAdd > EPS) {
      pushUniq(blastTechIds, t.id); pushUniq(blastTechNames, t.zh);
      if (t.bz) pushUniq(blastBuildings, t.bz);
    }
    if (techVolleyAdd > EPS) { pushUniq(volleyTechIds, t.id); pushUniq(volleyTechNames, t.zh); }
    if (isUT && (techHasOtherFp || techRngDelta > EPS || techAccChanged)) { pushUniq(uniqueTechIds, t.id); pushUniq(uniqueTechNames, t.zh); }
    if (isUT && techHasOtherFp && Math.abs(pendingRofMul - 1) > EPS) effectiveRof *= pendingRofMul;
  }

  const seEarlyCastle = seRangeDelta > EPS && techUsableInAge(core, trees, civ, SE_ID, 3);
  const isGunOrSiege = isSiege || isGunpowder;
  const isTierASpecial =
    baseRange > 1 && (
      blastAdd > EPS ||
      (isUniqueUnit && baseBlast >= 0.5 - EPS) ||
      (isGunOrSiege && (uniqueRangeDelta > EPS || hasTeamRangeBonus)) ||
      ((isSiege || isUniqueUnit || isSubform) && volleyAdd > EPS) ||
      (isUniqueUnit && isSiege && baseVolley > 1) ||
      (isUniqueUnit && !isSiege && inherentPassThrough) ||
      (isGunOrSiege && techPassThroughRatio !== null) ||
      guidance !== null
    );
  const showInPrimaryCard = isTierASpecial && (
    isSiege || isUniqueUnit || isSubform ||
    (isGunOrSiege && (uniqueRangeDelta > EPS || techPassThroughRatio !== null || guidance !== null || blastAdd > EPS))
  );

  return {
    unitId: uid, unitZh: target.zh, isSubform, ...(owner ? { parentUnitId: owner.id } : {}),
    isUniqueUnit, isSiege, isGunpowder, baseRange, effectiveRange, seRangeDelta, uniqueRangeDelta,
    hasTeamRangeBonus, seEarlyCastle, rangeContributors,
    baseVolley, volleyAdd, effectiveVolley: baseVolley + volleyAdd,
    baseBlast, blastAdd, effectiveBlast: baseBlast + blastAdd,
    blastTechIds, blastTechNames, blastBuildingZh: blastBuildings.join('、') || '城堡',
    baseRof, effectiveRof, baseAcc, effectiveAcc,
    hasFriendlyFire, baseFriendlyFirePct: hasFriendlyFire ? Math.round(baseFfRatio * 100) : 0,
    effectiveFriendlyFirePct: hasFriendlyFire ? Math.round(baseFfRatio * ffMul * 100) : 0,
    hasFriendlyFireReduction: hasFriendlyFire && ffMul < 1 - EPS,
    inherentPassThrough, inherentPassThroughRatio, techPassThroughRatio, passThroughTechId, passThroughTechZh,
    guidance, canCutTrees: canBfChokeUnitCutTrees(target),
    uniqueBuildingBonusMul, uniqueBuildingBonusTechId, uniqueBuildingBonusTechZh,
    volleyTechIds, volleyTechNames, uniqueRangeTechIds, uniqueRangeTechNames, accTechNames,
    uniqueTechIds, uniqueTechNames, isTierASpecial, showInPrimaryCard,
  };
}

function buildAccessSummary(core: Core, trees: Trees, civ: string, age: StrategyAge): BfChokeAccessSummary {
  const castleRocket = unitUsableInAge(core, trees, civ, ROCKET_ID, 3);
  const castleStarterId: 1904 | 280 = castleRocket ? ROCKET_ID : MANGONEL_ID;
  const castleStarterZh = castleRocket ? '火箭推车' : '轻型投石车';
  if (age < 3) {
    return { pushParts: [], rangedParts: [], pushText: '', rangedText: '', hasFortifiedWall: false, hasTractionTreb: false, castleStarterZh, castleStarterId };
  }
  const pushParts: string[] = [];
  if (unitUsableInAge(core, trees, civ, SO_ID, age)) pushParts.push('重投');
  else if (unitUsableInAge(core, trees, civ, HRC_ID, age)) pushParts.push('重型火箭推车');
  else if (unitUsableInAge(core, trees, civ, ONAGER_ID, age)) pushParts.push('中投');
  else if (unitUsableInAge(core, trees, civ, ROCKET_ID, age)) pushParts.push('火箭推车');
  else if (unitUsableInAge(core, trees, civ, MANGONEL_ID, age)) pushParts.push('轻投');
  if (unitUsableInAge(core, trees, civ, HS_ID, age)) pushParts.push('重弩炮穿透');

  const hasTraction = unitUsableInAge(core, trees, civ, TRACTION_ID, age);
  const rangedParts: string[] = [];
  if (unitUsableInAge(core, trees, civ, HOUFNICE_ID, age)) rangedParts.push('榴弹炮');
  else if (unitUsableInAge(core, trees, civ, BBC_ID, age)) rangedParts.push('手推炮');
  if (hasTraction) rangedParts.push('牵引抛石机替代巨投');
  else if (unitUsableInAge(core, trees, civ, TREB_ID, age)) rangedParts.push('巨投');
  if (techUsableInAge(core, trees, civ, SE_ID, age)) rangedParts.push('攻城技师');

  return {
    pushParts, rangedParts, pushText: pushParts.join('、'), rangedText: rangedParts.join('、'),
    hasFortifiedWall: techUsableInAge(core, trees, civ, FORT_WALL_ID, age),
    hasTractionTreb: hasTraction, castleStarterZh, castleStarterId,
  };
}

function cardOrderScore(d: BfChokeUnitDetail): number {
  if (d.isSubform) return 30;
  if (d.isUniqueUnit && d.isSiege && d.baseVolley > 1 && d.guidance) return 10;
  if (d.isUniqueUnit && d.isSiege && (d.volleyAdd > EPS || d.baseVolley > 1)) return 15;
  if (d.isUniqueUnit && d.baseBlast >= 0.5 - EPS) return 20;
  if (d.isSiege && (d.uniqueRangeDelta > EPS || d.volleyAdd > EPS || d.hasTeamRangeBonus)) return 25;
  if (d.blastAdd > EPS) return 35;
  if (d.techPassThroughRatio !== null) return 40;
  if (d.isGunpowder && d.uniqueRangeDelta > EPS) return 42;
  if (d.isUniqueUnit && d.inherentPassThrough) return 45;
  return d.guidance ? 50 : 60;
}

/** 计算指定文明与时代的黑森林窄口 5 维炮火模型（纯前端驱动，无文明名单硬编码）。 */
export function computeBfChokeFirepower(core: Core, trees: Trees, civ: string, age: StrategyAge): BfChokeFirepowerResult {
  const usableTechs = core.techs.filter((t) => techUsableInAge(core, trees, civ, t.id, age));
  const rawUnits = core.units.filter(
    (u) => isBfChokeLandUnit(u) && !isDuelExcludedUnit(u.id) && u.trainLimit === undefined && u.rng > 1 && unitUsableInAge(core, trees, civ, u.id, age),
  );
  const topUnits = keepHighestUsableTier(core, dedupeByEnMinId(rawUnits));
  const details: BfChokeUnitDetail[] = [];
  for (const u of topUnits) {
    details.push(computeBfChokeUnitDetail(core, trees, civ, age, usableTechs, u, false));
    if (u.form?.kind === 'barrage') {
      details.push(computeBfChokeUnitDetail(core, trees, civ, age, usableTechs, u.form, true, u));
    }
  }
  const specialUnits = details.filter((d) => d.showInPrimaryCard).sort((a, b) => cardOrderScore(a) - cardOrderScore(b) || a.unitId - b.unitId);
  const specialIdSet = new Set(specialUnits.map((d) => d.unitId));
  const circularSplashUnits = details
    .filter((d) => !d.isSubform && !specialIdSet.has(d.unitId) && d.effectiveBlast >= 0.5 - EPS)
    .sort((a, b) => b.effectiveBlast - a.effectiveBlast || a.unitId - b.unitId);

  return {
    civ, age, units: details, specialUnits, circularSplashUnits,
    helperVolleyUnits: details.filter((d) => d.isTierASpecial && !d.showInPrimaryCard && d.volleyAdd > EPS),
    isTierA: details.some((d) => d.isTierASpecial),
    access: buildAccessSummary(core, trees, civ, age),
    hasSiegeOnager: unitUsableInAge(core, trees, civ, SO_ID, age),
    hasHeavyRocketCart: unitUsableInAge(core, trees, civ, HRC_ID, age),
    hasOnager: unitUsableInAge(core, trees, civ, ONAGER_ID, age),
    hasMangonel: unitUsableInAge(core, trees, civ, MANGONEL_ID, age),
    hasRocketCart: unitUsableInAge(core, trees, civ, ROCKET_ID, age),
    hasHeavyScorpion: unitUsableInAge(core, trees, civ, HS_ID, age),
    hasHoufnice: unitUsableInAge(core, trees, civ, HOUFNICE_ID, age),
    hasBombardCannon: unitUsableInAge(core, trees, civ, BBC_ID, age),
    hasTrebuchet: unitUsableInAge(core, trees, civ, TREB_ID, age),
    hasTractionTreb: unitUsableInAge(core, trees, civ, TRACTION_ID, age),
    hasSiegeEngineers: techUsableInAge(core, trees, civ, SE_ID, age),
    hasBallistaElephantCastle: unitUsableInAge(core, trees, civ, 1120, 3),
    scorpionPassThrough: unitUsableInAge(core, trees, civ, HS_ID, age) && Boolean(core.unitById[HS_ID]?.projectilePassThrough),
    treeCutUnitIds: topUnits.filter((u) => canBfChokeUnitCutTrees(u)).map((u) => u.id).sort((a, b) => a - b),
  };
}
