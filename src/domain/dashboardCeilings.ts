/** issue 1795：破阈值天花板与早一时代解锁视图的确定性纯领域聚合。 */
import { civByEn } from '../data';
import { buildBuildingRankSimHref, type BuildingCivRankResult, type BuildingCivRankRow } from './buildingCivRank';
import { BUILDING_RANK_COL_META_BY_KEY, quantizeBuildingRankMetric, type BuildingRankMetricCol } from './buildingCivRankMeta';
import {
  buildCeilingsDuelHref,
  buildingLineRootAndTier,
  CEILINGS_MAX_LEADERS,
  computeModeMinTie,
  getCeilingsBuildingRanks,
  getCeilingsDefensiveBuildingRanks,
  getCeilingsUnitRanks,
  pickMetricOpponent,
  unitLineRootAndTier,
  unitSideRow,
  type CeilingsAge,
  type CeilingsBuildingSideRow,
  type CeilingsPool,
  type CeilingsUnitSideRow,
} from './dashboardCeilingsPool';
import { RANK_EPS } from './civRankShared';

export { getCeilingsPool } from './dashboardCeilingsPool';
export type { CeilingsAge, CeilingsPool } from './dashboardCeilingsPool';
export { computeEarlyUnlocks, strictUniqueMode } from './dashboardCeilingsEarly';
export type { EarlyKind, EarlyUnlockItem } from './dashboardCeilingsEarly';
import { buildCivRankSimHref, quantizeRankMetric, type UnitCivRankResult, type UnitCivRankRow } from './unitCivRank';
import { RANK_COL_META_BY_KEY, type RankMetricCol } from './unitCivRankMeta';

export type RangeCategory = 'land' | 'naval' | 'building';
export type RangeCategoryFilter = RangeCategory | 'all';
export type DominanceCategory = 'land' | 'naval' | 'building';
export type DominanceCategoryFilter = DominanceCategory | 'all';
export type DominanceMetricCol = RankMetricCol | Exclude<BuildingRankMetricCol, 'baseProj' | 'maxProj'>;
export type DominanceMetricFilter = DominanceMetricCol | 'all';

export interface RangeBreakerItem {
  key: string;
  age: number;
  category: RangeCategory;
  entityKind: 'unit' | 'building';
  id: number;
  zh: string;
  pic: number | string;
  rootKey: string;
  tier: number;
  maxRng: number;
  modeRng: number;
  tiedModes: number[];
  baseRng: number;
  diffMode: number;
  diffBase: number;
  leaders: string[];
  leaderZhs: string[];
  totalCivs: number;
  isMonkConversionRange: boolean;
  canDuel: boolean;
  primaryCiv: string;
  primaryCivZh: string;
  opponentCiv: string | null;
  opponentCivZh: string | null;
  simHref: string;
  detailHref: string;
  duelHref: string | null;
}

export interface RangeBreakersResult {
  age: number;
  unfolded: RangeBreakerItem[];
  folded: RangeBreakerItem[];
}

export interface DominanceItem {
  key: string;
  age: number;
  category: DominanceCategory;
  entityKind: 'unit' | 'building';
  id: number;
  zh: string;
  pic: number | string;
  rootKey: string;
  rootId: number;
  rootZh: string;
  tier: number;
  col: DominanceMetricCol;
  colLabel: string;
  metricShortLabel: string;
  value: number;
  formattedValue: string;
  unitLabel: string | null;
  leaders: string[];
  leaderZhs: string[];
  totalCivs: number;
  canDuel: boolean;
  primaryCiv: string;
  primaryCivZh: string;
  opponentCiv: string | null;
  opponentCivZh: string | null;
  simHref: string;
  detailHref: string;
  duelHref: string | null;
  unitSides?: Record<string, CeilingsUnitSideRow>;
  opponentUnitSide?: CeilingsUnitSideRow;
  buildingSides?: Record<string, CeilingsBuildingSideRow>;
}

export interface DominanceLargeTie {
  entityKind: 'unit' | 'building';
  id: number;
  zh: string;
  col: DominanceMetricCol;
  leaders: number;
  totalCivs: number;
}

export interface DominanceDataset {
  age: number;
  items: DominanceItem[];
  filteredLargeTies: DominanceLargeTie[];
}

export interface DominanceCivSummary {
  civ: string;
  civZh: string;
  lines: number;
  solo: number;
  tied: number;
  total: number;
}

export interface DominanceView {
  items: DominanceItem[];
  scopeItems: DominanceItem[];
  summaries: DominanceCivSummary[];
  totalCount: number;
  matchedCount: number;
  selectedCiv: string | null;
}

const zhOf = (en: string) => civByEn(en)?.zh ?? en;
const leaderZhs = (leaders: readonly string[]) => leaders.map(zhOf);
const sortLeaders = (civs: readonly string[]) => [...civs].sort((a, b) => a.localeCompare(b));
const round2 = (value: number) => Math.round(value * 100) / 100;

function requiredUnitRow(res: UnitCivRankResult, civ: string): UnitCivRankRow {
  const row = res.rows.find((r) => r.civ === civ);
  if (!row) throw new Error(`单位 ${res.unitId} 缺少文明 ${civ} 的满科行`);
  return row;
}

function requiredBuildingRow(res: BuildingCivRankResult, civ: string): BuildingCivRankRow {
  const row = res.rows.find((r) => r.civ === civ);
  if (!row) throw new Error(`建筑 ${res.buildingId} 缺少文明 ${civ} 的满科行`);
  return row;
}

function sortRangeItems(items: RangeBreakerItem[]): RangeBreakerItem[] {
  return [...items].sort(
    (a, b) =>
      b.maxRng - a.maxRng ||
      b.diffMode - a.diffMode ||
      a.leaders.length - b.leaders.length ||
      (a.entityKind === b.entityKind ? 0 : a.entityKind === 'unit' ? -1 : 1) ||
      a.id - b.id,
  );
}

/** 区块一：严格大于同代满科众数且足够稀缺的射程破线榜。 */
export function computeRangeBreakers(pool: CeilingsPool, age: CeilingsAge): RangeBreakersResult {
  const raw: RangeBreakerItem[] = [];
  for (const [id, res] of getCeilingsUnitRanks(pool, age)) {
    if (!res.applicableCols.includes('rng')) continue;
    const u = pool.core.unitById[id];
    if (!u) continue;
    const valid = res.rows.filter((row) => row.rng !== null);
    if (valid.length < 2) continue;
    const vals = valid.map((row) => quantizeRankMetric('rng', row.rng!));
    const maxRng = Math.max(...vals);
    if (!(maxRng > 1)) continue;
    const mode = computeModeMinTie(vals);
    if (!mode || !(maxRng > mode.mode + RANK_EPS)) continue;
    const leaderRows = valid.filter((row) => Math.abs(quantizeRankMetric('rng', row.rng!) - maxRng) <= RANK_EPS);
    const scarce = leaderRows.length < valid.length / 2 || (valid.length === 2 && leaderRows.length === 1);
    if (!scarce || leaderRows.length > CEILINGS_MAX_LEADERS) continue;
    const leaders = sortLeaders(leaderRows.map((row) => row.civ));
    const primaryCiv = leaders[0]!;
    const primaryRow = requiredUnitRow(res, primaryCiv);
    const opponent = res.canDuel ? pickMetricOpponent(valid, 'rng', new Set(leaders)) : null;
    const line = unitLineRootAndTier(u, pool.core);
    const baseRng = quantizeRankMetric('rng', u.rng);
    raw.push({
      key: `u:${id}`,
      age,
      category: u.b === 45 ? 'naval' : 'land',
      entityKind: 'unit',
      id,
      zh: u.zh,
      pic: u.pic,
      rootKey: `u:${line.rootId}`,
      tier: line.tier,
      maxRng,
      modeRng: mode.mode,
      tiedModes: mode.tiedModes,
      baseRng,
      diffMode: round2(maxRng - mode.mode),
      diffBase: round2(maxRng - baseRng),
      leaders,
      leaderZhs: leaderZhs(leaders),
      totalCivs: valid.length,
      isMonkConversionRange: id === 125,
      canDuel: res.canDuel,
      primaryCiv,
      primaryCivZh: zhOf(primaryCiv),
      opponentCiv: opponent?.civ ?? null,
      opponentCivZh: opponent?.civZh ?? null,
      simHref: buildCivRankSimHref(id, primaryRow, age),
      detailHref: `/unit/${id}`,
      duelHref: opponent ? buildCeilingsDuelHref(id, unitSideRow(primaryRow), unitSideRow(opponent), age) : null,
    });
  }

  for (const [id, res] of getCeilingsDefensiveBuildingRanks(pool, age)) {
    const b = pool.core.buildingById[id];
    if (!b) continue;
    const valid = res.rows.filter((row) => row.rng !== null);
    if (valid.length < 2) continue;
    const vals = valid.map((row) => quantizeBuildingRankMetric('rng', row.rng!));
    const maxRng = Math.max(...vals);
    if (!(maxRng > 1)) continue;
    const mode = computeModeMinTie(vals);
    if (!mode || !(maxRng > mode.mode + RANK_EPS)) continue;
    const leaderRows = valid.filter((row) => Math.abs(quantizeBuildingRankMetric('rng', row.rng!) - maxRng) <= RANK_EPS);
    const scarce = leaderRows.length < valid.length / 2 || (valid.length === 2 && leaderRows.length === 1);
    if (!scarce || leaderRows.length > CEILINGS_MAX_LEADERS) continue;
    const leaders = sortLeaders(leaderRows.map((row) => row.civ));
    const primaryCiv = leaders[0]!;
    const primaryRow = requiredBuildingRow(res, primaryCiv);
    const line = buildingLineRootAndTier(b);
    const baseRng = quantizeBuildingRankMetric('rng', b.rng);
    raw.push({
      key: `b:${id}`,
      age,
      category: 'building',
      entityKind: 'building',
      id,
      zh: b.zh,
      pic: b.pic,
      rootKey: `b:${line.rootId}`,
      tier: line.tier,
      maxRng,
      modeRng: mode.mode,
      tiedModes: mode.tiedModes,
      baseRng,
      diffMode: round2(maxRng - mode.mode),
      diffBase: round2(maxRng - baseRng),
      leaders,
      leaderZhs: leaderZhs(leaders),
      totalCivs: valid.length,
      isMonkConversionRange: false,
      canDuel: false,
      primaryCiv,
      primaryCivZh: zhOf(primaryCiv),
      opponentCiv: null,
      opponentCivZh: null,
      simHref: buildBuildingRankSimHref(id, primaryRow, age),
      detailHref: `/building/${id}`,
      duelHref: null,
    });
  }

  const byRoot = new Map<string, RangeBreakerItem[]>();
  for (const item of raw) {
    const list = byRoot.get(item.rootKey) ?? [];
    list.push(item);
    byRoot.set(item.rootKey, list);
  }
  const folded: RangeBreakerItem[] = [];
  for (const list of byRoot.values()) {
    list.sort((a, b) => b.tier - a.tier || b.maxRng - a.maxRng || a.id - b.id);
    folded.push(list[0]!);
  }
  return { age, unfolded: sortRangeItems(raw), folded: sortRangeItems(folded) };
}

/** 仅读取已缓存时代的射程折叠计数；未缓存时返回 undefined，不为空态按钮提前整时代计算。 */
export function getCachedRangeCount(pool: CeilingsPool, age: CeilingsAge): number | undefined {
  if (!pool.unitRanksByAge.has(age) || !pool.defensiveBuildingRanksByAge.has(age)) return undefined;
  return computeRangeBreakers(pool, age).folded.length;
}

function unitDominanceActions(
  id: number,
  age: number,
  res: UnitCivRankResult,
  col: RankMetricCol,
  leaders: readonly string[],
): Pick<DominanceItem, 'primaryCiv' | 'primaryCivZh' | 'opponentCiv' | 'opponentCivZh' | 'simHref' | 'duelHref' | 'unitSides' | 'opponentUnitSide'> {
  const primaryCiv = leaders[0]!;
  const primary = requiredUnitRow(res, primaryCiv);
  const opponent = res.canDuel ? pickMetricOpponent(res.rows, col, new Set(leaders)) : null;
  const sides = Object.fromEntries(leaders.map((civ) => [civ, unitSideRow(requiredUnitRow(res, civ))]));
  return {
    primaryCiv,
    primaryCivZh: zhOf(primaryCiv),
    opponentCiv: opponent?.civ ?? null,
    opponentCivZh: opponent?.civZh ?? null,
    simHref: buildCivRankSimHref(id, primary, age),
    duelHref: opponent ? buildCeilingsDuelHref(id, unitSideRow(primary), unitSideRow(opponent), age) : null,
    unitSides: sides,
    ...(opponent ? { opponentUnitSide: unitSideRow(opponent) } : {}),
  };
}

function buildingDominanceActions(
  id: number,
  age: number,
  res: BuildingCivRankResult,
  leaders: readonly string[],
): Pick<DominanceItem, 'primaryCiv' | 'primaryCivZh' | 'simHref' | 'buildingSides'> {
  const primaryCiv = leaders[0]!;
  const primary = requiredBuildingRow(res, primaryCiv);
  const sides = Object.fromEntries(
    leaders.map((civ) => {
      const row = requiredBuildingRow(res, civ);
      return [civ, { civ, simTechIds: [...row.simTechIds] }];
    }),
  );
  return { primaryCiv, primaryCivZh: zhOf(primaryCiv), simHref: buildBuildingRankSimHref(id, primary, age), buildingSides: sides };
}

/** 区块二：直接复用详情满科冠军引擎并叠加看板稀缺上限。 */
export function computeDominance(pool: CeilingsPool, age: CeilingsAge, includeOtherBuildings = false): DominanceDataset {
  const items: DominanceItem[] = [];
  const filteredLargeTies: DominanceLargeTie[] = [];
  for (const [id, res] of getCeilingsUnitRanks(pool, age)) {
    const u = pool.core.unitById[id];
    if (!u) continue;
    const line = unitLineRootAndTier(u, pool.core);
    const root = pool.core.unitById[line.rootId];
    for (const ch of res.champions) {
      const leaders = sortLeaders(ch.civs.map((civ) => civ.civ));
      const totalCivs = res.rows.filter((row) => row[ch.col] !== null).length;
      if (leaders.length > CEILINGS_MAX_LEADERS) {
        filteredLargeTies.push({ entityKind: 'unit', id, zh: u.zh, col: ch.col, leaders: leaders.length, totalCivs });
        continue;
      }
      const meta = RANK_COL_META_BY_KEY[ch.col];
      items.push({
        key: `u:${id}:${ch.col}`,
        age,
        category: u.b === 45 ? 'naval' : 'land',
        entityKind: 'unit',
        id,
        zh: u.zh,
        pic: u.pic,
        rootKey: `u:${line.rootId}`,
        rootId: line.rootId,
        rootZh: root?.zh ?? u.zh,
        tier: line.tier,
        col: ch.col,
        colLabel: ch.label,
        metricShortLabel: meta.shortLabel,
        value: ch.value,
        formattedValue: ch.formattedValue,
        unitLabel: meta.unitLabel ?? (ch.col === 'hp' ? 'HP' : null),
        leaders,
        leaderZhs: leaderZhs(leaders),
        totalCivs,
        canDuel: res.canDuel,
        detailHref: `/unit/${id}`,
        ...unitDominanceActions(id, age, res, ch.col, leaders),
      });
    }
  }

  for (const [id, res] of getCeilingsBuildingRanks(pool, age, includeOtherBuildings)) {
    const b = pool.core.buildingById[id];
    if (!b) continue;
    const line = buildingLineRootAndTier(b);
    const root = pool.core.buildingById[line.rootId];
    for (const ch of res.champions) {
      if (ch.col === 'baseProj' || ch.col === 'maxProj') continue;
      const leaders = sortLeaders(ch.civs.map((civ) => civ.civ));
      const totalCivs = res.rows.filter((row) => row[ch.col] !== null).length;
      if (leaders.length > CEILINGS_MAX_LEADERS) {
        filteredLargeTies.push({ entityKind: 'building', id, zh: b.zh, col: ch.col, leaders: leaders.length, totalCivs });
        continue;
      }
      const meta = BUILDING_RANK_COL_META_BY_KEY[ch.col];
      items.push({
        key: `b:${id}:${ch.col}`,
        age,
        category: 'building',
        entityKind: 'building',
        id,
        zh: b.zh,
        pic: b.pic,
        rootKey: `b:${line.rootId}`,
        rootId: line.rootId,
        rootZh: root?.zh ?? b.zh,
        tier: line.tier,
        col: ch.col,
        colLabel: ch.label,
        metricShortLabel: meta.shortLabel,
        value: ch.value,
        formattedValue: ch.formattedValue,
        unitLabel: meta.unitLabel ?? (ch.col === 'hp' ? 'HP' : null),
        leaders,
        leaderZhs: leaderZhs(leaders),
        totalCivs,
        canDuel: false,
        opponentCiv: null,
        opponentCivZh: null,
        detailHref: `/building/${id}`,
        duelHref: null,
        ...buildingDominanceActions(id, age, res, leaders),
      });
    }
  }
  return { age, items, filteredLargeTies };
}

const METRIC_ORDER = ['food', 'hp', 'atk', 'rof', 'dps', 'ma', 'pa', 'rng', 'spd', 'barm', 'gar', 'totalCost', 'stone', 'gold', 'bt'] as const;
const metricOrder = (col: DominanceMetricCol) => {
  const index = METRIC_ORDER.indexOf(col as (typeof METRIC_ORDER)[number]);
  return index >= 0 ? index : METRIC_ORDER.length;
};

function compareDominanceItems(a: DominanceItem, b: DominanceItem): number {
  return (
    (a.leaders.length === 1 ? 0 : 1) - (b.leaders.length === 1 ? 0 : 1) ||
    a.leaders.length - b.leaders.length ||
    a.rootKey.localeCompare(b.rootKey, 'en', { numeric: true }) ||
    b.tier - a.tier ||
    a.id - b.id ||
    metricOrder(a.col) - metricOrder(b.col)
  );
}

function withPrimaryCiv(item: DominanceItem, civ: string): DominanceItem {
  if (civ === item.primaryCiv) return item;
  if (item.entityKind === 'unit') {
    const side = item.unitSides?.[civ];
    if (!side) return item;
    return {
      ...item,
      primaryCiv: civ,
      primaryCivZh: zhOf(civ),
      simHref: buildCivRankSimHref(item.id, { civ, simTechIds: side.simTechIds }, item.age),
      duelHref: item.opponentUnitSide ? buildCeilingsDuelHref(item.id, side, item.opponentUnitSide, item.age) : null,
    };
  }
  const side = item.buildingSides?.[civ];
  if (!side) return item;
  return {
    ...item,
    primaryCiv: civ,
    primaryCivZh: zhOf(civ),
    simHref: buildBuildingRankSimHref(item.id, { civ, simTechIds: side.simTechIds }, item.age),
  };
}

/** 区块二投影：先按选中文明归属过滤，再按文明/线/指标最高形态折叠，杜绝分叉串行。 */
export function projectDominanceView(
  dataset: DominanceDataset,
  options: { category: DominanceCategoryFilter; metricCol: DominanceMetricFilter; selectedCiv: string | null; showLowerForms: boolean },
): DominanceView {
  const scoped = dataset.items.filter(
    (item) => (options.category === 'all' || item.category === options.category) && (options.metricCol === 'all' || item.col === options.metricCol),
  );
  const maxTier = new Map<string, number>();
  for (const item of scoped) {
    for (const civ of item.leaders) {
      const key = `${civ}|${item.rootKey}|${item.col}`;
      maxTier.set(key, Math.max(maxTier.get(key) ?? -1, item.tier));
    }
  }

  const summaries = new Map<string, { lines: Set<string>; solo: number; tied: number; total: number }>();
  for (const item of scoped) {
    for (const civ of item.leaders) {
      const entry = summaries.get(civ) ?? { lines: new Set<string>(), solo: 0, tied: 0, total: 0 };
      entry.lines.add(item.rootKey);
      entry.total += 1;
      if (item.leaders.length === 1) entry.solo += 1;
      else entry.tied += 1;
      summaries.set(civ, entry);
    }
  }
  const ranked = [...summaries.entries()]
    .map(([civ, entry]) => ({ civ, civZh: zhOf(civ), lines: entry.lines.size, solo: entry.solo, tied: entry.tied, total: entry.total }))
    .sort((a, b) => b.lines - a.lines || b.solo - a.solo || b.total - a.total || a.civ.localeCompare(b.civ));

  const matched = options.selectedCiv ? scoped.filter((item) => item.leaders.includes(options.selectedCiv!)) : scoped;
  const visible = options.showLowerForms
    ? matched
    : matched.filter((item) => {
        const activeLeaders = options.selectedCiv ? [options.selectedCiv] : item.leaders;
        return activeLeaders.some((civ) => maxTier.get(`${civ}|${item.rootKey}|${item.col}`) === item.tier);
      });
  const items = visible.map((item) => (options.selectedCiv ? withPrimaryCiv(item, options.selectedCiv) : item)).sort(compareDominanceItems);
  return { items, scopeItems: scoped, summaries: ranked, totalCount: scoped.length, matchedCount: matched.length, selectedCiv: options.selectedCiv };
}
