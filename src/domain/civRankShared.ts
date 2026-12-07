/** 单位与建筑「各文明满科技对照」共享纯领域工具（issue 1387 / issue 1393）。 */
import { civByEn, civs } from '../data';
import { AGE_ZH } from './ratings';
import { norm, pyMatch } from './search';
import type { Civ } from './types';

export type SortDir = 'asc' | 'desc';
export const RANK_EPS = 1e-6;
export const finiteOr = (value: number, fallback = 0): number => (Number.isFinite(value) ? value : fallback);

export function fmtTrim(value: number, maxDecimals: number): string {
  if (!Number.isFinite(value)) return '—';
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(value * factor) / factor;
  const abs = Math.abs(rounded);
  if (abs === 0) return '0';
  return abs >= 1e-6 && abs < 1e21 ? String(rounded) : rounded.toFixed(maxDecimals).replace(/\.?0+$/, '');
}

export const cmpNum = (a: number, b: number, dir: SortDir): number =>
  Math.abs(a - b) <= RANK_EPS ? 0 : dir === 'desc' ? b - a : a - b;

export const matchesCivQuery = (c: Pick<Civ, 'zh' | 'en' | 'py' | 'pyi'>, q: string): boolean =>
  c.zh.toLowerCase().includes(q) || c.en.toLowerCase().includes(q) || pyMatch(c, q);

export const formatCivList = (list: readonly Civ[]): string =>
  list.length <= 2 ? list.map((c) => c.zh).join('、') : `${list[0]!.zh}、${list[1]!.zh} 等 ${list.length} 个文明`;

export interface CivRankFilterResult<Row> { rows: Row[]; emptyMessage: string | null; }

export function filterCivRankRows<Row extends { civ: string; civZh: string }>(
  rows: readonly Row[], rawQuery: string, entity: { zh: string; civs: readonly string[] }, age: number, verb: '训练' | '建造',
): CivRankFilterResult<Row> {
  const trimmed = rawQuery.trim();
  const q = trimmed ? norm(trimmed) : '';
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

export interface CivRankChampionItem<Col extends string = string> {
  col: Col; label: string; bestDir: SortDir; value: number; formattedValue: string; civs: { civ: string; civZh: string }[];
}

export interface CivRankColMetaBase<Col extends string = string> {
  col: Col; shortLabel: string; unitLabel?: string; fullLabel: string; championLabel: string; bestDir: SortDir;
}

export function computeRankAgeBounds(ages: readonly number[], fallbackAge: number): { minAge: number; standardAge: number; availableAges: number[] } {
  const fallback = Math.max(1, Math.min(4, fallbackAge));
  const clampedMin = Math.max(1, Math.min(4, ages.length ? Math.min(...ages) : fallback));
  const standardAge = Math.max(clampedMin, Math.min(4, ages.length ? Math.max(...ages) : fallback));
  const availableAges: number[] = [];
  for (let a = clampedMin; a <= 4; a++) availableAges.push(a);
  return { minAge: clampedMin, standardAge, availableAges };
}

/** 稳定排序：null 沉底；主维度按展示精度比较，同值按 生命降序 -> 总价升序 -> 文明英文名升序。 */
export function sortCivRankRows<Col extends string, Row extends { civ: string; hp: number; totalCost: number } & Record<Col, number | null>>(
  rows: readonly Row[], col: Col | 'civ', dir: SortDir, quantize: (col: Col, value: number) => number,
): Row[] {
  return [...rows].sort((a, b) => {
    let primary: number;
    if (col === 'civ') {
      primary = dir === 'asc' ? a.civ.localeCompare(b.civ) : b.civ.localeCompare(a.civ);
    } else {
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

/** 按指定文明行子集计算各列最优值与「各项第一」（少于半数领先，n=2 放行 1/2 唯一胜出）。 */
export function computeCivRankSummary<Col extends string, Row extends { civ: string; civZh: string } & Record<Col, number | null>>(
  rows: readonly Row[],
  cols: readonly Col[],
  metaByCol: Readonly<Record<Col, Pick<CivRankColMetaBase<Col>, 'championLabel' | 'bestDir'>>>,
  quantize: (col: Col, value: number) => number,
  format: (col: Col, value: number) => string,
): { bestValues: Partial<Record<Col, number>>; champions: CivRankChampionItem<Col>[] } {
  const bestValues: Partial<Record<Col, number>> = {};
  const champions: CivRankChampionItem<Col>[] = [];
  if (rows.length < 2) return { bestValues, champions };
  for (const col of cols) {
    const meta = metaByCol[col];
    const valid = rows.filter((r) => r[col] !== null);
    if (valid.length < 2) continue;
    let best = quantize(col, valid[0]![col]!);
    for (let i = 1; i < valid.length; i++) {
      const v = quantize(col, valid[i]![col]!);
      if (meta.bestDir === 'desc' ? v > best : v < best) best = v;
    }
    const leaders = valid.filter((r) => Math.abs(quantize(col, r[col]!) - best) <= RANK_EPS);
    if (!(leaders.length < valid.length / 2 || (valid.length === 2 && leaders.length === 1))) continue;
    bestValues[col] = best;
    champions.push({ col, label: meta.championLabel, bestDir: meta.bestDir, value: best, formattedValue: format(col, best), civs: leaders.map((r) => ({ civ: r.civ, civZh: r.civZh })) });
  }
  return { bestValues, champions };
}

export function isCivRankBestCell<Col extends string>(
  bestValues: Partial<Record<Col, number>>, col: Col, value: number | null, quantize: (col: Col, value: number) => number,
): boolean {
  if (value === null) return false;
  const best = bestValues[col];
  return best !== undefined && Math.abs(quantize(col, value) - best) <= RANK_EPS;
}

export function extractCommonRankTags<Row>(rows: readonly Row[], getTags: (row: Row) => readonly string[], setTags: (row: Row, next: string[]) => void): string[] {
  if (rows.length < 2) return [];
  const common = getTags(rows[0]!).filter((tag) => rows.every((r) => getTags(r).includes(tag)));
  if (common.length > 0) {
    const set = new Set(common);
    for (const r of rows) setTags(r, getTags(r).filter((t) => !set.has(t)));
  }
  return common;
}

export interface MechTagSegment { text: string; spaceAfter: boolean; }

export function splitMechTagSegments(tag: string): MechTagSegment[] {
  const out: MechTagSegment[] = [];
  let rest = tag;
  if (rest.startsWith('未计入：')) {
    out.push({ text: '未计入：', spaceAfter: false });
    rest = rest.slice('未计入：'.length);
  }
  if (!rest) return out;
  const chunks = rest.split(' · ');
  chunks.forEach((chunk, idx) => {
    const isLast = idx === chunks.length - 1;
    out.push({ text: isLast ? chunk : `${chunk} ·`, spaceAfter: !isLast });
  });
  return out;
}
