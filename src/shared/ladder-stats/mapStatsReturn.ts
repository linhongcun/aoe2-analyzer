import { parsePath, type Location } from 'react-router-dom';
import { decodeMapStats } from '../../domain/ladderQuery';
import { SLICES, type StatsQuery } from '../../domain/ladderStats';
import type { NavigationEntry } from '../utils/navigationEntry';

export interface NativeEntry {
  key: string;
  idx: number | null;
  href: string;
}

export function routeHref(location: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  return location.pathname + location.search + location.hash;
}

export function nativeEntry(): NativeEntry {
  return {
    key: window.history.state?.key ?? 'default',
    // Native same-document hash entries have no Router index, unlike a cold load.
    idx: window.history.state?.idx ?? null,
    href: window.location.hash.slice(1) || '/',
  };
}

export function sameEntry(left: NativeEntry, right: NativeEntry) {
  return left.key === right.key && left.idx === right.idx && left.href === right.href;
}

export function statsQueryEqual(a: StatsQuery, b: StatsQuery) {
  return a.requestedKey === b.requestedKey && a.requestedVersion === b.requestedVersion;
}

interface StatsFrom {
  token: string;
  originIdx: number | null;
  mapHref: string;
}
export interface StatsOrigin {
  token: string;
  originIdx: number | null;
  mapId: 'arabia';
  condition: StatsQuery['requestedKey'];
  requestedVersion: string | null;
}
interface Visit {
  origin: NativeEntry;
  originalHref: string;
  canonicalReplacement?: NativeEntry;
  destination: NativeEntry;
  query: StatsQuery;
  expires: number;
  scrollY: number;
  consumed: boolean;
}

const TTL = 10 * 60_000;
const visits = new Map<string, Visit>();

export function readStatsFrom(state: unknown): StatsFrom | null {
  const from = (state as { mapStatsFrom?: Partial<StatsFrom> } | null)?.mapStatsFrom;
  if (!from || typeof from.token !== 'string' || (from.originIdx !== null && !Number.isSafeInteger(from.originIdx)) || typeof from.mapHref !== 'string')
    return null;
  const path = parsePath(from.mapHref);
  const params = new URLSearchParams(path.search);
  if (
    path.pathname !== '/maps' ||
    path.hash ||
    params.getAll('map').length !== 1 ||
    params.get('map') !== 'arabia' ||
    decodeMapStats(params).kind !== 'rolling'
  )
    return null;
  return from as StatsFrom;
}

function lookup(token: string) {
  const visit = visits.get(token);
  if (visit && Date.now() < visit.expires) return visit;
  visits.delete(token);
  return undefined;
}

export function recordStatsVisit(from: StatsFrom, origin: NativeEntry, destination: NativeEntry, query: StatsQuery, scrollY: number) {
  for (const token of visits.keys()) lookup(token);
  // Router currently assigns idx=1 after a native hash entry; only trust the PUSH actually observed.
  const followsOrigin = origin.idx === null ? destination.idx === 1 : destination.idx === origin.idx + 1;
  if (
    !followsOrigin ||
    destination.key === 'default' ||
    origin.key === 'default' ||
    !destination.href.startsWith('/ladder?') ||
    origin.href !== from.mapHref ||
    origin.idx !== from.originIdx
  )
    return;
  visits.set(from.token, { origin, originalHref: from.mapHref, destination, query, expires: Date.now() + TTL, scrollY, consumed: false });
}

export function canReturnToStatsOrigin(from: StatsFrom, current: NativeEntry) {
  const visit = lookup(from.token);
  return Boolean(
    visit && !visit.canonicalReplacement && sameEntry(current, visit.destination) && visit.origin.idx === from.originIdx && visit.originalHref === from.mapHref,
  );
}

export function noteStatsOriginReplace(token: string, before: NativeEntry, equivalent?: NativeEntry) {
  const visit = lookup(token);
  if (!visit || !sameEntry(visit.origin, before)) return;
  if (equivalent) visit.canonicalReplacement = equivalent;
  else visits.delete(token);
}

export function confirmStatsOriginReplace(token: string, after: NativeEntry) {
  const visit = lookup(token);
  if (!visit?.canonicalReplacement || !sameEntry(visit.canonicalReplacement, after)) return;
  visit.origin = after;
  visit.canonicalReplacement = undefined;
}

export function updateStatsVisit(from: StatsFrom, before: NativeEntry, after: NativeEntry) {
  const visit = lookup(from.token);
  if (visit && sameEntry(before, visit.destination) && before.idx === after.idx && after.key !== before.key && parsePath(after.href).pathname === '/ladder') {
    visit.destination = after;
  }
}

export function confirmStatsReturn(origin: StatsOrigin, current: NativeEntry, previous: NavigationEntry | undefined, query: StatsQuery) {
  const visit = lookup(origin.token);
  return Boolean(
    visit &&
    matchesPendingOrigin(visit, current) &&
    origin.mapId === 'arabia' &&
    SLICES[query.requestedKey].map === origin.mapId &&
    origin.originIdx === current.idx &&
    origin.condition === query.requestedKey &&
    origin.requestedVersion === query.requestedVersion &&
    statsQueryEqual(visit.query, query) &&
    previous?.pathname === '/ladder' &&
    previous.mapStatsToken === origin.token &&
    previous.key === visit.destination.key &&
    previous.nativeIdx === visit.destination.idx,
  );
}

function matchesPendingOrigin(visit: Visit | undefined, current: NativeEntry) {
  return Boolean(visit && !visit.consumed && !visit.canonicalReplacement && sameEntry(visit.origin, current));
}

export function isStatsReturnPending(token: string, current: NativeEntry) {
  return matchesPendingOrigin(lookup(token), current);
}

export function consumeStatsReturn(token: string, current: NativeEntry) {
  const visit = lookup(token);
  if (!visit || !matchesPendingOrigin(visit, current)) return undefined;
  visit.consumed = true;
  return visit.scrollY;
}
