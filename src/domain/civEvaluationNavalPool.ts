/**
 * Issue 1565: Complete 28-unit Dock (b === 45) pool registry & strict Unit ID isolation
 * for deterministic 6-axis naval capability evaluation (DE 188329).
 * Enforces strict Unit ID separation for homonymous Lou Chuan (1948) vs Thirisadai (1750)
 * and unique assignment of all 8 unique/regional warships with 0 cross-axis double counting.
 */
import type { Core } from '../data/core';
import type { NavalCombatAxisKey } from './civEvaluationTypes';
import type { Unit } from './types';

export interface NavalBranchDef {
  id: string;
  zh: string;
  core: boolean;
  unitIds: readonly number[];
}

/** 3 non-combat dock vessels accounted in water_eco instead of combat axes: Fishing Ship (13), Transport (545), Trade Cog (17). */
export const NAVAL_ECO_SHIP_IDS: ReadonlySet<number> = new Set([13, 545, 17]);

/** 6 single-civ unique warships (strictly assigned to their single combat axis by Unit ID). */
export const NAVAL_UNIQUE_UNIT_IDS: ReadonlySet<number> = new Set([831, 832, 1004, 1006, 1302, 1750]);

/** 5 regional warships (strictly assigned to their single combat axis by Unit ID). */
export const NAVAL_REGIONAL_UNIT_IDS: ReadonlySet<number> = new Set([250, 533, 1795, 1948, 2633]);

/** Strict Unit ID mapping for all 25 dock combat warships across the 5 naval combat axes. */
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

export const NAVAL_AXIS_BONUS_RE: Readonly<Record<NavalCombatAxisKey, RegExp>> = Object.freeze({
  galley: /箭船|战舰|维京长船|卡拉维尔|战船|船只/,
  fire: /喷火船|龙舟|战船|船只/,
  hulk: /趸船|大帆船|龟甲船|楼船|战船|船只/,
  demo: /爆破|战船|船只/,
  siege_ship: /炮舰|投石战舰|德罗蒙|楼船|火药|战船|船只/,
});

/** Disambiguates Chinese homonyms Lou Chuan (1948) and Thirisadai (1750) strictly by Unit ID. */
export function navalUnitDisplayName(u: Pick<Unit, 'id' | 'zh'>): string {
  if (u.id === 1948) return '楼船（东亚攻城舰）';
  if (u.id === 1750) return '楼船（达罗毗荼重型独特战船）';
  return u.zh;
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

/** Verifies 100% coverage of all 28 dock units (25 combat + 3 eco/transport) with 0 duplicates and 0 cross-axis overlap. */
export function auditNavalUnitPool(core: Pick<Core, 'units' | 'unitById'>): NavalPoolAuditResult {
  const assignedList: number[] = [];
  for (const branches of Object.values(NAVAL_COMBAT_BRANCHES)) {
    for (const b of branches) assignedList.push(...b.unitIds);
  }
  const seen = new Set<number>();
  const duplicates: number[] = [];
  const missingInCore: number[] = [];
  const nonDockInPool: number[] = [];

  for (const id of assignedList) {
    if (seen.has(id) || NAVAL_ECO_SHIP_IDS.has(id)) duplicates.push(id);
    seen.add(id);
    const u = core.unitById[id];
    if (!u) missingInCore.push(id);
    else if (u.b !== 45) nonDockInPool.push(id);
  }
  for (const id of NAVAL_ECO_SHIP_IDS) {
    const u = core.unitById[id];
    if (!u) missingInCore.push(id);
    else if (u.b !== 45) nonDockInPool.push(id);
  }

  let dockTotal = 0;
  let ecoShipCount = 0;
  const unassigned: number[] = [];
  for (const u of core.units) {
    if (u.b !== 45) continue;
    dockTotal++;
    if (NAVAL_ECO_SHIP_IDS.has(u.id)) {
      ecoShipCount++;
      continue;
    }
    if (!seen.has(u.id)) unassigned.push(u.id);
  }

  return {
    dockTotal,
    combatAssignedCount: seen.size,
    ecoShipCount,
    duplicates,
    unassigned,
    missingInCore,
    nonDockInPool,
  };
}
