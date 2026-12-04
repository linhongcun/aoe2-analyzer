import type { BuildOrder } from './buildOrder';
import { selectOpeningBuilds } from './openingBuildChoices';
import type { Civ, Unit } from './types';

export type FeasibilityUnit = Pick<Unit, 'id' | 'zh' | 'civs'>;
export type UnitByIdLookup = Readonly<Record<number, FeasibilityUnit>>;

export interface MissingCoreUnit {
  id: number;
  zh: string;
}

export type RecommendKind = 'listed' | 'generic' | 'none';

export interface CivBuildEntry {
  order: BuildOrder;
  missingUnits: readonly MissingCoreUnit[];
}

export interface CivBuildCatalog {
  recommendKind: RecommendKind;
  recommended: readonly BuildOrder[];
  otherFeasible: readonly BuildOrder[];
  feasible: readonly BuildOrder[];
  infeasible: readonly CivBuildEntry[];
}

/** 提取开局步骤中所有 train / upgrade 涉及的单位 ID（按首次出现顺序去重）。 */
export function requiredCoreUnitIds(bo: Pick<BuildOrder, 'steps'>): number[] {
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const step of bo.steps)
    for (const action of step.actions) {
      if ((action.type !== 'train' && action.type !== 'upgrade') || seen.has(action.unit)) continue;
      seen.add(action.unit);
      ids.push(action.unit);
    }
  return ids;
}

/** 返回该文明在指定开局中缺失的核心战术兵种列表；空串或 Generic 返回空数组。 */
export function missingCoreUnits(bo: Pick<BuildOrder, 'steps'>, civEn: string, unitById: UnitByIdLookup): MissingCoreUnit[] {
  if (!civEn || civEn === 'Generic') return [];
  return requiredCoreUnitIds(bo).flatMap((id) => {
    const unit = unitById[id];
    if (unit?.civs.includes(civEn)) return [];
    return [{ id, zh: unit?.zh ?? String(id) }];
  });
}

/** 该文明是否具备执行该开局所需的全部核心兵种。 */
export function isBuildFeasible(bo: Pick<BuildOrder, 'steps'>, civEn: string, unitById: UnitByIdLookup): boolean {
  return missingCoreUnits(bo, civEn, unitById).length === 0;
}

/** 按文明将开局分为三层：适配推荐（listed/generic，均经核心兵种过滤）、其余可执行、不适用（附缺失兵种）。 */
export function classifyCivBuilds(civ: Pick<Civ, 'en' | 'op'>, orders: readonly BuildOrder[], unitById: UnitByIdLookup): CivBuildCatalog {
  const entries = orders.map((order) => ({ order, missingUnits: missingCoreUnits(order, civ.en, unitById) }));
  const feasible = entries.filter((entry) => entry.missingUnits.length === 0).map((entry) => entry.order);
  const infeasible = entries.filter((entry) => entry.missingUnits.length > 0);
  const picked = selectOpeningBuilds(civ, feasible);
  const recommendedIds = new Set(picked.builds.map((order) => order.id));
  return {
    recommendKind: picked.builds.length ? picked.kind : 'none',
    recommended: picked.builds,
    otherFeasible: feasible.filter((order) => !recommendedIds.has(order.id)),
    feasible,
    infeasible,
  };
}
