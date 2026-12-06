import civsTimelineUrl from '../../data/content/timelines/civs.json?url';
import unitsTimelineUrl from '../../data/content/timelines/units.json?url';
import buildingsTimelineUrl from '../../data/content/timelines/buildings.json?url';
import timelineVersionsUrl from '../../data/content/timelines/versions.json?url';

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

export interface TimelineReleaseMeta {
  readonly label: string;
  readonly date: string;
}

export interface TimelineVersionInfo {
  readonly date: string | null;
  readonly officialUrl: string | null;
  readonly resolvedVersion?: string;
  readonly note?: string;
  readonly source?: string;
}

export interface TimelineVersionsMeta {
  readonly meta: {
    readonly schemaVersion: 1;
    readonly source: string;
    readonly officialApiUrl: string;
    readonly syncedAt: string;
  };
  readonly releases: readonly TimelineReleaseMeta[];
  readonly versions: Readonly<Record<string, TimelineVersionInfo>>;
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

const OFFICIAL_PATCH_URL_RE = /^https:\/\/www\.ageofempires\.com\/news\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?$/;
const RELEASE_DATE_RE = /^(?:1999|20\d{2})-(?:0[1-9]|1[0-2])$/;
const VERSION_DATE_RE = /^(?:1999|20\d{2})-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/;

/** 官方更新公告外链严格白名单：仅放行 https://www.ageofempires.com/news/<slug>...，与 Schema 及离线校验 1:1 对等。 */
export function safeOfficialPatchUrl(value: string): string | null {
  if (typeof value !== 'string' || !OFFICIAL_PATCH_URL_RE.test(value)) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'www.ageofempires.com' ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.href !== value
    ) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

/** 轻量结构守卫：校验顶层结构与日期字段格式；单条非法 officialUrl 交由渲染层 safeOfficialPatchUrl 逐条降级。 */
export function assertTimelineVersions(raw: unknown): TimelineVersionsMeta {
  if (!isObject(raw) || !isObject(raw.meta) || !Array.isArray(raw.releases) || !isObject(raw.versions)) {
    throw new Error('更新日志版本元数据格式无效');
  }
  const meta = raw.meta;
  if (meta.schemaVersion !== 1 || typeof meta.source !== 'string' || typeof meta.officialApiUrl !== 'string' || typeof meta.syncedAt !== 'string') {
    throw new Error('更新日志版本元数据格式无效');
  }
  for (const item of raw.releases) {
    if (!isObject(item) || typeof item.label !== 'string' || typeof item.date !== 'string' || !RELEASE_DATE_RE.test(item.date)) {
      throw new Error('更新日志版本元数据格式无效');
    }
  }
  for (const entry of Object.values(raw.versions)) {
    if (!isObject(entry)) throw new Error('更新日志版本元数据格式无效');
    if (entry.date !== null && (typeof entry.date !== 'string' || !VERSION_DATE_RE.test(entry.date))) {
      throw new Error('更新日志版本元数据格式无效');
    }
    if (entry.officialUrl !== null && typeof entry.officialUrl !== 'string') {
      throw new Error('更新日志版本元数据格式无效');
    }
    if (entry.resolvedVersion !== undefined && typeof entry.resolvedVersion !== 'string') {
      throw new Error('更新日志版本元数据格式无效');
    }
    if (entry.note !== undefined && typeof entry.note !== 'string') {
      throw new Error('更新日志版本元数据格式无效');
    }
    if (entry.source !== undefined && typeof entry.source !== 'string') {
      throw new Error('更新日志版本元数据格式无效');
    }
  }
  return raw as unknown as TimelineVersionsMeta;
}

let versionsCache: Promise<TimelineVersionsMeta | null> | null = null;

/** 按需拉取版本发布时间与官方链接表：并发去重、仅缓存成功结果，失败静默返回 null 且清缓存以便恢复，旧失败不淘汰新重试。 */
export function loadTimelineVersions(reload = false): Promise<TimelineVersionsMeta | null> {
  if (reload) versionsCache = null;
  if (versionsCache) return versionsCache;
  const request: Promise<TimelineVersionsMeta | null> = fetch(timelineVersionsUrl)
    .then(async (response) => {
      if (!response.ok) throw new Error('更新日志版本元数据读取失败');
      return assertTimelineVersions(await response.json());
    })
    .catch(() => {
      if (versionsCache === request) versionsCache = null;
      return null;
    });
  versionsCache = request;
  return request;
}

export function lookupTimelineReleaseDate(meta: TimelineVersionsMeta | null | undefined, release: number): string | null {
  if (!meta || !Number.isInteger(release) || release < 0 || release >= meta.releases.length) return null;
  const item = meta.releases[release];
  return item && item.date.length > 0 ? item.date : null;
}

export function lookupTimelineVersion(meta: TimelineVersionsMeta | null | undefined, version: string): TimelineVersionInfo | null {
  if (!meta) return null;
  return own(meta.versions, version) ?? null;
}
