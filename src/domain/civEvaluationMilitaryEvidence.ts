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

interface FreeGoldTechSpec {
  techId: number;
  axis: MilAxisKey | 'monk';
  unitIds: readonly number[];
}

export const FREE_GOLD_CONVERSION_TECHS: readonly FreeGoldTechSpec[] = Object.freeze([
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
  const parts: string[] = [];
  for (const [key, zh] of RES_ORDER) {
    const v = cost[key] ?? 0;
    if (v > 0) parts.push(`${fmtStat(v)} ${zh}`);
  }
  if (includeZeroGold && (cost.Gold ?? 0) === 0) parts.push('0 黄金');
  return parts.join(' / ');
}

/** Dynamically builds one-time gold research prerequisite notices for the 4 free-gold conversion UTs. */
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

    const sampleUnit = activeUnits[activeUnits.length - 1]!;
    const converted = unitCost(sampleUnit, civEn, age, [t]).cost;
    if ((converted.Gold ?? 0) > 0) continue;

    const unitLabel = activeUnits.length >= 3 ? `${activeUnits[0]!.zh}至${activeUnits[activeUnits.length - 1]!.zh}` : activeUnits.map((u) => u.zh).join(' / ');
    const item: FreeGoldTechPrereq = {
      techId: t.id,
      techZh: t.zh,
      unlockAge,
      researchCost: formatCostZh(t.cost),
      effectSummary: `生效后${unitLabel}训练费用转为 ${formatCostZh(converted, true)}`,
      disclaimer: '按科技已成形后持续训练口径计算，不免除一次性研发黄金。',
    };
    const orderMod = SIM_RESEARCH_PRICES.orderModifiers[String(t.id)];
    if (orderMod && orderMod.civ === civEn && orderMod.targets.length > 0) {
      item.orderNote = `另注：修道院 ${orderMod.targets.length} 项科技（含虔诚）改耗食物的效果受研究先后顺序影响，不作静态扣金。`;
    }
    out.push(item);
  }
  return out;
}

export function formatUnitLine(ev: EvalUnitRow): EvalEvidenceLine {
  const { unit, row, rankResult } = ev;
  const parts: string[] = [];
  const total = rankResult.rows.length;
  const rng = row.rng ?? 0;
  const hpRank = total >= 2 ? rankResult.rows.filter((x) => x.hp > row.hp + 1e-6).length + 1 : 0;
  const rngRank = total >= 2 && rng > 1 ? rankResult.rows.filter((x) => (x.rng ?? 0) > rng + 1e-6).length + 1 : 0;
  parts.push(hpRank > 0 ? `${Math.round(row.hp)} HP 全站 #${hpRank}/${total}` : `${Math.round(row.hp)} HP`);
  if (row.atk !== null) parts.push(`${fmtStat(row.atk)} 攻`);
  if (rng > 1) parts.push(rngRank === 1 && hpRank > 1 ? `${fmtStat(rng)} 射程 全站 #1/${total}` : `${fmtStat(rng)} 射程`);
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
  const techZh = (id: number): string => catalog.techById[id]?.zh ?? String(id);
  const addTechGap = (id: number) => {
    const zh = catalog.techById[id]?.zh;
    if (zh) add(`缺${zh}`);
  };
  const unitZh = (id: number): string => catalog.unitById[id]?.zh ?? String(id);
  const anyBloodlinesComp = topBranches.some((b) => b.bestUnit.bloodlinesCompensated);

  if (goldState === 'none') {
    // Gold=none: strictly zero-gold unit lines & their relevant blacksmith/unit techs only (never flag gold units).
    if (axis === 'cavalry') {
      if (age === 4) {
        if (!umap.has(441) && !umap.has(1707)) add(umap.has(546) ? `缺${unitZh(441)}` : `缺${unitZh(546)}/${unitZh(441)}`);
        if (st['t435'] !== 1 && !anyBloodlinesComp) addTechGap(435);
        if (st['t80'] !== 1) addTechGap(80);
        if (st['t75'] !== 1) addTechGap(75);
      } else if (age === 3) {
        if (!umap.has(546)) add(`缺${unitZh(546)}`);
        if (st['t435'] !== 1 && !anyBloodlinesComp) addTechGap(435);
        if (st['t82'] !== 1) addTechGap(82);
      } else {
        if (st['t81'] !== 1) addTechGap(81);
        if (st['t67'] !== 1) addTechGap(67);
      }
    } else if (axis === 'ranged') {
      if (age === 4) {
        if (!umap.has(6) && !umap.has(1155)) add(`缺${unitZh(6)}`);
        if (st['t201'] !== 1) addTechGap(201);
        if (st['t219'] !== 1) addTechGap(219);
        if (st['t47'] !== 1) addTechGap(47);
      } else if (age === 3) {
        if (!umap.has(6)) add(`缺${unitZh(6)}`);
        if (st['t200'] !== 1) addTechGap(200);
        if (st['t212'] !== 1) addTechGap(212);
      } else {
        if (st['t199'] !== 1) addTechGap(199);
        if (st['t211'] !== 1) addTechGap(211);
      }
    } else if (axis === 'infantry') {
      if (age === 4) {
        if (!umap.has(358) && !umap.has(359)) add(`缺${unitZh(358)}、${unitZh(359)}`);
        else if (!umap.has(359)) add(`缺${unitZh(359)}`);
        if (st['t77'] !== 1) addTechGap(77);
        if (st['t75'] !== 1) addTechGap(75);
      } else if (age === 3) {
        if (!umap.has(358)) add(`缺${unitZh(358)}`);
        if (st['t76'] !== 1) addTechGap(76);
        if (st['t215'] !== 1) addTechGap(215);
      } else {
        if (st['t74'] !== 1) addTechGap(74);
        if (st['t67'] !== 1) addTechGap(67);
      }
    }
  } else if (age === 4) {
    if (axis === 'cavalry') {
      if (!umap.has(441) && !umap.has(1707)) add(umap.has(546) ? `缺${unitZh(441)}` : `缺${unitZh(546)}/${unitZh(441)}`);
      if (!umap.has(569) && !umap.has(1813) && !umap.has(1946) && !umap.has(1134)) add(umap.has(283) ? `缺${unitZh(569)}` : `缺${unitZh(283)}线`);
      if (st['t435'] !== 1 && !anyBloodlinesComp) addTechGap(435);
    } else if (axis === 'ranged') {
      if (!umap.has(492)) add(`缺${unitZh(492)}`);
      if (!umap.has(6) && !umap.has(1155)) add(`缺${unitZh(6)}`);
      if (st['t437'] !== 1) addTechGap(437);
      if (st['t201'] !== 1) addTechGap(201);
    } else if (axis === 'infantry') {
      if (!umap.has(567) && !umap.has(1793)) add(`缺${unitZh(567)}`);
      if (!umap.has(358) && !umap.has(359)) add(`缺${unitZh(358)}、${unitZh(359)}`);
      else if (!umap.has(359)) add(`缺${unitZh(359)}`);
      if (st['t875'] !== 1) addTechGap(875);
    } else {
      if (!umap.has(36) && !umap.has(1709)) add(`缺${unitZh(36)}`);
      if (!umap.has(588) && !umap.has(1907)) add(`缺${unitZh(588)}`);
      if (!umap.has(548) && !umap.has(1746)) add(`缺${unitZh(548)}`);
      if (!hasSE) addTechGap(377);
    }
  } else if (age === 3) {
    if (axis === 'cavalry') {
      if (!umap.has(546)) add(`缺${unitZh(546)}`);
      if (!umap.has(38) && !umap.has(283) && !umap.has(1944) && !umap.has(1132)) add('缺重骑线');
      if (st['t435'] !== 1 && !anyBloodlinesComp) addTechGap(435);
      if (st['t39'] !== 1) addTechGap(39);
    } else if (axis === 'ranged') {
      if (!umap.has(24)) add(`缺${unitZh(24)}`);
      if (!umap.has(6)) add(`缺${unitZh(6)}`);
      if (st['t437'] !== 1) addTechGap(437);
      if (st['t200'] !== 1) addTechGap(200);
    } else if (axis === 'infantry') {
      if (!umap.has(77)) add(`缺${unitZh(77)}`);
      if (!umap.has(358)) add(`缺${unitZh(358)}`);
      if (st['t215'] !== 1) addTechGap(215);
      if (st['t76'] !== 1) addTechGap(76);
    } else {
      // Castle Age siege: never flag Imperial-age Siege Engineers (377).
      if (!umap.has(1258) && !umap.has(422) && !umap.has(1744)) add('缺冲车/攻城象线');
      if (!umap.has(280) && !umap.has(1904)) add('缺投石车/火箭推车线');
    }
  } else {
    // Feudal Age (age === 2)
    if (axis === 'cavalry') {
      if (!umap.has(448)) add(`缺${unitZh(448)}`);
      if (st['t81'] !== 1) addTechGap(81);
      if (st['t67'] !== 1) addTechGap(67);
    } else if (axis === 'ranged') {
      if (!umap.has(4)) add(`缺${unitZh(4)}`);
      if (!umap.has(7)) add(`缺${unitZh(7)}`);
      if (st['t199'] !== 1) addTechGap(199);
      if (st['t211'] !== 1) addTechGap(211);
    } else if (axis === 'infantry') {
      if (!umap.has(75)) add(`缺${unitZh(75)}`);
      if (!umap.has(93)) add(`缺${unitZh(93)}`);
      if (st['t74'] !== 1) addTechGap(74);
      if (st['t67'] !== 1) addTechGap(67);
    }
  }

  for (const b of topBranches.slice(0, 2)) {
    for (const mt of b.bestUnit.row.missingTechs) {
      if (isNonFieldCombatTech(mt.id, axis, b.bestUnit.unit, catalog.techById)) continue;
      if (mt.id === 435 && b.bestUnit.bloodlinesCompensated) continue;
      if (gaps.length < 5) {
        if (mt.id === 435 && anyBloodlinesComp) {
          add(`${b.bestUnit.unit.zh}缺${techZh(435)}（未达常规满科技血统线）`);
        } else {
          add(`缺${catalog.techById[mt.id]?.zh ?? mt.zh}`);
        }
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

/** Tech IDs registered in EARLY_MILITARY_TECH_AGES mapped to their military axis. */
const AXIS_EARLY_TECH_IDS: Readonly<Record<MilAxisKey, ReadonlySet<number>>> = {
  cavalry: new Set(),
  ranged: new Set([47, 436]),
  infantry: new Set(),
  siege: new Set([377]),
};

/**
 * Issue 1804: Filters early-unlock / early-upgrade military civ bonus lines against
 * availabilityAge.ts (EARLY_UNIT_AGES / EARLY_MILITARY_TECH_AGES).
 * An early-unlock advantage for entity E is active at slice `age` iff `earlyAge <= age && age < stdAge`.
 * Permanent bonuses ("从封建/城堡时代开始...") never match EARLY_UNLOCK_BONUS_RE and are always kept.
 */
export function isEarlyMilitaryBonusActiveAtAge(
  civEn: string,
  axis: MilAxisKey,
  line: string,
  age: EvalAge,
  catalog: Pick<CivEvalContext['core'], 'unitById' | 'techById'>,
): boolean {
  if (!EARLY_UNLOCK_BONUS_RE.test(line)) return true;
  const earlyUnits = Object.hasOwn(EARLY_UNIT_AGES, civEn) ? EARLY_UNIT_AGES[civEn] : undefined;
  const earlyTechs = Object.hasOwn(EARLY_MILITARY_TECH_AGES, civEn) ? EARLY_MILITARY_TECH_AGES[civEn] : undefined;
  let hasRelevantEntry = false;
  if (earlyUnits) {
    for (const [idStr, earlyAge] of Object.entries(earlyUnits)) {
      const uid = Number(idStr);
      if (!AXIS_UNIT_IDS[axis].has(uid)) continue;
      hasRelevantEntry = true;
      const stdAge = catalog.unitById[uid]?.age ?? 4;
      if (earlyAge <= age && age < stdAge) return true;
    }
  }
  if (earlyTechs) {
    for (const [idStr, earlyAge] of Object.entries(earlyTechs)) {
      const tid = Number(idStr);
      if (!AXIS_EARLY_TECH_IDS[axis].has(tid)) continue;
      hasRelevantEntry = true;
      const stdAge = catalog.techById[tid]?.age ?? 4;
      if (earlyAge <= age && age < stdAge) return true;
    }
  }
  return !hasRelevantEntry;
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
  const addBonus = (s: string) => {
    if (s && !bonuses.includes(s)) bonuses.push(s);
  };
  for (const line of civ.bon) {
    if (AXIS_BONUS_RE[axis].test(line) && isEarlyMilitaryBonusActiveAtAge(civ.en, axis, line, age, ctx.core) && bonuses.length < 3) addBonus(line);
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
  if (axis === 'siege' && hasSE) addBonus('已拥有攻城技师（射程 +1 / 对建筑伤害 +20%）');
  if (topBranches.some((b) => b.bestUnit.bloodlinesCompensated)) addBonus('缺血统但文明骑兵生命加成已高于常规满科技线');

  const unmodeled: string[] = [];
  const addUnm = (s: string) => {
    if (s && !unmodeled.includes(s)) unmodeled.push(s);
  };
  for (const b of topBranches) {
    const ev = b.bestUnit;
    if (ev.unmodeledPills.length > 0) addUnm(`${ev.unit.zh}：${ev.unmodeledPills.join('、')}`);
    if (ev.row.relicBonus) addUnm(`${ev.unit.zh}：圣物加攻（每枚 +${ev.row.relicBonus.perRelicAtk}，最高 +${ev.row.relicBonus.maxAtk}）`);
    if (ev.unit.form) addUnm(`${ev.unit.zh}：具备可切换/二阶段形态「${ev.unit.form.zh}」`);
  }
  return { bonuses: bonuses.slice(0, 5), unmodeled: unmodeled.slice(0, 4) };
}

export function militaryEmptyReason(axis: MilAxisKey, age: EvalAge, status: 'locked' | 'no-free-unit' | 'none'): string {
  if (status === 'locked') {
    if (axis === 'siege' && age === 2) {
      return '封建时代未解锁攻城武器厂与攻城兵种；进入城堡时代后方可建造攻城武器厂。';
    }
    if (axis === 'cavalry' && age === 2) {
      return '本文明在封建时代尚未解锁骑兵单位；进入城堡时代后方可训练特色骑乘单位。';
    }
    return '当前时代尚未解锁本维可用支线。';
  }
  if (status === 'no-free-unit') {
    if (axis === 'siege') {
      return '当前时代所有攻城单位训练均消耗黄金，后期缺金（无贸易线）态本轴不计分。';
    }
    if (axis === 'cavalry') {
      return '本文明在当前时代无持续训练零黄金的骑兵单位，后期缺金态本轴不计分。';
    }
    return '当前时代无持续训练零黄金的本维战斗单位，后期缺金态本轴不计分。';
  }
  return axis === 'cavalry' ? '本文明无可用骑兵支线' : '本文明无可用本维支线';
}
