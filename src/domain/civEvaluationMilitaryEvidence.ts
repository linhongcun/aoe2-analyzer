/**
 * Issue 1564: Military evidence assembly, age/goldState-gated gap detection,
 * and dynamic free-gold conversion UT prerequisite builder (488 / 514 / 625 / 785).
 */
import { SIM_RESEARCH_PRICES } from '../data/simResearchPrices';
import { EARLY_MILITARY_TECH_AGES, EARLY_UNIT_AGES, militaryTechAge, trainingUnitAge } from './availabilityAge';
import { isNonFieldCombatTech } from './civEvaluationMilitaryMath';
import { ALL_MIL_BRANCHES, AXIS_BONUS_RE } from './civEvaluationPool';
import type { CivEvalContext, EvalAge, EvalEvidenceLine, FreeGoldTechPrereq, GoldState, MilAxisKey } from './civEvaluationTypes';
import type { Civ, Cost, Unit } from './types';
import type { UnitCivRankResult, UnitCivRankRow } from './unitCivRank';
import { unitCost } from './unitCost';

export interface EvalUnitRow {
  unit: Unit;
  row: UnitCivRankRow;
  rankResult: UnitCivRankResult;
  acc: number;
  effectiveMissingCount: number;
  bloodlinesCompensated: boolean;
  unmodeledPills: string[];
  bonus: Readonly<Record<string, number>>;
  power: number;
  origPower?: number;
}

export interface CivBranchEval {
  branchId: string;
  branchZh: string;
  core: boolean;
  bestUnit: EvalUnitRow;
  branchScore: number;
  upgradeCompleteness: number;
}

export const FREE_GOLD_CONVERSION_TECHS: readonly { techId: number; axis: MilAxisKey | 'monk'; unitIds: readonly number[] }[] = Object.freeze([
  { techId: 488, axis: 'ranged', unitIds: [4, 24] },
  { techId: 514, axis: 'cavalry', unitIds: [869, 871] },
  { techId: 625, axis: 'infantry', unitIds: [74, 75, 77, 473] },
  { techId: 785, axis: 'monk', unitIds: [125] },
]);

const RES_ORDER: readonly [keyof Cost, string][] = [
  ['Food', '食物'],
  ['Wood', '木材'],
  ['Gold', '黄金'],
  ['Stone', '石料'],
];
const fmtStat = (v: number): string => (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10));

function formatCostZh(cost: Cost, includeZeroGold = false): string {
  const parts = RES_ORDER.flatMap(([k, zh]) => ((cost[k] ?? 0) > 0 ? [`${fmtStat(cost[k]!)} ${zh}`] : []));
  if (includeZeroGold && (cost.Gold ?? 0) === 0) parts.push('0 黄金');
  return parts.join(' / ');
}

export function buildFreeGoldTechPrereqs(
  ctx: CivEvalContext,
  civEn: string,
  age: EvalAge,
  axis: MilAxisKey | 'monk',
  st: Readonly<Record<string, number>>,
): FreeGoldTechPrereq[] {
  const out: FreeGoldTechPrereq[] = [];
  for (const spec of FREE_GOLD_CONVERSION_TECHS) {
    if (spec.axis !== axis) continue;
    const t = ctx.core.techById[spec.techId];
    if (!t || !t.civs.includes(civEn) || st['t' + t.id] !== 1) continue;
    const unlockAge = militaryTechAge(civEn, t.id, t.age) as EvalAge;
    if (unlockAge > age) continue;
    const activeUnits = spec.unitIds
      .map((id) => ctx.core.unitById[id])
      .filter((u): u is Unit => !!u && u.civs.includes(civEn) && trainingUnitAge(civEn, u.id, u.age) <= age);
    if (!activeUnits.length) continue;
    const converted = unitCost(activeUnits[activeUnits.length - 1]!, civEn, age, [t]).cost;
    if ((converted.Gold ?? 0) > 0) continue;
    const unitLabel = activeUnits.length >= 3 ? `${activeUnits[0]!.zh}至${activeUnits[activeUnits.length - 1]!.zh}` : activeUnits.map((u) => u.zh).join(' / ');
    const orderMod = SIM_RESEARCH_PRICES.orderModifiers[String(t.id)];
    out.push({
      techId: t.id,
      techZh: t.zh,
      unlockAge,
      researchCost: formatCostZh(t.cost),
      effectSummary: `生效后${unitLabel}训练费用转为 ${formatCostZh(converted, true)}`,
      disclaimer: '按科技已成形后持续训练口径计算，不免除一次性研发黄金。',
      ...(orderMod && orderMod.civ === civEn && orderMod.targets.length > 0
        ? { orderNote: `另注：修道院 ${orderMod.targets.length} 项科技（含虔诚）改耗食物的效果受研究先后顺序影响，不作静态扣金。` }
        : {}),
    });
  }
  return out;
}

export function formatUnitLine(ev: EvalUnitRow): EvalEvidenceLine {
  const { unit, row, rankResult } = ev;
  const total = rankResult.rows.length;
  const rng = row.rng ?? 0;
  const hpRank = total >= 2 ? rankResult.rows.filter((x) => x.hp > row.hp + 1e-6).length + 1 : 0;
  const rngRank = total >= 2 && rng > 1 ? rankResult.rows.filter((x) => (x.rng ?? 0) > rng + 1e-6).length + 1 : 0;
  const parts = [hpRank > 0 ? `${Math.round(row.hp)} HP 全站 #${hpRank}/${total}` : `${Math.round(row.hp)} HP`];
  if (row.atk !== null) parts.push(`${fmtStat(row.atk)} 攻`);
  if (rng > 1) parts.push(rngRank === 1 && hpRank > 1 ? `${fmtStat(rng)} 射程 全站 #1/${total}` : `${fmtStat(rng)} 射程`);
  parts.push(`${Math.round(row.ma)}/${Math.round(row.pa)} 甲`);
  const tail = !row.missingTechs.length
    ? '满科技'
    : ev.bloodlinesCompensated && ev.effectiveMissingCount === 0
      ? `缺${row.missingTechs.map((t) => t.zh).join('、')}，文明骑兵生命加成已高于常规满科技线`
      : `缺${row.missingTechs.map((t) => t.zh).join('、')}`;
  return { id: unit.id, zh: unit.zh, summary: `${parts.join(' / ')}（${tail}）`, ...(unit.type === 'RegionalUnit' ? { regional: true } : {}) };
}

type GapSpec = { units?: readonly (readonly [readonly number[], string | ((u: (id: number) => string, m: ReadonlyMap<number, EvalUnitRow>) => string)])[]; techs?: readonly number[] };

const GAP_RULES: Record<string, GapSpec> = {
  'none:cavalry:4': { units: [[[441, 1707], (u, m) => (m.has(546) ? `缺${u(441)}` : `缺${u(546)}/${u(441)}`)]], techs: [435, 80, 75] },
  'none:cavalry:3': { units: [[[546], (u) => `缺${u(546)}`]], techs: [435, 82] },
  'none:cavalry:2': { techs: [81, 67] },
  'none:ranged:4': { units: [[[6, 1155], (u) => `缺${u(6)}`]], techs: [201, 219, 47] },
  'none:ranged:3': { units: [[[6], (u) => `缺${u(6)}`]], techs: [200, 212] },
  'none:ranged:2': { techs: [199, 211] },
  'none:infantry:4': { units: [[[359], (u, m) => (!m.has(358) ? `缺${u(358)}、${u(359)}` : `缺${u(359)}`)]], techs: [77, 75] },
  'none:infantry:3': { units: [[[358], (u) => `缺${u(358)}`]], techs: [76, 215] },
  'none:infantry:2': { techs: [74, 67] },
  'full:cavalry:4': {
    units: [
      [[441, 1707], (u, m) => (m.has(546) ? `缺${u(441)}` : `缺${u(546)}/${u(441)}`)],
      [[569, 1813, 1946, 1134], (u, m) => (m.has(283) ? `缺${u(569)}` : `缺${u(283)}线`)],
    ],
    techs: [435],
  },
  'full:ranged:4': { units: [[[492], (u) => `缺${u(492)}`], [[6, 1155], (u) => `缺${u(6)}`]], techs: [437, 201] },
  'full:infantry:4': {
    units: [
      [[567, 1793], (u) => `缺${u(567)}`],
      [[359], (u, m) => (!m.has(358) ? `缺${u(358)}、${u(359)}` : `缺${u(359)}`)],
    ],
    techs: [875],
  },
  'full:siege:4': { units: [[[36, 1709], (u) => `缺${u(36)}`], [[588, 1907], (u) => `缺${u(588)}`], [[548, 1746], (u) => `缺${u(548)}`]] },
  'full:cavalry:3': { units: [[[546], (u) => `缺${u(546)}`], [[38, 283, 1944, 1132], '缺重骑线']], techs: [435, 39] },
  'full:ranged:3': { units: [[[24], (u) => `缺${u(24)}`], [[6], (u) => `缺${u(6)}`]], techs: [437, 200] },
  'full:infantry:3': { units: [[[77], (u) => `缺${u(77)}`], [[358], (u) => `缺${u(358)}`]], techs: [215, 76] },
  'full:siege:3': { units: [[[1258, 422, 1744], '缺冲车/攻城象线'], [[280, 1904], '缺投石车/火箭推车线']] },
  'full:cavalry:2': { units: [[[448], (u) => `缺${u(448)}`]], techs: [81, 67] },
  'full:ranged:2': { units: [[[4], (u) => `缺${u(4)}`], [[7], (u) => `缺${u(7)}`]], techs: [199, 211] },
  'full:infantry:2': { units: [[[75], (u) => `缺${u(75)}`], [[93], (u) => `缺${u(93)}`]], techs: [74, 67] },
};

export function buildMilitaryGaps(
  axis: MilAxisKey,
  age: EvalAge,
  goldState: GoldState,
  umap: ReadonlyMap<number, EvalUnitRow>,
  st: Readonly<Record<string, number>>,
  topBranches: readonly CivBranchEval[],
  hasSE: boolean,
  catalog: Pick<CivEvalContext['core'], 'techById' | 'unitById'>,
): string[] {
  const gaps: string[] = [];
  const add = (text: string) => {
    if (text && !gaps.includes(text)) gaps.push(text);
  };
  const techZh = (id: number) => catalog.techById[id]?.zh ?? String(id);
  const unitZh = (id: number) => catalog.unitById[id]?.zh ?? String(id);
  const addTechGap = (id: number) => {
    const zh = catalog.techById[id]?.zh;
    if (zh) add(`缺${zh}`);
  };
  const anyBloodlinesComp = topBranches.some((b) => b.bestUnit.bloodlinesCompensated);

  const rule = GAP_RULES[`${goldState}:${axis}:${age}`];
  for (const [anyIds, label] of rule?.units ?? []) {
    if (!anyIds.some((id) => umap.has(id))) add(typeof label === 'function' ? label(unitZh, umap) : label);
  }
  for (const tid of rule?.techs ?? []) {
    if (tid === 435 && anyBloodlinesComp) continue;
    if (st['t' + tid] !== 1) addTechGap(tid);
  }
  if (goldState === 'full' && axis === 'siege' && age === 4 && !hasSE) addTechGap(377);

  for (const b of topBranches.slice(0, 2)) {
    for (const mt of b.bestUnit.row.missingTechs) {
      if (isNonFieldCombatTech(mt.id, axis, b.bestUnit.unit, catalog.techById) || (mt.id === 435 && b.bestUnit.bloodlinesCompensated)) continue;
      if (gaps.length < 5) {
        add(mt.id === 435 && anyBloodlinesComp ? `${b.bestUnit.unit.zh}缺${techZh(435)}（未达常规满科技血统线）` : `缺${catalog.techById[mt.id]?.zh ?? mt.zh}`);
      }
    }
  }
  return gaps.slice(0, 5);
}

const EARLY_UNLOCK_BONUS_RE = /提前一个时代|在(?:封建|城堡)时代(?:可用|可使用|可升级)|可在(?:封建|城堡)时代升级/;
const AXIS_UNIT_IDS: Readonly<Record<MilAxisKey, ReadonlySet<number>>> = {
  cavalry: new Set(ALL_MIL_BRANCHES.cavalry.flatMap((b) => b.unitIds)),
  ranged: new Set(ALL_MIL_BRANCHES.ranged.flatMap((b) => b.unitIds)),
  infantry: new Set(ALL_MIL_BRANCHES.infantry.flatMap((b) => b.unitIds)),
  siege: new Set(ALL_MIL_BRANCHES.siege.flatMap((b) => b.unitIds)),
};
const AXIS_EARLY_TECH_IDS: Readonly<Record<MilAxisKey, ReadonlySet<number>>> = {
  cavalry: new Set(),
  ranged: new Set([47, 436]),
  infantry: new Set(),
  siege: new Set([377]),
};

export function isEarlyMilitaryBonusActiveAtAge(
  civEn: string,
  axis: MilAxisKey,
  line: string,
  age: EvalAge,
  catalog: Pick<CivEvalContext['core'], 'unitById' | 'techById'>,
): boolean {
  if (!EARLY_UNLOCK_BONUS_RE.test(line)) return true;
  let hasRelevant = false;
  const checkMap = (rec: Record<string, number> | undefined, ids: ReadonlySet<number>, lookup: Readonly<Record<number, { age: number }>>) => {
    if (!rec) return false;
    for (const [idStr, earlyAge] of Object.entries(rec)) {
      const id = Number(idStr);
      if (!ids.has(id)) continue;
      hasRelevant = true;
      if (earlyAge <= age && age < (lookup[id]?.age ?? 4)) return true;
    }
    return false;
  };
  if (checkMap(Object.hasOwn(EARLY_UNIT_AGES, civEn) ? EARLY_UNIT_AGES[civEn] : undefined, AXIS_UNIT_IDS[axis], catalog.unitById)) return true;
  if (checkMap(Object.hasOwn(EARLY_MILITARY_TECH_AGES, civEn) ? EARLY_MILITARY_TECH_AGES[civEn] : undefined, AXIS_EARLY_TECH_IDS[axis], catalog.techById)) return true;
  return !hasRelevant;
}

export function collectBranchUniqueTechBonuses(
  ctx: CivEvalContext,
  civEn: string,
  topBranches: readonly { bestUnit: { row: Pick<UnitCivRankRow, 'selTechIds' | 'activeUnmodeledTechIds'> } }[],
  addBonus: (s: string) => void,
): void {
  const seenUt = new Set<number>();
  for (const b of topBranches) {
    for (const tid of [...b.bestUnit.row.selTechIds, ...b.bestUnit.row.activeUnmodeledTechIds]) {
      const t = ctx.core.techById[tid];
      if (t && t.type === 'UniqueTech' && t.civs.includes(civEn) && !seenUt.has(t.id)) {
        seenUt.add(t.id);
        addBonus(`独特科技「${t.zh}」`);
      }
    }
  }
}

export function buildMilitaryBonusesAndUnmodeled(
  ctx: CivEvalContext,
  axis: MilAxisKey,
  age: EvalAge,
  civ: Civ,
  hasSE: boolean,
  topBranches: readonly CivBranchEval[],
): { bonuses: string[]; unmodeled: string[] } {
  const bonuses: string[] = [];
  const unmodeled: string[] = [];
  const pushUniq = (arr: string[], s: string) => {
    if (s && !arr.includes(s)) arr.push(s);
  };
  for (const line of civ.bon) {
    if (AXIS_BONUS_RE[axis].test(line) && isEarlyMilitaryBonusActiveAtAge(civ.en, axis, line, age, ctx.core) && bonuses.length < 3) pushUniq(bonuses, line);
  }
  collectBranchUniqueTechBonuses(ctx, civ.en, topBranches, (s) => pushUniq(bonuses, s));
  if (axis === 'siege' && hasSE) pushUniq(bonuses, '已拥有攻城技师（射程 +1 / 对建筑伤害 +20%）');
  if (topBranches.some((b) => b.bestUnit.bloodlinesCompensated)) pushUniq(bonuses, '缺血统但文明骑兵生命加成已高于常规满科技线');

  for (const b of topBranches) {
    const ev = b.bestUnit;
    if (ev.unmodeledPills.length > 0) pushUniq(unmodeled, `${ev.unit.zh}：${ev.unmodeledPills.join('、')}`);
    if (ev.row.relicBonus) pushUniq(unmodeled, `${ev.unit.zh}：圣物加攻（每枚 +${ev.row.relicBonus.perRelicAtk}，最高 +${ev.row.relicBonus.maxAtk}）`);
    if (ev.unit.form) pushUniq(unmodeled, `${ev.unit.zh}：具备可切换/二阶段形态「${ev.unit.form.zh}」`);
  }
  return { bonuses: bonuses.slice(0, 5), unmodeled: unmodeled.slice(0, 4) };
}

export function militaryEmptyReason(axis: MilAxisKey, age: EvalAge, status: 'locked' | 'no-free-unit' | 'none'): string {
  if (status === 'locked') {
    if (axis === 'siege' && age === 2) return '封建时代未解锁攻城武器厂与攻城兵种；进入城堡时代后方可建造攻城武器厂。';
    if (axis === 'cavalry' && age === 2) return '本文明在封建时代尚未解锁骑兵单位；进入城堡时代后方可训练特色骑乘单位。';
    return '当前时代尚未解锁本维可用支线。';
  }
  if (status === 'no-free-unit') {
    if (axis === 'siege') return '当前时代所有攻城单位训练均消耗黄金，后期缺金（无贸易线）态本轴不计分。';
    if (axis === 'cavalry') return '本文明在当前时代无持续训练零黄金的骑兵单位，后期缺金态本轴不计分。';
    return '当前时代无持续训练零黄金的本维战斗单位，后期缺金态本轴不计分。';
  }
  return axis === 'cavalry' ? '本文明无可用骑兵支线' : '本文明无可用本维支线';
}
