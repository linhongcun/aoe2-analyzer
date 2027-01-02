/** 科技详情行内近似试算引擎（仅经动态 import 按需加载，避免将模拟器静态打入详情首包）。 */
import { civByEn, type Core } from '../../../data';
import { buildingAge, militaryTechAge } from '../../../domain/availabilityAge';
import { buildingHasAttack } from '../../../domain/buildingDetailView';
import { buildingSimTechs, simulateBuilding } from '../../../domain/buildingSim';
import { formatHp } from '../../../domain/hpFormat';
import { prereqChain } from '../../../domain/prereq';
import { AGE_ZH, RES_ZH } from '../../../domain/ratings';
import { ARMY_RES } from '../../../domain/researchCostMath';
import { applicableSimCostTechs, buildSimEffectiveCost, mergeSimCostTechs } from '../../../domain/simEffectiveCost';
import { quoteSimTechPrice, summarizeSimResearch, type SimResearchSummary } from '../../../domain/simResearchCost';
import { isNumericSimTech, makeSimContext, simTechs, simulate } from '../../../domain/simulator';
import { hasInvalidUnitCombatData, minUnitSimAge, pruneTechsForTarget } from '../../../domain/simWorkbench';
import type { TechEffectEntry } from '../../../domain/techDetailView';
import type { Building, Effect, StatSet, Tech, Trees, Unit } from '../../../domain/types';
import { HAND_CART_TECH_ID, WHEELBARROW_TECH_ID } from './techDetailSummary';

export interface SimStatDiffRow {
  readonly key: string;
  readonly label: string;
  readonly beforeText: string;
  readonly afterText: string;
  readonly deltaText: string;
  readonly pctText: string | null;
  readonly changed: boolean;
}

export type TechInlineSimResult =
  | { readonly kind: 'needs-civ'; readonly targetName: string }
  | { readonly kind: 'combo-only'; readonly targetName: string; readonly message: string; readonly detailHref: string }
  | { readonly kind: 'age-too-early'; readonly targetName: string; readonly earliestAge: number; readonly detailHref: string }
  | { readonly kind: 'unsimulatable'; readonly targetName: string; readonly badge: string; readonly reason: string; readonly detailHref: string }
  | {
      readonly kind: 'ready';
      readonly targetName: string;
      readonly targetKind: 'u' | 'b';
      readonly targetId: number;
      readonly civEn: string;
      readonly civZh: string;
      readonly simAge: number;
      readonly autoAge: boolean;
      readonly prereqNames: readonly string[];
      readonly rows: readonly SimStatDiffRow[];
      readonly noChange: boolean;
      readonly researchCount: number;
      readonly researchSummary: SimResearchSummary;
      readonly totalTime: number;
      readonly toolKind: 'unit' | 'building';
      readonly toolHref: string;
      readonly detailHref: string;
      readonly notes: readonly string[];
      readonly isFreeToggleable: boolean;
    };

const STAT_META: Readonly<Record<string, { label: string; unit: string; digits: number }>> = {
  hp: { label: '生命值', unit: '', digits: 2 },
  atk: { label: '攻击力', unit: '', digits: 2 },
  ma: { label: '近战护甲', unit: '', digits: 2 },
  pa: { label: '穿刺护甲', unit: '', digits: 2 },
  barm: { label: '建筑护甲', unit: '', digits: 2 },
  rng: { label: '射程', unit: ' 格', digits: 2 },
  minr: { label: '最小射程', unit: ' 格', digits: 2 },
  spd: { label: '移动速度', unit: ' 格/秒', digits: 2 },
  los: { label: '视野', unit: ' 格', digits: 2 },
  rof: { label: '攻击间隔', unit: ' 秒', digits: 2 },
  acc: { label: '准确度', unit: '%', digits: 1 },
  gar: { label: '驻扎容量', unit: '', digits: 0 },
  bt: { label: '时间', unit: ' 秒', digits: 1 },
  bdr: { label: '额外伤害减免', unit: '%', digits: 1 },
  regenPerMin: { label: '生命回复', unit: ' HP/分钟', digits: 2 },
};

const DISPLAYED_UNIT_STATS = new Set(['hp', 'atk', 'ma', 'pa', 'rng', 'minr', 'spd', 'los', 'rof', 'acc', 'gar', 'bt', 'bonus', 'armc', 'bdr', 'regenPerMin']);

function fmtNum(val: number, statKey: string): string {
  if (statKey === 'hp') return formatHp(val);
  if (statKey === 'spd' || statKey === 'rof') return val.toFixed(2);
  if (statKey === 'bdr') return String(Number((val * 100).toFixed(1)));
  const digits = STAT_META[statKey]?.digits ?? 2;
  const rounded = Math.round(val * 10 ** digits) / 10 ** digits;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function fmtSigned(diff: number, statKey: string, unit: string): string {
  if (Math.abs(diff) < 1e-9) return `0${unit}`;
  const abs = Math.abs(diff);
  const formatted = statKey === 'hp' ? formatHp(abs) : statKey === 'spd' || statKey === 'rof' ? abs.toFixed(2) : fmtNum(abs, statKey);
  return `${diff > 0 ? '+' : '-'}${formatted}${unit}`;
}

function fmtPct(before: number, diff: number): string | null {
  if (before <= 0 || Math.abs(diff) < 1e-9) return null;
  const rounded = Math.round(((diff / before) * 100) * 10) / 10;
  if (Math.abs(rounded) < 1e-9) return null;
  const abs = Math.abs(rounded);
  return `${rounded > 0 ? '+' : '-'}${Number.isInteger(abs) ? String(abs) : abs.toFixed(1)}%`;
}

function buildScalarDiffRow(statKey: string, before: number, after: number, labelOverride?: string, keyOverride?: string): SimStatDiffRow {
  const meta = STAT_META[statKey] ?? { label: statKey, unit: '', digits: 2 };
  const diff = after - before;
  const scaledBefore = statKey === 'bdr' ? before * 100 : before;
  return {
    key: keyOverride ?? statKey,
    label: labelOverride ?? meta.label,
    beforeText: `${fmtNum(before, statKey)}${meta.unit}`,
    afterText: `${fmtNum(after, statKey)}${meta.unit}`,
    deltaText: fmtSigned(statKey === 'bdr' ? diff * 100 : diff, statKey === 'bdr' ? 'acc' : statKey, meta.unit),
    pctText: statKey === 'bdr' ? null : fmtPct(scaledBefore, diff),
    changed: Math.abs(diff) > 1e-9,
  };
}

function collectStatRows(
  effects: readonly Effect[],
  before: StatSet,
  after: StatSet,
  allowedStats: ReadonlySet<string>,
  btLabel: string,
): { rows: SimStatDiffRow[]; hiddenStats: string[] } {
  const seen = new Set<string>();
  const rows: SimStatDiffRow[] = [];
  const hiddenStats: string[] = [];

  for (const fx of effects) {
    if (fx.s === 'bonus' || fx.s === 'armc') {
      const k = `${fx.s}:${fx.vs}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (!allowedStats.has(fx.s)) { hiddenStats.push(fx.s === 'bonus' ? `对${fx.vs}加成` : `护甲类别「${fx.vs}」`); continue; }
      const bVal = (fx.s === 'bonus' ? before.bonus[fx.vs] : before.armc[fx.vs]) ?? 0;
      const aVal = (fx.s === 'bonus' ? after.bonus[fx.vs] : after.armc[fx.vs]) ?? 0;
      rows.push(buildScalarDiffRow(fx.s === 'bonus' ? 'atk' : 'ma', bVal, aVal, fx.s === 'bonus' ? `对${fx.vs}加成` : `护甲「${fx.vs}」`, k));
      continue;
    }
    if (fx.s === 'ca') {
      if (!seen.has('ca')) { seen.add('ca'); hiddenStats.push('特殊攻击机制'); }
      continue;
    }
    if (seen.has(fx.s)) continue;
    seen.add(fx.s);
    if (!allowedStats.has(fx.s)) { hiddenStats.push(STAT_META[fx.s]?.label ?? fx.s); continue; }
    rows.push(buildScalarDiffRow(fx.s, before[fx.s], after[fx.s], fx.s === 'bt' ? btLabel : undefined));
  }
  return { rows, hiddenStats };
}

function displayedBuildingStats(building: Building): Set<string> {
  const stats = new Set(['hp', 'ma', 'pa', 'barm', 'los', 'bt']);
  if (buildingHasAttack(building)) for (const s of ['atk', 'rng', 'minr', 'rof', 'bonus']) stats.add(s);
  if (building.gar > 0) stats.add('gar');
  return stats;
}

export function evaluateTechInlineSim(input: {
  readonly tech: Tech;
  readonly entry: TechEffectEntry;
  readonly targetKind: 'u' | 'b';
  readonly targetId: number;
  readonly civEn: string;
  readonly selectedAge: number | null;
  readonly techEarliestAge: number;
  readonly core: Core;
  readonly trees: Trees;
}): TechInlineSimResult {
  const { tech, entry, targetKind, targetId, civEn, selectedAge, techEarliestAge, core, trees } = input;
  const isUnit = targetKind === 'u';
  const targetObj = isUnit ? core.unitById[targetId] : core.buildingById[targetId];
  const targetName = targetObj?.zh ?? `${targetKind}${targetId}`;
  if (!civEn) return { kind: 'needs-civ', targetName };

  const civZh = civByEn(civEn)?.zh ?? civEn;
  const basePath = `/${isUnit ? 'unit' : 'building'}/${targetId}`;
  const detailHref = targetObj?.civs.includes(civEn) ? `${basePath}?civ=${encodeURIComponent(civEn)}` : basePath;
  const fail = (badge: string, reason: string): TechInlineSimResult => ({ kind: 'unsimulatable', targetName, badge, reason, detailHref });

  if (entry.kind === 'combo' && entry.req.some((en) => en !== tech.en)) {
    const reqNames = entry.req.map((en) => core.techs.find((t) => t.en === en)?.zh ?? en).join(' + ');
    return { kind: 'combo-only', targetName, message: `${targetName} · ${civZh} · 需${reqNames} · ${AGE_ZH[techEarliestAge] ?? ''}起。本项不单独计入。`, detailHref };
  }
  if (!targetObj) return fail('暂不能试算', '未找到该对象资料。');
  if (!targetObj.civs.includes(civEn) || (isUnit && hasInvalidUnitCombatData(targetObj as Unit))) {
    return fail('仅查资料', '模拟器无法保留本项或前置，仍可查看资料。');
  }
  if (!isUnit && (tech.id === WHEELBARROW_TECH_ID || tech.id === HAND_CART_TECH_ID) && targetObj.id === 1808) {
    return fail('仅倍率', '建筑模拟器不显示骡车移速，暂不能比较前后值。');
  }

  const simCtx = makeSimContext(core.techs, trees);
  const unit = isUnit ? (targetObj as Unit) : null;
  const building = isUnit ? null : (targetObj as Building);
  const costTechs = unit
    ? (unit.formOrigin ? [] : applicableSimCostTechs(simCtx, unit, civEn))
    : applicableSimCostTechs(simCtx, building!, civEn);
  const costTechIds = new Set(costTechs.map((item) => item.tech.id));
  const avail = mergeSimCostTechs(unit ? simTechs(simCtx, unit, civEn) : buildingSimTechs(simCtx, building!, civEn), costTechs);
  const selectableAll = new Set(avail.filter((x) => isNumericSimTech(x) || costTechIds.has(x.t.id)).map((x) => x.t.id));

  if (!selectableAll.has(tech.id)) {
    return isUnit
      ? fail('仅说明', '模拟器未收录本项对该单位的可计算数值，仍可查看资料。')
      : fail('暂不能比较', '建筑模拟器不显示该属性，暂不能比较前后值。');
  }

  const activePrereqs = prereqChain(tech, core.techById).reverse().filter((p) => selectableAll.has(p.id));
  const prereqMaxAge = activePrereqs.reduce((acc, p) => Math.max(acc, militaryTechAge(civEn, p.id, p.age)), 1);
  const targetMinAge = unit ? minUnitSimAge(unit, civEn) : buildingAge(building!, civEn, trees);
  const earliestSimAge = Math.max(techEarliestAge, targetMinAge, prereqMaxAge);
  if (selectedAge !== null && selectedAge < earliestSimAge) {
    return { kind: 'age-too-early', targetName, earliestAge: earliestSimAge, detailHref };
  }

  const simAge = selectedAge ?? earliestSimAge;
  const prereqIds = activePrereqs.map((p) => p.id);
  let beforeSet: Set<number>;
  let afterSet: Set<number>;
  let summaryAvail = avail;
  if (unit) {
    const beforePruned = pruneTechsForTarget(simCtx, unit, civEn, simAge, prereqIds, core.techById);
    const afterPruned = pruneTechsForTarget(simCtx, unit, civEn, simAge, [...prereqIds, tech.id], core.techById);
    if (!afterPruned.kept.has(tech.id) || prereqIds.some((pid) => !beforePruned.kept.has(pid))) {
      return fail('暂不能试算', '模拟器无法保留本项或前置，仍可查看资料。');
    }
    beforeSet = beforePruned.kept;
    afterSet = afterPruned.kept;
    summaryAvail = afterPruned.avail;
  } else {
    beforeSet = new Set(prereqIds);
    afterSet = new Set([...prereqIds, tech.id]);
  }

  const beforeStats = unit ? simulate(simCtx, unit, civEn, simAge, beforeSet, new Set()) : simulateBuilding(simCtx, building!, civEn, simAge, beforeSet, new Set());
  const afterStats = unit ? simulate(simCtx, unit, civEn, simAge, afterSet, new Set()) : simulateBuilding(simCtx, building!, civEn, simAge, afterSet, new Set());
  const { rows, hiddenStats } = collectStatRows(
    avail.find((x) => x.t.id === tech.id)?.ef ?? [],
    beforeStats,
    afterStats,
    unit ? DISPLAYED_UNIT_STATS : displayedBuildingStats(building!),
    unit ? '训练时间' : '建造时间',
  );

  if (costTechIds.has(tech.id)) {
    const entityKind = unit ? 'unit' : 'building';
    const bCost = buildSimEffectiveCost(targetObj, entityKind, civEn, simAge, beforeSet, costTechs);
    const aCost = buildSimEffectiveCost(targetObj, entityKind, civEn, simAge, afterSet, costTechs);
    for (const r of ARMY_RES) {
      const bv = bCost.cost[r] ?? 0, av = aCost.cost[r] ?? 0;
      if (bv !== av) rows.push(buildScalarDiffRow('hp', bv, av, `${RES_ZH[r]}${unit ? '费用' : '造价'}`, `cost:${r}`));
    }
  }

  if (rows.length === 0) {
    const missingLabel = hiddenStats[0] ?? '该属性';
    return unit
      ? fail('暂不能比较', `模拟器不显示${missingLabel}，暂不能比较前后值。`)
      : fail('仅倍率', `建筑模拟器不显示${targetName}${missingLabel}，暂不能比较前后值。`);
  }

  const researchSummary = summarizeSimResearch(summaryAvail, afterSet, civEn, simAge);
  const selfQuote = quoteSimTechPrice(tech, civEn, simAge);
  const sortedAfter = [...afterSet].sort((a, b) => a - b);
  const toolHref = unit
    ? `/simulator?u=${unit.id}&civ=${encodeURIComponent(civEn)}&age=${simAge}&techs=${sortedAfter.join(',')}`
    : `/building/${building!.id}?tab=sim&civ=${encodeURIComponent(civEn)}&age=${simAge}&techs=${sortedAfter.join(',')}`;
  const notes: string[] = [];
  if (hiddenStats.length > 0) notes.push(`${hiddenStats.join('、')}变化见效果规则，${unit ? '模拟器' : '建筑模拟器'}只对照可读属性。`);
  if (selfQuote.free) notes.push('免费科技可在模拟器中开关。');

  return {
    kind: 'ready',
    targetName, targetKind, targetId: targetObj.id, civEn, civZh, simAge,
    autoAge: selectedAge === null,
    prereqNames: activePrereqs.map((p) => p.zh),
    rows,
    noChange: rows.every((r) => !r.changed),
    researchCount: afterSet.size,
    researchSummary,
    totalTime: researchSummary.time,
    toolKind: unit ? 'unit' : 'building',
    toolHref,
    detailHref,
    notes,
    isFreeToggleable: selfQuote.free,
  };
}
