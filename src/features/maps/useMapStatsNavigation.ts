import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { decodeMapStats, encodeMapStats } from '../../domain/ladderQuery';
import type { StatsQuery } from '../../domain/ladderStats';
import {
  confirmStatsReturn,
  consumeStatsReturn,
  isStatsReturnPending,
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
  const pendingReturn = useRef<string | null>(null);

  useLayoutEffect(() => {
    const origin: StatsOrigin | undefined = location.state?.mapStatsOrigin;
    const entry = nativeEntry();
    if (!origin || mapId !== 'arabia' || entry.key !== location.key || entry.href !== routeHref(location)) {
      pendingReturn.current = null;
      return;
    }
    if (navigationType === 'POP') {
      const query = decodeMapStats(new URLSearchParams(location.search));
      pendingReturn.current = query.kind === 'rolling' && confirmStatsReturn(origin, entry, previous, query) ? origin.token : null;
    }
    // Only the writer's confirmed, lossless REPLACE may carry a POP focus handoff forward.
    if (pendingReturn.current !== origin.token || !isStatsReturnPending(origin.token, entry)) {
      pendingReturn.current = null;
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const link = detailPaneRef.current?.querySelector<HTMLAnchorElement>(`[data-testid="${STATS_MAP_LINK}"]`);
      if (pendingReturn.current !== origin.token || !link || link.offsetParent === null || !sameEntry(nativeEntry(), entry)) return;
      pendingReturn.current = null;
      const scrollY = consumeStatsReturn(origin.token, entry);
      if (scrollY === undefined) return;
      window.scrollTo({ top: scrollY, behavior: 'instant' });
      link.focus({ preventScroll: true });
    });
    const cancel = () => {
      if (pendingReturn.current === origin.token) consumeStatsReturn(origin.token, entry);
      pendingReturn.current = null;
      window.cancelAnimationFrame(frame);
    };
    const userEvents = ['pointerdown', 'keydown', 'wheel'] as const;
    for (const event of userEvents) window.addEventListener(event, cancel, { capture: true, once: true, passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      for (const event of userEvents) window.removeEventListener(event, cancel, true);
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
