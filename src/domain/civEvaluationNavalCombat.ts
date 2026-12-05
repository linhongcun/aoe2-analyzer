/**
 * Issue 1565: Naval 5 combat axes (galley / fire / hulk / demo / siege_ship) objective evaluation engine.
 * Zero civ-name hardcoding, zero unmodeled/duplicate magic constants.
 * Pure domain module: zero React/UI imports, zero direct core JSON imports.
 */
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { EVAL_AGE_ZH } from './civEvaluationMeta';
import {
  buildNavalCombatBonusesAndUnmodeled,
  buildNavalCombatGaps,
  formatNavalUnitLine,
  type NavalBranchEval,
  type NavalEvalUnitRow,
} from './civEvaluationNavalEvidence';
import { NAVAL_COMBAT_BRANCHES, type NavalBranchDef } from './civEvaluationNavalPool';
import {
  evalClamp,
  evalQuantile,
  evalRankPercentile,
  evalRound1,
  unitRankCacheKey,
  type ArmyResearchLite,
  type CivEvalContext,
  type EvalAge,
  type NavalCombatAxisEvidence,
  type NavalCombatAxisKey,
  type UnitRankCache,
} from './civEvaluationTypes';
import { modeledFullProjectiles } from './duelFighter';
import { detectUnitUnmodeled } from './duelUnmodeled';
import { TECH_EFFECTS } from './effects';
import { civStatus, simulate, type SimContext } from './simulator';
import type { Civ, Tech, Unit } from './types';
import { buildUnitCivRank, type UnitCivRankMissingTech, type UnitCivRankResult, type UnitCivRankRow } from './unitCivRank';

/**
 * Computes effective research cost multiplier for a tech from army_research.json civ mods (Type 101).
 * Returns 1.0 when unmodified, < 1.0 when discounted or free (e.g. Turks 376 => 0.5, Italians 376 => 0.75).
 */
export function techCostMultiplier(armyResearch: ArmyResearchLite, civEn: string, techId: number): number {
  const mods = (armyResearch.civs[civEn]?.mods ?? []).filter((m) => m.Type === 101 && m.A === techId);
  if (!mods.length) return 1;
  let allResMul = 1;
  const perRes = new Map<number, number>();
  for (const m of mods) {
    if (m.B === -1) {
      if (m.C === 2 && Number.isFinite(m.D)) allResMul *= m.D;
      else if (m.C === 0 && m.D === 0) allResMul = 0;
    } else if (m.B >= 0) {
      const prev = perRes.get(m.B) ?? 1;
      if (m.C === 2 && Number.isFinite(m.D)) perRes.set(m.B, prev * m.D);
      else if (m.C === 0 && m.D === 0) perRes.set(m.B, 0);
    }
  }
  if (perRes.size === 0) return evalClamp(allResMul, 0, 1);
  const avgRes = [...perRes.values()].reduce((s, v) => s + v, 0) / perRes.size;
  return evalClamp(allResMul * avgRes, 0, 1);
}

/**
 * Missing tech audit with single-civ unique warship fix (Issue 1565):
 * buildUnitCivRank derives missingTechs from the union of owning civs, so single-civ unique ships
 * (1302/1004/1006/831/832/1750) always report empty missingTechs. Here we explicitly scan TECH_EFFECTS
 * + Imperial Shipwright (373) against civStatus & militaryTechAge.
 */
export function computeNavalMissingTechs(
  ctx: CivEvalContext,
  simCtx: SimContext,
  u: Unit,
  row: UnitCivRankRow,
  civEn: string,
  age: EvalAge,
  st: Readonly<Record<string, number>>,
): UnitCivRankMissingTech[] {
  if (u.civs.length >= 2) return row.missingTechs;
  const byId = new Map<number, Tech>();
  for (const [en, rules] of Object.entries(TECH_EFFECTS)) {
    const t = simCtx.techByEn[en];
    if (!t || t.type === 'UniqueTech' || t.age > age) continue;
    if (rules.some(([pred]) => pred(u))) byId.set(t.id, t);
  }
  if (age >= 4) {
    const t373 = ctx.core.techById[373];
    if (t373) byId.set(373, t373);
  }
  return [...byId.values()]
    .filter((t) => !(st['t' + t.id] === 1 && militaryTechAge(civEn, t.id, t.age) <= age))
    .sort((a, b) => a.age - b.age || a.id - b.id)
    .map((t) => ({ id: t.id, zh: t.zh, age: t.age }));
}

function effectiveNavalMissingCount(u: Unit, res: UnitCivRankResult, row: UnitCivRankRow, missing: readonly UnitCivRankMissingTech[]): number {
  if (!missing.length) return 0;
  let genericSwCost = Infinity;
  if (res.rows.length >= 2) {
    const withSw = res.rows.filter((r) => r.selTechIds.includes(373) && r.missingTechs.length === 0);
    if (withSw.length) genericSwCost = Math.min(...withSw.map((r) => r.totalCost));
  } else {
    genericSwCost = (u.cost.Wood ?? 0) * 0.8 + (u.cost.Gold ?? 0) + (u.cost.Food ?? 0);
  }
  let count = 0;
  for (const mt of missing) {
    if (mt.id === 373 && row.totalCost <= genericSwCost + 1e-6) continue;
    count++;
  }
  return count;
}

/** Deterministic full-tech naval unit combat power scalar (TRD R2 §3.2). */
export function computeNavalUnitPower(axis: NavalCombatAxisKey, u: Unit, row: UnitCivRankRow, bonus: Record<string, number>): number {
  const cost = Math.max(40, row.totalCost);
  const gold = Math.max(20, row.gold);
  const bt = Math.max(10, row.bt);
  const atk = row.atk ?? 0;
  const rof = Math.max(0.15, row.rof ?? 2);
  const dps = row.dps ?? atk / rof;
  const bShip = Math.max(0, bonus['船只'] ?? 0, bonus['远程战船'] ?? 0, bonus['喷火船'] ?? 0, bonus['重型战舰'] ?? 0, bonus['渔船'] ?? 0);
  const bBldg = Math.max(0, bonus['标准建筑'] ?? 0, bonus['所有建筑'] ?? 0, bonus['石质防御'] ?? 0, bonus['城堡'] ?? 0);
  const proj = axis === 'galley' || axis === 'hulk' ? modeledFullProjectiles(u) : 1;
  const rng = row.rng ?? 0;

  if (axis === 'galley') {
    const D = row.hp * (1 + 0.04 * row.ma + 0.11 * row.pa);
    const oEff = ((0.55 * atk + 0.45 * Math.max(1, atk - 5) + 0.28 * bShip) * proj) / rof;
    return (
      Math.pow(Math.max(1, D), 0.32) *
      Math.pow(Math.max(0.1, oEff), 0.42) *
      Math.pow(Math.max(4, rng), 0.36) *
      Math.pow(Math.max(0.5, row.spd), 0.24) *
      Math.pow(120 / cost, 0.3) *
      Math.pow(30 / gold, 0.14) *
      Math.pow(27 / bt, 0.08)
    );
  }
  if (axis === 'fire') {
    const D = row.hp * (1 + 0.08 * row.ma + 0.11 * row.pa);
    const O = dps + (0.25 * bShip) / rof;
    return (
      Math.pow(Math.max(1, D), 0.36) *
      Math.pow(Math.max(0.1, O), 0.4) *
      Math.pow(Math.max(1.5, rng), 0.24) *
      Math.pow(Math.max(0.5, row.spd), 0.28) *
      Math.pow(120 / cost, 0.28) *
      Math.pow(45 / gold, 0.12) *
      Math.pow(27 / bt, 0.08)
    );
  }
  if (axis === 'hulk') {
    const D = row.hp * (1 + 0.09 * row.ma + 0.1 * row.pa);
    const O = (dps + (0.2 * bShip) / rof) * proj;
    const R = 1 + 0.22 * Math.max(0, rng - 1);
    return (
      Math.pow(Math.max(1, D), 0.42) *
      Math.pow(Math.max(0.1, O), 0.38) *
      Math.pow(R, 0.3) *
      Math.pow(Math.max(0.5, row.spd), 0.22) *
      Math.pow(110 / cost, 0.3) *
      Math.pow(35 / gold, 0.12) *
      Math.pow(27 / bt, 0.08)
    );
  }
  if (axis === 'demo') {
    const D = row.hp * (1 + 0.04 * row.ma + 0.08 * row.pa);
    const blast = Math.max(1.5, u.blast || 2.5);
    const O = atk * Math.pow(blast / 2.5, 0.45) * (1 + 0.0012 * bBldg);
    return (
      Math.pow(Math.max(1, D), 0.26) *
      Math.pow(Math.max(0.1, O), 0.46) *
      Math.pow(Math.max(0.5, row.spd), 0.38) *
      Math.pow(125 / cost, 0.28) *
      Math.pow(80 / gold, 0.1) *
      Math.pow(31 / bt, 0.08)
    );
  }
  const D = row.hp * (1 + 0.04 * row.ma + 0.08 * row.pa);
  const O = Math.max(dps, 0.5 * dps + (0.5 * (atk + bBldg)) / rof);
  return (
    Math.pow(Math.max(1, D), 0.26) *
    Math.pow(Math.max(0.1, O), 0.34) *
    Math.pow(Math.max(8, rng), 0.55) *
    Math.pow(Math.max(0.5, row.spd), 0.18) *
    Math.pow(310 / cost, 0.24) *
    Math.pow(150 / gold, 0.1) *
    Math.pow(35 / bt, 0.1)
  );
}

function selectNavalBranchBest(
  axis: NavalCombatAxisKey,
  branches: readonly NavalBranchDef[],
  civs: readonly Civ[],
  civUnitMap: Map<string, Map<number, NavalEvalUnitRow>>,
): Map<string, Map<string, NavalEvalUnitRow>> {
  const out = new Map<string, Map<string, NavalEvalUnitRow>>();
  for (const b of branches) {
    const m = new Map<string, NavalEvalUnitRow>();
    for (const c of civs) {
      const umap = civUnitMap.get(c.en)!;
      if (axis === 'siege_ship') {
        const pref = umap.get(691) ?? umap.get(420) ?? umap.get(1948) ?? umap.get(1795) ?? umap.get(2633);
        if (pref) m.set(c.en, pref);
        continue;
      }
      let best: NavalEvalUnitRow | null = null;
      for (const uid of b.unitIds) {
        const ev = umap.get(uid);
        if (!ev) continue;
        if (!best || ev.unit.age > best.unit.age || (ev.unit.age === best.unit.age && ev.power > best.power)) {
          best = ev;
        }
      }
      if (best) m.set(c.en, best);
    }
    out.set(b.id, m);
  }
  return out;
}

/** Evaluates all 5 naval combat axes across all 56 civilizations at a given age (2 | 3 | 4). */
export function evaluateNavalCombatAxes(
  ctx: CivEvalContext,
  simCtx: SimContext,
  age: EvalAge,
  unitRankCache: UnitRankCache = new Map(),
): Record<NavalCombatAxisKey, Record<string, NavalCombatAxisEvidence>> {
  const result: Record<NavalCombatAxisKey, Record<string, NavalCombatAxisEvidence>> = {
    galley: {},
    fire: {},
    hulk: {},
    demo: {},
    siege_ship: {},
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

  for (const axis of ['galley', 'fire', 'hulk', 'demo', 'siege_ship'] as const) {
    if (axis === 'siege_ship' && age < 4) {
      for (const c of ctx.civs) {
        result.siege_ship[c.en] = {
          score: 0,
          status: 'age-locked',
          emptyReason: `${EVAL_AGE_ZH[age]}尚未解锁攻城舰船，进入帝王时代后方可建造。`,
          lines: [],
          bonuses: [],
          gaps: [],
          unmodeled: [],
        };
      }
      continue;
    }

    const branches = NAVAL_COMBAT_BRANCHES[axis];
    const civUnitMap = new Map<string, Map<number, NavalEvalUnitRow>>();
    for (const c of ctx.civs) civUnitMap.set(c.en, new Map());

    for (const b of branches) {
      for (const uid of b.unitIds) {
        const u = ctx.core.unitById[uid];
        if (!u || !u.civs.some((civ) => trainingUnitAge(civ, u.id, u.age) <= age)) continue;
        const res = getRank(u);
        for (const row of res.rows) {
          if (trainingUnitAge(row.civ, u.id, u.age) > age) continue;
          const st = civStatus(ctx.trees, row.civ);
          const S = simulate(simCtx, u, row.civ, age, new Set(row.selTechIds), new Set(), undefined, 0);
          const detectIds = new Set<number>([...row.selTechIds, ...row.activeUnmodeledTechIds]);
          const detectTechs = [...detectIds].map((id) => ctx.core.techById[id]!).filter(Boolean);
          const unm = detectUnitUnmodeled({ unit: u, civ: row.civ, age, selectedTechs: detectTechs });
          const missing = computeNavalMissingTechs(ctx, simCtx, u, row, row.civ, age, st);
          civUnitMap.get(row.civ)?.set(uid, {
            unit: u,
            row,
            rankResult: res,
            missingTechs: missing,
            effectiveMissingCount: effectiveNavalMissingCount(u, res, row, missing),
            unmodeledPills: [...new Set(unm.map((x) => x.pill))],
            power: computeNavalUnitPower(axis, u, row, S.bonus),
          });
        }
      }
    }

    const branchBest = selectNavalBranchBest(axis, branches, ctx.civs, civUnitMap);
    const axisTopPowers: number[] = [];
    for (const c of ctx.civs) {
      let bestP = 0;
      for (const b of branches) {
        const ev = branchBest.get(b.id)!.get(c.en);
        if (ev && ev.power > bestP) bestP = ev.power;
      }
      if (bestP > 0) axisTopPowers.push(bestP);
    }
    axisTopPowers.sort((a, b) => a - b);
    const p05 = evalQuantile(axisTopPowers, 0.05);
    const p50 = evalQuantile(axisTopPowers, 0.5);
    const p95 = evalQuantile(axisTopPowers, 0.95);
    const tieFracAtMedian = axisTopPowers.length ? axisTopPowers.filter((x) => Math.abs(x - p50) <= 1e-6).length / axisTopPowers.length : 0;

    const clusterPowers = (uid: number): number[] =>
      ctx.civs
        .map((c) => branchBest.get('nv_siege')?.get(c.en))
        .filter((ev): ev is NavalEvalUnitRow => !!ev && ev.unit.id === uid)
        .map((ev) => ev.power)
        .sort((a, b) => a - b);
    const s691 = axis === 'siege_ship' ? clusterPowers(691) : [];
    const s420 = axis === 'siege_ship' ? clusterPowers(420) : [];
    const s1948 = axis === 'siege_ship' ? clusterPowers(1948) : [];
    const s1795 = axis === 'siege_ship' ? clusterPowers(1795) : [];
    const s2633 = axis === 'siege_ship' ? clusterPowers(2633) : [];
    const blend = (p: number, s: readonly number[]): number => {
      if (s.length <= 1) return 0.5;
      const pct = evalRankPercentile(p, s);
      const norm = (p - s[0]!) / Math.max(0.05, s[s.length - 1]! - s[0]!);
      return 0.5 * pct + 0.5 * evalClamp(norm, 0, 1);
    };

    for (const c of ctx.civs) {
      const st = civStatus(ctx.trees, c.en);
      const civBranches: NavalBranchEval[] = [];
      for (const b of branches) {
        const ev = branchBest.get(b.id)!.get(c.en);
        if (!ev) continue;
        let bScore: number;
        if (axis === 'siege_ship') {
          if (ev.unit.id === 691) {
            const discount376 = Math.max(0, 1 - techCostMultiplier(ctx.armyResearch, c.en, 376));
            bScore = evalClamp(6.8 + 2.6 * blend(ev.power, s691) + 0.6 * discount376, 6.5, 9.8);
          } else if (ev.unit.id === 420) {
            bScore = evalClamp(3.6 + 2.7 * blend(ev.power, s420), 3.2, 6.4);
          } else if (ev.unit.id === 1948) {
            bScore = evalClamp(6.6 + 2.8 * blend(ev.power, s1948), 6.2, 9.5);
          } else if (ev.unit.id === 1795) {
            bScore = evalClamp(6.1 + 2.4 * blend(ev.power, s1795), 5.8, 8.7);
          } else {
            bScore = evalClamp(5.7 + 2.9 * blend(ev.power, s2633), 5.2, 8.8);
          }
        } else if (tieFracAtMedian >= 0.65) {
          bScore = evalClamp(5.5 + 22.0 * (ev.power / Math.max(0.01, p50) - 1), 2.5, 9.6);
        } else {
          const pct = evalRankPercentile(ev.power, axisTopPowers);
          const upper = axis === 'galley' ? evalQuantile(axisTopPowers, 0.9) : p95;
          const robustRatio = upper > p05 ? evalClamp((ev.power - p05) / (upper - p05), 0, 1.05) : 0.5;
          const tierPenalty = age === 4 && ev.unit.age < 4 ? (axis === 'demo' ? 1.6 : 1.3) : 0;
          bScore = evalClamp(2.0 + 7.6 * (0.55 * pct + 0.45 * robustRatio) - tierPenalty, 1.5, 9.8);
        }
        const comp = Math.max(0.25, 1 - 0.14 * ev.effectiveMissingCount);
        civBranches.push({ branchId: b.id, branchZh: b.zh, core: b.core, bestUnit: ev, branchScore: bScore, upgradeCompleteness: comp });
      }

      if (!civBranches.length) {
        result[axis][c.en] = {
          score: 0,
          status: 'missing-line',
          emptyReason: axis === 'demo' ? '本文明科技树不含爆破船线（爆破筏至重型爆破船）；本轴不计分。' : '本文明科技树不含本舰种线；本轴不计分。',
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
      const primaryComp = civBranches[0]!.upgradeCompleteness;
      const hasCore = civBranches.some((b) => b.core);

      const score =
        axis === 'siege_ship'
          ? evalRound1(0.85 * peak1 + 0.15 * (primaryComp * 10))
          : evalRound1(0.8 * peak1 + 0.2 * evalClamp((hasCore ? 4.4 : 2.6) + 3.8 * primaryComp + (peak2 > 0 ? (2.4 * peak2) / 10 : 0), 0, 10));

      const topLines = civBranches.slice(0, 3);
      const { bonuses, unmodeled } = buildNavalCombatBonusesAndUnmodeled(ctx, axis, c, age, st, topLines, techCostMultiplier);
      result[axis][c.en] = {
        score,
        status: 'ok',
        lines: topLines.map((b) => formatNavalUnitLine(axis, b.bestUnit)),
        bonuses,
        gaps: buildNavalCombatGaps(axis, age, civUnitMap.get(c.en)!, st, topLines),
        unmodeled,
      };
    }
  }

  return result;
}
