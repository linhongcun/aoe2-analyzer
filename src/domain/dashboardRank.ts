/** issue 1794: deterministic integer-tenth ranking primitives for the 1v1 dashboard. */

export const toTenth = (score: number): number => Math.round(score * 10);
export const sumTenths = (scores: readonly number[]): number => scores.reduce((acc, score) => acc + toTenth(score), 0);

/** Single-axis score / military peak / spread: one decimal place. */
export const formatTenth = (value10: number): string => (value10 / 10).toFixed(1);

/** Signed single-axis delta, using U+2212 for negatives and never emitting negative zero. */
export const formatSignedTenth = (value10: number): string => {
  if (value10 > 0) return `+${(value10 / 10).toFixed(1)}`;
  if (value10 < 0) return `−${(Math.abs(value10) / 10).toFixed(1)}`;
  return '0.0';
};

/** Multi-axis average (land /70, naval /60): two decimal places. */
export const formatAvgFromSum10 = (sum10: number, axisCount: 6 | 7): string => (sum10 / (axisCount * 10)).toFixed(2);

/** Signed multi-axis average delta, using U+2212 for negatives and never emitting negative zero. */
export const formatSignedAvgDelta = (diffSum10: number, axisCount: 6 | 7): string => {
  if (diffSum10 > 0) return `+${(diffSum10 / (axisCount * 10)).toFixed(2)}`;
  if (diffSum10 < 0) return `−${(Math.abs(diffSum10) / (axisCount * 10)).toFixed(2)}`;
  return '0.00';
};

export interface RankedRow<T> {
  readonly rank: number;
  readonly tied: boolean;
  readonly item: T;
}

/** Competition ranking (1, 1, 3): exact integer primary equality shares a rank. */
export function rankCompetition<T>(items: readonly T[], primaryInt: (item: T) => number, compare: (a: T, b: T) => number): RankedRow<T>[] {
  const sorted = [...items].sort(compare);
  const rawRanks: number[] = [];
  for (let index = 0; index < sorted.length; index += 1) {
    if (index > 0 && primaryInt(sorted[index]!) === primaryInt(sorted[index - 1]!)) rawRanks.push(rawRanks[index - 1]!);
    else rawRanks.push(index + 1);
  }
  const frequency = new Map<number, number>();
  for (const rank of rawRanks) frequency.set(rank, (frequency.get(rank) ?? 0) + 1);
  return sorted.map((item, index) => {
    const rank = rawRanks[index]!;
    return { rank, tied: (frequency.get(rank) ?? 0) > 1, item };
  });
}

/** Default Top N; keep the complete tied group crossing the boundary instead of cutting inside it. */
export function sliceTopWithTies<T>(ranked: readonly RankedRow<T>[], limit = 8): RankedRow<T>[] {
  if (ranked.length <= limit) return [...ranked];
  const boundaryRank = ranked[limit - 1]!.rank;
  let end = limit;
  while (end < ranked.length && ranked[end]!.rank === boundaryRank) end += 1;
  return ranked.slice(0, end);
}
