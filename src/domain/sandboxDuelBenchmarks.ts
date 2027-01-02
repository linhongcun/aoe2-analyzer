/** 沙盘导出至单位 PK 的同龄标杆对手、对手可战单位目录、Generic 文明兼容校验与混编默认行序（零 React / CORE / ECO）。 */
import { civByEn, type Core } from '../data';
import { militaryTechAge } from './availabilityAge';
import { contactFighterError } from './contactValidate';
import { isDuelExcludedUnit } from './duelBudget';
import { fighterFrom } from './duelFighter';
import { applicableTrainingTechs } from './duelTrainingCost';
import { keepsScopedUnmodeledTech } from './duelUnmodeledEco';
import { prereqChain } from './prereq';
import type { BenchmarkOpponentPreset, CivSnapshotSupportResult, FrontlineRowSortable, SandboxDuelAge } from './sandboxDuelTypes';
import { NON_COMBAT_ECO_UNIT_IDS, VILLAGER_FORM_UNIT_IDS } from './sandboxSnapshot';
import { baseStats, civStatus, isNumericSimTech, makeSimContext, simTechs, type SimContext } from './simulator';
import type { Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';

interface RawBenchmarkSpec { readonly id: string; readonly age: SandboxDuelAge; readonly civ: string; readonly unitId: number; readonly qty: number; }

const BENCHMARK_SPECS: Readonly<Record<SandboxDuelAge, readonly RawBenchmarkSpec[]>> = {
  1: [{ id: 'dark-militia-3', age: 1, civ: 'Franks', unitId: 74, qty: 3 }, { id: 'dark-militia-5', age: 1, civ: 'Aztecs', unitId: 74, qty: 5 }, { id: 'dark-militia-4', age: 1, civ: 'Japanese', unitId: 74, qty: 4 }],
  2: [{ id: 'feudal-scouts-4', age: 2, civ: 'Magyars', unitId: 448, qty: 4 }, { id: 'feudal-archers-6', age: 2, civ: 'Britons', unitId: 4, qty: 6 }, { id: 'feudal-spears-4', age: 2, civ: 'Japanese', unitId: 93, qty: 4 }],
  3: [{ id: 'castle-knights-6', age: 3, civ: 'Franks', unitId: 38, qty: 6 }, { id: 'castle-xbows-10', age: 3, civ: 'Britons', unitId: 24, qty: 10 }, { id: 'castle-pikes-8', age: 3, civ: 'Japanese', unitId: 358, qty: 8 }],
  4: [{ id: 'imp-paladins-15', age: 4, civ: 'Franks', unitId: 569, qty: 15 }, { id: 'imp-arbs-25', age: 4, civ: 'Britons', unitId: 492, qty: 25 }, { id: 'imp-halbs-20', age: 4, civ: 'Japanese', unitId: 359, qty: 20 }],
};

export function computeStandardOpponentTechIds(
  simCtx: SimContext, core: Pick<Core, 'unitById' | 'techById'>, trees: Trees, civ: string, age: SandboxDuelAge, unitId: number,
): number[] {
  const unit = core.unitById[unitId];
  if (!unit || !civByEn(civ) || !trees.t[civ] || !unitAvailable({ core, trees }, civ, unit.id, age)) return [];
  const status = civStatus(trees, civ), allCandidateIds = new Set<number>(), kept = new Set<number>();
  for (const item of simTechs(simCtx, unit, civ)) {
    if (status['t' + item.t.id] !== 1) continue;
    if (!isNumericSimTech(item) && !keepsScopedUnmodeledTech(item.t, civ, unit.id, unit.chargeType ?? 0, unit.cls)) continue;
    allCandidateIds.add(item.t.id);
    if (isNumericSimTech(item) && item.t.type !== 'UniqueTech' && militaryTechAge(civ, item.t.id, item.t.age) <= age) kept.add(item.t.id);
  }
  for (const item of applicableTrainingTechs(simCtx, unit, civ, age)) if (status['t' + item.tech.id] === 1) allCandidateIds.add(item.tech.id);
  for (let changed = true; changed; ) {
    changed = false;
    for (const id of [...kept]) {
      const tech = core.techById[id];
      if (!tech || prereqChain(tech, core.techById).some((pre) => allCandidateIds.has(pre.id) && !kept.has(pre.id))) { kept.delete(id); changed = true; }
    }
  }
  return [...kept].sort((a, b) => a - b);
}

export function getBenchmarkOpponentsForAge(
  age: SandboxDuelAge, ctx: { readonly core: Pick<Core, 'units' | 'unitById' | 'techs' | 'techById'>; readonly trees: Trees; readonly simCtx?: SimContext },
): readonly BenchmarkOpponentPreset[] {
  const simCtx = ctx.simCtx ?? makeSimContext(ctx.core.techs, ctx.trees);
  return BENCHMARK_SPECS[age].map((s) => ({
    ...s, labelZh: `${s.qty} ${ctx.core.unitById[s.unitId]?.zh ?? `单位 ${s.unitId}`}`,
    standardTechIds: computeStandardOpponentTechIds(simCtx, ctx.core, ctx.trees, s.civ, s.age, s.unitId),
  }));
}

export function defaultOpponentForAge(
  age: SandboxDuelAge, ctx: { readonly core: Pick<Core, 'units' | 'unitById' | 'techs' | 'techById'>; readonly trees: Trees; readonly simCtx?: SimContext },
): { readonly presetId: string; readonly civ: string; readonly age: SandboxDuelAge; readonly unitId: number; readonly qty: number; readonly withStandardTechs: boolean } {
  const first = getBenchmarkOpponentsForAge(age, ctx)[0]!;
  return { presetId: first.id, civ: first.civ, age: first.age, unitId: first.unitId, qty: first.qty, withStandardTechs: true };
}

export function listOpponentCombatUnits(core: Pick<Core, 'units' | 'unitById'>, trees: Trees, civ: string, age: SandboxDuelAge): Unit[] {
  if (!civByEn(civ) || !trees.t[civ]) return [];
  return core.units.filter((u) =>
    !VILLAGER_FORM_UNIT_IDS.has(u.id) && !NON_COMBAT_ECO_UNIT_IDS.has(u.id) && !isDuelExcludedUnit(u.id) &&
    unitAvailable({ core, trees }, civ, u.id, age) && contactFighterError(fighterFrom(u, baseStats(u))) === null,
  );
}

export function civSupportsSnapshotUnits(core: Pick<Core, 'unitById'>, trees: Trees, civ: string, unitIds: readonly number[], age: SandboxDuelAge): CivSnapshotSupportResult {
  if (!civByEn(civ) || !trees.t[civ]) return { supported: false, missingUnitIds: [...unitIds], missingUnitNames: [], reasonZh: '文明无效' };
  const missingUnitIds: number[] = [], missingUnitNames: string[] = [];
  for (const uid of new Set(unitIds)) {
    if (!unitAvailable({ core, trees }, civ, uid, age)) { missingUnitIds.push(uid); missingUnitNames.push(core.unitById[uid]?.zh ?? `单位 ${uid}`); }
  }
  return missingUnitIds.length ? { supported: false, missingUnitIds, missingUnitNames, reasonZh: `缺少：${missingUnitNames.join('、')}` } : { supported: true, missingUnitIds: [], missingUnitNames: [] };
}

export const defaultFrontlineRowOrder = <T extends FrontlineRowSortable>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) =>
    (a.unit.rng > 1 ? 1 : 0) - (b.unit.rng > 1 ? 1 : 0) || a.unit.rng - b.unit.rng ||
    b.unit.hp - a.unit.hp || b.totalEffectiveCost - a.totalEffectiveCost || a.unit.id - b.unit.id,
  );
