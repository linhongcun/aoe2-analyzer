import { DISPLAY_BRACKETS, type BracketKey } from './ladder';
import { ALL_MAPS, ARABIA_TEAM, SLICES, isStatsPin, matchSlice, type StatsQuery } from './ladderStats';

export type StatsView = 'table' | 'tiers' | 'meta';
export const ARABIA_ARCHIVE = '185872';
const CONDITION_KEYS = ['mode', 'map', 'elo', 'period', 'archive'] as const;
const LADDER_KEYS = [...CONDITION_KEYS, 'view', 'v'] as const;
export const MAP_STATS_KEYS = ['statsMode', 'statsElo', 'statsPeriod', 'statsV'] as const;
type Unsupported = { kind: 'unsupported'; message: string };
export type RollingLocation = { kind: 'rolling' } & StatsQuery;
export type ArchiveElo = BracketKey | '1200-1400';
export type ArchiveLocation = { kind: 'archive'; archive: string; elo: ArchiveElo; requestedVersion: string | null };
export type LadderIdentity = RollingLocation | ArchiveLocation;
export type StatsLocation = (LadderIdentity | Unsupported) & { view: StatsView; viewNotice?: string };

function repeated(params: URLSearchParams, keys: readonly string[]) {
  return keys.find((key) => params.getAll(key).length > 1);
}

function unsupported(key: string): Unsupported {
  return { kind: 'unsupported', message: `无法识别参数「${key}」对应的统计条件，请重新选择。` };
}

function isLegalEloKey(key: string): key is ArchiveElo {
  return key === '1200-1400' || DISPLAY_BRACKETS.some((band) => band.key === key);
}

function decodeLadderIdentity(params: URLSearchParams): LadderIdentity | Unsupported {
  const duplicate = repeated(params, LADDER_KEYS);
  if (duplicate) return unsupported(duplicate);
  const requestedVersion = params.get('v');
  if (requestedVersion !== null && !isStatsPin(requestedVersion)) return unsupported('v');
  const mode = params.get('mode');
  const map = params.get('map');
  const period = params.get('period');
  const archive = params.get('archive');
  const rawElo = params.get('elo');
  const onlyLegacyElo = params.has('elo') && (mode === null || mode === '') && map === null && period === null;
  if (archive !== null || mode === 'arabia1v1' || onlyLegacyElo) {
    if (mode !== null && mode !== '' && mode !== 'arabia1v1') return unsupported('mode / archive');
    if (map !== null && map !== 'arabia') return unsupported('map / archive');
    const archiveId = archive ?? period ?? ARABIA_ARCHIVE;
    if (!/^\d+$/.test(archiveId) || (period !== null && period !== archiveId)) return unsupported('period / archive');
    const elo = rawElo?.replaceAll('–', '-') || 'all';
    if (!isLegalEloKey(elo)) return unsupported('elo');
    return { kind: 'archive', archive: archiveId, elo, requestedVersion };
  }
  const rolling = (requestedKey: StatsQuery['requestedKey']): RollingLocation => ({ kind: 'rolling', requestedKey, requestedVersion });
  if (!CONDITION_KEYS.some((key) => params.has(key))) return rolling(ALL_MAPS);
  if (mode === '4v4' && map === null && period === null && (rawElo === null || rawElo === '' || rawElo === 'all' || rawElo === '1200-1400')) {
    return rolling(ALL_MAPS);
  }
  const key = matchSlice(mode, map, rawElo, period);
  if (key) return rolling(key);
  const candidates = Object.values(SLICES);
  if (!candidates.some((slice) => slice.mode === mode)) return unsupported('mode');
  if (!candidates.some((slice) => slice.mode === mode && slice.map === map)) return unsupported('map');
  if (!candidates.some((slice) => slice.mode === mode && slice.map === map && slice.elo === rawElo)) return unsupported('elo');
  return unsupported('period');
}

export function decodeStatsLocation(search: string): StatsLocation {
  const params = new URLSearchParams(search);
  const raw = params.get('view');
  const view = raw === 'tiers' || raw === 'meta' ? raw : 'table';
  const viewNotice = raw && raw !== 'table' && raw !== view ? `未识别的视图「${raw}」，已显示「表」。` : undefined;
  return { ...decodeLadderIdentity(params), view, viewNotice };
}

export function encodeStatsSearch(identity: LadderIdentity, view: StatsView = 'table', base = '', explicit = false): string {
  const params = new URLSearchParams(base);
  for (const key of LADDER_KEYS) params.delete(key);
  if (identity.kind === 'archive') {
    params.set('mode', 'arabia1v1');
    params.set('archive', identity.archive);
    if (identity.elo !== 'all') params.set('elo', identity.elo);
  } else if (explicit || identity.requestedKey !== ALL_MAPS) {
    const slice = SLICES[identity.requestedKey];
    params.set('mode', slice.mode);
    params.set('map', slice.map);
    params.set('elo', slice.elo);
    params.set('period', slice.period);
  }
  if (view !== 'table') params.set('view', view);
  if (identity.requestedVersion !== null) params.set('v', identity.requestedVersion);
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function decodeMapStats(params: URLSearchParams): RollingLocation | Unsupported {
  const duplicate = repeated(params, MAP_STATS_KEYS);
  if (duplicate) return unsupported(duplicate);
  if (!MAP_STATS_KEYS.some((key) => params.has(key))) return { kind: 'rolling', requestedKey: ARABIA_TEAM, requestedVersion: null };
  const requestedVersion = params.get('statsV');
  if (requestedVersion !== null && !isStatsPin(requestedVersion)) return unsupported('statsV');
  const requestedKey = matchSlice(params.get('statsMode'), 'arabia', params.get('statsElo'), params.get('statsPeriod'));
  return requestedKey ? { kind: 'rolling', requestedKey, requestedVersion } : unsupported('statsMode / statsElo / statsPeriod');
}

export function encodeMapStats(params: URLSearchParams, query: StatsQuery): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of MAP_STATS_KEYS) next.delete(key);
  const slice = SLICES[query.requestedKey];
  next.set('statsMode', slice.mode);
  next.set('statsElo', slice.elo);
  next.set('statsPeriod', slice.period);
  if (query.requestedVersion !== null) next.set('statsV', query.requestedVersion);
  return next;
}
