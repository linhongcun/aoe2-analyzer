import type { Core } from '../../../data';
import { productionEntries } from '../../../domain/buildingDetailView';
import { BUILDING_TYPE_ZH } from '../../../domain/buildings';
import type { FamilyEntry } from '../../../domain/family';
import type { Building, BuildingType, Tech, Unit } from '../../../domain/types';
import type { EntitySortOption } from '../../../shared/ui/EntityCatalogParts';
import {
  VALID_CATALOG_AGES,
  finiteNumberOrNull,
  isValidDlcIndex,
  readEntityCatalogQuery,
  sortByNullableNumber,
  writeEntityCatalogQuery,
  type CatalogFieldSpec,
  type CatalogInvalidParam,
} from '../../../shared/utils/entityPreviewShared';
import { filterBuildings } from './filter';

export type BuildingSort = 'default' | 'hp' | 'age';

export const BUILDING_SORT_OPTIONS: readonly EntitySortOption<BuildingSort>[] = [
  { value: 'default', label: '默认', ariaLabel: '默认排序' },
  { value: 'hp', label: '按生命', ariaLabel: '按生命：基础生命从高到低' },
  { value: 'age', label: '按时代', ariaLabel: '按时代：目录时代从晚到早' },
];

export interface BuildingCatalogQuery {
  q: string;
  type: BuildingType | '';
  age: string;
  produces: '' | '1' | '0';
  dlc: string;
  sort: BuildingSort;
}

export type BuildingInvalidParam = CatalogInvalidParam<'q' | 'type' | 'age' | 'produces' | 'dlc'>;

export interface ParsedBuildingCatalogQuery {
  query: BuildingCatalogQuery;
  invalidParams: BuildingInvalidParam[];
  sortInvalid: boolean;
  hasInvalidFilters: boolean;
}

const VALID_TYPES = new Set<string>(Object.keys(BUILDING_TYPE_ZH));
const VALID_PRODUCES = new Set(['1', '0']);
const VALID_SORTS = new Set(['hp', 'age']);

const BUILDING_FIELDS: readonly CatalogFieldSpec<BuildingInvalidParam['key']>[] = [
  { key: 'q', dimLabel: '搜索' },
  { key: 'type', dimLabel: '类别', validate: (val) => VALID_TYPES.has(val) },
  { key: 'age', dimLabel: '时代', validate: (val) => VALID_CATALOG_AGES.has(val) },
  { key: 'produces', dimLabel: '单位生产', validate: (val) => VALID_PRODUCES.has(val) },
  { key: 'dlc', dimLabel: '资料片', validate: (val) => isValidDlcIndex(val) },
];

export function readBuildingCatalogQuery(params: URLSearchParams): ParsedBuildingCatalogQuery {
  const { values, sort, invalidParams, sortInvalid, hasInvalidFilters } =
    readEntityCatalogQuery<BuildingInvalidParam['key'], BuildingSort>(params, BUILDING_FIELDS, VALID_SORTS);
  return {
    query: {
      q: values.q,
      type: values.type as BuildingType | '',
      age: values.age,
      produces: values.produces as '' | '1' | '0',
      dlc: values.dlc,
      sort,
    },
    invalidParams,
    sortInvalid,
    hasInvalidFilters,
  };
}

export function writeBuildingCatalogQuery(query: BuildingCatalogQuery, preserveInvalid?: URLSearchParams): URLSearchParams {
  return writeEntityCatalogQuery(
    [
      ['q', query.q],
      ['type', query.type],
      ['age', query.age],
      ['produces', query.produces],
      ['dlc', query.dlc],
    ],
    query.sort,
    preserveInvalid,
  );
}

export interface BuildingCatalogEntry {
  readonly id: string;
  readonly b: Building;
  readonly prodUnits: readonly FamilyEntry[];
  readonly researchTechs: readonly Tech[];
  readonly hasProduction: boolean;
}

export function buildBuildingEntry(b: Building, core: Core): BuildingCatalogEntry {
  const units = b.units.map((uid) => core.unitById[uid]).filter((u): u is Unit => Boolean(u));
  const prodUnits = productionEntries(units, core.fam);
  const seenTech = new Set<number>();
  const researchTechs: Tech[] = [];
  for (const tid of b.techs) {
    if (seenTech.has(tid)) continue;
    const t = core.techById[tid];
    if (!t) continue;
    seenTech.add(tid);
    researchTechs.push(t);
  }
  return {
    id: String(b.id),
    b,
    prodUnits,
    researchTechs,
    hasProduction: prodUnits.length > 0,
  };
}

export function buildBuildingCatalog(
  core: Core,
  query: BuildingCatalogQuery,
): { total: number; items: BuildingCatalogEntry[] } {
  const total = core.buildings.length;
  const entries = filterBuildings(core.buildings, {
    q: query.q,
    age: query.age,
    type: query.type,
    dlc: query.dlc,
  })
    .map((b) => buildBuildingEntry(b, core))
    .filter((entry) => (query.produces === '1' ? entry.hasProduction : query.produces === '0' ? !entry.hasProduction : true));

  if (query.sort === 'default') return { total, items: entries };
  const items = sortByNullableNumber(
    entries,
    (e) => finiteNumberOrNull(query.sort === 'hp' ? e.b.hp : e.b.age),
    true,
  );
  return { total, items };
}
