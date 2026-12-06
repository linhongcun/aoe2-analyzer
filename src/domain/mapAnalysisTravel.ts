/**
 * 地图分析上下文、公共辅助、行军时间账与开局斥候摸墙耗时（Issue 1866）。
 */
import { civByEn, type Core } from '../data';
import { militaryTechAge } from './availabilityAge';
import type {
  MapAnalysisContext,
  ScoutWallReachResult,
  SpatialRouteTravelTimeInput,
  SpatialRouteTravelTimeResult,
  TravelLegInput,
  TravelLegResult,
  TravelTimeInput,
  TravelTimeResult,
} from './mapAnalysisTypes';
import { resolveStartingScoutUnitId } from './mapModel';
import type { DistanceMetric, MapPhysicalModel, TileRange } from './mapModelTypes';
import { defaultRoleForMatchSize, getAvailableRolesForMatchSize, getSpatialRoute, isMapPlayerRole } from './mapSpatial';
import { makeSimContext, simTechs, simulate, type SimContext } from './simulator';
import type { Cost, Trees } from './types';

export const MAP_GAME_SPEED_STANDARD = 1.7;

export function createMapAnalysisContext(core: Core, trees: Trees): Required<MapAnalysisContext> {
  return {
    core,
    trees,
    simCtx: makeSimContext(core.techs, trees),
  };
}

export function getSimCtx(ctx: MapAnalysisContext): SimContext {
  return ctx.simCtx ?? makeSimContext(ctx.core.techs, ctx.trees);
}

export function normalizeEngineCiv(civ: string): string {
  return civ === 'Generic' ? '' : civ;
}

export function isValidAge(age: number): age is 1 | 2 | 3 | 4 {
  return age === 1 || age === 2 || age === 3 || age === 4;
}

export function isValidTileRange(range: TileRange): boolean {
  return (
    Number.isFinite(range.min) &&
    Number.isFinite(range.typical) &&
    Number.isFinite(range.max) &&
    range.min >= 0 &&
    range.min <= range.typical &&
    range.typical <= range.max
  );
}

export function scaleRange(range: TileRange, factor: number): TileRange {
  return {
    min: range.min * factor,
    typical: range.typical * factor,
    max: range.max * factor,
  };
}

export function divideRange(range: TileRange, divisor: number): TileRange {
  return {
    min: range.min / divisor,
    typical: range.typical / divisor,
    max: range.max / divisor,
  };
}

export function addRanges(a: TileRange, b: TileRange): TileRange {
  return {
    min: a.min + b.min,
    typical: a.typical + b.typical,
    max: a.max + b.max,
  };
}

export function addRangeScalar(range: TileRange, delta: number): TileRange {
  return {
    min: range.min + delta,
    typical: range.typical + delta,
    max: range.max + delta,
  };
}

export function positiveCostOnly(cost: Cost | null | undefined, multiplier = 1): Cost | null {
  if (!cost) return null;
  const out: Cost = {};
  for (const key of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const raw = cost[key];
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      out[key] = raw * multiplier;
    }
  }
  return out;
}

export function uniqueSortedIds(ids: readonly number[] | undefined): number[] {
  if (!ids?.length) return [];
  return [...new Set(ids)].sort((a, b) => a - b);
}

function calculateTravelLeg(ctx: MapAnalysisContext, leg: TravelLegInput): { result: TravelLegResult; error: string | null } {
  const empty: TravelLegResult = {
    unitId: leg.unitId,
    effectiveSpeed: null,
    appliedTechIds: [],
    droppedTechIds: [],
    distance: leg.distance,
    gameSeconds: null,
    realSeconds: null,
  };
  const engineCiv = normalizeEngineCiv(leg.civ);
  if (engineCiv !== '' && !civByEn(engineCiv)) {
    return { result: empty, error: '文明不存在，无法计算行军时间。' };
  }
  if (!isValidAge(leg.age)) {
    return { result: empty, error: '时代须为黑暗至帝王时代。' };
  }
  let speed: number;
  let appliedTechIds: number[] = [];
  let droppedTechIds: number[] = [];
  if (leg.effectiveSpeedOverride !== undefined) {
    if (!Number.isFinite(leg.effectiveSpeedOverride) || leg.effectiveSpeedOverride <= 0) {
      return { result: empty, error: '自定义移速必须为正有限数。' };
    }
    speed = leg.effectiveSpeedOverride;
  } else {
    const unit = ctx.core.unitById[leg.unitId];
    if (!unit) return { result: empty, error: `单位 ${leg.unitId} 不存在，无法计算行军时间。` };
    const simCtx = getSimCtx(ctx);
    const avail = simTechs(simCtx, unit, engineCiv);
    const validIds = new Set(avail.filter((x) => x.ef && militaryTechAge(engineCiv, x.t.id, x.t.age) <= leg.age).map((x) => x.t.id));
    const uniqueRaw = uniqueSortedIds(leg.techIds);
    appliedTechIds = uniqueRaw.filter((id) => validIds.has(id));
    droppedTechIds = uniqueRaw.filter((id) => !validIds.has(id));
    const stats = simulate(simCtx, unit, engineCiv, leg.age, new Set(appliedTechIds), new Set());
    if (!Number.isFinite(stats.spd) || stats.spd <= 0) {
      return {
        result: { ...empty, appliedTechIds, droppedTechIds },
        error: `单位 ${unit.zh} 缺少有效移动速度数据。`,
      };
    }
    speed = stats.spd;
  }
  if (leg.distance.status === 'unknown') {
    return {
      result: { ...empty, effectiveSpeed: speed, appliedTechIds, droppedTechIds },
      error: null,
    };
  }
  if (!isValidTileRange(leg.distance.range)) {
    return {
      result: { ...empty, effectiveSpeed: speed, appliedTechIds, droppedTechIds },
      error: '路径距离区间无效（须满足 0 <= min <= typical <= max）。',
    };
  }
  const gameSeconds = divideRange(leg.distance.range, speed);
  const realSeconds = divideRange(gameSeconds, MAP_GAME_SPEED_STANDARD);
  return {
    result: {
      unitId: leg.unitId,
      effectiveSpeed: speed,
      appliedTechIds,
      droppedTechIds,
      distance: leg.distance,
      gameSeconds,
      realSeconds,
    },
    error: null,
  };
}

export function calculateTravelTime(ctx: MapAnalysisContext, input: TravelTimeInput): TravelTimeResult {
  const outLeg = calculateTravelLeg(ctx, input.outbound);
  const retInput = input.mode === 'round_trip' ? (input.returnLeg ?? input.outbound) : null;
  const retLeg = retInput ? calculateTravelLeg(ctx, retInput) : null;
  if (outLeg.error || retLeg?.error) {
    return {
      status: 'invalid',
      mode: input.mode,
      outbound: outLeg.result,
      returnLeg: retLeg?.result ?? null,
      gameSeconds: null,
      realSeconds: null,
      reason: outLeg.error ?? retLeg?.error ?? '行军参数无效。',
    };
  }
  if (outLeg.result.gameSeconds === null || (input.mode === 'round_trip' && retLeg?.result.gameSeconds === null)) {
    const reason =
      outLeg.result.distance.status === 'unknown'
        ? outLeg.result.distance.reason
        : retLeg?.result.distance.status === 'unknown'
          ? retLeg.result.distance.reason
          : '路径距离未知，暂不推算行军耗时。';
    return {
      status: 'unknown',
      mode: input.mode,
      outbound: outLeg.result,
      returnLeg: retLeg?.result ?? null,
      gameSeconds: null,
      realSeconds: null,
      reason,
    };
  }
  const gameSeconds =
    input.mode === 'round_trip' && retLeg?.result.gameSeconds ? addRanges(outLeg.result.gameSeconds, retLeg.result.gameSeconds) : outLeg.result.gameSeconds;
  const realSeconds = divideRange(gameSeconds, MAP_GAME_SPEED_STANDARD);
  return {
    status: 'known',
    mode: input.mode,
    outbound: outLeg.result,
    returnLeg: retLeg?.result ?? null,
    gameSeconds,
    realSeconds,
    reason: null,
  };
}

export function calculateScoutWallReachTime(
  ctx: MapAnalysisContext,
  model: MapPhysicalModel,
  input: {
    civ: string;
    age: 1 | 2 | 3 | 4;
    techIds?: readonly number[];
    distanceOverride?: DistanceMetric;
    overrideScoutId?: number;
  },
): ScoutWallReachResult {
  const scoutUnitId = resolveStartingScoutUnitId(input.civ, ctx.core, input.overrideScoutId);
  const distance = input.distanceOverride ?? model.distances.ownGateToEnemyGateTiles;
  if (scoutUnitId === null) {
    const emptyLeg: TravelLegResult = {
      unitId: input.overrideScoutId ?? -1,
      effectiveSpeed: null,
      appliedTechIds: [],
      droppedTechIds: [],
      distance,
      gameSeconds: null,
      realSeconds: null,
    };
    return {
      civ: input.civ,
      age: input.age,
      scoutUnitId: null,
      travel: {
        status: 'invalid',
        mode: 'one_way',
        outbound: emptyLeg,
        returnLeg: null,
        gameSeconds: null,
        realSeconds: null,
        reason: '无法解析该文明的开局斥候单位。',
      },
    };
  }
  const travel = calculateTravelTime(ctx, {
    mode: 'one_way',
    outbound: {
      unitId: scoutUnitId,
      civ: input.civ,
      age: input.age,
      distance,
      techIds: input.techIds,
    },
  });
  return { civ: input.civ, age: input.age, scoutUnitId, travel };
}

export function calculateSpatialRouteTravelTime(
  ctx: MapAnalysisContext,
  model: MapPhysicalModel,
  input: SpatialRouteTravelTimeInput,
): SpatialRouteTravelTimeResult {
  const allowedRoles = getAvailableRolesForMatchSize(model.matchSize);
  if (input.role !== undefined && (!isMapPlayerRole(input.role) || !allowedRoles.includes(input.role))) {
    return {
      status: 'invalid',
      mapId: model.mapId,
      matchSize: model.matchSize,
      role: isMapPlayerRole(input.role) ? input.role : null,
      routeId: input.routeId,
      route: null,
      travel: null,
      reason: `角色「${String(input.role)}」在 ${model.matchSize} 下不可用（允许角色：${allowedRoles.join(' / ')}）。`,
    };
  }
  const role = input.role ?? defaultRoleForMatchSize(model.matchSize);
  const route = getSpatialRoute(model, input.routeId, role);
  if (!route) {
    return {
      status: 'unknown',
      mapId: model.mapId,
      matchSize: model.matchSize,
      role,
      routeId: input.routeId,
      route: null,
      travel: null,
      reason: `地图「${model.mapId}」（${model.matchSize} · ${role}）未找到空间路线「${input.routeId}」。`,
    };
  }
  const travel = calculateTravelTime(ctx, {
    mode: input.mode ?? 'one_way',
    outbound: {
      unitId: input.unitId,
      civ: input.civ,
      age: input.age,
      distance: route.metric,
      techIds: input.techIds,
      effectiveSpeedOverride: input.effectiveSpeedOverride,
    },
  });
  return {
    status: travel.status,
    mapId: model.mapId,
    matchSize: model.matchSize,
    role,
    routeId: input.routeId,
    route,
    travel,
    reason: travel.reason,
  };
}
