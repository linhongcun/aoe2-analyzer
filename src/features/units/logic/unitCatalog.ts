import { civByEn, type Core } from '../../../data';
import { DLCS, dlcMatch } from '../../../domain/dlc';
import { collapse, type Families } from '../../../domain/family';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../../domain/gameIds';
import { AGE_ZH } from '../../../domain/ratings';
import type { Cost, Unit } from '../../../domain/types';
import { filterUnitFamilies, unitMatches, unitQueryMatches, type UnitFilters } from '../../../domain/unitFilters';
import { sortUnitFamilies } from '../../../domain/unitOrder';
import { UNIT_ROLE_ZH, unitRoles, type UnitRole } from '../../../domain/unitRoles';
import { catalogueTrainingUnit } from '../../../domain/unitTrainingSites';
import type { EntitySortOption } from '../../../shared/ui/EntityCatalogParts';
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

export interface RawInvalidParam {
  key: 'q' | 'civ' | 'role' | 'age' | 'type' | 'dlc';
  dimLabel: string;
  label: string;
}

export interface ParsedUnitCatalogQuery {
  query: UnitCatalogQuery;
  invalidParams: RawInvalidParam[];
  sortInvalid: boolean;
  hasInvalidFilters: boolean;
}

const VALID_AGES = new Set(['1', '2', '3', '4']);
const VALID_TYPES = new Set(['UniqueUnit', 'Unit', 'UnitUpgrade', 'RegionalUnit']);
const VALID_ROLES = new Set<string>(Object.keys(UNIT_ROLE_ZH));
const VALID_SORTS = new Set<string>(['hp', 'cost']);

function isValidDlc(raw: string): boolean {
  if (raw === 'none') return true;
  if (!/^\d+$/.test(raw)) return false;
  const idx = Number(raw);
  return Number.isInteger(idx) && idx >= 0 && idx < DLCS.length;
}

export function readUnitCatalogQuery(params: URLSearchParams): ParsedUnitCatalogQuery {
  const invalidParams: RawInvalidParam[] = [];
  const readSingle = (
    key: RawInvalidParam['key'],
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
  const civ = readSingle('civ', '可用文明', (val) => Boolean(civByEn(val)));
  const role = readSingle('role', '兵种', (val) => VALID_ROLES.has(val)) as UnitRole | '';
  const age = readSingle('age', '时代', (val) => VALID_AGES.has(val));
  const type = readSingle('type', '归属', (val) => VALID_TYPES.has(val));
  const dlc = readSingle('dlc', '资料片', isValidDlc);

  const sortValues = params.getAll('sort');
  let sort: UnitSort = 'default';
  let sortInvalid = false;
  if (sortValues.length > 1) {
    sortInvalid = true;
  } else if (sortValues.length === 1 && sortValues[0]) {
    if (VALID_SORTS.has(sortValues[0])) sort = sortValues[0] as UnitSort;
    else sortInvalid = true;
  }

  return {
    query: { q, civ, role, age, type, dlc, sort },
    invalidParams,
    sortInvalid,
    hasInvalidFilters: invalidParams.length > 0,
  };
}

export function writeUnitCatalogQuery(query: UnitCatalogQuery, preserveInvalid?: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams();
  const q = query.q.trim();
  if (q) next.set('q', q);
  if (query.civ) next.set('civ', query.civ);
  if (query.role) next.set('role', query.role);
  if (query.age) next.set('age', query.age);
  if (query.type) next.set('type', query.type);
  if (query.dlc) next.set('dlc', query.dlc);
  if (query.sort !== 'default') next.set('sort', query.sort);
  if (preserveInvalid) {
    for (const key of ['q', 'civ', 'role', 'age', 'type', 'dlc'] as const) {
      if (next.has(key)) continue;
      const vals = preserveInvalid.getAll(key);
      if (vals.length > 1) {
        for (const v of vals) next.append(key, v);
      }
    }
  }
  return next;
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
  let hasAnyKey = false;
  for (const key of COST_KEYS) {
    if (cost[key] === undefined) continue;
    hasAnyKey = true;
    const val = cost[key]!;
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return { kind: 'missing', total: null };
    sum += val;
  }
  if (!hasAnyKey) return { kind: 'zero', total: 0 };
  if (sum === 0) return { kind: 'zero', total: 0 };
  return { kind: 'value', total: sum };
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

function buildFamilyTiers(
  baseId: number,
  group: readonly Unit[],
  families: Families,
  filters: UnitFilters,
): UnitTierEntry[] {
  const tiers: UnitTierEntry[] = [];
  const normalCandidates = group.filter((x) => !families.baseOf[x.id]);
  const preferredNormalId = catalogueTrainingUnit(baseId);
  const normal = normalCandidates.find((x) => x.id === preferredNormalId) ?? normalCandidates[0];
  if (normal) {
    const matched = unitMatches(normal, filters);
    tiers.push({
      unit: normal,
      tierKey: 'normal',
      label: '普通',
      matched,
      excludedReasons: matched ? [] : tierExclusionReasons(normal, filters),
    });
  }

  const eliteCandidates = group.filter((x) => Boolean(families.baseOf[x.id]) && x.id !== CUMAN_MERCENARY_KIPCHAK_ID);
  const canonicalElite = families.eliteOf[baseId];
  const preferredEliteId = canonicalElite ? catalogueTrainingUnit(canonicalElite.id) : undefined;
  const elite =
    (preferredEliteId !== undefined ? eliteCandidates.find((x) => x.id === preferredEliteId) : undefined) ??
    eliteCandidates[0];
  if (elite) {
    const matched = unitMatches(elite, filters);
    tiers.push({
      unit: elite,
      tierKey: 'elite',
      label: '精锐',
      matched,
      excludedReasons: matched ? [] : tierExclusionReasons(elite, filters),
    });
  }

  const summon = group.find((x) => x.id === CUMAN_MERCENARY_KIPCHAK_ID);
  if (summon) {
    const matched = unitMatches(summon, filters);
    tiers.push({
      unit: summon,
      tierKey: 'summon',
      label: '雇佣召唤',
      matched,
      excludedReasons: matched ? [] : tierExclusionReasons(summon, filters),
    });
  }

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
  const defaultOrdered = sortUnitFamilies(filtered, { civ: query.civ });

  const entries: UnitCatalogEntry[] = defaultOrdered.map((fe) => {
    const base = core.fam.baseOf[fe.u.id] ?? fe.u;
    const familyKey = core.fam.baseOf[fe.u.id]?.en ?? fe.u.en;
    const group = groupsByEn.get(familyKey) ?? [fe.u];
    const tiers = buildFamilyTiers(base.id, group, core.fam, filters);
    const matchedTiers = tiers.filter((item) => item.matched);
    return {
      familyId: String(base.id),
      u: fe.u,
      ...(fe.elite ? { elite: fe.elite } : {}),
      tiers,
      matchedTiers,
    };
  });

  if (query.sort === 'default') return { total, items: entries };

  const sorted = entries
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => {
      if (query.sort === 'hp') {
        const hpA = typeof a.entry.u.hp === 'number' && Number.isFinite(a.entry.u.hp) ? a.entry.u.hp : null;
        const hpB = typeof b.entry.u.hp === 'number' && Number.isFinite(b.entry.u.hp) ? b.entry.u.hp : null;
        if (hpA === null && hpB === null) return a.idx - b.idx;
        if (hpA === null) return 1;
        if (hpB === null) return -1;
        if (hpA !== hpB) return hpB - hpA;
        return a.idx - b.idx;
      }
      const cA = unitBatchCostInfo(a.entry.u).total;
      const cB = unitBatchCostInfo(b.entry.u).total;
      if (cA === null && cB === null) return a.idx - b.idx;
      if (cA === null) return 1;
      if (cB === null) return -1;
      if (cA !== cB) return cA - cB;
      return a.idx - b.idx;
    })
    .map((x) => x.entry);

  return { total, items: sorted };
}
