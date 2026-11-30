import { useEffect, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { decodeMapStats, encodeMapStats } from '../../domain/ladderQuery';
import type { StatsQuery } from '../../domain/ladderStats';
import {
  consumeStatsReturn,
  nativeEntry,
  recordStatsVisit,
  routeHref,
  sameEntry,
  statsQueryEqual,
  type StatsOrigin,
} from '../../shared/ladder-stats/mapStatsReturn';
import { usePreviousHistoryEntry } from '../../shared/utils/navigationEntry';
import { STATS_MAP_LINK } from './components/MapLadderRecommendations';
import { migrateMapListHold } from './mapListHold';
import { mapHref, type useMapEntryWriter } from './useMapEntryWriter';

export function useMapStatsNavigation(
  writer: ReturnType<typeof useMapEntryWriter>,
  mapId: string | undefined,
  detailPaneRef: RefObject<HTMLDivElement>,
  before: () => void,
) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const previous = usePreviousHistoryEntry();

  useEffect(() => {
    if (navigationType !== 'POP' || mapId !== 'arabia') return;
    const origin: StatsOrigin | undefined = location.state?.mapStatsOrigin;
    const query = decodeMapStats(new URLSearchParams(location.search));
    const entry = nativeEntry();
    if (!origin || query.kind !== 'rolling' || entry.key !== location.key || entry.href !== routeHref(location)) return;
    const frame = window.requestAnimationFrame(() => {
      const link = detailPaneRef.current?.querySelector<HTMLAnchorElement>(`[data-testid="${STATS_MAP_LINK}"]`);
      if (!link || link.offsetParent === null || !sameEntry(nativeEntry(), entry)) return;
      const scrollY = consumeStatsReturn(origin, entry, previous, query);
      if (scrollY === undefined) return;
      window.scrollTo({ top: scrollY, behavior: 'instant' });
      link.focus({ preventScroll: true });
    });
    const cancel = () => window.cancelAnimationFrame(frame);
    const userEvents = ['pointerdown', 'keydown', 'wheel'] as const;
    for (const event of userEvents) window.addEventListener(event, cancel, { once: true });
    return () => {
      cancel();
      for (const event of userEvents) window.removeEventListener(event, cancel);
    };
  }, [location, navigationType, previous, mapId, detailPaneRef]);

  const changeStats = (next: StatsQuery, unpin = false) => {
    writer.submit({
      mapId: 'arabia',
      detail: true,
      apply({ location: current }) {
        const base = new URLSearchParams(current.search);
        const selection = decodeMapStats(base);
        if (base.has('map') && base.get('map') !== 'arabia') return;
        if (unpin && (selection.kind !== 'rolling' || selection.requestedKey !== next.requestedKey || !selection.requestedVersion)) return;
        const updated = encodeMapStats(base, next);
        updated.set('map', 'arabia');
        return {
          href: mapHref(updated),
          replace: true,
          state: migrateMapListHold(current.state, base, updated),
          before,
          confirmed: unpin
            ? () => detailPaneRef.current?.querySelector<HTMLElement>('.map-ladder-recommendations .stats-state-title')?.focus({ preventScroll: true })
            : undefined,
        };
      },
    });
  };

  const openStats = (expected: StatsQuery, query: StatsQuery, to: string, link: HTMLAnchorElement) => {
    writer.submit({
      id: 'stats-departure',
      mapId: 'arabia',
      detail: true,
      apply({ location: current, entry }) {
        const base = new URLSearchParams(current.search);
        const selectedStats = decodeMapStats(base);
        if (selectedStats.kind !== 'rolling' || !statsQueryEqual(selectedStats, expected) || (base.has('map') && base.get('map') !== 'arabia')) return;
        const updated = encodeMapStats(base, query);
        updated.set('map', 'arabia');
        const mapStatsOrigin: StatsOrigin = {
          token: crypto.randomUUID(),
          mapId: 'arabia',
          originIdx: entry.idx,
          condition: query.requestedKey,
          requestedVersion: query.requestedVersion,
        };
        return {
          href: mapHref(updated),
          replace: true,
          before,
          state: { ...(migrateMapListHold(current.state, base, updated) as object), mapStatsOrigin },
          confirmed: () =>
            writer.submit({
              id: 'stats-departure',
              mapId: 'arabia',
              detail: true,
              apply({ location: confirmed, entry: origin }) {
                const finalParams = new URLSearchParams(confirmed.search);
                const finalStats = decodeMapStats(finalParams);
                if (
                  !link.isConnected ||
                  origin.idx !== mapStatsOrigin.originIdx ||
                  confirmed.state?.mapStatsOrigin?.token !== mapStatsOrigin.token ||
                  window.history.state?.usr?.mapStatsOrigin?.token !== mapStatsOrigin.token ||
                  finalParams.get('map') !== 'arabia' ||
                  finalStats.kind !== 'rolling' ||
                  !statsQueryEqual(finalStats, query)
                )
                  return;
                const from = { token: mapStatsOrigin.token, originIdx: origin.idx, mapHref: origin.href };
                const scrollY = window.scrollY;
                writer.seal();
                return {
                  href: to,
                  replace: false,
                  state: { mapStatsFrom: from },
                  written: (destination) => recordStatsVisit(from, origin, destination, query, scrollY),
                };
              },
            }),
        };
      },
    });
  };
  return { changeStats, openStats };
}
