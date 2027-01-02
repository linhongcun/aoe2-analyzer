/**
 * 经济看板第 07 节：56 国多圈农田与林线退 2 格实效榜纯域瞬算引擎（issue 2587）。
 * 零 React / CORE 静态值依赖；Core/Trees 经 EconomyContext 形参传入，严格遵守分层与主包体积预算。
 */
import { civs } from '../data';
import { ECO } from '../data/eco';
import { litTreeIds } from './availabilityAge';
import type { EcoData } from './buildSim';
import { applyEffects, baseMods } from './buildSimEffects';
import { computeMultiRingFarmRates, isMuleCartCiv, isSettlementCiv } from './buildSimFarmRings';
import { computeTaskTotalRatePerMin } from './buildSimCampSlots';
import { resolveCivBuildingPop } from './buildSimMechanisms';
import { evaluateMuleRelocate, evaluateWoodlineRefresh, isSettlementBuilding } from './buildSimWoodline';
import { buildCivCampPhysicsSnapshot } from './customBuildPlanner/planCampExpansion';
import { farmCapacityModel, freeEcoTechIds } from './customBuildPlanner/steadyState';
import { validateCustomBuildGoal } from './customBuildPlanner/validateGoal';
import type { EconomyContext } from './dashboardEconomyTypes';
import { readKhitanPastureSpec } from './khitanPasture';
import { productionTechAge } from './productionTechAge';

export const FARM_SCALE_OPTIONS = [12, 24, 36, 48] as const;
export type FarmScale = (typeof FARM_SCALE_OPTIONS)[number];
export const ECON_PHYS_TARGET_AGE = 3 as const;
export const ECON_PHYS_ANCHORS = 2 as const;
export const ECON_PHYS_WALK_TILES = 4 as const;
export const ECON_PHYS_NEAR_TILES = 2 as const;
export const ECON_PHYS_WOOD_WORKERS = 8 as const;
export const ECON_PHYS_WOOD_GROSS = 1200 as const;
export const ECON_PHYS_WOOD_EXTRA_TILES = 2 as const;
export const ECON_PHYS_WOOD_WINDOW_SEC = 600 as const;

const FARM_BASE_TECH_IDS = [202, 203, 14, 13, 213] as const;
const WOOD_BASE_TECH_IDS = [202, 203, 213] as const;
const HANDCART_TECH_ID = 249 as const;
const TIE_EPS = 1e-6;

function resolveLegalTechs(ctx: EconomyContext, civ: string, candidates: readonly number[]): number[] {
  const lit = litTreeIds(ctx.trees, civ, 't');
  const out: number[] = [];
  for (const id of candidates) {
    const tech = ctx.core.techById[id];
    if (!tech || !tech.civs.includes(civ) || !lit.has(id)) continue;
    if (productionTechAge(tech, civ) > ECON_PHYS_TARGET_AGE) continue;
    out.push(id);
  }
  return out;
}

function resolveSandboxTechsForCiv(ctx: EconomyContext, eco: EcoData, civ: string, baseIds: readonly number[], includeHandcart: boolean): {
  readonly legalSelected: readonly number[];
  readonly paidSelected: readonly number[];
  readonly allWithFree: readonly number[];
  readonly hasFreeHandcart: boolean;
  readonly missingHandcart: boolean;
} {
  const free = freeEcoTechIds(eco, civ, ECON_PHYS_TARGET_AGE, false);
  const freeSet = new Set(free);
  const candidates = includeHandcart ? [...baseIds, HANDCART_TECH_ID] : [...baseIds];
  const legalSelected = resolveLegalTechs(ctx, civ, candidates);
  const paidSelected = legalSelected.filter((id) => !freeSet.has(id));
  const allWithFree = [...new Set([...legalSelected, ...free])].sort((a, b) => a - b);
  const hasFreeHandcart = freeSet.has(HANDCART_TECH_ID);
  const missingHandcart = includeHandcart && !legalSelected.includes(HANDCART_TECH_ID) && !hasFreeHandcart;
  return { legalSelected, paidSelected, allWithFree, hasFreeHandcart, missingHandcart };
}

function buildSandboxReplayHref(civ: string, techIds: readonly number[]): string {
  const techPart = techIds.length > 0 ? `&tech=${techIds.join(',')}` : '';
  return `/sandbox?v=1&civ=${encodeURIComponent(civ)}&map=arabia&age=3&bld=109:2${techPart}&prod=83:109:3&hz=25`;
}

function buildNormalizedGoal(ctx: EconomyContext, eco: EcoData, civ: string, techIds: readonly number[]) {
  const v = validateCustomBuildGoal(
    { core: ctx.core, trees: ctx.trees, eco },
    {
      civ,
      targetAge: ECON_PHYS_TARGET_AGE,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      techs: { ecoTechs: [...techIds], loom: 'none' },
      simParams: { walkTiles: ECON_PHYS_WALK_TILES, nearTiles: ECON_PHYS_NEAR_TILES, team: false },
      horizonSec: 1500,
    },
  );
  if (!v.ok) throw new Error(`看板第 07 节归一化失败 (${civ}): ${v.errors.map((e) => e.code).join(',')}`);
  return v.normalized;
}

export function geometricFarmRingCounts(farmCount: number, anchors: number): readonly [number, number, number] {
  const n = Math.max(0, Math.floor(farmCount));
  const a = Math.max(0, Math.floor(anchors));
  if (n <= 0) return [0, 0, 0];
  if (a <= 0) return [0, 0, n];
  const r1 = Math.min(n, 8 * a);
  const r2 = Math.min(n - r1, 12 * a);
  return [r1, r2, n - r1 - r2];
}

export interface FarmRingRankRow {
  readonly civ: string;
  readonly civZh: string;
  readonly rank: number;
  readonly tied: boolean;
  readonly approxCollision: boolean;
  readonly displayDecimals: 2 | 3;
  readonly netFoodPerEcoVil: number;
  readonly grossTotalPerMin: number;
  readonly grossAvgPerVilPerMin: number;
  readonly farmCapacity: number;
  readonly reseedWoodCost: number;
  readonly reseedWoodPerMin: number;
  readonly reseedLumberjacks: number;
  readonly grossDeltaVsNoHcPct: number | null;
  readonly netDeltaVsNoHcPct: number | null;
  readonly hasFreeHandcart: boolean;
  readonly missingHandcart: boolean;
  readonly isKhmer: boolean;
  readonly isBurgundians: boolean;
  readonly isMayans: boolean;
  readonly isPoles: boolean;
  readonly noteZh: string | null;
  readonly sandboxHref: string;
}

export interface FarmRingsLeaderboardResult {
  readonly farmCount: FarmScale;
  readonly withHandcart: boolean;
  readonly ringCounts: readonly [number, number, number];
  readonly ranked: readonly FarmRingRankRow[];
  readonly maxNetFoodPerEcoVil: number;
  readonly khitansExcluded: {
    readonly civ: 'Khitans';
    readonly civZh: string;
    readonly sandboxHref: string;
    readonly reasonZh: string;
    readonly pastureRef?: {
      readonly woodCost: number;
      readonly castleFood: number;
      readonly woodPer100Food: number;
      readonly heavyPlowWoodPer100Food: number;
      readonly footprintTiles: number;
      readonly maxWorkers: number;
      readonly tilesPerWorker: number;
      readonly annexBuilding: number;
    };
  };
}

interface RawFarmMetrics {
  readonly civ: string;
  readonly civZh: string;
  readonly netFoodPerEcoVil: number;
  readonly grossTotalPerMin: number;
  readonly grossAvgPerVilPerMin: number;
  readonly farmCapacity: number;
  readonly reseedWoodCost: number;
  readonly reseedWoodPerMin: number;
  readonly reseedLumberjacks: number;
  readonly hasFreeHandcart: boolean;
  readonly missingHandcart: boolean;
  readonly sandboxHref: string;
}

function evalSingleCivFarm(ctx: EconomyContext, eco: EcoData, civ: string, civZh: string, farmCount: FarmScale, withHandcart: boolean): RawFarmMetrics {
  const { legalSelected, paidSelected, allWithFree, hasFreeHandcart, missingHandcart } = resolveSandboxTechsForCiv(ctx, eco, civ, FARM_BASE_TECH_IDS, withHandcart);
  const goal = buildNormalizedGoal(ctx, eco, civ, legalSelected);
  const phys = buildCivCampPhysicsSnapshot(eco, goal, allWithFree, ECON_PHYS_TARGET_AGE);
  const f = phys.farm;
  const farmRes = computeMultiRingFarmRates({
    farmCount,
    farmAnchors: ECON_PHYS_ANCHORS,
    workRate: f.workRate,
    carry: f.carry,
    speed: f.speed,
    nearTiles: f.nearTiles,
    farmNoWalk: f.farmNoWalk,
    depositBonusMul: f.depositBonusMul,
    resolveEffectiveRate: f.resolveEffectiveRate,
  });
  const capModel = farmCapacityModel({ core: ctx.core, trees: ctx.trees, eco }, goal);
  const farmCapacity = capModel.capacityFor([...allWithFree]);
  const wp = phys.byTask.wood;
  const woodRatePerVil =
    (computeTaskTotalRatePerMin({
      task: 'wood',
      workerCount: 4,
      effectiveCamps: 1,
      workRate: wp.workRate,
      carry: wp.carry,
      speed: wp.speed,
      walkTiles: ECON_PHYS_WALK_TILES,
      fallbackTcTiles: phys.siteDistances.wood,
    }) *
      wp.depositBonusMul) /
    4;
  const reseedWoodPerMin = farmRes.totalPerMin * (f.farmWood / farmCapacity);
  const reseedLumberjacks = woodRatePerVil > 1e-9 ? reseedWoodPerMin / woodRatePerVil : 0;
  const netFoodPerEcoVil = farmRes.totalPerMin / (farmCount + reseedLumberjacks);
  // 沙盘深链仅透传文明在城堡合法的非免费科技（契丹不进此分支）
  return {
    civ,
    civZh,
    netFoodPerEcoVil,
    grossTotalPerMin: farmRes.totalPerMin,
    grossAvgPerVilPerMin: farmRes.avgPerVilPerMin,
    farmCapacity,
    reseedWoodCost: f.farmWood,
    reseedWoodPerMin,
    reseedLumberjacks,
    hasFreeHandcart,
    missingHandcart,
    sandboxHref: buildSandboxReplayHref(civ, paidSelected),
  };
}

function buildFarmNoteZh(civ: string, withHandcart: boolean, hasFreeHandcart: boolean, missingHandcart: boolean): string | null {
  const parts: string[] = [];
  if (hasFreeHandcart) parts.push('免费自带手推车');
  if (missingHandcart) parts.push('无手推车');
  if (civ === 'Burgundians') parts.push('马轭只计一次。');
  if (civ === 'Mayans') parts.push('已按 1.15 倍农田储量折算补种。');
  if (civ === 'Khmer' && withHandcart) parts.push('农田毛产 +0.0%。净食微升仅来自补种伐木效率提升，非整局科技总收益。');
  if (civ === 'Poles') parts.push('已计大庄园首圈，建田即时 10% 收获未计入。');
  return parts.length > 0 ? parts.join(' ') : null;
}

/** 计算 55 国正式多圈农田排行（契丹剔除并单列置底）。 */
export function computeFarmRingsLeaderboard(ctx: EconomyContext, farmCount: FarmScale, withHandcart: boolean): FarmRingsLeaderboardResult {
  const eco = ECO as EcoData;
  const rawList: (RawFarmMetrics & { readonly grossDelta: number | null; readonly netDelta: number | null })[] = [];
  let khitansZh = '契丹';
  for (const c of civs) {
    if (c.en === 'Khitans') {
      khitansZh = c.zh;
      continue;
    }
    const cur = evalSingleCivFarm(ctx, eco, c.en, c.zh, farmCount, withHandcart);
    let grossDelta: number | null = null;
    let netDelta: number | null = null;
    if (withHandcart) {
      const noHc = evalSingleCivFarm(ctx, eco, c.en, c.zh, farmCount, false);
      grossDelta = noHc.grossTotalPerMin > 1e-9 ? ((cur.grossTotalPerMin - noHc.grossTotalPerMin) / noHc.grossTotalPerMin) * 100 : 0;
      netDelta = noHc.netFoodPerEcoVil > 1e-9 ? ((cur.netFoodPerEcoVil - noHc.netFoodPerEcoVil) / noHc.netFoodPerEcoVil) * 100 : 0;
    }
    rawList.push({ ...cur, grossDelta, netDelta });
  }
  rawList.sort((a, b) => {
    const diff = b.netFoodPerEcoVil - a.netFoodPerEcoVil;
    if (Math.abs(diff) > TIE_EPS) return diff;
    return a.civ.localeCompare(b.civ);
  });

  // 竞争排名 + 2 位/3 位同显检测与近似标识
  const ranks: number[] = [];
  const tiedFlags: boolean[] = Array(rawList.length).fill(false);
  for (let i = 0; i < rawList.length; i++) {
    if (i > 0 && Math.abs(rawList[i]!.netFoodPerEcoVil - rawList[i - 1]!.netFoodPerEcoVil) <= TIE_EPS) {
      ranks.push(ranks[i - 1]!);
      tiedFlags[i] = true;
      tiedFlags[i - 1] = true;
    } else {
      ranks.push(i + 1);
    }
  }
  const decimals: (2 | 3)[] = Array(rawList.length).fill(2);
  const approxFlags: boolean[] = Array(rawList.length).fill(false);
  for (let i = 0; i < rawList.length; i++) {
    for (let j = i + 1; j < rawList.length; j++) {
      const a = rawList[i]!;
      const b = rawList[j]!;
      if (Math.abs(a.netFoodPerEcoVil - b.netFoodPerEcoVil) <= TIE_EPS) continue;
      if (a.netFoodPerEcoVil.toFixed(2) === b.netFoodPerEcoVil.toFixed(2)) {
        decimals[i] = 3;
        decimals[j] = 3;
        if (a.netFoodPerEcoVil.toFixed(3) === b.netFoodPerEcoVil.toFixed(3)) {
          approxFlags[i] = true;
          approxFlags[j] = true;
        }
      }
    }
  }

  const ranked: FarmRingRankRow[] = rawList.map((row, idx) => ({
    civ: row.civ,
    civZh: row.civZh,
    rank: ranks[idx]!,
    tied: tiedFlags[idx]!,
    approxCollision: approxFlags[idx]!,
    displayDecimals: decimals[idx]!,
    netFoodPerEcoVil: row.netFoodPerEcoVil,
    grossTotalPerMin: row.grossTotalPerMin,
    grossAvgPerVilPerMin: row.grossAvgPerVilPerMin,
    farmCapacity: row.farmCapacity,
    reseedWoodCost: row.reseedWoodCost,
    reseedWoodPerMin: row.reseedWoodPerMin,
    reseedLumberjacks: row.reseedLumberjacks,
    grossDeltaVsNoHcPct: row.grossDelta,
    netDeltaVsNoHcPct: row.netDelta,
    hasFreeHandcart: row.hasFreeHandcart,
    missingHandcart: row.missingHandcart,
    isKhmer: row.civ === 'Khmer',
    isBurgundians: row.civ === 'Burgundians',
    isMayans: row.civ === 'Mayans',
    isPoles: row.civ === 'Poles',
    noteZh: buildFarmNoteZh(row.civ, withHandcart, row.hasFreeHandcart, row.missingHandcart),
    sandboxHref: row.sandboxHref,
  }));

  const khitanTechs = resolveLegalTechs(ctx, 'Khitans', [202, 203, 213, ...(withHandcart ? [HANDCART_TECH_ID] : [])]);
  const khitanSpec = readKhitanPastureSpec(eco);
  const castleFood = khitanSpec ? khitanSpec.ageFood[2] : null;
  const castleWoodPer100 = khitanSpec && castleFood ? (khitanSpec.woodCost / castleFood) * 100 : null;
  const heavyPlowWoodPer100 = (60 / 375) * 100;
  return {
    farmCount,
    withHandcart,
    ringCounts: geometricFarmRingCounts(farmCount, ECON_PHYS_ANCHORS),
    ranked,
    maxNetFoodPerEcoVil: ranked[0]?.netFoodPerEcoVil ?? 1,
    khitansExcluded: {
      civ: 'Khitans',
      civZh: khitansZh,
      sandboxHref: buildSandboxReplayHref('Khitans', khitanTechs),
      reasonZh: '双牧民稳态产食速率待客户端实测。农田榜只排 55 国，契丹不计名次。',
      ...(khitanSpec && castleFood !== null && castleWoodPer100 !== null
        ? {
            pastureRef: {
              woodCost: khitanSpec.woodCost,
              castleFood,
              woodPer100Food: castleWoodPer100,
              heavyPlowWoodPer100Food: heavyPlowWoodPer100,
              footprintTiles: khitanSpec.footprintTiles,
              maxWorkers: khitanSpec.maxWorkers,
              tilesPerWorker: (khitanSpec.footprintTiles * khitanSpec.footprintTiles) / khitanSpec.maxWorkers,
              annexBuilding: khitanSpec.annexBuilding,
            },
          }
        : {}),
    },
  };
}

export interface WoodlineRetreatRankRow {
  readonly civ: string;
  readonly civZh: string;
  readonly rank: number;
  readonly tied: boolean;
  readonly approxCollision: boolean;
  readonly displayDecimals: 2 | 3;
  readonly actionKind: 'mule_relocate' | 'refresh_camp' | 'refresh_settlement';
  readonly actionLabelZh: '骡车前移' | '刷新伐木场' | '刷新聚落';
  readonly campCostWood: number;
  readonly downtimeSec: number | null;
  readonly expectedNetGainWood: number;
  readonly recoveredWoodPerMin: number;
  readonly shouldAct: boolean;
  readonly verdictLabelZh: '可前移' | '可刷新' | '收益微弱' | '不建议刷新';
  readonly verdictSubZh: string | null;
  readonly settlementPopBonus: number;
  readonly noteZh: string | null;
  readonly sandboxHref: string;
}

export interface WoodlineRetreatLeaderboardResult {
  readonly ranked: readonly WoodlineRetreatRankRow[];
  readonly maxNetGainWood: number;
}

function resolveUnit1808SpeedMul(eco: EcoData, civ: string, allTechs: readonly number[]): number {
  const m = baseMods();
  const rows = (eco.civEco[civ] ?? []).filter((r) => r.source !== 'team' && r.age <= ECON_PHYS_TARGET_AGE);
  for (const r of rows) {
    applyEffects(
      m,
      r.effects.filter((e) => e.kind !== 'freeTech'),
    );
  }
  const applied = new Set<number>();
  for (const id of allTechs) {
    if (applied.has(id)) continue;
    applied.add(id);
    const et = eco.ecoTechs[id];
    if (et) applyEffects(m, et.effects);
  }
  return m.unitSpeed['unit:1808'] ?? 1;
}

/** 计算 56 国「8 伐木农、单区 1,200 木退 2 格、600s 观察窗」林线实效榜。 */
export function computeWoodlineRetreatLeaderboard(ctx: EconomyContext): WoodlineRetreatLeaderboardResult {
  const eco = ECO as EcoData;
  const rows: Omit<WoodlineRetreatRankRow, 'rank' | 'tied' | 'approxCollision' | 'displayDecimals'>[] = [];
  for (const c of civs) {
    const { legalSelected, paidSelected, allWithFree } = resolveSandboxTechsForCiv(ctx, eco, c.en, WOOD_BASE_TECH_IDS, false);
    const goal = buildNormalizedGoal(ctx, eco, c.en, legalSelected);
    const phys = buildCivCampPhysicsSnapshot(eco, goal, allWithFree, ECON_PHYS_TARGET_AGE);
    const wp = phys.byTask.wood;
    const isMule = isMuleCartCiv(c.en);
    const isSett = isSettlementCiv(c.en) || isSettlementBuilding(wp.campBuildingId);
    const mayanWoodMul = wp.mayanMul;
    let expectedNetGainWood: number;
    let recoveredWoodPerMin: number;
    let shouldAct: boolean;
    let downtimeSec: number | null = null;
    if (isMule) {
      const unit1808SpeedMul = resolveUnit1808SpeedMul(eco, c.en, allWithFree);
      const res = evaluateMuleRelocate({
        campId: 1,
        zoneIndex: 0,
        buildingId: 1808,
        campTask: 'wood',
        campStatus: 'active',
        zoneWorkerCount: ECON_PHYS_WOOD_WORKERS,
        grossWoodExtracted: ECON_PHYS_WOOD_GROSS,
        extraWoodlineTiles: ECON_PHYS_WOOD_EXTRA_TILES,
        alreadyRelocating: false,
        workRate: wp.workRate,
        carry: wp.carry,
        speed: wp.speed,
        depositBonusMul: wp.depositBonusMul,
        mayanWoodMul,
        walkTiles: ECON_PHYS_WALK_TILES,
        unit1808SpeedMul,
        remainingWindowSec: ECON_PHYS_WOOD_WINDOW_SEC,
      });
      expectedNetGainWood = res.expectedNetGain;
      recoveredWoodPerMin = res.deltaGrossRatePerSec * 60;
      shouldAct = res.shouldRelocate;
      downtimeSec = res.downtimeSec;
    } else {
      const res = evaluateWoodlineRefresh({
        campId: 1,
        zoneIndex: 0,
        buildingId: wp.campBuildingId,
        zoneWorkerCount: ECON_PHYS_WOOD_WORKERS,
        grossWoodExtracted: ECON_PHYS_WOOD_GROSS,
        extraWoodlineTiles: ECON_PHYS_WOOD_EXTRA_TILES,
        refreshInFlight: false,
        workRate: wp.workRate,
        carry: wp.carry,
        speed: wp.speed,
        depositBonusMul: wp.depositBonusMul,
        mayanWoodMul,
        walkTiles: ECON_PHYS_WALK_TILES,
        campCost: wp.campCost,
        campBuildTimeSec: wp.campBuildTimeSec,
        builderMultiplier: phys.builderMultiplier,
        remainingWindowSec: ECON_PHYS_WOOD_WINDOW_SEC,
      });
      expectedNetGainWood = res.expectedNetGain;
      recoveredWoodPerMin = res.deltaGrossRatePerSec * 60;
      shouldAct = res.shouldRefresh;
    }
    const campCostWood = isMule ? 0 : wp.campCost.wood;
    const settlementPopBonus = isSett ? resolveCivBuildingPop(eco, c.en, 2556) : 0;
    const actionKind = isMule ? 'mule_relocate' : isSett ? 'refresh_settlement' : 'refresh_camp';
    const actionLabelZh = isMule ? '骡车前移' : isSett ? '刷新聚落' : '刷新伐木场';
    const verdictLabelZh = shouldAct ? (isMule ? '可前移' : '可刷新') : expectedNetGainWood > 0 ? '收益微弱' : '不建议刷新';
    const verdictSubZh = !shouldAct && expectedNetGainWood > 0 ? '不建议刷新' : null;
    const noteZh = settlementPopBonus > 0 ? `聚落附带的 +${settlementPopBonus} 人口价值未折入木材。` : null;
    rows.push({
      civ: c.en,
      civZh: c.zh,
      actionKind,
      actionLabelZh,
      campCostWood,
      downtimeSec,
      expectedNetGainWood,
      recoveredWoodPerMin,
      shouldAct,
      verdictLabelZh,
      verdictSubZh,
      settlementPopBonus,
      noteZh,
      sandboxHref: buildSandboxReplayHref(c.en, paidSelected),
    });
  }

  rows.sort((a, b) => {
    const diff = b.expectedNetGainWood - a.expectedNetGainWood;
    if (Math.abs(diff) > TIE_EPS) return diff;
    return a.civ.localeCompare(b.civ);
  });

  const ranks: number[] = [];
  const tiedFlags: boolean[] = Array(rows.length).fill(false);
  for (let i = 0; i < rows.length; i++) {
    if (i > 0 && Math.abs(rows[i]!.expectedNetGainWood - rows[i - 1]!.expectedNetGainWood) <= TIE_EPS) {
      ranks.push(ranks[i - 1]!);
      tiedFlags[i] = true;
      tiedFlags[i - 1] = true;
    } else {
      ranks.push(i + 1);
    }
  }
  const decimals: (2 | 3)[] = Array(rows.length).fill(2);
  const approxFlags: boolean[] = Array(rows.length).fill(false);
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i]!;
      const b = rows[j]!;
      if (Math.abs(a.expectedNetGainWood - b.expectedNetGainWood) <= TIE_EPS) continue;
      if (a.expectedNetGainWood.toFixed(2) === b.expectedNetGainWood.toFixed(2)) {
        decimals[i] = 3;
        decimals[j] = 3;
        if (a.expectedNetGainWood.toFixed(3) === b.expectedNetGainWood.toFixed(3)) {
          approxFlags[i] = true;
          approxFlags[j] = true;
        }
      }
    }
  }

  const ranked: WoodlineRetreatRankRow[] = rows.map((row, idx) => ({
    ...row,
    rank: ranks[idx]!,
    tied: tiedFlags[idx]!,
    approxCollision: approxFlags[idx]!,
    displayDecimals: decimals[idx]!,
  }));
  return { ranked, maxNetGainWood: Math.max(1, ranked[0]?.expectedNetGainWood ?? 1) };
}
