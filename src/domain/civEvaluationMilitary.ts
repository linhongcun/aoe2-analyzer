/**
 * Issue 1563: Military 4-axis (cavalry / ranged / infantry / siege) objective evaluation engine.
 * Pure domain module: no React/UI imports, no direct core JSON imports.
 * Uses unitCivRank + simulator + duelUnmodeled over 197 trainable land combat units (excluding 1260).
 */
import { detectUnitUnmodeled } from './duelUnmodeled';
import { civStatus, simulate, type SimContext } from './simulator';
import type { Civ, Unit } from './types';
import { buildUnitCivRank, type UnitCivRankResult, type UnitCivRankRow } from './unitCivRank';
import {
  ALL_MIL_BRANCHES,
  AXIS_BONUS_RE,
  EXCLUDED_MIL_UNIT_IDS,
  NON_COMBAT_BONUS_CLASSES,
  ROCKET_CART_IDS,
  SIEGE_MID_TIER_IDS,
  SIEGE_TOP_TIER_IDS,
  TREB_BOOST_UT_IDS,
} from './civEvaluationPool';
import {
  evalClamp,
  evalQuantile,
  evalRankPercentile,
  evalRound1,
  type CivEvalContext,
  type EvalAge,
  type EvalEvidenceLine,
  type GoldState,
  type MilAxisKey,
  type MilitaryAxisEvidence,
} from './civEvaluationTypes';

export { ALL_MIL_BRANCHES, EXCLUDED_MIL_UNIT_IDS, NON_COMBAT_BONUS_CLASSES };

interface EvalUnitRow {
  unit: Unit;
  row: UnitCivRankRow;
  rankResult: UnitCivRankResult;
  acc: number;
  effectiveMissingCount: number;
  bloodlinesCompensated: boolean;
  unmodeledPills: string[];
  power: number;
}

interface CivBranchEval {
  branchId: string;
  branchZh: string;
  core: boolean;
  bestUnit: EvalUnitRow;
  branchScore: number;
  upgradeCompleteness: number;
}

const fmtStat = (v: number): string => (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10));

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

function formatUnitLine(ev: EvalUnitRow): EvalEvidenceLine {
  const { unit, row, rankResult } = ev;
  const parts: string[] = [];
  const total = rankResult.rows.length;
  const hpRank = total >= 2 ? rankResult.rows.filter((x) => x.hp > row.hp + 1e-6).length + 1 : 0;
  const rngRank = total >= 2 && row.rng > 1 ? rankResult.rows.filter((x) => x.rng > row.rng + 1e-6).length + 1 : 0;
  parts.push(hpRank > 0 ? `${Math.round(row.hp)} HP 全站 #${hpRank}/${total}` : `${Math.round(row.hp)} HP`);
  if (row.atk !== null) parts.push(`${fmtStat(row.atk)} 攻`);
  if (row.rng > 1) parts.push(rngRank === 1 && hpRank > 1 ? `${fmtStat(row.rng)} 射程 全站 #1/${total}` : `${fmtStat(row.rng)} 射程`);
  parts.push(`${Math.round(row.ma)}/${Math.round(row.pa)} 甲`);
  let tail = '满科技';
  if (row.missingTechs.length > 0) {
    const missingStr = row.missingTechs.map((t) => t.zh).join('、');
    tail = ev.bloodlinesCompensated && ev.effectiveMissingCount === 0 ? `缺${missingStr}，文明骑兵生命加成已高于常规满科技线` : `缺${missingStr}`;
  }
  const line: EvalEvidenceLine = { id: unit.id, zh: unit.zh, summary: `${parts.join(' / ')}（${tail}）` };
  if (unit.type === 'RegionalUnit') line.regional = true;
  return line;
}

function buildMilitaryGaps(axis: MilAxisKey, umap: Map<number, EvalUnitRow>, st: Record<string, number>, topBranches: CivBranchEval[]): string[] {
  const gaps: string[] = [];
  const add = (text: string) => {
    if (!gaps.includes(text)) gaps.push(text);
  };
  if (axis === 'cavalry') {
    if (!umap.has(441) && !umap.has(1707)) add(umap.has(546) ? '缺翼骑兵' : '缺轻骑兵/翼骑兵');
    if (!umap.has(569) && !umap.has(1813) && !umap.has(1946) && !umap.has(1134)) add(umap.has(283) ? '缺游侠' : '缺重装骑士线');
    if (st['t435'] !== 1 && !topBranches.some((b) => b.bestUnit.bloodlinesCompensated)) add('缺血统');
  } else if (axis === 'ranged') {
    if (!umap.has(492)) add('缺劲弩手');
    if (!umap.has(6) && !umap.has(1155)) add('缺精锐掷矛手');
    if (st['t437'] !== 1) add('缺扳指');
    if (st['t201'] !== 1) add('缺护腕');
  } else if (axis === 'infantry') {
    if (!umap.has(567) && !umap.has(1793)) add('缺冠军剑士');
    if (!umap.has(358) && !umap.has(359)) add('缺长枪兵、长戟兵');
    else if (!umap.has(359)) add('缺长戟兵');
    if (st['t875'] !== 1) add('缺软甲');
  } else {
    if (!umap.has(36) && !umap.has(1709)) add('缺手推炮');
    if (!umap.has(588) && !umap.has(1907)) add('缺重型投石车');
    if (!umap.has(548) && !umap.has(1746)) add('缺重型冲车');
    if (st['t377'] !== 1) add('缺攻城技师');
  }
  for (const b of topBranches.slice(0, 2)) {
    for (const mt of b.bestUnit.row.missingTechs) {
      if (mt.id === 435 && b.bestUnit.bloodlinesCompensated) continue;
      if (gaps.length < 5) add(`缺${mt.zh}`);
    }
  }
  return gaps.slice(0, 5);
}

function buildMilitaryBonusesAndUnmodeled(
  ctx: CivEvalContext,
  axis: MilAxisKey,
  civ: Civ,
  st: Record<string, number>,
  topBranches: CivBranchEval[],
): { bonuses: string[]; unmodeled: string[] } {
  const bonuses: string[] = [];
  const addBonus = (s: string) => {
    if (s && !bonuses.includes(s)) bonuses.push(s);
  };
  for (const line of civ.bon) {
    if (AXIS_BONUS_RE[axis].test(line) && bonuses.length < 3) addBonus(line);
  }
  const seenUt = new Set<number>();
  for (const b of topBranches) {
    for (const tid of [...b.bestUnit.row.selTechIds, ...b.bestUnit.row.activeUnmodeledTechIds]) {
      const t = ctx.core.techById[tid];
      if (t && t.type === 'UniqueTech' && t.civs.includes(civ.en) && !seenUt.has(t.id)) {
        seenUt.add(t.id);
        addBonus(`独特科技「${t.zh}」`);
      }
    }
  }
  if (axis === 'siege' && st['t377'] === 1) addBonus('已拥有攻城技师（射程 +1 / 对建筑伤害 +20%）');
  if (topBranches.some((b) => b.bestUnit.bloodlinesCompensated)) addBonus('缺血统但文明骑兵生命加成已高于常规满科技线');

  const unmodeled: string[] = [];
  const addUnm = (s: string) => {
    if (s && !unmodeled.includes(s)) unmodeled.push(s);
  };
  for (const b of topBranches) {
    const ev = b.bestUnit;
    if (ev.unmodeledPills.length > 0) addUnm(`${ev.unit.zh}：${ev.unmodeledPills.join('、')}`);
    if (ev.row.relicBonus) addUnm(`${ev.unit.zh}：圣物加攻（每枚 +${ev.row.relicBonus.perRelicAtk}，最高 +${ev.row.relicBonus.maxAtk}）`);
    if (ev.row.ignoreArmorTech) addUnm(`${ev.unit.zh}：无视近甲（${ev.row.ignoreArmorTech}）`);
    if (ev.unit.form) addUnm(`${ev.unit.zh}：具备可切换/二阶段形态「${ev.unit.form.zh}」`);
  }
  return { bonuses: bonuses.slice(0, 5), unmodeled: unmodeled.slice(0, 4) };
}

export function evaluateMilitaryAxes(
  ctx: CivEvalContext,
  simCtx: SimContext,
  age: EvalAge,
  goldState: GoldState,
  unitRankCache: Map<number, UnitCivRankResult>,
): Record<MilAxisKey, Record<string, MilitaryAxisEvidence>> {
  const result: Record<MilAxisKey, Record<string, MilitaryAxisEvidence>> = {
    cavalry: {},
    ranged: {},
    infantry: {},
    siege: {},
  };
  const getRank = (u: Unit): UnitCivRankResult => {
    let cached = unitRankCache.get(u.id);
    if (!cached) {
      cached = buildUnitCivRank(simCtx, u, age);
      unitRankCache.set(u.id, cached);
    }
    return cached;
  };

  for (const axis of ['cavalry', 'ranged', 'infantry', 'siege'] as const) {
    const branches = ALL_MIL_BRANCHES[axis];
    const civUnitMap = new Map<string, Map<number, EvalUnitRow>>();
    for (const c of ctx.civs) civUnitMap.set(c.en, new Map());

    for (const b of branches) {
      for (const uid of b.unitIds) {
        const u = ctx.core.unitById[uid];
        if (!u) continue;
        const res = getRank(u);
        for (const row of res.rows) {
          if (goldState === 'none' && row.gold > 0) continue;
          const S = simulate(simCtx, u, row.civ, age, new Set(row.selTechIds), new Set(), undefined, 0);
          const selTechs = row.selTechIds.map((id) => ctx.core.techById[id]!).filter(Boolean);
          const unm = detectUnitUnmodeled({ unit: u, civ: row.civ, age, selectedTechs: selTechs });
          const eff = computeEffectiveMissing(res, row);
          civUnitMap.get(row.civ)?.set(uid, {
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

    const branchBestByCiv = new Map<string, Map<string, EvalUnitRow>>();
    for (const b of branches) {
      const m = new Map<string, EvalUnitRow>();
      for (const c of ctx.civs) {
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

    const coreBranches = branches.filter((b) => b.core);
    const rawByCiv = new Map<string, { raw: number; branches: CivBranchEval[]; st: Record<string, number>; civ: Civ }>();

    for (const c of ctx.civs) {
      const st = civStatus(ctx.trees, c.en);
      const hasSE = st['t377'] === 1;
      const civBranches: CivBranchEval[] = [];
      for (const b of branches) {
        const ev = branchBestByCiv.get(b.id)!.get(c.en);
        if (!ev) continue;
        const fullPct = evalRankPercentile(ev.power, branchPowerDist.get(b.id)!);
        let bScore: number;
        if (axis === 'siege') {
          if (b.id === 'sg_artillery') {
            if (ev.unit.id === 1709 || ev.unit.id === 36) bScore = evalClamp(6.6 + 3.2 * evalRankPercentile(ev.power, bbcPowers), 6.4, 9.8);
            else if (ev.unit.id === 1923) bScore = hasSE ? 7.2 : 6.0;
            else if (ev.unit.id === 1942) bScore = evalClamp(4.2 + 2.8 * fullPct + (hasSE ? 0.6 : 0), 3.8, 7.6);
            else {
              const hasTrebUT = [...TREB_BOOST_UT_IDS].some((tid) => st['t' + tid] === 1 && ctx.core.techById[tid]?.civs.includes(c.en));
              bScore = evalClamp(2.4 + (hasSE ? 1.5 : 0) + (hasTrebUT ? 2.6 : 0), 2.2, 7.0);
            }
          } else if (b.id === 'sg_mangonel') {
            if (ev.unit.id === 1907) bScore = evalClamp(6.2 + 2.8 * evalRankPercentile(ev.power, rocketPowers) + (hasSE ? 0.4 : 0), 6.0, 9.4);
            else if (ev.unit.id === 1904) bScore = evalClamp(3.4 + 2.2 * evalRankPercentile(ev.power, rocketPowers) + (hasSE ? 0.4 : 0), 3.2, 6.0);
            else bScore = evalClamp(1.5 + 8.1 * evalRankPercentile(ev.power, convMangonelPowers) + (hasSE ? 0.3 : 0), 1.5, 9.8);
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
        const emptyStatus = goldState === 'none' ? 'no-free-unit' : 'none';
        const emptyMsg = axis === 'cavalry' ? '本文明无可用骑兵支线' : '本文明无可用本维支线';
        result[axis][c.en] = { score: 0, status: emptyStatus, lines: [], bonuses: [], gaps: [emptyMsg], unmodeled: [] };
        continue;
      }

      civBranches.sort((a, b) => b.branchScore - a.branchScore || a.branchId.localeCompare(b.branchId));
      const peak1 = civBranches[0]!.branchScore;
      const peak2 = civBranches[1]?.branchScore ?? 0;
      let coreQuality = 0;
      for (const cb of coreBranches) {
        const found = civBranches.find((x) => x.branchId === cb.id);
        if (!found) continue;
        const tierF =
          axis === 'siege'
            ? SIEGE_TOP_TIER_IDS.has(found.bestUnit.unit.id)
              ? 1.0
              : SIEGE_MID_TIER_IDS.has(found.bestUnit.unit.id)
                ? 0.5
                : 0.2
            : found.bestUnit.unit.age >= age
              ? 1.0
              : found.bestUnit.unit.age === age - 1
                ? 0.55
                : 0.25;
        coreQuality += tierF * found.upgradeCompleteness;
      }
      const coreRatio = coreBranches.length > 0 ? coreQuality / coreBranches.length : 0;
      const seTerm = axis === 'siege' ? (hasSE ? 1.5 : 0) : 0;
      const cov = evalClamp(coreRatio * 4.5 + (peak2 / 10) * 3.5 + civBranches[0]!.upgradeCompleteness * 2.0 + seTerm, 0, 10);
      rawByCiv.set(c.en, { raw: 0.8 * peak1 + 0.2 * cov, branches: civBranches, st, civ: c });
    }

    const siegeVals = axis === 'siege' ? [...rawByCiv.values()].map((x) => x.raw).sort((a, b) => a - b) : [];
    const minS = siegeVals[0] ?? 0;
    const maxS = siegeVals[siegeVals.length - 1] ?? 1;

    for (const [en, entry] of rawByCiv) {
      const score =
        axis === 'siege'
          ? evalRound1(2.2 + (0.6 * evalRankPercentile(entry.raw, siegeVals) + 0.4 * ((entry.raw - minS) / Math.max(0.1, maxS - minS))) * 7.4)
          : evalRound1(entry.raw);
      const topLines = entry.branches.slice(0, 4);
      const { bonuses, unmodeled } = buildMilitaryBonusesAndUnmodeled(ctx, axis, entry.civ, entry.st, topLines);
      result[axis][en] = {
        score,
        status: 'ok',
        lines: topLines.map((b) => formatUnitLine(b.bestUnit)),
        bonuses,
        gaps: buildMilitaryGaps(axis, civUnitMap.get(en)!, entry.st, topLines),
        unmodeled,
      };
    }
  }
  return result;
}
