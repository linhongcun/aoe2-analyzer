/**
 * 战略模块二期共享纯领域辅助（issue 2645）：单位/科技/建筑准入、可通行伴随项双校验与参数校验。
 * 严禁导入 React、features 或 buildSimPhysics。
 */
import type { Core } from '../data';
import { availableUnitAge, buildingAge, hasLitTreeNode, militaryTechAge, treeNodeEarliestAge } from './availabilityAge';
import type { DistanceMetric, KnownDistanceMetric, MapPhysicalModel, TileRange } from './mapModelTypes';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Cost, Trees } from './types';

export type StrategyFieldSource = 'sample_default' | 'custom';

export interface StrategySourcedValue<T> {
  readonly value: T;
  readonly source: StrategyFieldSource;
}

export function unitUsableInAge(core: Core, trees: Trees, civ: string, unitId: number, age: StrategyAge): boolean {
  const u = core.unitById[unitId];
  if (!u || !u.civs.includes(civ) || !hasLitTreeNode(trees, civ, 'u', unitId)) return false;
  return availableUnitAge(civ, unitId, u.age, treeNodeEarliestAge(trees, civ, 'u', unitId)) <= age;
}

export function buildingUsableInAge(core: Core, trees: Trees, civ: string, buildingId: number, age: StrategyAge): boolean {
  const b = core.buildingById[buildingId];
  if (!b || !b.civs.includes(civ)) return false;
  return buildingAge(b, civ, trees) <= age;
}

export function techUsableInAge(core: Core, trees: Trees, civ: string, techId: number, age: StrategyAge): boolean {
  const t = core.techById[techId];
  if (!t || !t.civs.includes(civ) || !hasLitTreeNode(trees, civ, 't', techId)) return false;
  return militaryTechAge(civ, techId, t.age) <= age;
}

/** 严格双校验：父项 status === 'known' 且可选 walkableCompanion.range 三元组有效。 */
export function readKnownWalkableMetric(metric: DistanceMetric | undefined): { readonly metric: KnownDistanceMetric; readonly range: TileRange } | null {
  if (!metric || metric.status !== 'known') return null;
  const r = metric.walkableCompanion?.range;
  if (!r || !Number.isFinite(r.min) || !Number.isFinite(r.typical) || !Number.isFinite(r.max)) return null;
  if (r.min < 0 || r.min > r.typical || r.typical > r.max) return null;
  return { metric, range: r };
}

/** 构造仅包含已知可通行伴随距离的 DistanceMetric（供 calculateTravelTime 使用）。 */
export function toWalkableOnlyDistance(metric: DistanceMetric | undefined): DistanceMetric | null {
  const hit = readKnownWalkableMetric(metric);
  if (!hit) return null;
  return {
    ...hit.metric,
    range: hit.range,
    measurementBasis: 'walkable_path_bfs',
  };
}

export function findSpatialRouteMetric(model: MapPhysicalModel | null, routeId: string): DistanceMetric | undefined {
  if (!model?.spatialRoutes) return undefined;
  return model.spatialRoutes.find((r) => r.routeId === routeId)?.metric;
}

export function parseStrictIntParam(
  sp: URLSearchParams,
  key: string,
  label: string,
  min: number,
  max: number,
  fallback: number,
  invalid: StrategyInvalidField[],
  fieldId?: string,
): number {
  const vals = sp.getAll(key);
  if (vals.length === 0) return fallback;
  if (vals.length > 1) {
    invalid.push({ param: key, fieldId, label, reason: `参数 ${key} 重复出现。` });
    return fallback;
  }
  const raw = (vals[0] ?? '').trim();
  if (!/^-?\d+$/u.test(raw)) {
    invalid.push({ param: key, fieldId, label, reason: `${label}须为整数。` });
    return fallback;
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    invalid.push({ param: key, fieldId, label, reason: `${label}须在 ${min}–${max} 之间。` });
    return fallback;
  }
  return n;
}

export function parseStrictDecimalParam(
  sp: URLSearchParams,
  key: string,
  label: string,
  min: number,
  max: number,
  maxDecimals: number,
  fallback: number,
  invalid: StrategyInvalidField[],
  fieldId?: string,
): { readonly present: boolean; readonly value: number; readonly valid: boolean } {
  const vals = sp.getAll(key);
  if (vals.length === 0) return { present: false, value: fallback, valid: true };
  if (vals.length > 1) {
    invalid.push({ param: key, fieldId, label, reason: `参数 ${key} 重复出现。` });
    return { present: true, value: fallback, valid: false };
  }
  const raw = (vals[0] ?? '').trim();
  const re = new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`, 'u');
  if (!re.test(raw)) {
    invalid.push({ param: key, fieldId, label, reason: `${label}须为最多 ${maxDecimals} 位小数的非负数。` });
    return { present: true, value: fallback, valid: false };
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    invalid.push({ param: key, fieldId, label, reason: `${label}须在 ${min}–${max} 之间。` });
    return { present: true, value: fallback, valid: false };
  }
  return { present: true, value: n, valid: true };
}

export function parseSourcedNumberParam(
  sp: URLSearchParams,
  valKey: string,
  srcKey: string,
  label: string,
  opts: {
    readonly isInt?: boolean;
    readonly min: number;
    readonly max: number;
    readonly maxDecimals?: number;
    readonly sampleDefault: number;
    readonly fieldId?: string;
  },
  invalid: StrategyInvalidField[],
): StrategySourcedValue<number> {
  const srcVals = sp.getAll(srcKey);
  const valVals = sp.getAll(valKey);
  if (srcVals.length > 1) {
    invalid.push({ param: srcKey, fieldId: opts.fieldId, label, reason: `参数 ${srcKey} 重复出现。` });
    return { value: opts.sampleDefault, source: 'sample_default' };
  }
  const rawSrc = srcVals.length === 1 ? (srcVals[0] ?? '').trim() : null;
  if (rawSrc !== null && rawSrc !== 'custom') {
    invalid.push({ param: srcKey, fieldId: opts.fieldId, label, reason: `${label}来源标记「${rawSrc}」无效。` });
    return { value: opts.sampleDefault, source: 'sample_default' };
  }
  if (rawSrc === 'custom' && valVals.length === 0) {
    invalid.push({ param: valKey, fieldId: opts.fieldId, label, reason: `标记为自定义时必须提供 ${valKey} 数值。` });
    return { value: opts.sampleDefault, source: 'sample_default' };
  }
  if (valVals.length === 0) {
    return { value: opts.sampleDefault, source: 'sample_default' };
  }
  const prevLen = invalid.length;
  const val = opts.isInt
    ? parseStrictIntParam(sp, valKey, label, opts.min, opts.max, opts.sampleDefault, invalid, opts.fieldId)
    : parseStrictDecimalParam(sp, valKey, label, opts.min, opts.max, opts.maxDecimals ?? 2, opts.sampleDefault, invalid, opts.fieldId).value;
  if (invalid.length > prevLen) return { value: opts.sampleDefault, source: 'sample_default' };
  return { value: val, source: 'custom' };
}

export function fmtCostShort(cost: Cost | null | undefined): string {
  if (!cost) return '—';
  const labels: readonly (readonly [keyof Cost, string])[] = [
    ['Food', '食'],
    ['Wood', '木'],
    ['Gold', '金'],
    ['Stone', '石'],
  ];
  const parts = labels
    .filter(([k]) => (cost[k] ?? 0) > 0)
    .map(([k, zh]) => {
      const v = cost[k]!;
      return `${Number.isInteger(v) ? v : Number(v.toFixed(1))} ${zh}`;
    });
  return parts.length ? parts.join(' ') : '0';
}

export function formatPct(ratio: number | undefined | null, digits = 1): string {
  if (ratio === undefined || ratio === null || !Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(digits)}%`;
}

const STRATEGY_COMMON_PARAM_KEYS: ReadonlySet<string> = new Set(['map', 'topic', 'size', 'civ', 'opp', 'age']);

/** 拦截公共键与当前专题私有白名单之外的未知/异题参数（每键仅报一次；专用退役键由调用方单次处理）。 */
export function rejectUnknownQueryParams(
  sp: URLSearchParams,
  ownKeySet: ReadonlySet<string>,
  invalid: StrategyInvalidField[],
  dedicatedKeys?: ReadonlySet<string>,
): void {
  const seen = new Set<string>();
  for (const k of sp.keys()) {
    if (seen.has(k) || STRATEGY_COMMON_PARAM_KEYS.has(k) || ownKeySet.has(k) || dedicatedKeys?.has(k)) continue;
    seen.add(k);
    invalid.push({ param: k, label: k, reason: `参数 ${k} 不适用于本专题。` });
  }
}
