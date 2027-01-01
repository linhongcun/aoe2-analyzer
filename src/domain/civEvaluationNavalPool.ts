/**
 * Complete 28-unit Dock (b === 45) pool registry & strict Unit ID isolation
 * for deterministic 6-axis naval capability evaluation.
 */
import type { Core } from '../data/core';
import type { EvalAge, NavalCombatAxisKey } from './civEvaluationTypes';
import type { Unit } from './types';

export interface NavalBranchDef {
  id: string;
  zh: string;
  core: boolean;
  unitIds: readonly number[];
}
export interface NavalPoolAuditResult {
  dockTotal: number;
  combatAssignedCount: number;
  ecoShipCount: number;
  duplicates: number[];
  unassigned: number[];
  missingInCore: number[];
  nonDockInPool: number[];
}

export const NAVAL_ECO_SHIP_IDS: ReadonlySet<number> = new Set([13, 545, 17]);
export const NAVAL_UNIQUE_UNIT_IDS: ReadonlySet<number> = new Set([831, 832, 1004, 1006, 1302, 1750]);
export const NAVAL_REGIONAL_UNIT_IDS: ReadonlySet<number> = new Set([250, 533, 1795, 1948, 2633]);

export const NAVAL_COMBAT_BRANCHES: Readonly<Record<NavalCombatAxisKey, readonly NavalBranchDef[]>> = Object.freeze({
  galley: [
    { id: 'nv_galley', zh: '箭船/战舰', core: true, unitIds: [539, 21, 442] },
    { id: 'nv_longboat', zh: '维京长船', core: false, unitIds: [250, 533] },
    { id: 'nv_caravel', zh: '卡拉维尔战舰', core: false, unitIds: [1004, 1006] },
  ],
  fire: [{ id: 'nv_fire', zh: '喷火船', core: true, unitIds: [1103, 529, 532, 1302] }],
  hulk: [
    { id: 'nv_hulk', zh: '趸船/大帆船', core: true, unitIds: [2626, 2627, 2628] },
    { id: 'nv_turtle', zh: '龟甲船', core: false, unitIds: [831, 832] },
    { id: 'nv_thirisadai', zh: '楼船（达罗毗荼）', core: false, unitIds: [1750] },
  ],
  demo: [{ id: 'nv_demo', zh: '爆破船', core: true, unitIds: [1104, 527, 528] }],
  siege_ship: [{ id: 'nv_siege', zh: '攻城舰船', core: true, unitIds: [420, 691, 2633, 1795, 1948] }],
});

export interface NavalAxisBonusRule {
  readonly include: readonly string[];
  readonly exclude?: readonly string[];
  readonly minAge?: EvalAge;
  readonly maxAge?: EvalAge;
  readonly requireUnitIds?: readonly number[];
}

export interface NavalAxisBonusMatchContext {
  readonly age: EvalAge;
  readonly presentUnitIds: ReadonlySet<number>;
}

const ALL_WARSHIP_BONUS_RULES: readonly NavalAxisBonusRule[] = Object.freeze([
  { include: ['战船'], exclude: ['攻城战船'] },
  { include: ['船只', '船舰', '军事单位训练速度', '所有单位的黄金费用'] },
]);

export const NAVAL_AXIS_BONUS_RULES: Readonly<Record<NavalCombatAxisKey, readonly NavalAxisBonusRule[]>> = Object.freeze({
  galley: [
    ...ALL_WARSHIP_BONUS_RULES,
    { include: ['箭船', '大型战舰'] },
    { include: ['维京长船'], requireUnitIds: [250, 533] },
    { include: ['卡拉维尔'], requireUnitIds: [1004, 1006] },
    { include: ['城堡时代可使用化学'], minAge: 3, maxAge: 3 },
  ],
  fire: [
    ...ALL_WARSHIP_BONUS_RULES,
    { include: ['喷火船'], exclude: ['在城堡/帝王时代', '在城堡时代', '在帝王时代'] },
    { include: ['喷火船'], minAge: 3 },
    { include: ['龙舟'], requireUnitIds: [1302] },
  ],
  hulk: [
    ...ALL_WARSHIP_BONUS_RULES,
    { include: ['趸船', '大帆船', '近战攻击升级效果翻倍'], requireUnitIds: [2626, 2627, 2628] },
    { include: ['龟甲船'], requireUnitIds: [831, 832] },
    { include: ['楼船'], requireUnitIds: [1750] },
  ],
  demo: [
    ...ALL_WARSHIP_BONUS_RULES,
    { include: ['爆破'] },
    { include: ['攻城工程技师在城堡时代可用'], minAge: 3, maxAge: 3 },
  ],
  siege_ship: [
    ...ALL_WARSHIP_BONUS_RULES,
    { include: ['攻城战船'] },
    { include: ['炮舰', '火药'], requireUnitIds: [420, 691] },
    { include: ['投石战舰'], requireUnitIds: [2633] },
    { include: ['德罗蒙'], requireUnitIds: [1795] },
    { include: ['楼船'], requireUnitIds: [1948] },
  ],
});

/** Declarative rule matcher for civ bonuses on a naval combat axis at the given age and unit roster. */
export function matchesNavalAxisBonus(axis: NavalCombatAxisKey, line: string, ctx: NavalAxisBonusMatchContext): boolean {
  for (const rule of NAVAL_AXIS_BONUS_RULES[axis]) {
    if (rule.minAge !== undefined && ctx.age < rule.minAge) continue;
    if (rule.maxAge !== undefined && ctx.age > rule.maxAge) continue;
    if (rule.requireUnitIds && !rule.requireUnitIds.some((id) => ctx.presentUnitIds.has(id))) continue;
    if (!rule.include.some((kw) => line.includes(kw))) continue;
    if (rule.exclude?.some((kw) => line.includes(kw))) continue;
    return true;
  }
  return false;
}

export const navalUnitDisplayName = (u: Pick<Unit, 'id' | 'zh'>): string =>
  u.id === 1948 ? '楼船（东亚攻城舰）' : u.id === 1750 ? '楼船（达罗毗荼重型独特战船）' : u.zh;

export function auditNavalUnitPool(core: Pick<Core, 'units' | 'unitById'>): NavalPoolAuditResult {
  const seen = new Set<number>(),
    duplicates: number[] = [],
    missingInCore: number[] = [],
    nonDockInPool: number[] = [];
  const checkDock = (id: number) => {
    const u = core.unitById[id];
    if (!u) missingInCore.push(id);
    else if (u.b !== 45) nonDockInPool.push(id);
  };
  for (const id of Object.values(NAVAL_COMBAT_BRANCHES)
    .flat()
    .flatMap((b) => b.unitIds)) {
    if (seen.has(id) || NAVAL_ECO_SHIP_IDS.has(id)) duplicates.push(id);
    seen.add(id);
    checkDock(id);
  }
  for (const id of NAVAL_ECO_SHIP_IDS) checkDock(id);
  let dockTotal = 0,
    ecoShipCount = 0;
  const unassigned: number[] = [];
  for (const u of core.units) {
    if (u.b !== 45) continue;
    dockTotal++;
    if (NAVAL_ECO_SHIP_IDS.has(u.id)) ecoShipCount++;
    else if (!seen.has(u.id)) unassigned.push(u.id);
  }
  return { dockTotal, combatAssignedCount: seen.size, ecoShipCount, duplicates, unassigned, missingInCore, nonDockInPool };
}
