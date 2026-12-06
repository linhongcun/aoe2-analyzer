/**
 * 1v1 地图物理工作台纯视图模型适配器（issue 1867，零 React，可直接 Vitest 单测）。
 * 100% 消费 issue 1866 公开入口，不自造游戏数值或物理距离，严守三工具深链与 440/280 降级红线。
 */
import { civByEn, type Core } from '../../data';
import { buildingAge, militaryTechAge } from '../../domain/availabilityAge';
import { buildingSimTechs } from '../../domain/buildingSim';
import {
  calculateForwardDropLedger,
  calculateRelicControlLedger,
  calculateScoutWallReachTime,
  calculateSpatialRouteTravelTime,
  calculateTravelTime,
  createMapAnalysisContext,
  evaluateBreachOptions,
  evaluateRangeCoverage,
  type MapAnalysisContext,
  type RangeCoverageResult,
  type RelicControlLedgerResult,
  type SpatialRouteTravelTimeResult,
} from '../../domain/mapAnalysis';
import { getBuildingFootprint, resolveMapStartingAssets, summarizeZoneResources, type MapPhysicalModel } from '../../domain/mapModel';
import { getSpatialRoute } from '../../domain/mapSpatial';
import { prereqChain, toggleSelected } from '../../domain/prereq';
import type { RelicIncomeData } from '../../domain/relicIncome';
import type { SimContext } from '../../domain/simulator';
import type { Tech, Trees } from '../../domain/types';
import { defaultOverlayFor } from './mapAnalysisParams';
import type { MapAnalysisAge, MapAnalysisState, MapOverlayBuilding, MapRangeTargetRow, MapWorkbenchDerived } from './mapWorkbenchContract';
import { applyEnemyGoldposCoverage } from './mapWorkbenchGoldpos';

export {
  buildSafeConstructionLink,
  buildSafeRelicLink,
  buildSafeSiegeLink,
  buildWorkbenchHeaderCopy,
  costsDiffer,
  dedupeDefenderCaveats,
  formatCostCompact,
  formatNumber,
  formatSeedLabel,
  formatSignedTiles,
  getProvenanceBadgeMeta,
  hasPendingCalibration,
  selectDisplayBreachRows,
  type BreachDisplayRow,
  type DedupedDefenderCaveat,
  type ProvenanceBadgeMeta,
  type WorkbenchHeaderCopy,
} from './mapWorkbenchFormat';

export interface RangeTechOption {
  readonly tech: Tech;
  readonly rangeDelta: number;
}

export interface CivSpecialNotice {
  readonly id: string;
  readonly tone: 'warn' | 'info';
  readonly text: string;
}

export function isBuildingAvailableAt(core: Pick<Core, 'buildingById'>, trees: Trees, buildingId: number, civ: string, age: MapAnalysisAge): boolean {
  const b = core.buildingById[buildingId];
  if (!b || !b.civs.includes(civ)) return false;
  return buildingAge(b, civ, trees) <= age;
}

/**
 * 动态读取指定建筑在当前 (civ, age) 的合法射程科技，严格按：
 * 通用科技（type !== 'UniqueTech'）在前、独科在后，同组按 age 升序、id 升序。
 */
export function legalRangeTechsFor(
  analysisCtx: Readonly<Required<MapAnalysisContext>>,
  buildingId: number,
  civ: string,
  age: MapAnalysisAge,
): RangeTechOption[] {
  const building = analysisCtx.core.buildingById[buildingId];
  if (!building || !isBuildingAvailableAt(analysisCtx.core, analysisCtx.trees, buildingId, civ, age)) return [];
  const items = buildingSimTechs(analysisCtx.simCtx, building, civ).filter(
    (item) => Boolean(item.ef?.some((e) => e.s === 'rng')) && militaryTechAge(civ, item.t.id, item.t.age) <= age,
  );
  items.sort((a, b) => {
    const aUnique = a.t.type === 'UniqueTech' ? 1 : 0;
    const bUnique = b.t.type === 'UniqueTech' ? 1 : 0;
    if (aUnique !== bUnique) return aUnique - bUnique;
    const aAge = militaryTechAge(civ, a.t.id, a.t.age);
    const bAge = militaryTechAge(civ, b.t.id, b.t.age);
    if (aAge !== bAge) return aAge - bAge;
    return a.t.id - b.t.id;
  });
  return items.map((item) => {
    const delta = (item.ef ?? []).reduce((sum, ef) => (ef.s === 'rng' && (!ef.op || ef.op === 'add') ? sum + ef.v : sum), 0);
    return { tech: item.t, rangeDelta: delta };
  });
}

/** 复用 prereq.ts 的 toggleSelected：勾选自动补前置，取消级联移除后继 */
export function toggleRangeTech(
  techId: number,
  currentRtech: readonly number[],
  legalTechs: readonly RangeTechOption[],
  techById: Record<number, Tech>,
): number[] {
  const available = new Set(legalTechs.map((item) => item.tech.id));
  const next = toggleSelected(techId, new Set(currentRtech), techById, {
    available,
    cascadeChain: true,
    crossUnavailable: true,
    sort: true,
  });
  return [...next].filter((id) => available.has(id)).sort((a, b) => a - b);
}

export interface NormalizedWorkbenchState {
  readonly state: MapAnalysisState;
  readonly notices: readonly string[];
  readonly statusNotice: string;
}

/** 用真实 core/trees 原子完成叠加建筑合法化、射程科技过滤与前置链补齐；开放图短接零提示 */
export function normalizeStateWithCore(
  rawState: MapAnalysisState,
  core: Core,
  trees: Trees,
  simCtx?: SimContext,
  options?: { readonly isOpenMap?: boolean },
): NormalizedWorkbenchState {
  if (options?.isOpenMap) {
    return {
      state: { ...rawState, overlay: 'none', rtech: [], goldpos: 'unknown' },
      notices: [],
      statusNotice: '',
    };
  }
  const ctx: Required<MapAnalysisContext> = simCtx ? { core, trees, simCtx } : createMapAnalysisContext(core, trees);
  const notices: string[] = [];
  let overlay: MapOverlayBuilding = rawState.overlay;
  if (overlay !== 'none') {
    const bid = Number(overlay);
    if (!isBuildingAvailableAt(core, trees, bid, rawState.civ, rawState.age)) {
      const def = defaultOverlayFor(rawState.civ, rawState.age);
      const nextOverlay: MapOverlayBuilding = isBuildingAvailableAt(core, trees, Number(def), rawState.civ, rawState.age)
        ? def
        : isBuildingAvailableAt(core, trees, 82, rawState.civ, rawState.age)
          ? '82'
          : isBuildingAvailableAt(core, trees, 1665, rawState.civ, rawState.age)
            ? '1665'
            : isBuildingAvailableAt(core, trees, 79, rawState.civ, rawState.age)
              ? '79'
              : 'none';
      const fromName = core.buildingById[bid]?.zh ?? overlay;
      const toName = nextOverlay === 'none' ? '关闭叠加' : (core.buildingById[Number(nextOverlay)]?.zh ?? nextOverlay);
      notices.push(`叠加建筑已从${fromName}切换为${toName}`);
      overlay = nextOverlay;
    }
  }
  let rtech: number[] = [];
  if (overlay !== 'none') {
    const legal = legalRangeTechsFor(ctx, Number(overlay), rawState.civ, rawState.age);
    const legalSet = new Set(legal.map((item) => item.tech.id));
    const kept = new Set<number>();
    const dropped: number[] = [];
    for (const id of rawState.rtech) {
      if (!legalSet.has(id)) {
        dropped.push(id);
        continue;
      }
      kept.add(id);
      const tech = core.techById[id];
      if (tech) {
        for (const pre of prereqChain(tech, core.techById)) {
          if (legalSet.has(pre.id)) kept.add(pre.id);
        }
      }
    }
    if (dropped.length > 0) {
      const names = dropped.map((id) => core.techById[id]?.zh ?? String(id));
      notices.push(`已自动移除不可用射程科技（${names.join('、')}）`);
    }
    rtech = [...kept].sort((a, b) => a - b);
  }
  const state: MapAnalysisState = { ...rawState, overlay, rtech };
  return { state, notices, statusNotice: notices.join('；') };
}

function summarizeStartingDelta(
  civZh: string,
  roleLabel: string,
  assets: MapWorkbenchDerived['startingAssetsSelf'],
  model: MapPhysicalModel,
  core: Core,
): string | null {
  const notes: string[] = [];
  if (assets.startingVillagers !== model.startingAssets.baseVillagerCount) notes.push(`开局 ${assets.startingVillagers} 名村民`);
  const deltas: string[] = [];
  const d = assets.startingResourceDeltas;
  if (d.food !== 0) deltas.push(`食物 ${d.food > 0 ? `+${d.food}` : d.food}`);
  if (d.wood !== 0) deltas.push(`木材 ${d.wood > 0 ? `+${d.wood}` : d.wood}`);
  if (d.gold !== 0) deltas.push(`黄金 ${d.gold > 0 ? `+${d.gold}` : d.gold}`);
  if (d.stone !== 0) deltas.push(`石料 ${d.stone > 0 ? `+${d.stone}` : d.stone}`);
  if (deltas.length) notes.push(`初始资源 ${deltas.join('、')}`);
  if (assets.noHousesRequired) notes.push('免建房屋');
  if (assets.startingScoutUnitId !== null && assets.startingScoutUnitId !== 448) {
    const scoutZh = core.unitById[assets.startingScoutUnitId]?.zh ?? String(assets.startingScoutUnitId);
    notes.push(`初始侦察为${scoutZh}`);
  }
  return notes.length ? `${roleLabel}${civZh}开局差异：${notes.join('，')}。` : null;
}

export interface OpenMapBaseDerived {
  readonly startingAssetsSelf: MapWorkbenchDerived['startingAssetsSelf'];
  readonly startingAssetsOpp: MapWorkbenchDerived['startingAssetsOpp'];
  readonly zoneSummary: MapWorkbenchDerived['zoneSummary'];
}

/** 开放图轻量底座派生（Issue 1958）：仅计算双方开局实体与三区资源账，跳过闭图 4 类重计算 */
export function buildOpenMapBaseDerived(input: {
  readonly model: MapPhysicalModel;
  readonly state: MapAnalysisState;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
}): OpenMapBaseDerived {
  const { model, state, analysisCtx } = input;
  const { core, trees } = analysisCtx;
  return {
    startingAssetsSelf: resolveMapStartingAssets(model, state.civ, { core, trees }),
    startingAssetsOpp: resolveMapStartingAssets(model, state.opp, { core, trees }),
    zoneSummary: summarizeZoneResources(model, { civ: state.civ, herd: state.herd }),
  };
}

export function buildCivSpecialNotes(
  model: MapPhysicalModel,
  state: MapAnalysisState,
  derived: Pick<MapWorkbenchDerived, 'startingAssetsSelf' | 'startingAssetsOpp'> & { readonly breachWall?: MapWorkbenchDerived['breachWall'] },
  core: Core,
): readonly CivSpecialNotice[] {
  const notices: CivSpecialNotice[] = [];
  const selfZh = civByEn(state.civ)?.zh ?? state.civ;
  const oppZh = civByEn(state.opp)?.zh ?? state.opp;
  if (derived.startingAssetsSelf.barriers.presetVsBuildCaveat) {
    const extra =
      state.age === 2 && Boolean(derived.breachWall?.some((r) => r.unitId === 1258 && r.breachStatus === 'supported'))
        ? '封建时代提前解锁攻城锤（1258）。'
        : '';
    notices.push({ id: 'self-barrier', tone: 'warn', text: `我方${selfZh}特例：${derived.startingAssetsSelf.barriers.presetVsBuildCaveat}${extra}` });
  }
  if (derived.startingAssetsOpp.barriers.presetVsBuildCaveat && state.opp !== state.civ) {
    notices.push({ id: 'opp-barrier', tone: 'warn', text: `对手${oppZh}特例：${derived.startingAssetsOpp.barriers.presetVsBuildCaveat}` });
  }
  if (model.topology.enclosedKind !== 'open' && core.buildingById[1665]?.civs.includes(state.civ) && !core.buildingById[79]?.civs.includes(state.civ)) {
    notices.push({ id: 'self-donjon', tone: 'info', text: `我方${selfZh}特例：不可建造瞭望箭塔（79），改用城楼（1665，封建自动赋予 8 格射程）。` });
  }
  const selfStart = summarizeStartingDelta(selfZh, '我方', derived.startingAssetsSelf, model, core);
  if (selfStart) notices.push({ id: 'self-start', tone: 'info', text: selfStart });
  if (state.opp !== state.civ) {
    const oppStart = summarizeStartingDelta(oppZh, '对手', derived.startingAssetsOpp, model, core);
    if (oppStart) notices.push({ id: 'opp-start', tone: 'info', text: oppStart });
  }
  return notices;
}

export function buildMapWorkbenchViewModel(input: {
  readonly model: MapPhysicalModel;
  readonly state: MapAnalysisState;
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly relicData: RelicIncomeData | null;
}): MapWorkbenchDerived {
  const { model, state, analysisCtx, relicData } = input;
  const { core, trees } = analysisCtx;
  const startingAssetsSelf = resolveMapStartingAssets(model, state.civ, { core, trees });
  const startingAssetsOpp = resolveMapStartingAssets(model, state.opp, { core, trees });
  const zoneSummary = summarizeZoneResources(model, { civ: state.civ, herd: state.herd });
  const effectiveForwardBuildingId = Number(state.overlay === 'none' ? defaultOverlayFor(state.civ, state.age) : state.overlay) as 82 | 79 | 1665;
  const wallThick = model.topology.wallThicknessTiles;
  const goldTiles = model.zones.inside.gold.clusters[0]?.tiles ?? 7;
  const stoneTiles = model.zones.inside.stone.clusters[0]?.tiles ?? 5;

  const evalCoverage = (
    buildingId: number,
    targetMetric: MapPhysicalModel['distances']['mainGoldToWallTiles'],
    wallThicknessTiles: number,
    techIds: readonly number[],
  ) =>
    evaluateRangeCoverage(analysisCtx, {
      buildingId,
      civ: state.civ,
      age: state.age,
      techIds,
      targetDistanceInsideWall: targetMetric,
      wallThicknessTiles,
      wallExternalSetbackTiles: 0,
      buildingFootprint: getBuildingFootprint(model, buildingId),
    });

  const nearestRelicMetric =
    state.size !== '1v1' && state.role === 'pocket'
      ? (getSpatialRoute(model, 'pocket_to_relic_nearest', 'pocket')?.metric ?? model.distances.ownGateToRelicNearestTiles)
      : model.distances.ownGateToRelicNearestTiles;

  let activeOverlayRange: number | null = null;
  let legalRangeTechIds: readonly number[] = [];
  let rangeTargets: MapRangeTargetRow[] = [];
  if (state.overlay !== 'none' && model.topology.enclosedKind !== 'open') {
    const bid = Number(state.overlay);
    legalRangeTechIds = legalRangeTechsFor(analysisCtx, bid, state.civ, state.age).map((x) => x.tech.id);
    rangeTargets =
      state.pos === 'offense'
        ? [
            {
              id: 'mainGold',
              label: `敌墙内主金（${goldTiles} 块）`,
              crossesWall: true,
              result: applyEnemyGoldposCoverage(evalCoverage(bid, model.distances.mainGoldToWallTiles, wallThick, state.rtech), state.goldpos),
            },
            {
              id: 'mainStone',
              label: `敌墙内主石（${stoneTiles} 块）`,
              crossesWall: true,
              result: evalCoverage(bid, model.distances.mainStoneToWallTiles, wallThick, state.rtech),
            },
            { id: 'tc', label: '敌方城镇中心（TC）', crossesWall: true, result: evalCoverage(bid, model.distances.tcToFrontWallTiles, wallThick, state.rtech) },
            {
              id: 'backForest',
              label: '背靠树林切树深度（待采样）',
              crossesWall: true,
              result: evalCoverage(bid, model.topology.backForestCutDepthTiles, wallThick, state.rtech),
            },
          ]
        : [
            {
              id: 'ownGoldDef',
              label: `我方主金（${goldTiles} 块）`,
              crossesWall: false,
              result: evalCoverage(bid, model.distances.mainGoldToWallTiles, 0, state.rtech),
            },
            {
              id: 'ownStoneDef',
              label: `我方主石（${stoneTiles} 块）`,
              crossesWall: false,
              result: evalCoverage(bid, model.distances.mainStoneToWallTiles, 0, state.rtech),
            },
            {
              id: 'forwardWorkshop',
              label: '敌前线攻城武器厂',
              crossesWall: true,
              result: evalCoverage(bid, model.distances.forwardWorkshopToEnemyWallTiles, wallThick, state.rtech),
            },
            {
              id: 'nearestRelic',
              label: '最近中场圣物',
              crossesWall: true,
              result: evalCoverage(bid, nearestRelicMetric, wallThick, state.rtech),
            },
          ];
    activeOverlayRange = rangeTargets[0]?.result.effectiveRange ?? null;
  }

  const castleOffenseMainGoldCoverage: RangeCoverageResult = applyEnemyGoldposCoverage(
    evalCoverage(82, model.distances.mainGoldToWallTiles, wallThick, state.rtech),
    state.goldpos,
  );
  const forwardDrop = calculateForwardDropLedger(analysisCtx, {
    civ: state.civ,
    age: state.age,
    buildingId: effectiveForwardBuildingId,
    builders: state.builders,
    travelDistance: model.distances.ownTcToEnemyWallTiles,
    hasTownCenter: true,
    techIds: [],
    originalTask: 'wood',
    gatherWalkTiles: 3,
    gatherFarmTiles: 0,
    baselineBuilders: 1,
  });
  const breachWall = evaluateBreachOptions(analysisCtx, {
    attackerCiv: state.civ,
    attackerAge: state.age,
    defenderCiv: state.opp,
    defenderAge: state.age,
    targetBuildingId: 117,
    count: 2,
    travelDistance: model.distances.forwardWorkshopToEnemyWallTiles,
  });
  const breachGate = evaluateBreachOptions(analysisCtx, {
    attackerCiv: state.civ,
    attackerAge: state.age,
    defenderCiv: state.opp,
    defenderAge: state.age,
    targetBuildingId: 487,
    count: 2,
    travelDistance: model.distances.forwardWorkshopToEnemyWallTiles,
  });

  let relicControl: RelicControlLedgerResult | null = null;
  let relicEscortNearest = null;
  let relicEscortFarthest = null;
  const shouldCompute1v1RelicLedger = state.size === '1v1' && model.topology.enclosedKind !== 'open';
  if (relicData && shouldCompute1v1RelicLedger) {
    relicControl = calculateRelicControlLedger(analysisCtx, {
      relicData,
      civ: state.civ,
      age: state.age,
      opponentCiv: state.opp,
      relicCount: state.relics,
      holdMinutes: state.rmin,
      grandTrunkRoad: false,
      atheism: 'none',
      distances: {
        outboundToRelic: model.distances.ownGateToRelicMedianTiles,
        returnToMonastery: model.distances.ownGateToRelicMedianTiles,
        escortToRelic: model.distances.ownGateToRelicMedianTiles,
      },
    });
    const escortId = relicControl.collection.escortUnit.unitId;
    if (escortId !== null) {
      relicEscortNearest = calculateTravelTime(analysisCtx, {
        mode: 'one_way',
        outbound: { unitId: escortId, civ: state.civ, age: state.age, distance: model.distances.ownGateToRelicNearestTiles },
      });
      relicEscortFarthest = calculateTravelTime(analysisCtx, {
        mode: 'one_way',
        outbound: { unitId: escortId, civ: state.civ, age: state.age, distance: model.distances.ownGateToRelicFarthestTiles },
      });
    }
  }

  let spatialRouteTravel: SpatialRouteTravelTimeResult | null = null;
  if (state.size !== '1v1' && state.route !== null && startingAssetsSelf.startingScoutUnitId !== null) {
    spatialRouteTravel = calculateSpatialRouteTravelTime(analysisCtx, model, {
      routeId: state.route,
      role: state.role,
      unitId: startingAssetsSelf.startingScoutUnitId,
      civ: state.civ,
      age: state.age,
      mode: 'one_way',
    });
  }

  return {
    startingAssetsSelf,
    startingAssetsOpp,
    zoneSummary,
    effectiveForwardBuildingId,
    activeOverlayRange,
    legalRangeTechIds,
    rangeTargets,
    castleOffenseMainGoldCoverage,
    forwardDrop,
    breachWall,
    breachGate,
    relicControl,
    relicEscortNearest,
    relicEscortFarthest,
    scoutActive: calculateScoutWallReachTime(analysisCtx, model, { civ: state.civ, age: state.age }),
    scoutGateOnly: calculateScoutWallReachTime(analysisCtx, model, {
      civ: state.civ,
      age: state.age,
      distanceOverride: model.distances.ownGateToEnemyGateOnlyTiles,
    }),
    scoutDark: calculateScoutWallReachTime(analysisCtx, model, { civ: state.civ, age: 1 }),
    spatialRouteTravel,
  };
}
