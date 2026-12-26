/** 混编野战单位时代战斗科技单源计算（纯领域层：零 React / 零 UI / 零 CORE 静态导入）。 */
import { civByEn } from '../data';
import { militaryTechAge } from './availabilityAge';
import { BALLISTICS_TECH_ID, ballisticsScope } from './ballistics';
import { isDuelExcludedUnit } from './duelBudget';
import { applicableTrainingTechs } from './duelTrainingCost';
import { applicableUnmodeledTechIds } from './duelUnmodeled';
import { keepsScopedUnmodeledTech } from './duelUnmodeledEco';
import { isModeledMeleeTrampleTech } from './meleeTrample';
import { isModeledPassThroughTech, isModeledRangedSplashTech } from './rangedAoe';
import { civStatus, simTechs, type SimContext } from './simulator';
import type { Tech, Unit } from './types';
import { resolveUnitOrForm } from './unitForm';
import { applicablePopSpaceTechs } from './unitPopulation';

export interface MixedTechOption {
  t: Tech;
  numeric: boolean;
  ballistics?: boolean;
  trample?: boolean;
  rangedSplash?: boolean;
  passThrough?: boolean;
  splashRows?: number[];
  passThroughRows?: number[];
  unmodeledRows?: number[];
  unmodeled?: boolean;
  cost: boolean;
  partial?: boolean;
  /** 纯人口空间效果及独立命中行；不复用 rows 的混编命中集合。 */
  popSpace?: boolean;
  popSpaceRows?: number[];
  rows: number[];
  chargeOnlyRows?: number[];
  buildingIndices?: number[];
  garrisonBuildingIndices?: number[];
  buildingNumeric?: boolean;
  buildingBallistics?: boolean;
  buildingGarrison?: boolean;
  buildingSpecial?: boolean;
}

export interface MixedFieldUnitEntry {
  readonly unit?: Unit;
  readonly owner?: Unit;
}

const pushUnique = (arr: number[], v: number) => {
  if (!arr.includes(v)) arr.push(v);
};

/**
 * 保留全部候选字段（含 garrisonBuildingIndices，不做全局硬编码 ID 剔除），
 * 便于后续 issue 2616 / issue 2619 仅改本单源谓词即可全站生效。
 */
export const isPresetSelectableMixedTech = (t: MixedTechOption): boolean =>
  Boolean(
    t.numeric || t.ballistics || t.trample || t.rangedSplash || t.passThrough || t.unmodeled || t.cost || t.partial ||
    t.buildingNumeric || t.buildingBallistics || t.buildingGarrison || t.buildingSpecial || t.garrisonBuildingIndices?.length,
  );

/** 收集野战兵种行在指定文明/时代下可用的全部混编科技候选（就地写入或新建 candidates）。 */
export function collectFieldMixedTechOptions({
  ctx,
  civ,
  age,
  rows,
  candidates = new Map<number, MixedTechOption>(),
  status = civByEn(civ) ? civStatus(ctx.trees, civ) : {},
}: {
  readonly ctx: SimContext;
  readonly civ: string;
  readonly age: number | null;
  readonly rows: readonly MixedFieldUnitEntry[];
  readonly candidates?: Map<number, MixedTechOption>;
  readonly status?: Readonly<Record<string, number | boolean>>;
}): Map<number, MixedTechOption> {
  const civValid = Boolean(civByEn(civ));
  const ensureOpt = (t: Tech, rowIndex: number): MixedTechOption => {
    let opt = candidates.get(t.id);
    if (!opt) {
      opt = { t, numeric: false, cost: false, rows: [rowIndex] };
      candidates.set(t.id, opt);
    } else {
      pushUnique(opt.rows, rowIndex);
    }
    return opt;
  };

  rows.forEach(({ unit: u, owner }, i) => {
    if (!u || !owner || isDuelExcludedUnit(u.id) || !civValid || !owner.civs.includes(civ)) return;
    const avail = simTechs(ctx, u, civ);
    const unmodeledIds = applicableUnmodeledTechIds(avail, u.id, u.combatAbility ?? 0, u.chargeType ?? 0, u.cls);
    for (const { t, ef, chargeOnly } of avail) {
      if ((ef === null && !keepsScopedUnmodeledTech(t, civ, u.id, u.chargeType ?? 0, u.cls)) || !status['t' + t.id]) continue;
      const opt = ensureOpt(t, i);
      const trample = isModeledMeleeTrampleTech(u, t);
      const rangedSplash = isModeledRangedSplashTech(u, t);
      const passThrough = isModeledPassThroughTech(u, t, civ);
      const rawUnmodeled = unmodeledIds.has(t.id);
      if (ef) opt.numeric = true;
      if (t.id === BALLISTICS_TECH_ID && !chargeOnly && ballisticsScope(u.id) === 'normal') opt.ballistics = true;
      if (trample) opt.trample = true;
      if (rangedSplash) {
        opt.rangedSplash = true;
        pushUnique((opt.splashRows ??= []), i);
      }
      if (passThrough) {
        opt.passThrough = true;
        pushUnique((opt.passThroughRows ??= []), i);
      }
      if (rawUnmodeled) opt.unmodeled = true;
      if (rawUnmodeled && !trample && !rangedSplash && !passThrough) pushUnique((opt.unmodeledRows ??= []), i);
      if (chargeOnly) pushUnique((opt.chargeOnlyRows ??= []), i);
    }
    for (const { tech, supported, partial } of applicableTrainingTechs(ctx, owner, civ, age ?? 4)) {
      if (!status['t' + tech.id]) continue;
      const opt = ensureOpt(tech, i);
      if (supported && !partial) opt.cost = true;
      if (partial) opt.partial = true;
    }
    for (const { tech } of applicablePopSpaceTechs(ctx, u, civ, age ?? 4)) {
      if (!status['t' + tech.id]) continue;
      const opt = ensureOpt(tech, i);
      opt.popSpace = true;
      pushUnique((opt.popSpaceRows ??= []), i);
    }
  });

  return candidates;
}

/** 从候选科技列表中选出指定时代的战斗科技 ID，并与合法 extraTechIds 求并集（限定为当前侧合法选项）。 */
export function selectEraMixedCombatTechIds(
  options: Iterable<MixedTechOption>,
  civ: string,
  age: number,
  extraTechIds: readonly number[] = [],
): number[] {
  const byId = new Map<number, MixedTechOption>();
  const selected = new Set<number>();
  for (const opt of options) {
    byId.set(opt.t.id, opt);
    if (isPresetSelectableMixedTech(opt) && militaryTechAge(civ, opt.t.id, opt.t.age) <= age) {
      selected.add(opt.t.id);
    }
  }
  for (const tid of extraTechIds) {
    const opt = byId.get(tid);
    if (opt && militaryTechAge(civ, opt.t.id, opt.t.age) <= age) {
      selected.add(tid);
    }
  }
  return [...selected].sort((a, b) => a - b);
}

/** 按文明、时代与野战单位 ID 列表直接计算时代满战斗科技 ID（并可选并入合法 extraTechIds）。 */
export function computeEraMixedCombatTechIds({
  ctx,
  units,
  unitById,
  civ,
  age,
  unitIds,
  extraTechIds = [],
}: {
  readonly ctx: SimContext;
  readonly units: readonly Unit[];
  readonly unitById: Readonly<Record<number, Unit>>;
  readonly civ: string;
  readonly age: number;
  readonly unitIds: readonly number[];
  readonly extraTechIds?: readonly number[];
}): number[] {
  if (!unitIds.length || !civByEn(civ) || !ctx.trees.t[civ]) return [];
  const rows: MixedFieldUnitEntry[] = unitIds.map((uid) => {
    const resolved = resolveUnitOrForm(units, unitById, uid);
    return { unit: resolved?.unit, owner: resolved?.owner };
  });
  const candidates = collectFieldMixedTechOptions({ ctx, civ, age, rows });
  return selectEraMixedCombatTechIds(candidates.values(), civ, age, extraTechIds);
}
