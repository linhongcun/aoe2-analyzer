import { civByEn, type Core } from '../../../data';
import { dlcMatch } from '../../../domain/dlc';
import { collapse, type Families } from '../../../domain/family';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../../domain/gameIds';
import { AGE_ZH } from '../../../domain/ratings';
import type { Cost, Unit } from '../../../domain/types';
import { filterUnitFamilies, unitMatches, unitQueryMatches, type UnitFilters } from '../../../domain/unitFilters';
import { sortUnitFamilies } from '../../../domain/unitOrder';
import { UNIT_ROLE_ZH, unitRoles, type UnitRole } from '../../../domain/unitRoles';
import { catalogueTrainingUnit } from '../../../domain/unitTrainingSites';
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
import { projectUnitDisplayAges } from '../displayAge';

export type UnitSort = 'default' | 'hp' | 'cost';

export const UNIT_SORT_OPTIONS: readonly EntitySortOption<UnitSort>[] = [
  { value: 'default', label: '默认', ariaLabel: '默认排序' },
  { value: 'hp', label: '按生命', ariaLabel: '按生命：基础生命从高到低' },
  { value: 'cost', label: '按总价', ariaLabel: '按总价：每批基础总价从低到高' },
];

export const UNIT_TYPE_OPTIONS = [
  ['', '不限'],
  ['Unit', '通用'],
  ['UnitUpgrade', '升级'],
  ['RegionalUnit', '区域'],
  ['UniqueUnit', '独特'],
] as const;

export const UNIT_TYPE_ZH: Record<string, string> = {
  UniqueUnit: '独特',
  Unit: '通用',
  UnitUpgrade: '升级',
  RegionalUnit: '区域',
};

export const UNIT_TYPE_FULL_ZH: Record<string, string> = {
  UniqueUnit: '独特单位',
  Unit: '通用单位',
  UnitUpgrade: '升级单位',
  RegionalUnit: '区域单位',
};

export interface UnitCatalogQuery {
  q: string;
  civ: string;
  role: UnitRole | '';
  age: string;
  type: string;
  dlc: string;
  sort: UnitSort;
}

export type RawInvalidParam = CatalogInvalidParam<'q' | 'civ' | 'role' | 'age' | 'type' | 'dlc'>;

export interface ParsedUnitCatalogQuery {
  query: UnitCatalogQuery;
  invalidParams: RawInvalidParam[];
  sortInvalid: boolean;
  hasInvalidFilters: boolean;
}

const VALID_TYPES = new Set(['UniqueUnit', 'Unit', 'UnitUpgrade', 'RegionalUnit']);
const VALID_ROLES = new Set<string>(Object.keys(UNIT_ROLE_ZH));
const VALID_SORTS = new Set<string>(['hp', 'cost']);

const UNIT_FIELDS: readonly CatalogFieldSpec<RawInvalidParam['key']>[] = [
  { key: 'q', dimLabel: '搜索' },
  { key: 'civ', dimLabel: '可用文明', validate: (val) => Boolean(civByEn(val)) },
  { key: 'role', dimLabel: '兵种', validate: (val) => VALID_ROLES.has(val) },
  { key: 'age', dimLabel: '时代', validate: (val) => VALID_CATALOG_AGES.has(val) },
  { key: 'type', dimLabel: '归属', validate: (val) => VALID_TYPES.has(val) },
  { key: 'dlc', dimLabel: '资料片', validate: (val) => isValidDlcIndex(val) },
];

export function readUnitCatalogQuery(params: URLSearchParams): ParsedUnitCatalogQuery {
  const { values, sort, invalidParams, sortInvalid, hasInvalidFilters } =
    readEntityCatalogQuery<RawInvalidParam['key'], UnitSort>(params, UNIT_FIELDS, VALID_SORTS);
  return {
    query: {
      q: values.q,
      civ: values.civ,
      role: values.role as UnitRole | '',
      age: values.age,
      type: values.type,
      dlc: values.dlc,
      sort,
    },
    invalidParams,
    sortInvalid,
    hasInvalidFilters,
  };
}

export function writeUnitCatalogQuery(query: UnitCatalogQuery, preserveInvalid?: URLSearchParams): URLSearchParams {
  return writeEntityCatalogQuery(
    [
      ['q', query.q],
      ['civ', query.civ],
      ['role', query.role],
      ['age', query.age],
      ['type', query.type],
      ['dlc', query.dlc],
    ],
    query.sort,
    preserveInvalid,
  );
}

export type UnitCostSortInfo =
  | { kind: 'free-summon'; total: null }
  | { kind: 'missing'; total: null }
  | { kind: 'zero'; total: 0 }
  | { kind: 'value'; total: number };

const COST_KEYS = ['Food', 'Wood', 'Gold', 'Stone'] as const;

export function unitBatchCostInfo(u: Pick<Unit, 'id' | 'cost'>): UnitCostSortInfo {
  if (u.id === CUMAN_MERCENARY_KIPCHAK_ID) return { kind: 'free-summon', total: null };
  const cost = u.cost as Cost | null | undefined;
  if (!cost || typeof cost !== 'object') return { kind: 'missing', total: null };
  let sum = 0;
  for (const key of COST_KEYS) {
    if (cost[key] === undefined) continue;
    const val = cost[key]!;
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return { kind: 'missing', total: null };
    sum += val;
  }
  return sum === 0 ? { kind: 'zero', total: 0 } : { kind: 'value', total: sum };
}

export interface UnitTierEntry {
  readonly unit: Unit;
  readonly tierKey: 'normal' | 'elite' | 'summon';
  readonly label: string;
  readonly matched: boolean;
  readonly excludedReasons: readonly string[];
}

export interface UnitCatalogEntry {
  readonly familyId: string;
  readonly u: Unit;
  readonly elite?: Unit;
  readonly tiers: readonly UnitTierEntry[];
  readonly matchedTiers: readonly UnitTierEntry[];
}

function tierExclusionReasons(u: Unit, filters: UnitFilters): string[] {
  const reasons: string[] = [];
  if (filters.query.trim() && !unitQueryMatches(u, filters.query)) reasons.push('搜索词');
  if (filters.age && u.age !== +filters.age) reasons.push(`时代（${AGE_ZH[+filters.age] ?? filters.age}）`);
  if (filters.type && u.type !== filters.type) reasons.push(`归属（${UNIT_TYPE_ZH[filters.type] ?? filters.type}）`);
  if (filters.civ && !u.civs.includes(filters.civ)) reasons.push(`文明（${civByEn(filters.civ)?.zh ?? filters.civ}）`);
  if (filters.role && !unitRoles(u).includes(filters.role)) reasons.push(`兵种（${UNIT_ROLE_ZH[filters.role] ?? filters.role}）`);
  if (filters.dlc && !dlcMatch(u.dlc, filters.dlc)) reasons.push('资料片');
  return reasons;
}

function makeTier(unit: Unit, tierKey: UnitTierEntry['tierKey'], label: string, filters: UnitFilters): UnitTierEntry {
  const matched = unitMatches(unit, filters);
  return { unit, tierKey, label, matched, excludedReasons: matched ? [] : tierExclusionReasons(unit, filters) };
}

function buildFamilyTiers(baseId: number, group: readonly Unit[], families: Families, filters: UnitFilters): UnitTierEntry[] {
  const tiers: UnitTierEntry[] = [];
  const normalCandidates = group.filter((x) => !families.baseOf[x.id]);
  const preferredNormalId = catalogueTrainingUnit(baseId);
  const normal = normalCandidates.find((x) => x.id === preferredNormalId) ?? normalCandidates[0];
  if (normal) tiers.push(makeTier(normal, 'normal', '普通', filters));

  const eliteCandidates = group.filter((x) => Boolean(families.baseOf[x.id]) && x.id !== CUMAN_MERCENARY_KIPCHAK_ID);
  const canonicalElite = families.eliteOf[baseId];
  const preferredEliteId = canonicalElite ? catalogueTrainingUnit(canonicalElite.id) : undefined;
  const elite = (preferredEliteId !== undefined ? eliteCandidates.find((x) => x.id === preferredEliteId) : undefined) ?? eliteCandidates[0];
  if (elite) tiers.push(makeTier(elite, 'elite', '精锐', filters));

  const summon = group.find((x) => x.id === CUMAN_MERCENARY_KIPCHAK_ID);
  if (summon) tiers.push(makeTier(summon, 'summon', '雇佣召唤', filters));

  return tiers;
}

export function buildUnitCatalog(
  core: Core,
  query: UnitCatalogQuery,
): { total: number; items: UnitCatalogEntry[] } {
  const projected = projectUnitDisplayAges(core.units, query.civ);
  const total = collapse(projected, core.fam).length;
  const filters: UnitFilters = {
    query: query.q,
    type: query.type,
    age: query.age,
    dlc: query.dlc,
    civ: query.civ,
    role: query.role,
  };

  const groupsByEn = new Map<string, Unit[]>();
  for (const u of projected) {
    const key = core.fam.baseOf[u.id]?.en ?? u.en;
    const list = groupsByEn.get(key) ?? [];
    list.push(u);
    groupsByEn.set(key, list);
  }

  const filtered = filterUnitFamilies(projected, core.fam, filters, catalogueTrainingUnit);
  const entries: UnitCatalogEntry[] = sortUnitFamilies(filtered, { civ: query.civ }).map((fe) => {
    const base = core.fam.baseOf[fe.u.id] ?? fe.u;
    const group = groupsByEn.get(base.en) ?? [fe.u];
    const tiers = buildFamilyTiers(base.id, group, core.fam, filters);
    return {
      familyId: String(base.id),
      u: fe.u,
      ...(fe.elite ? { elite: fe.elite } : {}),
      tiers,
      matchedTiers: tiers.filter((item) => item.matched),
    };
  });

  if (query.sort === 'default') return { total, items: entries };
  const items =
    query.sort === 'hp'
      ? sortByNullableNumber(entries, (e) => finiteNumberOrNull(e.u.hp), true)
      : sortByNullableNumber(entries, (e) => unitBatchCostInfo(e.u).total, false);
  return { total, items };
}
