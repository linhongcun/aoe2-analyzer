/**
 * 科技详情的呈现单位：一条源码规则（或一条组合触发）对应一条摘要。
 * 不改 TECH_EFFECTS / BUILDING_EFFECTS / GENERIC_FX，也不改 techAffects 的模拟器分组。
 */
import { effectParts, unitGroup, type EffectPart } from './affects';
import { BUILDING_EFFECTS, GENERIC_FX, TECH_EFFECTS } from './effects';
import { groupLines, type Families, type LineEntry } from './family';
import type { Building, Effect, Tech, Unit } from './types';

export type TechTypeKind = 'research' | 'unique' | 'regional' | 'unknown';
export interface TechEffectEntry {
  id: string;
  kind: 'base' | 'combo';
  req: readonly string[];
  parts: EffectPart[];
  units: Unit[];
  buildings: Building[];
  rofVs?: readonly number[];
}
export interface TechBrowseGroup {
  name: string;
  lines: LineEntry[];
}
export type TechCivFilterKind = 'all' | 'unknown' | 'unavailable' | 'pending' | 'empty' | 'narrowed';
export interface TechCivFilter {
  kind: TechCivFilterKind;
  entries: TechEffectEntry[];
}

const TECH_TYPE_MAP: Record<string, { kind: TechTypeKind; label: string }> = {
  Research: { kind: 'research', label: '通用科技' },
  UniqueTech: { kind: 'unique', label: '独特科技' },
  RegionalTech: { kind: 'regional', label: '区域科技' },
};

/** 目录 type 的显式映射。缺失或其它值不当成通用科技。 */
export const techTypeMark = (type: string | null | undefined): { kind: TechTypeKind; label: string } =>
  (type && TECH_TYPE_MAP[type]) || { kind: 'unknown', label: '类型未标注' };

/** 「生命值 +20」读成「+20 生命值」。带空格的加成句保持原文，避免拆错对象。 */
export function leadEffectText(text: string): string {
  const matched = text.match(/^(\S+) ([+-]\d+(?:\.\d+)?%?)$/);
  return matched ? `${matched[2]} ${matched[1]}` : text;
}

export const effectClause = (parts: readonly EffectPart[], mapText: (text: string) => string = (t) => t): string =>
  parts.map((part) => leadEffectText(mapText(part.text))).join('，');

export const effectSummary = (parts: readonly EffectPart[], mapText: (text: string) => string = (t) => t): string =>
  `${effectClause(parts, mapText)}（作用于下方完整名单）`;

const partsFor = (techId: number, fx: readonly Effect[]): EffectPart[] =>
  techId === 437
    ? fx.map((e) => (e.s === 'rof' ? { icon: 'rof', text: `攻击间隔约 ×${Number((1 / (1 + e.v)).toFixed(5))}` } : effectParts([e])[0]!))
    : effectParts(fx);

const rofValues = (techId: number, fx: readonly Effect[]): number[] | undefined =>
  techId === 437 ? fx.flatMap((e) => (e.s === 'rof' ? [e.v] : [])) : undefined;

export const thumbRingSourceSentence = (patch: string | number): string =>
  `不同作用范围的间隔系数分开列出。攻击间隔 = 原间隔 / (1+v)。来源：effects.json / Thumb Ring / s:rof；v保留原始值，倍率为近似展示；DE ${patch}。`;

/** 按源码规则逐条收集。相同数值的另一条规则或另一组 req 不并入。 */
export function techEffectEntries(tech: Tech, units: readonly Unit[], buildings: readonly Building[]): TechEffectEntry[] {
  const out: TechEffectEntry[] = [];
  const push = (id: string, kind: 'base' | 'combo', req: readonly string[], fx: readonly Effect[], u: Unit[], b: Building[]) => {
    const parts = partsFor(tech.id, fx);
    if (parts.length && (u.length || b.length)) out.push({ id, kind, req, parts, units: u, buildings: b, rofVs: rofValues(tech.id, fx) });
  };
  (TECH_EFFECTS[tech.en] ?? []).forEach(([pred, fx], i) => push(`unit-${i}`, 'base', [], fx, units.filter(pred), []));
  (BUILDING_EFFECTS[tech.en] ?? []).forEach(([pred, fx], i) => push(`building-${i}`, 'base', [], fx, [], buildings.filter(pred)));
  GENERIC_FX.forEach((item, i) => {
    if (!item.req.length || !item.req.includes(tech.en)) return;
    push(`combo-${i}`, 'combo', [...item.req], item.fx, item.b ? [] : units.filter(item.pred), item.b ? buildings.filter(item.pred) : []);
  });
  return out;
}

const BROWSE_ORDER = ['步兵', '骑兵', '弓兵', '攻城', '船只', '其他'] as const;

/** 查阅分组。它不是另一套效果，也不把一条规则拆成多张效果卡。 */
export function browseAffected(
  units: readonly Unit[],
  buildings: readonly Building[],
  all: Unit[],
  byId: Record<number, Unit>,
  fam: Families,
): { groups: TechBrowseGroup[]; buildings: Building[] } {
  const buckets = new Map<string, Unit[]>();
  for (const unit of units) {
    const name = unitGroup(unit);
    (buckets.get(name) ?? (buckets.set(name, []), buckets.get(name)!)).push(unit);
  }
  return {
    groups: BROWSE_ORDER.flatMap((name) => {
      const list = buckets.get(name);
      return list?.length ? [{ name, lines: groupLines(list, all, byId, fam) }] : [];
    }),
    buildings: [...buildings],
  };
}

export const browseGroupCount = (view: { groups: readonly { lines: readonly unknown[] }[]; buildings: readonly unknown[] }): number =>
  view.groups.reduce((sum, group) => sum + group.lines.length, 0) + view.buildings.length;

export const listedGroupCount = (entries: readonly TechEffectEntry[], all: Unit[], byId: Record<number, Unit>, fam: Families): number =>
  entries.reduce((sum, entry) => sum + browseGroupCount(browseAffected(entry.units, entry.buildings, all, byId, fam)), 0);

/** 筛选只决定名单。空选择才是全量；未知、无法研究和没有对象都不退回全量。 */
export function applyTechCivFilter(
  selected: string,
  techCivs: readonly string[],
  knownCivs: readonly string[],
  entries: readonly TechEffectEntry[],
  status: Record<string, number> | null,
): TechCivFilter {
  if (!selected) return { kind: 'all', entries: [...entries] };
  if (!knownCivs.includes(selected)) return { kind: 'unknown', entries: [] };
  if (!techCivs.includes(selected)) return { kind: 'unavailable', entries: [] };
  if (!status) return { kind: 'pending', entries: [] };
  const narrowed = entries
    .map((entry) => ({
      ...entry,
      units: entry.units.filter((u) => status['u' + u.id] === 1 || u.civs.includes(selected)),
      buildings: entry.buildings.filter((b) => b.civs.includes(selected)),
    }))
    .filter((entry) => entry.units.length + entry.buildings.length > 0);
  return narrowed.length ? { kind: 'narrowed', entries: narrowed } : { kind: 'empty', entries: [] };
}
