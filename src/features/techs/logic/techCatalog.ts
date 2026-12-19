import { civByEn, type Core } from '../../../data';
import type { Tech } from '../../../domain/types';
import type { EntitySortOption } from '../../../shared/ui/EntityCatalogParts';
import {
  VALID_CATALOG_AGES,
  finiteNumberOrNull,
  isValidDlcIndex,
  readEntityCatalogQuery,
  sortByNullableNumber,
  writeEntityCatalogQuery,
  type CatalogInvalidParam,
} from '../../../shared/utils/entityPreviewShared';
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

export type TechInvalidParam = CatalogInvalidParam<'q' | 'type' | 'age' | 'building' | 'release'>;

export interface ParsedTechCatalogQuery {
  query: TechCatalogQuery;
  invalidParams: TechInvalidParam[];
  sortInvalid: boolean;
  hasInvalidFilters: boolean;
}

const VALID_TYPES = new Set(['UniqueTech', 'Research', 'RegionalTech']);
const VALID_SORTS = new Set(['time', 'civs']);

export function readTechCatalogQuery(
  params: URLSearchParams,
  validBuildingIds: ReadonlySet<number> | null,
): ParsedTechCatalogQuery {
  const { values, sort, invalidParams, sortInvalid, hasInvalidFilters } =
    readEntityCatalogQuery<TechInvalidParam['key'], TechSort>(
      params,
      [
        { key: 'q', dimLabel: '搜索' },
        { key: 'type', dimLabel: '类别', validate: (val) => VALID_TYPES.has(val) },
        { key: 'age', dimLabel: '时代', validate: (val) => VALID_CATALOG_AGES.has(val) },
        {
          key: 'building',
          dimLabel: '主研究建筑',
          validate: (val) => {
            if (!/^\d+$/.test(val)) return false;
            const id = Number(val);
            return Number.isSafeInteger(id) && (validBuildingIds ? validBuildingIds.has(id) : true);
          },
        },
        { key: 'release', dimLabel: '首发版本', validate: (val) => isValidDlcIndex(val, ['update']) },
      ],
      VALID_SORTS,
    );

  return {
    query: { q: values.q, type: values.type, age: values.age, building: values.building, release: values.release, sort },
    invalidParams,
    sortInvalid,
    hasInvalidFilters,
  };
}

export function writeTechCatalogQuery(query: TechCatalogQuery, preserveInvalid?: URLSearchParams): URLSearchParams {
  return writeEntityCatalogQuery(
    [
      ['q', query.q],
      ['type', query.type],
      ['age', query.age],
      ['building', query.building],
      ['release', query.release],
    ],
    query.sort,
    preserveInvalid,
  );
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
  const items =
    query.sort === 'time'
      ? sortByNullableNumber(defaultOrdered, (t) => finiteNumberOrNull(t.rt, true), false)
      : sortByNullableNumber(defaultOrdered, (t) => techUniqueCivCount(t), true);
  return { total, items, buildingIds };
}
