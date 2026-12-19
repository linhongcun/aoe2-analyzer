/** 地图分析上下文、公共辅助、行军时间账与开局斥候摸墙耗时。 */
import { civByEn, type Core } from '../data';
import { militaryTechAge } from './availabilityAge';
import type { MapAnalysisContext, ScoutWallReachResult, TravelLegInput, TravelLegResult, TravelTimeInput, TravelTimeResult } from './mapAnalysisTypes';
import { resolveStartingScoutUnitId } from './mapModel';
import type { DistanceMetric, MapPhysicalModel, TileRange } from './mapModelTypes';
import { RESOURCE_KEYS } from './shared/formatNumbers';
import { makeSimContext, simTechs, simulate, type SimContext } from './simulator';
import type { Cost, Trees } from './types';

export const MAP_GAME_SPEED_STANDARD = 1.7;

export const createMapAnalysisContext = (core: Core, trees: Trees): Required<MapAnalysisContext> => ({ core, trees, simCtx: makeSimContext(core.techs, trees) });
export const getSimCtx = (ctx: MapAnalysisContext): SimContext => ctx.simCtx ?? makeSimContext(ctx.core.techs, ctx.trees);
export const normalizeEngineCiv = (civ: string): string => (civ === 'Generic' ? '' : civ);
export const isValidAge = (age: number): age is 1 | 2 | 3 | 4 => age === 1 || age === 2 || age === 3 || age === 4;
export const isValidTileRange = (r: TileRange): boolean =>
  Number.isFinite(r.min) && Number.isFinite(r.typical) && Number.isFinite(r.max) && r.min >= 0 && r.min <= r.typical && r.typical <= r.max;

const mapRange = (r: TileRange, fn: (v: number) => number): TileRange => ({ min: fn(r.min), typical: fn(r.typical), max: fn(r.max) });
export const scaleRange = (r: TileRange, factor: number): TileRange => mapRange(r, (v) => v * factor);
export const divideRange = (r: TileRange, divisor: number): TileRange => mapRange(r, (v) => v / divisor);
export const addRangeScalar = (r: TileRange, delta: number): TileRange => mapRange(r, (v) => v + delta);
const addRanges = (a: TileRange, b: TileRange): TileRange => ({ min: a.min + b.min, typical: a.typical + b.typical, max: a.max + b.max });

export function positiveCostOnly(cost: Cost | null | undefined, multiplier = 1): Cost | null {
  if (!cost) return null;
  const out: Cost = {};
  for (const key of RESOURCE_KEYS) { const raw = cost[key]; if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) out[key] = raw * multiplier; }
  return out;
}

export const uniqueSortedIds = (ids: readonly number[] | undefined): number[] => (ids?.length ? [...new Set(ids)].sort((a, b) => a - b) : []);

function calculateTravelLeg(ctx: MapAnalysisContext, leg: TravelLegInput): { result: TravelLegResult; error: string | null } {
  const empty: TravelLegResult = { unitId: leg.unitId, effectiveSpeed: null, appliedTechIds: [], droppedTechIds: [], distance: leg.distance, gameSeconds: null, realSeconds: null };
  const engineCiv = normalizeEngineCiv(leg.civ);
  if (engineCiv !== '' && !civByEn(engineCiv)) return { result: empty, error: '文明不存在，无法计算行军时间。' };
  if (!isValidAge(leg.age)) return { result: empty, error: '时代须为黑暗至帝王时代。' };
  let speed: number, appliedTechIds: number[] = [], droppedTechIds: number[] = [];
  if (leg.effectiveSpeedOverride !== undefined) {
    if (!Number.isFinite(leg.effectiveSpeedOverride) || leg.effectiveSpeedOverride <= 0) return { result: empty, error: '自定义移速必须为正有限数。' };
    speed = leg.effectiveSpeedOverride;
  } else {
    const unit = ctx.core.unitById[leg.unitId];
    if (!unit) return { result: empty, error: `单位 ${leg.unitId} 不存在，无法计算行军时间。` };
    const simCtx = getSimCtx(ctx);
    const validIds = new Set(simTechs(simCtx, unit, engineCiv).filter((x) => x.ef && militaryTechAge(engineCiv, x.t.id, x.t.age) <= leg.age).map((x) => x.t.id));
    const uniqueRaw = uniqueSortedIds(leg.techIds);
    appliedTechIds = uniqueRaw.filter((id) => validIds.has(id));
    droppedTechIds = uniqueRaw.filter((id) => !validIds.has(id));
    const stats = simulate(simCtx, unit, engineCiv, leg.age, new Set(appliedTechIds), new Set());
    if (!Number.isFinite(stats.spd) || stats.spd <= 0) return { result: { ...empty, appliedTechIds, droppedTechIds }, error: `单位 ${unit.zh} 缺少有效移动速度数据。` };
    speed = stats.spd;
  }
  if (leg.distance.status === 'unknown') return { result: { ...empty, effectiveSpeed: speed, appliedTechIds, droppedTechIds }, error: null };
  if (!isValidTileRange(leg.distance.range)) return { result: { ...empty, effectiveSpeed: speed, appliedTechIds, droppedTechIds }, error: '路径距离区间无效（须满足 0 <= min <= typical <= max）。' };
  const gameSeconds = divideRange(leg.distance.range, speed);
  return { result: { unitId: leg.unitId, effectiveSpeed: speed, appliedTechIds, droppedTechIds, distance: leg.distance, gameSeconds, realSeconds: divideRange(gameSeconds, MAP_GAME_SPEED_STANDARD) }, error: null };
}

export function calculateTravelTime(ctx: MapAnalysisContext, input: TravelTimeInput): TravelTimeResult {
  const outLeg = calculateTravelLeg(ctx, input.outbound);
  const retLeg = input.mode === 'round_trip' ? calculateTravelLeg(ctx, input.returnLeg ?? input.outbound) : null;
  const base = { mode: input.mode, outbound: outLeg.result, returnLeg: retLeg?.result ?? null };
  if (outLeg.error || retLeg?.error) return { status: 'invalid', ...base, gameSeconds: null, realSeconds: null, reason: outLeg.error ?? retLeg?.error ?? '行军参数无效。' };
  if (outLeg.result.gameSeconds === null || (input.mode === 'round_trip' && retLeg?.result.gameSeconds === null)) {
    const reason = outLeg.result.distance.status === 'unknown' ? outLeg.result.distance.reason : retLeg?.result.distance.status === 'unknown' ? retLeg.result.distance.reason : '路径距离未知，暂不推算行军耗时。';
    return { status: 'unknown', ...base, gameSeconds: null, realSeconds: null, reason };
  }
  const gameSeconds = input.mode === 'round_trip' && retLeg?.result.gameSeconds ? addRanges(outLeg.result.gameSeconds, retLeg.result.gameSeconds) : outLeg.result.gameSeconds;
  return { status: 'known', ...base, gameSeconds, realSeconds: divideRange(gameSeconds, MAP_GAME_SPEED_STANDARD), reason: null };
}

export function calculateScoutWallReachTime(
  ctx: MapAnalysisContext, model: MapPhysicalModel,
  input: { civ: string; age: 1 | 2 | 3 | 4; techIds?: readonly number[]; distanceOverride?: DistanceMetric; overrideScoutId?: number },
): ScoutWallReachResult {
  const scoutUnitId = resolveStartingScoutUnitId(input.civ, ctx.core, input.overrideScoutId);
  const distance = input.distanceOverride ?? model.distances.ownGateToEnemyGateTiles;
  if (scoutUnitId === null) {
    const outbound: TravelLegResult = { unitId: input.overrideScoutId ?? -1, effectiveSpeed: null, appliedTechIds: [], droppedTechIds: [], distance, gameSeconds: null, realSeconds: null };
    return { civ: input.civ, age: input.age, scoutUnitId: null, travel: { status: 'invalid', mode: 'one_way', outbound, returnLeg: null, gameSeconds: null, realSeconds: null, reason: '无法解析该文明的开局斥候单位。' } };
  }
  return { civ: input.civ, age: input.age, scoutUnitId, travel: calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: scoutUnitId, civ: input.civ, age: input.age, distance, techIds: input.techIds } }) };
}
