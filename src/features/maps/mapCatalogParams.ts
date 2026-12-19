/** 地图目录分页无关的筛选、覆盖分级、排序、URL 编解码与去重计数纯函数模块。 */
import type { MAP_CATALOG } from '../../data/mapCatalog';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../data/mapModels';
import { resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import type { MapMatchSize } from '../../domain/mapModelTypes';
import { getDefaultMatchSizeForMap, isMapMatchSize, MAP_MATCH_SIZES } from '../../domain/mapSpatial';
import { mapMatchesQuery } from './mapSelection';

export type MapCatalogItem = (typeof MAP_CATALOG)['maps'][number];
export type MapCoverageFilter = 'all' | 'model' | 'basic';
export type MapCatalogSort = 'default' | 'name';
export type MapGroupKey = 'open' | 'closed' | 'hybrid' | 'water' | 'nomad' | 'other';
export type MapInvalidDimKey = 'coverage' | 'featured' | 'group' | 'forSize' | 'q';

export interface MapCatalogFilterState {
  readonly q: string;
  readonly coverage: MapCoverageFilter;
  readonly featured: boolean;
  readonly group: MapGroupKey | 'all';
  readonly forSize: MapMatchSize | '';
  readonly sort: MapCatalogSort;
}

export interface MapCatalogInvalidParam {
  readonly key: MapInvalidDimKey;
  readonly dimLabel: string;
  readonly rawValues: readonly string[];
  readonly removeLabel: string;
}

export interface ParsedMapCatalogParams {
  readonly state: MapCatalogFilterState;
  readonly invalidParams: readonly MapCatalogInvalidParam[];
  readonly needsClean: boolean;
  readonly canonicalSearch: string;
}

export interface MapCoverageCounts {
  readonly all: number;
  readonly model: number;
  readonly basic: number;
  readonly featured: number;
}

export interface MapCatalogEntrySummary {
  readonly item: MapCatalogItem;
  readonly availableSizes: readonly MapMatchSize[];
  readonly hasModel: boolean;
  readonly defaultSize: MapMatchSize;
  readonly activeSize: MapMatchSize;
  readonly matchCount: number;
  readonly calibrationState: 'calibrated' | 'small_sample' | 'rms_only' | 'basic';
  readonly shortDescription: string;
}

export const MAP_GROUP_LABELS: Readonly<Record<MapGroupKey, string>> = {
  open: '开放陆图',
  closed: '封闭陆图',
  hybrid: '水陆混合',
  water: '海图',
  nomad: '游牧开局',
  other: '其他',
};

export const MAP_GROUP_ORDER: readonly MapGroupKey[] = ['open', 'closed', 'hybrid', 'water', 'nomad', 'other'];
export const MAP_CATALOG_QUERY_KEYS = ['q', 'coverage', 'featured', 'group', 'forSize', 'sort'] as const;

const VALID_GROUPS = new Set<string>(MAP_GROUP_ORDER);
const VALID_COVERAGES = new Set<string>(['model', 'basic']);
const INVALID_DIM_KEYS = new Set<string>(['q', 'coverage', 'featured', 'group', 'forSize']);

export const DEFAULT_MAP_CATALOG_STATE: MapCatalogFilterState = {
  q: '',
  coverage: 'all',
  featured: false,
  group: 'all',
  forSize: '',
  sort: 'default',
};

export const isMapGroupKey = (value: string): value is MapGroupKey => VALID_GROUPS.has(value);

/** 去除地图说明开头重复的地图名称前缀，仅剥离与名称完全一致的前缀。 */
export function stripMapNamePrefix(description: string, mapName: string): string {
  const trimmed = description.trim();
  const escaped = mapName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const stripped = trimmed.replace(new RegExp(`^${escaped}[：:]\\s*`, 'u'), '');
  return stripped.length > 0 ? stripped : trimmed;
}

export function getCoverageScopeNote(coverage: MapCoverageFilter): string {
  if (coverage === 'model') return '可按人数查地形、资源、空间距离和样本。沙盘支持范围按图说明。站内精选仅代表本站选编。';
  if (coverage === 'basic') return '可查地图特点与地形侦察，暂无分人数的物理资料。站内精选仅代表本站选编。';
  return '人数按本站可查的物理资料筛选。站内精选仅代表本站选编。';
}

export function serializeMapCatalogParams(state: MapCatalogFilterState): URLSearchParams {
  const out = new URLSearchParams();
  const q = state.q.trim();
  if (q) out.set('q', q);
  if (state.coverage !== 'all') out.set('coverage', state.coverage);
  if (state.featured) out.set('featured', '1');
  if (state.group !== 'all') out.set('group', state.group);
  if (state.forSize) out.set('forSize', state.forSize);
  if (state.sort === 'name') out.set('sort', 'name');
  return out;
}

/** 严格解析目录筛选参数：单值筛选键重复或非法时保留修正态，排序非法/重复回默认，孤立详情/退役键静默丢弃。 */
export function parseMapCatalogParams(params: URLSearchParams): ParsedMapCatalogParams {
  const invalidParams: MapCatalogInvalidParam[] = [];
  const parseSingle = <T,>(key: MapInvalidDimKey, dimLabel: string, fallback: T, accept: (raw: string) => T | undefined): T => {
    const vals = params.getAll(key);
    if (vals.length === 0) return fallback;
    if (vals.length === 1) {
      const parsed = accept(vals[0] ?? '');
      if (parsed !== undefined) return parsed;
    }
    invalidParams.push({ key, dimLabel, rawValues: vals, removeLabel: `移除无效${dimLabel}` });
    return fallback;
  };

  const q = parseSingle('q', '搜索词', '', (raw) => (raw.includes('\uFFFD') ? undefined : raw.trim()));
  const coverage = parseSingle<MapCoverageFilter>('coverage', '资料分级', 'all', (raw) => {
    const v = raw.trim();
    return VALID_COVERAGES.has(v) ? (v as MapCoverageFilter) : undefined;
  });
  const featured = parseSingle('featured', '精选条件', false, (raw) => (raw.trim() === '1' ? true : undefined));
  const group = parseSingle<MapGroupKey | 'all'>('group', '地图类型', 'all', (raw) => {
    const v = raw.trim();
    return isMapGroupKey(v) ? v : undefined;
  });
  const forSize = parseSingle<MapMatchSize | ''>('forSize', '人数', '', (raw) => {
    const v = raw.trim();
    return isMapMatchSize(v) ? v : undefined;
  });
  const sortVals = params.getAll('sort');
  const sort: MapCatalogSort = sortVals.length === 1 && (sortVals[0] ?? '').trim() === 'name' ? 'name' : 'default';

  const state: MapCatalogFilterState = { q, coverage, featured, group, forSize, sort };
  let canonicalSearch: string;
  if (invalidParams.length > 0) {
    const clean = new URLSearchParams();
    for (const [k, v] of params.entries()) if (INVALID_DIM_KEYS.has(k)) clean.append(k, v);
    if (sort === 'name') clean.set('sort', 'name');
    canonicalSearch = clean.toString();
  } else {
    canonicalSearch = serializeMapCatalogParams(state).toString();
  }
  return { state, invalidParams, needsClean: canonicalSearch !== params.toString(), canonicalSearch };
}

export function removeInvalidCatalogParam(current: URLSearchParams, key: MapInvalidDimKey): URLSearchParams {
  const next = new URLSearchParams(current);
  next.delete(key);
  return next;
}

export const countActiveCatalogFilters = (state: MapCatalogFilterState, invalidCount = 0): number =>
  (state.q.trim() ? 1 : 0) +
  (state.coverage !== 'all' ? 1 : 0) +
  (state.featured ? 1 : 0) +
  (state.group !== 'all' ? 1 : 0) +
  (state.forSize ? 1 : 0) +
  invalidCount;

const matchesNonCoverage = (map: MapCatalogItem, sizes: readonly MapMatchSize[], state: Pick<MapCatalogFilterState, 'q' | 'group' | 'forSize'>) =>
  (state.group === 'all' || map.group === state.group) &&
  (!state.forSize || sizes.includes(state.forSize)) &&
  (!state.q.trim() || mapMatchesQuery(map, state.q));

export function computeCoverageCounts(maps: readonly MapCatalogItem[], state: MapCatalogFilterState): MapCoverageCounts {
  let all = 0, model = 0, basic = 0, featured = 0;
  for (const map of maps) {
    const sizes = getMapAvailableMatchSizes(map.id);
    const hasModel = sizes.length > 0;
    if (!matchesNonCoverage(map, sizes, state)) continue;
    if (!state.featured || map.featured) {
      all += 1;
      if (hasModel) model += 1;
      else basic += 1;
    }
    if ((state.coverage === 'all' || (state.coverage === 'model' ? hasModel : !hasModel)) && map.featured) featured += 1;
  }
  return { all, model, basic, featured };
}

export function filterAndSortMaps(maps: readonly MapCatalogItem[], state: MapCatalogFilterState): MapCatalogEntrySummary[] {
  const matched: MapCatalogEntrySummary[] = [];
  for (const item of maps) {
    const availableSizes = getMapAvailableMatchSizes(item.id);
    const hasModel = availableSizes.length > 0;
    if (!matchesNonCoverage(item, availableSizes, state)) continue;
    if ((state.coverage === 'model' && !hasModel) || (state.coverage === 'basic' && hasModel) || (state.featured && !item.featured)) continue;

    const defaultSize = hasModel ? getDefaultMatchSizeForMap(item.id, availableSizes) : '1v1';
    const activeSize = hasModel && state.forSize && availableSizes.includes(state.forSize) ? state.forSize : defaultSize;
    const model = hasModel ? getMapPhysicalModel(item.id, activeSize) : undefined;
    const calibration = model ? resolveMapCalibrationSummary(model) : null;
    matched.push({
      item,
      availableSizes,
      hasModel,
      defaultSize,
      activeSize,
      matchCount: calibration?.sampleMatchCount ?? 0,
      calibrationState: calibration?.state ?? 'basic',
      shortDescription: stripMapNamePrefix(item.description, item.name),
    });
  }
  if (state.sort === 'name') {
    matched.sort((a, b) => a.item.en.localeCompare(b.item.en, 'en', { sensitivity: 'base' }) || a.item.id.localeCompare(b.item.id, 'en'));
  }
  return matched;
}

export function buildMapDetailHref(mapId: string, forSize?: MapMatchSize | ''): string {
  const sp = new URLSearchParams({ map: mapId });
  const sizes = getMapAvailableMatchSizes(mapId);
  if (sizes.length > 0 && forSize && sizes.includes(forSize) && forSize !== getDefaultMatchSizeForMap(mapId, sizes)) {
    sp.set('size', forSize);
  }
  return `/maps?${sp.toString()}`;
}

export function getModeledSizeCounts(mapId: string): readonly {
  readonly size: MapMatchSize;
  readonly matchCount: number;
  readonly state: 'calibrated' | 'small_sample' | 'rms_only';
}[] {
  const sizes = getMapAvailableMatchSizes(mapId);
  return MAP_MATCH_SIZES.filter((sz) => sizes.includes(sz)).map((size) => {
    const model = getMapPhysicalModel(mapId, size);
    const cal = model ? resolveMapCalibrationSummary(model) : null;
    return { size, matchCount: cal?.sampleMatchCount ?? 0, state: cal?.state ?? 'rms_only' };
  });
}

/** 清理静态入口遗留的外层查询串（保留部署检查专用参数），避免新标签链接携带旧外层条件。 */
export function cleanOuterStaticSearchForMaps(): void {
  if (typeof window === 'undefined' || !window.location.search || !window.location.hash) return;
  const kept = new URLSearchParams();
  for (const [k, v] of new URLSearchParams(window.location.search).entries()) {
    if (k === '_deployment_check' || k === '_release_check') kept.append(k, v);
  }
  const nextSearch = kept.toString() ? `?${kept.toString()}` : '';
  if (nextSearch !== window.location.search) {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextSearch}${window.location.hash}`);
  }
}
