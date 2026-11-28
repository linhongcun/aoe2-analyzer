/**
 * Issue 1563 / Issue 1564: Military 4-axis (cavalry / ranged / infantry / siege) objective evaluation engine.
 * Pure domain module: no React/UI imports, no direct core JSON imports.
 * Uses age-isolated UnitRankCache (`${age}:${unitId}`), pre-age trainingUnitAge filtering,
 * same-age full physical anchoring + powerCap monotonicity guard for goldState='none'.
 */
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import {
  buildFreeGoldTechPrereqs,
  buildMilitaryBonusesAndUnmodeled,
  buildMilitaryGaps,
  formatUnitLine,
  militaryEmptyReason,
  type CivBranchEval,
  type EvalUnitRow,
} from './civEvaluationMilitaryEvidence';
import {
  ALL_MIL_BRANCHES,
  EXCLUDED_MIL_UNIT_IDS,
  NON_COMBAT_BONUS_CLASSES,
  ROCKET_CART_IDS,
  SIEGE_MID_TIER_IDS,
  SIEGE_TOP_TIER_IDS,
  TREB_BOOST_UT_IDS,
  type MilBranchDef,
} from './civEvaluationPool';
import {
  evalClamp,
  evalQuantile,
  evalRankPercentile,
  evalRound1,
  unitRankCacheKey,
  type CivEvalContext,
  type EvalAge,
  type GoldState,
  type MilAxisKey,
  type MilitaryAxisEvidence,
  type UnitRankCache,
} from './civEvaluationTypes';
import { detectUnitUnmodeled } from './duelUnmodeled';
import { civStatus, simulate, type SimContext } from './simulator';
import type { Civ, Unit } from './types';
import { buildUnitCivRank, type UnitCivRankResult, type UnitCivRankRow } from './unitCivRank';

export { ALL_MIL_BRANCHES, EXCLUDED_MIL_UNIT_IDS, NON_COMBAT_BONUS_CLASSES };

/** Stat-verified missing tech count: avoids double-penalizing Bloodlines (435) when civ HP beats generic full-tech baseline. */
export function computeEffectiveMissing(res: UnitCivRankResult, row: UnitCivRankRow): { count: number; bloodlinesCompensated: boolean } {
  if (!row.missingTechs.length) return { count: 0, bloodlinesCompensated: false };
  const fullTechRows = res.rows.filter((x) => x.missingTechs.length === 0);
  const baseHp = fullTechRows.length ? Math.min(...fullTechRows.map((x) => x.hp)) : 0;
  let count = 0;
  let bloodlinesCompensated = false;
  for (const mt of row.missingTechs) {
    if (mt.id === 435 && baseHp > 0 && row.hp >= baseHp - 1e-6) {
      bloodlinesCompensated = true;
      continue;
    }
    count++;
  }
  return { count, bloodlinesCompensated };
}

/** Deterministic full-tech combat power scalar per military axis (zero Castle-vs-Stable bt bias). */
export function computeUnitPower(axis: MilAxisKey, row: UnitCivRankRow, bonus: Record<string, number>, acc: number): number {
  const bdr = row.bonusDamageReduction ?? 0;
  const durMult = 1 / Math.max(0.5, 1 - 0.5 * bdr);
  const cost = Math.max(30, row.totalCost);
  const atk = row.atk ?? 0;
  const rof = Math.max(0.5, row.rof ?? 2);
  const rawDps = row.dps ?? 0;
  const maxCombatBonus = Math.max(
    0,
    ...Object.entries(bonus)
      .filter(([k, v]) => v > 0 && !NON_COMBAT_BONUS_CLASSES.has(k))
      .map(([, v]) => v),
  );
  const bldgBonus = Math.max(0, bonus['标准建筑'] ?? 0, bonus['所有建筑'] ?? 0, bonus['石质防御'] ?? 0, bonus['城堡'] ?? 0);

  if (axis === 'cavalry') {
    const effDps = 0.5 * rawDps + (0.5 * Math.max(1, atk - 5)) / rof;
    const D = row.hp * (1 + 0.08 * row.ma + 0.11 * row.pa) * durMult;
    const O = effDps * (1 + 0.015 * Math.min(35, maxCombatBonus));
    const M = row.spd * (1 + 0.05 * Math.min(4, row.rng));
    const C = Math.pow(135 / cost, 0.3);
    return Math.pow(Math.max(1, D), 0.38) * Math.pow(Math.max(0.1, O), 0.36) * Math.pow(Math.max(0.5, M), 0.42) * C;
  }
  if (axis === 'ranged') {
    const effDps = 0.4 * rawDps + (0.6 * Math.max(1, atk - 6)) / rof;
    const accFactor = 0.78 + 0.22 * (Math.min(100, Math.max(45, acc)) / 100);
    const D = row.hp * (1 + 0.05 * row.ma + 0.09 * row.pa) * durMult;
    const O = effDps * accFactor * (1 + 0.015 * Math.min(25, maxCombatBonus));
    const R = Math.max(2, row.rng);
    const C = Math.pow(80 / cost, 0.3);
    return Math.pow(Math.max(1, D), 0.16) * Math.pow(Math.max(0.1, O), 0.4) * Math.pow(R, 0.4) * Math.pow(Math.max(0.5, row.spd), 0.14) * C;
  }
  if (axis === 'infantry') {
    const effDps = 0.5 * rawDps + (0.5 * Math.max(1, atk - 4)) / rof;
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

function selectBranchBest(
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

function civEverHasAxis(ctx: CivEvalContext, civEn: string, axis: MilAxisKey): boolean {
  return ALL_MIL_BRANCHES[axis].some((b) => b.unitIds.some((uid) => ctx.core.unitById[uid]?.civs.includes(civEn)));
}

function hasAgeSiegeEngineers(ctx: CivEvalContext, civEn: string, age: EvalAge, st: Readonly<Record<string, number>>): boolean {
  const t377 = ctx.core.techById[377];
  return st['t377'] === 1 && !!t377 && militaryTechAge(civEn, 377, t377.age) <= age;
}

function tierFactor(axis: MilAxisKey, age: EvalAge, unit: Unit): number {
  if (axis === 'siege') {
    if (age < 4) return unit.age >= age ? 1.0 : 0.5;
    return SIEGE_TOP_TIER_IDS.has(unit.id) ? 1.0 : SIEGE_MID_TIER_IDS.has(unit.id) ? 0.5 : 0.2;
  }
  return unit.age >= age ? 1.0 : unit.age === age - 1 ? 0.55 : 0.25;
}

function computeFullAxisPass(
  ctx: CivEvalContext,
  axis: MilAxisKey,
  age: EvalAge,
  civUnitMap: Map<string, Map<number, EvalUnitRow>>,
): {
  evidence: Record<string, MilitaryAxisEvidence>;
  topPowers: number[];
  bestPowerByCiv: Map<string, number>;
  coreBranches: readonly MilBranchDef[];
} {
  const branches = ALL_MIL_BRANCHES[axis];
  const branchBestByCiv = selectBranchBest(axis, branches, ctx.civs, civUnitMap);

  const bestPowerByCiv = new Map<string, number>();
  const civTopPowers: number[] = [];
  for (const c of ctx.civs) {
    let bestP = 0;
    for (const b of branches) {
      const ev = branchBestByCiv.get(b.id)!.get(c.en);
      if (ev && ev.power > bestP) bestP = ev.power;
    }
    bestPowerByCiv.set(c.en, bestP);
    if (bestP > 0) civTopPowers.push(bestP);
  }
  civTopPowers.sort((a, b) => a - b);
  const p05 = evalQuantile(civTopPowers, 0.05);
  const p95 = evalQuantile(civTopPowers, 0.95);

  const branchPowerDist = new Map<string, number[]>();
  for (const b of branches) {
    branchPowerDist.set(
      b.id,
      [...branchBestByCiv.get(b.id)!.values()].map((e) => e.power).sort((a, b) => a - b),
    );
  }
  const bbcPowers = ctx.civs
    .map((c) => civUnitMap.get(c.en)!.get(1709) ?? civUnitMap.get(c.en)!.get(36))
    .filter((x): x is EvalUnitRow => !!x)
    .map((x) => x.power)
    .sort((a, b) => a - b);
  const rocketPowers = ctx.civs
    .map((c) => civUnitMap.get(c.en)!.get(1907) ?? civUnitMap.get(c.en)!.get(1904))
    .filter((x): x is EvalUnitRow => !!x)
    .map((x) => x.power)
    .sort((a, b) => a - b);
  const convMangonelPowers = [...(branchBestByCiv.get('sg_mangonel')?.values() ?? [])]
    .filter((x) => !ROCKET_CART_IDS.has(x.unit.id))
    .map((x) => x.power)
    .sort((a, b) => a - b);

  const coreBranches = age === 4 ? branches.filter((b) => b.core) : branches.filter((b) => b.core && (branchBestByCiv.get(b.id)?.size ?? 0) > 0);
  const evidence: Record<string, MilitaryAxisEvidence> = {};
  const rawByCiv = new Map<string, { raw: number; branches: CivBranchEval[]; st: Record<string, number>; civ: Civ; hasSE: boolean }>();

  for (const c of ctx.civs) {
    const st = civStatus(ctx.trees, c.en);
    const hasSE = hasAgeSiegeEngineers(ctx, c.en, age, st);
    const civBranches: CivBranchEval[] = [];
    for (const b of branches) {
      const ev = branchBestByCiv.get(b.id)!.get(c.en);
      if (!ev) continue;
      const fullPct = evalRankPercentile(ev.power, branchPowerDist.get(b.id)!);
      let bScore: number;
      if (axis === 'siege') {
        if (age === 2) {
          bScore = 7.2;
        } else if (b.id === 'sg_artillery') {
          if (ev.unit.id === 1709 || ev.unit.id === 36) bScore = evalClamp(6.6 + 3.2 * evalRankPercentile(ev.power, bbcPowers), 6.4, 9.8);
          else if (ev.unit.id === 1923) bScore = hasSE ? 7.2 : 6.0;
          else if (ev.unit.id === 1942) bScore = evalClamp(4.2 + 2.8 * fullPct + (hasSE ? 0.6 : 0), 3.8, 7.6);
          else {
            const hasTrebUT = [...TREB_BOOST_UT_IDS].some((tid) => {
              const t = ctx.core.techById[tid];
              return st['t' + tid] === 1 && !!t && t.civs.includes(c.en) && militaryTechAge(c.en, tid, t.age) <= age;
            });
            bScore = evalClamp(2.4 + (hasSE ? 1.5 : 0) + (hasTrebUT ? 2.6 : 0), 2.2, 7.0);
          }
        } else if (b.id === 'sg_mangonel') {
          if (ev.unit.id === 1907) bScore = evalClamp(6.2 + 2.8 * evalRankPercentile(ev.power, rocketPowers) + (hasSE ? 0.4 : 0), 6.0, 9.4);
          else if (ev.unit.id === 1904) {
            bScore =
              age === 3
                ? evalClamp(3.6 + 4.8 * evalRankPercentile(ev.power, rocketPowers) + (hasSE ? 0.6 : 0), 3.4, 9.0)
                : evalClamp(3.4 + 2.2 * evalRankPercentile(ev.power, rocketPowers) + (hasSE ? 0.4 : 0), 3.2, 6.0);
          } else bScore = evalClamp(1.5 + 8.1 * evalRankPercentile(ev.power, convMangonelPowers) + (hasSE ? 0.3 : 0), 1.5, 9.8);
        } else if (b.id === 'sg_unique') bScore = evalClamp(6.4 + 3.2 * fullPct + (hasSE ? 0.3 : 0), 6.2, 9.8);
        else if (b.id === 'sg_scorpion') bScore = evalClamp(1.5 + 7.5 * fullPct + (hasSE ? 0.4 : 0), 1.5, 9.4);
        else bScore = evalClamp(1.5 + 8.1 * fullPct + (hasSE ? 0.3 : 0), 1.5, 9.8);
      } else {
        const pct = evalRankPercentile(ev.power, civTopPowers);
        const robustRatio = p95 > p05 ? evalClamp((ev.power - p05) / (p95 - p05), 0, 1.05) : 0.5;
        bScore = evalClamp(1.5 + 8.3 * (0.65 * pct + 0.35 * robustRatio), 1.2, 10.0);
      }
      const comp = Math.max(0.2, 1 - 0.15 * ev.effectiveMissingCount);
      civBranches.push({ branchId: b.id, branchZh: b.zh, core: b.core, bestUnit: ev, branchScore: bScore, upgradeCompleteness: comp });
    }

    if (civBranches.length === 0) {
      const emptyStatus = civEverHasAxis(ctx, c.en, axis) ? 'locked' : 'none';
      const reason = militaryEmptyReason(axis, age, emptyStatus);
      evidence[c.en] = {
        score: 0,
        status: emptyStatus,
        ...(emptyStatus === 'locked' ? { emptyReason: reason } : {}),
        lines: [],
        bonuses: [],
        gaps: emptyStatus === 'none' ? [reason] : [],
        unmodeled: [],
      };
      continue;
    }

    civBranches.sort((a, b) => b.branchScore - a.branchScore || a.branchId.localeCompare(b.branchId));
    const peak1 = civBranches[0]!.branchScore;
    const peak2 = civBranches[1]?.branchScore ?? 0;
    let coreQuality = 0;
    for (const cb of coreBranches) {
      const found = civBranches.find((x) => x.branchId === cb.id);
      if (!found) continue;
      coreQuality += tierFactor(axis, age, found.bestUnit.unit) * found.upgradeCompleteness;
    }
    const coreRatio = coreBranches.length > 0 ? coreQuality / coreBranches.length : 0;
    const seTerm = axis === 'siege' ? (hasSE ? 1.5 : 0) : 0;
    const cov = evalClamp(coreRatio * 4.5 + (peak2 / 10) * 3.5 + civBranches[0]!.upgradeCompleteness * 2.0 + seTerm, 0, 10);
    rawByCiv.set(c.en, { raw: 0.8 * peak1 + 0.2 * cov, branches: civBranches, st, civ: c, hasSE });
  }

  const siegeVals = axis === 'siege' ? [...rawByCiv.values()].map((x) => x.raw).sort((a, b) => a - b) : [];
  const minS = siegeVals[0] ?? 0;
  const maxS = siegeVals[siegeVals.length - 1] ?? 1;

  for (const [en, entry] of rawByCiv) {
    const score =
      axis === 'siege' && rawByCiv.size > 1
        ? evalRound1(2.2 + (0.6 * evalRankPercentile(entry.raw, siegeVals) + 0.4 * ((entry.raw - minS) / Math.max(0.1, maxS - minS))) * 7.4)
        : evalRound1(entry.raw);
    const topLines = entry.branches.slice(0, 4);
    const { bonuses, unmodeled } = buildMilitaryBonusesAndUnmodeled(ctx, axis, entry.civ, entry.hasSE, topLines);
    evidence[en] = {
      score,
      status: 'ok',
      lines: topLines.map((b) => formatUnitLine(b.bestUnit)),
      bonuses,
      gaps: buildMilitaryGaps(axis, age, 'full', civUnitMap.get(en)!, entry.st, topLines, entry.hasSE, ctx.core),
      unmodeled,
    };
  }

  return { evidence, topPowers: civTopPowers, bestPowerByCiv, coreBranches };
}

function sameUnitIdSet(a: ReadonlyMap<number, EvalUnitRow>, b: ReadonlyMap<number, EvalUnitRow>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a.keys()) if (!b.has(id)) return false;
  return true;
}

export function evaluateMilitaryAxes(
  ctx: CivEvalContext,
  simCtx: SimContext,
  age: EvalAge,
  goldState: GoldState,
  unitRankCache: UnitRankCache = new Map(),
): Record<MilAxisKey, Record<string, MilitaryAxisEvidence>> {
  const result: Record<MilAxisKey, Record<string, MilitaryAxisEvidence>> = {
    cavalry: {},
    ranged: {},
    infantry: {},
    siege: {},
  };
  const getRank = (u: Unit): UnitCivRankResult => {
    const key = unitRankCacheKey(age, u.id);
    let cached = unitRankCache.get(key);
    if (!cached) {
      cached = buildUnitCivRank(simCtx, u, age);
      unitRankCache.set(key, cached);
    }
    return cached;
  };

  for (const axis of ['cavalry', 'ranged', 'infantry', 'siege'] as const) {
    const branches = ALL_MIL_BRANCHES[axis];
    const fullUnitMap = new Map<string, Map<number, EvalUnitRow>>();
    for (const c of ctx.civs) fullUnitMap.set(c.en, new Map());

    for (const b of branches) {
      for (const uid of b.unitIds) {
        const u = ctx.core.unitById[uid];
        if (!u) continue;
        // Pre-filter before buildUnitCivRank to prevent upward clamping of requestedAge.
        if (!u.civs.some((civ) => trainingUnitAge(civ, u.id, u.age) <= age)) continue;
        const res = getRank(u);
        for (const row of res.rows) {
          if (trainingUnitAge(row.civ, u.id, u.age) > age) continue;
          const S = simulate(simCtx, u, row.civ, age, new Set(row.selTechIds), new Set(), undefined, 0);
          const selTechs = row.selTechIds.map((id) => ctx.core.techById[id]!).filter(Boolean);
          const unm = detectUnitUnmodeled({ unit: u, civ: row.civ, age, selectedTechs: selTechs });
          const eff = computeEffectiveMissing(res, row);
          fullUnitMap.get(row.civ)?.set(uid, {
            unit: u,
            row,
            rankResult: res,
            acc: S.acc,
            effectiveMissingCount: eff.count,
            bloodlinesCompensated: eff.bloodlinesCompensated,
            unmodeledPills: [...new Set(unm.map((x) => x.pill))],
            power: computeUnitPower(axis, row, S.bonus, S.acc),
          });
        }
      }
    }

    const fullPass = computeFullAxisPass(ctx, axis, age, fullUnitMap);
    if (goldState === 'full') {
      result[axis] = fullPass.evidence;
      continue;
    }

    // goldState === 'none': filter trainable units to exact gold === 0, anchored to same-age full distribution.
    const noneUnitMap = new Map<string, Map<number, EvalUnitRow>>();
    for (const c of ctx.civs) {
      const filtered = new Map<number, EvalUnitRow>();
      for (const [uid, ev] of fullUnitMap.get(c.en)!) {
        if (ev.row.gold === 0) filtered.set(uid, ev);
      }
      noneUnitMap.set(c.en, filtered);
    }

    const noneBranchBest = selectBranchBest(axis, branches, ctx.civs, noneUnitMap);
    const noneBestPByCiv = new Map<string, number>();
    const noneTopPowers: number[] = [];
    for (const c of ctx.civs) {
      let bestP = 0;
      for (const b of branches) {
        const ev = noneBranchBest.get(b.id)!.get(c.en);
        if (ev && ev.power > bestP) bestP = ev.power;
      }
      noneBestPByCiv.set(c.en, bestP);
      if (bestP > 0) noneTopPowers.push(bestP);
    }
    noneTopPowers.sort((a, b) => a - b);

    const p95Full = evalQuantile(fullPass.topPowers, 0.95);
    const noneCoreBranches = fullPass.coreBranches;

    for (const c of ctx.civs) {
      const fullEntry = fullPass.evidence[c.en]!;
      const st = civStatus(ctx.trees, c.en);
      const hasSE = hasAgeSiegeEngineers(ctx, c.en, age, st);
      const civBranches: CivBranchEval[] = [];
      for (const b of branches) {
        const ev = noneBranchBest.get(b.id)!.get(c.en);
        if (!ev) continue;
        const physRatio = p95Full > 0 ? evalClamp((ev.power / p95Full - 0.38) / 0.62, 0, 1.02) : 0;
        const bScore = evalClamp(
          1.0 + 8.6 * (0.56 * physRatio + 0.34 * evalRankPercentile(ev.power, noneTopPowers) + 0.1 * evalRankPercentile(ev.power, fullPass.topPowers)),
          1.0,
          9.6,
        );
        const comp = Math.max(0.2, 1 - 0.15 * ev.effectiveMissingCount);
        civBranches.push({ branchId: b.id, branchZh: b.zh, core: b.core, bestUnit: ev, branchScore: bScore, upgradeCompleteness: comp });
      }

      if (civBranches.length === 0) {
        const emptyStatus = axis === 'siege' && fullEntry.status === 'locked' ? 'locked' : 'no-free-unit';
        const reason = militaryEmptyReason(axis, age, emptyStatus);
        result[axis][c.en] = {
          score: 0,
          status: emptyStatus,
          emptyReason: reason,
          lines: [],
          bonuses: [],
          gaps: [],
          unmodeled: [],
        };
        continue;
      }

      civBranches.sort((a, b) => b.branchScore - a.branchScore || a.branchId.localeCompare(b.branchId));
      const peak1 = civBranches[0]!.branchScore;
      const peak2 = civBranches[1]?.branchScore ?? 0;
      let coreQuality = 0;
      for (const cb of noneCoreBranches) {
        const found = civBranches.find((x) => x.branchId === cb.id);
        if (!found) continue;
        coreQuality += tierFactor(axis, age, found.bestUnit.unit) * found.upgradeCompleteness;
      }
      const coreRatio = noneCoreBranches.length > 0 ? coreQuality / noneCoreBranches.length : 0;
      const cov = evalClamp(coreRatio * 4.5 + (peak2 / 10) * 3.5 + civBranches[0]!.upgradeCompleteness * 2.0, 0, 10);

      let score: number;
      if (sameUnitIdSet(noneUnitMap.get(c.en)!, fullUnitMap.get(c.en)!)) {
        score = fullEntry.score;
      } else {
        const fullBestP = fullPass.bestPowerByCiv.get(c.en) ?? 0;
        const noneBestP = noneBestPByCiv.get(c.en) ?? 0;
        const powerCap = fullBestP > 0 ? evalRound1(fullEntry.score * Math.min(1, noneBestP / fullBestP)) : fullEntry.score;
        score = Math.min(fullEntry.score, powerCap, evalRound1(0.8 * peak1 + 0.2 * cov));
      }

      const topLines = civBranches.slice(0, 4);
      const { bonuses, unmodeled } = buildMilitaryBonusesAndUnmodeled(ctx, axis, c, hasSE, topLines);
      const freeGoldTechs = buildFreeGoldTechPrereqs(ctx, c.en, age, axis, st);
      result[axis][c.en] = {
        score,
        status: 'ok',
        lines: topLines.map((b) => formatUnitLine(b.bestUnit)),
        bonuses,
        gaps: buildMilitaryGaps(axis, age, 'none', noneUnitMap.get(c.en)!, st, topLines, hasSE, ctx.core),
        unmodeled,
        ...(freeGoldTechs.length ? { freeGoldTechs } : {}),
      };
    }
  }
  return result;
}
