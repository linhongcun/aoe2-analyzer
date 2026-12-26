/**
 * 竞技场专题三「直帝火药推进与时间窗博弈」主纯领域引擎（issue 2659）。
 * 严禁导入 react、features、mapModels、relicIncome、buildSim、buildSimPhysics、civFormations 或 sim2d 执行引擎。
 */
import type { Core } from '../data';
import { ECO } from '../data/eco';
import { militaryTechAge } from './availabilityAge';
import { khmerBuildingReady, khmerContext } from './khmerEconomy';
import type { MapMatchSize, MapPhysicalModel, MapSpatialRouteId } from './mapModelTypes';
import { calculateProduction } from './production';
import { gatherModel } from './realCost';
import { calculateSiege, type SiegeConfig } from './siege';
import { quoteSimTechPrice } from './simResearchCost';
import {
  FAST_IMPERIAL_BASE_PREREQ_BUILDINGS,
  type FastImperialAccess,
  type FastImperialAgeUpLedger,
  type FastImperialChemGoldLedger,
  type FastImperialDistTier,
  type FastImperialGoldExposureSnapshot,
  type FastImperialPrereqWoodLedger,
  type FastImperialRangeDiffLedger,
  type FastImperialRole,
  type FastImperialRouteSnapshot,
  type FastImperialSiegeLedger,
  type FastImperialSiegeUnitId,
  type FastImperialState,
  type FastImperialTimelineLedger,
} from './strategyArenaFastImperialCodec';
import {
  findSpatialRouteMetric,
  readKnownWalkableMetric,
  techUsableInAge,
  unitUsableInAge,
} from './strategyMatrixHelpers';
import type { Cost, Trees } from './types';
import { unitCost } from './unitCost';

export * from './strategyArenaFastImperialCodec';

const FLOOR_EPS = 1e-9;

function tcWorkRateByAge(civ: string): readonly [number, number, number, number] {
  const rows = (ECO.civEco[civ] ?? []).filter((r) => r.source !== 'team');
  const rates: [number, number, number, number] = [1, 1, 1, 1];
  const ids = [109, 71, 141, 142] as const;
  for (const r of rows) {
    for (const e of r.effects) {
      if (e.kind === 'attr' && e.attr === 'workRate' && e.op === 'mul' && typeof e.v === 'number') {
        const idx = ids.findIndex((id) => e.target === `unit:${id}`);
        if (idx >= 0) rates[idx] = rates[idx]! * e.v;
      }
    }
  }
  return rates;
}

/** 仅扫描 ECO.civEco 中 freeTech 授予的采金科技（55 / 182），严禁略去以免抹平波希米亚优势。 */
export function freeMiningTechIds(civ: string, maxAge = 3): number[] {
  const out = new Set<number>();
  for (const row of ECO.civEco[civ] ?? []) {
    if (row.source === 'team' || row.age > maxAge) continue;
    for (const e of row.effects) {
      if (e.kind !== 'freeTech') continue;
      if (e.techName === 'Gold Mining') out.add(55);
      if (e.techName === 'Gold Shaft Mining') out.add(182);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** 纯派生三时代升级费用与时长（严禁将中国 res:85 或葡萄牙 res:86 误用于升时代）。 */
export function computeAgeUpLedger(civ: string): FastImperialAgeUpLedger {
  const rows = (ECO.civEco[civ] ?? []).filter((r) => r.source !== 'team');
  const tcRates = tcWorkRateByAge(civ);
  const calcOne = (techId: 101 | 102 | 103, tcAgeIdx: 0 | 1 | 2) => {
    const t = ECO.techs[techId];
    let food = t?.cost.Food ?? 0;
    let gold = t?.cost.Gold ?? 0;
    let researchSec = t?.researchTime ?? 0;
    for (const r of rows) {
      for (const e of r.effects) {
        if (e.kind === 'techCost' && e.tech === techId && e.op === 'mul' && typeof e.v === 'number') {
          const resKey = (e as { res?: number | string }).res;
          if (resKey === -1 || resKey === 'Food') food *= e.v;
          if (resKey === -1 || resKey === 'Gold') gold *= e.v;
        }
        if (e.kind === 'techTime' && e.tech === techId && e.op === 'mul' && typeof e.v === 'number') {
          researchSec *= e.v;
        }
      }
    }
    return { food: Math.round(food), gold: Math.round(gold), researchSec: researchSec / tcRates[tcAgeIdx]! };
  };
  const feudal = calcOne(101, 0);
  const castle = calcOne(102, 1);
  const imperial = calcOne(103, 2);
  const baseF = (ECO.techs[101]?.cost.Food ?? 0) + (ECO.techs[102]?.cost.Food ?? 0) + (ECO.techs[103]?.cost.Food ?? 0);
  const baseG = (ECO.techs[101]?.cost.Gold ?? 0) + (ECO.techs[102]?.cost.Gold ?? 0) + (ECO.techs[103]?.cost.Gold ?? 0);
  const baseSec = (ECO.techs[101]?.researchTime ?? 0) + (ECO.techs[102]?.researchTime ?? 0) + (ECO.techs[103]?.researchTime ?? 0);
  const totalFood = feudal.food + castle.food + imperial.food;
  const totalGold = feudal.gold + castle.gold + imperial.gold;
  const totalResearchSec = feudal.researchSec + castle.researchSec + imperial.researchSec;
  return {
    feudal, castle, imperial,
    totalFood, totalGold, totalResearchSec,
    savedFood: baseF - totalFood,
    savedGold: baseG - totalGold,
    savedResearchSec: baseSec - totalResearchSec,
  };
}

function buildingAdjustedWood(civ: string, buildingId: number): number {
  const base = ECO.buildings[buildingId]?.cost.Wood ?? 0;
  let mul = 1;
  let add = 0;
  for (const r of ECO.civEco[civ] ?? []) {
    if (r.source === 'team') continue;
    for (const e of r.effects) {
      if (e.kind !== 'attr' || (e.attr !== 'woodCost' && e.attr !== 'cost') || typeof e.v !== 'number') continue;
      if (e.target === 'class:3' || e.target === `unit:${buildingId}`) {
        if (e.op === 'mul') mul *= e.v;
        else if (e.op === 'add') add += e.v;
      }
    }
  }
  return Math.max(0, base * mul + add);
}

/** 全文明前置建筑木税求解（处理 class:3 乘法、unit:<id> 乘法/加法、土耳其免大学披露与高棉 375W 最小链）。 */
export function computePrereqWoodLedger(civ: string, core: Core, trees: Trees): FastImperialPrereqWoodLedger {
  const baseIds = FAST_IMPERIAL_BASE_PREREQ_BUILDINGS.map((b) => b.id);
  const baseWood = baseIds.reduce((s, id) => s + (ECO.buildings[id]?.cost.Wood ?? 0), 0);
  const isTurksFreeChem = (ECO.civEco[civ] ?? []).some((r) => r.source !== 'team' && r.effects.some((e) => e.kind === 'freeTech' && e.techName === 'Chemistry'));
  const hasBbc = unitUsableInAge(core, trees, civ, 36, 4);

  if (civ === 'Khmer') {
    const kCtx = khmerContext(ECO);
    if (kCtx.noPrerequisites && khmerBuildingReady(kCtx, 87, 2, new Map())) {
      const ids = hasBbc ? [87, 209, 49] : [87, 209];
      const exact = ids.reduce((s, id) => s + buildingAdjustedWood(civ, id), 0);
      const effectiveWood = Math.round(exact);
      return {
        baseWood, effectiveWood, savedWood: baseWood - effectiveWood, buildingIds: ids,
        isKhmerMinimalChain: true, isTurksNoUniversity: false, altWithMonasteryWood: null,
        disclosure: hasBbc
          ? '高棉升时代免前置且靶场免兵营前置，最小链保留靶场、大学与攻城武器厂。'
          : '高棉升时代免前置且靶场免兵营前置（无手推炮不计攻城武器厂），火枪最小链仅靶场与大学。',
      };
    }
  }

  const ids = isTurksFreeChem ? baseIds.filter((id) => id !== 209) : [...baseIds];
  const exact = ids.reduce((s, id) => s + buildingAdjustedWood(civ, id), 0);
  const effectiveWood = Math.round(exact);
  const altWithMonasteryWood = isTurksFreeChem ? Math.round(exact + buildingAdjustedWood(civ, 104)) : null;
  return {
    baseWood, effectiveWood, savedWood: baseWood - effectiveWood, buildingIds: ids,
    isKhmerMinimalChain: false, isTurksNoUniversity: isTurksFreeChem, altWithMonasteryWood,
    disclosure: isTurksFreeChem
      ? `此 7 座清单（不含大学）不独立满足升帝两座城堡建筑前置，若补修道院合计 ${altWithMonasteryWood} 木，或以城堡等城堡建筑满足升帝前置。`
      : null,
  };
}

/** 化学（47）有效价、抵帝等待延迟与显式 techIds 采金农-分钟。 */
export function computeChemAndGoldLedger(civ: string, core: Core, trees: Trees, ageUp: FastImperialAgeUpLedger): FastImperialChemGoldLedger {
  const chemTech = core.techById[47];
  const quote = chemTech ? quoteSimTechPrice(chemTech, civ, 4) : null;
  const unlockAge = militaryTechAge(civ, 47, chemTech?.age ?? 4);
  const isFree = quote?.free === true || (ECO.civEco[civ] ?? []).some((r) => r.source !== 'team' && r.effects.some((e) => e.kind === 'freeTech' && e.techName === 'Chemistry'));
  let researchSec = isFree ? 0 : (ECO.techs[47]?.researchTime ?? 100);
  if (!isFree) {
    for (const r of ECO.civEco[civ] ?? []) {
      for (const e of r.effects) {
        if (e.kind === 'res' && e.res === 86 && e.op === 'set' && typeof e.v === 'number') researchSec *= e.v;
        if (e.kind === 'attr' && e.attr === 'workRate' && e.target === 'unit:209' && e.op === 'mul' && typeof e.v === 'number' && e.v > 0) researchSec /= e.v;
      }
    }
  }
  const waitAfterImpSec = isFree || unlockAge <= 3 ? 0 : researchSec;
  const goldTechIds = [...new Set<number>([55, ...freeMiningTechIds(civ, 3)])].sort((a, b) => a - b);
  const gm = gatherModel(3, civ, { walkTiles: 3, farmTiles: 1, techIds: new Set(goldTechIds) });
  const goldRatePerMin = gm.rate.gold * 60;
  const hasBbc = unitUsableInAge(core, trees, civ, 36, 4);
  const firstBbcGold = hasBbc ? (unitCost(core.unitById[36]!, civ, 4, []).cost.Gold ?? 0) : 0;
  const chemGold = isFree ? 0 : (quote?.cost?.Gold ?? 0);
  const requiredGold = ageUp.imperial.gold + chemGold + firstBbcGold;
  return {
    unlockAge, isFree, cost: isFree ? {} : (quote?.cost ?? null), researchSec, waitAfterImpSec,
    goldTechIds, goldRatePerMin, firstBbcGold, requiredGold,
    goldVillagerMinutes: goldRatePerMin > 0 ? requiredGold / goldRatePerMin : null,
  };
}

export function getArenaRouteSnapshot(
  model: MapPhysicalModel | null,
  size: MapMatchSize,
  role: FastImperialRole,
  tier: FastImperialDistTier,
  bbcSpeed: number,
  invalid = false,
): FastImperialRouteSnapshot {
  const effectiveRole: FastImperialRole = size === '3v3' || size === '4v4' ? role : 'flank';
  const routeId: MapSpatialRouteId = size === '1v1'
    ? 'solo_to_enemy_wall'
    : effectiveRole === 'pocket' ? 'pocket_to_same_enemy_flank_wall' : 'flank_to_direct_enemy_wall';
  const label = size === '1v1' ? '己门至敌墙' : effectiveRole === 'pocket' ? '内家至敌边墙' : '边家至敌边墙';
  if (invalid) {
    return { routeId, label, status: 'unknown', range: null, selectedTiles: null, marchSec: null, marchP10Sec: null, marchP90Sec: null, forwardWorkshopStatus: model?.distances.forwardWorkshopToEnemyWallTiles?.status === 'known' ? 'known' : 'unknown' };
  }
  if (!model) {
    return { routeId, label, status: 'loading', range: null, selectedTiles: null, marchSec: null, marchP10Sec: null, marchP90Sec: null, forwardWorkshopStatus: 'loading' };
  }
  const hit = readKnownWalkableMetric(findSpatialRouteMetric(model, routeId));
  const fw = model.distances.forwardWorkshopToEnemyWallTiles?.status === 'known' ? 'known' : 'unknown';
  if (!hit) {
    return { routeId, label, status: 'unknown', range: null, selectedTiles: null, marchSec: null, marchP10Sec: null, marchP90Sec: null, forwardWorkshopStatus: fw };
  }
  const r = hit.range;
  const selectedTiles = tier === 'p10' ? r.min : tier === 'p90' ? r.max : r.typical;
  const sp = bbcSpeed > 0 ? bbcSpeed : 0.7;
  return {
    routeId, label, status: 'known', range: r, selectedTiles,
    marchSec: selectedTiles / sp, marchP10Sec: r.min / sp, marchP90Sec: r.max / sp, forwardWorkshopStatus: fw,
  };
}

export function getArenaGoldExposureSnapshot(model: MapPhysicalModel | null, size: MapMatchSize, role: FastImperialRole): FastImperialGoldExposureSnapshot | null {
  const ges = model?.goldExposureStats;
  if (!ges) return null;
  const forwardCount = ges.sectorCounts.forward;
  const totalSpawns = ges.totalSpawns;
  const roleData = (size === '3v3' || size === '4v4') ? ges.roleBreakdown?.[role] : undefined;
  const w10 = model?.enclosureProfile?.frontGoldWithin10Ratio;
  const wallExtP50 = model?.enclosureProfile?.frontMainGoldNearestWallExt?.p50 ?? null;
  return {
    forwardCount, totalSpawns,
    forwardPct: totalSpawns > 0 ? (forwardCount / totalSpawns) * 100 : 0,
    within10Count: w10?.count ?? null, within10Total: w10?.total ?? null,
    frontWallExtP50: wallExtP50, frontWallNetP50: wallExtP50 !== null ? Math.max(0, wallExtP50 - 1) : null,
    roleForwardCount: roleData ? roleData.sectorCounts.forward : null,
    roleTotalSpawns: roleData ? roleData.observedCount : null,
    roleForwardPct: roleData && roleData.observedCount > 0 ? (roleData.sectorCounts.forward / roleData.observedCount) * 100 : null,
  };
}

function addScaledCost(acc: Cost, unit: Cost, qty: number): void {
  for (const k of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const v = unit[k];
    if (v && qty > 0) acc[k] = (acc[k] ?? 0) + v * qty;
  }
}

export function computeTimelineAndProduction(
  state: FastImperialState,
  civ: string,
  core: Core,
  trees: Trees,
  ageUp: FastImperialAgeUpLedger,
  chem: FastImperialChemGoldLedger,
  route: FastImperialRouteSnapshot,
  access: FastImperialAccess,
  opts: { readonly timeValid: boolean; readonly arValid: boolean; readonly swValid: boolean; readonly postValid: boolean; readonly preValid?: boolean },
): FastImperialTimelineLedger {
  const preValid = opts.preValid !== false;
  const aimpSec = state.aimp * 60;
  const dimpSec = state.dimp * 60;
  const chemReadySec = aimpSec + chem.waitAfterImpSec;
  const bbcSpeed = core.unitById[36]?.spd ?? 0.7;
  const rangeEarlyFireSec = (core.unitById[36]?.rng ?? 12) / bbcSpeed;

  const prodRows: { unit: number; building: number; count: string }[] = [];
  if (access.hasHc) prodRows.push({ unit: 5, building: 87, count: '1' });
  if (access.hasBbc) prodRows.push({ unit: 36, building: 49, count: '1' });
  const prod = prodRows.length > 0
    ? calculateProduction({ core, trees }, { civ, age: 4, techs: [47], walk: 3, farm: 1, rows: prodRows })
    : null;
  const hcLine = prod?.lines.find((l) => l.unit.id === 5);
  const bbcLine = prod?.lines.find((l) => l.unit.id === 36);
  const hcCycleSec = hcLine?.seconds ?? null;
  const bbcCycleSec = bbcLine?.seconds ?? null;

  const bohemiaPreActive = civ === 'Bohemians' && preValid && state.pre && access.hasHc;
  const bohemiaPreBlocked = civ === 'Bohemians' && !preValid && access.hasHc;
  const rImp = ageUp.imperial.researchSec;
  const firstHcReadyAtImp = bohemiaPreActive && hcCycleSec !== null && rImp >= hcCycleSec - FLOOR_EPS;
  const firstHcPreBuiltSec = bohemiaPreActive && hcCycleSec !== null ? aimpSec - rImp + hcCycleSec : null;
  const firstHcOutSec = opts.timeValid && !bohemiaPreBlocked && hcCycleSec !== null
    ? (firstHcReadyAtImp ? aimpSec : chemReadySec + hcCycleSec)
    : null;
  const firstBbcOutSec = opts.timeValid && bbcCycleSec !== null ? chemReadySec + bbcCycleSec : null;

  const canArrive = opts.timeValid && opts.swValid && firstBbcOutSec !== null && route.marchSec !== null;
  const arriveWallSec = canArrive ? firstBbcOutSec! + route.marchSec! : null;
  const secondBbcArriveWallSec = canArrive && bbcCycleSec !== null
    ? chemReadySec + Math.ceil(2 / state.sw) * bbcCycleSec + route.marchSec!
    : null;

  const ageLeadMin = opts.timeValid ? (dimpSec - aimpSec) / 60 : null;
  const effectivePushMin = arriveWallSec !== null ? Math.max(0, dimpSec - arriveWallSec) / 60 : null;
  const windowExpired = arriveWallSec !== null && arriveWallSec >= dimpSec;

  const postSec = state.post * 60;
  let hcPreBuiltCount = 0;
  let hcAfterImpAddedCount = 0;
  let hcTotalCount = 0;
  let hcNoPreCompareCount = 0;
  if (access.hasHc && !bohemiaPreBlocked && hcCycleSec !== null && opts.arValid && opts.postValid) {
    if (bohemiaPreActive) {
      hcPreBuiltCount = Math.floor(rImp / hcCycleSec + FLOOR_EPS) * state.ar;
      hcTotalCount = Math.floor((rImp + postSec) / hcCycleSec + FLOOR_EPS) * state.ar;
      hcAfterImpAddedCount = hcTotalCount - hcPreBuiltCount;
      hcNoPreCompareCount = Math.floor(postSec / hcCycleSec + FLOOR_EPS) * state.ar;
    } else {
      hcTotalCount = Math.floor(Math.max(0, postSec - chem.waitAfterImpSec) / hcCycleSec + FLOOR_EPS) * state.ar;
      hcAfterImpAddedCount = hcTotalCount;
      hcNoPreCompareCount = hcTotalCount;
    }
  }
  const bbcTotalCount = access.hasBbc && bbcCycleSec !== null && opts.swValid && opts.postValid
    ? Math.floor(Math.max(0, postSec - chem.waitAfterImpSec) / bbcCycleSec + FLOOR_EPS) * state.sw
    : 0;

  const armyCost: Cost = {};
  if (hcLine) addScaledCost(armyCost, hcLine.cost, hcTotalCount);
  if (bbcLine) addScaledCost(armyCost, bbcLine.cost, bbcTotalCount);
  let armyNoPreCost: Cost | null = null;
  if (bohemiaPreActive) {
    armyNoPreCost = {};
    if (hcLine) addScaledCost(armyNoPreCost, hcLine.cost, hcNoPreCompareCount);
    if (bbcLine) addScaledCost(armyNoPreCost, bbcLine.cost, bbcTotalCount);
  }

  return {
    aimpSec, dimpSec, chemReadySec, hcCycleSec, bbcCycleSec,
    firstHcOutSec, firstHcReadyAtImp, firstHcPreBuiltSec, firstBbcOutSec,
    arriveWallSec, secondBbcArriveWallSec, rangeEarlyFireSec,
    ageLeadMin, effectivePushMin, windowExpired,
    hcPreBuiltCount, hcAfterImpAddedCount, hcTotalCount, hcNoPreCompareCount,
    bbcTotalCount, armyCost, armyNoPreCost,
  };
}

export function computeSafeRangeDiff(
  core: Core,
  trees: Trees,
  opp: string,
  se: boolean,
  gart: boolean,
  gsu: FastImperialSiegeUnitId,
  access: FastImperialAccess,
): FastImperialRangeDiffLedger {
  const unit = core.unitById[gsu] ?? core.unitById[36]!;
  const cannonBaseRange = unit.rng;
  const seApplied = se && access.hasSe;
  const gartApplied = gart && access.hasArtillery;
  const cannonEffectiveRange = cannonBaseRange + (seApplied ? 1 : 0) + (gartApplied ? 1 : 0);
  const castleCastleRange = 10;
  const castleImpRange = 11;
  const oppHasRedemption = techUsableInAge(core, trees, opp, 316, 3);
  const oppHasBlockPrinting = techUsableInAge(core, trees, opp, 230, 4);
  const oppIsSaxons = opp === 'Saxons';
  const saxonBonus = oppIsSaxons ? 1 : 0;
  const monkCastleRange = oppHasRedemption ? 9 + saxonBonus : null;
  const monkImpRange = oppHasRedemption ? (oppHasBlockPrinting ? 12 : 9) + saxonBonus : null;
  const diffVsMonkCastle = monkCastleRange !== null ? cannonEffectiveRange - monkCastleRange : null;
  const diffVsMonkImp = monkImpRange !== null ? cannonEffectiveRange - monkImpRange : null;
  let monkWarning = '守方无救赎，不能远程招降炮。';
  if (diffVsMonkImp !== null) {
    if (diffVsMonkImp < 0) monkWarning = '救赎僧侣射程更远，炮进入射程前已有被招降风险。';
    else if (diffVsMonkImp === 0) monkWarning = oppHasBlockPrinting ? '研成雕版后，帝王救赎僧侣可同距招降炮。' : '帝王救赎僧侣可同距招降炮。';
    else monkWarning = oppHasBlockPrinting ? '炮射程优于帝王雕版救赎僧侣，但靠近敌阵时仍有被招降风险。' : '炮射程优于守方救赎僧侣，但靠近敌阵时仍有被招降风险。';
  }
  return {
    cannonBaseRange, cannonEffectiveRange, seApplied, gartApplied,
    castleCastleRange, castleImpRange,
    diffVsCastleCastle: cannonEffectiveRange - castleCastleRange,
    diffVsCastleImp: cannonEffectiveRange - castleImpRange,
    oppHasRedemption, oppHasBlockPrinting, oppIsSaxons,
    monkCastleRange, monkImpRange, diffVsMonkCastle, diffVsMonkImp, monkWarning,
  };
}

export function computeFastImperialSiege(
  state: FastImperialState,
  civ: string,
  opp: string,
  core: Core,
  trees: Trees,
  access: FastImperialAccess,
): FastImperialSiegeLedger {
  const effectiveUnitId: FastImperialSiegeUnitId = state.gsu === 1709 && access.hasBombard ? 1709 : 36;
  const unit = core.unitById[effectiveUnitId];
  const bldg = core.buildingById[state.gtgt];
  if (!unit || !bldg || !access.hasBbc || (state.gsu === 1709 && !access.hasBombard)) {
    return {
      unitId: effectiveUnitId, targetId: state.gtgt, count: state.gsn,
      result: { verified: false, reason: '当前文明无法训练所选火药攻城单位。' },
      siegeConfig: null, supported: false,
    };
  }
  const attackerTechs = state.se && access.hasSe ? [377] : [];
  const techCtx = { techs: core.techs, trees };
  const result = calculateSiege(unit, bldg, state.gsn, civ, [], attackerTechs, techCtx, 3, 4, opp);
  // 严禁向 #/siege 传入火炮术 10（源码 fail-closed 拒算）
  const siegeConfig: SiegeConfig | null = result.verified
    ? { unit: effectiveUnitId, n: state.gsn, bldg: state.gtgt, civ, dciv: opp, armor: [], techs: attackerTechs, bage: 3, aage: 4, budget: 1000 }
    : null;
  return { unitId: effectiveUnitId, targetId: state.gtgt, count: state.gsn, result, siegeConfig, supported: result.verified };
}

export function formatMmSs(totalSec: number, decimals = 1): string {
  if (!Number.isFinite(totalSec)) return '—';
  const sign = totalSec < 0 ? '−' : '';
  const factor = 10 ** decimals;
  const rounded = Math.round(Math.abs(totalSec) * factor) / factor;
  const mins = Math.floor(rounded / 60);
  const secs = rounded - mins * 60;
  const secStr = decimals > 0 ? secs.toFixed(decimals).padStart(3 + decimals, '0') : String(Math.round(secs)).padStart(2, '0');
  return `${sign}${mins}:${secStr}`;
}
