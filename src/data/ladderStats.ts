import snapshotUrl from '../../data/game/ladder-4v4-rm-e1200-1400-90d.json?url&no-inline';
import { civByEn } from './index';
import {
  ALL_MAPS,
  OLD_TEAM,
  selectStatsVersion,
  validateOldTeam,
  type ReadyStats,
  type SliceKey,
  type StatsQuery,
  type StatsResult,
} from '../domain/ladderStats';

interface StaticVersion {
  url: string;
  version: string;
}

const publicVersions: Partial<Record<SliceKey, StaticVersion>> = { [ALL_MAPS]: { url: snapshotUrl, version: OLD_TEAM.version } };
type ReadyData = Pick<ReadyStats, 'effectiveVersion' | 'rows' | 'sample' | 'provenance'>;

export async function decodeOldTeam(bytes: Uint8Array<ArrayBuffer>): Promise<ReadyData> {
  if (bytes.length !== OLD_TEAM.bytes) throw new Error('Unexpected ladder asset length');
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== OLD_TEAM.version) throw new Error('Unexpected ladder asset digest');
  const rows = validateOldTeam(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), (en) => Boolean(civByEn(en)));
  return { effectiveVersion: OLD_TEAM.version, rows, sample: OLD_TEAM.sample, provenance: OLD_TEAM };
}

async function readStatic(url: string, signal: AbortSignal, reload: boolean): Promise<ReadyData> {
  const response = await fetch(url, { signal, redirect: 'error', mode: 'same-origin', cache: reload ? 'reload' : 'default' });
  if (!response.ok || !response.body) throw new Error('Could not read ladder asset');
  const reader = response.body.getReader();
  const bytes = new Uint8Array(OLD_TEAM.bytes);
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > bytes.length) {
        void reader.cancel().catch(() => {});
        throw new Error('Ladder asset exceeds its fixed length');
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return decodeOldTeam(bytes.subarray(0, offset));
}

type Listener = (result: ReadyData | null) => void;
interface Task {
  controller: AbortController;
  listeners: Set<Listener>;
  after: Set<() => void>;
  reload: boolean;
  timer: ReturnType<typeof setTimeout>;
}

export function createStatsReader({
  versions = publicVersions,
  read = readStatic,
  timeout = 8000,
}: {
  versions?: Partial<Record<SliceKey, StaticVersion>>;
  read?: typeof readStatic;
  timeout?: number;
} = {}) {
  const active = new Map<string, Task>();
  const cache = new Map<string, ReadyData>();
  const address = (query: StatsQuery) => {
    const file = versions[query.requestedKey];
    return { file, id: `${query.requestedKey}:${file?.version}`, status: selectStatsVersion(query, file?.version) };
  };

  function snapshot(query: StatsQuery): StatsResult {
    const { id, status } = address(query);
    const data = status === 'loading' && cache.get(id);
    return data ? { ...query, status: 'ready', ...data } : { ...query, status };
  }

  function subscribe(query: StatsQuery, reload: boolean, notify: (result: StatsResult) => void): () => void {
    const { file, id, status } = address(query);
    if (status !== 'loading' || !file) {
      notify({ ...query, status });
      return () => {};
    }
    const asset = file;
    let stop = () => {};
    let subscribed = true;
    const listen: Listener = (data) => {
      if (subscribed) notify(data ? { ...query, ...data, status: 'ready' } : { ...query, status: 'static-read-error' });
    };
    function join() {
      if (!subscribed) return;
      let task = active.get(id);
      if (task && reload && !task.reload) {
        const wait = task;
        wait.after.add(join);
        stop = () => {
          wait.after.delete(join);
        };
        return;
      }
      if (!task) {
        const cached = !reload && cache.get(id);
        if (cached) {
          listen(cached);
          return;
        }
        if (reload) cache.delete(id);
        const controller = new AbortController();
        const finish = (data: ReadyData | null) => {
          if (active.get(id) !== started) return;
          active.delete(id);
          clearTimeout(started.timer);
          if (data) cache.set(id, data);
          for (const callback of started.listeners) callback(data);
          for (const resume of started.after) resume();
        };
        const timer = setTimeout(() => {
          finish(null);
          controller.abort();
        }, timeout);
        const started: Task = { controller, timer, listeners: new Set(), after: new Set(), reload };
        active.set(id, started);
        task = started;
        void read(asset.url, controller.signal, reload).then(finish, () => finish(null));
      }
      const joined = task;
      joined.listeners.add(listen);
      stop = () => {
        joined.listeners.delete(listen);
        if (joined.listeners.size || active.get(id) !== joined) return;
        // Detach synchronously before a new subscriber can join an aborted task.
        active.delete(id);
        clearTimeout(joined.timer);
        joined.controller.abort();
        for (const resume of joined.after) resume();
      };
    }
    join();
    return () => {
      subscribed = false;
      stop();
    };
  }
  return { snapshot, subscribe };
}

export const queryLadderStats = createStatsReader();
