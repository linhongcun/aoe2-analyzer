import { damageRows } from './damageCore';
import { fmtSide } from './duelState';
import type { Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';
import { unitOptionLabel } from './unitOptionLabel';
import { cleanBuildingName } from './unitOrder';

export interface ReverseCounterFilter {
  civ: string;
  age: number | null;
}
export interface ReverseCounterUnit {
  unit: Unit;
  members: Unit[];
  attack: number;
  armor: number;
  damage: number;
}
export interface ReverseCounterGroup {
  category: string;
  armor: number;
  rows: ReverseCounterUnit[];
}
export type ReverseCounterState = 'ready' | 'partial' | 'unreadable' | 'availability-unknown';
export interface ReverseCounterResult {
  state: ReverseCounterState;
  groups: ReverseCounterGroup[];
  problems: string[];
}
export interface ReverseCounterCatalogMeta {
  canonicalUnits: Unit[];
  multiBuildingUnitIds: ReadonlySet<number>;
  canonicalIdByUnitId: ReadonlyMap<number, number>;
}

interface AvailabilityCore {
  unitById: Record<number, Unit>;
}
type BuildingMap = Record<number, { zh: string } | undefined>;
type BuildingLookup = { core: { buildingById: BuildingMap } } | { buildingById: BuildingMap } | BuildingMap;

const NON_COMBAT_FORM_KEYS = new Set(['id', 'b', 'bz', 'ben', 'from_', 'civs', 'tt', 'age']);
const UNKNOWN_CLASS = '类别名称无法识别；这部分数据没有参与匹配。';
const INVALID_DATA = '目录中的类别或数值异常，结果可能不完整。';
const UNKNOWN_AVAILABILITY = '科技树资料异常或尚不可用，暂时无法确认筛选结果。';

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isCategory = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.trim() === v &&
  !/^类别\d+$/u.test(v) &&
  ![...v].some((ch) => {
    const c = ch.charCodeAt(0);
    return c <= 31 || c === 127;
  });
const isOrdinaryAttack = (v: unknown) => v === '近战' || v === '穿刺';
const safeId = (u: { id: number }) => (Number.isSafeInteger(u.id) ? u.id : Number.MAX_SAFE_INTEGER);
const resolveBuildingMap = (lookup?: BuildingLookup): BuildingMap | undefined =>
  !lookup ? undefined : 'core' in lookup ? lookup.core.buildingById : 'buildingById' in lookup ? lookup.buildingById : lookup;

export function hasValidCombatPairs(unit: Unit): boolean {
  for (const field of ['atks', 'armc', 'arms'] as const) {
    const pairs = (unit as unknown as Record<string, unknown>)[field];
    if (!Array.isArray(pairs)) return false;
    const seen = new Set<string>();
    for (const pair of pairs as unknown[]) {
      if (!Array.isArray(pair) || pair.length !== 2) return false;
      const [cat, amt] = pair;
      if (typeof cat !== 'string' || !cat.trim() || cat.trim() !== cat || typeof amt !== 'number' || !Number.isFinite(amt) || seen.has(cat)) return false;
      seen.add(cat);
    }
  }
  return true;
}

function stableValue(value: unknown): string | null {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : null;
  if (Array.isArray(value)) {
    const vals = value.map(stableValue);
    return vals.some((v) => v === null) ? null : `[${vals.join(',')}]`;
  }
  if (!isRecord(value)) return null;
  const vals = Object.keys(value)
    .sort()
    .map((k) => {
      const v = stableValue(value[k]);
      return v === null ? null : `${JSON.stringify(k)}:${v}`;
    });
  return vals.some((v) => v === null) ? null : `{${vals.join(',')}}`;
}

/** 按全部战斗属性、造价与中英文名生成多建筑等价键，剥离非战斗生产元数据且不递归展开 from_。 */
export function reverseCounterFormKey(unit: Unit, unitById?: Record<number, Unit>): string | null {
  if (!Number.isSafeInteger(unit.id) || !Number.isSafeInteger(unit.b)) return null;
  if (unit.from_ !== null && (!Number.isSafeInteger(unit.from_) || (unitById && !unitById[unit.from_]))) return null;
  return stableValue(
    Object.fromEntries(
      Object.entries(unit)
        .filter(([k]) => !NON_COMBAT_FORM_KEYS.has(k))
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
}

function canMergeMultiBuilding<T extends { b: number }>(items: readonly T[]): boolean {
  if (items.length < 2) return false;
  const seen = new Set<number>();
  for (const item of items) {
    if (seen.has(item.b)) return false;
    seen.add(item.b);
  }
  return seen.size >= 2;
}

function foldMultiBuilding<T>(
  items: readonly T[],
  unitOf: (item: T) => Unit,
  unitById: Record<number, Unit> | undefined,
  onMerge: (bucket: T[], members: Unit[], rep: Unit) => T,
): T[] {
  const keyed = new Map<string, T[]>();
  const out: T[] = [];
  for (const item of items) {
    const key = reverseCounterFormKey(unitOf(item), unitById);
    if (key === null) out.push(item);
    else (keyed.get(key) ?? (keyed.set(key, []), keyed.get(key)!)).push(item);
  }
  for (const bucket of keyed.values()) {
    const units = bucket.map(unitOf);
    if (!canMergeMultiBuilding(units)) {
      out.push(...bucket);
      continue;
    }
    const members = units.slice().sort((a, b) => a.id - b.id);
    out.push(onMerge(bucket, members, members[0]!));
  }
  return out.sort((a, b) => unitOf(a).id - unitOf(b).id);
}

/** 基于完整目录折叠多建筑等价类，供名称去歧义与建筑胶囊共用的元数据。 */
export function buildReverseCounterCatalogMeta(units: readonly Unit[], unitById?: Record<number, Unit>): ReverseCounterCatalogMeta {
  const sorted = units
    .filter((u) => !!u && typeof u === 'object')
    .slice()
    .sort((a, b) => safeId(a) - safeId(b));
  const multiBuildingUnitIds = new Set<number>();
  const canonicalIdByUnitId = new Map<number, number>();
  const canonicalUnits = foldMultiBuilding(
    sorted,
    (u) => u,
    unitById,
    (_bucket, members, rep) => {
      for (const m of members) {
        multiBuildingUnitIds.add(m.id);
        canonicalIdByUnitId.set(m.id, rep.id);
      }
      return rep;
    },
  );
  return { canonicalUnits, multiBuildingUnitIds, canonicalIdByUnitId };
}

export function reverseCounterUnitLabel(
  lookup: BuildingLookup | undefined,
  unit: Unit,
  meta: ReverseCounterCatalogMeta,
  groupRows?: readonly Pick<ReverseCounterUnit, 'unit'>[],
): string {
  const byCanonicalId = new Map<number, Unit>(meta.canonicalUnits.map((c) => [c.id, c]));
  for (const row of groupRows ?? []) byCanonicalId.set(meta.canonicalIdByUnitId.get(row.unit.id) ?? row.unit.id, row.unit);
  byCanonicalId.set(meta.canonicalIdByUnitId.get(unit.id) ?? unit.id, unit);
  return unitOptionLabel(resolveBuildingMap(lookup), unit, [...byCanonicalId.values()]);
}

export function reverseCounterBuildingsText(
  lookup: BuildingLookup | undefined,
  row: Pick<ReverseCounterUnit, 'unit' | 'members'>,
  meta: Pick<ReverseCounterCatalogMeta, 'multiBuildingUnitIds'>,
): string | null {
  const members = row.members.length ? row.members : [row.unit];
  if (members.length <= 1 && !members.some((m) => meta.multiBuildingUnitIds.has(m.id))) return null;
  const byId = resolveBuildingMap(lookup);
  const names = [
    ...new Set(
      members
        .slice()
        .sort((a, b) => a.id - b.id)
        .map((m) => byId?.[m.b]?.zh || (m.bz ? cleanBuildingName(m.bz) : ''))
        .filter(Boolean),
    ),
  ];
  return names.length ? names.join(' / ') : null;
}

export function resolveReverseCounterPkMember(
  row: Pick<ReverseCounterUnit, 'unit' | 'members'>,
  core: AvailabilityCore,
  trees: Trees | null,
  enemyCiv: string,
  age: number | null,
): Unit {
  const effAge = age ?? 4;
  if (!trees || !enemyCiv || ![1, 2, 3, 4].includes(effAge) || !validTreeCiv(trees, enemyCiv)) return row.unit;
  for (const member of [row.unit, ...row.members.filter((m) => m.id !== row.unit.id)]) {
    try {
      if (unitAvailable({ core, trees }, enemyCiv, member.id, effAge)) return member;
    } catch {
      /* 忽略异常成员，回落代表形态 */
    }
  }
  return row.unit;
}

function validTreeCiv(trees: Trees, civ: string): boolean {
  const raw = trees as unknown;
  if (!isRecord(raw) || !isRecord(raw.t) || !Array.isArray(raw.t[civ])) return false;
  const blocks = raw.t[civ] as unknown[];
  return (
    blocks.length > 0 &&
    blocks.some((b) => Array.isArray(b) && Array.isArray(b[3]) && b[3].length > 0) &&
    blocks.every(
      (b) =>
        Array.isArray(b) &&
        Array.isArray(b[3]) &&
        b[3].every(
          (c: unknown) =>
            Array.isArray(c) &&
            c.length >= 6 &&
            Number.isSafeInteger(c[0]) &&
            c[0] >= 0 &&
            c[0] <= 7 &&
            (c[2] === 'u' || c[2] === 't' || c[2] === 'b') &&
            Number.isSafeInteger(c[3]) &&
            (c[4] === 0 || c[4] === 1) &&
            (c[5] === null || Number.isSafeInteger(c[5])),
        ),
    )
  );
}

function parseCombatMap(
  entries: unknown[],
  problems: Set<string>,
  opts: { filterKeys?: ReadonlyMap<string, number>; skipZero?: boolean } = {},
): { map: Map<string, number>; malformed: boolean } {
  const counts = new Map<string, number>();
  const map = new Map<string, number>();
  let malformed = false;
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 2) {
      problems.add(INVALID_DATA);
      malformed = true;
      continue;
    }
    const [cat, val] = entry;
    if (isOrdinaryAttack(cat)) continue;
    if (!isCategory(cat)) {
      problems.add(UNKNOWN_CLASS);
      continue;
    }
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
    if (opts.filterKeys && !opts.filterKeys.has(cat)) continue;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      problems.add(INVALID_DATA);
      malformed = true;
      continue;
    }
    if (opts.skipZero && val === 0) continue;
    map.set(cat, val);
  }
  for (const [cat, count] of counts) {
    if (count > 1) {
      map.delete(cat);
      problems.add(INVALID_DATA);
      malformed = true;
    }
  }
  return { map, malformed };
}

const withState = (state: ReverseCounterState, groups: ReverseCounterGroup[], problems: Set<string>): ReverseCounterResult => ({
  state,
  groups,
  problems: [...problems],
});

/** Derives category-only reverse counters from the current catalogue; never totals per-hit damage. */
export function reverseCounters(
  target: Unit,
  units: readonly Unit[],
  core: AvailabilityCore,
  civNames: readonly string[],
  trees: Trees | null,
  filter: ReverseCounterFilter,
): ReverseCounterResult {
  const problems = new Set<string>();
  const hasFilter = !!filter.civ || filter.age !== null;
  if (filter.age !== null && ![1, 2, 3, 4].includes(filter.age)) return withState('unreadable', [], new Set([INVALID_DATA]));
  if (hasFilter && !trees) return withState('availability-unknown', [], new Set([UNKNOWN_AVAILABILITY]));
  if (!isRecord(target) || !Array.isArray(units) || !Array.isArray(target.armc)) return withState('unreadable', [], new Set([INVALID_DATA]));
  if (!hasValidCombatPairs(target as Unit)) problems.add(INVALID_DATA);

  const { map: armorValues, malformed: malformedArmor } = parseCombatMap(target.armc as unknown[], problems);
  if (!armorValues.size && malformedArmor) return withState('unreadable', [], problems);

  let eligibleCivs: string[] = [];
  if (hasFilter && trees) {
    if (filter.civ && !civNames.includes(filter.civ)) problems.add(UNKNOWN_AVAILABILITY);
    else
      eligibleCivs = (filter.civ ? [filter.civ] : [...civNames]).filter((c) => (validTreeCiv(trees, c) ? true : (problems.add(UNKNOWN_AVAILABILITY), false)));
    if (!eligibleCivs.length) return withState('availability-unknown', [], problems);
  }

  const byCategory = new Map<string, ReverseCounterUnit[]>();
  const armorObj = Object.fromEntries(armorValues);
  const candidates = units
    .filter((u) => !!u && typeof u === 'object')
    .slice()
    .sort((a, b) => safeId(a) - safeId(b));
  let parsedCount = 0;

  for (const cand of candidates) {
    if (
      !Number.isSafeInteger(cand.id) ||
      !Number.isSafeInteger(cand.b) ||
      typeof cand.zh !== 'string' ||
      typeof cand.en !== 'string' ||
      !Array.isArray(cand.atks) ||
      !Array.isArray(cand.civs) ||
      !cand.civs.every((c: unknown) => typeof c === 'string') ||
      !Number.isFinite(cand.age)
    ) {
      problems.add(INVALID_DATA);
      continue;
    }
    if (!hasValidCombatPairs(cand)) problems.add(INVALID_DATA);
    parsedCount++;
    const { map: attacks } = parseCombatMap(cand.atks as unknown[], problems, { filterKeys: armorValues, skipZero: true });
    if (!attacks.size) continue;
    if (hasFilter) {
      const actualUnit = core.unitById[cand.id];
      if (!actualUnit || !Array.isArray(actualUnit.civs)) {
        problems.add(INVALID_DATA);
        continue;
      }
      const checkAge = filter.age ?? 4;
      let available = false;
      try {
        available = eligibleCivs.some((civ) => unitAvailable({ core, trees: trees! }, civ, cand.id, checkAge));
      } catch {
        problems.add(UNKNOWN_AVAILABILITY);
      }
      if (!available) continue;
    }
    const rows = damageRows(Object.fromEntries(attacks), armorObj, { negativeAttack: true, missingArmor: 'skip' }).rows.filter((r) => r.damage > 0);
    if (!rows.length) continue;
    if (reverseCounterFormKey(cand, core.unitById) === null) problems.add(INVALID_DATA);
    for (const r of rows) {
      (byCategory.get(r.category) ?? (byCategory.set(r.category, []), byCategory.get(r.category)!)).push({
        unit: cand,
        members: [cand],
        attack: r.attack,
        armor: r.armor,
        damage: r.damage,
      });
    }
  }

  if (candidates.length && !parsedCount) return withState('unreadable', [], problems.size ? problems : new Set([INVALID_DATA]));

  const groups: ReverseCounterGroup[] = [...armorValues.entries()].map(([category, armor]) => ({
    category,
    armor,
    rows: foldMultiBuilding(
      byCategory.get(category) ?? [],
      (r) => r.unit,
      core.unitById,
      (bucket, members, rep) => ({
        ...bucket.find((r) => r.unit.id === rep.id)!,
        unit: rep,
        members,
      }),
    ),
  }));
  return withState(problems.size ? 'partial' : 'ready', groups, problems);
}

/** Returns a PK route only when both explicit sides are valid in the same directory/tree age. */
export function reverseCounterDuelHref(
  target: Unit,
  counter: Unit,
  core: AvailabilityCore,
  trees: Trees | null,
  targetCiv: string,
  counterCiv: string,
  age: number | null,
): string | null {
  if (!trees || !targetCiv || !counterCiv || age === null || ![1, 2, 3, 4].includes(age)) return null;
  if (!hasValidCombatPairs(target) || !hasValidCombatPairs(counter)) return null;
  if (!Array.isArray(target.civs) || !target.civs.includes(targetCiv) || !Array.isArray(counter.civs) || !counter.civs.includes(counterCiv)) return null;
  if (!validTreeCiv(trees, targetCiv) || !validTreeCiv(trees, counterCiv)) return null;
  try {
    if (!unitAvailable({ core, trees }, targetCiv, target.id, age) || !unitAvailable({ core, trees }, counterCiv, counter.id, age)) return null;
  } catch {
    return null;
  }
  const a = fmtSide({ uid: target.id, civ: targetCiv, age, ageSet: true, techs: [] });
  const b = fmtSide({ uid: counter.id, civ: counterCiv, age, ageSet: true, techs: [] });
  return `/duel?${new URLSearchParams({ a, b, m: '1' }).toString()}`;
}
