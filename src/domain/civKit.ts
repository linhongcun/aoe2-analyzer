/**
 * 文明详情套件的装配。列出全部可用区域单位升级线，并客观区分哪些跟本文明加成或独特科技有关。
 * 不改效果、费用或模拟；关联识别失败时只去掉轻标记，绝不隐藏可用升级线。
 */
import { DAT } from './datEffects';
import { regionalUnitLines } from './civUnits';
import { collapse, type Families } from './family';
import { buildLinker, linkify } from './linker';
import type { Civ, Tech, Unit } from './types';

/** 一份目标里，本文明可用单位的升级线多过这个数，就当成整类效果，不拿来点名区域单位。 */
const SPECIFIC_LINE_LIMIT = 3;

export interface KitUnitItem {
  u: Unit;
  upgrade?: Unit;
  upgradeLabel?: string;
}

/** 仅当终阶是起始单位的直接精锐配对（Elite ...）时显示「含精锐」，其余非精锐或多阶终阶显示真实形态名。 */
export function kitUpgradeLabel(base: Unit, upgrade: Unit | undefined, fam: Families): string | undefined {
  if (!upgrade || upgrade.id === base.id) return undefined;
  return fam.eliteOf[base.id]?.id === upgrade.id ? '含精锐' : `含${upgrade.zh}`;
}

export function civUniqueUnits(civ: string, units: readonly Unit[], fam: Families) {
  return collapse(
    units.filter((unit) => unit.type === 'UniqueUnit' && unit.civs.includes(civ)),
    fam,
  );
}

export function civUniqueUnitItems(civ: string, units: readonly Unit[], fam: Families): KitUnitItem[] {
  return civUniqueUnits(civ, units, fam).map(({ u, elite }) => {
    const upgradeLabel = kitUpgradeLabel(u, elite, fam);
    return elite && upgradeLabel ? { u, upgrade: elite, upgradeLabel } : { u };
  });
}

export function civUniqueTechs(civ: string, techs: readonly Tech[]): Tech[] {
  return techs.filter((tech) => tech.type === 'UniqueTech' && tech.civs.includes(civ)).sort((a, b) => a.age - b.age || a.id - b.id);
}

/** 与本文明加成或独特科技有关的区域单位线。没有则空数组。 */
export function relatedRegionalLines(civ: Civ, units: readonly Unit[], techs: readonly Tech[]): Unit[][] {
  const lines = regionalUnitLines(civ.en, units);
  if (!lines.length) return [];
  const cited = textRegionalIds(civ, units, techs);
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  for (const ids of targetGroups(civ)) {
    const counted = countAvailable(ids, byId, civ.en);
    if (counted.lines > 0 && counted.lines <= SPECIFIC_LINE_LIMIT) {
      for (const id of counted.regional) cited.add(id);
    }
  }
  return lines.filter((line) => line.some((unit) => cited.has(unit.id)));
}

export interface RegionalUnitLineItem {
  readonly root: Unit;
  readonly stages: readonly Unit[];
  readonly related: boolean;
}

/** 本文明全部可用区域单位升级线（与科技树可用性一致），按加成/独科关联优先、首阶时代升序、首阶 ID 升序排列。 */
export function civRegionalUnitItems(civ: Civ, units: readonly Unit[], techs: readonly Tech[]): RegionalUnitLineItem[] {
  const lines = regionalUnitLines(civ.en, units);
  if (!lines.length) return [];
  const relatedRoots = new Set<number>();
  for (const line of relatedRegionalLines(civ, units, techs)) {
    const root = line[0];
    if (root) relatedRoots.add(root.id);
  }
  const seenRoots = new Set<number>();
  const items: RegionalUnitLineItem[] = [];
  for (const line of lines) {
    const root = line[0];
    if (!root || seenRoots.has(root.id)) continue;
    seenRoots.add(root.id);
    const seenStage = new Set<number>();
    const stages = line.filter((stage) => {
      if (seenStage.has(stage.id)) return false;
      seenStage.add(stage.id);
      return true;
    });
    items.push({ root, stages, related: relatedRoots.has(root.id) });
  }
  return items.sort((a, b) => Number(b.related) - Number(a.related) || a.root.age - b.root.age || a.root.id - b.root.id);
}

function textRegionalIds(civ: Civ, units: readonly Unit[], techs: readonly Tech[]): Set<number> {
  const linker = buildLinker([...units], [], []);
  const chunks = [civ.bon.join('\n'), civ.tb, civ.ct, civ.it];
  for (const text of [civ.ct, civ.it]) {
    const en = text.split('｜')[1];
    if (!en) continue;
    const tech = techs.find((item) => item.en === en && item.civs.includes(civ.en));
    if (tech?.desc) chunks.push(tech.desc);
  }
  const ids = new Set<number>();
  for (const segment of linkify(chunks.join('\n'), linker)) {
    if (!segment.href?.startsWith('unit/')) continue;
    const id = Number(segment.href.slice('unit/'.length));
    const unit = byIdOf(units, id);
    if (unit?.type === 'RegionalUnit' && unit.civs.includes(civ.en)) ids.add(unit.id);
  }
  return ids;
}

function byIdOf(units: readonly Unit[], id: number): Unit | undefined {
  return units.find((unit) => unit.id === id);
}

function targetGroups(civ: Civ): number[][] {
  const groups: number[][] = [];
  const entry = DAT.civs[civ.en];
  if (entry) {
    const byIdx = new Map<string, number[]>();
    for (const bonus of entry.bonus) {
      const key = String(bonus.idx);
      const ids = byIdx.get(key) ?? [];
      for (const rule of bonus.rules) ids.push(...rule.t);
      for (const eco of bonus.eco) {
        if (eco.t) ids.push(...eco.t);
        if (typeof eco.unit === 'number') ids.push(eco.unit);
      }
      byIdx.set(key, ids);
    }
    groups.push(...byIdx.values());
    const team: number[] = [];
    for (const rule of entry.team.rules) team.push(...rule.t);
    for (const eco of entry.team.eco) {
      if (eco.t) team.push(...eco.t);
      if (typeof eco.unit === 'number') team.push(eco.unit);
    }
    if (team.length) groups.push(team);
  }
  for (const discount of DAT.costDiscounts[civ.en] ?? []) {
    const ids = discount.groups.flatMap((group) => group.units);
    if (ids.length) groups.push(ids);
  }
  for (const text of [civ.ct, civ.it]) {
    const en = text.split('｜')[1];
    const tech = en ? DAT.techs[en] : undefined;
    if (!tech) continue;
    const ids = tech.rules.flatMap((rule) => rule.t);
    if (ids.length) groups.push(ids);
  }
  return groups;
}

function countAvailable(ids: readonly number[], byId: ReadonlyMap<number, Unit>, civ: string) {
  const available: Unit[] = [];
  const seen = new Set<number>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    const unit = byId.get(id);
    if (!unit || !unit.civs.includes(civ)) continue;
    seen.add(id);
    available.push(unit);
  }
  const have = new Set(available.map((unit) => unit.id));
  const roots = new Set<number>();
  for (const unit of available) {
    let root = unit;
    const walked = new Set<number>([unit.id]);
    while (root.from_ != null && have.has(root.from_) && !walked.has(root.from_)) {
      const next = byId.get(root.from_);
      if (!next) break;
      walked.add(next.id);
      root = next;
    }
    roots.add(root.id);
  }
  return {
    lines: roots.size,
    regional: available.filter((unit) => unit.type === 'RegionalUnit').map((unit) => unit.id),
  };
}
