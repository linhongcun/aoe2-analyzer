/**
 * Issue 1628: Pure mathematical helpers split from civEvaluationMilitary.ts to keep both modules well below 500 lines.
 * Covers stat-verified missing tech counting (Bloodlines 435 + Blast Furnace 75), per-axis combat power scalars,
 * branch-best selection, cavalry core-slot deduplication, and full/no-gold branch scoring formulas.
 */
import { militaryTechAge } from './availabilityAge';
import { hasIgnoreArmor } from './damageCore';
import type { CivBranchEval, EvalUnitRow } from './civEvaluationMilitaryEvidence';
import { NON_COMBAT_BONUS_CLASSES, SIEGE_MID_TIER_IDS, SIEGE_TOP_TIER_IDS, TREB_BOOST_UT_IDS, type MilBranchDef } from './civEvaluationPool';
import { evalClamp, evalRankPercentile, type CivEvalContext, type EvalAge, type MilAxisKey } from './civEvaluationTypes';
import type { Civ, Unit } from './types';
import type { UnitCivRankResult, UnitCivRankRow } from './unitCivRank';

const CAV_NON_MONK_ANTI_CLASSES: ReadonlySet<string> = new Set(['僧侣', ...NON_COMBAT_BONUS_CLASSES]);

/** Stat-verified missing tech count: avoids penalizing Bloodlines (435) or Blast Furnace (75) when civ stats beat full-tech baseline. */
export function computeEffectiveMissing(res: UnitCivRankResult, row: UnitCivRankRow): { count: number; bloodlinesCompensated: boolean } {
  if (!row.missingTechs.length) return { count: 0, bloodlinesCompensated: false };
  const fullTechRows = res.rows.filter((x) => x.missingTechs.length === 0);
  const baseHp = fullTechRows.length ? Math.min(...fullTechRows.map((x) => x.hp)) : 0;
  const baseAtk = fullTechRows.length ? Math.min(...fullTechRows.map((x) => x.atk ?? 0)) : 0;
  let count = 0;
  let bloodlinesCompensated = false;
  for (const mt of row.missingTechs) {
    if (mt.id === 435 && baseHp > 0 && row.hp >= baseHp - 1e-6) {
      bloodlinesCompensated = true;
      continue;
    }
    if (mt.id === 75 && baseAtk > 0 && (row.atk ?? 0) >= baseAtk - 1e-6) {
      continue;
    }
    count++;
  }
  return { count, bloodlinesCompensated };
}

/** Deterministic full-tech combat power scalar per military axis (zero Castle-vs-Stable bt bias). */
export function computeUnitPower(axis: MilAxisKey, row: UnitCivRankRow, bonus: Record<string, number>, acc: number, combatAbility?: number): number {
  const bdr = row.bonusDamageReduction ?? 0;
  const durMult = 1 / Math.max(0.5, 1 - 0.5 * bdr);
  const cost = Math.max(30, row.totalCost);
  const atk = row.atk ?? 0;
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
    const maxMainCombatBonus = Math.max(
      0,
      ...Object.entries(bonus)
        .filter(([k, v]) => v > 0 && !CAV_NON_MONK_ANTI_CLASSES.has(k))
        .map(([, v]) => v),
    );
    const antiMonkBonus = Math.max(0, bonus['僧侣'] ?? 0);
    const D = row.hp * (1 + 0.08 * row.ma + 0.11 * row.pa) * durMult;
    const O = effDps * (1 + 0.025 * Math.min(35, maxMainCombatBonus) + 0.008 * Math.min(18, antiMonkBonus));
    const M = row.spd * (1 + 0.15 * Math.min(3, row.rng));
    const C = Math.pow(135 / cost, 0.35);
    return Math.pow(Math.max(1, D), 0.34) * Math.pow(Math.max(0.1, O), 0.38) * Math.pow(Math.max(0.5, M), 0.5) * C;
  }
  if (axis === 'ranged') {
    const effDps = ignoreArmor ? rawDps : 0.4 * rawDps + (0.6 * Math.max(1, atk - 6)) / rof;
    const accFactor = 0.78 + 0.22 * (Math.min(100, Math.max(45, acc)) / 100);
    const D = row.hp * (1 + 0.05 * row.ma + 0.09 * row.pa) * durMult;
    const O = effDps * accFactor * (1 + 0.015 * Math.min(25, maxCombatBonus));
    const R = Math.max(2, row.rng);
    const C = Math.pow(80 / cost, 0.3);
    return Math.pow(Math.max(1, D), 0.16) * Math.pow(Math.max(0.1, O), 0.4) * Math.pow(R, 0.4) * Math.pow(Math.max(0.5, row.spd), 0.14) * C;
  }
  if (axis === 'infantry') {
    const effDps = ignoreArmor ? rawDps : 0.5 * rawDps + (0.5 * Math.max(1, atk - 4)) / rof;
    const D = row.hp * (1 + 0.08 * row.ma + 0.11 * row.pa) * durMult;
    const O = effDps * (1 + 0.014 * Math.min(35, maxCombatBonus));
    const M = row.spd * (1 + 0.09 * Math.min(5, row.rng));
    const C = Math.pow(70 / cost, 0.34);
    return Math.pow(Math.max(1, D), 0.4) * Math.pow(Math.max(0.1, O), 0.38) * Math.pow(Math.max(0.5, M), 0.26) * C;
  }
  const D = row.hp * (1 + 0.04 * Math.max(0, row.ma) + 0.06 * Math.max(0, row.pa)) * durMult;
  const antiUnitO = rawDps * (1 + 0.015 * Math.min(30, maxCombatBonus));
  const antiBldgO = (atk + bldgBonus) / Math.max(1, rof);
  const O = Math.max(antiUnitO * 1.4, antiBldgO * 0.45 + antiUnitO * 0.7);
  const R = 1 + Math.max(0, row.rng);
  const M = Math.max(0.4, row.spd);
  const C = Math.pow(240 / cost, 0.24);
  return Math.pow(Math.max(1, D), 0.3) * Math.pow(Math.max(0.1, O), 0.38) * Math.pow(R, 0.22) * Math.pow(M, 0.1) * C;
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

function tierFactor(axis: MilAxisKey, age: EvalAge, unit: Unit): number {
  if (axis === 'siege') {
    if (age < 4) return unit.age >= age ? 1.0 : 0.5;
    return SIEGE_TOP_TIER_IDS.has(unit.id) ? 1.0 : SIEGE_MID_TIER_IDS.has(unit.id) ? 0.5 : 0.2;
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

interface NoneBranchScoreParams {
  power: number;
  comp: number;
  p95Full: number;
  p05None: number;
  p50None: number;
  p95None: number;
  noneTopPowers: readonly number[];
  fullTopPowers: readonly number[];
}

/** Objective no-gold branch anchoring using strict-below + rank percentile blend to eliminate tie-induced inflation. */
export function scoreMilitaryNoneBranch(p: NoneBranchScoreParams): number {
  const { power, comp, p95Full, p05None, p50None, p95None, noneTopPowers, fullTopPowers } = p;
  const physRatio = p95Full > 0 ? evalClamp((power / p95Full - 0.42) / 0.58, 0, 1.05) : 0;
  const noneExcess = p95None > p50None ? evalClamp((power - p50None) / (p95None - p50None), 0, 1.35) : 0;
  const noneSpread = p95None > p05None ? evalClamp((power - p05None) / (p95None - p05None), 0, 1.25) : 0;
  const nonePct = 0.65 * strictBelowPct(power, noneTopPowers) + 0.35 * evalRankPercentile(power, noneTopPowers);
  const fullPct = evalRankPercentile(power, fullTopPowers);
  const rawBScore = 1.0 + 8.4 * (0.38 * physRatio + 0.16 * noneExcess + 0.2 * noneSpread + 0.16 * nonePct + 0.1 * fullPct);
  return evalClamp(rawBScore * (0.82 + 0.18 * comp), 1.0, 9.6);
}
