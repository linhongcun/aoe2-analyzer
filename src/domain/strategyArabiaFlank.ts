/**
 * 阿拉伯边路步弓体系与封建压制纯领域计算引擎（issue 2673）。
 * 严禁修改 production.ts / realCost.ts，严禁导入 React、features、sim2d 或 mapModels JSON。
 */
import type { Core } from '../data';
import { ECO } from '../data/eco';
import { evaluateArmyCost } from './armyCost';
import { discountedCost } from './costDiscount';
import { evaluateFarmFoodForKnown } from './foodAmountFacts';
import { khitanPastureFoodForAge, readKhitanPastureSpec } from './khitanPasture';
import type { MapMatchSize, MapPhysicalModel, TileRange } from './mapModelTypes';
import { calculateTravelTime, createMapAnalysisContext } from './mapTravelCore';
import { calculateProduction, freeProductionTechs, type ProductionConfig, type ProductionResult } from './production';
import { quoteSimTechPrice } from './simResearchCost';
import { makeSimContext, simulate } from './simulator';
import { buildStrategyMapsLink, buildStrategyProductionMultiLink, buildStrategySandboxHref, type StrategyLinkResult } from './strategyDeepLinks';
import { findSpatialRouteMetric, readKnownWalkableMetric, techUsableInAge, toWalkableOnlyDistance, unitUsableInAge } from './strategyMatrixHelpers';
import type { StrategyAge } from './strategyRoute';
import type { Cost, Trees } from './types';
import { unitCost } from './unitCost';
import {
  normalizeFlankAge,
  type ArabiaFlankState,
  type FlankAge,
  type FlankDistanceTier,
} from './strategyArabiaFlankCodec';
import type {
  ArabiaFlankComputation,
  FlankFarmReseedInfo,
  FlankMapMetrics,
  FlankMythRow,
  FlankOneTimeItem,
  FlankUnitPanel,
  FlankVolleyRow,
} from './strategyArabiaFlankTypes';

export * from './strategyArabiaFlankCodec';
export * from './strategyArabiaFlankTypes';

export const FLANK_ARCHER_ID = 4;
export const FLANK_XBOW_ID = 24;
export const FLANK_ARBALEST_ID = 492;
export const FLANK_RANGE_BUILDING_ID = 87;
export const FLANK_TC_BUILDING_ID = 109;
export const FLANK_VILLAGER_ID = 83;
export const FLANK_XBOW_UPGRADE_TECH_ID = 100;
export const FLANK_FARM_BUILDING_ID = 50;

export const sumCost = (c: Cost | null | undefined): number =>
  (c?.Food ?? 0) + (c?.Wood ?? 0) + (c?.Gold ?? 0) + (c?.Stone ?? 0);

function roundCostVal(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function addCostInto(target: Cost, src: Cost | null | undefined): void {
  if (!src) return;
  for (const k of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const v = src[k] ?? 0;
    if (v > 0) target[k] = roundCostVal((target[k] ?? 0) + v);
  }
}

export function effectiveFarmWoodCost(core: Core, civ: string, age: StrategyAge): number | null {
  const farm = core.buildingById[FLANK_FARM_BUILDING_ID];
  if (!farm) return null;
  const w = discountedCost(farm, civ, age).cost.Wood ?? farm.cost.Wood;
  return typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : null;
}

export function evaluateFlankFarmReseed(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
  foodSpendPerMin: number,
  knownEcoTechIds: ReadonlySet<number>,
): FlankFarmReseedInfo {
  if (civ === 'Khitans') {
    const spec = readKhitanPastureSpec(ECO);
    const ageFood = khitanPastureFoodForAge(age, ECO);
    if (!spec || ageFood === null || !Number.isFinite(ageFood) || ageFood <= 0) {
      return { status: 'unknown', farmWoodCost: null, foodPerFarm: null, woodPerMin: null, pendingReason: '缺少有效牧场数据。', khitan: null };
    }
    const woodPerMin = foodSpendPerMin <= 0 ? 0 : (foodSpendPerMin * spec.woodCost) / ageFood;
    return {
      status: 'khitan',
      farmWoodCost: spec.woodCost,
      foodPerFarm: ageFood,
      woodPerMin,
      pendingReason: null,
      khitan: {
        woodCost: spec.woodCost,
        currentFood: ageFood,
        ageFoodRef: spec.ageFood,
        steadyRateClosed: true,
      },
    };
  }
  const farmWood = effectiveFarmWoodCost(core, civ, age);
  const ff = evaluateFarmFoodForKnown({ core, trees }, civ, knownEcoTechIds);
  if (ff.status === 'pending') {
    return { status: 'pending', farmWoodCost: farmWood, foodPerFarm: null, woodPerMin: null, pendingReason: ff.pendingReason ?? '农田实收待核实。', khitan: null };
  }
  if (farmWood === null || ff.value === null || !Number.isFinite(ff.value) || ff.value <= 0) {
    return { status: 'unknown', farmWoodCost: farmWood, foodPerFarm: ff.value, woodPerMin: null, pendingReason: ff.pendingReason ?? '缺少农田储量或造价数据。', khitan: null };
  }
  if (foodSpendPerMin <= 0) {
    return { status: 'zero', farmWoodCost: farmWood, foodPerFarm: ff.value, woodPerMin: 0, pendingReason: null, khitan: null };
  }
  return {
    status: 'ok',
    farmWoodCost: farmWood,
    foodPerFarm: ff.value,
    woodPerMin: (foodSpendPerMin * farmWood) / ff.value,
    pendingReason: null,
    khitan: null,
  };
}

function resolveTierTiles(range: TileRange, tier: FlankDistanceTier): number {
  if (tier === 'p10') return range.min;
  if (tier === 'p90') return range.max;
  return range.typical;
}

function buildProductionConfig(
  core: Core,
  trees: Trees,
  civ: string,
  age: FlankAge,
  rows: ProductionConfig['rows'],
  ecoTechs: readonly number[],
  stc: number,
  withSupply: boolean,
): ProductionConfig {
  const usableEco = ecoTechs.filter((id) => techUsableInAge(core, trees, civ, id, age));
  const free = freeProductionTechs({ core, trees }, { civ, age });
  const merged = [...new Set([...usableEco, ...free])].sort((a, b) => a - b);
  return {
    civ,
    age,
    walk: 3,
    farm: 1,
    techs: merged,
    rows,
    ...(civ === 'Saxons' && stc > 0 ? { saxonTcCastles: stc } : {}),
    ...(withSupply ? { supply: { enabled: true, relics: '0', atheism: false, ships: '0', fishSource: 'shore', fishWalk: 3, fishTechs: [], foodTask: 'farm', mahayana: false } } : {}),
  };
}

function quoteXbowUpgrade(core: Core, trees: Trees, civ: string): ArabiaFlankComputation['xbowUpgradeQuote'] {
  const baseUnit = core.unitById[FLANK_XBOW_ID];
  const baseCost: Cost = { ...(baseUnit?.up?.[0] ?? { Food: 175, Gold: 100 }) };
  if (!unitUsableInAge(core, trees, civ, FLANK_XBOW_ID, 3)) {
    return { applicable: false, cost: null, baseCost, discounted: false, unavailableReason: '本文明无弩手升级。' };
  }
  const res = evaluateArmyCost({ core, trees }, {
    civ,
    age: '3',
    rows: [{ unit: FLANK_XBOW_ID, qty: '1' }],
    done: [],
    targets: [],
  });
  const entry = res.ledger.find((e) => e.id === FLANK_XBOW_UPGRADE_TECH_ID);
  if (!entry || entry.cost === null) {
    return { applicable: true, cost: baseCost, baseCost, discounted: false, unavailableReason: entry?.reason ?? null };
  }
  const cleanCost: Cost = {};
  addCostInto(cleanCost, entry.cost);
  const diff = (['Food', 'Wood', 'Gold', 'Stone'] as const).some((k) => Math.abs((cleanCost[k] ?? 0) - (baseCost[k] ?? 0)) > 1e-6);
  return { applicable: true, cost: cleanCost, baseCost, discounted: diff, unavailableReason: null };
}

function computeVolleyRows(
  atk: number,
  rof: number,
  attackDelaySec: number,
  projectileSpeed: number,
  vilHp: number,
  vilPa: number,
  counts: readonly number[],
): { rows: FlankVolleyRow[]; plainOneShot: number } {
  const dmg = Math.max(1, atk - vilPa);
  const arrowsNeeded = Math.ceil(vilHp / dmg);
  const flightTimeSec = projectileSpeed > 0 ? 5 / projectileSpeed : 0;
  const expected80TwoVolleyCount = Math.ceil(arrowsNeeded / (2 * 0.8));
  const rows: FlankVolleyRow[] = counts.map((count) => {
    const volleys = Math.ceil(arrowsNeeded / count);
    const timeSec = (volleys - 1) * rof + attackDelaySec;
    return { count, volleys, timeSec, flightTimeSec, damagePerArrow: dmg, arrowsNeeded, expected80TwoVolleyCount };
  });
  return { rows, plainOneShot: Math.ceil(25 / Math.max(1, atk)) };
}

function buildFlankMapMetrics(
  core: Core,
  trees: Trees,
  civ: string,
  fAge: FlankAge,
  size: MapMatchSize,
  model: MapPhysicalModel | null,
  dtier: FlankDistanceTier,
  spd: number,
): FlankMapMetrics {
  const routeId = size === '1v1' ? 'solo_to_enemy_tc' : 'flank_to_direct_enemy_tc';
  const routeLabel = size === '1v1' ? '敌我城中心距' : '边家接敌路线';
  const rawMetric = size === '1v1' ? model?.distances.ownTcToEnemyTcTiles : findSpatialRouteMetric(model, 'flank_to_direct_enemy_tc');
  const walkable = readKnownWalkableMetric(rawMetric);
  const routeRange = walkable?.range ?? null;
  const selectedTiles = routeRange ? resolveTierTiles(routeRange, dtier) : null;

  let gameSec: number | null = null;
  let realSec: number | null = null;
  const walkOnly = toWalkableOnlyDistance(rawMetric);
  if (walkOnly && spd > 0) {
    const tr = calculateTravelTime(createMapAnalysisContext(core, trees), {
      mode: 'one_way',
      outbound: {
        unitId: FLANK_ARCHER_ID,
        civ,
        age: fAge,
        techIds: [],
        distance: walkOnly,
        effectiveSpeedOverride: spd,
      },
    });
    if (tr.gameSeconds) {
      gameSec = dtier === 'p10' ? tr.gameSeconds.min : dtier === 'p90' ? tr.gameSeconds.max : tr.gameSeconds.typical;
    }
    if (tr.realSeconds) {
      realSec = dtier === 'p10' ? tr.realSeconds.min : dtier === 'p90' ? tr.realSeconds.max : tr.realSeconds.typical;
    }
  }

  const isTeamFlank = size === '3v3' || size === '4v4';
  const ges = model?.goldExposureStats;
  const flankGes = isTeamFlank ? ges?.roleBreakdown?.flank : undefined;
  const goldForwardRatio = flankGes?.sectorRatios.forward ?? ges?.sectorRatios.forward ?? null;
  const goldForwardIsFlank = Boolean(flankGes?.sectorRatios.forward !== undefined);

  const ep = model?.elevationProfile;
  const flankEp = isTeamFlank ? ep?.roleBreakdown?.flank : undefined;
  const goldLowerRatio = flankEp?.mainGoldElevationContrast?.lowerRatio ?? ep?.mainGoldElevationContrast?.lowerRatio ?? null;
  const goldLowerIsFlank = Boolean(flankEp?.mainGoldElevationContrast?.lowerRatio !== undefined);

  const flankSites = isTeamFlank ? model?.roleSiteDistances?.flank : undefined;
  const siteGoldTiles = readKnownWalkableMetric(flankSites?.siteGoldFromTcTiles ?? model?.distances.siteGoldFromTcTiles)?.range.typical ?? null;
  const siteWoodTiles = readKnownWalkableMetric(flankSites?.siteWoodFromTcTiles ?? model?.distances.siteWoodFromTcTiles)?.range.typical ?? null;
  const g2gAllTiles = readKnownWalkableMetric(model?.distances.mainGoldToSecondaryGoldTiles)?.range.typical ?? null;
  const g2gFlankTiles = readKnownWalkableMetric(flankSites?.mainGoldToSecondaryGoldTiles)?.range.typical ?? null;

  const openArc = model?.opennessProfile?.maxContiguousOpenArcDeg;
  const shelter = model?.opennessProfile?.blockedSectorRatio;

  return {
    routeId,
    routeLabel,
    routeRange,
    selectedTiles,
    gameSec,
    realSec,
    marchMissingReason: model && !routeRange ? '缺少可通行接敌路线，暂不计算行军秒数。' : null,
    openArcP50: openArc?.p50 ?? null,
    openArcP10: openArc?.p10 ?? null,
    openArcP90: openArc?.p90 ?? null,
    blockedRatioP50: shelter?.p50 ?? null,
    goldForwardRatio,
    goldForwardIsFlank,
    goldLowerRatio,
    goldLowerIsFlank,
    siteGoldTiles,
    siteWoodTiles,
    g2gTiles: g2gFlankTiles ?? g2gAllTiles,
    g2gAllTiles,
    g2gIsFlank: g2gFlankTiles !== null,
  };
}

export function computeArabiaFlank(
  state: ArabiaFlankState,
  civ: string,
  age: StrategyAge,
  size: MapMatchSize,
  model: MapPhysicalModel | null,
  core: Core,
  trees: Trees,
): ArabiaFlankComputation {
  const fAge = normalizeFlankAge(age);
  const hasXbow = unitUsableInAge(core, trees, civ, FLANK_XBOW_ID, 3);
  const effectiveUnitId = fAge === 3 && hasXbow ? FLANK_XBOW_ID : FLANK_ARCHER_ID;
  const isFallbackArcher = fAge === 3 && !hasXbow;
  const missingPaddedArmor = !techUsableInAge(core, trees, civ, 212, 3);

  const unit = core.unitById[effectiveUnitId]!;
  const simCtx = makeSimContext(core.techs, trees);
  const combatSet = new Set(state.ctech.filter((id) => techUsableInAge(core, trees, civ, id, fAge)));
  const sim = simulate(simCtx, unit, civ, fAge, combatSet, new Set());
  const vilSim = simulate(simCtx, core.unitById[FLANK_VILLAGER_ID]!, 'Chinese', 1, new Set([22]), new Set());

  const rangeRow = unitCost(unit, civ, fAge, []);
  const unitEffCost = { ...rangeRow.cost };
  if (civ === 'Saxons' && state.stc > 0) {
    const mult = Math.max(0.8, 1 - 0.05 * Math.min(4, state.stc));
    for (const k of ['Wood', 'Gold'] as const) {
      if ((unitEffCost[k] ?? 0) > 0) unitEffCost[k] = Math.round(unitEffCost[k]! * mult);
    }
  }
  const prodRangesOnlyCfg = buildProductionConfig(core, trees, civ, fAge, [{ unit: effectiveUnitId, building: FLANK_RANGE_BUILDING_ID, count: String(state.ranges) }], state.etech, state.stc, false);
  const prodWithTcCfg = buildProductionConfig(core, trees, civ, fAge, [{ unit: effectiveUnitId, building: FLANK_RANGE_BUILDING_ID, count: String(state.ranges) }, { unit: FLANK_VILLAGER_ID, building: FLANK_TC_BUILDING_ID, count: '1' }], state.etech, state.stc, false);
  const prodRangesOnly = calculateProduction({ core, trees }, prodRangesOnlyCfg);
  const prodWithTc = calculateProduction({ core, trees }, prodWithTcCfg);
  const activeProd = state.tc ? prodWithTc : prodRangesOnly;
  const activeLine = activeProd.lines.find((l) => l.unit.id === effectiveUnitId);

  const volleyCounts = fAge === 3 && hasXbow ? [4, 8] : [6, 7, 14];
  const { rows: volleyVsLoomVil, plainOneShot } = computeVolleyRows(
    sim.atk,
    sim.rof,
    unit.attackDelaySeconds ?? 0.35,
    unit.projectileSpeed ?? 7,
    vilSim.hp,
    vilSim.pa,
    volleyCounts,
  );
  const panelCost = activeLine?.cost ?? unitEffCost;
  const costTotal = sumCost(panelCost);
  const rawExactSum = civ === 'Saxons' && state.stc > 0
    ? roundCostVal(sumCost(rangeRow.cost) * Math.max(0.8, 1 - 0.05 * Math.min(4, state.stc)))
    : undefined;
  const exactCostTotal = rawExactSum !== undefined && Math.abs(rawExactSum - costTotal) > 1e-6 ? rawExactSum : undefined;
  const panel: FlankUnitPanel = {
    unitId: effectiveUnitId,
    zh: unit.zh,
    isFallbackArcher,
    hp: sim.hp,
    atk: sim.atk,
    ma: sim.ma,
    pa: sim.pa,
    range: sim.rng,
    rof: sim.rof,
    spd: sim.spd,
    acc: Number.isFinite(sim.acc) ? sim.acc : (unit.acc ?? 80),
    attackDelaySec: unit.attackDelaySeconds ?? 0.35,
    projectileSpeed: unit.projectileSpeed ?? 7,
    trainTimeSec: activeLine?.seconds ?? unit.tt,
    cost: panelCost,
    costTotal,
    ...(exactCostTotal !== undefined ? { exactCostTotal } : {}),
    volleyVsLoomVil,
    volleyVsPlainVilOneShot: plainOneShot,
  };

  const spendOf = (p: ProductionResult, key: 'Food' | 'Wood' | 'Gold') => p.resources.find((r) => r.key === key)?.spend ?? 0;
  const activeFoodSpend = spendOf(activeProd, 'Food');
  const activeWoodSpend = spendOf(activeProd, 'Wood');
  const activeGoldSpend = spendOf(activeProd, 'Gold');
  const ecoForProd = prodWithTcCfg.techs;
  const ecoSet = new Set(ecoForProd);
  const noYokeSet = new Set(ecoForProd.filter((id) => id !== 14 && id !== 13 && id !== 12));
  const withYokeSet = techUsableInAge(core, trees, civ, 14, fAge) ? new Set([...noYokeSet, 14]) : noYokeSet;

  const reseedActive = evaluateFlankFarmReseed(core, trees, civ, fAge, activeFoodSpend, ecoSet);
  const reseedNoYoke = evaluateFlankFarmReseed(core, trees, civ, fAge, activeFoodSpend, noYokeSet);
  const reseedWithYoke = evaluateFlankFarmReseed(core, trees, civ, fAge, activeFoodSpend, withYokeSet);

  let shuWoodFoodPerMin: number | null = null;
  let shuWoodFoodRatioPct: number | null = null;
  let shuWoodFoodFarmersWithSup: number | null = null;
  let shuWoodFoodFarmersBase: number | null = null;
  if (civ === 'Shu') {
    const shuEdge = activeProd.passiveByproducts?.find((b) => b.source === 'Wood' && b.target === 'Food');
    shuWoodFoodPerMin = shuEdge?.amount ?? 0;
    shuWoodFoodRatioPct = shuEdge ? Math.round(shuEdge.ratio * 10000) / 100 : null;
    shuWoodFoodFarmersWithSup = activeProd.resources.find((r) => r.key === 'Food')?.villagers ?? null;
    const activeProdCfg = state.tc ? prodWithTcCfg : prodRangesOnlyCfg;
    const baseProd = calculateProduction({ core, trees }, activeProdCfg, { disablePassiveByproducts: true });
    shuWoodFoodFarmersBase = baseProd.resources.find((r) => r.key === 'Food')?.villagers ?? null;
  }

  const xbowUpgradeQuote = quoteXbowUpgrade(core, trees, civ);
  const oneTimeItems: FlankOneTimeItem[] = [];
  const oneTimeTotal: Cost = {};
  if (fAge === 3) {
    if (xbowUpgradeQuote.applicable && xbowUpgradeQuote.cost) {
      oneTimeItems.push({ techId: FLANK_XBOW_UPGRADE_TECH_ID, zh: '升级：弩手', cost: xbowUpgradeQuote.cost, state: 'upgrade', note: xbowUpgradeQuote.discounted ? '文明折扣已计' : undefined });
      addCostInto(oneTimeTotal, xbowUpgradeQuote.cost);
    } else {
      oneTimeItems.push({ techId: FLANK_XBOW_UPGRADE_TECH_ID, zh: '升级：弩手', cost: null, state: 'unavailable', note: xbowUpgradeQuote.unavailableReason ?? '不可用' });
    }
  }
  for (const tid of [...new Set([...state.ctech, ...state.etech])].sort((a, b) => a - b)) {
    const t = core.techById[tid];
    if (!t || !techUsableInAge(core, trees, civ, tid, fAge)) continue;
    const q = quoteSimTechPrice(t, civ, fAge);
    oneTimeItems.push({ techId: tid, zh: t.zh, cost: q.cost, state: q.state, note: q.free ? '免费' : q.discounted ? '折扣已计' : q.reason || undefined });
    addCostInto(oneTimeTotal, q.cost);
  }

  const mythFreeEcoTechIds = [...freeProductionTechs({ core, trees }, { civ, age: 2 })].sort((a, b) => a - b);
  const mythSelfProd = calculateProduction({ core, trees }, buildProductionConfig(core, trees, civ, 2, [{ unit: FLANK_ARCHER_ID, building: FLANK_RANGE_BUILDING_ID, count: String(state.ranges) }, { unit: FLANK_VILLAGER_ID, building: FLANK_TC_BUILDING_ID, count: '1' }], [202], state.stc, false));
  const mythSelfFood = spendOf(mythSelfProd, 'Food');
  const mythSelfReseed = evaluateFlankFarmReseed(core, trees, civ, 2, mythSelfFood, new Set([202, ...mythFreeEcoTechIds]));
  const mythMaaSkirm = calculateProduction({ core, trees }, { civ: 'Chinese', age: 2, walk: 3, farm: 1, techs: [202], rows: [{ unit: 75, building: 12, count: '1' }, { unit: 7, building: 87, count: '1' }, { unit: 83, building: 109, count: '1' }] });
  const mythSkirmSpear = calculateProduction({ core, trees }, { civ: 'Chinese', age: 2, walk: 3, farm: 1, techs: [202], rows: [{ unit: 7, building: 87, count: '1' }, { unit: 93, building: 12, count: '1' }, { unit: 83, building: 109, count: '1' }] });
  const genericFarmReseed = (food: number) => evaluateFlankFarmReseed(core, trees, '', 2, food, new Set([202])).woodPerMin;
  const mythRows: FlankMythRow[] = [
    {
      key: 'self-archer',
      label: `己方 ${state.ranges} 靶场步弓 + 1 城镇中心`,
      foodSpend: mythSelfFood,
      woodSpend: spendOf(mythSelfProd, 'Wood'),
      goldSpend: spendOf(mythSelfProd, 'Gold'),
      reseedWoodPerMin: mythSelfReseed.woodPerMin,
      totalVillagers: mythSelfProd.total,
      killLoomVilSec: null,
      extraNote: '步弓本身耗食为 0，余粮可留作升城。',
    },
    {
      key: 'maa-skirm',
      label: '通用 1 兵营武士 + 1 靶场掷矛 + 1 城镇中心',
      foodSpend: spendOf(mythMaaSkirm, 'Food'),
      woodSpend: spendOf(mythMaaSkirm, 'Wood'),
      goldSpend: spendOf(mythMaaSkirm, 'Gold'),
      reseedWoodPerMin: genericFarmReseed(spendOf(mythMaaSkirm, 'Food')),
      totalVillagers: mythMaaSkirm.total,
      killLoomVilSec: null,
      extraNote: '含武士与掷矛持续耗食；另加升武士 100 食 40 金。',
    },
    {
      key: 'skirm-spear',
      label: '通用 1 靶场掷矛 + 1 兵营长矛 + 1 城镇中心',
      foodSpend: spendOf(mythSkirmSpear, 'Food'),
      woodSpend: spendOf(mythSkirmSpear, 'Wood'),
      goldSpend: spendOf(mythSkirmSpear, 'Gold'),
      reseedWoodPerMin: genericFarmReseed(spendOf(mythSkirmSpear, 'Food')),
      totalVillagers: mythSkirmSpear.total,
      killLoomVilSec: 39.0,
      extraNote: '混编已含掷矛单价；无攻击升级时长矛杀织布民 39.0 秒，掷矛 1 伤需 40 矛 117.5 秒。',
    },
  ];

  const mapMetrics = buildFlankMapMetrics(core, trees, civ, fAge, size, model, state.dtier, sim.spd);
  const mapsLink = buildStrategyMapsLink('arabia', size, 'flank-archer', mapMetrics.routeId);
  const prodRows = state.tc
    ? [{ unit: effectiveUnitId, building: FLANK_RANGE_BUILDING_ID, count: state.ranges }, { unit: FLANK_VILLAGER_ID, building: FLANK_TC_BUILDING_ID, count: 1 }]
    : [{ unit: effectiveUnitId, building: FLANK_RANGE_BUILDING_ID, count: state.ranges }];
  const prodNote = isFallbackArcher
    ? '无弩手，已按步弓手估算。持续生产页不计农田补种木耗。'
    : '按开环持续训练估算，持续生产页不计农田补种木耗。';
  const rawProdLink = buildStrategyProductionMultiLink(core, trees, civ, fAge, prodRows, ecoForProd, {
    note: prodNote,
    disabledReason: '无法带入当前产线，请调整条件。',
  });
  const prodLink: StrategyLinkResult =
    rawProdLink.href && civ === 'Saxons' && state.stc > 0
      ? { ...rawProdLink, href: `${rawProdLink.href}&stc=${state.stc}` }
      : rawProdLink;
  const rawSb = buildStrategySandboxHref({
    mapId: 'arabia',
    civ,
    size,
    noteOverride: '沙盘仅按阿拉伯 1v1 标准开局推演，不代表团战边路节奏，进入后按需自设目标。',
  });
  const sbLink: StrategyLinkResult =
    rawSb.href && size === '1v1'
      ? { ...rawSb, href: `/sandbox?map=arabia&src_map=arabia&src_size=1v1&civ=${encodeURIComponent(civ)}` }
      : rawSb;

  return {
    age: fAge,
    civ,
    size,
    hasXbow,
    missingPaddedArmor,
    panel,
    xbowUpgradeQuote,
    oneTimeItems,
    oneTimeTotal,
    ledger: {
      prodRangesOnly,
      prodWithTc,
      activeProd,
      activeFoodSpend,
      activeWoodSpend,
      activeGoldSpend,
      reseedActive,
      reseedNoYoke,
      reseedWithYoke,
      shuWoodFoodPerMin,
      shuWoodFoodRatioPct,
      shuWoodFoodFarmersWithSup,
      shuWoodFoodFarmersBase,
      ecoForProd,
    },
    mythRows, mythFreeEcoTechIds,
    mapMetrics,
    links: { maps: mapsLink, production: prodLink, sandbox: sbLink },
  };
}
