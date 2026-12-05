/**
 * Issue 1628: Pure mathematical helpers split from civEvaluationMilitary.ts to keep both modules well below 500 lines.
 * Covers stat-verified missing tech counting (Bloodlines 435 + Blast Furnace 75), per-axis combat power scalars,
 * branch-best selection, cavalry core-slot deduplication, and full/no-gold branch scoring formulas.
 */
import { militaryTechAge } from './availabilityAge';
import { hasIgnoreArmor } from './damageCore';
import { computeUnitAoeMultipliers, type UnitAoeProfile } from './civEvaluationMilitaryAoe';
import { DAT } from './datEffects';
import { TECH_EFFECTS } from './effects';
import type { CivBranchEval, EvalUnitRow } from './civEvaluationMilitaryEvidence';
import { NON_COMBAT_BONUS_CLASSES, SIEGE_MID_TIER_IDS, SIEGE_TOP_TIER_IDS, TREB_BOOST_UT_IDS, type MilBranchDef } from './civEvaluationPool';
import { evalClamp, evalRankPercentile, type CivEvalContext, type EvalAge, type GoldState, type MilAxisKey } from './civEvaluationTypes';
import type { Civ, Effect, Tech, Unit } from './types';
import type { UnitCivRankResult, UnitCivRankRow } from './unitCivRank';

export { computeUnitAoeMultipliers, resolveUnitAoeProfile } from './civEvaluationMilitaryAoe';
export type { UnitAoeProfile } from './civEvaluationMilitaryAoe';

const CAV_NON_MONK_ANTI_CLASSES: ReadonlySet<string> = new Set(['僧侣', ...NON_COMBAT_BONUS_CLASSES]);

const DAT_TECH_EN_BY_ID: ReadonlyMap<number, string> = new Map(Object.entries(DAT.techs).map(([en, t]) => [t.id, en]));
const FIELD_ECO_ATTR_IDS: ReadonlySet<number> = new Set([24, 61, 63, 100, 103, 104, 105, 106]);
const PANEL_MODELED_STATS: ReadonlySet<string> = new Set(['hp', 'atk', 'ma', 'pa', 'rng', 'spd', 'rof', 'acc', 'bonus', 'bdr', 'ca', 'los']);
const MODELED_ECO_ATTR_IDS: ReadonlySet<number> = new Set([22, 24, 100, 102, 103, 104, 105, 106, 115]);

/**
 * Issue 1817: Pure data-driven predicate identifying generic missing techs whose effects on `unit`
 * are already fully reflected in simulate() / unitCost() / computeUnitPower(), so goldState='none'
 * does not double-penalize them via noneComp. Unit-scoped eco check prevents false exclusion when
 * a tech carries unrelated eco commands on other units (e.g. Bracer a=61 on Lou Chuan / Retinue).
 */
export function isStatModeledMissingTech(techId: number, unit?: Unit, techById?: Readonly<Record<number, Pick<Tech, 'id' | 'en'>>>): boolean {
  const en = techById?.[techId]?.en ?? DAT_TECH_EN_BY_ID.get(techId);
  if (!en) return false;
  if (unit) {
    if (
      DAT.projectileGuidance?.[en]?.units.includes(unit.id) ||
      DAT.projectilePassThrough?.[en]?.units.includes(unit.id) ||
      DAT.projectilePoison?.[en]?.units.includes(unit.id)
    ) {
      return false;
    }
  } else if (DAT.projectileGuidance?.[en] || DAT.projectilePassThrough?.[en] || DAT.projectilePoison?.[en]) {
    return false;
  }
  const datTech = DAT.techs[en];
  const relevantEco = (datTech?.eco ?? []).filter((e) => (unit ? e.t?.includes(unit.id) : e.a !== undefined));
  if (relevantEco.some((e) => !MODELED_ECO_ATTR_IDS.has(e.a ?? -1))) return false;
  const rules = TECH_EFFECTS[en];
  const matched = rules ? (unit ? rules.filter(([pred]) => pred(unit)) : rules) : [];
  const effects = matched.flatMap(([, fx]) => fx);
  if (effects.length === 0) return relevantEco.length > 0;
  return effects.every((fx) => PANEL_MODELED_STATS.has(fx.s));
}

function isNonFieldEffect(fx: Effect): boolean {
  return fx.s === 'los' || (fx.s === 'bonus' && NON_COMBAT_BONUS_CLASSES.has(fx.vs));
}

/**
 * Issue 1804: Pure data-driven predicate identifying generic techs whose unit rules
 * in TECH_EFFECTS exclusively grant NON_COMBAT_BONUS_CLASSES (e.g. anti-building)
 * and/or pure LOS, with zero combat stat / cost / combatAbility / BDR gains.
 * Never excludes techs on the siege axis. On DE 188329, uniquely matches Arson (tech 602).
 */
export function isNonFieldCombatTech(techId: number, axis: MilAxisKey, unit?: Unit, techById?: Readonly<Record<number, Pick<Tech, 'id' | 'en'>>>): boolean {
  if (axis === 'siege') return false;
  const en = techById?.[techId]?.en ?? DAT_TECH_EN_BY_ID.get(techId);
  if (!en) return false;
  const datTech = DAT.techs[en];
  if (datTech?.eco.some((e) => FIELD_ECO_ATTR_IDS.has(e.a ?? -1))) return false;
  const rules = TECH_EFFECTS[en];
  if (!rules?.length) return false;
  const matched = unit ? rules.filter(([pred]) => pred(unit)) : rules;
  const effects = matched.flatMap(([, fx]) => fx);
  return effects.length > 0 && effects.every(isNonFieldEffect);
}

/** Stat-verified missing tech count: avoids penalizing Bloodlines (435) or Blast Furnace (75) when civ stats beat full-tech baseline. */
export function computeEffectiveMissing(
  res: UnitCivRankResult,
  row: UnitCivRankRow,
  opts?: { axis?: MilAxisKey; unit?: Unit; techById?: Readonly<Record<number, Pick<Tech, 'id' | 'en'>>>; goldState?: GoldState },
): { count: number; bloodlinesCompensated: boolean } {
  if (!row.missingTechs.length) return { count: 0, bloodlinesCompensated: false };
  const fullTechRows = res.rows.filter((x) => x.missingTechs.length === 0);
  const baseHp = fullTechRows.length ? Math.min(...fullTechRows.map((x) => x.hp)) : 0;
  const baseAtk = fullTechRows.length ? Math.min(...fullTechRows.map((x) => x.atk ?? 0)) : 0;
  const axis: MilAxisKey = opts?.axis ?? 'infantry';
  const goldState: GoldState = opts?.goldState ?? 'full';
  let count = 0;
  let bloodlinesCompensated = false;
  for (const mt of row.missingTechs) {
    if (isNonFieldCombatTech(mt.id, axis, opts?.unit, opts?.techById)) continue;
    if (mt.id === 435 && baseHp > 0 && row.hp >= baseHp - 1e-6) {
      bloodlinesCompensated = true;
      continue;
    }
    if (mt.id === 75 && baseAtk > 0 && (row.atk ?? 0) >= baseAtk - 1e-6) {
      continue;
    }
    if (goldState === 'none' && isStatModeledMissingTech(mt.id, opts?.unit, opts?.techById)) {
      continue;
    }
    count++;
  }
  return { count, bloodlinesCompensated };
}

/**
 * Issue 1871: Data-driven bonus-damage exposure share by military axis, age, and unit armor classes.
 * Replaces the uniform 0.50 factor so Feudal vanilla lines with mostly zero-bonus duels are not inflated,
 * while elephants and Castle/Imperial heavy cavalry retain realistic anti-counter durability value.
 */
export function bdrExposureShare(axis: MilAxisKey, age: EvalAge = 4, armc: readonly (readonly [string, number])[] = []): number {
  const hasArmc = (name: string) => armc.some(([cls]) => cls === name);
  if (hasArmc('战象')) return 0.45;
  if (axis === 'siege') return 0.35;
  if (axis === 'cavalry') return age <= 2 ? 0.15 : 0.35;
  if (axis === 'ranged') return hasArmc('骑兵') || hasArmc('骑射手') || hasArmc('骆驼') ? 0.25 : 0.15;
  return age <= 2 ? 0.12 : 0.18;
}

/** Deterministic full-tech combat power scalar per military axis (zero Castle-vs-Stable bt bias). */
export function computeUnitPower(
  axis: MilAxisKey,
  row: UnitCivRankRow,
  bonus: Record<string, number>,
  acc: number,
  combatAbility?: number,
  aoe?: UnitAoeProfile,
  age: EvalAge = 4,
  armc: readonly (readonly [string, number])[] = [],
): number {
  const bdr = row.bonusDamageReduction ?? 0;
  const durMult = 1 / Math.max(0.5, 1 - bdrExposureShare(axis, age, armc) * bdr);
  const cost = Math.max(30, row.totalCost);
  const atk = row.atk ?? 0;
  const rng = row.rng ?? 0;
  const rof = Math.max(0.5, row.rof ?? 2);
  const rawDps = row.dps ?? 0;
  const ignoreArmor = hasIgnoreArmor(combatAbility) && Number.isFinite(atk) && atk > 0;
  const maxCombatBonus = Math.max(
    0,
    ...Object.entries(bonus)
      .filter(([k, v]) => v > 0 && !NON_COMBAT_BONUS_CLASSES.has(k))
      .map(([, v]) => v),
  );
  const bldgBonus = Math.max(0, bonus['标准建筑'] ?? 0, bonus['所有建筑'] ?? 0, bonus['石质防御'] ?? 0, bonus['城堡'] ?? 0);

  if (axis === 'cavalry') {
    const effDps = ignoreArmor ? rawDps : 0.5 * rawDps + (0.5 * Math.max(1, atk - 5)) / rof;
    const { splashMult, projMult } = computeUnitAoeMultipliers('cavalry', effDps, rof, aoe);
    const maxMainCombatBonus = Math.max(
      0,
      ...Object.entries(bonus)
        .filter(([k, v]) => v > 0 && !CAV_NON_MONK_ANTI_CLASSES.has(k))
        .map(([, v]) => v),
    );
    const antiMonkBonus = Math.max(0, bonus['僧侣'] ?? 0);
    const D = row.hp * (1 + 0.08 * row.ma + 0.11 * row.pa) * durMult;
    const O = effDps * splashMult * projMult * (1 + 0.025 * Math.min(35, maxMainCombatBonus) + 0.008 * Math.min(18, antiMonkBonus));
    const M = row.spd * (1 + 0.15 * Math.min(3, rng));
    const C = Math.pow(135 / cost, 0.35);
    return Math.pow(Math.max(1, D), 0.34) * Math.pow(Math.max(0.1, O), 0.38) * Math.pow(Math.max(0.5, M), 0.5) * C;
  }
  if (axis === 'ranged') {
    const effDps = ignoreArmor ? rawDps : 0.4 * rawDps + (0.6 * Math.max(1, atk - 6)) / rof;
    const { splashMult, projMult } = computeUnitAoeMultipliers('ranged', effDps, rof, aoe);
    const accFactor = 0.78 + 0.22 * (Math.min(100, Math.max(45, acc)) / 100);
    const D = row.hp * (1 + 0.05 * row.ma + 0.09 * row.pa) * durMult;
    const O = effDps * splashMult * projMult * accFactor * (1 + 0.015 * Math.min(25, maxCombatBonus));
    const R = Math.max(2, rng);
    const C = Math.pow(80 / cost, 0.3);
    return Math.pow(Math.max(1, D), 0.16) * Math.pow(Math.max(0.1, O), 0.4) * Math.pow(R, 0.4) * Math.pow(Math.max(0.5, row.spd), 0.14) * C;
  }
  if (axis === 'infantry') {
    const effDps = ignoreArmor ? rawDps : 0.5 * rawDps + (0.5 * Math.max(1, atk - 4)) / rof;
    const { splashMult, projMult } = computeUnitAoeMultipliers('infantry', effDps, rof, aoe);
    const D = row.hp * (1 + 0.08 * row.ma + 0.11 * row.pa) * durMult;
    const O = effDps * splashMult * projMult * (1 + 0.014 * Math.min(35, maxCombatBonus));
    const M = row.spd * (1 + 0.09 * Math.min(5, rng));
    const C = Math.pow(70 / cost, 0.34);
    return Math.pow(Math.max(1, D), 0.4) * Math.pow(Math.max(0.1, O), 0.38) * Math.pow(Math.max(0.5, M), 0.26) * C;
  }
  const D = row.hp * (1 + 0.04 * Math.max(0, row.ma) + 0.06 * Math.max(0, row.pa)) * durMult;
  const { splashMult, projMult } = computeUnitAoeMultipliers('siege', rawDps, rof, aoe);
  const antiUnitO = rawDps * splashMult * projMult * (1 + 0.015 * Math.min(30, maxCombatBonus));
  const antiBldgO = ((atk + bldgBonus) / Math.max(1, rof)) * projMult;
  const O = Math.max(antiUnitO * 1.4, antiBldgO * 0.45 + antiUnitO * 0.7);
  const R = 1 + Math.max(0, rng);
  const M = Math.max(0.4, row.spd);
  const C = Math.pow(240 / cost, 0.24);
  return Math.pow(Math.max(1, D), 0.3) * Math.pow(Math.max(0.1, O), 0.38) * Math.pow(R, 0.22) * Math.pow(M, 0.1) * C;
}

/**
 * Issue 1804: No-gold trash-war effective power wrapper around computeUnitPower.
 * Keeps computeUnitPower untouched (zero full-gold drift) and contains ZERO ignore-armor
 * branching: when armor-ignore modeling lands in computeUnitPower, basePower carries the single-source
 * ignore-armor lift automatically with zero double-counting and zero patch required here.
 * For infantry trash wars:
 *   1. Replaces base-atk-only armor subtraction with counter-bonus-inclusive effective attack
 *      (`effAtk = atk + 0.6 * min(35, maxCombatBonus)`), normalized by `1 / (1 + 0.048 * maxB)`
 *      so Halberdier anti-cav attack does not collapse on missing Blast Furnace while preserving
 *      Malay Two-Handed Swordsman (#1) relative scale;
 *   2. Adds +0.14 cost elasticity (total 0.48) reflecting sustained zero-gold resource trading;
 *   3. Adds +0.26 infantry mobility exponent (total 0.52, matching cavalry's 0.50) reflecting
 *      trash-war chasing/kiting value (for example, fast spear lines with pierce-armor bonuses).
 * Issue 1817 adds a separate ranged close-combat liability factor for units with positive catalog minimum range.
 */
const RANGED_MIN_RANGE_NONE_FACTOR = 0.8;

export function computeNoneUnitPower(
  axis: MilAxisKey,
  basePower: number,
  row: UnitCivRankRow,
  bonus: Readonly<Record<string, number>>,
  minRange?: number,
): number {
  if (axis === 'ranged') {
    return typeof minRange === 'number' && Number.isFinite(minRange) && minRange > 0 ? basePower * RANGED_MIN_RANGE_NONE_FACTOR : basePower;
  }
  if (axis !== 'infantry') return basePower;
  const cost = Math.max(30, row.totalCost);
  const atk = row.atk ?? 0;
  const rof = Math.max(0.5, row.rof ?? 2);
  const rawDps = row.dps ?? 0;
  const maxB = Math.min(
    35,
    Math.max(
      0,
      ...Object.entries(bonus)
        .filter(([k, v]) => v > 0 && !NON_COMBAT_BONUS_CLASSES.has(k))
        .map(([, v]) => v),
    ),
  );
  const oldEff = 0.5 * rawDps + (0.5 * Math.max(1, atk - 4)) / rof;
  const oldO = oldEff * (1 + 0.014 * maxB);
  const effAtk = atk + 0.6 * maxB;
  const newO = ((0.5 * effAtk + 0.5 * Math.max(1, effAtk - 4)) / rof / (1 + 0.048 * maxB)) * (1 + 0.014 * maxB);
  const oScale = oldO > 0 ? Math.pow(newO / oldO, 0.38) : 1;
  const cScale = Math.pow(70 / cost, 0.14);
  const mScale = Math.pow(Math.max(0.5, row.spd), 0.26);
  return basePower * oScale * cScale * mScale;
}

export function selectBranchBest(
  axis: MilAxisKey,
  branches: readonly MilBranchDef[],
  civs: readonly Civ[],
  civUnitMap: Map<string, Map<number, EvalUnitRow>>,
): Map<string, Map<string, EvalUnitRow>> {
  const branchBestByCiv = new Map<string, Map<string, EvalUnitRow>>();
  for (const b of branches) {
    const m = new Map<string, EvalUnitRow>();
    for (const c of civs) {
      const umap = civUnitMap.get(c.en)!;
      if (axis === 'siege' && b.id === 'sg_artillery') {
        const pref = umap.get(1709) ?? umap.get(36) ?? umap.get(1923) ?? umap.get(1942) ?? umap.get(331);
        if (pref) m.set(c.en, pref);
        continue;
      }
      if (axis === 'siege' && b.id === 'sg_mangonel') {
        const pref = umap.get(588) ?? umap.get(1907) ?? umap.get(550) ?? umap.get(1904) ?? umap.get(280);
        if (pref) m.set(c.en, pref);
        continue;
      }
      let best: EvalUnitRow | null = null;
      for (const uid of b.unitIds) {
        const ev = umap.get(uid);
        if (ev && (!best || ev.power > best.power)) best = ev;
      }
      if (best) m.set(c.en, best);
    }
    branchBestByCiv.set(b.id, m);
  }
  return branchBestByCiv;
}

/**
 * Issue 1804: Castle-age (age === 3) zero-gold units that represent the civ's
 * terminal / highest-tier no-gold line in Imperial Age:
 * - 546 Light Cavalry (17 civs without Hussar)
 * - 6 Elite Skirmisher (49 civs; Imperial Skirmisher is Vietnamese-only)
 * - 185 Slinger (4 South American civs; no Imperial upgrade exists in catalog)
 * - 24 Crossbowman (Persians Kamandaran 488 zero-gold terminal ranged line;
 *       only enters noneUnitMap when row.gold === 0)
 */
export const IMPERIAL_NONE_MAX_TIER_IDS: ReadonlySet<number> = new Set([546, 6, 185, 24]);

export function tierFactor(axis: MilAxisKey, age: EvalAge, unit: Pick<Unit, 'id' | 'age'>, goldState: GoldState = 'full'): number {
  if (axis === 'siege') {
    if (age < 4) return unit.age >= age ? 1.0 : 0.5;
    return SIEGE_TOP_TIER_IDS.has(unit.id) ? 1.0 : SIEGE_MID_TIER_IDS.has(unit.id) ? 0.5 : 0.2;
  }
  if (goldState === 'none' && age === 4 && IMPERIAL_NONE_MAX_TIER_IDS.has(unit.id)) {
    return 1.0;
  }
  return unit.age >= age ? 1.0 : unit.age === age - 1 ? 0.55 : 0.25;
}

export function sameUnitIdSet(a: ReadonlyMap<number, EvalUnitRow>, b: ReadonlyMap<number, EvalUnitRow>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a.keys()) if (!b.has(id)) return false;
  return true;
}

/** Core-slot coverage ratio: for Castle/Imperial cavalry, main battle slot takes max(heavy, camel, lancer). */
export function computeCoreRatio(axis: MilAxisKey, age: EvalAge, coreBranches: readonly MilBranchDef[], civBranches: readonly CivBranchEval[]): number {
  const qualityOf = (branchId: string): number => {
    const found = civBranches.find((x) => x.branchId === branchId);
    return found ? tierFactor(axis, age, found.bestUnit.unit) * found.upgradeCompleteness : 0;
  };
  if (axis === 'cavalry' && age >= 3) {
    return (qualityOf('cav_light') + Math.max(qualityOf('cav_heavy'), qualityOf('cav_camel'), qualityOf('cav_lancer'))) / 2;
  }
  if (coreBranches.length === 0) return 0;
  let coreQuality = 0;
  for (const cb of coreBranches) coreQuality += qualityOf(cb.id);
  return coreQuality / coreBranches.length;
}

function strictBelowPct(val: number, sortedAsc: readonly number[]): number {
  if (sortedAsc.length <= 1) return 0;
  let lt = 0;
  for (const x of sortedAsc) if (x < val - 1e-9) lt++;
  return lt / (sortedAsc.length - 1);
}

interface FullBranchScoreParams {
  ctx: CivEvalContext;
  axis: MilAxisKey;
  age: EvalAge;
  civEn: string;
  st: Readonly<Record<string, number>>;
  hasSE: boolean;
  branchId: string;
  ev: EvalUnitRow;
  comp: number;
  civTopPowers: readonly number[];
  p05: number;
  p90: number;
  p95: number;
  branchDist: readonly number[];
  bbcPowers: readonly number[];
  rocketPowers: readonly number[];
  convMangonelPowers: readonly number[];
}

export function scoreMilitaryFullBranch(p: FullBranchScoreParams): number {
  const { ctx, axis, age, civEn, st, hasSE, branchId, ev, comp, civTopPowers, p05, p90, p95, branchDist } = p;
  const fullPct = evalRankPercentile(ev.power, branchDist);
  if (axis === 'siege') {
    if (age === 2) return 7.2;
    if (branchId === 'sg_artillery') {
      if (ev.unit.id === 1709 || ev.unit.id === 36) return evalClamp(6.6 + 3.2 * evalRankPercentile(ev.power, p.bbcPowers), 6.4, 9.8);
      if (ev.unit.id === 1923) return hasSE ? 7.2 : 6.0;
      if (ev.unit.id === 1942) return evalClamp(4.2 + 2.8 * fullPct + (hasSE ? 0.6 : 0), 3.8, 7.6);
      const hasTrebUT = [...TREB_BOOST_UT_IDS].some((tid) => {
        const t = ctx.core.techById[tid];
        return st['t' + tid] === 1 && !!t && t.civs.includes(civEn) && militaryTechAge(civEn, tid, t.age) <= age;
      });
      return evalClamp(2.4 + (hasSE ? 1.5 : 0) + (hasTrebUT ? 2.6 : 0), 2.2, 7.0);
    }
    if (branchId === 'sg_mangonel') {
      if (ev.unit.id === 1907) return evalClamp(6.2 + 2.8 * evalRankPercentile(ev.power, p.rocketPowers) + (hasSE ? 0.4 : 0), 6.0, 9.4);
      if (ev.unit.id === 1904) {
        return age === 3
          ? evalClamp(3.6 + 4.8 * evalRankPercentile(ev.power, p.rocketPowers) + (hasSE ? 0.6 : 0), 3.4, 9.0)
          : evalClamp(3.4 + 2.2 * evalRankPercentile(ev.power, p.rocketPowers) + (hasSE ? 0.4 : 0), 3.2, 6.0);
      }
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
      const globalBase = 1.5 + 8.3 * (0.6 * pct + 0.4 * robustRatio);
      const tf = tierFactor(axis, age, ev.unit);
      if (branchId === 'cav_camel' || branchId === 'cav_lancer') {
        const bMax = branchDist[branchDist.length - 1] ?? ev.power;
        const physInBranch = bMax > 0 ? evalClamp((ev.power / bMax - 0.65) / 0.35, 0, 1) : 0;
        const branchMastery = (3.8 + 5.2 * (0.45 * fullPct + 0.55 * physInBranch)) * (0.4 + 0.6 * tf * comp);
        return evalClamp(Math.max(globalBase, 0.3 * globalBase + 0.7 * branchMastery), 1.2, 9.6);
      }
      if (branchId === 'cav_light') {
        const branchMastery = (2.0 + 4.8 * fullPct) * (0.5 + 0.5 * tf * comp);
        return evalClamp(Math.max(globalBase, 0.65 * globalBase + 0.35 * branchMastery), 1.2, 9.6);
      }
      return evalClamp(globalBase * (0.85 + 0.15 * comp), 1.2, 10.0);
    }
    return evalClamp(1.5 + 8.3 * (0.65 * pct + 0.35 * robustRatio), 1.2, 10.0);
  }

  const robustRatio = p95 > p05 ? evalClamp((ev.power - p05) / (p95 - p05), 0, 1.05) : 0.5;
  return evalClamp(1.5 + 8.3 * (0.65 * pct + 0.35 * robustRatio), 1.2, 10.0);
}

export interface NoneBranchScoreParams {
  power: number;
  origPower: number;
  comp: number;
  p95Full: number;
  p05None: number;
  p50None: number;
  p95None: number;
  noneTopPowers: readonly number[];
  fullTopPowers: readonly number[];
  tierFactor?: number;
}

/** Objective no-gold branch anchoring using strict-below + rank percentile blend to eliminate tie-induced inflation. */
export function scoreMilitaryNoneBranch(p: NoneBranchScoreParams): number {
  const { power, origPower, comp, p95Full, p05None, p50None, p95None, noneTopPowers, fullTopPowers } = p;
  const physRatio = p95Full > 0 ? evalClamp((origPower / p95Full - 0.1) / 0.9, 0, 1.05) : 0;
  const noneExcess = p95None > p50None ? evalClamp((power - p50None) / (p95None - p50None), 0, 1.35) : 0;
  const noneSpread = p95None > p05None ? evalClamp((power - p05None) / (p95None - p05None), 0, 1.25) : 0;
  const nonePct = 0.25 * strictBelowPct(power, noneTopPowers) + 0.75 * evalRankPercentile(power, noneTopPowers);
  const fullPct = evalRankPercentile(origPower, fullTopPowers);
  const rawBScore = 1.25 + 8.05 * (0.45 * physRatio + 0.02 * fullPct + 0.12 * noneExcess + 0.33 * noneSpread + 0.08 * nonePct);
  const tf = p.tierFactor ?? 1;
  return evalClamp(rawBScore * (0.62 + 0.38 * comp) * (0.75 + 0.25 * tf), 1.0, 9.7);
}

/** Issue 1817: Core slot satisfies max(universal core mean, top effective no-gold branch quality), preserving peak2 breadth. */
export function computeNoneCoverage(
  axis: MilAxisKey,
  age: EvalAge,
  universalCoreBranches: readonly MilBranchDef[],
  civBranches: readonly CivBranchEval[],
): number {
  let coreSlotSum = 0;
  for (const cb of universalCoreBranches) {
    const found = civBranches.find((x) => x.branchId === cb.id);
    if (found) {
      coreSlotSum += tierFactor(axis, age, found.bestUnit.unit, 'none') * evalClamp(found.branchScore / 3.6, 0, 1);
    }
  }
  const peak1 = civBranches[0]!.branchScore;
  const topBranchSlotQuality = tierFactor(axis, age, civBranches[0]!.bestUnit.unit, 'none') * evalClamp(peak1 / 3.6, 0, 1);
  const universalCoreRatio = universalCoreBranches.length ? coreSlotSum / universalCoreBranches.length : 0;
  const coreSlotRatio = Math.max(universalCoreRatio, topBranchSlotQuality);
  const peak2 = civBranches[1]?.branchScore ?? 0;
  return evalClamp(coreSlotRatio * 7.5 + (peak2 / 10) * 2.5, 0, 10);
}

/** Issue 1817: Locks generic full-tech trash power mode (count >= 5) so even-N median drift cannot leak false positive deltas. */
export function computeGenericModePower(powers: readonly number[], minCount = 5): number {
  const counts = new Map<number, { count: number; maxVal: number }>();
  for (const p of powers) {
    const bucket = Math.round(p * 1e4);
    const cur = counts.get(bucket);
    if (cur) {
      cur.count++;
      if (p > cur.maxVal) cur.maxVal = p;
    } else {
      counts.set(bucket, { count: 1, maxVal: p });
    }
  }
  let bestCount = 0;
  let modeVal = 0;
  for (const { count, maxVal } of counts.values()) {
    if (count >= minCount && (count > bestCount || (count === bestCount && maxVal > modeVal))) {
      bestCount = count;
      modeVal = maxVal;
    }
  }
  return modeVal;
}
