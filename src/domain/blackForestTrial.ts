/**
 * 黑森林 1v1 林道连通校验、单人步行参照、未证实水域阻断与所需资源可达性门控。
 * 纯领域模块：零 React、零 features/、零静态 CORE/ECO 耦合（运行期参数由调用方显式传入）。
 */
import type { EcoData, EffectRow } from './buildSim';
import { applyEffects, baseMods } from './buildSimEffects';
import { hasUniqueMayanTree } from './buildSimCivRules';
import { simScope, techAtomicOk } from './buildSimCoverage';
import { civMechanism, mechanismRowAllowed, mechanismTeamRowAllowed, rowApplication } from './buildSimMechanisms';
import { isGsEcoRow } from './gameIds';
import { FISHING_SHIP_UNIT_ID, resolveMapSiteDistancesWithBasis, WATER_BUILDING_IDS } from './buildMapEnv';
import type { SiteDistanceKey } from './buildSimPhysics';
import { resolveMapCalibrationSummary } from './mapCalibrationSummary';
import type { DistanceTier, MapPhysicalModel } from './mapModelTypes';
import { getSpatialRoute } from './mapSpatial';
import { resolveSandboxWaterEvidence } from './sandboxMapCapability';
import type { CustomBuildGoal, CustomBuildPlannerContext, GoalValidationError } from './customBuildPlanner/types';

export type BlackForestChokeStatus =
  | {
      readonly kind: 'ok';
      readonly routeId: 'solo_to_enemy_choke';
      readonly tier: DistanceTier;
      readonly canUseMultiSeedTiers: boolean;
      readonly fromZh: string;
      readonly toZh: string;
      readonly walkableTiles: number;
      readonly straightLowerBoundTiles: number;
      readonly detourRatio: number;
      readonly channelCount: number;
      readonly mainChokeWidthTiles: number;
      readonly extraChannelRatio: { readonly count: number; readonly total: number; readonly ratio: number } | null;
      readonly homePondRatio: { readonly count: number; readonly total: number; readonly ratio: number } | null;
      readonly villagerSpeedTilesPerSec: number;
      readonly singleVillagerWalkSec: number;
      readonly observedDirectionsCount: number;
      readonly assumptionZh: string;
    }
  | {
      readonly kind: 'missing_corridor' | 'disconnected_choke';
      readonly headlineZh: '缺少可走林道记录' | '隘口未连通两端';
      readonly badgeZh: '暂不报时';
      readonly straightLowerBoundTiles: number | null;
      readonly detailZh: string;
      readonly singleVillagerWalkSec: null;
    };

function age1CivRows(eco: EcoData, civ: string): EffectRow[] {
  const scope = simScope(eco, [], civ);
  const uniqueMayanTree = hasUniqueMayanTree(eco);
  const uniqueMayanTeam = (eco.civEco.Mayans ?? []).filter((row) => row.source === 'team').length === 1;
  return (eco.civEco[civ] ?? []).filter(
    (r) =>
      r.age === 1 &&
      r.source !== 'team' &&
      !isGsEcoRow(r) &&
      mechanismRowAllowed(r, scope, uniqueMayanTree) &&
      mechanismTeamRowAllowed(r, scope, uniqueMayanTeam) &&
      techAtomicOk(r, scope),
  );
}

/** 从 DE 数据解析黑暗时代村民有效移速（柏柏尔 0.84 格/秒，其余 55 文明与通用 0.8 格/秒）。 */
export function resolveDarkAgeVillagerSpeed(civ: string, eco: EcoData): number {
  const baseSpeed = eco.villager?.speed ?? 0.8;
  if (!Number.isFinite(baseSpeed) || baseSpeed <= 0) return 0;
  if (!civ || civ === 'Generic') return baseSpeed;
  const scope = simScope(eco, [], civ);
  const mechanism = civMechanism(civ);
  const rows = age1CivRows(eco, civ);
  const m = baseMods();
  for (const r of rows) {
    if (!mechanism.deferAgeTechs?.includes(r.tech ?? -1)) {
      applyEffects(
        m,
        r.effects.filter((e) => e.kind !== 'freeTech'),
        rowApplication(civ, r, scope, 'timeline', () => true),
      );
    }
  }
  const speed = baseSpeed * m.speed;
  return Number.isFinite(speed) && speed > 0 ? speed : 0;
}

function fmtTiles1(x: number): string {
  return (Math.round(x * 10) / 10).toFixed(1);
}

/** 黑森林 1v1 林道连通校验与单人步行参照（缺失或断路严格 Fail-Closed 置 singleVillagerWalkSec = null）。 */
export function evaluateBlackForestChoke(
  model: MapPhysicalModel | null,
  civ: string,
  eco: EcoData,
  tier: DistanceTier = 'typical',
): BlackForestChokeStatus {
  const cal = model ? resolveMapCalibrationSummary(model) : null;
  const canUseMultiSeedTiers = Boolean(cal?.canUseMultiSeedTiers);
  const effectiveTier: DistanceTier = canUseMultiSeedTiers ? tier : 'typical';
  const qKey = effectiveTier === 'min' ? 'p10' : effectiveTier === 'max' ? 'p90' : 'p50';
  const route = model ? getSpatialRoute(model, 'solo_to_enemy_choke', 'solo') : undefined;
  const routeEndpointValid =
    !!route &&
    route.fromRole === 'solo' &&
    route.toRole === 'solo' &&
    route.relationKind === 'direct_enemy' &&
    route.endpointKind === 'choke_corridor';

  const rawStraight = routeEndpointValid && route.metric.status === 'known' ? route.metric.range[effectiveTier] : null;
  const straightLowerBoundTiles =
    typeof rawStraight === 'number' && Number.isFinite(rawStraight) && rawStraight > 0
      ? rawStraight
      : null;

  const missingDetail = (straight: number | null) =>
    straight !== null
      ? `没有已确认的替代路线。直线下界 ${fmtTiles1(straight)} 格不能用来报时，仍可核对独立的资源站距。`
      : '没有已确认的替代路线。缺少可走林道记录，暂不报时，仍可核对独立的资源站距。';

  if (!model || !routeEndpointValid || route.metric.status !== 'known') {
    return {
      kind: 'missing_corridor',
      headlineZh: '缺少可走林道记录',
      badgeZh: '暂不报时',
      straightLowerBoundTiles,
      detailZh: missingDetail(straightLowerBoundTiles),
      singleVillagerWalkSec: null,
    };
  }

  const walkableTiles = route.metric.walkableCompanion?.range[effectiveTier];
  if (typeof walkableTiles !== 'number' || !Number.isFinite(walkableTiles) || walkableTiles <= 0) {
    return {
      kind: 'missing_corridor',
      headlineZh: '缺少可走林道记录',
      badgeZh: '暂不报时',
      straightLowerBoundTiles,
      detailZh: missingDetail(straightLowerBoundTiles),
      singleVillagerWalkSec: null,
    };
  }

  const profile = model.chokepointProfile;
  const channelVal = profile?.channelCount[qKey];
  const widthVal = profile?.mainChokeWidthTiles[qKey];
  const connected =
    !!profile &&
    profile.channelCount.min >= 1 &&
    typeof channelVal === 'number' &&
    channelVal >= 1 &&
    profile.mainChokeWidthTiles.min > 0 &&
    typeof widthVal === 'number' &&
    widthVal > 0;
  if (!connected) {
    return {
      kind: 'disconnected_choke',
      headlineZh: '隘口未连通两端',
      badgeZh: '暂不报时',
      straightLowerBoundTiles,
      detailZh: missingDetail(straightLowerBoundTiles),
      singleVillagerWalkSec: null,
    };
  }

  if (straightLowerBoundTiles !== null && walkableTiles < straightLowerBoundTiles - 1e-6) {
    return {
      kind: 'missing_corridor',
      headlineZh: '缺少可走林道记录',
      badgeZh: '暂不报时',
      straightLowerBoundTiles,
      detailZh: missingDetail(straightLowerBoundTiles),
      singleVillagerWalkSec: null,
    };
  }

  const villagerSpeedTilesPerSec = resolveDarkAgeVillagerSpeed(civ, eco);
  if (!Number.isFinite(villagerSpeedTilesPerSec) || villagerSpeedTilesPerSec <= 0) {
    return {
      kind: 'missing_corridor',
      headlineZh: '缺少可走林道记录',
      badgeZh: '暂不报时',
      straightLowerBoundTiles,
      detailZh: missingDetail(straightLowerBoundTiles),
      singleVillagerWalkSec: null,
    };
  }

  const straightVal = straightLowerBoundTiles ?? walkableTiles;
  const detourRatio = straightVal > 0 ? walkableTiles / straightVal : 1;
  const observedDirectionsCount = route.metric.samples?.observedCount ?? 2;

  return {
    kind: 'ok',
    routeId: 'solo_to_enemy_choke',
    tier: effectiveTier,
    canUseMultiSeedTiers,
    fromZh: route.metric.fromZh ?? '己方城镇中心边缘',
    toZh: route.metric.toZh ?? '敌方城镇中心边缘（林道隘口）',
    walkableTiles,
    straightLowerBoundTiles: straightVal,
    detourRatio,
    channelCount: channelVal,
    mainChokeWidthTiles: widthVal,
    extraChannelRatio: profile.extraChannelOccurrenceRatio ?? null,
    homePondRatio: profile.homePondPresenceRatio ?? null,
    villagerSpeedTilesPerSec,
    singleVillagerWalkSec: walkableTiles / villagerSpeedTilesPerSec,
    observedDirectionsCount,
    assumptionZh: '假定林道连通、没有拥堵。隘口宽度不能推断多人通行时间。',
  };
}

interface ResourceNeedHit {
  readonly field: string;
  readonly focusAnchor: NonNullable<GoalValidationError['focusAnchor']>;
}

function findGoalResourceDependency(
  ctx: CustomBuildPlannerContext,
  goal: CustomBuildGoal,
  res: 'Gold' | 'Stone' | 'Wood' | 'Food',
  eco: EcoData,
): ResourceNeedHit | null {
  if (res === 'Gold') {
    if (goal.targetAge >= 3) {
      return { field: 'targetAge', focusAnchor: { section: 'targetAge' } };
    }
    if ((goal.techs?.loom ?? 'dark') !== 'none') {
      return { field: 'techs.loom', focusAnchor: { section: 'techs', entityId: 22 } };
    }
    if (goal.market && goal.market.strategy !== 'none') {
      return { field: 'market', focusAnchor: { section: 'market' } };
    }
  }
  if (res === 'Stone' && goal.market && goal.market.strategy !== 'none') {
    return { field: 'market', focusAnchor: { section: 'market' } };
  }
  for (const [i, row] of (goal.milestoneBuildings ?? []).entries()) {
    if (row.count <= 0) continue;
    const cost = ctx.core.buildingById[row.buildingId]?.cost ?? eco.buildings[row.buildingId]?.cost;
    if ((cost?.[res] ?? 0) > 0) {
      return {
        field: `milestoneBuildings[${i}]`,
        focusAnchor: { section: 'buildings', rowIndex: i, entityId: row.buildingId },
      };
    }
  }
  for (const [i, row] of (goal.steadyProduction ?? []).entries()) {
    if (row.count <= 0) continue;
    const uCost = ctx.core.unitById[row.unitId]?.cost ?? eco.units[row.unitId]?.cost;
    const bCost = ctx.core.buildingById[row.buildingId]?.cost ?? eco.buildings[row.buildingId]?.cost;
    if ((uCost?.[res] ?? 0) > 0 || (bCost?.[res] ?? 0) > 0) {
      return {
        field: `steadyProduction[${i}]`,
        focusAnchor: { section: 'production', rowIndex: i, entityId: row.unitId },
      };
    }
  }
  for (const id of goal.techs?.ecoTechs ?? []) {
    const tCost = ctx.core.techById[id]?.cost ?? eco.techs?.[id]?.cost;
    if ((tCost?.[res] ?? 0) > 0) {
      return { field: 'techs.ecoTechs', focusAnchor: { section: 'techs', entityId: id } };
    }
  }
  return null;
}

const RESOURCE_UNREACHABLE_META: Readonly<
  Record<
    SiteDistanceKey,
    { readonly resKey: 'Wood' | 'Food' | 'Gold' | 'Stone'; readonly headlineZh: string; readonly messageZh: string }
  >
> = {
  gold: {
    resKey: 'Gold',
    headlineZh: '所需金矿不可达',
    messageZh: '目标需要黄金，没有已确认的可达金矿。请修改目标或换图。',
  },
  stone: {
    resKey: 'Stone',
    headlineZh: '所需石矿不可达',
    messageZh: '目标需要石料，没有已确认的可达石矿。请修改目标或换图。',
  },
  wood: {
    resKey: 'Wood',
    headlineZh: '所需林木不可达',
    messageZh: '目标需要木材，没有已确认的可达林木。请修改目标或换图。',
  },
  berries: {
    resKey: 'Food',
    headlineZh: '所需浆果不可达',
    messageZh: '目标需要食物采集依据，没有已确认的可达浆果。请修改目标或换图。',
  },
  boar: {
    resKey: 'Food',
    headlineZh: '所需猎物不可达',
    messageZh: '目标需要食物采集依据，没有已确认的可达野猪。请修改目标或换图。',
  },
};

/** 黑森林 1v1 专属校验：1) 未证实家池阻断水域目标（保留草稿）；2) 所需资源不可达阻断。 */
export function validateBlackForestTrialGoal(
  ctx: CustomBuildPlannerContext,
  goal: CustomBuildGoal,
  model: MapPhysicalModel,
  eco: EcoData,
  tier: DistanceTier = 'typical',
): GoalValidationError[] {
  const errors: GoalValidationError[] = [];

  // 1. 未证实水域阻断（保留用户水域草稿行，给出精准 focusAnchor）
  const waterEvidence = resolveSandboxWaterEvidence(model);
  if (waterEvidence.kind === 'unverified_in_sample') {
    for (const [i, row] of (goal.milestoneBuildings ?? []).entries()) {
      if (row.count > 0 && WATER_BUILDING_IDS.has(row.buildingId)) {
        errors.push({
          code: 'black_forest_unverified_water',
          field: `milestoneBuildings[${i}]`,
          headlineZh: '水域条件未确认',
          messageZh: waterEvidence.reasonZh,
          focusAnchor: { section: 'buildings', rowIndex: i, entityId: row.buildingId },
        });
        return errors;
      }
    }
    for (const [i, row] of (goal.steadyProduction ?? []).entries()) {
      if (row.count > 0 && (WATER_BUILDING_IDS.has(row.buildingId) || row.unitId === FISHING_SHIP_UNIT_ID)) {
        errors.push({
          code: 'black_forest_unverified_water',
          field: `steadyProduction[${i}]`,
          headlineZh: '水域条件未确认',
          messageZh: waterEvidence.reasonZh,
          focusAnchor: { section: 'production', rowIndex: i, entityId: row.unitId },
        });
        return errors;
      }
    }
  }

  // 2. 所需资源不可达阻断（优先检查金矿、石矿、木材）
  const { missingWalkableKeys } = resolveMapSiteDistancesWithBasis(model, tier);
  const missingSet = new Set<SiteDistanceKey>(missingWalkableKeys);
  if (model.zones.inside.gold.clusters.length === 0) missingSet.add('gold');
  if (model.zones.inside.stone.clusters.length === 0) missingSet.add('stone');

  const priorityOrder: readonly SiteDistanceKey[] = ['gold', 'stone', 'wood'];
  for (const key of priorityOrder) {
    if (!missingSet.has(key)) continue;
    const meta = RESOURCE_UNREACHABLE_META[key];
    const hit = findGoalResourceDependency(ctx, goal, meta.resKey, eco);
    if (hit) {
      errors.push({
        code: 'black_forest_unreachable_resource',
        field: hit.field,
        headlineZh: meta.headlineZh,
        messageZh: meta.messageZh,
        focusAnchor: hit.focusAnchor,
      });
      return errors;
    }
  }

  return errors;
}
