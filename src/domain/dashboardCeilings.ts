/** issue 1795：破阈值天花板与早一时代解锁视图的确定性纯领域聚合。 */
import { civByEn } from '../data';
import { buildBuildingRankSimHref, type BuildingCivRankResult } from './buildingCivRank';
import { BUILDING_RANK_COL_META_BY_KEY, quantizeBuildingRankMetric, type BuildingRankMetricCol } from './buildingCivRankMeta';
import { RANK_EPS } from './civRankShared';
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
import { buildCivRankSimHref, quantizeRankMetric, type UnitCivRankResult } from './unitCivRank';
import { RANK_COL_META_BY_KEY, type RankMetricCol } from './unitCivRankMeta';

export { getCeilingsPool } from './dashboardCeilingsPool';
export type { CeilingsAge, CeilingsPool } from './dashboardCeilingsPool';
export { computeEarlyUnlocks, strictUniqueMode } from './dashboardCeilingsEarly';
export type { EarlyKind, EarlyUnlockItem } from './dashboardCeilingsEarly';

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

function requiredRow<T extends { civ: string }>(rows: readonly T[], label: string, civ: string): T {
  const row = rows.find((r) => r.civ === civ);
  if (!row) throw new Error(`${label} 缺少文明 ${civ} 的满科行`);
  return row;
}

function evalRangeScarce<T extends { civ: string; rng: number | null }>(rows: readonly T[], quantize: (v: number) => number, baseRaw: number) {
  const valid = rows.filter((row) => row.rng !== null);
  if (valid.length < 2) return null;
  const vals = valid.map((row) => quantize(row.rng!));
  const maxRng = Math.max(...vals);
  if (!(maxRng > 1)) return null;
  const mode = computeModeMinTie(vals);
  if (!mode || !(maxRng > mode.mode + RANK_EPS)) return null;
  const leaderRows = valid.filter((row) => Math.abs(quantize(row.rng!) - maxRng) <= RANK_EPS);
  const scarce = leaderRows.length < valid.length / 2 || (valid.length === 2 && leaderRows.length === 1);
  if (!scarce || leaderRows.length > CEILINGS_MAX_LEADERS) return null;
  const leaders = sortLeaders(leaderRows.map((row) => row.civ));
  const baseRng = quantize(baseRaw);
  return {
    valid,
    maxRng,
    modeRng: mode.mode,
    tiedModes: mode.tiedModes,
    baseRng,
    diffMode: round2(maxRng - mode.mode),
    diffBase: round2(maxRng - baseRng),
    leaders,
    leaderZhs: leaderZhs(leaders),
    totalCivs: valid.length,
    primaryCiv: leaders[0]!,
    primaryCivZh: zhOf(leaders[0]!),
  };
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
    const u = res.applicableCols.includes('rng') ? pool.core.unitById[id] : undefined;
    const stats = u ? evalRangeScarce(res.rows, (v) => quantizeRankMetric('rng', v), u.rng) : null;
    if (!u || !stats) continue;
    const primaryRow = requiredRow(res.rows, `单位 ${id}`, stats.primaryCiv);
    const opponent = res.canDuel ? pickMetricOpponent(stats.valid, 'rng', new Set(stats.leaders)) : null;
    const line = unitLineRootAndTier(u, pool.core);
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
      maxRng: stats.maxRng,
      modeRng: stats.modeRng,
      tiedModes: stats.tiedModes,
      baseRng: stats.baseRng,
      diffMode: stats.diffMode,
      diffBase: stats.diffBase,
      leaders: stats.leaders,
      leaderZhs: stats.leaderZhs,
      totalCivs: stats.totalCivs,
      isMonkConversionRange: id === 125,
      canDuel: res.canDuel,
      primaryCiv: stats.primaryCiv,
      primaryCivZh: stats.primaryCivZh,
      opponentCiv: opponent?.civ ?? null,
      opponentCivZh: opponent?.civZh ?? null,
      simHref: buildCivRankSimHref(id, primaryRow, age),
      detailHref: `/unit/${id}`,
      duelHref: opponent ? buildCeilingsDuelHref(id, unitSideRow(primaryRow), unitSideRow(opponent), age) : null,
    });
  }

  for (const [id, res] of getCeilingsDefensiveBuildingRanks(pool, age)) {
    const b = pool.core.buildingById[id];
    const stats = b ? evalRangeScarce(res.rows, (v) => quantizeBuildingRankMetric('rng', v), b.rng) : null;
    if (!b || !stats) continue;
    const primaryRow = requiredRow(res.rows, `建筑 ${id}`, stats.primaryCiv);
    const line = buildingLineRootAndTier(b);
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
      maxRng: stats.maxRng,
      modeRng: stats.modeRng,
      tiedModes: stats.tiedModes,
      baseRng: stats.baseRng,
      diffMode: stats.diffMode,
      diffBase: stats.diffBase,
      leaders: stats.leaders,
      leaderZhs: stats.leaderZhs,
      totalCivs: stats.totalCivs,
      isMonkConversionRange: false,
      canDuel: false,
      primaryCiv: stats.primaryCiv,
      primaryCivZh: stats.primaryCivZh,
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
  const folded = [...byRoot.values()].map((list) => {
    list.sort((a, b) => b.tier - a.tier || b.maxRng - a.maxRng || a.id - b.id);
    return list[0]!;
  });
  return { age, unfolded: sortRangeItems(raw), folded: sortRangeItems(folded) };
}

/** 仅读取已缓存时代的射程折叠计数；未缓存时返回 undefined，不为空态按钮提前整时代计算。 */
export function getCachedRangeCount(pool: CeilingsPool, age: CeilingsAge): number | undefined {
  if (!pool.unitRanksByAge.has(age) || !pool.defensiveBuildingRanksByAge.has(age)) return undefined;
  return computeRangeBreakers(pool, age).folded.length;
}

function unitDominanceActions(id: number, age: number, res: UnitCivRankResult, col: RankMetricCol, leaders: readonly string[]) {
  const primaryCiv = leaders[0]!;
  const primary = requiredRow(res.rows, `单位 ${id}`, primaryCiv);
  const opponent = res.canDuel ? pickMetricOpponent(res.rows, col, new Set(leaders)) : null;
  const unitSides = Object.fromEntries(leaders.map((civ) => [civ, unitSideRow(requiredRow(res.rows, `单位 ${id}`, civ))]));
  return {
    primaryCiv,
    primaryCivZh: zhOf(primaryCiv),
    opponentCiv: opponent?.civ ?? null,
    opponentCivZh: opponent?.civZh ?? null,
    simHref: buildCivRankSimHref(id, primary, age),
    duelHref: opponent ? buildCeilingsDuelHref(id, unitSideRow(primary), unitSideRow(opponent), age) : null,
    unitSides,
    ...(opponent ? { opponentUnitSide: unitSideRow(opponent) } : {}),
  };
}

function buildingDominanceActions(id: number, age: number, res: BuildingCivRankResult, leaders: readonly string[]) {
  const primaryCiv = leaders[0]!;
  const primary = requiredRow(res.rows, `建筑 ${id}`, primaryCiv);
  const buildingSides = Object.fromEntries(leaders.map((civ) => [civ, { civ, simTechIds: [...requiredRow(res.rows, `建筑 ${id}`, civ).simTechIds] }]));
  return {
    primaryCiv,
    primaryCivZh: zhOf(primaryCiv),
    opponentCiv: null,
    opponentCivZh: null,
    simHref: buildBuildingRankSimHref(id, primary, age),
    duelHref: null,
    buildingSides,
  };
}

/** 区块二：直接复用详情满科冠军引擎并叠加看板稀缺上限。 */
export function computeDominance(pool: CeilingsPool, age: CeilingsAge, includeOtherBuildings = false): DominanceDataset {
  const items: DominanceItem[] = [];
  const filteredLargeTies: DominanceLargeTie[] = [];
  const pushEntity = <C extends DominanceMetricCol>(
    entityKind: 'unit' | 'building',
    category: DominanceCategory,
    id: number,
    entity: { zh: string; pic: number | string },
    line: { rootId: number; tier: number },
    rootZh: string,
    champions: readonly { col: C; label: string; value: number; formattedValue: string; civs: readonly { civ: string }[] }[],
    countTotal: (col: C) => number,
    metaOf: (col: C) => { shortLabel: string; unitLabel?: string },
    canDuel: boolean,
    actions: (col: C, leaders: readonly string[]) => Pick<DominanceItem, 'primaryCiv' | 'primaryCivZh' | 'opponentCiv' | 'opponentCivZh' | 'simHref' | 'duelHref' | 'unitSides' | 'opponentUnitSide' | 'buildingSides'>,
  ) => {
    const prefix = entityKind === 'unit' ? 'u' : 'b';
    for (const ch of champions) {
      const leaders = sortLeaders(ch.civs.map((c) => c.civ));
      const totalCivs = countTotal(ch.col);
      if (leaders.length > CEILINGS_MAX_LEADERS) {
        filteredLargeTies.push({ entityKind, id, zh: entity.zh, col: ch.col, leaders: leaders.length, totalCivs });
        continue;
      }
      const meta = metaOf(ch.col);
      items.push({
        key: `${prefix}:${id}:${ch.col}`,
        age,
        category,
        entityKind,
        id,
        zh: entity.zh,
        pic: entity.pic,
        rootKey: `${prefix}:${line.rootId}`,
        rootId: line.rootId,
        rootZh,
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
        canDuel,
        detailHref: `/${entityKind}/${id}`,
        ...actions(ch.col, leaders),
      });
    }
  };

  for (const [id, res] of getCeilingsUnitRanks(pool, age)) {
    const u = pool.core.unitById[id];
    if (!u) continue;
    const line = unitLineRootAndTier(u, pool.core);
    pushEntity(
      'unit',
      u.b === 45 ? 'naval' : 'land',
      id,
      u,
      line,
      pool.core.unitById[line.rootId]?.zh ?? u.zh,
      res.champions,
      (col) => res.rows.filter((r) => r[col] !== null).length,
      (col) => RANK_COL_META_BY_KEY[col],
      res.canDuel,
      (col, leaders) => unitDominanceActions(id, age, res, col, leaders),
    );
  }

  for (const [id, res] of getCeilingsBuildingRanks(pool, age, includeOtherBuildings)) {
    const b = pool.core.buildingById[id];
    if (!b) continue;
    const line = buildingLineRootAndTier(b);
    const champions = res.champions.filter((ch): ch is (typeof res.champions)[number] & { col: Exclude<BuildingRankMetricCol, 'baseProj' | 'maxProj'> } => ch.col !== 'baseProj' && ch.col !== 'maxProj');
    pushEntity(
      'building',
      'building',
      id,
      b,
      line,
      pool.core.buildingById[line.rootId]?.zh ?? b.zh,
      champions,
      (col) => res.rows.filter((r) => r[col] !== null).length,
      (col) => BUILDING_RANK_COL_META_BY_KEY[col],
      false,
      (_col, leaders) => buildingDominanceActions(id, age, res, leaders),
    );
  }
  return { age, items, filteredLargeTies };
}

const METRIC_ORDER = ['food', 'hp', 'atk', 'rof', 'dps', 'ma', 'pa', 'rng', 'spd', 'barm', 'gar', 'totalCost', 'stone', 'gold', 'bt'] as const;
const metricOrder = (col: DominanceMetricCol) => {
  const index = METRIC_ORDER.indexOf(col as (typeof METRIC_ORDER)[number]);
  return index >= 0 ? index : METRIC_ORDER.length;
};

const compareDominanceItems = (a: DominanceItem, b: DominanceItem) =>
  (a.leaders.length === 1 ? 0 : 1) - (b.leaders.length === 1 ? 0 : 1) ||
  a.leaders.length - b.leaders.length ||
  a.rootKey.localeCompare(b.rootKey, 'en', { numeric: true }) ||
  b.tier - a.tier ||
  a.id - b.id ||
  metricOrder(a.col) - metricOrder(b.col);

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
  return { ...item, primaryCiv: civ, primaryCivZh: zhOf(civ), simHref: buildBuildingRankSimHref(item.id, { civ, simTechIds: side.simTechIds }, item.age) };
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
  const summaries = new Map<string, { lines: Set<string>; solo: number; tied: number; total: number }>();
  for (const item of scoped) {
    for (const civ of item.leaders) {
      const key = `${civ}|${item.rootKey}|${item.col}`;
      maxTier.set(key, Math.max(maxTier.get(key) ?? -1, item.tier));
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
    : matched.filter((item) => (options.selectedCiv ? [options.selectedCiv] : item.leaders).some((civ) => maxTier.get(`${civ}|${item.rootKey}|${item.col}`) === item.tier));
  const items = visible.map((item) => (options.selectedCiv ? withPrimaryCiv(item, options.selectedCiv) : item)).sort(compareDominanceItems);
  return { items, scopeItems: scoped, summaries: ranked, totalCount: scoped.length, matchedCount: matched.length, selectedCiv: options.selectedCiv };
}
