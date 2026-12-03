import { buildReverseCounterCatalogMeta } from './reverseCounters';
import { unitAvailable } from './unitAvailability';
import { upgradeLine } from './units';
import { simulate, type SimContext } from './simulator';
import { buildDuelHref } from './dashboardCombatBreakpoints';
import type { Trees, Unit } from './types';

const EXCLUDED_COUNTER_CATEGORIES = new Set([
  '近战',
  '穿刺',
  '标准建筑',
  '所有建筑',
  '石质防御',
  '城堡',
  '城墙/城门',
  '树木',
  '船只',
  '喷火船',
  '远程战船',
  '重型战舰',
  '渔船',
  '掠食动物',
]);

const PREFERRED_TARGETS: Readonly<Record<string, number>> = Object.freeze({
  攻城武器: 1258,
  重型攻城武器: 1704,
  战象: 1132,
  骑兵: 38,
  骆驼: 329,
  僧侣: 125,
});

export interface HighCounterCombatInput {
  readonly ctx: SimContext;
  readonly units: readonly Unit[];
  readonly unitById: Readonly<Record<number, Unit>>;
  readonly trees: Trees;
}

export interface HighCounterEntry {
  readonly key: string;
  readonly unit: Unit;
  readonly rootId: number;
  readonly rootZh: string;
  readonly category: string;
  readonly bonus: number;
  readonly baseAtk: number;
  readonly ratio: number;
  readonly age: number;
  readonly attackerCiv: string;
  readonly targetUnit: Unit;
  readonly lineMemberCount: number;
  readonly targetCiv: string;
  readonly duelHref: string;
  readonly unitHref: string;
}

export interface HighCounterGroup {
  readonly key: string;
  readonly rootId: number;
  readonly rootZh: string;
  readonly category: string;
  readonly peak: HighCounterEntry;
  readonly members: readonly HighCounterEntry[];
  readonly ratio: number;
}

export interface HighCounterCatalog {
  readonly entryCount: number;
  readonly groupCount: number;
  readonly groups: readonly HighCounterGroup[];
}

export interface NegativeArmorUnitRow {
  readonly unit: Unit;
  readonly category: string;
  readonly value: number;
  readonly ma: number;
  readonly pa: number;
  readonly unitHref: string;
}

export interface NegativeArmorCategoryGroup {
  readonly category: string;
  readonly rows: readonly NegativeArmorUnitRow[];
}

export interface NegativeArmorCatalog {
  readonly meleeRows: readonly NegativeArmorUnitRow[];
  readonly meleeCount: number;
  readonly allCount: number;
  readonly categoryGroups: readonly NegativeArmorCategoryGroup[];
}

function pickTargetForCategory(category: string, canonical: readonly Unit[], unitById: Readonly<Record<number, Unit>>): Unit {
  const preferredId = PREFERRED_TARGETS[category];
  if (preferredId !== undefined) {
    const preferred = unitById[preferredId];
    if (preferred && preferred.civs.length > 0 && preferred.armc.some(([cat, armor]) => cat === category && armor <= 0)) return preferred;
  }
  const candidate =
    canonical.find((unit) => unit.civs.length > 0 && unit.armc.some(([cat, armor]) => cat === category && armor <= 0)) ??
    canonical.find((unit) => unit.civs.length > 0 && unit.armc.some(([cat]) => cat === category));
  if (!candidate) throw new Error(`No category target for ${category}`);
  return candidate;
}

function pickNeutralCivAndAge(input: HighCounterCombatInput, unit: Unit, minAge: number): { civ: string; age: number } {
  const availabilityCore = { core: { unitById: input.unitById }, trees: input.trees };
  for (let age = Math.max(minAge, unit.age); age <= 4; age++) {
    for (const civ of unit.civs) {
      if (!unitAvailable(availabilityCore, civ, unit.id, age)) continue;
      const stats = simulate(input.ctx, unit, civ, age, new Set(), new Set());
      if (stats.bdr === 0 && stats.ma === unit.ma && stats.pa === unit.pa) return { civ, age };
    }
  }
  for (const civ of unit.civs) {
    if (unitAvailable(availabilityCore, civ, unit.id, 4)) return { civ, age: 4 };
  }
  return { civ: unit.civs[0] ?? '', age: Math.max(minAge, unit.age) };
}

export function computeHighMultiplierCounters(input: HighCounterCombatInput): HighCounterCatalog {
  const meta = buildReverseCounterCatalogMeta(input.units, input.unitById);
  const entries: HighCounterEntry[] = [];
  for (const unit of meta.canonicalUnits) {
    if (!(unit.atk > 0)) continue;
    const line = upgradeLine(unit, input.units as Unit[], input.unitById as Record<number, Unit>);
    const root = line[0] ?? unit;
    for (const [category, bonus] of unit.atks) {
      if (EXCLUDED_COUNTER_CATEGORIES.has(category) || !(bonus > 0)) continue;
      const ratio = bonus / unit.atk;
      if (ratio < 2.0 - 1e-12) continue;
      const targetUnit = pickTargetForCategory(category, meta.canonicalUnits, input.unitById);
      const firstAge = Math.max(unit.age, targetUnit.age);
      const attackerPick = pickNeutralCivAndAge(input, unit, firstAge);
      const targetPick = pickNeutralCivAndAge(input, targetUnit, attackerPick.age);
      const age = Math.max(attackerPick.age, targetPick.age);
      const a = { uid: unit.id, civ: attackerPick.civ, age, ageSet: true, techs: [] as number[] };
      const b = { uid: targetUnit.id, civ: targetPick.civ, age, ageSet: true, techs: [] as number[] };
      const canonicalRootId = meta.canonicalIdByUnitId.get(root.id) ?? root.id;
      entries.push({
        key: `${canonicalRootId}:${category}:${unit.id}`,
        unit,
        rootId: canonicalRootId,
        rootZh: root.zh,
        category,
        bonus,
        baseAtk: unit.atk,
        ratio,
        age,
        attackerCiv: attackerPick.civ,
        targetUnit,
        lineMemberCount: 1,
        targetCiv: targetPick.civ,
        duelHref: buildDuelHref(a, b, '1'),
        unitHref: `/unit/${unit.id}`,
      });
    }
  }
  const byGroup = new Map<string, HighCounterEntry[]>();
  for (const entry of entries) {
    const key = `${entry.rootId}:${entry.category}`;
    const list = byGroup.get(key) ?? [];
    list.push(entry);
    byGroup.set(key, list);
  }
  const groups = [...byGroup.entries()].map(([key, items]) => {
    items.sort((a, b) => b.ratio - a.ratio || b.bonus - a.bonus || a.unit.id - b.unit.id);
    const members = items.map((item) => ({ ...item, lineMemberCount: items.length }));
    const peak = members[0]!;
    return { key, rootId: peak.rootId, rootZh: peak.rootZh, category: peak.category, peak, members, ratio: peak.ratio };
  });
  groups.sort((a, b) => b.ratio - a.ratio || b.peak.bonus - a.peak.bonus || a.rootId - b.rootId || a.category.localeCompare(b.category, 'zh-Hans-CN'));
  return { entryCount: entries.length, groupCount: groups.length, groups };
}

function negativeRows(units: readonly Unit[], predicate: (category: string, value: number) => boolean): NegativeArmorUnitRow[] {
  const rows: NegativeArmorUnitRow[] = [];
  const seen = new Set<string>();
  for (const unit of units) {
    for (const [category, value] of [...unit.arms, ...unit.armc]) {
      if (!predicate(category, value)) continue;
      const key = `${unit.id}:${category}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ unit, category, value, ma: unit.ma, pa: unit.pa, unitHref: `/unit/${unit.id}` });
    }
  }
  rows.sort((a, b) => a.category.localeCompare(b.category, 'zh-Hans-CN') || a.value - b.value || a.unit.id - b.unit.id);
  return rows;
}

export function computeNegativeArmorUnits(canonicalUnits: readonly Unit[]): NegativeArmorCatalog {
  const meleeRows = negativeRows(canonicalUnits, (category, value) => category === '近战' && value < 0);
  const allRows = negativeRows(canonicalUnits, (_category, value) => value < 0);
  const byCategory = new Map<string, NegativeArmorUnitRow[]>();
  for (const row of allRows) {
    const list = byCategory.get(row.category) ?? [];
    list.push(row);
    byCategory.set(row.category, list);
  }
  const preferred = ['近战', '骑乘减伤', '骑射手'];
  const categories = [...byCategory.keys()].sort((a, b) => {
    const ai = preferred.indexOf(a);
    const bi = preferred.indexOf(b);
    if (ai >= 0 || bi >= 0) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    return a.localeCompare(b, 'zh-Hans-CN');
  });
  return {
    meleeRows,
    meleeCount: meleeRows.length,
    allCount: allRows.length,
    categoryGroups: categories.map((category) => ({ category, rows: byCategory.get(category) ?? [] })),
  };
}
