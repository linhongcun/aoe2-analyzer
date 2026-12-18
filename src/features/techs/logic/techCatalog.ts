import { civByEn, type Core } from '../../../data';
import { DLCS } from '../../../domain/dlc';
import type { Tech } from '../../../domain/types';
import type { EntitySortOption } from '../../../shared/ui/EntityCatalogParts';
import { filterTechList, techBuildingOptions } from '../components/techQuery';

export type TechSort = 'default' | 'time' | 'civs';

export const TECH_SORT_OPTIONS: readonly EntitySortOption<TechSort>[] = [
  { value: 'default', label: '默认', ariaLabel: '默认排序：按首发版本顺序' },
  { value: 'time', label: '按研究时间', ariaLabel: '按研究时间：研究时间从短到长' },
  { value: 'civs', label: '按可用文明', ariaLabel: '按可用文明：可研究文明从多到少' },
];

export const TECH_TYPE_OPTIONS = [
  ['', '不限'],
  ['UniqueTech', '独特科技'],
  ['Research', '通用科技'],
  ['RegionalTech', '区域科技'],
] as const;

export const TECH_TYPE_ZH: Record<string, string> = {
  UniqueTech: '独特科技',
  Research: '通用科技',
  RegionalTech: '区域科技',
};

export interface TechCatalogQuery {
  q: string;
  type: string;
  age: string;
  building: string;
  release: string;
  sort: TechSort;
}

export interface TechInvalidParam {
  key: 'q' | 'type' | 'age' | 'building' | 'release';
  dimLabel: string;
  label: string;
}

export interface ParsedTechCatalogQuery {
  query: TechCatalogQuery;
  invalidParams: TechInvalidParam[];
  sortInvalid: boolean;
  hasInvalidFilters: boolean;
}

const VALID_TYPES = new Set(['UniqueTech', 'Research', 'RegionalTech']);
const VALID_AGES = new Set(['1', '2', '3', '4']);
const VALID_SORTS = new Set(['time', 'civs']);

function isValidRelease(raw: string): boolean {
  if (raw === 'update' || raw === 'none') return true;
  if (!/^\d+$/.test(raw)) return false;
  const idx = Number(raw);
  return Number.isInteger(idx) && idx >= 0 && idx < DLCS.length;
}

export function readTechCatalogQuery(
  params: URLSearchParams,
  validBuildingIds: ReadonlySet<number> | null,
): ParsedTechCatalogQuery {
  const invalidParams: TechInvalidParam[] = [];
  const readSingle = (
    key: TechInvalidParam['key'],
    dimLabel: string,
    validate?: (val: string) => boolean,
  ): string => {
    const all = params.getAll(key);
    if (all.length === 0) return '';
    if (all.length > 1) {
      invalidParams.push({ key, dimLabel, label: `${dimLabel}重复 · ${all.join('、')}` });
      return '';
    }
    const raw = all[0] ?? '';
    if (!raw) return '';
    if (validate && !validate(raw)) {
      invalidParams.push({ key, dimLabel, label: `${dimLabel}无效 · ${raw}` });
      return '';
    }
    return raw;
  };

  const q = readSingle('q', '搜索');
  const type = readSingle('type', '类别', (val) => VALID_TYPES.has(val));
  const age = readSingle('age', '时代', (val) => VALID_AGES.has(val));
  const building = readSingle('building', '主研究建筑', (val) => {
    if (!/^\d+$/.test(val)) return false;
    const id = Number(val);
    if (!Number.isSafeInteger(id)) return false;
    return validBuildingIds ? validBuildingIds.has(id) : true;
  });
  const release = readSingle('release', '首发版本', isValidRelease);

  const sortVals = params.getAll('sort');
  let sort: TechSort = 'default';
  let sortInvalid = false;
  if (sortVals.length > 1) sortInvalid = true;
  else if (sortVals.length === 1 && sortVals[0]) {
    if (VALID_SORTS.has(sortVals[0])) sort = sortVals[0] as TechSort;
    else sortInvalid = true;
  }

  return {
    query: { q, type, age, building, release, sort },
    invalidParams,
    sortInvalid,
    hasInvalidFilters: invalidParams.length > 0,
  };
}

export function writeTechCatalogQuery(query: TechCatalogQuery, preserveInvalid?: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams();
  const q = query.q.trim();
  if (q) next.set('q', q);
  if (query.type) next.set('type', query.type);
  if (query.age) next.set('age', query.age);
  if (query.building) next.set('building', query.building);
  if (query.release) next.set('release', query.release);
  if (query.sort !== 'default') next.set('sort', query.sort);
  if (preserveInvalid) {
    for (const key of ['q', 'type', 'age', 'building', 'release'] as const) {
      if (next.has(key)) continue;
      const vals = preserveInvalid.getAll(key);
      if (vals.length > 1) {
        for (const v of vals) next.append(key, v);
      }
    }
  }
  return next;
}

export function techUniqueCivCount(t: Pick<Tech, 'civs'>): number {
  const valid = new Set<string>();
  for (const en of t.civs) {
    if (civByEn(en)) valid.add(en);
  }
  return valid.size;
}

export function buildTechCatalog(
  core: Core,
  query: TechCatalogQuery,
): { total: number; items: Tech[]; buildingIds: number[] } {
  const total = core.techs.length;
  const buildingIds = techBuildingOptions(core.techs);
  const defaultOrdered = filterTechList(core.techs, {
    query: query.q,
    type: query.type,
    age: query.age,
    building: query.building,
    release: query.release,
  });

  if (query.sort === 'default') return { total, items: defaultOrdered, buildingIds };

  const sorted = defaultOrdered
    .map((tech, idx) => ({ tech, idx }))
    .sort((a, b) => {
      if (query.sort === 'time') {
        const tA = typeof a.tech.rt === 'number' && Number.isFinite(a.tech.rt) && a.tech.rt >= 0 ? a.tech.rt : null;
        const tB = typeof b.tech.rt === 'number' && Number.isFinite(b.tech.rt) && b.tech.rt >= 0 ? b.tech.rt : null;
        if (tA === null && tB === null) return a.idx - b.idx;
        if (tA === null) return 1;
        if (tB === null) return -1;
        if (tA !== tB) return tA - tB;
        return a.idx - b.idx;
      }
      const cA = techUniqueCivCount(a.tech);
      const cB = techUniqueCivCount(b.tech);
      if (cA !== cB) return cB - cA;
      return a.idx - b.idx;
    })
    .map((x) => x.tech);

  return { total, items: sorted, buildingIds };
}
