/**
 * Issue 1563 / Issue 1564 / Issue 1628: Military 4-axis (cavalry / ranged / infantry / siege) objective evaluation engine.
 * Pure domain module: no React/UI imports, no direct core JSON imports.
 * Uses age-isolated UnitRankCache (`${age}:${unitId}`), pre-age trainingUnitAge filtering,
 * p90 cavalry calibration with split camel/lancer mastery, and unsealed objective no-gold anchoring.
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
  bdrExposureShare,
  computeCoreRatio,
  computeEffectiveMissing,
  computeGenericModePower,
  computeNoneCoverage,
  computeNoneUnitPower,
  computeUnitPower,
  isNonFieldCombatTech,
  isStatModeledMissingTech,
  resolveUnitAoeProfile,
  sameUnitIdSet,
  scoreMilitaryFullBranch,
  scoreMilitaryNoneBranch,
  selectBranchBest,
  tierFactor,
} from './civEvaluationMilitaryMath';
import { ALL_MIL_BRANCHES, EXCLUDED_MIL_UNIT_IDS, NON_COMBAT_BONUS_CLASSES, ROCKET_CART_IDS, type MilBranchDef } from './civEvaluationPool';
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
import { buildUnitCivRank, type UnitCivRankResult } from './unitCivRank';

export {
  ALL_MIL_BRANCHES,
  bdrExposureShare,
  computeEffectiveMissing,
  computeGenericModePower,
  computeUnitPower,
  EXCLUDED_MIL_UNIT_IDS,
  isNonFieldCombatTech,
  isStatModeledMissingTech,
  NON_COMBAT_BONUS_CLASSES,
  resolveUnitAoeProfile,
  tierFactor,
};

function civEverHasAxis(ctx: CivEvalContext, civEn: string, axis: MilAxisKey): boolean {
  return ALL_MIL_BRANCHES[axis].some((b) => b.unitIds.some((uid) => ctx.core.unitById[uid]?.civs.includes(civEn)));
}

function hasAgeSiegeEngineers(ctx: CivEvalContext, civEn: string, age: EvalAge, st: Readonly<Record<string, number>>): boolean {
  const t377 = ctx.core.techById[377];
  return st['t377'] === 1 && !!t377 && militaryTechAge(civEn, 377, t377.age) <= age;
}

function computeFullAxisPass(
  ctx: CivEvalContext,
  axis: MilAxisKey,
  age: EvalAge,
  civUnitMap: Map<string, Map<number, EvalUnitRow>>,
): {
  evidence: Record<string, MilitaryAxisEvidence>;
  topPowers: number[];
  coreBranches: readonly MilBranchDef[];
} {
  const branches = ALL_MIL_BRANCHES[axis];
  const branchBestByCiv = selectBranchBest(axis, branches, ctx.civs, civUnitMap);

  const civTopPowers: number[] = [];
  for (const c of ctx.civs) {
    let bestP = 0;
    for (const b of branches) {
      const ev = branchBestByCiv.get(b.id)!.get(c.en);
      if (ev && ev.power > bestP) bestP = ev.power;
    }
    if (bestP > 0) civTopPowers.push(bestP);
  }
  civTopPowers.sort((a, b) => a - b);
  const p05 = evalQuantile(civTopPowers, 0.05);
  const p90 = evalQuantile(civTopPowers, 0.9);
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
      const comp = Math.max(0.2, 1 - 0.15 * ev.effectiveMissingCount);
      const bScore = scoreMilitaryFullBranch({
        ctx,
        axis,
        age,
        civEn: c.en,
        st,
        hasSE,
        branchId: b.id,
        ev,
        comp,
        civTopPowers,
        p05,
        p90,
        p95,
        branchDist: branchPowerDist.get(b.id)!,
        bbcPowers,
        rocketPowers,
        convMangonelPowers,
      });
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
    const peak3 = civBranches[2]?.branchScore ?? 0;
    const coreRatio = computeCoreRatio(axis, age, coreBranches, civBranches);
    const seTerm = axis === 'siege' ? (hasSE ? 1.5 : 0) : 0;
    const depthBonus = axis === 'cavalry' && age >= 3 && peak3 > 0 ? (peak3 / 10) * 1.4 : 0;
    const cov = evalClamp(coreRatio * 4.5 + (peak2 / 10) * 3.5 + civBranches[0]!.upgradeCompleteness * 2.0 + seTerm + depthBonus, 0, 10);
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
    const { bonuses, unmodeled } = buildMilitaryBonusesAndUnmodeled(ctx, axis, age, entry.civ, entry.hasSE, topLines);
    evidence[en] = {
      score,
      status: 'ok',
      lines: topLines.map((b) => formatUnitLine(b.bestUnit)),
      bonuses,
      gaps: buildMilitaryGaps(axis, age, 'full', civUnitMap.get(en)!, entry.st, topLines, entry.hasSE, ctx.core),
      unmodeled,
    };
  }

  return { evidence, topPowers: civTopPowers, coreBranches };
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
    const noneMissingMap = new Map<string, Map<number, number>>();
    for (const c of ctx.civs) {
      fullUnitMap.set(c.en, new Map());
      noneMissingMap.set(c.en, new Map());
    }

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
          const aoe = resolveUnitAoeProfile(u, row.civ, age, selTechs);
          const splashModeled = aoe.effBlast > 0 && aoe.blastDamage !== 0;
          const multiProjModeled = aoe.effProj > 1;
          const unm = detectUnitUnmodeled({ unit: u, civ: row.civ, age, selectedTechs: selTechs });
          const filteredPills = [
            ...new Set(unm.filter((x) => !(splashModeled && x.kind === 'splash') && !(multiProjModeled && x.kind === 'multi-projectile')).map((x) => x.pill)),
          ];
          const eff = computeEffectiveMissing(res, row, { axis, unit: u, techById: ctx.core.techById });
          const noneEff = computeEffectiveMissing(res, row, { axis, unit: u, techById: ctx.core.techById, goldState: 'none' });
          noneMissingMap.get(row.civ)?.set(uid, noneEff.count);
          fullUnitMap.get(row.civ)?.set(uid, {
            unit: u,
            row,
            rankResult: res,
            acc: S.acc,
            effectiveMissingCount: eff.count,
            bloodlinesCompensated: eff.bloodlinesCompensated,
            unmodeledPills: filteredPills,
            bonus: S.bonus,
            power: computeUnitPower(axis, row, S.bonus, S.acc, S.ca, aoe, age, u.armc),
          });
        }
      }
    }

    const fullPass = computeFullAxisPass(ctx, axis, age, fullUnitMap);
    if (goldState === 'full') {
      result[axis] = fullPass.evidence;
      continue;
    }

    // goldState === 'none': filter trainable units to exact gold === 0, anchored objectively to full & no-gold distributions.
    const noneUnitMap = new Map<string, Map<number, EvalUnitRow>>();
    for (const c of ctx.civs) {
      const filtered = new Map<number, EvalUnitRow>();
      for (const [uid, ev] of fullUnitMap.get(c.en)!) {
        if (ev.row.gold !== 0) continue;
        // Issue 1817: use catalog minimum-range classification for the cross-axis physical anchor.
        const nonePower = computeNoneUnitPower(axis, ev.power, ev.row, ev.bonus, ev.unit.minr);
        filtered.set(uid, { ...ev, power: nonePower, origPower: axis === 'ranged' ? nonePower : ev.power });
      }
      noneUnitMap.set(c.en, filtered);
    }

    const noneBranchBest = selectBranchBest(axis, branches, ctx.civs, noneUnitMap);
    const noneTopPowers: number[] = [];
    for (const c of ctx.civs) {
      let bestP = 0;
      for (const b of branches) {
        const ev = noneBranchBest.get(b.id)!.get(c.en);
        if (ev && ev.power > bestP) bestP = ev.power;
      }
      if (bestP > 0) noneTopPowers.push(bestP);
    }
    noneTopPowers.sort((a, b) => a - b);

    const p05None = evalQuantile(noneTopPowers, 0.05);
    const p50None = evalQuantile(noneTopPowers, 0.5);
    const p95None = evalQuantile(noneTopPowers, 0.95);
    const p95Full = evalQuantile(fullPass.topPowers, 0.95);
    const edgeBaseline = Math.max(p50None, computeGenericModePower(noneTopPowers, 5));
    const universalNoneCore = branches.filter((b) => b.core && (noneBranchBest.get(b.id)?.size ?? 0) >= Math.ceil(ctx.civs.length * 0.5));

    for (const c of ctx.civs) {
      const fullEntry = fullPass.evidence[c.en]!;
      const st = civStatus(ctx.trees, c.en);
      const hasSE = hasAgeSiegeEngineers(ctx, c.en, age, st);
      const civBranches: CivBranchEval[] = [];
      for (const b of branches) {
        const ev = noneBranchBest.get(b.id)!.get(c.en);
        if (!ev) continue;
        const noneMissingCount = noneMissingMap.get(c.en)?.get(ev.unit.id) ?? ev.effectiveMissingCount;
        const noneComp = Math.max(0.55, 1 - 0.09 * noneMissingCount);
        const bScore = scoreMilitaryNoneBranch({
          power: ev.power,
          origPower: ev.origPower ?? ev.power,
          comp: noneComp,
          p95Full,
          p05None,
          p50None,
          p95None,
          noneTopPowers,
          fullTopPowers: fullPass.topPowers,
          tierFactor: tierFactor(axis, age, ev.unit, 'none'),
        });
        civBranches.push({ branchId: b.id, branchZh: b.zh, core: b.core, bestUnit: ev, branchScore: bScore, upgradeCompleteness: noneComp });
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
      const cov = computeNoneCoverage(axis, age, universalNoneCore, civBranches);

      let score: number;
      if (sameUnitIdSet(noneUnitMap.get(c.en)!, fullUnitMap.get(c.en)!)) {
        score = fullEntry.score;
      } else {
        const uncapped = evalRound1(0.8 * peak1 + 0.2 * cov);
        const bestNoneP = civBranches[0]!.bestUnit.power;
        const hasNoGoldEdge = bestNoneP > edgeBaseline + 1e-6 || civBranches.length >= 2;
        score = hasNoGoldEdge ? uncapped : Math.min(fullEntry.score, uncapped);
      }

      const topLines = civBranches.slice(0, 4);
      const { bonuses, unmodeled } = buildMilitaryBonusesAndUnmodeled(ctx, axis, age, c, hasSE, topLines);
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
