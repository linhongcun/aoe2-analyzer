/**
 * 单位折后费用的唯一叠加实现（issue 858 / D3）。
 *
 * 基础价取 discountedCost 的 exact。已选科技的费用效果按出现顺序做 set / mul / add，
 * 每一步资源都用 Math.max(0, …) 归零，显示价统一 roundHalfPrice。
 * issue 1297：按单条 effect 过滤——含 res 标记的条目记入 undecoded，同科技内合法的
 * 费用效果仍可放行；遇到无法解码的费用操作（op）时跳过该科技的费用效果并列入 undecoded。
 * 乘法与非正向加法遇到不存在的资源键（undefined）时跳过，不凭空写出 0 键。
 *
 * 开局模拟仍先把文明效果收成 costAdd / costMul，再调用 applyAggregatedResource。
 * 那条路径的取整也在这里：legacy 文明用 Math.round，其余用 roundHalfPrice。
 */
import { priceFromRawFactor } from './costPolicy';
import { DAT, type DatCostDiscount } from './datEffects';
import { discountedCost, type CostDiscount, type DiscountProbe } from './costDiscount';
import { applyEffectValue } from './numericEffects';
import type { Cost } from './types';
import { COST_ATTR, isUnitCostAttribute, UNIT_COST_RESOURCES, type UnitCostResource } from './unitCostAttrs';

export { isUnitCostAttribute, UNIT_COST_RESOURCES, type UnitCostResource };

const COST_OPS = new Set(['set', 'mul', 'add']);

export interface UnitCostEffect {
  a?: number;
  op: string;
  v: number;
  t?: number[];
  res?: number;
}

export interface UnitCostTech {
  id: number;
  en: string;
  zh: string;
  /** 缺省时读 DAT.techs[en].eco。测试可注入，避免改数据文件。 */
  effects?: readonly UnitCostEffect[];
}

export interface UnitCostApplied {
  id: number;
  zh: string;
}

export interface UnitCostUndecoded {
  techId: number;
  tech: string;
  reason: string;
  res?: number;
  attr?: number;
  op?: string;
}

export interface UnitCostResult {
  exact: Cost;
  /** 显示价，与计算用价相同，就近 0.5 */
  cost: Cost;
  appliedTechs: UnitCostApplied[];
  undecoded: UnitCostUndecoded[];
  discount: CostDiscount;
}

export interface UnitCostOptions {
  techIds?: ReadonlySet<number>;
  table?: Record<string, DatCostDiscount[]>;
  discountProbe?: DiscountProbe;
  onAppliedOps?: (id: number, ops: AppliedCostOp[]) => void;
  saxonsControlled?: number;
}

export type AppliedCostOp = { resource: UnitCostResource; op: string; v: number };

/** legacy 开局沿用整数 Math.round；其余口径统一 roundHalfPrice。 */
export function finalizeUnitPrice(exact: number, legacy = false): number {
  return priceFromRawFactor(exact, 1, legacy);
}

export interface AggregatedResourceMod {
  /** 缺省表示这一资源没有加减。 */
  add?: number;
  /**
   * 缺省表示不乘、也不取整。
   * 开局里没有任何费用倍率时保持这个旧口径，避免把整数基础价再取一次整。
   */
  factor?: number;
}

/** 开局聚合：先加并归零，有倍率时再乘并取整。乘和取整只走 priceFromRawFactor。 */
export function applyAggregatedResource(base: number, mod: AggregatedResourceMod, legacy = false): number {
  const added = mod.add !== undefined ? Math.max(0, base + mod.add) : base;
  if (mod.factor === undefined) return added;
  return priceFromRawFactor(added, mod.factor, legacy);
}

function techEffects(tech: UnitCostTech): readonly UnitCostEffect[] {
  if (tech.effects) return tech.effects;
  return DAT.techs[tech.en]?.eco ?? [];
}

function applyCostEffect(exact: Cost, effect: UnitCostEffect, applied?: AppliedCostOp[]) {
  const which = COST_ATTR[effect.a!];
  if (!which) return;
  const keys = which === 'all' ? UNIT_COST_RESOURCES : [which];
  for (const key of keys) {
    if (exact[key] === undefined && (effect.op === 'mul' || (effect.op === 'add' && effect.v <= 0))) continue;
    applied?.push({ resource: key, op: effect.op, v: effect.v });
    exact[key] = Math.max(0, applyEffectValue(exact[key] ?? 0, effect.op, effect.v));
  }
}

export function unitCost(
  u: { id: number; cost: Cost; datClass?: number },
  civEn: string,
  age: number,
  techs: readonly UnitCostTech[] = [],
  opts: UnitCostOptions = {},
): UnitCostResult {
  const discount = discountedCost(u, civEn, age, opts);
  const exact: Cost = { ...discount.exact };
  const appliedTechs: UnitCostApplied[] = [];
  const undecoded: UnitCostUndecoded[] = [];
  for (const tech of techs) {
    const effects = techEffects(tech);
    const markers = effects.filter((effect) => effect.res !== undefined);
    for (const effect of markers) undecoded.push({ techId: tech.id, tech: tech.zh, reason: '含未解码的资源或条件效果', res: effect.res, op: effect.op });
    const costEffects = effects.filter((effect) => isUnitCostAttribute(effect.a) && effect.t?.includes(u.id));
    const invalid = costEffects.filter((effect) => !COST_OPS.has(effect.op) || !Number.isFinite(effect.v) || (effect.op === 'mul' && effect.v <= 0));
    if (invalid.length) {
      for (const effect of invalid)
        undecoded.push({
          techId: tech.id,
          tech: tech.zh,
          reason: '费用效果操作未解码',
          attr: effect.a,
          op: effect.op,
        });
      continue;
    }
    if (!costEffects.length) continue;
    const ops = opts.onAppliedOps ? ([] as AppliedCostOp[]) : undefined;
    for (const effect of costEffects) applyCostEffect(exact, effect, ops);
    if (ops) opts.onAppliedOps?.(tech.id, ops);
    appliedTechs.push({ id: tech.id, zh: tech.zh });
  }
  const cost: Cost = {};
  for (const [resource, value] of Object.entries(exact)) cost[resource] = finalizeUnitPrice(value!);
  return { exact, cost, appliedTechs, undecoded, discount };
}
