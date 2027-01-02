/** Deterministic pure aggregations for the dashboard windows view. */
import {
  LAND_AXES,
  NAVAL_AXES,
  type AxisStatus,
  type CivEvalRuntimeEntry,
  type CivEvaluationRuntimeData,
  type EvalAge,
  type LandAxisKey,
  type NavalAxisKey,
  type NavalAxisStatus,
  type NavalCivEvalRuntimeEntry,
  type NavalEvaluationRuntimeData,
} from './civEvaluationTypes';
import { rankCompetition, sliceTopWithTies, sumTenths, toTenth, type RankedRow } from './shared/rankViewHelpers';
import type { Civ } from './types';

type CivCatalog = readonly Pick<Civ, 'en'>[];
type FieldMilAxisKey = 'cavalry' | 'ranged' | 'infantry' | 'siege' | 'monk';
const FIELD_MIL_AXIS_KEYS: readonly FieldMilAxisKey[] = ['cavalry', 'ranged', 'infantry', 'siege', 'monk'];
const enCompare = (a: string, b: string) => a.localeCompare(b, 'en');

export interface ScissorsPeakUnit { readonly axis: LandAxisKey; readonly unitId: number | null; readonly unitZh: string | null }
export interface ScissorsPeakLeader { readonly en: string; readonly peaks: readonly ScissorsPeakUnit[] }
export interface ScissorsKpi { readonly value10: number; readonly ens: readonly string[] }
interface ScissorsPeakKpi extends ScissorsKpi { readonly leaders: readonly ScissorsPeakLeader[] }
export interface ScissorsRow {
  readonly en: string; readonly fullSum10: number; readonly noneSum10: number; readonly diffSum10: number;
  readonly noneMilPeak10: number; readonly noneMilPeakAxes: readonly ScissorsPeakUnit[];
}
export type ScissorsSortKey = 'drop' | 'noneAvg' | 'noneMilPeak';
export interface ScissorsResult {
  readonly age: EvalAge; readonly rows: readonly ScissorsRow[]; readonly rankings: Readonly<Record<ScissorsSortKey, readonly RankedRow<ScissorsRow>[]>>;
  readonly kpis: { readonly largestDrop: ScissorsKpi; readonly bestNoneAvg: ScissorsKpi; readonly bestNoneMilPeak: ScissorsPeakKpi };
  readonly representative: { readonly a: string; readonly b: string };
}
export interface AgeWindowRow {
  readonly en: string; readonly a2Sum10: number; readonly a3Sum10: number; readonly a4Sum10: number;
  readonly delta34Sum10: number; readonly a2MilPeak10: number; readonly a2Eco10: number; readonly a2LockedCount: number;
}
export interface AgeWindowsResult {
  readonly rows: readonly AgeWindowRow[]; readonly feudal: readonly RankedRow<AgeWindowRow>[];
  readonly castlePeak: readonly RankedRow<AgeWindowRow>[]; readonly lateBloom: readonly RankedRow<AgeWindowRow>[];
  readonly flatCount: number; readonly representative: { readonly a: string; readonly b: string };
}
export interface AxisMark<K extends string, S extends string> { readonly key: K; readonly status: S }
export interface PolarizationRow {
  readonly en: string; readonly scores10: readonly number[]; readonly sum10: number; readonly min10: number; readonly max10: number;
  readonly spread10: number; readonly minAxes: readonly LandAxisKey[]; readonly maxAxes: readonly LandAxisKey[];
  readonly missingAxes: readonly AxisMark<LandAxisKey, AxisStatus>[]; readonly allAxesOk: boolean;
}
export interface PolarizationResult {
  readonly rows: readonly PolarizationRow[]; readonly allOkCount: number; readonly totalCount: number;
  readonly noShortage: readonly RankedRow<PolarizationRow>[]; readonly balanced: readonly RankedRow<PolarizationRow>[];
  readonly polarizedAllOk: readonly RankedRow<PolarizationRow>[]; readonly polarizedAll: readonly RankedRow<PolarizationRow>[];
  readonly representativeAllOk: { readonly a: string; readonly b: string }; readonly representativeAll: { readonly a: string; readonly b: string };
}
export interface NavalAxisLeader { readonly axis: NavalAxisKey; readonly unlocked: boolean; readonly score10: number; readonly leaders: readonly string[] }
export interface NavalOverallRow {
  readonly en: string; readonly scores10: readonly number[]; readonly sum10: number; readonly max10: number;
  readonly missingAxes: readonly AxisMark<NavalAxisKey, NavalAxisStatus>[];
}
export interface NavalWindowResult {
  readonly age: EvalAge; readonly leaders: readonly NavalAxisLeader[]; readonly overall: readonly RankedRow<NavalOverallRow>[];
  readonly representative: { readonly a: string; readonly b: string };
}
export type EcoCliffSpan = '34' | '24';
export interface LandEcoCliffRow { readonly en: string; readonly from10: number; readonly to10: number; readonly delta10: number }
export interface LandEcoCliffResult {
  readonly span: EcoCliffSpan; readonly fromAge: 2 | 3; readonly toAge: 4;
  readonly ranked: readonly RankedRow<LandEcoCliffRow>[]; readonly topWithTies: readonly RankedRow<LandEcoCliffRow>[]; readonly maxAbsDelta10: number;
}
export interface NoGoldEcoShiftRow { readonly en: string; readonly full10: number; readonly none10: number; readonly delta10: number }
export interface NoGoldEcoShiftResult {
  readonly age: EvalAge; readonly gains: readonly RankedRow<NoGoldEcoShiftRow>[]; readonly topGains: readonly RankedRow<NoGoldEcoShiftRow>[];
  readonly drops: readonly RankedRow<NoGoldEcoShiftRow>[]; readonly topDrops: readonly RankedRow<NoGoldEcoShiftRow>[];
  readonly allRanked: readonly RankedRow<NoGoldEcoShiftRow>[]; readonly maxAbsDelta10: number;
}

function assertCompleteSlice<K extends string, S extends string>(
  slice: {
    readonly meta?: { readonly slice?: { readonly theater?: string; readonly goldState?: string; readonly age?: number } };
    readonly axes: readonly { key: K }[];
    readonly civs: Record<string, { readonly scores: readonly number[]; readonly axes: unknown } | undefined>;
  },
  theater: 'land' | 'naval',
  validGoldStates: readonly string[],
  expectedAxes: readonly { key: K }[],
  validStatuses: readonly S[],
  civs: CivCatalog,
  label: string,
): void {
  const meta = slice.meta?.slice;
  if (!meta || meta.theater !== theater || !validGoldStates.includes(meta.goldState ?? '')) throw new Error(`${label}评估切片元数据不完整。`);
  if (meta.age !== 2 && meta.age !== 3 && meta.age !== 4) throw new Error(`${label}评估切片所属时代不完整。`);
  if (slice.axes.length !== expectedAxes.length || slice.axes.some((a, i) => a.key !== expectedAxes[i]?.key)) throw new Error(`${label}评估切片必需轴不完整。`);
  const keys = Object.keys(slice.civs);
  const expected = new Set(civs.map((c) => c.en));
  const present = new Set(keys);
  for (const civ of civs) if (!present.has(civ.en)) throw new Error(`${label}评估切片缺少文明 ${civ.en}。`);
  if (keys.length !== expected.size || keys.some((k) => !expected.has(k))) throw new Error(`${label}评估切片文明集合不完整。`);
  for (const civ of civs) {
    const entry = slice.civs[civ.en];
    if (!entry) throw new Error(`${label}评估切片缺少文明 ${civ.en}。`);
    if (entry.scores.length !== expectedAxes.length || entry.scores.some((s) => !Number.isFinite(s))) throw new Error(`文明 ${civ.en} 的评估分数不完整。`);
    for (const axis of expectedAxes) {
      const ev = (entry.axes as Record<string, { status?: unknown; score?: unknown } | undefined>)[axis.key];
      if (!ev || typeof ev !== 'object') throw new Error(`${label}评估切片文明 ${civ.en} 缺少${axis.key}分项。`);
      if (!validStatuses.includes(ev.status as S)) throw new Error(`${label}评估切片文明 ${civ.en} 的${axis.key}状态无效。`);
      if (typeof ev.score !== 'number' || !Number.isFinite(ev.score)) throw new Error(`${label}评估切片文明 ${civ.en} 的${axis.key}分值无效。`);
    }
  }
}

export const assertCompleteLandSlice = (slice: CivEvaluationRuntimeData, civs: CivCatalog): void =>
  assertCompleteSlice(slice, 'land', ['full', 'none'], LAND_AXES, ['ok', 'locked', 'no-free-unit', 'none'], civs, '陆战');

export const assertCompleteNavalSlice = (slice: NavalEvaluationRuntimeData, civs: CivCatalog): void =>
  assertCompleteSlice(slice, 'naval', ['full'], NAVAL_AXES, ['ok', 'age-locked', 'missing-line'], civs, '海战');

const assertLandAge = (slice: CivEvaluationRuntimeData, expectedAge: EvalAge, label: string) => {
  if (slice.meta.slice.age !== expectedAge) throw new Error(`${label}评估切片所属时代不完整。`);
};
const assertSameLandAge = (a: CivEvaluationRuntimeData, b: CivEvaluationRuntimeData) => {
  if (a.meta.slice.age !== b.meta.slice.age) throw new Error('满金与缺金评估切片所属时代不一致。');
};

function pickDistinctPair<T extends { en: string }>(
  first: readonly RankedRow<T>[],
  second: readonly RankedRow<T>[],
  fallback: readonly T[],
): { readonly a: string; readonly b: string } {
  let a = first[0]?.item.en ?? fallback[0]?.en;
  let b = second[0]?.item.en ?? fallback[1]?.en ?? fallback[0]?.en;
  if (a === b) b = second[1]?.item.en ?? first[1]?.item.en ?? fallback[1]?.en ?? b;
  if (a === b) a = first[1]?.item.en ?? a;
  return { a: a!, b: b! };
}

function extractFieldMilPeak(entry: CivEvalRuntimeEntry): { readonly peak10: number; readonly peaks: readonly ScissorsPeakUnit[] } {
  const candidates = FIELD_MIL_AXIS_KEYS.flatMap((axis, i) => {
    const ev = entry.axes[axis];
    if (ev.status !== 'ok') return [];
    const first = ev.lines?.[0];
    const unitZh = first?.zh.trim() || null;
    return [{ axis, score10: toTenth(entry.scores[i] ?? 0), unitId: unitZh && first && Number.isFinite(first.id) ? first.id : null, unitZh }];
  });
  if (!candidates.length) return { peak10: 0, peaks: [] };
  const peak10 = Math.max(...candidates.map((c) => c.score10));
  return { peak10, peaks: candidates.filter((c) => c.score10 === peak10).map(({ axis, unitId, unitZh }) => ({ axis, unitId, unitZh })) };
}

export function computeScissorsRanking(fullSlice: CivEvaluationRuntimeData, noneSlice: CivEvaluationRuntimeData, civs: CivCatalog): ScissorsResult {
  assertCompleteLandSlice(fullSlice, civs);
  assertCompleteLandSlice(noneSlice, civs);
  assertSameLandAge(fullSlice, noneSlice);
  const rows: ScissorsRow[] = civs.map((civ) => {
    const fullSum10 = sumTenths(fullSlice.civs[civ.en]!.scores);
    const none = noneSlice.civs[civ.en]!;
    const noneSum10 = sumTenths(none.scores);
    const { peak10: noneMilPeak10, peaks: noneMilPeakAxes } = extractFieldMilPeak(none);
    return { en: civ.en, fullSum10, noneSum10, diffSum10: noneSum10 - fullSum10, noneMilPeak10, noneMilPeakAxes };
  });
  const drop = rankCompetition(rows, (r) => r.diffSum10, (a, b) => a.diffSum10 - b.diffSum10 || b.fullSum10 - a.fullSum10 || enCompare(a.en, b.en));
  const noneAvg = rankCompetition(rows, (r) => r.noneSum10, (a, b) => b.noneSum10 - a.noneSum10 || b.noneMilPeak10 - a.noneMilPeak10 || enCompare(a.en, b.en));
  const noneMilPeak = rankCompetition(rows, (r) => r.noneMilPeak10, (a, b) => b.noneMilPeak10 - a.noneMilPeak10 || b.noneSum10 - a.noneSum10 || enCompare(a.en, b.en));
  const extremeKpi = (val: (r: ScissorsRow) => number, fn: (...n: number[]) => number): ScissorsKpi => {
    const target = fn(...rows.map(val));
    return { value10: target, ens: rows.filter((r) => val(r) === target).map((r) => r.en).sort(enCompare) };
  };
  const peakVal = rows.length ? Math.max(...rows.map((r) => r.noneMilPeak10)) : 0;
  const peakLeaders = rows.length
    ? rows.filter((r) => r.noneMilPeak10 === peakVal).sort((a, b) => enCompare(a.en, b.en)).map((r) => ({ en: r.en, peaks: r.noneMilPeakAxes }))
    : [];
  const a = drop[0]?.item.en ?? rows[0]?.en;
  let b = noneAvg[0]?.item.en ?? rows[0]?.en;
  if (a && b === a) b = noneAvg[1]?.item.en ?? b;
  return {
    age: fullSlice.meta.slice.age,
    rows,
    rankings: { drop, noneAvg, noneMilPeak },
    kpis: { largestDrop: extremeKpi((r) => r.diffSum10, Math.min), bestNoneAvg: extremeKpi((r) => r.noneSum10, Math.max), bestNoneMilPeak: { value10: peakVal, ens: peakLeaders.map((l) => l.en), leaders: peakLeaders } },
    representative: { a: a!, b: b! },
  };
}

export function computeAgeWindows(a2: CivEvaluationRuntimeData, a3: CivEvaluationRuntimeData, a4: CivEvaluationRuntimeData, civs: CivCatalog): AgeWindowsResult {
  for (const s of [a2, a3, a4]) assertCompleteLandSlice(s, civs);
  assertLandAge(a2, 2, '封建陆战');
  assertLandAge(a3, 3, '城堡陆战');
  assertLandAge(a4, 4, '帝王陆战');
  const rows: AgeWindowRow[] = civs.map((civ) => {
    const [e2, e3, e4] = [a2.civs[civ.en]!, a3.civs[civ.en]!, a4.civs[civ.en]!];
    const [a2Sum10, a3Sum10, a4Sum10] = [sumTenths(e2.scores), sumTenths(e3.scores), sumTenths(e4.scores)];
    return {
      en: civ.en, a2Sum10, a3Sum10, a4Sum10, delta34Sum10: a4Sum10 - a3Sum10,
      a2MilPeak10: extractFieldMilPeak(e2).peak10, a2Eco10: toTenth(e2.scores[6] ?? 0),
      a2LockedCount: LAND_AXES.filter((axis) => e2.axes[axis.key].status === 'locked').length,
    };
  });
  const feudal = rankCompetition(rows, (r) => r.a2Sum10, (a, b) => b.a2Sum10 - a.a2Sum10 || b.a2MilPeak10 - a.a2MilPeak10 || enCompare(a.en, b.en));
  const castleRows = rows.filter((r) => r.a3Sum10 > r.a2Sum10 && r.a3Sum10 > r.a4Sum10);
  const lateRows = rows.filter((r) => r.a4Sum10 > r.a3Sum10);
  const castlePeak = rankCompetition(castleRows, (r) => r.delta34Sum10, (a, b) => a.delta34Sum10 - b.delta34Sum10 || b.a3Sum10 - a.a3Sum10 || enCompare(a.en, b.en));
  const lateBloom = rankCompetition(lateRows, (r) => r.delta34Sum10, (a, b) => b.delta34Sum10 - a.delta34Sum10 || b.a4Sum10 - a.a4Sum10 || enCompare(a.en, b.en));
  return { rows, feudal, castlePeak, lateBloom, flatCount: rows.length - castleRows.length - lateRows.length, representative: pickDistinctPair(castlePeak, lateBloom, rows) };
}

export function computePolarization(slice: CivEvaluationRuntimeData, civs: CivCatalog): PolarizationResult {
  assertCompleteLandSlice(slice, civs);
  assertLandAge(slice, 4, '帝王陆战');
  const rows: PolarizationRow[] = civs.map((civ) => {
    const entry = slice.civs[civ.en]!;
    const scores10 = entry.scores.map(toTenth);
    const min10 = Math.min(...scores10);
    const max10 = Math.max(...scores10);
    const missingAxes = LAND_AXES.filter((a) => entry.axes[a.key].status !== 'ok').map((a) => ({ key: a.key, status: entry.axes[a.key].status }));
    return {
      en: civ.en, scores10, sum10: scores10.reduce((acc, v) => acc + v, 0), min10, max10, spread10: max10 - min10,
      minAxes: LAND_AXES.filter((_, i) => scores10[i] === min10).map((a) => a.key),
      maxAxes: LAND_AXES.filter((_, i) => scores10[i] === max10).map((a) => a.key),
      missingAxes, allAxesOk: !missingAxes.length,
    };
  });
  const noShortage = rankCompetition(rows, (r) => r.min10, (a, b) => b.min10 - a.min10 || a.spread10 - b.spread10 || b.sum10 - a.sum10 || enCompare(a.en, b.en));
  const balanced = rankCompetition(rows, (r) => r.spread10, (a, b) => a.spread10 - b.spread10 || b.min10 - a.min10 || b.sum10 - a.sum10 || enCompare(a.en, b.en));
  const polCmp = (a: PolarizationRow, b: PolarizationRow) => b.spread10 - a.spread10 || b.max10 - a.max10 || b.sum10 - a.sum10 || enCompare(a.en, b.en);
  const polarizedAll = rankCompetition(rows, (r) => r.spread10, polCmp);
  const polarizedAllOk = rankCompetition(rows.filter((r) => r.allAxesOk), (r) => r.spread10, polCmp);
  return {
    rows, allOkCount: rows.filter((r) => r.allAxesOk).length, totalCount: rows.length, noShortage, balanced, polarizedAllOk, polarizedAll,
    representativeAllOk: pickDistinctPair(noShortage, polarizedAllOk, rows),
    representativeAll: pickDistinctPair(noShortage, polarizedAll, rows),
  };
}

export function computeNavalWindow(slice: NavalEvaluationRuntimeData, civs: CivCatalog): NavalWindowResult {
  assertCompleteNavalSlice(slice, civs);
  const leaders = NAVAL_AXES.map((axis, idx) => {
    const okRows = civs.flatMap((civ) => slice.civs[civ.en]!.axes[axis.key].status === 'ok' ? [{ en: civ.en, score10: toTenth(slice.civs[civ.en]!.scores[idx] ?? 0) }] : []);
    if (!okRows.length) return { axis: axis.key, unlocked: false, score10: 0, leaders: [] };
    const score10 = Math.max(...okRows.map((r) => r.score10));
    return { axis: axis.key, unlocked: true, score10, leaders: okRows.filter((r) => r.score10 === score10).map((r) => r.en).sort(enCompare) };
  });
  const rows: NavalOverallRow[] = civs.map((civ) => {
    const entry: NavalCivEvalRuntimeEntry = slice.civs[civ.en]!;
    const scores10 = entry.scores.map(toTenth);
    return {
      en: civ.en, scores10, sum10: scores10.reduce((acc, v) => acc + v, 0), max10: Math.max(...scores10),
      missingAxes: NAVAL_AXES.filter((a) => entry.axes[a.key].status !== 'ok').map((a) => ({ key: a.key, status: entry.axes[a.key].status })),
    };
  });
  const overall = rankCompetition(rows, (r) => r.sum10, (a, b) => b.sum10 - a.sum10 || b.max10 - a.max10 || enCompare(a.en, b.en));
  return { age: slice.meta.slice.age, leaders, overall, representative: { a: overall[0]?.item.en ?? rows[0]?.en ?? '', b: overall[1]?.item.en ?? rows[1]?.en ?? '' } };
}

export function computeLandEcoCliff(fromSlice: CivEvaluationRuntimeData, toSlice: CivEvaluationRuntimeData, span: EcoCliffSpan, civs: CivCatalog): LandEcoCliffResult {
  assertCompleteLandSlice(fromSlice, civs);
  assertCompleteLandSlice(toSlice, civs);
  const fromAge: 2 | 3 = span === '24' ? 2 : 3;
  assertLandAge(fromSlice, fromAge, '经济分起点');
  assertLandAge(toSlice, 4, '帝王经济分');
  const rows: LandEcoCliffRow[] = civs.map((civ) => {
    const from10 = toTenth(fromSlice.civs[civ.en]!.scores[6] ?? 0);
    const to10 = toTenth(toSlice.civs[civ.en]!.scores[6] ?? 0);
    return { en: civ.en, from10, to10, delta10: to10 - from10 };
  });
  const ranked = rankCompetition(rows, (r) => r.delta10, (a, b) => a.delta10 - b.delta10 || b.from10 - a.from10 || enCompare(a.en, b.en));
  return { span, fromAge, toAge: 4, ranked, topWithTies: sliceTopWithTies(ranked, 5), maxAbsDelta10: Math.max(1, ...rows.map((r) => Math.abs(r.delta10))) };
}

export function computeNoGoldEcoShift(fullSlice: CivEvaluationRuntimeData, noneSlice: CivEvaluationRuntimeData, civs: CivCatalog): NoGoldEcoShiftResult {
  assertCompleteLandSlice(fullSlice, civs);
  assertCompleteLandSlice(noneSlice, civs);
  assertSameLandAge(fullSlice, noneSlice);
  const rows: NoGoldEcoShiftRow[] = civs.map((civ) => {
    const full10 = toTenth(fullSlice.civs[civ.en]!.scores[6] ?? 0);
    const none10 = toTenth(noneSlice.civs[civ.en]!.scores[6] ?? 0);
    return { en: civ.en, full10, none10, delta10: none10 - full10 };
  });
  const descCmp = (a: NoGoldEcoShiftRow, b: NoGoldEcoShiftRow) => b.delta10 - a.delta10 || b.none10 - a.none10 || enCompare(a.en, b.en);
  const gains = rankCompetition(rows.filter((r) => r.delta10 > 0), (r) => r.delta10, descCmp);
  const drops = rankCompetition(rows.filter((r) => r.delta10 < 0), (r) => r.delta10, (a, b) => a.delta10 - b.delta10 || b.full10 - a.full10 || enCompare(a.en, b.en));
  return {
    age: fullSlice.meta.slice.age, gains, topGains: sliceTopWithTies(gains, 5), drops, topDrops: sliceTopWithTies(drops, 5),
    allRanked: rankCompetition(rows, (r) => r.delta10, descCmp), maxAbsDelta10: Math.max(1, ...rows.map((r) => Math.abs(r.delta10))),
  };
}
