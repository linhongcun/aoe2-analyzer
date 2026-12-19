/** 文明排行、满科技对照与看板竞争排名的共享纯领域原语（100% CORE-free / relicIncome-free / 零 React）。 */
import { civByEn, civs } from '../../data';
import { AGE_ZH } from '../ratings';
import type { Civ } from '../types';
import { MINUS } from './formatNumbers';

export type SortDir = 'asc' | 'desc';
export const RANK_EPS = 1e-6;

export interface RankFilterResult<Row> { rows: Row[]; emptyMessage: string | null; }
export interface RankChampionItem<Col extends string = string> {
  col: Col; label: string; bestDir: SortDir; value: number; formattedValue: string; civs: { civ: string; civZh: string }[];
}
export interface RankColMetaBase<Col extends string = string> {
  col: Col; shortLabel: string; unitLabel?: string; fullLabel: string; championLabel: string; bestDir: SortDir;
}
export interface RankedRow<T> { readonly rank: number; readonly tied: boolean; readonly item: T; }
export interface CollapsedRanking<T> {
  readonly rows: readonly RankedRow<T>[];
  readonly baselineGroup: {
    readonly rank: number; readonly count: number; readonly representative: RankedRow<T>; readonly members: readonly RankedRow<T>[];
  } | null;
  readonly total: number;
}
export interface MissingTechItem { readonly id: number; readonly zh: string; readonly age: number; }
export interface MechTagSegment { text: string; spaceAfter: boolean; }

const normQuery = (s: string): string => s.toLowerCase().replace(/\s+/g, '');
function matchesPinyinPrefix(it: { py?: string; pyi?: string }, q: string): boolean {
  if (!/^[a-z]+$/.test(q)) return false;
  const u = q.replace(/v/g, 'u');
  return [it.py, it.pyi].some((p) => !!p && p.replace(/v/g, 'u').startsWith(u));
}

export const cmpNum = (a: number, b: number, dir: SortDir): number =>
  Math.abs(a - b) <= RANK_EPS ? 0 : dir === 'desc' ? b - a : a - b;

export const matchesCivQuery = (c: Pick<Civ, 'zh' | 'en' | 'py' | 'pyi'>, q: string): boolean =>
  c.zh.toLowerCase().includes(q) || c.en.toLowerCase().includes(q) || matchesPinyinPrefix(c, q);

export const formatCivList = (list: readonly Civ[]): string =>
  list.length <= 2 ? list.map((c) => c.zh).join('、') : `${list[0]!.zh}、${list[1]!.zh} 等 ${list.length} 个文明`;

/** 按首次出现顺序依据键提取函数去重。 */
export function uniqueBy<T, K>(items: readonly T[], keyOf: (item: T) => K): T[] {
  const seen = new Set<K>();
  const out: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/** 从并集科技列表中筛选当前文明缺失的科技条目。 */
export function makeMissingTechList<T extends { readonly id: number; readonly zh: string; readonly age: number }>(
  unionTechs: readonly T[], hasTech: (tech: T) => boolean,
): MissingTechItem[] {
  const missing: MissingTechItem[] = [];
  for (const tech of unionTechs) if (!hasTech(tech)) missing.push({ id: tech.id, zh: tech.zh, age: tech.age });
  return missing;
}

/** 计算满科技对照的可选时代区间与标准时代。 */
export function computeRankAgeBounds(ages: readonly number[], fallbackAge: number): { minAge: number; standardAge: number; availableAges: number[] } {
  const fallback = Math.max(1, Math.min(4, fallbackAge));
  const clampedMin = Math.max(1, Math.min(4, ages.length ? Math.min(...ages) : fallback));
  const standardAge = Math.max(clampedMin, Math.min(4, ages.length ? Math.max(...ages) : fallback));
  const availableAges: number[] = [];
  for (let a = clampedMin; a <= 4; a += 1) availableAges.push(a);
  return { minAge: clampedMin, standardAge, availableAges };
}

/** 稳定排序：null 沉底；主维度按展示精度比较，同值按 生命降序 -> 总价升序 -> 文明英文名升序。 */
export function sortRankRows<Col extends string, Row extends { civ: string; hp: number; totalCost: number } & Record<Col, number | null>>(
  rows: readonly Row[], col: Col | 'civ', dir: SortDir, quantize: (col: Col, value: number) => number,
): Row[] {
  return [...rows].sort((a, b) => {
    let primary: number;
    if (col === 'civ') primary = dir === 'asc' ? a.civ.localeCompare(b.civ) : b.civ.localeCompare(a.civ);
    else {
      const va = a[col], vb = b[col];
      if (va === null && vb === null) primary = 0;
      else if (va === null) return 1;
      else if (vb === null) return -1;
      else primary = cmpNum(quantize(col, va), quantize(col, vb), dir);
    }
    if (primary !== 0) return primary;
    const hpDiff = cmpNum(quantize('hp' as Col, a.hp), quantize('hp' as Col, b.hp), 'desc');
    if (hpDiff !== 0) return hpDiff;
    const costDiff = cmpNum(quantize('totalCost' as Col, a.totalCost), quantize('totalCost' as Col, b.totalCost), 'asc');
    return costDiff !== 0 ? costDiff : a.civ.localeCompare(b.civ);
  });
}

/** 按文明中文/英文/拼音过滤满科技对照行，并给出区分「当前时代不可用」与「永不可用」的空态提示。 */
export function filterRankRows<Row extends { civ: string; civZh: string }>(
  rows: readonly Row[], rawQuery: string, entity: { zh: string; civs: readonly string[] }, age: number, verb: '训练' | '建造',
): RankFilterResult<Row> {
  const trimmed = rawQuery.trim();
  const q = trimmed ? normQuery(trimmed) : '';
  if (!q) return { rows: [...rows], emptyMessage: null };
  const matched = rows.filter((r) => {
    const c = civByEn(r.civ);
    return c ? matchesCivQuery(c, q) : r.civZh.toLowerCase().includes(q) || r.civ.toLowerCase().includes(q);
  });
  if (matched.length > 0) return { rows: matched, emptyMessage: null };
  const ownerSet = new Set(entity.civs);
  const allMatched = civs.filter((c) => matchesCivQuery(c, q));
  if (!allMatched.length) return { rows: [], emptyMessage: `没有匹配「${trimmed}」的文明。` };
  const laterAgeCivs = allMatched.filter((c) => ownerSet.has(c.en));
  const neverCivs = allMatched.filter((c) => !ownerSet.has(c.en));
  const ageLabel = AGE_ZH[age] ?? `${age}时代`;
  const parts = [
    ...(laterAgeCivs.length ? [`${formatCivList(laterAgeCivs)}在${ageLabel}不能${verb}${entity.zh}`] : []),
    ...(neverCivs.length ? [`${formatCivList(neverCivs)}不能${verb}${entity.zh}`] : []),
  ];
  return { rows: [], emptyMessage: `${parts.join('；')}。` };
}

/** 按指定文明行子集计算各列最优值与「各项第一」（少于半数领先，n=2 放行 1/2 唯一胜出）。 */
export function computeChampions<Col extends string, Row extends { civ: string; civZh: string } & Record<Col, number | null>>(
  rows: readonly Row[], cols: readonly Col[], metaByCol: Readonly<Record<Col, Pick<RankColMetaBase<Col>, 'championLabel' | 'bestDir'>>>,
  quantize: (col: Col, value: number) => number, format: (col: Col, value: number) => string,
): { bestValues: Partial<Record<Col, number>>; champions: RankChampionItem<Col>[] } {
  const bestValues: Partial<Record<Col, number>> = {};
  const champions: RankChampionItem<Col>[] = [];
  if (rows.length < 2) return { bestValues, champions };
  for (const col of cols) {
    const meta = metaByCol[col];
    const valid = rows.filter((r) => r[col] !== null);
    if (valid.length < 2) continue;
    let best = quantize(col, valid[0]![col]!);
    for (let i = 1; i < valid.length; i += 1) {
      const v = quantize(col, valid[i]![col]!);
      if (meta.bestDir === 'desc' ? v > best : v < best) best = v;
    }
    const leaders = valid.filter((r) => Math.abs(quantize(col, r[col]!) - best) <= RANK_EPS);
    if (!(leaders.length < valid.length / 2 || (valid.length === 2 && leaders.length === 1))) continue;
    bestValues[col] = best;
    champions.push({
      col, label: meta.championLabel, bestDir: meta.bestDir, value: best, formattedValue: format(col, best),
      civs: leaders.map((r) => ({ civ: r.civ, civZh: r.civZh })),
    });
  }
  return { bestValues, champions };
}

export function isRankBestCell<Col extends string>(
  bestValues: Partial<Record<Col, number>>, col: Col, value: number | null, quantize: (col: Col, value: number) => number,
): boolean {
  if (value === null) return false;
  const best = bestValues[col];
  return best !== undefined && Math.abs(quantize(col, value) - best) <= RANK_EPS;
}

export function extractCommonRankTags<Row>(
  rows: readonly Row[], getTags: (row: Row) => readonly string[], setTags: (row: Row, next: string[]) => void,
): string[] {
  if (rows.length < 2) return [];
  const common = getTags(rows[0]!).filter((tag) => rows.every((r) => getTags(r).includes(tag)));
  if (common.length > 0) {
    const set = new Set(common);
    for (const r of rows) setTags(r, getTags(r).filter((t) => !set.has(t)));
  }
  return common;
}

export function splitMechTagSegments(tag: string): MechTagSegment[] {
  const out: MechTagSegment[] = [];
  let rest = tag;
  if (rest.startsWith('未计入：')) { out.push({ text: '未计入：', spaceAfter: false }); rest = rest.slice('未计入：'.length); }
  if (!rest) return out;
  const chunks = rest.split(' · ');
  chunks.forEach((chunk, idx) => { const isLast = idx === chunks.length - 1; out.push({ text: isLast ? chunk : `${chunk} ·`, spaceAfter: !isLast }); });
  return out;
}

export const toTenth = (score: number): number => Math.round(score * 10);
export const sumTenths = (scores: readonly number[]): number => scores.reduce((acc, score) => acc + toTenth(score), 0);
export const formatTenth = (value10: number): string => (value10 / 10).toFixed(1);
export const formatSignedTenth = (value10: number): string =>
  value10 > 0 ? `+${(value10 / 10).toFixed(1)}` : value10 < 0 ? `${MINUS}${(Math.abs(value10) / 10).toFixed(1)}` : '0.0';
export const formatAvgFromSum10 = (sum10: number, axisCount: 6 | 7): string => (sum10 / (axisCount * 10)).toFixed(2);
export const formatSignedAvgDelta = (diffSum10: number, axisCount: 6 | 7): string =>
  diffSum10 > 0 ? `+${(diffSum10 / (axisCount * 10)).toFixed(2)}` : diffSum10 < 0 ? `${MINUS}${(Math.abs(diffSum10) / (axisCount * 10)).toFixed(2)}` : '0.00';

/** 竞争排名（1, 1, 3）：主整值相等共享名次。 */
export function rankCompetition<T>(items: readonly T[], primaryInt: (item: T) => number, compare: (a: T, b: T) => number): RankedRow<T>[] {
  const sorted = [...items].sort(compare);
  const rawRanks: number[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && primaryInt(sorted[i]!) === primaryInt(sorted[i - 1]!)) rawRanks.push(rawRanks[i - 1]!);
    else rawRanks.push(i + 1);
  }
  const freq = new Map<number, number>();
  for (const r of rawRanks) freq.set(r, (freq.get(r) ?? 0) + 1);
  return sorted.map((item, i) => { const rank = rawRanks[i]!; return { rank, tied: (freq.get(rank) ?? 0) > 1, item }; });
}

/** 截取前 N 条并完整保留跨越边界的并列组。 */
export function sliceTopWithTies<T>(ranked: readonly RankedRow<T>[], limit = 8): RankedRow<T>[] {
  if (ranked.length <= limit) return [...ranked];
  const boundaryRank = ranked[limit - 1]!.rank;
  let end = limit;
  while (end < ranked.length && ranked[end]!.rank === boundaryRank) end += 1;
  return ranked.slice(0, end);
}

/** 首屏保留小规模并列；遇到大常规基线并列组时折叠为一条摘要行。 */
export function collapseRankingSummary<T>(ranked: readonly RankedRow<T>[], opts: { limit?: number; maxInlineTie?: number } = {}): CollapsedRanking<T> {
  const limit = opts.limit ?? 6;
  const maxInlineTie = opts.maxInlineTie ?? 6;
  const rows: RankedRow<T>[] = [];
  let baselineGroup: CollapsedRanking<T>['baselineGroup'] = null;
  let index = 0;
  while (index < ranked.length && rows.length < limit) {
    const rank = ranked[index]!.rank;
    let end = index + 1;
    while (end < ranked.length && ranked[end]!.rank === rank) end += 1;
    const group = ranked.slice(index, end);
    if (group.length > maxInlineTie) {
      baselineGroup = { rank, count: group.length, representative: group[0]!, members: group };
      break;
    }
    rows.push(...group);
    index = end;
  }
  return { rows, baselineGroup, total: ranked.length };
}
