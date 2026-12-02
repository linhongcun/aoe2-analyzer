/**
 * 建筑详情的视图口径。
 * 只决定地址、名单和入口怎么呈现；不重算施工、驻军或科技效果。
 */
import { buildingMark } from './civBuildings';
import { DEFAULT_CONSTRUCTION, encodeConstruction } from './construction';
import type { AppliedLine } from './costDiscount';
import { collapse, type Families, type FamilyEntry } from './family';
import { hasGarrisonHealing } from './garrisonHealingData';
import { norm, pyMatch } from './search';
import { diffEntityCost, type CostDelta } from './simEffectiveCost';
import type { Cost, Unit } from './types';
import { UNIT_COST_RESOURCES, unitCost } from './unitCost';

export type BuildingAnchor = 'prod' | 'tech' | 'civs' | 'history';
export type BuildingSurface = 'overview' | 'sim' | 'garrison';

/** 只有名单里的文明算选中。缺失或无效都不回退到第一位。 */
export function buildingCiv(civ: string | null, owners: readonly string[]): string | null {
  return civ && owners.includes(civ) ? civ : null;
}

/**
 * 仅有文明参数时仍是概览。
 * 旧生产、研究、文明、历史地址回到概览对应段落。
 * 非宿主的驻军地址不进入驻军工作区。
 */
export function buildingSurface(tab: string | null, host: boolean): { surface: BuildingSurface; anchor: BuildingAnchor | null } {
  if (tab === 'sim') return { surface: 'sim', anchor: null };
  if (tab === 'garrison' && host) return { surface: 'garrison', anchor: null };
  if (tab === 'prod' || tab === 'tech' || tab === 'civs' || tab === 'history') return { surface: 'overview', anchor: tab };
  return { surface: 'overview', anchor: null };
}

/** 改 tab 或文明时保留其余查询，包括时代、科技和对照。null 表示删除该参数。 */
export function patchBuildingSearch(search: string, patch: Record<string, string | null>): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** 攻击、射程、最小射程、间隔有任一项不是 0，就保留整组。四项都是 0 才算没有攻击能力。 */
export function buildingHasAttack(stats: { atk: number; rng: number; minr: number; rof: number }): boolean {
  return stats.atk !== 0 || stats.rng !== 0 || stats.minr !== 0 || stats.rof !== 0;
}

/** 官方独特 / 区域只认建筑名单，不看拥有文明的数量。 */
export function buildingIdentityMark(id: number): '独特建筑' | '区域建筑' | null {
  const mark = buildingMark(id);
  if (mark === 'unique') return '独特建筑';
  if (mark === 'regional') return '区域建筑';
  return null;
}

/**
 * 已选文明时给出完整施工方案。时代是目录时代的预填。
 * 未选文明时不补默认文明，也不补名单第一位。
 */
export function buildingConstructionEntry(buildingId: number, age: number, civ: string | null): string | null {
  if (!civ) return null;
  return '/construction?' + encodeConstruction({ ...DEFAULT_CONSTRUCTION, buildingId, civ, age, techs: [] });
}

/**
 * 已选文明且建筑具备正驻军治疗速率时，给出直达驻军回血的交接入口。
 * 不加载 trees.json，未选文明时不补默认文明（issue 1760）。
 */
export function buildingHealingEntry(buildingId: number, civ: string | null): string | null {
  if (!civ || !hasGarrisonHealing(buildingId)) return null;
  return `/garrison-healing?${new URLSearchParams({ from: 'building', b: String(buildingId), civ })}`;
}

/** 先合并同名单里的精锐，再按英文名去掉重复。 */
export function productionEntries(list: readonly Unit[], families: Families): FamilyEntry[] {
  const seen = new Set<string>();
  const out: FamilyEntry[] = [];
  for (const row of collapse(list, families)) {
    if (seen.has(row.u.en)) continue;
    seen.add(row.u.en);
    out.push(row);
  }
  return out;
}

export type CatalogGroup = 'common' | 'unique' | 'regional';

export function catalogGroup(type: string): CatalogGroup {
  if (type === 'UniqueUnit' || type === 'UniqueTech') return 'unique';
  if (type === 'RegionalUnit' || type === 'RegionalTech') return 'regional';
  return 'common';
}

export type CatalogMembership = 'in' | 'out' | 'unknown';

/** 未选文明时不下三种判断。名单缺失，或同一行的名单互相矛盾，都是名单未知。 */
export function rowMembership(lists: readonly (readonly string[] | null | undefined)[], civ: string | null): CatalogMembership | null {
  if (!civ) return null;
  if (!lists.length) return 'unknown';
  let inside = false;
  let outside = false;
  for (const list of lists) {
    if (list == null) return 'unknown';
    if (list.includes(civ)) inside = true;
    else outside = true;
  }
  if (inside && outside) return 'unknown';
  if (inside) return 'in';
  if (outside) return 'out';
  return 'unknown';
}

/** 本页名单的中文名、英文名和拼音。空查询匹配全部。 */
export function catalogNameMatch(item: { zh: string; en: string; py?: string; pyi?: string }, raw: string): boolean {
  const query = norm(raw);
  if (!query) return true;
  if (norm(item.zh).includes(query) || norm(item.en).includes(query)) return true;
  return pyMatch(item, query);
}

export function catalogQueryMatch(items: readonly { zh: string; en: string; py?: string; pyi?: string }[], raw: string): boolean {
  return items.some((item) => catalogNameMatch(item, raw));
}

export interface CatalogViewRow {
  membership: CatalogMembership | null;
  match: boolean;
}

/**
 * 并集是筛选前的条数。
 * 「只看目录含有」只留下确认含有的匹配项；名单未知另计，不进当前显示。
 */
export function applyCatalogView<T extends CatalogViewRow>(rows: readonly T[], onlyContained: boolean): { union: number; shown: T[]; unknown: T[] } {
  const matched = rows.filter((row) => row.match);
  if (!onlyContained) return { union: rows.length, shown: matched, unknown: [] };
  return {
    union: rows.length,
    shown: matched.filter((row) => row.membership === 'in'),
    unknown: matched.filter((row) => row.membership === 'unknown'),
  };
}

/** 建筑详情文明折后价取价时代：仅接受 1-4，钳位到不低于目录时代，缺省或非法值回落目录时代。 */
export function parseBuildingDiscountAge(catalogAge: number, rawAge: string | null): number {
  if (rawAge && /^[1-4]$/.test(rawAge)) return Math.max(catalogAge, Number(rawAge));
  return catalogAge;
}

export type BuildingDiscountView =
  | { kind: 'omit' }
  | { kind: 'unapplied'; selectedAge: number; ages: number[]; variesByAge: boolean }
  | {
      kind: 'price';
      selectedAge: number;
      ages: number[];
      variesByAge: boolean;
      base: Cost;
      cost: Cost;
      deltas: CostDelta[];
      applied: AppliedLine[];
      activeAtSelectedAge: boolean;
      firstDiscountAge: number;
    };

function discountSignature(cost: Cost, applied: readonly AppliedLine[]): string {
  const amounts = UNIT_COST_RESOURCES.map((res) => `${res}:${cost[res] ?? ''}`).join(',');
  const labels = applied.map((line) => `${line.idx ?? 'x'}:${line.pct}:${line.res?.join('/') ?? 'all'}`).join(';');
  return `${amounts}|${labels}`;
}

/**
 * 建筑详情顶部文明被动折后造价视图（issue 1297）。
 * 扫描 [b.age..4] 统一走 unitCost(b, civ, age, [])，兼顾不列颠城镇中心等高时代起效的跨时代折扣。
 */
export function buildingDiscountView(b: { id: number; age: number; cost: Cost }, civ: string | null, rawAge: string | null): BuildingDiscountView {
  if (!civ) return { kind: 'omit' };
  const startAge = Math.max(1, Math.min(4, b.age));
  const ages: number[] = [];
  for (let age = startAge; age <= 4; age++) ages.push(age);
  const probes = new Map(ages.map((age) => [age, unitCost(b, civ, age, [])]));
  const hasAnyDiscount = ages.some((age) => {
    const probe = probes.get(age)!;
    return probe.discount.applied.length > 0 || probe.discount.unsupported.length > 0;
  });
  if (!hasAnyDiscount) return { kind: 'omit' };

  const selectedAge = parseBuildingDiscountAge(startAge, rawAge);
  const signatures = new Set(ages.map((age) => discountSignature(probes.get(age)!.cost, probes.get(age)!.discount.applied)));
  const variesByAge = signatures.size > 1;
  const active = probes.get(selectedAge) ?? probes.get(startAge)!;

  if (active.discount.unsupported.length > 0) {
    return { kind: 'unapplied', selectedAge, ages, variesByAge };
  }

  const firstDiscountAge = ages.find((age) => probes.get(age)!.discount.applied.length > 0) ?? startAge;
  return {
    kind: 'price',
    selectedAge,
    ages,
    variesByAge,
    base: b.cost,
    cost: active.cost,
    deltas: diffEntityCost(b.cost, active.cost),
    applied: active.discount.applied,
    activeAtSelectedAge: active.discount.applied.length > 0,
    firstDiscountAge,
  };
}
