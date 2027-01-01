/**
 * 竞技场第 4 专题「反直帝：塔爆与破墙奇袭」主领域入口（issue 2662）。
 * 包含物理样本读取、塔爆施工续航与射程覆盖，并重导出编解码与攻城/箭雨子模块。
 */
import type { Core } from '../data';
import { ECO } from '../data/eco';
import { simulateBuilding } from './buildingSim';
import { calculateConstruction, type ConstructionConfig } from './construction';
import { GARRISON_TECH_DATA } from './garrisonTechs';
import { evaluateRangeCoverage } from './mapAnalysisCombat';
import type { MapMatchSize, MapPhysicalModel, MapSpatialRouteId, TileRange } from './mapModelTypes';
import { gatherModel } from './realCost';
import { makeSimContext, simulate } from './simulator';
import {
  type AntiFiDistTier,
  type AntiFiRole,
  type AntiFiState,
} from './strategyArenaAntiFastImperialCodec';
import {
  buildRefDeltas,
  siegeAt,
  type AntiFiDeltaInfo,
} from './strategyArenaAntiFastImperialCombat';
import { findSpatialRouteMetric, readKnownWalkableMetric, techUsableInAge } from './strategyMatrixHelpers';
import type { Trees } from './types';
import { unitCost } from './unitCost';

export * from './strategyArenaAntiFastImperialCodec';
export * from './strategyArenaAntiFastImperialCombat';

export interface AntiFiRouteSnapshot {
  readonly routeId: MapSpatialRouteId;
  readonly label: string;
  readonly status: 'known' | 'unknown' | 'loading';
  readonly range: TileRange | null;
  readonly selectedTiles: number | null;
}

export interface AntiFiTowerCoverage {
  readonly status: 'covered' | 'seedDependent' | 'outOfRange' | 'unknown';
  readonly rangeTiles: number | null;
  readonly shotP10: number | null;
  readonly shotP50: number | null;
  readonly shotP90: number | null;
  readonly marginP10: number | null;
  readonly marginP50: number | null;
  readonly marginP90: number | null;
  readonly forwardCount: number | null;
  readonly totalSpawns: number | null;
  readonly forwardPct: number | null;
  readonly within8Count: number | null;
  readonly within8Total: number | null;
  readonly within8Pct: number | null;
}

export interface AntiFiSustainRow {
  readonly nth: 2 | 3 | 5 | 8;
  readonly needStone: number;
  readonly waitSec: number | null;
  readonly insufficientMine: boolean;
}

export interface AntiFiTrushLedger {
  readonly towerId: 79 | 1665;
  readonly towerZh: string;
  readonly isDonjon: boolean;
  readonly woodCost: number;
  readonly stoneCost: number;
  readonly hp: number;
  readonly buildSec: number;
  readonly build4Sec: number;
  readonly startStone: number;
  readonly mineStone: number;
  readonly maxTowers: number;
  readonly stoneTechIds: readonly number[];
  readonly stoneTechNote: string | null;
  readonly stoneRatePerMin1: number;
  readonly stoneRatePerMinBack: number;
  readonly polishGoldPerMinBack: number | null;
  readonly sustainRows: readonly AntiFiSustainRow[];
  readonly hasBurgundianDouble: boolean;
  readonly isBohemianFree: boolean;
  readonly isIncaCastleNote: boolean;
  readonly isSaxonNote: boolean;
  readonly isTupiPopNote: boolean;
  readonly coverage: AntiFiTowerCoverage;
  readonly marchSec: number | null;
  readonly arrivalSec: number | null;
  readonly feudalBenchmarks: readonly { readonly label: string; readonly seconds: number }[];
  readonly deltas: readonly AntiFiDeltaInfo[];
}

/** 仅累加 ECO.civEco 中 age === 1 && kind === 'res' && res === 2 && op === 'add'（避开 res:93 重复计入）。 */
export function getCivStartStone(civ: string): number {
  let stone = 200;
  for (const row of ECO.civEco[civ] ?? []) {
    if (row.source === 'team' || row.age !== 1) continue;
    for (const e of row.effects) {
      if (e.kind === 'res' && e.res === 2 && e.op === 'add' && typeof e.v === 'number') {
        stone += e.v;
      }
    }
  }
  return stone;
}

function feudalFreeIds(civ: string, withStone = true): number[] {
  const c = Object.hasOwn(GARRISON_TECH_DATA.civs, civ) ? GARRISON_TECH_DATA.civs[civ] : undefined;
  if (!c) return [];
  return [...new Set(c.free.filter((id) => {
    const t = !c.disabled.includes(id) ? ECO.ecoTechs[id] as { age?: number; effects?: readonly { kind?: string; attr?: string; target?: string }[] } | undefined : undefined;
    return !!t && (t.age ?? 99) <= 2 && !!t.effects?.some((x) => (x.kind === 'attr' && x.attr === 'speed' && x.target === 'class:4') || (withStone && x.target === 'task:stone'));
  }))].sort((a, b) => a - b);
}

/** 显式提取封建采石科技 ID：合并文明免费采石/推车科技；勃艮第可选 [278, 279]。 */
export function resolveTrushStoneTechIds(civ: string, sm: 0 | 1 | 2): number[] {
  const base = civ === 'Burgundians' ? (sm === 2 ? [278, 279] : sm === 1 ? [278] : []) : (sm >= 1 ? [278] : []);
  return [...new Set([...base, ...feudalFreeIds(civ)])].sort((a, b) => a - b);
}

export function getAntiFiRouteSnapshot(
  model: MapPhysicalModel | null,
  size: MapMatchSize,
  role: AntiFiRole,
  tier: AntiFiDistTier,
  invalid = false,
): AntiFiRouteSnapshot {
  const effectiveRole: AntiFiRole = size === '3v3' || size === '4v4' ? role : 'flank';
  const routeId: MapSpatialRouteId = size === '1v1'
    ? 'solo_to_enemy_wall'
    : effectiveRole === 'pocket' ? 'pocket_to_same_enemy_flank_wall' : 'flank_to_direct_enemy_wall';
  const label = size === '1v1' ? '己门至敌墙' : effectiveRole === 'pocket' ? '内家至敌边墙' : '边家至敌边墙';
  if (invalid) return { routeId, label, status: 'unknown', range: null, selectedTiles: null };
  if (!model) return { routeId, label, status: 'loading', range: null, selectedTiles: null };
  const hit = readKnownWalkableMetric(findSpatialRouteMetric(model, routeId));
  if (!hit) return { routeId, label, status: 'unknown', range: null, selectedTiles: null };
  const r = hit.range;
  const selectedTiles = tier === 'p10' ? r.min : tier === 'p90' ? r.max : r.typical;
  return { routeId, label, status: 'known', range: r, selectedTiles };
}

/** 标准隔墙射程评估：传 inner 净距 + wallThicknessTiles(1) + outerOffset(0)，严禁二次加厚。 */
export function evaluateAntiFiTowerCoverage(
  core: Core,
  trees: Trees,
  model: MapPhysicalModel | null,
  civ: string,
  fletching: boolean,
): AntiFiTowerCoverage {
  const towerId = civ === 'Sicilians' ? 1665 : 79;
  const ges = model?.goldExposureStats;
  const forwardCount = ges ? ges.sectorCounts.forward : null;
  const totalSpawns = ges ? ges.totalSpawns : null;
  const forwardPct = ges && ges.totalSpawns > 0 ? (ges.sectorCounts.forward / ges.totalSpawns) * 100 : null;
  const w8 = model?.enclosureProfile?.frontGoldWithin8Ratio;
  const within8Count = w8?.count ?? null;
  const within8Total = w8?.total ?? null;
  const within8Pct = w8 && w8.total > 0 ? (w8.count / w8.total) * 100 : null;

  if (!model) {
    return {
      status: 'unknown', rangeTiles: null, shotP10: null, shotP50: null, shotP90: null,
      marginP10: null, marginP50: null, marginP90: null,
      forwardCount, totalSpawns, forwardPct, within8Count, within8Total, within8Pct,
    };
  }
  const techIds = fletching && techUsableInAge(core, trees, civ, 199, 2) ? [199] : [];
  const res = evaluateRangeCoverage({ core, trees }, {
    buildingId: towerId,
    civ,
    age: 2,
    techIds,
    targetDistanceInsideWall: model.distances.mainGoldToWallTiles,
    wallThicknessTiles: model.topology.wallThicknessTiles,
    wallExternalSetbackTiles: 0,
  });
  return {
    status: res.status === 'unavailable' ? 'unknown' : res.status,
    rangeTiles: res.effectiveRange,
    shotP10: res.effectiveShotDistance?.min ?? null,
    shotP50: res.effectiveShotDistance?.typical ?? null,
    shotP90: res.effectiveShotDistance?.max ?? null,
    marginP10: res.marginByDistanceTier?.min ?? null,
    marginP50: res.marginByDistanceTier?.typical ?? null,
    marginP90: res.marginByDistanceTier?.max ?? null,
    forwardCount, totalSpawns, forwardPct, within8Count, within8Total, within8Pct,
  };
}

export function computeTrushLedger(
  core: Core,
  trees: Trees,
  state: AntiFiState,
  civ: string,
  route: AntiFiRouteSnapshot,
  model: MapPhysicalModel | null,
): AntiFiTrushLedger {
  const towerId: 79 | 1665 = civ === 'Sicilians' ? 1665 : 79;
  const tower = core.buildingById[towerId]!;
  const simCtx = makeSimContext(core.techs, trees);
  const cost = unitCost(tower, civ, 2, []).cost;
  const woodCost = Math.round(cost.Wood ?? 0);
  const stoneCost = Math.round(cost.Stone ?? 0);
  const hp = Math.round(simulateBuilding(simCtx, tower, civ, 2, new Set()).hp);

  const cCfg: ConstructionConfig = {
    buildingId: towerId, civ, age: 2, techs: [], builders: String(state.tb),
    baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0',
  };
  const cRes = calculateConstruction({ core, trees }, cCfg);
  const buildSec = cRes.target?.seconds ?? 0;
  const c4 = calculateConstruction({ core, trees }, { ...cCfg, builders: '4' });
  const build4Sec = c4.target?.seconds ?? 0;

  const startStone = getCivStartStone(civ);
  const mineStone = civ === 'Mayans' ? 1750 * 1.15 : 1750;
  const maxTowers = stoneCost > 0 ? Math.floor((startStone + mineStone) / stoneCost) : 0;

  const stoneTechIds = resolveTrushStoneTechIds(civ, state.sm);
  const gm = gatherModel(2, civ, { walkTiles: 3, techIds: new Set(stoneTechIds) });
  const rate1PerSec = gm.rate.stone;
  const stoneRatePerMin1 = rate1PerSec * 60;
  const stoneRatePerMinBack = stoneRatePerMin1 * state.sv;
  const polishGoldPerMinBack = civ === 'Poles' ? stoneRatePerMinBack / 3 : null;

  const sustainRows: AntiFiSustainRow[] = ([2, 3, 5, 8] as const).map((nth) => {
    const needStone = Math.max(0, nth * stoneCost - startStone);
    if (needStone === 0) return { nth, needStone, waitSec: 0, insufficientMine: false };
    if (needStone > mineStone) return { nth, needStone, waitSec: null, insufficientMine: true };
    const waitSec = stoneRatePerMinBack > 0 ? (needStone / rate1PerSec) / state.sv : null;
    return { nth, needStone, waitSec, insufficientMine: false };
  });

  const coverage = evaluateAntiFiTowerCoverage(core, trees, model, civ, state.fl);
  const feudalSpeedTechIds = feudalFreeIds(civ, false);
  const vilSpd = simulate(simCtx, core.unitById[83]!, civ, 2, new Set(feudalSpeedTechIds), new Set()).spd;
  const marchSec = route.selectedTiles !== null ? route.selectedTiles / vilSpd : null;
  const arrivalSec = marchSec !== null ? state.ft * 60 + marchSec + buildSec : null;
  const deltas = arrivalSec !== null ? buildRefDeltas(arrivalSec, state.ref) : [];
  const freeStoneIds = feudalFreeIds(civ);
  const stoneTechNote = freeStoneIds.includes(278)
    ? '采石术 · 免费'
    : feudalSpeedTechIds.includes(213)
      ? '独轮推车 · 免费'
      : civ === 'Burgundians' && state.sm === 2
        ? '双层采石术'
        : null;

  const feudalBenchmarks = [
    { label: '库曼 1 空冲车', seconds: siegeAt(core, trees, 1258, 117, 1, 'Cumans', [], 2, 0).seconds ?? 40 },
    { label: '库曼 1 冲车驻 4 步兵', seconds: siegeAt(core, trees, 1258, 117, 1, 'Cumans', [], 2, 4).seconds ?? 30 },
    { label: '4 名封建村民', seconds: siegeAt(core, trees, 83, 117, 4, '', [], 2, 0).seconds ?? 88 },
    { label: '6 名萨拉森步弓', seconds: siegeAt(core, trees, 4, 117, 6, 'Saracens', [], 2, 0).seconds ?? 118 },
    { label: '4 名通用武士', seconds: siegeAt(core, trees, 75, 117, 4, '', [], 2, 0).seconds ?? 268 },
    { label: '6 名通用步弓', seconds: siegeAt(core, trees, 4, 117, 6, '', [], 2, 0).seconds ?? 358 },
  ];

  return {
    towerId, towerZh: tower.zh, isDonjon: towerId === 1665,
    woodCost, stoneCost, hp, buildSec, build4Sec,
    startStone, mineStone, maxTowers, stoneTechIds,
    stoneTechNote,
    stoneRatePerMin1, stoneRatePerMinBack, polishGoldPerMinBack, sustainRows,
    hasBurgundianDouble: civ === 'Burgundians',
    isBohemianFree: civ === 'Bohemians',
    isIncaCastleNote: civ === 'Incas',
    isSaxonNote: civ === 'Saxons',
    isTupiPopNote: civ === 'Tupi',
    coverage, marchSec, arrivalSec, feudalBenchmarks, deltas,
  };
}
