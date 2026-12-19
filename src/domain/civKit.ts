/**
 * 文明详情套件的装配。列出全部可用区域单位升级线，并客观区分哪些跟本文明加成或独特科技有关。
 */
import { regionalUnitLines } from './civUnits';
import { DAT } from './datEffects';
import { collapse, type Families } from './family';
import { buildLinker, linkify } from './linker';
import { uniqueBy } from './shared/rankViewHelpers';
import type { Civ, Tech, Unit } from './types';

const SPECIFIC_LINE_LIMIT = 3;

export interface KitUnitItem {
  u: Unit;
  upgrade?: Unit;
  upgradeLabel?: string;
}
export interface RegionalUnitLineItem {
  readonly root: Unit;
  readonly stages: readonly Unit[];
  readonly related: boolean;
}

export const kitUpgradeLabel = (base: Unit, upgrade: Unit | undefined, fam: Families): string | undefined =>
  !upgrade || upgrade.id === base.id ? undefined : fam.eliteOf[base.id]?.id === upgrade.id ? '含精锐' : `含${upgrade.zh}`;

export const civUniqueUnits = (civ: string, units: readonly Unit[], fam: Families) =>
  collapse(
    units.filter((u) => u.type === 'UniqueUnit' && u.civs.includes(civ)),
    fam,
  );

export const civUniqueUnitItems = (civ: string, units: readonly Unit[], fam: Families): KitUnitItem[] =>
  civUniqueUnits(civ, units, fam).map(({ u, elite }) => {
    const upgradeLabel = kitUpgradeLabel(u, elite, fam);
    return elite && upgradeLabel ? { u, upgrade: elite, upgradeLabel } : { u };
  });

export const civUniqueTechs = (civ: string, techs: readonly Tech[]): Tech[] =>
  techs.filter((t) => t.type === 'UniqueTech' && t.civs.includes(civ)).sort((a, b) => a.age - b.age || a.id - b.id);

export function relatedRegionalLines(civ: Civ, units: readonly Unit[], techs: readonly Tech[]): Unit[][] {
  const lines = regionalUnitLines(civ.en, units);
  if (!lines.length) return [];
  const byId = new Map(units.map((u) => [u.id, u]));
  const cited = textRegionalIds(civ, units, byId, techs);
  for (const ids of targetGroups(civ)) {
    const counted = countAvailable(ids, byId, civ.en);
    if (counted.lines > 0 && counted.lines <= SPECIFIC_LINE_LIMIT) for (const id of counted.regional) cited.add(id);
  }
  return lines.filter((line) => line.some((u) => cited.has(u.id)));
}

export function civRegionalUnitItems(civ: Civ, units: readonly Unit[], techs: readonly Tech[]): RegionalUnitLineItem[] {
  const lines = regionalUnitLines(civ.en, units);
  if (!lines.length) return [];
  const relatedRoots = new Set(
    relatedRegionalLines(civ, units, techs)
      .map((l) => l[0]?.id)
      .filter((id): id is number => id !== undefined),
  );
  return uniqueBy(
    lines.filter((l) => l[0] !== undefined),
    (l) => l[0]!.id,
  )
    .map((line) => ({ root: line[0]!, stages: uniqueBy(line, (s) => s.id), related: relatedRoots.has(line[0]!.id) }))
    .sort((a, b) => Number(b.related) - Number(a.related) || a.root.age - b.root.age || a.root.id - b.root.id);
}

function textRegionalIds(civ: Civ, units: readonly Unit[], byId: ReadonlyMap<number, Unit>, techs: readonly Tech[]): Set<number> {
  const linker = buildLinker([...units], [], []);
  const chunks = [civ.bon.join('\n'), civ.tb, civ.ct, civ.it];
  for (const text of [civ.ct, civ.it]) {
    const en = text.split('｜')[1];
    const tech = en ? techs.find((item) => item.en === en && item.civs.includes(civ.en)) : undefined;
    if (tech?.desc) chunks.push(tech.desc);
  }
  const ids = new Set<number>();
  for (const seg of linkify(chunks.join('\n'), linker)) {
    if (!seg.href?.startsWith('unit/')) continue;
    const unit = byId.get(Number(seg.href.slice('unit/'.length)));
    if (unit?.type === 'RegionalUnit' && unit.civs.includes(civ.en)) ids.add(unit.id);
  }
  return ids;
}

function targetGroups(civ: Civ): number[][] {
  const groups: number[][] = [];
  const extract = (rules: readonly { t: readonly number[] }[], eco: readonly { t?: readonly number[]; unit?: number | null }[]) => [
    ...rules.flatMap((r) => r.t),
    ...eco.flatMap((e) => [...(e.t ?? []), ...(typeof e.unit === 'number' ? [e.unit] : [])]),
  ];
  const entry = DAT.civs[civ.en];
  if (entry) {
    const byIdx = new Map<string, number[]>();
    for (const bonus of entry.bonus) {
      const key = String(bonus.idx);
      (byIdx.get(key) ?? (byIdx.set(key, []), byIdx.get(key)!)).push(...extract(bonus.rules, bonus.eco));
    }
    groups.push(...byIdx.values());
    const team = extract(entry.team.rules, entry.team.eco);
    if (team.length) groups.push(team);
  }
  for (const discount of DAT.costDiscounts[civ.en] ?? []) {
    const ids = discount.groups.flatMap((g) => g.units);
    if (ids.length) groups.push(ids);
  }
  for (const text of [civ.ct, civ.it]) {
    const en = text.split('｜')[1];
    const ids = (en ? DAT.techs[en]?.rules.flatMap((r) => r.t) : undefined) ?? [];
    if (ids.length) groups.push(ids);
  }
  return groups;
}

function countAvailable(ids: readonly number[], byId: ReadonlyMap<number, Unit>, civ: string) {
  const available = uniqueBy(ids, (id) => id)
    .map((id) => byId.get(id))
    .filter((u): u is Unit => Boolean(u && u.civs.includes(civ)));
  const have = new Set(available.map((u) => u.id));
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
  return { lines: roots.size, regional: available.filter((u) => u.type === 'RegionalUnit').map((u) => u.id) };
}
