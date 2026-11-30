import { compareLadder, snapshotPatchBuild, type SortDir, type SortKey, type SortableCiv } from './ladder';

const source = 'https://www.aoe2scout.com/d/current/civs/';
export const SLICES = {
  '4v4/all/1200-1400/90d': {
    mode: '4v4',
    map: 'all',
    elo: '1200-1400',
    period: '90d',
    modeLabel: '4v4 随机地图',
    mapLabel: '全图',
    eloLabel: '1200–1400',
    source: `${source}rm_4v4__e1200_1400__d90d.json`,
    previouslyPublished: true,
  },
  '4v4/arabia/1200-1400/90d': {
    mode: '4v4',
    map: 'arabia',
    elo: '1200-1400',
    period: '90d',
    modeLabel: '4v4 随机地图',
    mapLabel: '阿拉伯',
    eloLabel: '1200–1400',
    source: `${source}rm_4v4__e1200_1400__d90d__mrm_arabia.json`,
    previouslyPublished: false,
  },
  '1v1/arabia/all/90d': {
    mode: '1v1',
    map: 'arabia',
    elo: 'all',
    period: '90d',
    modeLabel: '1v1 随机地图',
    mapLabel: '阿拉伯',
    eloLabel: '全 Elo',
    source: `${source}rm_1v1__e0_3000__d90d__mrm_arabia.json`,
    previouslyPublished: false,
  },
} as const;

export type SliceKey = keyof typeof SLICES;
export const ALL_MAPS = '4v4/all/1200-1400/90d' satisfies SliceKey;
export const ARABIA_TEAM = '4v4/arabia/1200-1400/90d' satisfies SliceKey;
export const ARABIA_SOLO = '1v1/arabia/all/90d' satisfies SliceKey;
export const SLICE_KEYS = [ALL_MAPS, ARABIA_TEAM, ARABIA_SOLO] as const;
export const ROLLING_SAMPLE_FLOOR = 50;

export interface StatsQuery {
  requestedKey: SliceKey;
  requestedVersion: string | null;
}

export interface StatsRow {
  en: string;
  games: number;
  wins: number;
  winRate: number;
  playRate: number;
  ci95Low: number;
  ci95High: number;
}

export const OLD_TEAM = {
  version: '67dc06c088e5b541a0b8e01732e16bfd6c59ba118c28420595b68d048e627fcb',
  bytes: 15_725,
  sourceVersion: 'ff357ef3551f3c513c7aaccfe5c661e2ffb727ff32a0136f683481ea341e615a',
  sourceBytes: 126_163,
  from: '2026-08-02',
  to: '2026-10-30',
  fetchedAt: '2026-11-01',
  patch: null,
  sample: { unit: 'player', appearances: 867_358, civilizations: 56 },
} as const;

export type ReadyStats = StatsQuery & {
  status: 'ready';
  effectiveVersion: string;
  rows: readonly StatsRow[];
  sample: { unit: 'player'; appearances: number; civilizations: number };
  provenance: typeof OLD_TEAM;
};
type EmptyStatus = 'never-published' | 'no-public-version' | 'version-unavailable';
export type StatsResult = ReadyStats | (StatsQuery & { status: EmptyStatus | 'loading' | 'static-read-error' });

export function selectStatsVersion(query: StatsQuery, publicVersion: string | undefined): EmptyStatus | 'loading' {
  if (query.requestedVersion !== null && query.requestedVersion !== publicVersion) return 'version-unavailable';
  if (publicVersion) return 'loading';
  return SLICES[query.requestedKey].previouslyPublished ? 'no-public-version' : 'never-published';
}

export const isStatsPin = (value: string) => /^[a-f0-9]{64}$/.test(value);

export function matchSlice(mode: string | null, map: string | null, elo: string | null, period: string | null): SliceKey | undefined {
  return SLICE_KEYS.find((key) => {
    const slice = SLICES[key];
    return slice.mode === mode && slice.map === map && slice.elo === elo && slice.period === period;
  });
}

export function compareStats(a: StatsRow, b: StatsRow): number {
  return b.winRate - a.winRate || b.games - a.games || a.en.localeCompare(b.en, 'en');
}

export function rankedStats<T extends StatsRow>(rows: readonly T[], hideLow: boolean): T[] {
  return rows.filter((row) => !hideLow || row.games >= ROLLING_SAMPLE_FLOOR).sort(compareStats);
}

export function compareStatsColumn(a: StatsRow & SortableCiv, b: StatsRow & SortableCiv, key: SortKey, dir: SortDir): number {
  return key === 'win' && dir === 'desc' ? compareStats(a, b) : compareLadder(a, b, key, dir);
}

export const rollingPercent = (value: number) => `${value.toFixed(1)}%`;

export function wilson95(wins: number, games: number): [number, number] {
  const p = wins / games;
  const z = 1.96;
  const k = z * z;
  const center = p + k / (2 * games);
  const radius = z * Math.sqrt((p * (1 - p) + k / (4 * games)) / games);
  return [((center - radius) / (1 + k / games)) * 100, ((center + radius) / (1 + k / games)) * 100];
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

const near = (value: unknown, expected: number): value is number => typeof value === 'number' && Math.abs(value - expected) <= 1e-8;

export function validateOldTeam(value: unknown, knownCiv: (en: string) => boolean): StatsRow[] {
  const data = record(value);
  const period = record(data?.period);
  const elo = record(data?.elo);
  const brackets: unknown = data?.brackets;
  const bracket = Array.isArray(brackets) && brackets.length === 1 ? record(brackets[0]) : undefined;
  const rows: unknown = bracket?.civs;
  if (
    data?.source !== 'aoe2scout' ||
    data.sourceUrl !== SLICES[ALL_MAPS].source ||
    data.sourceSha256 !== OLD_TEAM.sourceVersion ||
    data.sourceBytes !== OLD_TEAM.sourceBytes ||
    data.map !== 'all' ||
    data.mode !== '4v4 RM' ||
    data.patch !== undefined ||
    typeof data.patchNote !== 'string' ||
    snapshotPatchBuild(data.patchNote) !== null ||
    data.fetchedAt !== OLD_TEAM.fetchedAt ||
    period?.key !== '90d' ||
    period.from !== OLD_TEAM.from ||
    period.to !== OLD_TEAM.to ||
    elo?.min !== 1200 ||
    elo.max !== 1400 ||
    record(data.sample)?.unit !== 'player' ||
    bracket?.key !== '1200-1400' ||
    bracket.label !== '1200-1400' ||
    bracket.games !== OLD_TEAM.sample.appearances ||
    !Array.isArray(rows) ||
    rows.length !== OLD_TEAM.sample.civilizations
  )
    throw new Error('Unexpected ladder snapshot identity');

  const known = new Set<string>();
  let total = 0;
  const validated = rows.map((item: unknown): StatsRow => {
    const row = record(item);
    const { en, games, wins, winRate, playRate, ci95Low, ci95High } = row ?? {};
    if (
      typeof en !== 'string' ||
      known.has(en) ||
      !knownCiv(en) ||
      typeof games !== 'number' ||
      !Number.isSafeInteger(games) ||
      games <= 0 ||
      typeof wins !== 'number' ||
      !Number.isSafeInteger(wins) ||
      wins < 0 ||
      wins > games
    )
      throw new Error('Invalid ladder appearances');
    const [low, high] = wilson95(wins, games);
    if (!near(winRate, (wins / games) * 100) || !near(playRate, (games / OLD_TEAM.sample.appearances) * 100) || !near(ci95Low, low) || !near(ci95High, high))
      throw new Error('Invalid ladder rates');
    known.add(en);
    total += games;
    return { en, games, wins, winRate, playRate, ci95Low, ci95High };
  });
  if (total !== OLD_TEAM.sample.appearances) throw new Error('Invalid ladder total');
  return validated;
}
