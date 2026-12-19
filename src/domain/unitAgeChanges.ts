/** 单位详情「升时代自动变化」领域计算（纯函数、零 React 依赖、零单位 ID 白名单）。 */
import { ECO } from '../data/eco';
import { trainingUnitAge } from './availabilityAge';
import { DAT, toEffects, type DatFx, type DatGeneric } from './datEffects';
import { GENERAL_GARRISON_DATA } from './garrisonGeneral';
import { formatHp } from './hpFormat';
import { fmtTrim } from './shared/formatNumbers';
import { applyEffects, baseStats } from './simulator';
import type { StatSet, Unit } from './types';

type ScalarAutoStatKey = 'hp' | 'atk' | 'ma' | 'pa' | 'los' | 'spd' | 'gar' | 'bt';
type AutoStatKey = ScalarAutoStatKey | `bonus:${string}`;
type TriggerAge = 2 | 3 | 4;

interface AgeDeltaSource {
  age: TriggerAge;
  delta: number;
}
export interface UnitAgeChangeRow {
  key: AutoStatKey;
  label: string;
  before: number;
  after: number;
  delta: number;
  sources?: AgeDeltaSource[];
}
interface UnitAgeUpgradeStage {
  age: number;
  fromAge: number;
  rows: UnitAgeChangeRow[];
}
interface UnitAgeChangesReady {
  state: 'ready';
  earliestAge: number;
  layout: 'compact' | 'cards';
  activeRows: UnitAgeChangeRow[];
  upgradeStages: UnitAgeUpgradeStage[];
}
type UnitAgeChangesResult = UnitAgeChangesReady | { state: 'pending' } | null;

export interface UnitAgeChangesDeps {
  generic?: readonly DatGeneric[];
  ecoUnits?: Readonly<Record<string, { trainTime: number; timeAt?: Readonly<Record<string, number>> }>>;
  garrisonCivs?: Readonly<Record<string, { startingScoutId?: number }>>;
}

const VALID_TRIGGER_AGES = new Set([2, 3, 4]);
const VALID_APPEAR_AGES = new Set([1, 2, 3, 4]);
const VALID_OPS = new Set(['add', 'mul', 'set']);
const VALID_BONUS_OPS = new Set(['add', 'mul']);
const EPSILON = 1e-9;

const SCALAR_META: Readonly<Record<ScalarAutoStatKey, readonly [string, number]>> = {
  hp: ['生命值', 0],
  atk: ['攻击', 1],
  ma: ['近战护甲', 2],
  pa: ['穿刺护甲', 3],
  los: ['视野', 5],
  spd: ['移动速度', 6],
  gar: ['载量', 7],
  bt: ['训练时间', 8],
};

const statRank = (key: AutoStatKey) => (key.startsWith('bonus:') ? 4 : SCALAR_META[key as ScalarAutoStatKey][1]);
const compareStatKeys = (a: AutoStatKey, b: AutoStatKey) => statRank(a) - statRank(b) || (a < b ? -1 : a > b ? 1 : 0);
const statLabel = (key: AutoStatKey) => (key.startsWith('bonus:') ? `对${key.slice(6)}加成` : SCALAR_META[key as ScalarAutoStatKey][0]);
const fxKey = (fx: DatFx): AutoStatKey | null =>
  fx.s === 'bonus'
    ? typeof fx.vs === 'string' && fx.vs.length
      ? `bonus:${fx.vs}`
      : null
    : Object.hasOwn(SCALAR_META, fx.s)
      ? (fx.s as ScalarAutoStatKey)
      : null;
const cloneStatSet = (s: StatSet): StatSet => ({ ...s, bonus: { ...s.bonus }, armc: { ...s.armc } });
const readStat = (s: StatSet, key: AutoStatKey): number => (key.startsWith('bonus:') ? (s.bonus[key.slice(6)] ?? 0) : s[key as ScalarAutoStatKey]);

function validRawFx(fx: DatFx): boolean {
  if (!Number.isFinite(fx.v) || !fxKey(fx)) return false;
  const op = fx.op ?? 'add';
  if (fx.s === 'bonus') return VALID_BONUS_OPS.has(op);
  return VALID_OPS.has(op) && !(fx.s === 'bt' && (op === 'mul' || op === 'set') && fx.v <= 0);
}

/** 统一数值展示格式（hp 复用两位舍入，bt 带「 秒」单位）。 */
export const formatAutoStatValue = (value: number, key: AutoStatKey): string =>
  `${key === 'hp' ? formatHp(value) : fmtTrim(value, 3)}${key === 'bt' ? ' 秒' : ''}`;

/** 统一增量展示格式（含 +/- 号与单位后缀，供升时代增量列、出现时已生效来源与紧凑横条共用）。 */
export const formatAutoStatDelta = (delta: number, key: AutoStatKey): string => `${delta > 0 ? '+' : '-'}${formatAutoStatValue(Math.abs(delta), key)}`;

export function entryMatchesCiv(entry: DatGeneric, unit: Pick<Unit, 'civs'>, civ?: string): boolean {
  if (!entry.civs?.length) return true;
  return civ ? entry.civs.includes(civ) : unit.civs.length > 0 && unit.civs.every((c) => entry.civs!.includes(c));
}

export function earliestUnitAge(
  unit: Pick<Unit, 'id' | 'age'>,
  civ?: string,
  garrisonCivs: Readonly<Record<string, { startingScoutId?: number }>> = GENERAL_GARRISON_DATA.civs,
): number {
  if (civ) return Object.hasOwn(garrisonCivs, civ) && garrisonCivs[civ]?.startingScoutId === unit.id ? 1 : trainingUnitAge(civ, unit.id, unit.age);
  return Object.values(garrisonCivs).some((e) => e.startingScoutId === unit.id) ? 1 : trainingUnitAge('', unit.id, unit.age);
}

export function unitAgeChanges(unit: Unit, civ?: string, deps: UnitAgeChangesDeps = {}): UnitAgeChangesResult {
  const source = deps.generic ?? DAT.generic;
  const ecoUnits = deps.ecoUnits ?? ECO.units;
  const garrisonCivs = deps.garrisonCivs ?? GENERAL_GARRISON_DATA.civs;
  if (civ && !unit.civs.includes(civ) && !(Object.hasOwn(garrisonCivs, civ) && garrisonCivs[civ]?.startingScoutId === unit.id)) return null;

  const matchedEntries = source.filter(
    (e) => e.req.length === 0 && !e.any && entryMatchesCiv(e, unit, civ) && e.rules.some((r) => !r.b && r.t.includes(unit.id)),
  );
  if (!matchedEntries.length) return null;

  const byAge = new Map<number, DatFx[]>();
  const allTouchedKeys = new Set<AutoStatKey>();
  let totalRawFx = 0;
  for (const entry of matchedEntries) {
    if (!VALID_TRIGGER_AGES.has(entry.age)) return { state: 'pending' };
    for (const rule of entry.rules) {
      if (rule.b || !rule.t.includes(unit.id)) continue;
      for (const fx of rule.fx) {
        totalRawFx++;
        const key = validRawFx(fx) ? fxKey(fx) : null;
        if (!key) return { state: 'pending' };
        allTouchedKeys.add(key);
        (byAge.get(entry.age) ?? (byAge.set(entry.age, []), byAge.get(entry.age)!)).push(fx);
      }
    }
  }
  if (!totalRawFx) return null;

  const earliestAge = earliestUnitAge(unit, civ, garrisonCivs);
  if (!VALID_APPEAR_AGES.has(earliestAge)) return { state: 'pending' };

  const cur = baseStats(unit);
  if (allTouchedKeys.has('gar')) {
    if (typeof unit.garrisonCapacity !== 'number' || !Number.isSafeInteger(unit.garrisonCapacity) || unit.garrisonCapacity < 0) return { state: 'pending' };
    cur.gar = unit.garrisonCapacity;
  }
  if (allTouchedKeys.has('bt')) {
    const ecoUnit = Object.hasOwn(ecoUnits, String(unit.id)) ? ecoUnits[String(unit.id)] : undefined;
    const baseBt = ecoUnit?.timeAt && Object.hasOwn(ecoUnit.timeAt, String(unit.b)) ? ecoUnit.timeAt[String(unit.b)] : (ecoUnit?.trainTime ?? unit.tt);
    if (typeof baseBt !== 'number' || !Number.isFinite(baseBt) || baseBt <= 0) return { state: 'pending' };
    cur.bt = baseBt;
  }
  for (const key of allTouchedKeys) {
    if (key.startsWith('bonus:') && unit.atks.some(([cls, val]) => cls === key.slice(6) && !Number.isFinite(val))) return { state: 'pending' };
    if (!Number.isFinite(readStat(cur, key))) return { state: 'pending' };
  }

  const catalogBase = cloneStatSet(cur);
  const activeContribs = new Map<AutoStatKey, AgeDeltaSource[]>();
  let activeEndState: StatSet | null = null;
  const upgradeStages: UnitAgeUpgradeStage[] = [];

  for (const age of [2, 3, 4] as const) {
    const rawList = byAge.get(age);
    if (!rawList?.length) continue;
    const before = cloneStatSet(cur);
    const effects = toEffects(rawList);
    if (effects.length !== rawList.length) return { state: 'pending' };
    applyEffects(cur, effects);

    const touchedInAge = new Set(rawList.map(fxKey).filter((k): k is AutoStatKey => k !== null));
    const stageRows: UnitAgeChangeRow[] = [];
    for (const key of touchedInAge) {
      const beforeVal = readStat(before, key);
      const afterVal = readStat(cur, key);
      if (!Number.isFinite(beforeVal) || !Number.isFinite(afterVal) || (key === 'bt' && afterVal <= 0)) return { state: 'pending' };
      const delta = afterVal - beforeVal;
      if (Math.abs(delta) <= EPSILON) continue;
      if (age <= earliestAge) (activeContribs.get(key) ?? (activeContribs.set(key, []), activeContribs.get(key)!)).push({ age, delta });
      else stageRows.push({ key, label: statLabel(key), before: beforeVal, after: afterVal, delta });
    }
    if (age <= earliestAge) activeEndState = cloneStatSet(cur);
    else if (stageRows.length) upgradeStages.push({ age, fromAge: age - 1, rows: stageRows.sort((a, b) => compareStatKeys(a.key, b.key)) });
  }

  const activeRows: UnitAgeChangeRow[] = [];
  if (activeContribs.size && activeEndState) {
    for (const [key, sources] of activeContribs) {
      const beforeVal = readStat(catalogBase, key);
      const afterVal = readStat(activeEndState, key);
      if (!Number.isFinite(beforeVal) || !Number.isFinite(afterVal) || (key === 'bt' && afterVal <= 0)) return { state: 'pending' };
      const delta = afterVal - beforeVal;
      if (Math.abs(delta) > EPSILON) activeRows.push({ key, label: statLabel(key), before: beforeVal, after: afterVal, delta, sources });
    }
    activeRows.sort((a, b) => compareStatKeys(a.key, b.key));
  }

  const totalRows = activeRows.length + upgradeStages.reduce((sum, s) => sum + s.rows.length, 0);
  return totalRows ? { state: 'ready', earliestAge, layout: totalRows === 1 ? 'compact' : 'cards', activeRows, upgradeStages } : null;
}
