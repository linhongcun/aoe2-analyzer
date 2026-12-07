/**
 * 沙盘竞技场 1v1 策略纯领域聚合引擎（issue 1989，零 React 依赖）。
 * 承载 1v1 隔墙建筑射程压制（含 Generic 通用科技与背金动态样本）、侦察摸墙、
 * 前置拍堡/独立拍塔双分支、破墙 5 类 rowKind、中场 5 圣物与帝王切树聚合模型。
 */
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
import { getBuildingFootprint, resolveMapStartingAssets, summarizeZoneResources } from './mapModel';
import type { DistanceMetric, DistanceTier, MapEnemyGoldPosition, MapPhysicalModel, MapStartingAssetSummary, MapZoneResourceSummary } from './mapModelTypes';
import { polishContext, polishStoneGold } from './polishEconomy';
import { prereqChain, toggleSelected } from './prereq';
import type { SandboxStrategyAge } from './sandboxArabiaStrategy';
import {
  applyEnemyGoldposCoverage,
  ARENA_ENEMY_BERRIES_TO_WALL_UNKNOWN,
  ARENA_OVERLAY_BUILDING_IDS,
  fmtArenaDec,
  getEnemyMainGoldRangeBadge,
  getStandardRangeBadge,
  type ArenaForwardTowerDropModel,
  type ArenaOverlayBuildingId,
  type ArenaOverlayBuildingOption,
  type ArenaRangeTargetRow,
  type ArenaRangeTechOption,
  type NormalizedArenaOverlay,
  type SandboxArenaStrategyInput,
  type SandboxArenaStrategyModel,
} from './sandboxArenaStrategyTypes';
import type { Tech, Trees } from './types';

function isArenaBuildingAvailableAt(core: Pick<Core, 'buildingById'>, trees: Trees, buildingId: number, civ: string, age: SandboxStrategyAge): boolean {
  const b = core.buildingById[buildingId];
  if (!b) return false;
  if (civ === 'Generic' || civ === '') return b.civs.length > 1 && b.age <= age;
  return b.civs.includes(civ) && buildingAge(b, civ, trees) <= age;
}

function legalRangeTechsFor(
  analysisCtx: Readonly<Required<MapAnalysisContext>>,
  buildingId: number,
  civ: string,
  age: SandboxStrategyAge,
): ArenaRangeTechOption[] {
  const building = analysisCtx.core.buildingById[buildingId];
  if (!building || !isArenaBuildingAvailableAt(analysisCtx.core, analysisCtx.trees, buildingId, civ, age)) return [];
  const isGeneric = civ === 'Generic' || civ === '';
  if (isGeneric) {
    return genericRangeTechsForBuilding(analysisCtx.simCtx, building, age).map((item) => ({
      tech: item.t,
      rangeDelta: item.ef.reduce((sum, ef) => (ef.s === 'rng' && (!ef.op || ef.op === 'add') ? sum + ef.v : sum), 0),
    }));
  }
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
  return items.map((item) => ({
    tech: item.t,
    rangeDelta: (item.ef ?? []).reduce((sum, ef) => (ef.s === 'rng' && (!ef.op || ef.op === 'add') ? sum + ef.v : sum), 0),
  }));
}

export function toggleRangeTech(
  techId: number,
  currentTechs: readonly number[],
  legalTechs: readonly ArenaRangeTechOption[],
  techById: Record<number, Tech>,
): number[] {
  const available = new Set(legalTechs.map((item) => item.tech.id));
  const next = toggleSelected(techId, new Set(currentTechs), techById, {
    available,
    cascadeChain: true,
    crossUnavailable: true,
    sort: true,
  });
  return [...next].filter((id) => available.has(id)).sort((a, b) => a - b);
}

export function defaultArenaOverlayFor(core: Pick<Core, 'buildingById'>, trees: Trees, civ: string, age: SandboxStrategyAge): ArenaOverlayBuildingId {
  if (age >= 3 && isArenaBuildingAvailableAt(core, trees, 82, civ, age)) return 82;
  if (isArenaBuildingAvailableAt(core, trees, 1665, civ, age)) return 1665;
  return 79;
}

export function normalizeArenaOverlayState(
  analysisCtx: Readonly<Required<MapAnalysisContext>>,
  civ: string,
  age: SandboxStrategyAge,
  requestedBuildingId: ArenaOverlayBuildingId,
  requestedTechIds: readonly number[],
): NormalizedArenaOverlay {
  const { core, trees } = analysisCtx;
  let buildingId: ArenaOverlayBuildingId = requestedBuildingId;
  let autoNormalizeNote: string | null = null;
  if (!isArenaBuildingAvailableAt(core, trees, requestedBuildingId, civ, age)) {
    buildingId = defaultArenaOverlayFor(core, trees, civ, age);
    const fromZh = core.buildingById[requestedBuildingId]?.zh ?? `建筑 ${requestedBuildingId}`;
    const toZh = core.buildingById[buildingId]?.zh ?? `建筑 ${buildingId}`;
    autoNormalizeNote = `叠加建筑已从${fromZh}自动切换为${toZh}。`;
  }
  const legalTechs = legalRangeTechsFor(analysisCtx, buildingId, civ, age);
  const legalSet = new Set(legalTechs.map((item) => item.tech.id));
  const kept = new Set<number>();
  for (const id of requestedTechIds) {
    if (!legalSet.has(id)) continue;
    kept.add(id);
    const tech = core.techById[id];
    if (tech) {
      for (const pre of prereqChain(tech, core.techById)) {
        if (legalSet.has(pre.id)) kept.add(pre.id);
      }
    }
  }
  const techIds = [...kept].sort((a, b) => a - b);
  return { buildingId, techIds, legalTechs, autoNormalizeNote };
}

function buildArenaForwardTowerDrop(params: {
  readonly analysisCtx: Readonly<Required<MapAnalysisContext>>;
  readonly model: MapPhysicalModel;
  readonly civ: string;
  readonly civZh: string;
  readonly age: SandboxStrategyAge;
  readonly tier: DistanceTier;
  readonly builders: number;
  readonly goldpos: MapEnemyGoldPosition;
  readonly rangeTechIds: readonly number[];
  readonly zoneSummary: MapZoneResourceSummary;
  readonly startingAssetsSelf: MapStartingAssetSummary;
}): ArenaForwardTowerDropModel {
  const { analysisCtx, model, civ, civZh, age, tier, builders, goldpos, rangeTechIds, zoneSummary, startingAssetsSelf } = params;
  const buildingId: 79 | 1665 = civ === 'Sicilians' ? 1665 : 79;
  const building = analysisCtx.core.buildingById[buildingId];
  const buildingName = building?.zh ?? (buildingId === 1665 ? '城楼' : '瞭望箭塔');
  const wallThick = model.topology.wallThicknessTiles;

  const forwardTower = calculateForwardDropLedger(analysisCtx, {
    civ,
    age,
    buildingId,
    builders,
    travelDistance: model.distances.ownTcToEnemyWallTiles,
    hasTownCenter: true,
    techIds: [],
    originalTask: 'wood',
    gatherWalkTiles: 3,
    gatherFarmTiles: 0,
    baselineBuilders: 1,
  });

  const legalTowerTechSet = new Set(legalRangeTechsFor(analysisCtx, buildingId, civ, age).map((x) => x.tech.id));
  const towerTechIds = rangeTechIds.filter((id) => legalTowerTechSet.has(id));
  const baseCoverage = evaluateRangeCoverage(analysisCtx, {
    buildingId,
    civ,
    age,
    techIds: towerTechIds,
    targetDistanceInsideWall: model.distances.mainGoldToWallTiles,
    wallThicknessTiles: wallThick,
    wallExternalSetbackTiles: 0,
    buildingFootprint: getBuildingFootprint(model, buildingId),
  });
  const coverage = applyEnemyGoldposCoverage(baseCoverage, goldpos);

  const insideStoneRaw = zoneSummary.inside.stone.nominalAmount;
  const insideStoneCap = Number.isFinite(insideStoneRaw) && insideStoneRaw > 0 ? insideStoneRaw : null;
  const effectiveStone = forwardTower.effectiveBuildingCost?.Stone ?? null;
  const stoneShare = effectiveStone !== null && insideStoneCap !== null ? effectiveStone / insideStoneCap : null;
  const baseStone = forwardTower.baseBuildingCost?.Stone ?? building?.cost.Stone ?? (buildingId === 1665 ? 175 : 125);
  const baseBt = building?.bt ?? (buildingId === 1665 ? 125 : 80);
  const genericBuildSec = (3 * baseBt) / (builders + 2);
  const genericSpeed = ECO.villager.speed;

  const civHighlights: string[] = [];
  if (buildingId === 1665) {
    civHighlights.push('西西里不可建瞭望箭塔，前置拍塔由城楼（1665）承接，封建时代即可部署并训练萨金特卫兵。');
  }
  if (forwardTower.buildSeconds !== null && forwardTower.buildSeconds < genericBuildSec - 0.1) {
    const fasterPct = Math.round((1 - forwardTower.buildSeconds / genericBuildSec) * 100);
    civHighlights.push(
      `${civZh} ${builders} 民施工需 ${fmtArenaDec(forwardTower.buildSeconds, 2)} 秒（较通用基准 ${fmtArenaDec(genericBuildSec, 1)} 秒快约 ${fasterPct}%）。`,
    );
  }
  if (forwardTower.villagerSpeed !== null && forwardTower.villagerSpeed > genericSpeed + 1e-4) {
    const travelSec = forwardTower.travelSeconds?.[tier];
    const distTiles = model.distances.ownTcToEnemyWallTiles.status === 'known' ? model.distances.ownTcToEnemyWallTiles.range[tier] : null;
    const genericTravel = distTiles !== null ? distTiles / genericSpeed : null;
    const travelNote =
      travelSec != null && genericTravel !== null ? `，当前档位行军 ${fmtArenaDec(travelSec, 1)} 秒（通用 ${fmtArenaDec(genericTravel, 1)} 秒）` : '';
    civHighlights.push(`${civZh}村民移速 ${fmtArenaDec(forwardTower.villagerSpeed, 2)} 格/秒（通用 ${fmtArenaDec(genericSpeed, 2)} 格/秒）${travelNote}。`);
  }
  if (effectiveStone !== null && effectiveStone < baseStone - 0.1) {
    const shareText = stoneShare !== null ? `，占墙内名义主石 ${fmtArenaDec(stoneShare * 100, 1)}%` : '';
    civHighlights.push(`${civZh}${buildingName}石料降至 ${fmtArenaDec(effectiveStone, 1)} 石（通用 ${fmtArenaDec(baseStone, 0)} 石${shareText}）。`);
  }
  const startStoneDelta = startingAssetsSelf.startingResourceDeltas.stone;
  if (startStoneDelta > 0) civHighlights.push(`${civZh}开局自带 +${fmtArenaDec(startStoneDelta, 0)} 石料，减少前置拍塔集石量。`);
  if (civ === 'Poles') {
    const pCtx = polishContext(ECO as unknown as EcoData);
    const ratioPct = polishStoneGold(pCtx, 'stone', 100);
    if (ratioPct > 0) {
      const stoneNeed = effectiveStone ?? baseStone;
      civHighlights.push(
        `${civZh}采石按 ${fmtArenaDec(ratioPct, 1)}% 副产黄金（采满 ${fmtArenaDec(stoneNeed, 0)} 石约副产 ${Math.round(polishStoneGold(pCtx, 'stone', stoneNeed))} 金），不含于黄金矿源消耗。`,
      );
    }
  }

  return {
    buildingId,
    buildingName,
    goldpos,
    backGoldRef: model.backGoldReference ?? null,
    coverage,
    forwardTower,
    insideStoneCap,
    stoneShare,
    civHighlights,
    constructionLink: buildSafeConstructionLink(forwardTower),
    boundaries: [
      '模型仅计贴敌前墙边缘射程、单程行军与标准施工工期；未建模敌方农夫反拍、反塔、地形卡位与林线阻挡。',
      '施工计算器链接按 11 键协议复算到场施工段与停采成本，不接收地图参数；行军时间、隔墙射程与内石占比留在上方卡片核对。',
    ],
  };
}

export function buildSandboxArenaStrategyModel(input: SandboxArenaStrategyInput): SandboxArenaStrategyModel {
  const { model, core, trees, tier, age, anchor, goldpos, builders, relics, relicMinutes, relicData, relicStatus } = input;
  const isGeneric = input.civ === 'Generic' || input.civ === '';
  const civ = isGeneric ? 'Generic' : input.civ;
  const civZh = isGeneric ? '通用文明' : (civByEn(civ)?.zh ?? civ);
  const oppCiv = input.oppCiv && civByEn(input.oppCiv) ? input.oppCiv : '';
  const oppCivZh = oppCiv ? (civByEn(oppCiv)?.zh ?? oppCiv) : '通用对手';
  const analysisCtx = input.analysisCtx ?? createMapAnalysisContext(core, trees);
  const wallThick = model.topology.wallThicknessTiles;

  const startingAssetsSelf = resolveMapStartingAssets(model, civ, { core, trees });
  const startingAssetsOpp = oppCiv ? resolveMapStartingAssets(model, oppCiv, { core, trees }) : null;
  const zoneSummary = summarizeZoneResources(model, { civ: isGeneric ? undefined : civ, herd: input.herd ?? 'sheep' });
  const normalizedOverlay = normalizeArenaOverlayState(analysisCtx, civ, age, input.overlayBuildingId, input.rangeTechIds);

  const overlayBuildingOptions: ArenaOverlayBuildingOption[] = ARENA_OVERLAY_BUILDING_IDS.map((bid) => {
    const b = core.buildingById[bid] ?? null;
    const available = isArenaBuildingAvailableAt(core, trees, bid, civ, age);
    let disabledReason: string | null = null;
    if (!available) {
      if (bid === 82 && age < 3) disabledReason = '城堡时代解锁';
      else if (bid === 79 && civ === 'Sicilians') disabledReason = '西西里不可建';
      else if (bid === 1665) disabledReason = '仅西西里可用';
      else disabledReason = '当前不可建';
    }
    return { buildingId: bid, building: b, nameZh: b?.zh ?? `建筑 ${bid}`, available, disabledReason };
  });

  const evalCoverage = (buildingId: number, metric: DistanceMetric, wallTiles: number, techIds: readonly number[]) =>
    evaluateRangeCoverage(analysisCtx, {
      buildingId,
      civ,
      age,
      techIds,
      targetDistanceInsideWall: metric,
      wallThicknessTiles: wallTiles,
      wallExternalSetbackTiles: 0,
      buildingFootprint: getBuildingFootprint(model, buildingId),
    });

  const goldTiles = model.zones.inside.gold.clusters[0]?.tiles ?? 7;
  const stoneTiles = model.zones.inside.stone.clusters[0]?.tiles ?? 5;
  const bid = normalizedOverlay.buildingId;
  const activeTechs = normalizedOverlay.techIds;

  const rangeTargets: ArenaRangeTargetRow[] =
    anchor === 'enemy_outside_wall'
      ? (() => {
          const goldRes = applyEnemyGoldposCoverage(evalCoverage(bid, model.distances.mainGoldToWallTiles, wallThick, activeTechs), goldpos);
          const tcRes = evalCoverage(bid, model.distances.tcToFrontWallTiles, wallThick, activeTechs);
          const stoneRes = evalCoverage(bid, model.distances.mainStoneToWallTiles, wallThick, activeTechs);
          const berryRes = evalCoverage(bid, ARENA_ENEMY_BERRIES_TO_WALL_UNKNOWN, wallThick, activeTechs);
          return [
            {
              id: 'enemyGold',
              label: `敌墙内主金（${goldTiles} 块）`,
              crossesWall: true,
              isEnemyMainGold: true,
              result: goldRes,
              badge: getEnemyMainGoldRangeBadge(goldRes.status, goldpos),
            },
            { id: 'enemyTc', label: '敌方城镇中心', crossesWall: true, isEnemyMainGold: false, result: tcRes, badge: getStandardRangeBadge(tcRes.status) },
            {
              id: 'enemyStone',
              label: `敌墙内主石（${stoneTiles} 块）`,
              crossesWall: true,
              isEnemyMainGold: false,
              result: stoneRes,
              badge: getStandardRangeBadge(stoneRes.status),
            },
            {
              id: 'enemyBerries',
              label: '敌方浆果丛（6 丛）',
              crossesWall: true,
              isEnemyMainGold: false,
              result: berryRes,
              badge: getStandardRangeBadge(berryRes.status),
            },
          ];
        })()
      : (() => {
          const ownGoldRes = evalCoverage(bid, model.distances.mainGoldToWallTiles, 0, activeTechs);
          const ownStoneRes = evalCoverage(bid, model.distances.mainStoneToWallTiles, 0, activeTechs);
          const wsRes = evalCoverage(bid, model.distances.forwardWorkshopToEnemyWallTiles, wallThick, activeTechs);
          const relicRes = evalCoverage(bid, model.distances.ownGateToRelicNearestTiles, wallThick, activeTechs);
          return [
            {
              id: 'ownGoldDef',
              label: `己方墙内主金保护（${goldTiles} 块）`,
              crossesWall: false,
              isEnemyMainGold: false,
              result: ownGoldRes,
              badge: getStandardRangeBadge(ownGoldRes.status),
            },
            {
              id: 'ownStoneDef',
              label: `己方墙内主石保护（${stoneTiles} 块）`,
              crossesWall: false,
              isEnemyMainGold: false,
              result: ownStoneRes,
              badge: getStandardRangeBadge(ownStoneRes.status),
            },
            {
              id: 'forwardWorkshop',
              label: '我方前墙外缘推进区',
              crossesWall: true,
              isEnemyMainGold: false,
              result: wsRes,
              badge: getStandardRangeBadge(wsRes.status),
            },
            {
              id: 'nearestRelic',
              label: '中场最近圣物压制',
              crossesWall: true,
              isEnemyMainGold: false,
              result: relicRes,
              badge: getStandardRangeBadge(relicRes.status),
            },
          ];
        })();

  const activeOverlayRange = rangeTargets.find((r) => r.result.effectiveRange !== null)?.result.effectiveRange ?? null;
  const legalCastleTechSet = new Set(legalRangeTechsFor(analysisCtx, 82, civ, age).map((x) => x.tech.id));
  const castleOffenseMainGoldCoverage = applyEnemyGoldposCoverage(
    evalCoverage(
      82,
      model.distances.mainGoldToWallTiles,
      wallThick,
      activeTechs.filter((id) => legalCastleTechSet.has(id)),
    ),
    goldpos,
  );
  const forwardCastleDrop = calculateForwardDropLedger(analysisCtx, {
    civ,
    age,
    buildingId: 82,
    builders,
    travelDistance: model.distances.ownTcToEnemyWallTiles,
    hasTownCenter: true,
    techIds: [],
    originalTask: 'wood',
    gatherWalkTiles: 3,
    gatherFarmTiles: 0,
    baselineBuilders: 1,
  });

  const breachCommon = {
    attackerCiv: civ,
    attackerAge: age,
    defenderCiv: oppCiv,
    defenderAge: age,
    count: 2,
    travelDistance: model.distances.forwardWorkshopToEnemyWallTiles,
  } as const;
  const breachWall = evaluateBreachOptions(analysisCtx, { ...breachCommon, targetBuildingId: 117 });
  const breachGate = evaluateBreachOptions(analysisCtx, { ...breachCommon, targetBuildingId: 487 });

  let relicControl: RelicControlLedgerResult | null = null;
  let relicEscortNearest: TravelTimeResult | null = null;
  let relicEscortFarthest: TravelTimeResult | null = null;
  if (relicData) {
    relicControl = calculateRelicControlLedger(analysisCtx, {
      relicData,
      civ,
      age,
      opponentCiv: oppCiv,
      relicCount: relics,
      holdMinutes: relicMinutes,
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
        outbound: { unitId: escortId, civ, age, distance: model.distances.ownGateToRelicNearestTiles },
      });
      relicEscortFarthest = calculateTravelTime(analysisCtx, {
        mode: 'one_way',
        outbound: { unitId: escortId, civ, age, distance: model.distances.ownGateToRelicFarthestTiles },
      });
    }
  }

  const tactics = buildMapArenaTacticsModel({
    model,
    analysisCtx,
    civ,
    opp: oppCiv,
    age,
    seed: tier,
    builders,
    relics,
    rmin: relicMinutes,
    goldpos,
    castleOffenseMainGoldCoverage,
    forwardDrop: forwardCastleDrop,
    breachWall,
    breachGate,
    relicControl,
    relicEscortNearest,
    relicEscortFarthest,
    zoneSummary,
    startingAssetsSelf,
    relicStatus,
  });

  const towerDrop = buildArenaForwardTowerDrop({
    analysisCtx,
    model,
    civ,
    civZh,
    age,
    tier,
    builders,
    goldpos,
    rangeTechIds: activeTechs,
    zoneSummary,
    startingAssetsSelf,
  });

  return {
    civ,
    civZh,
    isGeneric,
    oppCiv,
    oppCivZh,
    tier,
    age,
    physicalHref: buildPureMapModelHref(model.mapId, tier, input.herd),
    normalizedOverlay,
    overlayBuildingOptions,
    activeOverlayRange,
    rangeTargets,
    backGoldRef: model.backGoldReference ?? null,
    scoutActive: calculateScoutWallReachTime(analysisCtx, model, { civ, age }),
    scoutGateOnly: calculateScoutWallReachTime(analysisCtx, model, {
      civ,
      age,
      distanceOverride: model.distances.ownGateToEnemyGateOnlyTiles,
    }),
    scoutDark: calculateScoutWallReachTime(analysisCtx, model, { civ, age: 1 }),
    startingAssetsSelf,
    startingAssetsOpp,
    zoneSummary,
    tactics,
    towerDrop,
  };
}
