/** issue 1795：1v1 看板破阈值视图的共享计算池、缓存与确定性链接原语。 */
import type { Core } from '../data';
import { buildBuildingCivRankBase, projectBuildingCivRank, type BuildingCivRankContext, type BuildingCivRankResult } from './buildingCivRank';
import { buildingRankAgeBounds, buildingRankCategory, supportsBuildingCivRank } from './buildingCivRankMeta';
import { RANK_EPS } from './civRankShared';
import { fmtSide } from './duelState';
import { baseUnit } from './family';
import { makeSimContext, type SimContext } from './simulator';
import type { Building, Trees, Unit } from './types';
import { buildUnitCivRank, quantizeRankMetric, supportsUnitCivRank, unitRankAgeBounds, type UnitCivRankResult, type UnitCivRankRow } from './unitCivRank';
import type { RankMetricCol } from './unitCivRankMeta';
import { upgradeLine } from './units';

export const CEILINGS_MAX_LEADERS = 6;
const TRADE_UNIT_IDS = new Set<number>([17, 128]);
const TRADE_BUILDING_IDS = new Set<number>([1754]);
export type CeilingsAge = 4 | 3 | 2;

export interface CeilingsUnitSideRow {
  civ: string;
  selTechIds: number[];
  simTechIds: number[];
  activeUnmodeledTechIds: number[];
}

export interface CeilingsBuildingSideRow {
  civ: string;
  simTechIds: number[];
}

export interface CeilingsPool {
  core: Core;
  trees: Trees;
  simCtx: SimContext;
  buildingCtx: BuildingCivRankContext;
  units: Unit[];
  buildings: Building[];
  defensiveBuildings: Building[];
  otherBuildings: Building[];
  unitRanksByAge: Map<number, Map<number, UnitCivRankResult>>;
  defensiveBuildingRanksByAge: Map<number, Map<number, BuildingCivRankResult>>;
  otherBuildingRanksByAge: Map<number, Map<number, BuildingCivRankResult>>;
  singleUnitRanks: Map<string, UnitCivRankResult>;
  singleBuildingRanks: Map<string, BuildingCivRankResult>;
}

const poolCache = new WeakMap<Core, CeilingsPool>();

function createPool(core: Core, trees: Trees): CeilingsPool {
  const units = core.units.filter((u) => supportsUnitCivRank(u, false, false) && !TRADE_UNIT_IDS.has(u.id));
  const buildings = core.buildings.filter((b) => supportsBuildingCivRank(b) && !TRADE_BUILDING_IDS.has(b.id));
  const defensiveBuildings = buildings.filter((b) => {
    const category = buildingRankCategory(b);
    return category === 'A' || category === 'B';
  });
  const defensiveIds = new Set(defensiveBuildings.map((b) => b.id));
  return {
    core,
    trees,
    simCtx: makeSimContext(core.techs, trees),
    buildingCtx: { core, trees },
    units,
    buildings,
    defensiveBuildings,
    otherBuildings: buildings.filter((b) => !defensiveIds.has(b.id)),
    unitRanksByAge: new Map(),
    defensiveBuildingRanksByAge: new Map(),
    otherBuildingRanksByAge: new Map(),
    singleUnitRanks: new Map(),
    singleBuildingRanks: new Map(),
  };
}

/** 以核心目录对象为键缓存计算池；科技树引用变化时重建，便于测试注入合成夹具。 */
export function getCeilingsPool(core: Core, trees: Trees): CeilingsPool {
  const cached = poolCache.get(core);
  if (cached && cached.trees === trees) return cached;
  const created = createPool(core, trees);
  poolCache.set(core, created);
  return created;
}

function computeUnitRanks(pool: CeilingsPool, age: number): Map<number, UnitCivRankResult> {
  const out = new Map<number, UnitCivRankResult>();
  for (const u of pool.units) {
    if (unitRankAgeBounds(u).minAge > age) continue;
    const res = buildUnitCivRank(pool.simCtx, u, age);
    if (res.age === age && res.rows.length >= 2) out.set(u.id, res);
  }
  return out;
}

function computeBuildingRanks(pool: CeilingsPool, age: number, source: readonly Building[]): Map<number, BuildingCivRankResult> {
  const out = new Map<number, BuildingCivRankResult>();
  for (const b of source) {
    if (buildingRankAgeBounds(b, pool.trees).minAge > age) continue;
    const res = projectBuildingCivRank(buildBuildingCivRankBase(pool.buildingCtx, b, age), { status: 'idle' });
    if (res.age === age && res.rows.length >= 2) out.set(b.id, res);
  }
  return out;
}

function cachedAgeMap<T>(cache: Map<number, Map<number, T>>, age: number, compute: () => Map<number, T>): Map<number, T> {
  const hit = cache.get(age);
  if (hit) return hit;
  const made = compute();
  cache.set(age, made);
  return made;
}

export function getCeilingsUnitRanks(pool: CeilingsPool, age: number): Map<number, UnitCivRankResult> {
  return cachedAgeMap(pool.unitRanksByAge, age, () => computeUnitRanks(pool, age));
}

export function getCeilingsDefensiveBuildingRanks(pool: CeilingsPool, age: number): Map<number, BuildingCivRankResult> {
  return cachedAgeMap(pool.defensiveBuildingRanksByAge, age, () => computeBuildingRanks(pool, age, pool.defensiveBuildings));
}

function getCeilingsOtherBuildingRanks(pool: CeilingsPool, age: number): Map<number, BuildingCivRankResult> {
  return cachedAgeMap(pool.otherBuildingRanksByAge, age, () => computeBuildingRanks(pool, age, pool.otherBuildings));
}

export function getCeilingsBuildingRanks(pool: CeilingsPool, age: number, includeOtherBuildings: boolean): Map<number, BuildingCivRankResult> {
  const merged = new Map(getCeilingsDefensiveBuildingRanks(pool, age));
  if (includeOtherBuildings) for (const [id, rank] of getCeilingsOtherBuildingRanks(pool, age)) merged.set(id, rank);
  return merged;
}

/** 单实体按需计算，避免早一时代清单为少数条目整时代预热全部排行。 */
export function getSingleUnitRank(pool: CeilingsPool, u: Unit, age: number): UnitCivRankResult {
  const key = `${age}:${u.id}`;
  const hit = pool.singleUnitRanks.get(key);
  if (hit) return hit;
  const made = buildUnitCivRank(pool.simCtx, u, age);
  pool.singleUnitRanks.set(key, made);
  return made;
}

export function getSingleBuildingRank(pool: CeilingsPool, b: Building, age: number): BuildingCivRankResult {
  const key = `${age}:${b.id}`;
  const hit = pool.singleBuildingRanks.get(key);
  if (hit) return hit;
  const made = projectBuildingCivRank(buildBuildingCivRankBase(pool.buildingCtx, b, age), { status: 'idle' });
  pool.singleBuildingRanks.set(key, made);
  return made;
}

export function unitLineRootAndTier(u: Unit, core: Core): { rootId: number; tier: number } {
  const rawLine = upgradeLine(u, core.units, core.unitById);
  const rootId = baseUnit(rawLine[0] ?? u, core.fam).id;
  return {
    rootId,
    tier: Math.max(
      0,
      rawLine.findIndex((x) => x.id === u.id),
    ),
  };
}

const BUILDING_LINE_MAP: Readonly<Record<number, { rootId: number; tier: number }>> = Object.freeze({
  79: { rootId: 79, tier: 0 },
  234: { rootId: 79, tier: 1 },
  235: { rootId: 79, tier: 2 },
  117: { rootId: 117, tier: 0 },
  155: { rootId: 117, tier: 1 },
});

export function buildingLineRootAndTier(b: Building): { rootId: number; tier: number } {
  return BUILDING_LINE_MAP[b.id] ?? { rootId: b.id, tier: 0 };
}

/** 量化值众数；平票确定性取最小值并完整披露平票集合。 */
export function computeModeMinTie(values: readonly number[]): { mode: number; count: number; tiedModes: number[] } | null {
  if (!values.length) return null;
  const freq = new Map<number, number>();
  for (const value of values) freq.set(value, (freq.get(value) ?? 0) + 1);
  const count = Math.max(...freq.values());
  const tiedModes = [...freq.entries()]
    .filter(([, n]) => n === count)
    .map(([value]) => value)
    .sort((a, b) => a - b);
  return { mode: tiedModes[0]!, count, tiedModes };
}

function rowMetric(row: UnitCivRankRow, col: RankMetricCol): number | null {
  return row[col];
}

/** 从非领先文明中确定性选择同指标众数对手；无众数对手时取下中位数英文首名。 */
export function pickMetricOpponent(rows: readonly UnitCivRankRow[], col: RankMetricCol, excluded: ReadonlySet<string>): UnitCivRankRow | null {
  const valid = rows.filter((row) => rowMetric(row, col) !== null);
  const nonLeaders = valid.filter((row) => !excluded.has(row.civ));
  if (!valid.length || !nonLeaders.length) return null;
  const quantized = valid.map((row) => quantizeRankMetric(col, rowMetric(row, col)!));
  const mode = computeModeMinTie(quantized)?.mode;
  if (mode !== undefined) {
    const atMode = nonLeaders
      .filter((row) => Math.abs(quantizeRankMetric(col, rowMetric(row, col)!) - mode) <= RANK_EPS)
      .sort((a, b) => a.civ.localeCompare(b.civ));
    if (atMode.length) return atMode[0]!;
  }
  const sorted = nonLeaders
    .map((row) => ({ row, value: quantizeRankMetric(col, rowMetric(row, col)!) }))
    .sort((a, b) => a.value - b.value || a.row.civ.localeCompare(b.row.civ));
  const median = sorted[Math.floor((sorted.length - 1) / 2)]?.value;
  return sorted.find((entry) => Math.abs(entry.value - (median ?? 0)) <= RANK_EPS)?.row ?? null;
}

export function unitSideRow(row: Pick<UnitCivRankRow, 'civ' | 'selTechIds' | 'simTechIds' | 'activeUnmodeledTechIds'>): CeilingsUnitSideRow {
  return {
    civ: row.civ,
    selTechIds: [...row.selTechIds],
    simTechIds: [...row.simTechIds],
    activeUnmodeledTechIds: [...row.activeUnmodeledTechIds],
  };
}

function duelSide(unitId: number, row: Pick<CeilingsUnitSideRow, 'civ' | 'selTechIds' | 'activeUnmodeledTechIds'>, age: number) {
  const selected = new Set(row.selTechIds);
  const needsExplicit = row.activeUnmodeledTechIds.some((id) => !selected.has(id));
  const techs = needsExplicit ? [...new Set([...row.selTechIds, ...row.activeUnmodeledTechIds])].sort((a, b) => a - b) : age < 4 ? 'c' : 'f';
  return { uid: unitId, civ: row.civ, age, ageSet: true, techs } as const;
}

/** 看板内所有跨文明单位验算统一固定 1v1 单挑模式。 */
export function buildCeilingsDuelHref(
  unitId: number,
  rowA: Pick<CeilingsUnitSideRow, 'civ' | 'selTechIds' | 'activeUnmodeledTechIds'>,
  rowB: Pick<CeilingsUnitSideRow, 'civ' | 'selTechIds' | 'activeUnmodeledTechIds'>,
  age: number,
): string {
  const params = new URLSearchParams({ a: fmtSide(duelSide(unitId, rowA, age)), b: fmtSide(duelSide(unitId, rowB, age)), m: '1' });
  return `/duel?${params.toString()}`;
}
