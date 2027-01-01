/**
 * 竞技场专题三「直帝火药推进」纯单方主领域引擎（issue 2661）。
 * 严禁导入 react、features、mapModels、relicIncome、buildSim、buildSimPhysics、civFormations 或 sim2d 执行引擎。
 */
import type { Core } from '../data';
import { ECO } from '../data/eco';
import { militaryTechAge } from './availabilityAge';
import { GARRISON_TECH_DATA } from './garrisonTechs';
import { khmerBuildingReady, khmerContext } from './khmerEconomy';
import type { MapMatchSize, MapPhysicalModel, MapSpatialRouteId } from './mapModelTypes';
import { calculateProduction } from './production';
import { gatherModel } from './realCost';
import { calculateSiege, type SiegeConfig } from './siege';
import { quoteSimTechPrice } from './simResearchCost';
import {
  FAST_IMPERIAL_BASE_PREREQ_BUILDINGS,
  FAST_IMPERIAL_TARGETS,
  type FastImperialAccess,
  type FastImperialAgeUpLedger,
  type FastImperialChemGoldLedger,
  type FastImperialDistTier,
  type FastImperialGoldExposureSnapshot,
  type FastImperialGoldSources,
  type FastImperialPrereqWoodLedger,
  type FastImperialRangeDiffLedger,
  type FastImperialRangeStatus,
  type FastImperialRole,
  type FastImperialRouteSnapshot,
  type FastImperialSiegeLedger,
  type FastImperialSiegeTargetRow,
  type FastImperialSiegeUnitId,
  type FastImperialState,
  type FastImperialThreatRow,
  type FastImperialTimelineLedger,
} from './strategyArenaFastImperialCodec';
import {
  buildingUsableInAge,
  findSpatialRouteMetric,
  readKnownWalkableMetric,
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

/** 读取文明在 maxAge 内免费获得的采金与推车科技（按科技时代过滤）。 */
export function freeMiningTechIds(civ: string, maxAge = 3): number[] {
  const entry = Object.hasOwn(GARRISON_TECH_DATA.civs, civ) ? GARRISON_TECH_DATA.civs[civ] : undefined;
  if (!entry) return [];
  const disabled = new Set(entry.disabled);
  return [...new Set(entry.free.filter((id) => {
    if (disabled.has(id)) return false;
    const t = ECO.ecoTechs[id] as { age?: number; effects?: readonly { kind?: string; attr?: string; target?: string }[] } | undefined;
    return !!t && (t.age ?? 99) <= maxAge && (t.effects ?? []).some((e) => e.target === 'task:gold' || (e.kind === 'attr' && e.attr === 'speed' && e.target === 'class:4'));
  }))].sort((a, b) => a - b);
}

/** 读取 ECO.civEco 中 res:276（黄金交存百分数增益，如马里科技 594 为 +10%）。 */
export function goldDepositBonusPct(civ: string): number {
  let pct = 0;
  for (const row of ECO.civEco[civ] ?? []) {
    if (row.source === 'team') continue;
    for (const e of row.effects) {
      if (e.kind === 'res' && e.res === 276 && e.op === 'add' && typeof e.v === 'number') {
        pct += e.v;
      }
    }
  }
  return pct;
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

export function buildingAdjustedCost(civ: string, buildingId: number, res: 'Wood' | 'Food'): number {
  const base = ECO.buildings[buildingId]?.cost[res] ?? 0;
  const specificAttr = res === 'Wood' ? 'woodCost' : 'foodCost';
  let mul = 1;
  let add = 0;
  for (const r of ECO.civEco[civ] ?? []) {
    if (r.source === 'team') continue;
    for (const e of r.effects) {
      if (e.kind !== 'attr' || (e.attr !== specificAttr && e.attr !== 'cost') || typeof e.v !== 'number') continue;
      if (e.target === 'class:3' || e.target === `unit:${buildingId}`) {
        if (e.op === 'mul') mul *= e.v;
        else if (e.op === 'add') add += e.v;
      }
    }
  }
  return Math.max(0, base * mul + add);
}

function buildingAdjustedWood(civ: string, buildingId: number): number {
  return buildingAdjustedCost(civ, buildingId, 'Wood');
}

function hasFreeStartMuleCart(civ: string): boolean {
  for (const r of ECO.civEco[civ] ?? []) {
    if (r.source === 'team' || r.age > 1) continue;
    for (const val of Object.values(r)) {
      if (!val || typeof val !== 'object' || !('commands' in val)) continue;
      const cmds = (val as { commands?: unknown }).commands;
      if (!Array.isArray(cmds)) continue;
      if (cmds.some((c) => {
        if (!c || typeof c !== 'object') return false;
        const cmd = c as { Type?: unknown; A?: unknown; C?: unknown };
        return cmd.Type === 7 && cmd.A === 1808 && typeof cmd.C === 'number' && cmd.C > 0;
      })) return true;
    }
  }
  return false;
}

/** 全文明前置建筑木税求解（处理 class:3 乘法、unit:<id> 乘法/加法、聚落/大庄园/骡车替代、土耳其免大学披露与高棉 375W 最小链）。 */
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

  const isSettlementCiv =
    buildingUsableInAge(core, trees, civ, 2556, 1) &&
    !buildingUsableInAge(core, trees, civ, 68, 1) &&
    !buildingUsableInAge(core, trees, civ, 562, 1);
  const isFolwarkCiv =
    !isSettlementCiv &&
    buildingUsableInAge(core, trees, civ, 1734, 1) &&
    !buildingUsableInAge(core, trees, civ, 68, 1);
  const isMuleCartCiv =
    !isSettlementCiv &&
    buildingUsableInAge(core, trees, civ, 1808, 1) &&
    !buildingUsableInAge(core, trees, civ, 562, 1);
  const hasFreeMuleCart = isMuleCartCiv && hasFreeStartMuleCart(civ);
  const baseChain = isSettlementCiv
    ? [2556, ...baseIds.filter((id) => id !== 68 && id !== 562)]
    : baseIds.flatMap((id) => {
        if (id === 68 && isFolwarkCiv) return [1734];
        if (id === 562 && isMuleCartCiv) return hasFreeMuleCart ? [] : [1808];
        return [id];
      });
  const ids = isTurksFreeChem ? baseChain.filter((id) => id !== 209) : baseChain;
  const exact = ids.reduce((s, id) => s + buildingAdjustedWood(civ, id), 0);
  const effectiveWood = Math.round(exact);
  const savedWood = baseWood - effectiveWood;
  const altWithMonasteryWood = isTurksFreeChem ? Math.round(exact + buildingAdjustedWood(civ, 104)) : null;
  let disclosure: string | null = null;
  if (isTurksFreeChem) {
    disclosure = `此 7 座清单（不含大学）不独立满足升帝两座城堡建筑前置，若补修道院合计 ${altWithMonasteryWood} 木，或以城堡等城堡建筑满足升帝前置。`;
  } else if (isSettlementCiv) {
    const sWood = Math.round(buildingAdjustedWood(civ, 2556));
    const baseS = ECO.buildings[2556]?.cost.Wood ?? 125;
    disclosure = sWood < baseS
      ? `按升封建最小硬前置计 1 座聚落（折后 ${sWood} 木，替代磨坊与伐木场）；若实战另建第 2 座聚落另增 ${sWood} 木，自带人口未折抵房木。`
      : `按升封建最小硬前置计 1 座聚落（${sWood} 木，替代磨坊与伐木场）；若实战另建第 2 座聚落分管林/金区另增 ${sWood} 木，自带人口未折抵房木。`;
  } else if (isMuleCartCiv) {
    const mWood = Math.round(buildingAdjustedCost(civ, 1808, 'Wood'));
    const mFood = Math.round(buildingAdjustedCost(civ, 1808, 'Food'));
    const extraFoodPart = mFood > 0 ? `、${mFood} 食` : '';
    if (hasFreeMuleCart) {
      const millWood = Math.round(buildingAdjustedWood(civ, 68));
      disclosure = `开局免费骡车已计为 1 种升封建前置（不占人口），黑暗最小自建仅计 1 座磨坊（${millWood} 木，较标准前置省 ${savedWood} 木）；若实战另建第 2 辆骡车另增 ${mWood} 木${extraFoodPart}。`;
    } else {
      const muleLabel = mWood < (ECO.buildings[1808]?.cost.Wood ?? 80) ? '折后骡车' : '骡车';
      const foodPart = mFood > 0 ? `，另耗 ${mFood} 食未折入木税` : '';
      disclosure = `按升封建最小硬前置计 1 座磨坊与 1 辆${muleLabel}（${mWood} 木，替代伐木场${foodPart}；建 2 辆骡车仅计 1 种前置）；若实战另建第 2 辆骡车另增 ${mWood} 木${extraFoodPart}。`;
    }
  }
  return {
    baseWood, effectiveWood, savedWood, buildingIds: ids,
    isKhmerMinimalChain: false, isTurksNoUniversity: isTurksFreeChem, altWithMonasteryWood,
    disclosure,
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
  const hasHc = unitUsableInAge(core, trees, civ, 5, 4);
  const hasBbc = unitUsableInAge(core, trees, civ, 36, 4);
  const hasAnyGp = hasHc || hasBbc;
  const firstBbcGold = hasBbc ? (unitCost(core.unitById[36]!, civ, 4, []).cost.Gold ?? 0) : 0;
  // 双无火药文明不研究化学，采金工作量仅计升帝实付金（issue 2661 R1 P1-1）。
  const chemGold = hasAnyGp && !isFree ? (quote?.cost?.Gold ?? 0) : 0;
  const requiredGold = ageUp.imperial.gold + chemGold + firstBbcGold;
  return {
    unlockAge, isFree, cost: isFree ? {} : (quote?.cost ?? null), researchSec, waitAfterImpSec,
    goldTechIds, goldRatePerMin, firstBbcGold, requiredGold,
    goldVillagerMinutes: goldRatePerMin > 0 ? requiredGold / goldRatePerMin : null,
  };
}

/** 读取竞技场墙内主金、次金、总金与主石（未加载时返回 null，严禁伪造 0）。 */
export function getArenaGoldSources(model: MapPhysicalModel | null): FastImperialGoldSources {
  if (!model) return { insideGold: null, mainGold: null, secondaryGold: null, insideStone: null };
  const gold = model.zones.inside.gold;
  const stone = model.zones.inside.stone;
  let mainGold = 0;
  let secondaryGold = 0;
  let insideGold = 0;
  for (const c of gold.clusters) {
    const amt = c.tiles * gold.perTileAmount;
    insideGold += amt;
    if (c.label.includes('主')) mainGold += amt;
    else secondaryGold += amt;
  }
  const insideStone = stone.clusters.reduce((s, c) => s + c.tiles * stone.perTileAmount, 0);
  return {
    insideGold: gold.clusters.length > 0 ? insideGold : null,
    mainGold: mainGold > 0 ? mainGold : null,
    secondaryGold: secondaryGold > 0 ? secondaryGold : null,
    insideStone: stone.clusters.length > 0 ? insideStone : null,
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
  opts: {
    readonly timeValid: boolean;
    readonly arValid: boolean;
    readonly swValid: boolean;
    readonly postValid: boolean;
    readonly preValid?: boolean;
    readonly seValid?: boolean;
    readonly gartValid?: boolean;
  },
): FastImperialTimelineLedger {
  const preValid = opts.preValid !== false;
  const seValid = opts.seValid !== false;
  const gartValid = opts.gartValid !== false;
  const aimpSec = state.aimp * 60;
  const chemReadySec = aimpSec + chem.waitAfterImpSec;
  const bbcSpeed = core.unitById[36]?.spd ?? 0.7;
  const baseRange = core.unitById[36]?.rng ?? 12;
  const rangeEarlyFireTiles = baseRange
    + (seValid && state.se && access.hasSe ? 1 : 0)
    + (gartValid && state.gart && access.hasArtillery ? 2 : 0);
  const rangeEarlyFireSec = rangeEarlyFireTiles / bbcSpeed;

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
  const totalPrepAndMarchSec = arriveWallSec !== null ? arriveWallSec - aimpSec : null;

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
    aimpSec, chemReadySec, hcCycleSec, bbcCycleSec,
    firstHcOutSec, firstHcReadyAtImp, firstHcPreBuiltSec, firstBbcOutSec,
    arriveWallSec, secondBbcArriveWallSec, totalPrepAndMarchSec,
    rangeEarlyFireTiles, rangeEarlyFireSec,
    hcPreBuiltCount, hcAfterImpAddedCount, hcTotalCount, hcNoPreCompareCount,
    bbcTotalCount, armyCost, armyNoPreCost,
  };
}

function classifyRangeDiff(diff: number): FastImperialRangeStatus {
  if (diff > 0) return 'safe';
  if (diff === 0) return 'tie';
  return 'danger';
}

/**
 * 通用 4 档威胁射程标尺（彻底去除守方文明依赖，issue 2661）。
 * DE 188329 核定：土耳其火炮术（科技 10）给手推炮 +2 格射程（12 -> 14 格）。
 */
export function computeSafeRangeDiff(
  core: Core,
  se: boolean,
  gart: boolean,
  gsu: FastImperialSiegeUnitId,
  access: FastImperialAccess,
): FastImperialRangeDiffLedger {
  const unit = core.unitById[gsu] ?? core.unitById[36]!;
  const cannonBaseRange = unit.rng;
  const seApplied = se && access.hasSe;
  const gartApplied = gart && access.hasArtillery;
  const cannonEffectiveRange = cannonBaseRange + (seApplied ? 1 : 0) + (gartApplied ? 2 : 0);

  const specs: readonly { readonly id: string; readonly label: string; readonly range: number; readonly isException?: boolean }[] = [
    { id: 'castle-castle', label: '城堡时代城堡', range: 10 },
    { id: 'castle-imp', label: '帝王满箭城堡', range: 11 },
    { id: 'teutons-crenellations', label: '条顿垛口', range: 13, isException: true },
    { id: 'monk-castle', label: '城堡救赎僧侣', range: 9 },
    { id: 'saxons-monk-castle', label: '撒克逊', range: 10, isException: true },
    { id: 'monk-imp', label: '帝王救赎与雕版僧侣', range: 12 },
    { id: 'saxons-monk-imp', label: '撒克逊', range: 13, isException: true },
  ];

  const threats: FastImperialThreatRow[] = specs.map((sp) => {
    const diff = cannonEffectiveRange - sp.range;
    return {
      id: sp.id,
      label: sp.label,
      range: sp.range,
      diff,
      status: classifyRangeDiff(diff),
      ...(sp.isException ? { isException: true } : {}),
    };
  });

  return { cannonBaseRange, cannonEffectiveRange, seApplied, gartApplied, threats };
}

/** 通用城堡时代五目标齐射拆建筑（defenderCiv 固定 ''，#/siege 省略 dciv 且严禁传火炮术 10）。 */
export function computeFastImperialSiege(
  state: FastImperialState,
  civ: string,
  core: Core,
  trees: Trees,
  access: FastImperialAccess,
): FastImperialSiegeLedger {
  const effectiveUnitId: FastImperialSiegeUnitId = state.gsu === 1709 && access.hasBombard ? 1709 : 36;
  const unit = core.unitById[effectiveUnitId];
  const attackerTechs = state.se && access.hasSe ? [377] : [];
  const techCtx = { techs: core.techs, trees };
  const canFire = Boolean(unit && access.hasBbc && !(state.gsu === 1709 && !access.hasBombard));

  const allTargets: FastImperialSiegeTargetRow[] = FAST_IMPERIAL_TARGETS.map((t) => {
    const bldg = core.buildingById[t.id];
    if (!canFire || !unit || !bldg) {
      return {
        targetId: t.id,
        label: t.label,
        result: { verified: false, reason: '当前文明无法训练所选火药攻城单位。' },
      };
    }
    return {
      targetId: t.id,
      label: t.label,
      result: calculateSiege(unit, bldg, state.gsn, civ, [], attackerTechs, techCtx, 3, 4, ''),
    };
  });

  const selected = allTargets.find((r) => r.targetId === state.gtgt) ?? allTargets[3]!;
  // 严禁向 #/siege 传入火炮术 10（源码 fail-closed 拒算），省略 dciv 保持通用城堡时代基准。
  const siegeConfig: SiegeConfig | null = selected.result.verified
    ? { unit: effectiveUnitId, n: state.gsn, bldg: state.gtgt, civ, dciv: '', armor: [], techs: attackerTechs, bage: 3, aage: 4, budget: 1000 }
    : null;
  return {
    unitId: effectiveUnitId,
    targetId: state.gtgt,
    count: state.gsn,
    result: selected.result,
    allTargets,
    siegeConfig,
    supported: selected.result.verified,
  };
}

export function formatMmSs(totalSec: number, decimals = 1): string {
  if (!Number.isFinite(totalSec)) return '—';
  const sign = totalSec < 0 ? '−' : '';
  const factor = 10 ** decimals;
  const rounded = Math.round(Math.abs(totalSec) * factor) / factor;
  const mins = Math.floor(rounded / 60);
  const secs = rounded - mins * 60;
  const showDecimals = decimals > 0 && Math.abs(secs - Math.round(secs)) > 1e-9;
  const secStr = showDecimals ? secs.toFixed(decimals).padStart(3 + decimals, '0') : String(Math.round(secs)).padStart(2, '0');
  return `${sign}${mins}:${secStr}`;
}
