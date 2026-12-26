/** 单位默认排序、筛选建模与选择器匹配（全部排序严格基于客观游戏数据字段）。 */
import { civByEn } from '../data';
import { UNIT_ALIASES } from '../data/aliases';
import { displayUnitAge } from './availabilityAge';
import type { FamilyEntry } from './family';
import { norm, pyMatch } from './searchText';
import { civZhOf } from './shared/formatNumbers';
import type { Unit } from './types';
import { unitQueryMatches } from './unitFilters';
import { unitRoles, type UnitRole } from './unitRoles';

/** 核心经济/军事建筑顺序：城镇中心 → 兵营 → 靶场 → 马厩 → 攻城武器厂 → 船坞 → 修道院 → 市场 → 城堡 */
export const CORE_BUILDING_ORDER: readonly number[] = [109, 12, 87, 101, 49, 45, 104, 84, 82];
const BUILDING_RANK: Readonly<Record<number, number>> = { 109: 0, 12: 1, 87: 2, 101: 3, 49: 4, 45: 5, 104: 6, 1806: 6, 84: 7, 82: 8, 1251: 9, 1665: 10 };
const TYPE_GROUP_RANK: Readonly<Record<string, number>> = { Unit: 0, UnitUpgrade: 0, RegionalUnit: 1, UniqueUnit: 2 };
const TYPE_SUB_RANK: Readonly<Record<string, number>> = { Unit: 0, UnitUpgrade: 1, RegionalUnit: 2, UniqueUnit: 3 };

export const resolveValidCiv = (civ?: string): string | undefined => (civ && civByEn(civ) ? civ : undefined);
export const cleanBuildingName = (bz: string): string => bz.replace(/\s+/g, '');

export function isUnitEntryAvailable(entry: FamilyEntry, civ?: string): boolean {
  const validCiv = resolveValidCiv(civ);
  return !validCiv || entry.u.civs.includes(validCiv) || Boolean(entry.elite?.civs.includes(validCiv));
}

export function sortUnitFamilies<T extends FamilyEntry>(list: readonly T[], options?: { civ?: string }): T[] {
  const validCiv = resolveValidCiv(options?.civ);
  return list
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => {
      const ua = a.entry.u;
      const ub = b.entry.u;
      if (validCiv) {
        const avA = isUnitEntryAvailable(a.entry, validCiv) ? 0 : 1;
        const avB = isUnitEntryAvailable(b.entry, validCiv) ? 0 : 1;
        if (avA !== avB) return avA - avB;
        const gDiff =
          avA === 0
            ? (ua.type === 'UniqueUnit' ? 0 : 1) - (ub.type === 'UniqueUnit' ? 0 : 1)
            : (TYPE_GROUP_RANK[ua.type] ?? 3) - (TYPE_GROUP_RANK[ub.type] ?? 3);
        if (gDiff) return gDiff;
      } else {
        const gDiff = (TYPE_GROUP_RANK[ua.type] ?? 3) - (TYPE_GROUP_RANK[ub.type] ?? 3);
        if (gDiff) return gDiff;
      }
      return (
        (BUILDING_RANK[ua.b] ?? 99) - (BUILDING_RANK[ub.b] ?? 99) ||
        displayUnitAge(ua.id, ua.age, validCiv ?? '') - displayUnitAge(ub.id, ub.age, validCiv ?? '') ||
        (TYPE_SUB_RANK[ua.type] ?? 4) - (TYPE_SUB_RANK[ub.type] ?? 4) ||
        a.idx - b.idx
      );
    })
    .map((item) => item.entry);
}

export const unitEntryMatchesQuery = (entry: FamilyEntry, rawQuery: string): boolean =>
  unitQueryMatches(entry.u, rawQuery) || Boolean(entry.elite && unitQueryMatches(entry.elite, rawQuery));

type UnitMatchKind = 'none' | 'text' | 'alias' | 'py';

export function unitEntryMatchKind(entry: FamilyEntry, rawQuery: string): UnitMatchKind {
  const q = norm(rawQuery);
  if (!q) return 'none';
  const forms = entry.elite ? [entry.u, entry.elite] : [entry.u];
  if (forms.some((u) => norm(u.zh).includes(q) || norm(u.en).includes(q))) return 'text';
  if (forms.some((u) => UNIT_ALIASES[u.id]?.some((alias) => norm(alias).includes(q)))) return 'alias';
  return forms.some((u) => pyMatch(u, q)) ? 'py' : 'none';
}

export const unitEntryMatchesRole = (entry: FamilyEntry, role: UnitRole | ''): boolean =>
  !role || unitRoles(entry.u).includes(role) || Boolean(entry.elite && unitRoles(entry.elite).includes(role));

type UnitPickerGroup = 'available' | 'unavailable' | 'generic' | 'regional' | 'unique';
export type UnitPickerRow =
  | { kind: 'head'; key: string; title: string; group: UnitPickerGroup; count: number }
  | { kind: 'opt'; key: string; entry: FamilyEntry; available: boolean; matchKind: UnitMatchKind; idx: number };

interface UnitPickerModel {
  validCiv: string | undefined;
  rows: UnitPickerRow[];
  opts: FamilyEntry[];
  pool: FamilyEntry[];
  total: number;
  shown: number;
  availableCount: number;
}
interface UnitPickerModelOptions {
  list: readonly FamilyEntry[];
  civ?: string;
  query: string;
  role: UnitRole | '';
  onlyAvailable: boolean;
  allowUnavailable?: boolean;
  unavailableGroupTitle?: string;
}

export function buildUnitPickerModel(options: UnitPickerModelOptions): UnitPickerModel {
  const validCiv = resolveValidCiv(options.civ);
  const allowUnavailable = options.allowUnavailable ?? true;
  const sorted = sortUnitFamilies(options.list, { civ: validCiv });
  const availableCount = validCiv ? sorted.filter((e) => isUnitEntryAvailable(e, validCiv)).length : sorted.length;
  const civScoped = validCiv && (!allowUnavailable || options.onlyAvailable) ? sorted.filter((e) => isUnitEntryAvailable(e, validCiv)) : sorted;
  const pool = options.role ? civScoped.filter((e) => unitEntryMatchesRole(e, options.role)) : civScoped;
  const matched = norm(options.query) ? pool.filter((e) => unitEntryMatchesQuery(e, options.query)) : pool;

  const rows: UnitPickerRow[] = [];
  const opts: FamilyEntry[] = [];
  const pushGroup = (key: string, title: string, group: UnitPickerGroup, items: readonly FamilyEntry[], available: boolean) => {
    if (!items.length) return;
    rows.push({ kind: 'head', key, title, group, count: items.length });
    for (const entry of items) {
      rows.push({ kind: 'opt', key: `u-${entry.u.id}`, entry, available, matchKind: unitEntryMatchKind(entry, options.query), idx: opts.length });
      opts.push(entry);
    }
  };

  if (validCiv) {
    const civZh = civZhOf(validCiv);
    pushGroup(
      'h-avail',
      `${civZh}可用`,
      'available',
      matched.filter((e) => isUnitEntryAvailable(e, validCiv)),
      true,
    );
    pushGroup(
      'h-unavail',
      options.unavailableGroupTitle ?? `${civZh}不可用（可选择以切换文明）`,
      'unavailable',
      matched.filter((e) => !isUnitEntryAvailable(e, validCiv)),
      false,
    );
  } else {
    pushGroup(
      'h-generic',
      '通用单位',
      'generic',
      matched.filter((e) => e.u.type === 'Unit' || e.u.type === 'UnitUpgrade'),
      true,
    );
    pushGroup(
      'h-regional',
      '区域单位',
      'regional',
      matched.filter((e) => e.u.type === 'RegionalUnit'),
      true,
    );
    pushGroup(
      'h-unique',
      '独特单位',
      'unique',
      matched.filter((e) => e.u.type !== 'Unit' && e.u.type !== 'UnitUpgrade' && e.u.type !== 'RegionalUnit'),
      true,
    );
  }

  return { validCiv, rows, opts, pool, total: validCiv && !allowUnavailable ? availableCount : sorted.length, shown: opts.length, availableCount };
}

export function unitPickerEnterTarget(live: string, shown: string, opts: readonly FamilyEntry[], act: number, pool: readonly FamilyEntry[]): Unit | undefined {
  const ql = norm(live);
  if (ql === norm(shown) && opts[act] && unitEntryMatchesQuery(opts[act]!, live)) return opts[act]!.u;
  return !ql ? pool[0]?.u : pool.find((entry) => unitEntryMatchesQuery(entry, live))?.u;
}

export function sliceUnitPickerRows(rows: readonly UnitPickerRow[], limit: number): UnitPickerRow[] {
  const out: UnitPickerRow[] = [];
  let pendingHead: UnitPickerRow | null = null;
  let rendered = 0;
  for (const row of rows) {
    if (row.kind === 'head') {
      pendingHead = row;
      continue;
    }
    if (rendered >= limit) break;
    if (pendingHead) {
      out.push(pendingHead);
      pendingHead = null;
    }
    out.push(row);
    rendered += 1;
  }
  return out;
}
