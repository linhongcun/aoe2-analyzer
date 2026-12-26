/** 地图分析开局斥候摸墙耗时包装，纯行军与区间逻辑见 mapTravelCore。 */
import type { MapAnalysisContext, ScoutWallReachResult, TravelLegResult } from './mapAnalysisTypes';
import { resolveStartingScoutUnitId } from './mapModel';
import type { DistanceMetric, MapPhysicalModel } from './mapModelTypes';
import { calculateTravelTime } from './mapTravelCore';

export * from './mapTravelCore';

export function calculateScoutWallReachTime(
  ctx: MapAnalysisContext,
  model: MapPhysicalModel,
  input: { civ: string; age: 1 | 2 | 3 | 4; techIds?: readonly number[]; distanceOverride?: DistanceMetric; overrideScoutId?: number },
): ScoutWallReachResult {
  const scoutUnitId = resolveStartingScoutUnitId(input.civ, ctx.core, input.overrideScoutId);
  const distance = input.distanceOverride ?? model.distances.ownGateToEnemyGateTiles;
  if (scoutUnitId === null) {
    const outbound: TravelLegResult = {
      unitId: input.overrideScoutId ?? -1, effectiveSpeed: null, appliedTechIds: [], droppedTechIds: [], distance, gameSeconds: null, realSeconds: null,
    };
    return {
      civ: input.civ, age: input.age, scoutUnitId: null,
      travel: { status: 'invalid', mode: 'one_way', outbound, returnLeg: null, gameSeconds: null, realSeconds: null, reason: '无法解析该文明的开局斥候单位。' },
    };
  }
  return {
    civ: input.civ, age: input.age, scoutUnitId,
    travel: calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: scoutUnitId, civ: input.civ, age: input.age, distance, techIds: input.techIds } }),
  };
}
