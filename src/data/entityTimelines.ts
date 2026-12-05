import civsTimelineUrl from '../../data/content/timelines/civs.json?url';
import unitsTimelineUrl from '../../data/content/timelines/units.json?url';
import buildingsTimelineUrl from '../../data/content/timelines/buildings.json?url';

export type TimelineEntityKind = 'civs' | 'units' | 'buildings';

/** 更新日志条目的 4 档语义分类（顺序固定，供下游筛选条与校验器共用）。 */
export const TIMELINE_IMPACTS = ['buff', 'nerf', 'rework', 'other'] as const;

export type TimelineImpact = (typeof TIMELINE_IMPACTS)[number];

const TIMELINE_IMPACT_SET: ReadonlySet<string> = new Set(TIMELINE_IMPACTS);

/** 运行时类型守卫：仅放行 'buff' | 'nerf' | 'rework' | 'other' 四个字面量字符串。 */
export function isTimelineImpact(value: unknown): value is TimelineImpact {
  return typeof value === 'string' && TIMELINE_IMPACT_SET.has(value);
}

export interface TimelineEntry {
  readonly versions: readonly string[];
  readonly text: string;
  readonly impact: TimelineImpact;
}

export interface TimelineGroup {
  readonly release: number;
  readonly label: string;
  readonly entries: readonly TimelineEntry[];
}

export interface TimelineRecord {
  readonly sourceUrl: string;
  readonly status: 'ok' | 'no-log';
  readonly groups: readonly TimelineGroup[];
}

interface TimelineShardMeta {
  readonly schemaVersion: 1;
  readonly entityType: TimelineEntityKind;
  readonly source: string;
  readonly indexUrl: string;
  readonly syncedAt: string;
  readonly releases: readonly string[];
}

export interface EntitiesTimelineShard {
  readonly meta: TimelineShardMeta & { readonly entityType: 'civs' | 'buildings' };
  readonly entities: Readonly<Record<string, TimelineRecord>>;
}

export interface UnitsTimelineShard {
  readonly meta: TimelineShardMeta & { readonly entityType: 'units' };
  readonly idToPage: Readonly<Record<string, string>>;
  readonly pages: Readonly<Record<string, TimelineRecord>>;
}

type TimelineShardMap = {
  civs: EntitiesTimelineShard;
  units: UnitsTimelineShard;
  buildings: EntitiesTimelineShard;
};

interface TimelineTarget {
  readonly record: TimelineRecord;
  readonly isSharedPage: boolean;
}

const SHARD_URLS: Record<TimelineEntityKind, string> = {
  civs: civsTimelineUrl,
  units: unitsTimelineUrl,
  buildings: buildingsTimelineUrl,
};

const cache = new Map<TimelineEntityKind, Promise<unknown>>();

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function assertTimelineRecords(records: Record<string, unknown>): void {
  for (const record of Object.values(records)) {
    if (!isObject(record)) throw new Error('更新日志格式无效');
    if (typeof record.sourceUrl !== 'string' || (record.status !== 'ok' && record.status !== 'no-log') || !Array.isArray(record.groups)) {
      throw new Error('更新日志格式无效');
    }
    for (const group of record.groups) {
      if (!isObject(group) || typeof group.release !== 'number' || typeof group.label !== 'string' || !Array.isArray(group.entries)) {
        throw new Error('更新日志格式无效');
      }
      for (const entry of group.entries) {
        if (
          !isObject(entry) ||
          !Array.isArray(entry.versions) ||
          !entry.versions.every((ver) => typeof ver === 'string') ||
          typeof entry.text !== 'string' ||
          !isTimelineImpact(entry.impact)
        ) {
          throw new Error('更新日志格式无效');
        }
      }
    }
  }
}

/** 只做轻量结构守卫：坏数据直接拒收，进入重试态。完整结构由离线校验负责。 */
export function assertTimelineShard<K extends TimelineEntityKind>(kind: K, raw: unknown): TimelineShardMap[K] {
  if (!isObject(raw) || !isObject(raw.meta)) throw new Error('更新日志格式无效');
  const meta = raw.meta;
  if (meta.schemaVersion !== 1 || meta.entityType !== kind || !Array.isArray(meta.releases)) throw new Error('更新日志格式无效');
  if (kind === 'units') {
    if (!isObject(raw.idToPage) || !isObject(raw.pages)) throw new Error('更新日志格式无效');
    assertTimelineRecords(raw.pages);
  } else {
    if (!isObject(raw.entities)) throw new Error('更新日志格式无效');
    assertTimelineRecords(raw.entities);
  }
  return raw as unknown as TimelineShardMap[K];
}

/** 按实体类型只拉取对应一份分片；失败的请求不缓存，旧失败不会淘汰新的重试。 */
export function loadEntityTimeline<K extends TimelineEntityKind>(kind: K, reload = false): Promise<TimelineShardMap[K]> {
  if (reload) cache.delete(kind);
  const cached = cache.get(kind);
  if (cached) return cached as Promise<TimelineShardMap[K]>;
  const request: Promise<TimelineShardMap[K]> = fetch(SHARD_URLS[kind])
    .then(async (response) => {
      if (!response.ok) throw new Error('更新日志读取失败');
      return assertTimelineShard(kind, await response.json());
    })
    .catch((error: unknown) => {
      if (cache.get(kind) === request) cache.delete(kind);
      throw error;
    });
  cache.set(kind, request);
  return request;
}

const pageCounts = new WeakMap<UnitsTimelineShard, Map<string, number>>();

function unitPageCount(shard: UnitsTimelineShard, pageKey: string): number {
  let counts = pageCounts.get(shard);
  if (!counts) {
    counts = new Map();
    for (const page of Object.values(shard.idToPage)) counts.set(page, (counts.get(page) ?? 0) + 1);
    pageCounts.set(shard, counts);
  }
  return counts.get(pageKey) ?? 0;
}

const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;

/** 文明按英文名、建筑按 id、单位按 id 经 idToPage 找到页面；多个 id 共用一页时标为共享页。 */
export function resolveTimelineTarget<K extends TimelineEntityKind>(kind: K, shard: TimelineShardMap[K], entityKey: string): TimelineTarget | null {
  if (kind === 'units') {
    const units = shard as UnitsTimelineShard;
    const pageKey = own(units.idToPage, entityKey);
    const record = pageKey === undefined ? undefined : own(units.pages, pageKey);
    if (!pageKey || !record) return null;
    return { record, isSharedPage: unitPageCount(units, pageKey) > 1 };
  }
  const record = own((shard as EntitiesTimelineShard).entities, entityKey);
  return record ? { record, isSharedPage: false } : null;
}

/** 来源外链只放行 seicing.com 的帝国时代 II 页面。 */
export function safeTimelineSourceUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'seicing.com' || url.username || url.password || url.port) return null;
    return url.pathname.startsWith('/html/aoe2/') ? url.href : null;
  } catch {
    return null;
  }
}
