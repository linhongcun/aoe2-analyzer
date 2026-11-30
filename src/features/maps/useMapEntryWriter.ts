import { useLayoutEffect, useMemo } from 'react';
import { useNavigate, useNavigationType, type Location } from 'react-router-dom';
import {
  confirmStatsOriginReplace,
  nativeEntry,
  noteStatsOriginReplace,
  routeHref,
  sameEntry,
  type NativeEntry,
} from '../../shared/ladder-stats/mapStatsReturn';

export interface MapFrame {
  location: Location;
  entry: NativeEntry;
  mapId: string | undefined;
  detail: boolean;
}
type TacticsEdit = URLSearchParams | { params: URLSearchParams; canonical: true };
export type WriteMapTactics = (mapId: string, update: (current: URLSearchParams) => TacticsEdit) => void;
export type BeforeMapTool = (mapId: string, depart: (frame: MapFrame) => void) => void;
interface Write {
  href: string;
  state: unknown;
  replace: boolean;
  canonicalTactics?: boolean;
  before?: () => void;
  written?: (entry: NativeEntry) => void;
  confirmed?: (frame: MapFrame) => void;
}
interface Intent {
  id?: string;
  detail?: boolean;
  seal?: boolean;
  mapId: string | undefined;
  apply(frame: MapFrame): Write | undefined;
}

export function mapHref(params: URLSearchParams) {
  return params.size ? `/maps?${params}` : '/maps';
}

function createWriter() {
  let frame: MapFrame | undefined;
  let waiting: { intent: Intent; write: Write; entry: NativeEntry; timer: number } | undefined;
  let closed = false;
  const queue: Intent[] = [];
  let navigate: ReturnType<typeof useNavigate> | undefined;

  function clear() {
    if (waiting) window.clearTimeout(waiting.timer);
    waiting = undefined;
    queue.length = 0;
  }

  function seal() {
    closed = true;
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i]?.detail) queue.splice(i, 1);
  }

  const detailIsActive = (candidate: MapFrame) => candidate.detail || window.matchMedia('(min-width: 900px)').matches;

  function drain() {
    if (!frame || waiting || !navigate) return;
    if (!sameEntry(frame.entry, nativeEntry())) {
      clear();
      return;
    }
    while (queue.length) {
      const intent = queue.shift();
      if (!intent || intent.mapId !== frame.mapId || (intent.detail && (closed || !detailIsActive(frame)))) continue;
      const write = intent.apply(frame);
      if (!write) continue;
      const source = frame.entry;
      // Reserve the write before calling Router. Nothing else may read the old committed frame as a new base.
      const pending = { intent, write, entry: source, timer: 0 };
      waiting = pending;
      write.before?.();
      navigate(write.href, { state: write.state, replace: write.replace });
      pending.entry = nativeEntry();
      if (pending.entry.key === source.key || pending.entry.href !== write.href || (write.replace && pending.entry.idx !== source.idx)) {
        clear();
        return;
      }
      const token = frame.location.state?.mapStatsOrigin?.token;
      if (write.replace && typeof token === 'string') {
        noteStatsOriginReplace(token, source, write.canonicalTactics ? pending.entry : undefined);
      }
      pending.timer = window.setTimeout(() => {
        if (waiting === pending) clear();
      }, 1000);
      write.written?.(pending.entry);
      return;
    }
  }

  function submit(intent: Intent) {
    if (!frame || intent.mapId !== frame.mapId || (intent.detail && (closed || !detailIsActive(frame)))) return;
    if (intent.id && (waiting?.intent.id === intent.id || queue.some(({ id }) => id === intent.id))) return;
    if (intent.seal) seal();
    queue.push(intent);
    drain();
  }

  const beforeTool: BeforeMapTool = (mapId, depart) => {
    if (!frame || closed || !detailIsActive(frame)) return;
    submit({
      id: 'tool-departure',
      mapId,
      seal: true,
      apply(confirmed) {
        if (detailIsActive(confirmed)) depart(confirmed);
        return undefined;
      },
    });
  };
  return {
    commit(location: Location, mapId: string | undefined, detail: boolean, nextNavigate: typeof navigate, pop: boolean) {
      navigate = nextNavigate;
      const entry = nativeEntry();
      if (entry.key !== location.key || entry.href !== routeHref(location)) return;
      const prior = frame;
      frame = { location, entry, mapId, detail };
      if (pop && prior?.location !== location) {
        clear();
        closed = false;
      } else if (waiting && sameEntry(entry, waiting.entry)) {
        const complete = waiting;
        clearTimeout(complete.timer);
        waiting = undefined;
        if (complete.write.canonicalTactics && prior?.mapId === mapId && prior?.detail === detail) {
          const token = location.state?.mapStatsOrigin?.token;
          if (typeof token === 'string') confirmStatsOriginReplace(token, entry);
        }
        if (!complete.write.replace || mapId !== prior?.mapId || (!prior?.detail && detail)) closed = false;
        complete.write.confirmed?.(frame);
      } else if (!prior || !sameEntry(prior.entry, entry)) {
        clear();
        closed = false;
      } else if (mapId !== prior.mapId) {
        clear();
        closed = false;
      } else if (!prior.detail && detail) {
        closed = false;
      }
      drain();
    },
    submit,
    beforeTool,
    seal,
    cancel() {
      clear();
      frame = undefined;
      closed = true;
    },
  };
}

export function useMapEntryWriter(location: Location, mapId: string | undefined, detail: boolean) {
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const writer = useMemo(() => createWriter(), []);
  useLayoutEffect(() => writer.cancel, [writer]);
  useLayoutEffect(
    () => writer.commit(location, mapId, detail, navigate, navigationType === 'POP'),
    [writer, location, mapId, detail, navigate, navigationType],
  );
  return writer;
}
