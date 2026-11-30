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
  seal?: boolean | 'directory';
  mapId: string | undefined;
  apply(frame: MapFrame): Write | undefined;
}

const DESKTOP_DETAIL = '(min-width: 900px)';

export function mapHref(params: URLSearchParams) {
  return params.size ? `/maps?${params}` : '/maps';
}

function createWriter() {
  let frame: MapFrame | undefined;
  let waiting: { intent: Intent; write: Write; entry: NativeEntry; timer: number; detailGeneration: number } | undefined;
  let closed: false | 'directory-pending' | 'directory' | 'departure' = false;
  let detailGeneration = 0;
  const queue: Intent[] = [];
  let navigate: ReturnType<typeof useNavigate> | undefined;

  function clear() {
    if (waiting) window.clearTimeout(waiting.timer);
    waiting = undefined;
    queue.length = 0;
  }

  function seal(reason: Exclude<typeof closed, false> = 'departure') {
    closed = reason;
    detailGeneration++;
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i]?.detail) queue.splice(i, 1);
  }

  const detailIsActive = (candidate: MapFrame) => candidate.detail || window.matchMedia(DESKTOP_DETAIL).matches;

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
      const pending = { intent, write, entry: source, timer: 0, detailGeneration };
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
    const live = frame && nativeEntry();
    if (
      frame &&
      live &&
      !waiting &&
      frame.entry.idx !== null &&
      frame.entry.key === 'default' &&
      frame.location.state === null &&
      window.history.state === null &&
      frame.entry.href === live.href
    ) {
      // A native navigation to the exact same hash can clear state without notifying HashRouter.
      clear();
      frame = { ...frame, entry: live };
    }
    if (!frame || intent.mapId !== frame.mapId || (intent.detail && (closed || !detailIsActive(frame)))) return;
    if (intent.id && (waiting?.intent.id === intent.id || queue.some(({ id }) => id === intent.id))) return;
    if (intent.seal) seal(intent.seal === 'directory' ? 'directory-pending' : 'departure');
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
        // A confirmed filter may have unmounted the clicked tool before it could depart.
        if (closed === 'departure' && sameEntry(confirmed.entry, nativeEntry())) closed = detailIsActive(confirmed) ? false : 'directory';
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
        else if (complete.intent.seal === 'directory' && closed === 'directory-pending') closed = detailIsActive(frame) ? false : 'directory';
        // Confirm committed writes, but never continue an old detail action after its surface was sealed.
        if (!complete.intent.detail || complete.detailGeneration === detailGeneration) complete.write.confirmed?.(frame);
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
    viewportChanged({ matches: desktop }: MediaQueryListEvent) {
      if (desktop && closed === 'directory') closed = false;
      else if (!desktop && frame && !frame.detail && !closed) seal('directory');
    },
    cancel() {
      clear();
      frame = undefined;
      seal();
    },
  };
}

export function useMapEntryWriter(location: Location, mapId: string | undefined, detail: boolean) {
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const writer = useMemo(() => createWriter(), []);
  useLayoutEffect(() => writer.cancel, [writer]);
  useLayoutEffect(() => {
    const viewport = window.matchMedia(DESKTOP_DETAIL);
    viewport.addEventListener('change', writer.viewportChanged);
    return () => viewport.removeEventListener('change', writer.viewportChanged);
  }, [writer]);
  useLayoutEffect(
    () => writer.commit(location, mapId, detail, navigate, navigationType === 'POP'),
    [writer, location, mapId, detail, navigate, navigationType],
  );
  return writer;
}
