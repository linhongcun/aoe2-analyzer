/** 地图目录分页无关的筛选、覆盖分级、排序、URL 编解码与去重计数纯函数模块。 */
import type { MAP_CATALOG } from '../../data/mapCatalog';

export type MapCatalogItem = (typeof MAP_CATALOG)['maps'][number];
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../data/mapModels';
import { resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import type { MapMatchSize } from '../../domain/mapModelTypes';
import { getDefaultMatchSizeForMap, isMapMatchSize, MAP_MATCH_SIZES } from '../../domain/mapSpatial';
import { mapMatchesQuery } from './mapSelection';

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

export const DEFAULT_MAP_CATALOG_STATE: MapCatalogFilterState = {
  q: '',
  coverage: 'all',
  featured: false,
  group: 'all',
  forSize: '',
  sort: 'default',
};

export function isMapGroupKey(value: string): value is MapGroupKey {
  return VALID_GROUPS.has(value);
}

/** 去除地图说明开头重复的地图名称前缀（如「阿拉伯半岛：」或「游牧民族：」保留原义，仅剥离与名称完全一致的前缀）。 */
export function stripMapNamePrefix(description: string, mapName: string): string {
  const trimmed = description.trim();
  const escaped = mapName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const stripped = trimmed.replace(new RegExp(`^${escaped}[：:]\\s*`, 'u'), '');
  return stripped.length > 0 ? stripped : trimmed;
}

export function getCoverageScopeNote(coverage: MapCoverageFilter): string {
  if (coverage === 'model') {
    return '可按人数查地形、资源、空间距离和样本。沙盘支持范围按图说明。站内精选仅代表本站选编。';
  }
  if (coverage === 'basic') {
    return '可查地图特点与地形侦察，暂无分人数的物理资料。站内精选仅代表本站选编。';
  }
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
  const addInvalid = (key: MapInvalidDimKey, dimLabel: string, rawValues: readonly string[]) => {
    invalidParams.push({ key, dimLabel, rawValues, removeLabel: `移除无效${dimLabel}` });
  };

  let q = '';
  const qVals = params.getAll('q');
  if (qVals.length > 1) {
    addInvalid('q', '搜索词', qVals);
  } else if (qVals.length === 1) {
    const rawQ = qVals[0] ?? '';
    if (rawQ.includes('\uFFFD')) addInvalid('q', '搜索词', qVals);
    else q = rawQ.trim();
  }

  let coverage: MapCoverageFilter = 'all';
  const covVals = params.getAll('coverage');
  if (covVals.length > 1) {
    addInvalid('coverage', '资料分级', covVals);
  } else if (covVals.length === 1) {
    const val = (covVals[0] ?? '').trim();
    if (VALID_COVERAGES.has(val)) coverage = val as MapCoverageFilter;
    else if (val !== '') addInvalid('coverage', '资料分级', covVals);
    else addInvalid('coverage', '资料分级', covVals);
  }

  let featured = false;
  const featVals = params.getAll('featured');
  if (featVals.length > 1) {
    addInvalid('featured', '精选条件', featVals);
  } else if (featVals.length === 1) {
    const val = (featVals[0] ?? '').trim();
    if (val === '1') featured = true;
    else addInvalid('featured', '精选条件', featVals);
  }

  let group: MapGroupKey | 'all' = 'all';
  const groupVals = params.getAll('group');
  if (groupVals.length > 1) {
    addInvalid('group', '地图类型', groupVals);
  } else if (groupVals.length === 1) {
    const val = (groupVals[0] ?? '').trim();
    if (isMapGroupKey(val)) group = val;
    else addInvalid('group', '地图类型', groupVals);
  }

  let forSize: MapMatchSize | '' = '';
  const sizeVals = params.getAll('forSize');
  if (sizeVals.length > 1) {
    addInvalid('forSize', '人数', sizeVals);
  } else if (sizeVals.length === 1) {
    const val = (sizeVals[0] ?? '').trim();
    if (isMapMatchSize(val)) forSize = val;
    else addInvalid('forSize', '人数', sizeVals);
  }

  let sort: MapCatalogSort = 'default';
  const sortVals = params.getAll('sort');
  if (sortVals.length === 1 && (sortVals[0] ?? '').trim() === 'name') {
    sort = 'name';
  }

  const state: MapCatalogFilterState = { q, coverage, featured, group, forSize, sort };
  if (invalidParams.length > 0) {
    const clean = new URLSearchParams();
    for (const [k, v] of params.entries()) {
      if (k === 'q' || k === 'coverage' || k === 'featured' || k === 'group' || k === 'forSize') {
        clean.append(k, v);
      }
    }
    if (sort === 'name') clean.set('sort', 'name');
    const canonicalSearch = clean.toString();
    return {
      state,
      invalidParams,
      needsClean: canonicalSearch !== params.toString(),
      canonicalSearch,
    };
  }

  const canonicalSearch = serializeMapCatalogParams(state).toString();
  return {
    state,
    invalidParams,
    needsClean: canonicalSearch !== params.toString(),
    canonicalSearch,
  };
}

export function removeInvalidCatalogParam(current: URLSearchParams, key: MapInvalidDimKey): URLSearchParams {
  const next = new URLSearchParams(current);
  next.delete(key);
  return next;
}

export function countActiveCatalogFilters(state: MapCatalogFilterState, invalidCount = 0): number {
  return (
    (state.q.trim() ? 1 : 0) +
    (state.coverage !== 'all' ? 1 : 0) +
    (state.featured ? 1 : 0) +
    (state.group !== 'all' ? 1 : 0) +
    (state.forSize ? 1 : 0) +
    invalidCount
  );
}

function matchesNonCoverage(
  map: MapCatalogItem,
  availableSizes: readonly MapMatchSize[],
  state: Pick<MapCatalogFilterState, 'q' | 'group' | 'forSize'>,
): boolean {
  if (state.group !== 'all' && map.group !== state.group) return false;
  if (state.forSize && !availableSizes.includes(state.forSize)) return false;
  if (state.q.trim() && !mapMatchesQuery(map, state.q)) return false;
  return true;
}

export function computeCoverageCounts(maps: readonly MapCatalogItem[], state: MapCatalogFilterState): MapCoverageCounts {
  let all = 0;
  let model = 0;
  let basic = 0;
  let featured = 0;

  for (const map of maps) {
    const sizes = getMapAvailableMatchSizes(map.id);
    const hasModel = sizes.length > 0;
    if (!matchesNonCoverage(map, sizes, state)) continue;

    if (!state.featured || map.featured) {
      all += 1;
      if (hasModel) model += 1;
      else basic += 1;
    }

    const matchesCoverage = state.coverage === 'all' || (state.coverage === 'model' ? hasModel : !hasModel);
    if (matchesCoverage && map.featured) {
      featured += 1;
    }
  }

  return { all, model, basic, featured };
}

export function filterAndSortMaps(maps: readonly MapCatalogItem[], state: MapCatalogFilterState): MapCatalogEntrySummary[] {
  const matched: MapCatalogEntrySummary[] = [];
  for (const item of maps) {
    const availableSizes = getMapAvailableMatchSizes(item.id);
    const hasModel = availableSizes.length > 0;
    if (!matchesNonCoverage(item, availableSizes, state)) continue;
    if (state.coverage === 'model' && !hasModel) continue;
    if (state.coverage === 'basic' && hasModel) continue;
    if (state.featured && !item.featured) continue;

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
    matched.sort((a, b) => {
      const cmp = a.item.en.localeCompare(b.item.en, 'en', { sensitivity: 'base' });
      return cmp !== 0 ? cmp : a.item.id.localeCompare(b.item.id, 'en');
    });
  }
  return matched;
}

export function buildMapDetailHref(mapId: string, forSize?: MapMatchSize | ''): string {
  const sp = new URLSearchParams({ map: mapId });
  const sizes = getMapAvailableMatchSizes(mapId);
  if (sizes.length > 0 && forSize && sizes.includes(forSize)) {
    const defSize = getDefaultMatchSizeForMap(mapId, sizes);
    if (forSize !== defSize) sp.set('size', forSize);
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
    return {
      size,
      matchCount: cal?.sampleMatchCount ?? 0,
      state: cal?.state ?? 'rms_only',
    };
  });
}

/** 清理静态入口遗留的外层查询串（保留部署检查专用参数），避免新标签链接携带旧外层条件。 */
export function cleanOuterStaticSearchForMaps(): void {
  if (typeof window === 'undefined' || !window.location.search || !window.location.hash) return;
  const outer = new URLSearchParams(window.location.search);
  const kept = new URLSearchParams();
  for (const [k, v] of outer.entries()) {
    if (k === '_deployment_check' || k === '_release_check') kept.append(k, v);
  }
  const nextSearch = kept.toString() ? `?${kept.toString()}` : '';
  if (nextSearch === window.location.search) return;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextSearch}${window.location.hash}`);
}
