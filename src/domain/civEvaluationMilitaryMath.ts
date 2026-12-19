/** Pure mathematical helpers for land military evaluation: missing-tech counting, combat power scalars, branch-best selection, and branch scoring. */
import { militaryTechAge } from './availabilityAge';
import { computeUnitAoeMultipliers, type UnitAoeProfile } from './civEvaluationMilitaryAoe';
import type { CivBranchEval, EvalUnitRow } from './civEvaluationMilitaryEvidence';
import { NON_COMBAT_BONUS_CLASSES, SIEGE_MID_TIER_IDS, SIEGE_TOP_TIER_IDS, TREB_BOOST_UT_IDS, type MilBranchDef } from './civEvaluationPool';
import { evalClamp, evalRankPercentile, type CivEvalContext, type EvalAge, type GoldState, type MilAxisKey } from './civEvaluationTypes';
import { hasIgnoreArmor } from './damageCore';
import { DAT } from './datEffects';
import { TECH_EFFECTS } from './effects';
import type { Civ, Effect, Tech, Unit } from './types';
import type { UnitCivRankResult, UnitCivRankRow } from './unitCivRank';

export { computeUnitAoeMultipliers, resolveUnitAoeProfile, type UnitAoeProfile } from './civEvaluationMilitaryAoe';

const CAV_NON_MONK_ANTI_CLASSES: ReadonlySet<string> = new Set(['僧侣', ...NON_COMBAT_BONUS_CLASSES]);
const DAT_TECH_EN_BY_ID: ReadonlyMap<number, string> = new Map(Object.entries(DAT.techs).map(([en, t]) => [t.id, en]));
const FIELD_ECO_ATTR_IDS: ReadonlySet<number> = new Set([24, 61, 63, 100, 103, 104, 105, 106]);
const PANEL_MODELED_STATS: ReadonlySet<string> = new Set(['hp', 'atk', 'ma', 'pa', 'rng', 'spd', 'rof', 'acc', 'bonus', 'bdr', 'ca', 'los']);
const MODELED_ECO_ATTR_IDS: ReadonlySet<number> = new Set([22, 24, 100, 102, 103, 104, 105, 106, 115]);
const RANGED_MIN_RANGE_NONE_FACTOR = 0.8;
export const IMPERIAL_NONE_MAX_TIER_IDS: ReadonlySet<number> = new Set([546, 6, 185, 24]);

export interface NoneBranchScoreParams {
  power: number; origPower: number; comp: number; p95Full: number; p05None: number; p50None: number; p95None: number;
  noneTopPowers: readonly number[]; fullTopPowers: readonly number[]; tierFactor?: number;
}
interface FullBranchScoreParams {
  ctx: CivEvalContext; axis: MilAxisKey; age: EvalAge; civEn: string; st: Readonly<Record<string, number>>; hasSE: boolean;
  branchId: string; ev: EvalUnitRow; comp: number; civTopPowers: readonly number[]; p05: number; p90: number; p95: number;
  branchDist: readonly number[]; bbcPowers: readonly number[]; rocketPowers: readonly number[]; convMangonelPowers: readonly number[];
}

export function isStatModeledMissingTech(techId: number, unit?: Unit, techById?: Readonly<Record<number, Pick<Tech, 'id' | 'en'>>>): boolean {
  const en = techById?.[techId]?.en ?? DAT_TECH_EN_BY_ID.get(techId);
  if (!en) return false;
  if (unit ? [DAT.projectileGuidance, DAT.projectilePassThrough, DAT.projectilePoison].some((m) => m?.[en]?.units.includes(unit.id)) : Boolean(DAT.projectileGuidance?.[en] || DAT.projectilePassThrough?.[en] || DAT.projectilePoison?.[en])) return false;
  const relevantEco = (DAT.techs[en]?.eco ?? []).filter((e) => (unit ? e.t?.includes(unit.id) : e.a !== undefined));
  if (relevantEco.some((e) => !MODELED_ECO_ATTR_IDS.has(e.a ?? -1))) return false;
  const rules = TECH_EFFECTS[en];
  const effects = (rules ? (unit ? rules.filter(([pred]) => pred(unit)) : rules) : []).flatMap(([, fx]) => fx);
  return !effects.length ? relevantEco.length > 0 : effects.every((fx) => PANEL_MODELED_STATS.has(fx.s));
}

const isNonFieldEffect = (fx: Effect) => fx.s === 'los' || (fx.s === 'bonus' && NON_COMBAT_BONUS_CLASSES.has(fx.vs));

export function isNonFieldCombatTech(techId: number, axis: MilAxisKey, unit?: Unit, techById?: Readonly<Record<number, Pick<Tech, 'id' | 'en'>>>): boolean {
  if (axis === 'siege') return false;
  const en = techById?.[techId]?.en ?? DAT_TECH_EN_BY_ID.get(techId);
  if (!en || DAT.techs[en]?.eco.some((e) => FIELD_ECO_ATTR_IDS.has(e.a ?? -1))) return false;
  const rules = TECH_EFFECTS[en];
  if (!rules?.length) return false;
  const effects = (unit ? rules.filter(([pred]) => pred(unit)) : rules).flatMap(([, fx]) => fx);
  return effects.length > 0 && effects.every(isNonFieldEffect);
}

export function computeEffectiveMissing(
  res: UnitCivRankResult, row: UnitCivRankRow,
  opts?: { axis?: MilAxisKey; unit?: Unit; techById?: Readonly<Record<number, Pick<Tech, 'id' | 'en'>>>; goldState?: GoldState },
): { count: number; bloodlinesCompensated: boolean } {
  if (!row.missingTechs.length) return { count: 0, bloodlinesCompensated: false };
  const fullRows = res.rows.filter((x) => !x.missingTechs.length);
  const baseHp = fullRows.length ? Math.min(...fullRows.map((x) => x.hp)) : 0;
  const baseAtk = fullRows.length ? Math.min(...fullRows.map((x) => x.atk ?? 0)) : 0;
  const axis: MilAxisKey = opts?.axis ?? 'infantry', goldState: GoldState = opts?.goldState ?? 'full';
  let count = 0, bloodlinesCompensated = false;
  for (const mt of row.missingTechs) {
    if (isNonFieldCombatTech(mt.id, axis, opts?.unit, opts?.techById)) continue;
    if (mt.id === 435 && baseHp > 0 && row.hp >= baseHp - 1e-6) { bloodlinesCompensated = true; continue; }
    if (mt.id === 75 && baseAtk > 0 && (row.atk ?? 0) >= baseAtk - 1e-6) continue;
    if (goldState === 'none' && isStatModeledMissingTech(mt.id, opts?.unit, opts?.techById)) continue;
    count++;
  }
  return { count, bloodlinesCompensated };
}

export function bdrExposureShare(axis: MilAxisKey, age: EvalAge = 4, armc: readonly (readonly [string, number])[] = []): number {
  const has = (name: string) => armc.some(([cls]) => cls === name);
  if (has('战象')) return 0.45;
  if (axis === 'siege') return 0.35;
  if (axis === 'cavalry') return age <= 2 ? 0.15 : 0.35;
  if (axis === 'ranged') return has('骑兵') || has('骑射手') || has('骆驼') ? 0.25 : 0.15;
  return age <= 2 ? 0.12 : 0.18;
}

const maxBonusExcluding = (bonus: Readonly<Record<string, number>>, excluded: ReadonlySet<string>) =>
  Math.max(0, ...Object.entries(bonus).filter(([k, v]) => v > 0 && !excluded.has(k)).map(([, v]) => v));

export function computeUnitPower(
  axis: MilAxisKey, row: UnitCivRankRow, bonus: Record<string, number>, acc: number, combatAbility?: number,
  aoe?: UnitAoeProfile, age: EvalAge = 4, armc: readonly (readonly [string, number])[] = [],
): number {
  const durMult = 1 / Math.max(0.5, 1 - bdrExposureShare(axis, age, armc) * (row.bonusDamageReduction ?? 0));
  const cost = Math.max(30, row.totalCost), atk = row.atk ?? 0, rng = row.rng ?? 0, rof = Math.max(0.5, row.rof ?? 2), rawDps = row.dps ?? 0;
  const ignoreArmor = hasIgnoreArmor(combatAbility) && Number.isFinite(atk) && atk > 0;
  const maxCombatBonus = maxBonusExcluding(bonus, NON_COMBAT_BONUS_CLASSES);

  if (axis === 'cavalry') {
    const effDps = ignoreArmor ? rawDps : 0.5 * rawDps + (0.5 * Math.max(1, atk - 5)) / rof;
    const { splashMult, projMult } = computeUnitAoeMultipliers('cavalry', effDps, rof, aoe);
    const D = row.hp * (1 + 0.08 * row.ma + 0.11 * row.pa) * durMult;
    const O = effDps * splashMult * projMult * (1 + 0.025 * Math.min(35, maxBonusExcluding(bonus, CAV_NON_MONK_ANTI_CLASSES)) + 0.008 * Math.min(18, Math.max(0, bonus['僧侣'] ?? 0)));
    return Math.pow(Math.max(1, D), 0.34) * Math.pow(Math.max(0.1, O), 0.38) * Math.pow(Math.max(0.5, row.spd * (1 + 0.15 * Math.min(3, rng))), 0.5) * Math.pow(135 / cost, 0.35);
  }
  if (axis === 'ranged') {
    const effDps = ignoreArmor ? rawDps : 0.4 * rawDps + (0.6 * Math.max(1, atk - 6)) / rof;
    const { splashMult, projMult } = computeUnitAoeMultipliers('ranged', effDps, rof, aoe);
    const D = row.hp * (1 + 0.05 * row.ma + 0.09 * row.pa) * durMult;
    const O = effDps * splashMult * projMult * (0.78 + 0.22 * (Math.min(100, Math.max(45, acc)) / 100)) * (1 + 0.015 * Math.min(25, maxCombatBonus));
    return Math.pow(Math.max(1, D), 0.16) * Math.pow(Math.max(0.1, O), 0.4) * Math.pow(Math.max(2, rng), 0.4) * Math.pow(Math.max(0.5, row.spd), 0.14) * Math.pow(80 / cost, 0.3);
  }
  if (axis === 'infantry') {
    const effDps = ignoreArmor ? rawDps : 0.5 * rawDps + (0.5 * Math.max(1, atk - 4)) / rof;
    const { splashMult, projMult } = computeUnitAoeMultipliers('infantry', effDps, rof, aoe);
    const D = row.hp * (1 + 0.08 * row.ma + 0.11 * row.pa) * durMult;
    const O = effDps * splashMult * projMult * (1 + 0.014 * Math.min(35, maxCombatBonus));
    return Math.pow(Math.max(1, D), 0.4) * Math.pow(Math.max(0.1, O), 0.38) * Math.pow(Math.max(0.5, row.spd * (1 + 0.09 * Math.min(5, rng))), 0.26) * Math.pow(70 / cost, 0.34);
  }
  const bldgBonus = Math.max(0, bonus['标准建筑'] ?? 0, bonus['所有建筑'] ?? 0, bonus['石质防御'] ?? 0, bonus['城堡'] ?? 0);
  const D = row.hp * (1 + 0.04 * Math.max(0, row.ma) + 0.06 * Math.max(0, row.pa)) * durMult;
  const { splashMult, projMult } = computeUnitAoeMultipliers('siege', rawDps, rof, aoe);
  const antiUnitO = rawDps * splashMult * projMult * (1 + 0.015 * Math.min(30, maxCombatBonus));
  const O = Math.max(antiUnitO * 1.4, (((atk + bldgBonus) / Math.max(1, rof)) * projMult) * 0.45 + antiUnitO * 0.7);
  return Math.pow(Math.max(1, D), 0.3) * Math.pow(Math.max(0.1, O), 0.38) * Math.pow(1 + Math.max(0, rng), 0.22) * Math.pow(Math.max(0.4, row.spd), 0.1) * Math.pow(240 / cost, 0.24);
}

export function computeNoneUnitPower(axis: MilAxisKey, basePower: number, row: UnitCivRankRow, bonus: Readonly<Record<string, number>>, minRange?: number): number {
  if (axis === 'ranged') return typeof minRange === 'number' && Number.isFinite(minRange) && minRange > 0 ? basePower * RANGED_MIN_RANGE_NONE_FACTOR : basePower;
  if (axis !== 'infantry') return basePower;
  const cost = Math.max(30, row.totalCost), atk = row.atk ?? 0, rof = Math.max(0.5, row.rof ?? 2), rawDps = row.dps ?? 0;
  const maxB = Math.min(35, maxBonusExcluding(bonus, NON_COMBAT_BONUS_CLASSES));
  const oldO = (0.5 * rawDps + (0.5 * Math.max(1, atk - 4)) / rof) * (1 + 0.014 * maxB);
  const effAtk = atk + 0.6 * maxB;
  const newO = ((0.5 * effAtk + 0.5 * Math.max(1, effAtk - 4)) / rof / (1 + 0.048 * maxB)) * (1 + 0.014 * maxB);
  return basePower * (oldO > 0 ? Math.pow(newO / oldO, 0.38) : 1) * Math.pow(70 / cost, 0.14) * Math.pow(Math.max(0.5, row.spd), 0.26);
}

export function selectBranchBest(
  axis: MilAxisKey, branches: readonly MilBranchDef[], civs: readonly Civ[], civUnitMap: Map<string, Map<number, EvalUnitRow>>,
): Map<string, Map<string, EvalUnitRow>> {
  const out = new Map<string, Map<string, EvalUnitRow>>();
  for (const b of branches) {
    const m = new Map<string, EvalUnitRow>();
    for (const c of civs) {
      const umap = civUnitMap.get(c.en)!;
      if (axis === 'siege' && (b.id === 'sg_artillery' || b.id === 'sg_mangonel')) {
        const pref = (b.id === 'sg_artillery' ? [1709, 36, 1923, 1942, 331] : [588, 1907, 550, 1904, 280]).map((id) => umap.get(id)).find(Boolean);
        if (pref) m.set(c.en, pref);
        continue;
      }
      let best: EvalUnitRow | null = null;
      for (const uid of b.unitIds) { const ev = umap.get(uid); if (ev && (!best || ev.power > best.power)) best = ev; }
      if (best) m.set(c.en, best);
    }
    out.set(b.id, m);
  }
  return out;
}

export function tierFactor(axis: MilAxisKey, age: EvalAge, unit: Pick<Unit, 'id' | 'age'>, goldState: GoldState = 'full'): number {
  if (axis === 'siege') return age < 4 ? (unit.age >= age ? 1.0 : 0.5) : SIEGE_TOP_TIER_IDS.has(unit.id) ? 1.0 : SIEGE_MID_TIER_IDS.has(unit.id) ? 0.5 : 0.2;
  if (goldState === 'none' && age === 4 && IMPERIAL_NONE_MAX_TIER_IDS.has(unit.id)) return 1.0;
  return unit.age >= age ? 1.0 : unit.age === age - 1 ? 0.55 : 0.25;
}

export const sameUnitIdSet = (a: ReadonlyMap<number, EvalUnitRow>, b: ReadonlyMap<number, EvalUnitRow>): boolean =>
  a.size === b.size && [...a.keys()].every((id) => b.has(id));

export function computeCoreRatio(axis: MilAxisKey, age: EvalAge, coreBranches: readonly MilBranchDef[], civBranches: readonly CivBranchEval[]): number {
  const qualityOf = (branchId: string) => { const f = civBranches.find((x) => x.branchId === branchId); return f ? tierFactor(axis, age, f.bestUnit.unit) * f.upgradeCompleteness : 0; };
  if (axis === 'cavalry' && age >= 3) return (qualityOf('cav_light') + Math.max(qualityOf('cav_heavy'), qualityOf('cav_camel'), qualityOf('cav_lancer'))) / 2;
  return coreBranches.length ? coreBranches.reduce((sum, cb) => sum + qualityOf(cb.id), 0) / coreBranches.length : 0;
}

const strictBelowPct = (val: number, sortedAsc: readonly number[]) =>
  sortedAsc.length <= 1 ? 0 : sortedAsc.filter((x) => x < val - 1e-9).length / (sortedAsc.length - 1);

export function scoreMilitaryFullBranch(p: FullBranchScoreParams): number {
  const { ctx, axis, age, civEn, st, hasSE, branchId, ev, comp, civTopPowers, p05, p90, p95, branchDist } = p;
  const fullPct = evalRankPercentile(ev.power, branchDist);
  if (axis === 'siege') {
    if (age === 2) return 7.2;
    if (branchId === 'sg_artillery') {
      if (ev.unit.id === 1709 || ev.unit.id === 36) return evalClamp(6.6 + 3.2 * evalRankPercentile(ev.power, p.bbcPowers), 6.4, 9.8);
      if (ev.unit.id === 1923) return hasSE ? 7.2 : 6.0;
      if (ev.unit.id === 1942) return evalClamp(4.2 + 2.8 * fullPct + (hasSE ? 0.6 : 0), 3.8, 7.6);
      const hasTrebUT = [...TREB_BOOST_UT_IDS].some((tid) => { const t = ctx.core.techById[tid]; return st['t' + tid] === 1 && !!t && t.civs.includes(civEn) && militaryTechAge(civEn, tid, t.age) <= age; });
      return evalClamp(2.4 + (hasSE ? 1.5 : 0) + (hasTrebUT ? 2.6 : 0), 2.2, 7.0);
    }
    if (branchId === 'sg_mangonel') {
      if (ev.unit.id === 1907) return evalClamp(6.2 + 2.8 * evalRankPercentile(ev.power, p.rocketPowers) + (hasSE ? 0.4 : 0), 6.0, 9.4);
      if (ev.unit.id === 1904) return age === 3 ? evalClamp(3.6 + 4.8 * evalRankPercentile(ev.power, p.rocketPowers) + (hasSE ? 0.6 : 0), 3.4, 9.0) : evalClamp(3.4 + 2.2 * evalRankPercentile(ev.power, p.rocketPowers) + (hasSE ? 0.4 : 0), 3.2, 6.0);
      return evalClamp(1.5 + 8.1 * evalRankPercentile(ev.power, p.convMangonelPowers) + (hasSE ? 0.3 : 0), 1.5, 9.8);
    }
    if (branchId === 'sg_unique') return evalClamp(6.4 + 3.2 * fullPct + (hasSE ? 0.3 : 0), 6.2, 9.8);
    if (branchId === 'sg_scorpion') return evalClamp(1.5 + 7.5 * fullPct + (hasSE ? 0.4 : 0), 1.5, 9.4);
    return evalClamp(1.5 + 8.1 * fullPct + (hasSE ? 0.3 : 0), 1.5, 9.8);
  }
  const pct = evalRankPercentile(ev.power, civTopPowers);
  if (axis === 'cavalry') {
    const robustRatio = p90 > p05 ? evalClamp((ev.power - p05) / (p90 - p05), 0, 1.05) : 0.5;
    if (age >= 3) {
      const globalBase = 1.5 + 8.3 * (0.6 * pct + 0.4 * robustRatio), tf = tierFactor(axis, age, ev.unit);
      if (branchId === 'cav_camel' || branchId === 'cav_lancer') {
        const bMax = branchDist[branchDist.length - 1] ?? ev.power;
        const physInBranch = bMax > 0 ? evalClamp((ev.power / bMax - 0.65) / 0.35, 0, 1) : 0;
        return evalClamp(Math.max(globalBase, 0.3 * globalBase + 0.7 * ((3.8 + 5.2 * (0.45 * fullPct + 0.55 * physInBranch)) * (0.4 + 0.6 * tf * comp))), 1.2, 9.6);
      }
      if (branchId === 'cav_light') return evalClamp(Math.max(globalBase, 0.65 * globalBase + 0.35 * ((2.0 + 4.8 * fullPct) * (0.5 + 0.5 * tf * comp))), 1.2, 9.6);
      return evalClamp(globalBase * (0.85 + 0.15 * comp), 1.2, 10.0);
    }
    return evalClamp(1.5 + 8.3 * (0.65 * pct + 0.35 * robustRatio), 1.2, 10.0);
  }
  const robustRatio = p95 > p05 ? evalClamp((ev.power - p05) / (p95 - p05), 0, 1.05) : 0.5;
  return evalClamp(1.5 + 8.3 * (0.65 * pct + 0.35 * robustRatio), 1.2, 10.0);
}

export function scoreMilitaryNoneBranch(p: NoneBranchScoreParams): number {
  const { power, origPower, comp, p95Full, p05None, p50None, p95None, noneTopPowers, fullTopPowers } = p;
  const physRatio = p95Full > 0 ? evalClamp((origPower / p95Full - 0.1) / 0.9, 0, 1.05) : 0;
  const noneExcess = p95None > p50None ? evalClamp((power - p50None) / (p95None - p50None), 0, 1.35) : 0;
  const noneSpread = p95None > p05None ? evalClamp((power - p05None) / (p95None - p05None), 0, 1.25) : 0;
  const nonePct = 0.25 * strictBelowPct(power, noneTopPowers) + 0.75 * evalRankPercentile(power, noneTopPowers);
  const rawBScore = 1.25 + 8.05 * (0.45 * physRatio + 0.02 * evalRankPercentile(origPower, fullTopPowers) + 0.12 * noneExcess + 0.33 * noneSpread + 0.08 * nonePct);
  return evalClamp(rawBScore * (0.62 + 0.38 * comp) * (0.75 + 0.25 * (p.tierFactor ?? 1)), 1.0, 9.7);
}

export function computeNoneCoverage(axis: MilAxisKey, age: EvalAge, universalCoreBranches: readonly MilBranchDef[], civBranches: readonly CivBranchEval[]): number {
  let coreSlotSum = 0;
  for (const cb of universalCoreBranches) {
    const f = civBranches.find((x) => x.branchId === cb.id);
    if (f) coreSlotSum += tierFactor(axis, age, f.bestUnit.unit, 'none') * evalClamp(f.branchScore / 3.6, 0, 1);
  }
  const topQ = tierFactor(axis, age, civBranches[0]!.bestUnit.unit, 'none') * evalClamp(civBranches[0]!.branchScore / 3.6, 0, 1);
  return evalClamp(Math.max(universalCoreBranches.length ? coreSlotSum / universalCoreBranches.length : 0, topQ) * 7.5 + ((civBranches[1]?.branchScore ?? 0) / 10) * 2.5, 0, 10);
}

export function computeGenericModePower(powers: readonly number[], minCount = 5): number {
  const counts = new Map<number, { count: number; maxVal: number }>();
  for (const p of powers) {
    const b = Math.round(p * 1e4), cur = counts.get(b);
    if (cur) { cur.count++; if (p > cur.maxVal) cur.maxVal = p; }
    else counts.set(b, { count: 1, maxVal: p });
  }
  let bestCount = 0, modeVal = 0;
  for (const { count, maxVal } of counts.values()) if (count >= minCount && (count > bestCount || (count === bestCount && maxVal > modeVal))) { bestCount = count; modeVal = maxVal; }
  return modeVal;
}
