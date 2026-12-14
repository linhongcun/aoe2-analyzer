/** issue 1794: deterministic pure aggregations for the dashboard windows view. */
import {
  LAND_AXES,
  NAVAL_AXES,
  type AxisStatus,
  type CivEvalEntry,
  type CivEvaluationData,
  type EvalAge,
  type LandAxisKey,
  type NavalAxisKey,
  type NavalAxisStatus,
  type NavalEvaluationData,
} from './civEvaluationTypes';
import { rankCompetition, sliceTopWithTies, sumTenths, toTenth, type RankedRow } from './dashboardRank';
import type { Civ } from './types';

type CivCatalog = readonly Pick<Civ, 'en'>[];

function assertFiniteScores(scores: readonly number[], expected: number, en: string): void {
  if (scores.length !== expected || scores.some((score) => !Number.isFinite(score))) throw new Error(`文明 ${en} 的评估分数不完整。`);
}

function assertExactCivSet(sliceCivs: object, civs: CivCatalog, label: string): void {
  const keys = Object.keys(sliceCivs);
  const expected = new Set(civs.map((civ) => civ.en));
  const present = new Set(keys);
  for (const civ of civs) if (!present.has(civ.en)) throw new Error(`${label}评估切片缺少文明 ${civ.en}。`);
  if (keys.length !== expected.size || keys.some((key) => !expected.has(key))) throw new Error(`${label}评估切片文明集合不完整。`);
}

function assertAxesEvidence<K extends string, S extends string>(
  entry: { readonly axes: unknown },
  axes: readonly { key: K }[],
  validStatuses: readonly S[],
  en: string,
  label: string,
): void {
  for (const axis of axes) {
    const evidence = (entry.axes as unknown as Record<string, { status?: unknown; score?: unknown } | undefined>)[axis.key];
    if (!evidence || typeof evidence !== 'object') throw new Error(`${label}评估切片文明 ${en} 缺少${axis.key}分项。`);
    if (!validStatuses.includes(evidence.status as S)) throw new Error(`${label}评估切片文明 ${en} 的${axis.key}状态无效。`);
    if (typeof evidence.score !== 'number' || !Number.isFinite(evidence.score)) throw new Error(`${label}评估切片文明 ${en} 的${axis.key}分值无效。`);
  }
}

function assertValidEvalAge(age: number, label: string): void {
  if (age !== 2 && age !== 3 && age !== 4) throw new Error(`${label}评估切片所属时代不完整。`);
}

function assertLandSliceMeta(slice: CivEvaluationData): void {
  const meta = slice.meta?.slice;
  if (!meta || meta.theater !== 'land' || (meta.goldState !== 'full' && meta.goldState !== 'none')) throw new Error('陆战评估切片元数据不完整。');
  assertValidEvalAge(meta.age, '陆战');
}

function assertNavalSliceMeta(slice: NavalEvaluationData): void {
  const meta = slice.meta?.slice;
  if (!meta || meta.theater !== 'naval' || meta.goldState !== 'full') throw new Error('海战评估切片元数据不完整。');
  assertValidEvalAge(meta.age, '海战');
}

export function assertCompleteLandSlice(slice: CivEvaluationData, civs: CivCatalog): void {
  assertLandSliceMeta(slice);
  if (slice.axes.length !== 7 || slice.axes.some((axis, index) => axis.key !== LAND_AXES[index]?.key)) throw new Error('陆战评估切片必需轴不完整。');
  assertExactCivSet(slice.civs, civs, '陆战');
  for (const civ of civs) {
    const entry = slice.civs[civ.en];
    if (!entry) throw new Error(`陆战评估切片缺少文明 ${civ.en}。`);
    assertFiniteScores(entry.scores, 7, civ.en);
    assertAxesEvidence(entry, LAND_AXES, ['ok', 'locked', 'no-free-unit', 'none'], civ.en, '陆战');
  }
}

export function assertCompleteNavalSlice(slice: NavalEvaluationData, civs: CivCatalog): void {
  assertNavalSliceMeta(slice);
  if (slice.axes.length !== 6 || slice.axes.some((axis, index) => axis.key !== NAVAL_AXES[index]?.key)) throw new Error('海战评估切片必需轴不完整。');
  assertExactCivSet(slice.civs, civs, '海战');
  for (const civ of civs) {
    const entry = slice.civs[civ.en];
    if (!entry) throw new Error(`海战评估切片缺少文明 ${civ.en}。`);
    assertFiniteScores(entry.scores, 6, civ.en);
    assertAxesEvidence(entry, NAVAL_AXES, ['ok', 'age-locked', 'missing-line'], civ.en, '海战');
  }
}

function assertLandSliceAge(slice: CivEvaluationData, expectedAge: EvalAge, label: string): void {
  if (slice.meta.slice.age !== expectedAge) throw new Error(`${label}评估切片所属时代不完整。`);
}

function assertSameLandAge(fullSlice: CivEvaluationData, noneSlice: CivEvaluationData): void {
  if (fullSlice.meta.slice.age !== noneSlice.meta.slice.age) throw new Error('满金与缺金评估切片所属时代不一致。');
}

const enCompare = (a: string, b: string) => a.localeCompare(b, 'en');

// issue 1818: 前 5 个野战/作战单位轴（骑兵、远程、步兵、攻城、僧侣），严格排除 defense/economy。
type FieldMilAxisKey = 'cavalry' | 'ranged' | 'infantry' | 'siege' | 'monk';
const FIELD_MIL_AXIS_KEYS: readonly FieldMilAxisKey[] = ['cavalry', 'ranged', 'infantry', 'siege', 'monk'];

export interface ScissorsPeakUnit {
  readonly axis: LandAxisKey;
  readonly unitId: number | null;
  readonly unitZh: string | null;
}

export interface ScissorsPeakLeader {
  readonly en: string;
  readonly peaks: readonly ScissorsPeakUnit[];
}

interface FieldMilPeak {
  readonly peak10: number;
  readonly peaks: readonly ScissorsPeakUnit[];
}

interface ScissorsPeakKpi extends ScissorsKpi {
  readonly leaders: readonly ScissorsPeakLeader[];
}

function extractFieldMilPeak(entry: CivEvalEntry): FieldMilPeak {
  const candidates: Array<ScissorsPeakUnit & { readonly score10: number }> = [];
  for (let index = 0; index < FIELD_MIL_AXIS_KEYS.length; index += 1) {
    const axis = FIELD_MIL_AXIS_KEYS[index]!;
    const evidence = entry.axes[axis];
    if (evidence.status !== 'ok') continue;
    const score10 = toTenth(entry.scores[index] ?? 0);
    const firstLine = evidence.lines[0];
    const rawZh = firstLine?.zh.trim() ?? '';
    const unitZh = rawZh.length > 0 ? rawZh : null;
    const unitId = unitZh !== null && firstLine && Number.isFinite(firstLine.id) ? firstLine.id : null;
    candidates.push({
      axis,
      score10,
      unitId,
      unitZh,
    });
  }
  if (!candidates.length) {
    return { peak10: 0, peaks: [] };
  }
  const peak10 = Math.max(...candidates.map((candidate) => candidate.score10));
  const peaks: ScissorsPeakUnit[] = candidates
    .filter((candidate) => candidate.score10 === peak10)
    .map(({ axis, unitId, unitZh }) => ({ axis, unitId, unitZh }));
  return { peak10, peaks };
}

export interface ScissorsRow {
  readonly en: string;
  readonly fullSum10: number;
  readonly noneSum10: number;
  readonly diffSum10: number;
  readonly noneMilPeak10: number;
  readonly noneMilPeakAxes: readonly ScissorsPeakUnit[];
}

export type ScissorsSortKey = 'drop' | 'noneAvg' | 'noneMilPeak';

export interface ScissorsKpi {
  readonly value10: number;
  readonly ens: readonly string[];
}

export interface ScissorsResult {
  readonly age: EvalAge;
  readonly rows: readonly ScissorsRow[];
  readonly rankings: Readonly<Record<ScissorsSortKey, readonly RankedRow<ScissorsRow>[]>>;
  readonly kpis: {
    readonly largestDrop: ScissorsKpi;
    readonly bestNoneAvg: ScissorsKpi;
    readonly bestNoneMilPeak: ScissorsPeakKpi;
  };
  readonly representative: { readonly a: string; readonly b: string };
}

function scissorsRows(fullSlice: CivEvaluationData, noneSlice: CivEvaluationData, civs: CivCatalog): ScissorsRow[] {
  return civs.map((civ) => {
    const full = fullSlice.civs[civ.en]!;
    const none = noneSlice.civs[civ.en]!;
    const fullSum10 = sumTenths(full.scores);
    const noneSum10 = sumTenths(none.scores);
    const { peak10: noneMilPeak10, peaks: noneMilPeakAxes } = extractFieldMilPeak(none);
    return {
      en: civ.en,
      fullSum10,
      noneSum10,
      diffSum10: noneSum10 - fullSum10,
      noneMilPeak10,
      noneMilPeakAxes,
    };
  });
}

function kpi(rows: readonly ScissorsRow[], value: (row: ScissorsRow) => number, pick: 'min' | 'max'): ScissorsKpi {
  const values = rows.map(value);
  const target = pick === 'min' ? Math.min(...values) : Math.max(...values);
  return {
    value10: target,
    ens: rows
      .filter((row) => value(row) === target)
      .map((row) => row.en)
      .sort(enCompare),
  };
}

function peakKpi(rows: readonly ScissorsRow[]): ScissorsPeakKpi {
  if (!rows.length) return { value10: 0, ens: [], leaders: [] };
  const value10 = Math.max(...rows.map((row) => row.noneMilPeak10));
  const leaders: ScissorsPeakLeader[] = rows
    .filter((row) => row.noneMilPeak10 === value10)
    .sort((a, b) => enCompare(a.en, b.en))
    .map((row) => ({ en: row.en, peaks: row.noneMilPeakAxes }));
  return { value10, ens: leaders.map((leader) => leader.en), leaders };
}

export function computeScissorsRanking(fullSlice: CivEvaluationData, noneSlice: CivEvaluationData, civs: CivCatalog): ScissorsResult {
  assertCompleteLandSlice(fullSlice, civs);
  assertCompleteLandSlice(noneSlice, civs);
  assertSameLandAge(fullSlice, noneSlice);
  const rows = scissorsRows(fullSlice, noneSlice, civs);
  const drop = rankCompetition(
    rows,
    (row) => row.diffSum10,
    (a, b) => a.diffSum10 - b.diffSum10 || b.fullSum10 - a.fullSum10 || enCompare(a.en, b.en),
  );
  const noneAvg = rankCompetition(
    rows,
    (row) => row.noneSum10,
    (a, b) => b.noneSum10 - a.noneSum10 || b.noneMilPeak10 - a.noneMilPeak10 || enCompare(a.en, b.en),
  );
  const noneMilPeak = rankCompetition(
    rows,
    (row) => row.noneMilPeak10,
    (a, b) => b.noneMilPeak10 - a.noneMilPeak10 || b.noneSum10 - a.noneSum10 || enCompare(a.en, b.en),
  );
  const a = drop[0]?.item.en ?? rows[0]?.en;
  let b = noneAvg[0]?.item.en ?? rows[0]?.en;
  if (a && b === a) b = noneAvg[1]?.item.en ?? b;
  return {
    age: fullSlice.meta.slice.age,
    rows,
    rankings: { drop, noneAvg, noneMilPeak },
    kpis: {
      largestDrop: kpi(rows, (row) => row.diffSum10, 'min'),
      bestNoneAvg: kpi(rows, (row) => row.noneSum10, 'max'),
      bestNoneMilPeak: peakKpi(rows),
    },
    representative: { a: a!, b: b! },
  };
}

export interface AgeWindowRow {
  readonly en: string;
  readonly a2Sum10: number;
  readonly a3Sum10: number;
  readonly a4Sum10: number;
  readonly delta34Sum10: number;
  readonly a2MilPeak10: number;
  readonly a2Eco10: number;
  readonly a2LockedCount: number;
}

export interface AgeWindowsResult {
  readonly rows: readonly AgeWindowRow[];
  readonly feudal: readonly RankedRow<AgeWindowRow>[];
  readonly castlePeak: readonly RankedRow<AgeWindowRow>[];
  readonly lateBloom: readonly RankedRow<AgeWindowRow>[];
  readonly flatCount: number;
  readonly representative: { readonly a: string; readonly b: string };
}

export function computeAgeWindows(a2: CivEvaluationData, a3: CivEvaluationData, a4: CivEvaluationData, civs: CivCatalog): AgeWindowsResult {
  for (const slice of [a2, a3, a4]) assertCompleteLandSlice(slice, civs);
  assertLandSliceAge(a2, 2, '封建陆战');
  assertLandSliceAge(a3, 3, '城堡陆战');
  assertLandSliceAge(a4, 4, '帝王陆战');
  const rows: AgeWindowRow[] = civs.map((civ) => {
    const e2 = a2.civs[civ.en]!;
    const e3 = a3.civs[civ.en]!;
    const e4 = a4.civs[civ.en]!;
    const a2Sum10 = sumTenths(e2.scores);
    const a3Sum10 = sumTenths(e3.scores);
    const a4Sum10 = sumTenths(e4.scores);
    return {
      en: civ.en,
      a2Sum10,
      a3Sum10,
      a4Sum10,
      delta34Sum10: a4Sum10 - a3Sum10,
      a2MilPeak10: extractFieldMilPeak(e2).peak10,
      a2Eco10: toTenth(e2.scores[6] ?? 0),
      // 54 国封建攻城+僧侣为 2，库曼有冲车为 1，马普切缺斥候为 3。
      a2LockedCount: LAND_AXES.filter((axis) => e2.axes[axis.key].status === 'locked').length,
    };
  });
  const feudal = rankCompetition(
    rows,
    (row) => row.a2Sum10,
    (a, b) => b.a2Sum10 - a.a2Sum10 || b.a2MilPeak10 - a.a2MilPeak10 || enCompare(a.en, b.en),
  );
  const castleRows = rows.filter((row) => row.a3Sum10 > row.a2Sum10 && row.a3Sum10 > row.a4Sum10);
  const lateRows = rows.filter((row) => row.a4Sum10 > row.a3Sum10);
  const castlePeak = rankCompetition(
    castleRows,
    (row) => row.delta34Sum10,
    (a, b) => a.delta34Sum10 - b.delta34Sum10 || b.a3Sum10 - a.a3Sum10 || enCompare(a.en, b.en),
  );
  const lateBloom = rankCompetition(
    lateRows,
    (row) => row.delta34Sum10,
    (a, b) => b.delta34Sum10 - a.delta34Sum10 || b.a4Sum10 - a.a4Sum10 || enCompare(a.en, b.en),
  );
  let ra = castlePeak[0]?.item.en ?? rows[0]?.en;
  let rb = lateBloom[0]?.item.en ?? rows[1]?.en;
  if (ra === rb) rb = lateBloom[1]?.item.en ?? castlePeak[1]?.item.en ?? rb;
  if (ra === rb) ra = castlePeak[1]?.item.en ?? ra;
  return {
    rows,
    feudal,
    castlePeak,
    lateBloom,
    flatCount: rows.length - castleRows.length - lateRows.length,
    representative: { a: ra!, b: rb! },
  };
}

export interface AxisMark<K extends string, S extends string> {
  readonly key: K;
  readonly status: S;
}

export interface PolarizationRow {
  readonly en: string;
  readonly scores10: readonly number[];
  readonly sum10: number;
  readonly min10: number;
  readonly max10: number;
  readonly spread10: number;
  readonly minAxes: readonly LandAxisKey[];
  readonly maxAxes: readonly LandAxisKey[];
  readonly missingAxes: readonly AxisMark<LandAxisKey, AxisStatus>[];
  readonly allAxesOk: boolean;
}

export interface PolarizationResult {
  readonly rows: readonly PolarizationRow[];
  readonly allOkCount: number;
  readonly totalCount: number;
  readonly noShortage: readonly RankedRow<PolarizationRow>[];
  readonly balanced: readonly RankedRow<PolarizationRow>[];
  readonly polarizedAllOk: readonly RankedRow<PolarizationRow>[];
  readonly polarizedAll: readonly RankedRow<PolarizationRow>[];
  readonly representativeAllOk: { readonly a: string; readonly b: string };
  readonly representativeAll: { readonly a: string; readonly b: string };
}

export function computePolarization(slice: CivEvaluationData, civs: CivCatalog): PolarizationResult {
  assertCompleteLandSlice(slice, civs);
  assertLandSliceAge(slice, 4, '帝王陆战');
  const rows: PolarizationRow[] = civs.map((civ) => {
    const entry = slice.civs[civ.en]!;
    const scores10 = entry.scores.map(toTenth);
    const min10 = Math.min(...scores10);
    const max10 = Math.max(...scores10);
    const missingAxes = LAND_AXES.filter((axis) => entry.axes[axis.key].status !== 'ok').map((axis) => ({
      key: axis.key,
      status: entry.axes[axis.key].status,
    }));
    return {
      en: civ.en,
      scores10,
      sum10: scores10.reduce((acc, value) => acc + value, 0),
      min10,
      max10,
      spread10: max10 - min10,
      minAxes: LAND_AXES.filter((_, index) => scores10[index] === min10).map((axis) => axis.key),
      maxAxes: LAND_AXES.filter((_, index) => scores10[index] === max10).map((axis) => axis.key),
      missingAxes,
      allAxesOk: missingAxes.length === 0,
    };
  });
  const noShortage = rankCompetition(
    rows,
    (row) => row.min10,
    (a, b) => b.min10 - a.min10 || a.spread10 - b.spread10 || b.sum10 - a.sum10 || enCompare(a.en, b.en),
  );
  const balanced = rankCompetition(
    rows,
    (row) => row.spread10,
    (a, b) => a.spread10 - b.spread10 || b.min10 - a.min10 || b.sum10 - a.sum10 || enCompare(a.en, b.en),
  );
  const polarizedCompare = (a: PolarizationRow, b: PolarizationRow) =>
    b.spread10 - a.spread10 || b.max10 - a.max10 || b.sum10 - a.sum10 || enCompare(a.en, b.en);
  const polarizedAll = rankCompetition(rows, (row) => row.spread10, polarizedCompare);
  const polarizedAllOk = rankCompetition(
    rows.filter((row) => row.allAxesOk),
    (row) => row.spread10,
    polarizedCompare,
  );
  const rep = (best: readonly RankedRow<PolarizationRow>[], single: readonly RankedRow<PolarizationRow>[]) => {
    const a = best[0]?.item.en ?? rows[0]?.en;
    let b = single[0]?.item.en ?? rows[1]?.en;
    if (a === b) b = single[1]?.item.en ?? rows[1]?.en;
    return { a: a!, b: b! };
  };
  return {
    rows,
    allOkCount: rows.filter((row) => row.allAxesOk).length,
    totalCount: rows.length,
    noShortage,
    balanced,
    polarizedAllOk,
    polarizedAll,
    representativeAllOk: rep(noShortage, polarizedAllOk),
    representativeAll: rep(noShortage, polarizedAll),
  };
}

export interface NavalAxisLeader {
  readonly axis: NavalAxisKey;
  readonly unlocked: boolean;
  readonly score10: number;
  readonly leaders: readonly string[];
}

export interface NavalOverallRow {
  readonly en: string;
  readonly scores10: readonly number[];
  readonly sum10: number;
  readonly max10: number;
  readonly missingAxes: readonly AxisMark<NavalAxisKey, NavalAxisStatus>[];
}

export interface NavalWindowResult {
  readonly age: EvalAge;
  readonly leaders: readonly NavalAxisLeader[];
  readonly overall: readonly RankedRow<NavalOverallRow>[];
  readonly representative: { readonly a: string; readonly b: string };
}

export function computeNavalWindow(slice: NavalEvaluationData, civs: CivCatalog): NavalWindowResult {
  assertCompleteNavalSlice(slice, civs);
  const leaders = NAVAL_AXES.map((axis) => {
    const okRows = civs
      .map((civ) => {
        const entry = slice.civs[civ.en]!;
        const evidence = entry.axes[axis.key];
        return evidence.status === 'ok' ? { en: civ.en, score10: toTenth(entry.scores[NAVAL_AXES.findIndex((item) => item.key === axis.key)] ?? 0) } : null;
      })
      .filter((row): row is { en: string; score10: number } => row !== null);
    if (!okRows.length) return { axis: axis.key, unlocked: false, score10: 0, leaders: [] };
    const score10 = Math.max(...okRows.map((row) => row.score10));
    return {
      axis: axis.key,
      unlocked: true,
      score10,
      leaders: okRows
        .filter((row) => row.score10 === score10)
        .map((row) => row.en)
        .sort(enCompare),
    };
  });
  const rows: NavalOverallRow[] = civs.map((civ) => {
    const entry = slice.civs[civ.en]!;
    const scores10 = entry.scores.map(toTenth);
    return {
      en: civ.en,
      scores10,
      sum10: scores10.reduce((acc, value) => acc + value, 0),
      max10: Math.max(...scores10),
      missingAxes: NAVAL_AXES.filter((axis) => entry.axes[axis.key].status !== 'ok').map((axis) => ({ key: axis.key, status: entry.axes[axis.key].status })),
    };
  });
  const overall = rankCompetition(
    rows,
    (row) => row.sum10,
    (a, b) => b.sum10 - a.sum10 || b.max10 - a.max10 || enCompare(a.en, b.en),
  );
  return {
    age: slice.meta.slice.age,
    leaders,
    overall,
    representative: { a: overall[0]?.item.en ?? rows[0]?.en ?? '', b: overall[1]?.item.en ?? rows[1]?.en ?? '' },
  };
}

// issue 1872: 满金跨时代经济轴断崖（windows）与同代缺金经济轴变化（nogold），严禁跨维度混排。
export type EcoCliffSpan = '34' | '24';

export interface LandEcoCliffRow {
  readonly en: string;
  readonly from10: number;
  readonly to10: number;
  readonly delta10: number;
}

export interface LandEcoCliffResult {
  readonly span: EcoCliffSpan;
  readonly fromAge: 2 | 3;
  readonly toAge: 4;
  readonly ranked: readonly RankedRow<LandEcoCliffRow>[];
  readonly topWithTies: readonly RankedRow<LandEcoCliffRow>[];
  readonly maxAbsDelta10: number;
}

export function computeLandEcoCliff(fromSlice: CivEvaluationData, toSlice: CivEvaluationData, span: EcoCliffSpan, civs: CivCatalog): LandEcoCliffResult {
  assertCompleteLandSlice(fromSlice, civs);
  assertCompleteLandSlice(toSlice, civs);
  const fromAge: 2 | 3 = span === '24' ? 2 : 3;
  assertLandSliceAge(fromSlice, fromAge, '经济分起点');
  assertLandSliceAge(toSlice, 4, '帝王经济分');
  const rows: LandEcoCliffRow[] = civs.map((civ) => {
    const from10 = toTenth(fromSlice.civs[civ.en]!.scores[6] ?? 0);
    const to10 = toTenth(toSlice.civs[civ.en]!.scores[6] ?? 0);
    return { en: civ.en, from10, to10, delta10: to10 - from10 };
  });
  const ranked = rankCompetition(
    rows,
    (row) => row.delta10,
    (a, b) => a.delta10 - b.delta10 || b.from10 - a.from10 || enCompare(a.en, b.en),
  );
  const maxAbsDelta10 = Math.max(1, ...rows.map((row) => Math.abs(row.delta10)));
  return { span, fromAge, toAge: 4, ranked, topWithTies: sliceTopWithTies(ranked, 5), maxAbsDelta10 };
}

export interface NoGoldEcoShiftRow {
  readonly en: string;
  readonly full10: number;
  readonly none10: number;
  readonly delta10: number;
}

export interface NoGoldEcoShiftResult {
  readonly age: EvalAge;
  readonly gains: readonly RankedRow<NoGoldEcoShiftRow>[];
  readonly topGains: readonly RankedRow<NoGoldEcoShiftRow>[];
  readonly drops: readonly RankedRow<NoGoldEcoShiftRow>[];
  readonly topDrops: readonly RankedRow<NoGoldEcoShiftRow>[];
  readonly allRanked: readonly RankedRow<NoGoldEcoShiftRow>[];
  readonly maxAbsDelta10: number;
}

export function computeNoGoldEcoShift(fullSlice: CivEvaluationData, noneSlice: CivEvaluationData, civs: CivCatalog): NoGoldEcoShiftResult {
  assertCompleteLandSlice(fullSlice, civs);
  assertCompleteLandSlice(noneSlice, civs);
  assertSameLandAge(fullSlice, noneSlice);
  const rows: NoGoldEcoShiftRow[] = civs.map((civ) => {
    const full10 = toTenth(fullSlice.civs[civ.en]!.scores[6] ?? 0);
    const none10 = toTenth(noneSlice.civs[civ.en]!.scores[6] ?? 0);
    return { en: civ.en, full10, none10, delta10: none10 - full10 };
  });
  const gains = rankCompetition(
    rows.filter((r) => r.delta10 > 0),
    (r) => r.delta10,
    (a, b) => b.delta10 - a.delta10 || b.none10 - a.none10 || enCompare(a.en, b.en),
  );
  const drops = rankCompetition(
    rows.filter((r) => r.delta10 < 0),
    (r) => r.delta10,
    (a, b) => a.delta10 - b.delta10 || b.full10 - a.full10 || enCompare(a.en, b.en),
  );
  const allRanked = rankCompetition(
    rows,
    (r) => r.delta10,
    (a, b) => b.delta10 - a.delta10 || b.none10 - a.none10 || enCompare(a.en, b.en),
  );
  const maxAbsDelta10 = Math.max(1, ...rows.map((row) => Math.abs(row.delta10)));
  return { age: fullSlice.meta.slice.age, gains, topGains: sliceTopWithTies(gains, 5), drops, topDrops: sliceTopWithTies(drops, 5), allRanked, maxAbsDelta10 };
}
