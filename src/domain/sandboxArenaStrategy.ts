/** 沙盘竞技场 1v1 策略纯领域聚合引擎（零 React 依赖）。 */
import { civByEn, type Core } from '../data';
import { ECO } from '../data/eco';
import { buildingAge, militaryTechAge } from './availabilityAge';
import { buildingSimTechs } from './buildingSim';
import { buildPureMapModelHref } from './buildMapEnv';
import type { EcoData } from './buildSim';
import { evaluateBreachOptions, evaluateRangeCoverage, genericRangeTechsForBuilding } from './mapAnalysisCombat';
import { buildSafeConstructionLink } from './mapAnalysisDisplay';
import { calculateForwardDropLedger, calculateRelicControlLedger } from './mapAnalysisEco';
import { calculateScoutWallReachTime, calculateTravelTime, createMapAnalysisContext } from './mapAnalysisTravel';
import type { MapAnalysisContext, RelicControlLedgerResult, TravelTimeResult } from './mapAnalysisTypes';
import { buildMapArenaTacticsModel } from './mapArenaTactics';
import { resolveBackGoldUnavailableReason, resolveMapCalibrationSummary } from './mapCalibrationSummary';
import { getBuildingFootprint, resolveMapStartingAssets, summarizeZoneResources } from './mapModel';
import type { DistanceMetric, DistanceTier, MapEnemyGoldPosition, MapPhysicalModel, MapStartingAssetSummary, MapZoneResourceSummary } from './mapModelTypes';
import { polishContext, polishStoneGold } from './polishEconomy';
import { prereqChain, toggleSelected } from './prereq';
import type { SandboxStrategyAge } from './sandboxArabiaStrategy';
import {
  applyEnemyGoldposCoverage, ARENA_ENEMY_BERRIES_TO_WALL_UNKNOWN, ARENA_OVERLAY_BUILDING_IDS, extractBackGoldDistribution,
  fmtArenaDec, getEnemyMainGoldRangeBadge, getStandardRangeBadge, type ArenaForwardTowerDropModel, type ArenaOverlayBuildingId,
  type ArenaOverlayBuildingOption, type ArenaRangeTargetRow, type ArenaRangeTechOption, type NormalizedArenaOverlay,
  type SandboxArenaStrategyInput, type SandboxArenaStrategyModel,
} from './sandboxArenaStrategyTypes';
import { civZhOf } from './shared/formatNumbers';
import type { Tech, Trees } from './types';

function isArenaBuildingAvailableAt(core: Pick<Core, 'buildingById'>, trees: Trees, buildingId: number, civ: string, age: SandboxStrategyAge): boolean {
  const b = core.buildingById[buildingId];
  if (!b) return false;
  return civ === 'Generic' || civ === '' ? b.civs.length > 1 && b.age <= age : b.civs.includes(civ) && buildingAge(b, civ, trees) <= age;
}

const sumRangeDelta = (ef: readonly { s: string; op?: string; v: number }[] | null | undefined) =>
  (ef ?? []).reduce((sum, e) => (e.s === 'rng' && (!e.op || e.op === 'add') ? sum + e.v : sum), 0);

function legalRangeTechsFor(analysisCtx: Readonly<Required<MapAnalysisContext>>, buildingId: number, civ: string, age: SandboxStrategyAge): ArenaRangeTechOption[] {
  const building = analysisCtx.core.buildingById[buildingId];
  if (!building || !isArenaBuildingAvailableAt(analysisCtx.core, analysisCtx.trees, buildingId, civ, age)) return [];
  if (civ === 'Generic' || civ === '') {
    return genericRangeTechsForBuilding(analysisCtx.simCtx, building, age).map((item) => ({ tech: item.t, rangeDelta: sumRangeDelta(item.ef) }));
  }
  const items = buildingSimTechs(analysisCtx.simCtx, building, civ)
    .filter((item) => Boolean(item.ef?.some((e) => e.s === 'rng')) && militaryTechAge(civ, item.t.id, item.t.age) <= age)
    .sort((a, b) =>
      (a.t.type === 'UniqueTech' ? 1 : 0) - (b.t.type === 'UniqueTech' ? 1 : 0) ||
      militaryTechAge(civ, a.t.id, a.t.age) - militaryTechAge(civ, b.t.id, b.t.age) || a.t.id - b.t.id,
    );
  return items.map((item) => ({ tech: item.t, rangeDelta: sumRangeDelta(item.ef) }));
}

export function toggleRangeTech(techId: number, currentTechs: readonly number[], legalTechs: readonly ArenaRangeTechOption[], techById: Record<number, Tech>): number[] {
  const available = new Set(legalTechs.map((i) => i.tech.id));
  const next = toggleSelected(techId, new Set(currentTechs), techById, { available, cascadeChain: true, crossUnavailable: true, sort: true });
  return [...next].filter((id) => available.has(id)).sort((a, b) => a - b);
}

export function defaultArenaOverlayFor(core: Pick<Core, 'buildingById'>, trees: Trees, civ: string, age: SandboxStrategyAge): ArenaOverlayBuildingId {
  if (age >= 3 && isArenaBuildingAvailableAt(core, trees, 82, civ, age)) return 82;
  return isArenaBuildingAvailableAt(core, trees, 1665, civ, age) ? 1665 : 79;
}

export function normalizeArenaOverlayState(
  analysisCtx: Readonly<Required<MapAnalysisContext>>, civ: string, age: SandboxStrategyAge,
  requestedBuildingId: ArenaOverlayBuildingId, requestedTechIds: readonly number[],
): NormalizedArenaOverlay {
  const { core, trees } = analysisCtx;
  let buildingId: ArenaOverlayBuildingId = requestedBuildingId, autoNormalizeNote: string | null = null;
  if (!isArenaBuildingAvailableAt(core, trees, requestedBuildingId, civ, age)) {
    buildingId = defaultArenaOverlayFor(core, trees, civ, age);
    autoNormalizeNote = `叠加建筑已从${core.buildingById[requestedBuildingId]?.zh ?? `建筑 ${requestedBuildingId}`}自动切换为${core.buildingById[buildingId]?.zh ?? `建筑 ${buildingId}`}。`;
  }
  const legalTechs = legalRangeTechsFor(analysisCtx, buildingId, civ, age);
  const legalSet = new Set(legalTechs.map((i) => i.tech.id)), kept = new Set<number>();
  for (const id of requestedTechIds) {
    if (!legalSet.has(id)) continue;
    kept.add(id);
    const tech = core.techById[id];
    if (tech) for (const pre of prereqChain(tech, core.techById)) if (legalSet.has(pre.id)) kept.add(pre.id);
  }
  return { buildingId, techIds: [...kept].sort((a, b) => a - b), legalTechs, autoNormalizeNote };
}

function buildArenaForwardTowerDrop(params: {
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>; readonly model: MapPhysicalModel; readonly civ: string; readonly civZh: string;
  readonly age: SandboxStrategyAge; readonly tier: DistanceTier; readonly builders: number; readonly goldpos: MapEnemyGoldPosition;
  readonly backGoldReason: string; readonly rangeTechIds: readonly number[]; readonly zoneSummary: MapZoneResourceSummary; readonly startingAssetsSelf: MapStartingAssetSummary;
}): ArenaForwardTowerDropModel {
  const { analysisCtx, model, civ, civZh, age, tier, builders, goldpos, backGoldReason, rangeTechIds, zoneSummary, startingAssetsSelf } = params;
  const buildingId: 79 | 1665 = civ === 'Sicilians' ? 1665 : 79;
  const building = analysisCtx.core.buildingById[buildingId], buildingName = building?.zh ?? (buildingId === 1665 ? '城楼' : '瞭望箭塔');
  const forwardTower = calculateForwardDropLedger(analysisCtx, {
    civ, age, buildingId, builders, travelDistance: model.distances.ownTcToEnemyWallTiles, hasTownCenter: true, techIds: [], originalTask: 'wood', gatherWalkTiles: 3, gatherFarmTiles: 0, baselineBuilders: 1,
  });
  const legalTowerTechSet = new Set(legalRangeTechsFor(analysisCtx, buildingId, civ, age).map((x) => x.tech.id));
  const coverage = applyEnemyGoldposCoverage(evaluateRangeCoverage(analysisCtx, {
    buildingId, civ, age, techIds: rangeTechIds.filter((id) => legalTowerTechSet.has(id)),
    targetDistanceInsideWall: model.distances.mainGoldToWallTiles, wallThicknessTiles: model.topology.wallThicknessTiles,
    wallExternalSetbackTiles: 0, buildingFootprint: getBuildingFootprint(model, buildingId),
  }), goldpos, backGoldReason);

  const insideStoneRaw = zoneSummary.inside.stone.nominalAmount;
  const insideStoneCap = Number.isFinite(insideStoneRaw) && insideStoneRaw > 0 ? insideStoneRaw : null;
  const effectiveStone = forwardTower.effectiveBuildingCost?.Stone ?? null;
  const stoneShare = effectiveStone !== null && insideStoneCap !== null ? effectiveStone / insideStoneCap : null;
  const baseStone = forwardTower.baseBuildingCost?.Stone ?? building?.cost.Stone ?? (buildingId === 1665 ? 175 : 125);
  const genericBuildSec = (3 * (building?.bt ?? (buildingId === 1665 ? 125 : 80))) / (builders + 2);
  const genericSpeed = ECO.villager.speed;

  const civHighlights: string[] = [];
  if (buildingId === 1665) civHighlights.push('西西里不可建瞭望箭塔，前置拍塔由城楼（1665）承接，封建时代即可部署并训练萨金特卫兵。');
  if (forwardTower.buildSeconds !== null && forwardTower.buildSeconds < genericBuildSec - 0.1) {
    civHighlights.push(`${civZh} ${builders} 民施工需 ${fmtArenaDec(forwardTower.buildSeconds, 2)} 秒（较通用基准 ${fmtArenaDec(genericBuildSec, 1)} 秒快约 ${Math.round((1 - forwardTower.buildSeconds / genericBuildSec) * 100)}%）。`);
  }
  if (forwardTower.villagerSpeed !== null && forwardTower.villagerSpeed > genericSpeed + 1e-4) {
    const travelSec = forwardTower.travelSeconds?.[tier];
    const distTiles = model.distances.ownTcToEnemyWallTiles.status === 'known' ? model.distances.ownTcToEnemyWallTiles.range[tier] : null;
    const travelNote = travelSec != null && distTiles !== null ? `，当前档位行军 ${fmtArenaDec(travelSec, 1)} 秒（通用 ${fmtArenaDec(distTiles / genericSpeed, 1)} 秒）` : '';
    civHighlights.push(`${civZh}村民移速 ${fmtArenaDec(forwardTower.villagerSpeed, 2)} 格/秒（通用 ${fmtArenaDec(genericSpeed, 2)} 格/秒）${travelNote}。`);
  }
  if (effectiveStone !== null && effectiveStone < baseStone - 0.1) {
    civHighlights.push(`${civZh}${buildingName}石料降至 ${fmtArenaDec(effectiveStone, 1)} 石（通用 ${fmtArenaDec(baseStone, 0)} 石${stoneShare !== null ? `，占墙内名义主石 ${fmtArenaDec(stoneShare * 100, 1)}%` : ''}）。`);
  }
  const startStoneDelta = startingAssetsSelf.startingResourceDeltas.stone;
  if (startStoneDelta > 0) civHighlights.push(`${civZh}开局自带 +${fmtArenaDec(startStoneDelta, 0)} 石料，减少前置拍塔集石量。`);
  if (civ === 'Poles') {
    const pCtx = polishContext(ECO as unknown as EcoData), ratioPct = polishStoneGold(pCtx, 'stone', 100);
    if (ratioPct > 0) {
      const stoneNeed = effectiveStone ?? baseStone;
      civHighlights.push(`${civZh}采石按 ${fmtArenaDec(ratioPct, 1)}% 副产黄金（采满 ${fmtArenaDec(stoneNeed, 0)} 石约副产 ${Math.round(polishStoneGold(pCtx, 'stone', stoneNeed))} 金），不含于黄金矿源消耗。`);
    }
  }
  return {
    buildingId, buildingName, goldpos, backGoldRef: model.backGoldReference ?? null, coverage, forwardTower,
    insideStoneCap, stoneShare, civHighlights, constructionLink: buildSafeConstructionLink(forwardTower),
    boundaries: [
      '模型仅计贴敌前墙边缘射程、单程行军与标准施工工期；未建模敌方农夫反拍、反塔、地形卡位与林线阻挡。',
      '施工计算器链接按 11 键协议复算到场施工段与停采成本，不接收地图参数；行军时间、隔墙射程与内石占比留在上方卡片核对。',
    ],
  };
}

export function buildSandboxArenaStrategyModel(input: SandboxArenaStrategyInput): SandboxArenaStrategyModel {
  const { model, core, trees, tier, age, anchor, goldpos, builders, relics, relicMinutes, relicData, relicStatus } = input;
  const isGeneric = input.civ === 'Generic' || input.civ === '', civ = isGeneric ? 'Generic' : input.civ;
  const civZh = isGeneric ? '通用文明' : civZhOf(civ);
  const oppCiv = input.oppCiv && civByEn(input.oppCiv) ? input.oppCiv : '', oppCivZh = oppCiv ? civZhOf(oppCiv) : '通用对手';
  const analysisCtx = input.analysisCtx ?? createMapAnalysisContext(core, trees), wallThick = model.topology.wallThicknessTiles;
  const calibration = resolveMapCalibrationSummary(model), backGoldReason = resolveBackGoldUnavailableReason(model);

  const startingAssetsSelf = resolveMapStartingAssets(model, civ, { core, trees });
  const startingAssetsOpp = oppCiv ? resolveMapStartingAssets(model, oppCiv, { core, trees }) : null;
  const zoneSummary = summarizeZoneResources(model, { civ: isGeneric ? undefined : civ, herd: input.herd ?? 'sheep' });
  const normalizedOverlay = normalizeArenaOverlayState(analysisCtx, civ, age, input.overlayBuildingId, input.rangeTechIds);

  const overlayBuildingOptions: ArenaOverlayBuildingOption[] = ARENA_OVERLAY_BUILDING_IDS.map((bid) => {
    const b = core.buildingById[bid] ?? null, available = isArenaBuildingAvailableAt(core, trees, bid, civ, age);
    const disabledReason = available ? null : bid === 82 && age < 3 ? '城堡时代解锁' : bid === 79 && civ === 'Sicilians' ? '西西里不可建' : bid === 1665 ? '仅西西里可用' : '当前不可建';
    return { buildingId: bid, building: b, nameZh: b?.zh ?? `建筑 ${bid}`, available, disabledReason };
  });

  const evalCoverage = (buildingId: number, metric: DistanceMetric, wallTiles: number, techIds: readonly number[]) =>
    evaluateRangeCoverage(analysisCtx, { buildingId, civ, age, techIds, targetDistanceInsideWall: metric, wallThicknessTiles: wallTiles, wallExternalSetbackTiles: 0, buildingFootprint: getBuildingFootprint(model, buildingId) });

  const goldTiles = model.zones.inside.gold.clusters[0]?.tiles ?? 7, stoneTiles = model.zones.inside.stone.clusters[0]?.tiles ?? 5;
  const { buildingId: bid, techIds: activeTechs } = normalizedOverlay;
  const makeTarget = (id: string, label: string, metric: DistanceMetric, crossesWall: boolean, isEnemyMainGold = false): ArenaRangeTargetRow => {
    const raw = evalCoverage(bid, metric, crossesWall ? wallThick : 0, activeTechs);
    const result = isEnemyMainGold ? applyEnemyGoldposCoverage(raw, goldpos, backGoldReason) : raw;
    return { id, label, crossesWall, isEnemyMainGold, result, badge: isEnemyMainGold ? getEnemyMainGoldRangeBadge(result.status, goldpos) : getStandardRangeBadge(result.status) };
  };

  const rangeTargets: ArenaRangeTargetRow[] = anchor === 'enemy_outside_wall'
    ? [
        makeTarget('enemyGold', `敌墙内主金（${goldTiles} 块）`, model.distances.mainGoldToWallTiles, true, true),
        makeTarget('enemyTc', '敌方城镇中心', model.distances.tcToFrontWallTiles, true),
        makeTarget('enemyStone', `敌墙内主石（${stoneTiles} 块）`, model.distances.mainStoneToWallTiles, true),
        makeTarget('enemyBerries', '敌方浆果丛（6 丛）', ARENA_ENEMY_BERRIES_TO_WALL_UNKNOWN, true),
      ]
    : [
        makeTarget('ownGoldDef', `己方墙内主金保护（${goldTiles} 块）`, model.distances.mainGoldToWallTiles, false),
        makeTarget('ownStoneDef', `己方墙内主石保护（${stoneTiles} 块）`, model.distances.mainStoneToWallTiles, false),
        makeTarget('forwardWorkshop', '我方前墙外缘推进区', model.distances.forwardWorkshopToEnemyWallTiles, true),
        makeTarget('nearestRelic', '中场最近圣物压制', model.distances.ownGateToRelicNearestTiles, true),
      ];

  const legalCastleTechSet = new Set(legalRangeTechsFor(analysisCtx, 82, civ, age).map((x) => x.tech.id));
  const castleOffenseMainGoldCoverage = applyEnemyGoldposCoverage(evalCoverage(82, model.distances.mainGoldToWallTiles, wallThick, activeTechs.filter((id) => legalCastleTechSet.has(id))), goldpos, backGoldReason);
  const forwardCastleDrop = calculateForwardDropLedger(analysisCtx, { civ, age, buildingId: 82, builders, travelDistance: model.distances.ownTcToEnemyWallTiles, hasTownCenter: true, techIds: [], originalTask: 'wood', gatherWalkTiles: 3, gatherFarmTiles: 0, baselineBuilders: 1 });
  const breachCommon = { attackerCiv: civ, attackerAge: age, defenderCiv: oppCiv, defenderAge: age, count: 2, travelDistance: model.distances.forwardWorkshopToEnemyWallTiles } as const;
  const breachWall = evaluateBreachOptions(analysisCtx, { ...breachCommon, targetBuildingId: 117 });
  const breachGate = evaluateBreachOptions(analysisCtx, { ...breachCommon, targetBuildingId: 487 });

  let relicControl: RelicControlLedgerResult | null = null, relicEscortNearest: TravelTimeResult | null = null, relicEscortFarthest: TravelTimeResult | null = null;
  if (relicData) {
    const med = model.distances.ownGateToRelicMedianTiles;
    relicControl = calculateRelicControlLedger(analysisCtx, { relicData, civ, age, opponentCiv: oppCiv, relicCount: relics, holdMinutes: relicMinutes, grandTrunkRoad: false, atheism: 'none', distances: { outboundToRelic: med, returnToMonastery: med, escortToRelic: med } });
    const escortId = relicControl.collection.escortUnit.unitId;
    if (escortId !== null) {
      relicEscortNearest = calculateTravelTime(analysisCtx, { mode: 'one_way', outbound: { unitId: escortId, civ, age, distance: model.distances.ownGateToRelicNearestTiles } });
      relicEscortFarthest = calculateTravelTime(analysisCtx, { mode: 'one_way', outbound: { unitId: escortId, civ, age, distance: model.distances.ownGateToRelicFarthestTiles } });
    }
  }

  return {
    civ, civZh, isGeneric, oppCiv, oppCivZh, tier, age, physicalHref: buildPureMapModelHref(model.mapId, tier, input.herd),
    calibration, backGoldDistribution: extractBackGoldDistribution(model, calibration), normalizedOverlay, overlayBuildingOptions,
    activeOverlayRange: rangeTargets.find((r) => r.result.effectiveRange !== null)?.result.effectiveRange ?? null,
    rangeTargets, backGoldRef: model.backGoldReference ?? null,
    scoutActive: calculateScoutWallReachTime(analysisCtx, model, { civ, age }),
    scoutGateOnly: calculateScoutWallReachTime(analysisCtx, model, { civ, age, distanceOverride: model.distances.ownGateToEnemyGateOnlyTiles }),
    scoutDark: calculateScoutWallReachTime(analysisCtx, model, { civ, age: 1 }),
    startingAssetsSelf, startingAssetsOpp, zoneSummary,
    tactics: buildMapArenaTacticsModel({ model, analysisCtx, civ, opp: oppCiv, age, seed: tier, builders, relics, rmin: relicMinutes, goldpos, castleOffenseMainGoldCoverage, forwardDrop: forwardCastleDrop, breachWall, breachGate, relicControl, relicEscortNearest, relicEscortFarthest, zoneSummary, startingAssetsSelf, relicStatus }),
    towerDrop: buildArenaForwardTowerDrop({ analysisCtx, model, civ, civZh, age, tier, builders, goldpos, backGoldReason, rangeTechIds: activeTechs, zoneSummary, startingAssetsSelf }),
  };
}
