/** 混编野战单位时代战斗科技单源计算（纯领域层：零 React / 零 UI / 零 CORE 静态导入）。 */
import { civByEn } from '../data';
import { militaryTechAge } from './availabilityAge';
import { BALLISTICS_TECH_ID, ballisticsScope } from './ballistics';
import { isDuelExcludedUnit } from './gameIds';
import { applicableTrainingTechs } from './duelTrainingCost';
import { applicableUnmodeledTechIds } from './duelUnmodeled';
import { keepsScopedUnmodeledTech } from './duelUnmodeledEco';
import { isModeledMeleeTrampleTech } from './meleeTrample';
import { isModeledPassThroughTech, isModeledRangedSplashTech } from './rangedAoe';
import { civStatus, isNumericSimTech, simTechs, type SimContext } from './simulator';
import type { Tech, Unit } from './types';
import { resolveUnitOrForm } from './unitForm';
import { applicablePopSpaceTechs } from './unitPopulation';

/** 方案 B（issue 2635）：纯数值常量与实体计数下沉至 mixedCombatTechs，绝不改动 duel-core 中的 mixedDuelParams。 */
export const RELIC_GARRISON_ID = 285;
export const BOMBARD_TOWER_ID = 236;
export const FORTIFIED_CHURCH_ID = 1806;

export interface MixedSideEntityCounts {
  readonly fieldTotal: number;
  readonly buildingCount: number;
  readonly combatGarrisonCount: number;
  readonly ramGarrisonTotal: number;
  readonly relicCount: number;
  /** 唯一权威 2D 实体上限口径：野战兵 + 建筑座数 + 可战斗驻军 + 冲车驻军（不含圣物）。 */
  readonly entityTotal: number;
}

const positiveEntityInt = (raw: string): number => (/^[1-9]\d*$/.test(raw) && Number.isSafeInteger(+raw) ? +raw : 0);

/** 单侧 2D 实体总数唯一真源：野战兵 + 建筑座数 + 可战斗驻军 + 冲车驻军（圣物 285 / deposit 不计入上限）。 */
export function computeMixedSideEntityTotal(
  fieldTotal: number,
  buildings?: readonly { readonly bid?: string; readonly pos?: string; readonly garrison?: readonly { readonly uid: string; readonly qty: string; readonly entry?: string }[] }[],
  ramGarrisonTotal = 0,
): MixedSideEntityCounts {
  const safeField = Number.isFinite(fieldTotal) && fieldTotal > 0 ? fieldTotal : 0;
  const safeRamGar = Number.isFinite(ramGarrisonTotal) && ramGarrisonTotal > 0 ? Math.trunc(ramGarrisonTotal) : 0;
  const buildingCount = buildings?.length ?? 0;
  let combatGarrisonCount = 0;
  let relicCount = 0;
  for (const b of buildings ?? []) {
    for (const g of b.garrison ?? []) {
      const qty = positiveEntityInt(g.qty);
      if (qty <= 0) continue;
      if (g.entry === 'deposit' || g.uid === String(RELIC_GARRISON_ID)) relicCount += qty;
      else combatGarrisonCount += qty;
    }
  }
  return {
    fieldTotal: safeField,
    buildingCount,
    combatGarrisonCount,
    ramGarrisonTotal: safeRamGar,
    relicCount,
    entityTotal: safeField + buildingCount + combatGarrisonCount + safeRamGar,
  };
}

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
  /** issue 2628：冲车驻军乘员命中的原行索引（与野战 rows 隔离，绝不将乘员科技套用给车体）。 */
  ramGarrisonRows?: number[];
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
  /** issue 2628：本行冲车乘员（仅用于独立候选科技收集，写入 ramGarrisonRows 而非 rows）。 */
  readonly ramGarrison?: { readonly unit?: Unit; readonly owner?: Unit };
}

const pushUnique = (arr: number[], v: number) => {
  if (!arr.includes(v)) arr.push(v);
};

export interface MixedUnitCombatFlagSummary {
  readonly numeric: boolean;
  readonly ballistics: boolean;
  readonly trample: boolean;
  readonly rangedSplash: boolean;
  readonly passThrough: boolean;
  readonly unmodeled: boolean;
}

/**
 * 仅映射单条单位战斗科技的 6 类布尔标记（issue 2749 单源共享 helper）。
 * 严禁向野战行索引字段（splashRows / passThroughRows / unmodeledRows / chargeOnlyRows / popSpaceRows）写入任何索引。
 */
export function applyUnitCombatTechFlags(
  opt: MixedTechOption,
  params: {
    readonly unit: Unit;
    readonly civ: string;
    readonly tech: Tech;
    readonly hasNumericEffect: boolean;
    readonly chargeOnly?: boolean;
    readonly unmodeledIds: ReadonlySet<number>;
  },
): MixedUnitCombatFlagSummary {
  const { unit, civ, tech, hasNumericEffect, chargeOnly, unmodeledIds } = params;
  const numeric = hasNumericEffect;
  const ballistics = tech.id === BALLISTICS_TECH_ID && !chargeOnly && ballisticsScope(unit.id) === 'normal';
  const trample = isModeledMeleeTrampleTech(unit, tech);
  const rangedSplash = isModeledRangedSplashTech(unit, tech);
  const passThrough = isModeledPassThroughTech(unit, tech, civ);
  const unmodeled = unmodeledIds.has(tech.id);
  if (numeric) opt.numeric = true;
  if (ballistics) opt.ballistics = true;
  if (trample) opt.trample = true;
  if (rangedSplash) opt.rangedSplash = true;
  if (passThrough) opt.passThrough = true;
  if (unmodeled) opt.unmodeled = true;
  return { numeric, ballistics, trample, rangedSplash, passThrough, unmodeled };
}

/** 仅映射单条单位训练费用科技的 cost / partial 布尔标记（不写入野战行索引与 popSpace）。 */
export function applyUnitTrainingCostFlags(
  opt: MixedTechOption,
  item: { readonly supported: boolean; readonly partial?: boolean },
): void {
  if (item.supported && !item.partial) opt.cost = true;
  if (item.partial) opt.partial = true;
}

/**
 * 保留全部候选字段（含 garrisonBuildingIndices，不做全局硬编码 ID 剔除）；
 * issue 2616 单源收紧：仅因纯文本驻军关联而不具备野战/建筑数值、弹道、机制或费用效果的科技（如 489/315/461）不自动预选。
 */
export const isPresetSelectableMixedTech = (t: MixedTechOption): boolean =>
  Boolean(
    t.numeric || t.ballistics || t.trample || t.rangedSplash || t.passThrough || t.unmodeled || t.cost || t.partial ||
    t.buildingNumeric || t.buildingBallistics || t.buildingGarrison || t.buildingSpecial,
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
  const ensureOpt = (t: Tech, rowIndex: number, isRamGarrison = false): MixedTechOption => {
    let opt = candidates.get(t.id);
    if (!opt) {
      opt = { t, numeric: false, cost: false, rows: isRamGarrison ? [] : [rowIndex], ...(isRamGarrison ? { ramGarrisonRows: [rowIndex] } : {}) };
      candidates.set(t.id, opt);
    } else if (isRamGarrison) {
      pushUnique((opt.ramGarrisonRows ??= []), rowIndex);
    } else {
      pushUnique(opt.rows, rowIndex);
    }
    return opt;
  };

  const scanEntry = (u: Unit | undefined, owner: Unit | undefined, i: number, isRamGarrison: boolean) => {
    if (!u || !owner || isDuelExcludedUnit(u.id) || !civValid || !owner.civs.includes(civ)) return;
    const avail = simTechs(ctx, u, civ);
    const unmodeledIds = applicableUnmodeledTechIds(avail, u.id, u.combatAbility ?? 0, u.chargeType ?? 0, u.cls);
    for (const item of avail) {
      const { t, chargeOnly } = item;
      const hasNumeric = isNumericSimTech(item);
      if ((!hasNumeric && !keepsScopedUnmodeledTech(t, civ, u.id, u.chargeType ?? 0, u.cls)) || !status['t' + t.id]) continue;
      const opt = ensureOpt(t, i, isRamGarrison);
      const flags = applyUnitCombatTechFlags(opt, {
        unit: u,
        civ,
        tech: t,
        hasNumericEffect: hasNumeric,
        chargeOnly,
        unmodeledIds,
      });
      if (!isRamGarrison) {
        if (flags.rangedSplash) pushUnique((opt.splashRows ??= []), i);
        if (flags.passThrough) pushUnique((opt.passThroughRows ??= []), i);
        if (flags.unmodeled && !flags.trample && !flags.rangedSplash && !flags.passThrough) pushUnique((opt.unmodeledRows ??= []), i);
        if (chargeOnly) pushUnique((opt.chargeOnlyRows ??= []), i);
      }
    }
    if (!isRamGarrison) {
      for (const item of applicableTrainingTechs(ctx, owner, civ, age ?? 4)) {
        if (!status['t' + item.tech.id]) continue;
        const opt = ensureOpt(item.tech, i, false);
        applyUnitTrainingCostFlags(opt, item);
      }
      for (const { tech } of applicablePopSpaceTechs(ctx, u, civ, age ?? 4)) {
        if (!status['t' + tech.id]) continue;
        const opt = ensureOpt(tech, i, false);
        opt.popSpace = true;
        pushUnique((opt.popSpaceRows ??= []), i);
      }
    }
  };

  rows.forEach(({ unit: u, owner, ramGarrison }, i) => {
    scanEntry(u, owner, i, false);
    if (ramGarrison) scanEntry(ramGarrison.unit, ramGarrison.owner, i, true);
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
