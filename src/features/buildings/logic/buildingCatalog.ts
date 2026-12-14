import type { Core } from '../../../data';
import { productionEntries } from '../../../domain/buildingDetailView';
import { BUILDING_TYPE_ZH } from '../../../domain/buildings';
import { DLCS } from '../../../domain/dlc';
import type { FamilyEntry } from '../../../domain/family';
import type { Building, BuildingType, Tech, Unit } from '../../../domain/types';
import type { EntitySortOption } from '../../../shared/ui/EntityCatalogParts';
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

export interface BuildingInvalidParam {
  key: 'q' | 'type' | 'age' | 'produces' | 'dlc';
  dimLabel: string;
  label: string;
}

export interface ParsedBuildingCatalogQuery {
  query: BuildingCatalogQuery;
  invalidParams: BuildingInvalidParam[];
  sortInvalid: boolean;
  hasInvalidFilters: boolean;
}

const VALID_TYPES = new Set<string>(Object.keys(BUILDING_TYPE_ZH));
const VALID_AGES = new Set(['1', '2', '3', '4']);
const VALID_PRODUCES = new Set(['1', '0']);
const VALID_SORTS = new Set(['hp', 'age']);

function isValidDlc(raw: string): boolean {
  if (raw === 'none') return true;
  if (!/^\d+$/.test(raw)) return false;
  const idx = Number(raw);
  return Number.isInteger(idx) && idx >= 0 && idx < DLCS.length;
}

export function readBuildingCatalogQuery(params: URLSearchParams): ParsedBuildingCatalogQuery {
  const invalidParams: BuildingInvalidParam[] = [];
  const readSingle = (
    key: BuildingInvalidParam['key'],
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
  const type = readSingle('type', '类别', (val) => VALID_TYPES.has(val)) as BuildingType | '';
  const age = readSingle('age', '时代', (val) => VALID_AGES.has(val));
  const produces = readSingle('produces', '单位生产', (val) => VALID_PRODUCES.has(val)) as '' | '1' | '0';
  const dlc = readSingle('dlc', '资料片', isValidDlc);

  const sortVals = params.getAll('sort');
  let sort: BuildingSort = 'default';
  let sortInvalid = false;
  if (sortVals.length > 1) sortInvalid = true;
  else if (sortVals.length === 1 && sortVals[0]) {
    if (VALID_SORTS.has(sortVals[0])) sort = sortVals[0] as BuildingSort;
    else sortInvalid = true;
  }

  return {
    query: { q, type, age, produces, dlc, sort },
    invalidParams,
    sortInvalid,
    hasInvalidFilters: invalidParams.length > 0,
  };
}

export function writeBuildingCatalogQuery(query: BuildingCatalogQuery, preserveInvalid?: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams();
  const q = query.q.trim();
  if (q) next.set('q', q);
  if (query.type) next.set('type', query.type);
  if (query.age) next.set('age', query.age);
  if (query.produces) next.set('produces', query.produces);
  if (query.dlc) next.set('dlc', query.dlc);
  if (query.sort !== 'default') next.set('sort', query.sort);
  if (preserveInvalid) {
    for (const key of ['q', 'type', 'age', 'produces', 'dlc'] as const) {
      if (next.has(key)) continue;
      const vals = preserveInvalid.getAll(key);
      if (vals.length > 1) {
        for (const v of vals) next.append(key, v);
      }
    }
  }
  return next;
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
  const filteredBase = filterBuildings(core.buildings, {
    q: query.q,
    age: query.age,
    type: query.type,
    dlc: query.dlc,
  });

  const entries = filteredBase
    .map((b) => buildBuildingEntry(b, core))
    .filter((entry) => {
      if (query.produces === '1') return entry.hasProduction;
      if (query.produces === '0') return !entry.hasProduction;
      return true;
    });

  if (query.sort === 'default') return { total, items: entries };

  const sorted = entries
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => {
      if (query.sort === 'hp') {
        const hpA = typeof a.entry.b.hp === 'number' && Number.isFinite(a.entry.b.hp) ? a.entry.b.hp : null;
        const hpB = typeof b.entry.b.hp === 'number' && Number.isFinite(b.entry.b.hp) ? b.entry.b.hp : null;
        if (hpA === null && hpB === null) return a.idx - b.idx;
        if (hpA === null) return 1;
        if (hpB === null) return -1;
        if (hpA !== hpB) return hpB - hpA;
        return a.idx - b.idx;
      }
      const ageA = typeof a.entry.b.age === 'number' && Number.isFinite(a.entry.b.age) ? a.entry.b.age : null;
      const ageB = typeof b.entry.b.age === 'number' && Number.isFinite(b.entry.b.age) ? b.entry.b.age : null;
      if (ageA === null && ageB === null) return a.idx - b.idx;
      if (ageA === null) return 1;
      if (ageB === null) return -1;
      if (ageA !== ageB) return ageB - ageA;
      return a.idx - b.idx;
    })
    .map((x) => x.entry);

  return { total, items: sorted };
}
